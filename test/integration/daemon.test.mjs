import { test } from 'node:test'
import assert from 'node:assert/strict'
import net from 'node:net'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { DiscordIpcClient } from '../../dist/discord/ipc.js'
import { DEFAULT_CONFIG } from '../../dist/core/config.js'
import { SessionTable } from '../../dist/core/sessions.js'
import { createPublisher } from '../../dist/daemon/publisher.js'
import { startDaemon } from '../../dist/daemon/server.js'
import { ensureDaemon, sendEvent } from '../../dist/lib/socket-client.js'
import { configPath, agentPresenceSocketPath, runtimeDir } from '../../dist/lib/paths.js'
import { startFakeDiscord } from '../helpers/fake-discord.mjs'

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function waitFor(predicate, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await predicate()) return
    await delay(10)
  }
  throw new Error('timed out waiting for condition')
}

function activityFrames(fake) {
  return fake.frames.filter((f) => f.opcode === 1 && f.payload?.cmd === 'SET_ACTIVITY')
}

function event(over = {}) {
  return {
    version: 1,
    agent: 'claude-code',
    sessionId: 's1',
    type: 'prompt.submitted',
    model: 'secret-model',
    project: 'secret-repo',
    tool: 'Edit',
    time: 1734790000000,
    ...over,
  }
}

async function makeSetup(t) {
  const cleanups = []
  t.after(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop()
      try {
        await fn()
      } catch {}
    }
  })
  const cleanup = (fn) => cleanups.push(fn)

  if (process.platform === 'win32') {
    return {
      cleanup,
      socketPath: `\\\\.\\pipe\\agent-presence-daemon-${process.pid}-${randomUUID()}`,
      discordPath: `\\\\.\\pipe\\agent-presence-discord-${process.pid}-${randomUUID()}`,
    }
  }

  const dir = await mkdtemp(join(tmpdir(), 'agent-presence-daemon-'))
  cleanup(() => rm(dir, { recursive: true, force: true }))
  return {
    cleanup,
    dir,
    socketPath: join(dir, 'agent-presence.sock'),
    discordPath: join(dir, 'discord-ipc-0'),
  }
}

function testConfig(discordPath, over = {}) {
  return { ...DEFAULT_CONFIG, clientId: 'test-client', discordIpcPath: discordPath, ...over }
}

test('agentPresenceSocketPath uses XDG_RUNTIME_DIR, falls back to local share, and names the Windows pipe', () => {
  assert.equal(agentPresenceSocketPath({ XDG_RUNTIME_DIR: '/run/user/1000' }, 'linux'), '/run/user/1000/agent-presence.sock')
  assert.equal(agentPresenceSocketPath({ XDG_RUNTIME_DIR: '/run/user/1000/' }, 'linux'), '/run/user/1000/agent-presence.sock')
  assert.equal(
    agentPresenceSocketPath({ HOME: '/home/alice' }, 'linux'),
    '/home/alice/.local/share/agent-presence/agent-presence.sock',
  )
  assert.equal(agentPresenceSocketPath({}, 'win32'), '\\\\.\\pipe\\agent-presence')
})

test('configPath and runtimeDir honor XDG, HOME, and APPDATA', () => {
  assert.equal(
    configPath({ XDG_CONFIG_HOME: '/home/alice/.cfg' }, 'linux'),
    '/home/alice/.cfg/agent-presence/config.json',
  )
  assert.equal(configPath({ HOME: '/home/alice' }, 'linux'), '/home/alice/.config/agent-presence/config.json')
  assert.equal(
    configPath({ APPDATA: 'C:\\Users\\alice\\AppData\\Roaming' }, 'win32'),
    'C:\\Users\\alice\\AppData\\Roaming\\agent-presence\\config.json',
  )
  assert.equal(runtimeDir({ XDG_RUNTIME_DIR: '/run/user/1000' }, 'linux'), '/run/user/1000')
  assert.equal(runtimeDir({ HOME: '/home/alice' }, 'linux'), '/home/alice/.local/share/agent-presence')
  assert.equal(
    runtimeDir({ LOCALAPPDATA: 'C:\\Users\\alice\\AppData\\Local' }, 'win32'),
    'C:\\Users\\alice\\AppData\\Local\\agent-presence',
  )
})

test('sendEvent returns false and never throws when the Daemon is absent', async (t) => {
  const env = await makeSetup(t)
  const missing = process.platform === 'win32' ? `${env.socketPath}-missing` : join(env.dir, 'missing.sock')
  assert.equal(await sendEvent(missing, event()), false)
})

test('publisher dedupes cards, throttles to 5 s, keeps latest, and clears stale Sessions', async (t) => {
  const env = await makeSetup(t)
  const fake = await startFakeDiscord(env.discordPath)
  env.cleanup(() => fake.close())
  const client = new DiscordIpcClient('publisher-test')
  env.cleanup(() => client.close())
  assert.equal(await client.connect([env.discordPath]), true)

  const t0 = 1734790000000
  let now = t0
  const table = new SessionTable()
  const publisher = createPublisher({
    table,
    config: DEFAULT_CONFIG,
    discord: client,
    now: () => now,
  })

  await publisher.tick()
  assert.equal(activityFrames(fake).length, 0)

  table.apply(event({ type: 'session.started', time: now }), DEFAULT_CONFIG)
  await publisher.tick()
  await fake.waitFor((f) => f.payload?.args?.activity?.state === 'Ready')
  assert.equal(activityFrames(fake).length, 1)
  let card = activityFrames(fake)[0].payload.args.activity
  assert.equal(card.details, 'Claude Code')
  assert.equal(card.state, 'Ready')

  await publisher.tick()
  await delay(50)
  assert.equal(activityFrames(fake).length, 1, 'identical card is not republished')

  table.apply(event({ type: 'session.started', time: now + 1000 }), DEFAULT_CONFIG)
  await publisher.tick()
  await delay(50)
  assert.equal(activityFrames(fake).length, 1, 'same resulting card is deduped')

  now = t0 + 1000
  table.apply(event({ type: 'prompt.submitted', time: now }), DEFAULT_CONFIG)
  await publisher.tick()
  await delay(50)
  assert.equal(activityFrames(fake).length, 1, 'change inside 5 s throttle waits')

  now = t0 + 2000
  table.apply(event({ type: 'tool.started', time: now }), DEFAULT_CONFIG)
  await publisher.tick()
  await delay(50)
  assert.equal(activityFrames(fake).length, 1, 'pending latest waits for the throttle window')

  now = t0 + 5000
  await publisher.tick()
  const working = await fake.waitFor((f) => f.payload?.args?.activity?.state === 'Working')
  assert.equal(activityFrames(fake).length, 2, 'only the latest card publishes')
  assert.equal(working.payload.args.activity.details, 'Claude Code')

  now = t0 + 2000 + 10 * 60_000 + 1000
  await publisher.tick()
  const cleared = await fake.waitFor(
    (f) => f.opcode === 1 && f.payload?.cmd === 'SET_ACTIVITY' && f.payload?.args?.activity === null,
  )
  assert.equal(cleared.payload.args.activity, null)
  assert.equal(table.size, 0)

  await publisher.tick()
  await delay(50)
  assert.equal(activityFrames(fake).length, 3, 'clear is sent once')

  // A Session killed without session.ended is cleared by the stale rule, not forever.
  now += 5_000
  table.apply(event({ type: 'prompt.submitted', time: now }), DEFAULT_CONFIG)
  await publisher.tick()
  await fake.waitFor((f) => f.payload?.args?.activity?.state === 'Thinking')
  now += 11 * 60_000
  await publisher.tick()
  await fake.waitFor(
    (f) => f.payload?.args?.activity === null && activityFrames(fake).length === 5,
  )
  assert.equal(table.size, 0)
})

test('daemon publishes best card to fake Discord, dedupes, and clears when stale', async (t) => {
  const env = await makeSetup(t)
  const fake = await startFakeDiscord(env.discordPath)
  env.cleanup(() => fake.close())
  const config = testConfig(env.discordPath)
  const client = new DiscordIpcClient('daemon-test')
  env.cleanup(() => client.close())

  let now = 1734790000000
  const daemon = await startDaemon({
    config,
    discord: client,
    socketPath: env.socketPath,
    now: () => now,
  })
  env.cleanup(() => daemon.stop())
  assert.equal(daemon.socketPath, env.socketPath)

  await waitFor(() => client.connected)
  await fake.waitFor((f) => f.opcode === 0)

  const prompt = event({ time: now })
  assert.equal(await sendEvent(env.socketPath, prompt), true)
  const frame = await fake.waitFor((f) => f.payload?.args?.activity?.details === 'Claude Code')
  const card = frame.payload.args.activity
  assert.equal(card.state, 'Thinking')
  assert.equal(card.timestamps.start, Math.floor(now / 1000))
  assert.equal(JSON.stringify(card).includes('secret'), false)
  assert.equal(frame.payload.args.pid, process.pid)

  const count = activityFrames(fake).length
  assert.equal(await sendEvent(env.socketPath, prompt), true)
  await delay(100)
  assert.equal(activityFrames(fake).length, count, 'duplicate Event does not republish')

  now += 11 * 60_000
  const cleared = await fake.waitFor(
    (f) => f.opcode === 1 && f.payload?.cmd === 'SET_ACTIVITY' && f.payload?.args?.activity === null,
    3000,
  )
  assert.equal(cleared.payload.args.activity, null)
})

test('daemon tries configured discordIpcPath before standard candidates', async (t) => {
  if (process.platform === 'win32') {
    t.skip('Unix socket path ordering')
    return
  }
  const env = await makeSetup(t)
  const slot0 = join(env.dir, 'discord-ipc-0')
  const override = join(env.dir, 'discord-ipc-5')
  const first = await startFakeDiscord(slot0)
  env.cleanup(() => first.close())
  const chosen = await startFakeDiscord(override)
  env.cleanup(() => chosen.close())

  const client = new DiscordIpcClient('override-first')
  env.cleanup(() => client.close())
  const daemon = await startDaemon({
    config: testConfig(override),
    discord: client,
    socketPath: env.socketPath,
    env: { XDG_RUNTIME_DIR: env.dir, HOME: env.dir },
    now: () => 1734790000000,
  })
  env.cleanup(() => daemon.stop())

  await waitFor(() => client.connected)
  await chosen.waitFor((f) => f.opcode === 0)
  await delay(50)
  assert.equal(first.frames.some((f) => f.opcode === 0), false, 'default slot was not tried first')
})

test('daemon removes a stale Unix socket and starts', async (t) => {
  if (process.platform === 'win32') {
    t.skip('Unix socket recovery')
    return
  }
  const env = await makeSetup(t)
  const child = spawn(
    process.execPath,
    [
      '-e',
      "const net = require('node:net'); const server = net.createServer(); server.listen(process.argv[1], () => process.stdout.write('ready'));",
      env.socketPath,
    ],
    { stdio: ['ignore', 'pipe', 'ignore'] },
  )
  t.after(() => {
    try {
      child.kill('SIGKILL')
    } catch {}
  })
  await once(child.stdout, 'data')
  child.kill('SIGKILL')
  await once(child, 'exit')
  assert.equal(existsSync(env.socketPath), true, 'killed server left a stale socket file')

  const fake = await startFakeDiscord(env.discordPath)
  env.cleanup(() => fake.close())
  const client = new DiscordIpcClient('stale-recovery')
  env.cleanup(() => client.close())
  const now = () => 1734790000000
  const daemon = await startDaemon({
    config: testConfig(env.discordPath),
    discord: client,
    socketPath: env.socketPath,
    now,
  })
  env.cleanup(() => daemon.stop())

  await waitFor(() => client.connected)
  assert.equal(await sendEvent(env.socketPath, event({ time: now() })), true)
  const frame = await fake.waitFor((f) => f.payload?.args?.activity?.details === 'Claude Code')
  assert.equal(frame.payload.args.activity.state, 'Thinking')
})

test('second daemon on the same socket rejects EADDRINUSE while the first keeps serving', async (t) => {
  const env = await makeSetup(t)
  const fake = await startFakeDiscord(env.discordPath)
  env.cleanup(() => fake.close())
  const config = testConfig(env.discordPath)
  const firstClient = new DiscordIpcClient('first-daemon')
  const secondClient = new DiscordIpcClient('second-daemon')
  env.cleanup(() => firstClient.close())
  env.cleanup(() => secondClient.close())

  const now = () => 1734790000000
  const daemon = await startDaemon({ config, discord: firstClient, socketPath: env.socketPath, now })
  env.cleanup(() => daemon.stop())

  await assert.rejects(
    startDaemon({ config, discord: secondClient, socketPath: env.socketPath, now }),
    (error) => error?.code === 'EADDRINUSE' || /EADDRINUSE/.test(String(error)),
  )

  await waitFor(() => firstClient.connected)
  assert.equal(await sendEvent(env.socketPath, event({ time: now() })), true)
  const frame = await fake.waitFor((f) => f.payload?.args?.activity?.details === 'Claude Code')
  assert.equal(frame.payload.args.activity.state, 'Thinking')
  assert.equal(secondClient.connected, false)
})

test('daemon drops malformed and oversized lines and keeps serving Events', async (t) => {
  const env = await makeSetup(t)
  const fake = await startFakeDiscord(env.discordPath)
  env.cleanup(() => fake.close())
  const config = testConfig(env.discordPath)
  const client = new DiscordIpcClient('daemon-junk')
  env.cleanup(() => client.close())
  const now = () => 1734790000000
  const daemon = await startDaemon({ config, discord: client, socketPath: env.socketPath, now })
  env.cleanup(() => daemon.stop())
  await waitFor(() => client.connected)

  const raw = net.createConnection(env.socketPath)
  await once(raw, 'connect')
  raw.write('not json\n')
  raw.write(JSON.stringify({ version: 1, agent: 'claude-code', sessionId: 'bad', type: 'bogus', time: 1 }) + '\n')
  raw.write(JSON.stringify({ version: 1, agent: 'claude-code', type: 'prompt.submitted', time: 1 }) + '\n')
  raw.write('x'.repeat(70 * 1024))
  raw.write('\n')
  await delay(50)
  raw.destroy()

  assert.equal(await sendEvent(env.socketPath, event({ time: now() })), true)
  const frame = await fake.waitFor((f) => f.payload?.args?.activity?.details === 'Claude Code')
  assert.equal(frame.payload.args.activity.state, 'Thinking')
  await delay(50)
  assert.equal(activityFrames(fake).length, 1, 'malformed lines produced no Event')
})

test('control stop clears Presence, disconnects the client, and removes the socket', async (t) => {
  const env = await makeSetup(t)
  const fake = await startFakeDiscord(env.discordPath)
  env.cleanup(() => fake.close())
  const config = testConfig(env.discordPath)
  const client = new DiscordIpcClient('daemon-stop')
  env.cleanup(() => client.close())
  const now = () => 1734790000000
  const daemon = await startDaemon({ config, discord: client, socketPath: env.socketPath, now })
  env.cleanup(() => daemon.stop())
  await waitFor(() => client.connected)

  assert.equal(await sendEvent(env.socketPath, event({ time: now() })), true)
  await fake.waitFor((f) => f.payload?.args?.activity?.details === 'Claude Code')

  const control = net.createConnection(env.socketPath)
  await once(control, 'connect')
  control.write(JSON.stringify({ control: 'stop' }) + '\n')

  const cleared = await fake.waitFor(
    (f) => f.opcode === 1 && f.payload?.cmd === 'SET_ACTIVITY' && f.payload?.args?.activity === null,
    3000,
  )
  assert.equal(cleared.payload.args.activity, null)
  await waitFor(() => !client.connected)
  await waitFor(() => process.platform === 'win32' || !existsSync(env.socketPath), 3000)
  assert.equal(await sendEvent(env.socketPath, event({ time: now() })), false)
  await daemon.stop()
  control.destroy()
})

test('ensureDaemon reuses a running Daemon without spawning', async (t) => {
  const env = await makeSetup(t)
  const fake = await startFakeDiscord(env.discordPath)
  env.cleanup(() => fake.close())
  const config = testConfig(env.discordPath)
  const client = new DiscordIpcClient('ensure-running')
  env.cleanup(() => client.close())
  const daemon = await startDaemon({
    config,
    discord: client,
    socketPath: env.socketPath,
    now: () => 1734790000000,
  })
  env.cleanup(() => daemon.stop())

  let spawns = 0
  assert.equal(await ensureDaemon(env.socketPath, () => { spawns++ }), true)
  assert.equal(spawns, 0)
})

test('ensureDaemon spawns once and waits for the socket to answer', async (t) => {
  const env = await makeSetup(t)
  const fake = await startFakeDiscord(env.discordPath)
  env.cleanup(() => fake.close())
  const config = testConfig(env.discordPath)
  const client = new DiscordIpcClient('ensure-spawn')
  env.cleanup(() => client.close())

  let spawns = 0
  let starting = null
  const ok = await ensureDaemon(env.socketPath, () => {
    spawns++
    starting = delay(50).then(() =>
      startDaemon({ config, discord: client, socketPath: env.socketPath, now: () => 1734790000000 }),
    )
    starting.then((daemon) => env.cleanup(() => daemon.stop())).catch(() => {})
  })
  assert.equal(ok, true)
  assert.equal(spawns, 1)
  assert.ok(starting)
  await starting
})

test('ensureDaemon returns false after 2 s when spawn does not produce a Daemon', async (t) => {
  const env = await makeSetup(t)
  let spawns = 0
  const started = Date.now()
  const ok = await ensureDaemon(env.socketPath, () => { spawns++ })
  const elapsed = Date.now() - started
  assert.equal(ok, false)
  assert.equal(spawns, 1)
  assert.ok(elapsed >= 1800, `waited about 2 s (was ${elapsed} ms)`)
})
