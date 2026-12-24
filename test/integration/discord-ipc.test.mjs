import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { DiscordIpcClient } from '../../dist/discord/ipc.js'
import { scheduleReconnect } from '../../dist/discord/reconnect.js'
import { startFakeDiscord } from '../helpers/fake-discord.mjs'

const card = {
  type: 0,
  details: 'Claude Code',
  state: 'Thinking',
  timestamps: { start: 1734790000 },
  assets: {
    large_image: 'claude-code',
    large_text: 'Claude Code',
    small_image: 'agentpresence',
    small_text: 'agentpresence',
  },
}

async function makeSocketPath(t) {
  if (process.platform === 'win32') {
    return `\\\\.\\pipe\\agent-presence-test-${process.pid}-${randomUUID()}`
  }
  const dir = await mkdtemp(join(tmpdir(), 'agent-presence-discord-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return join(dir, 'discord-ipc-0')
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function waitFor(predicate, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (predicate()) return
    await delay(5)
  }
  throw new Error('timed out waiting for condition')
}

test('connect handshakes on first working candidate and setActivity sends SET_ACTIVITY', async (t) => {
  const path = await makeSocketPath(t)
  const fake = await startFakeDiscord(path)
  t.after(() => fake.close())

  const client = new DiscordIpcClient('client-123')
  t.after(() => client.close())
  assert.equal(client.connected, false)

  const missing = process.platform === 'win32'
    ? `\\\\.\\pipe\\agent-presence-missing-${randomUUID()}`
    : join(path, '..', 'missing.sock')
  const ok = await client.connect([missing, path])
  assert.equal(ok, true)
  assert.equal(client.connected, true)

  const handshake = await fake.waitFor((f) => f.opcode === 0)
  assert.deepEqual(handshake.payload, { v: 1, client_id: 'client-123' })

  await client.setActivity(card)
  const frame = await fake.waitFor(
    (f) => f.opcode === 1 && f.payload?.cmd === 'SET_ACTIVITY' && f.payload?.args?.activity !== null,
  )
  assert.equal(frame.payload.args.pid, process.pid)
  assert.deepEqual(frame.payload.args.activity, card)
  assert.equal(typeof frame.payload.nonce, 'string')
  assert.ok(frame.payload.nonce.length > 0)

  await client.setActivity(null)
  const cleared = await fake.waitFor(
    (f) => f.opcode === 1 && f.payload?.cmd === 'SET_ACTIVITY' && f.payload?.args?.activity === null,
  )
  assert.equal(cleared.payload.args.pid, process.pid)
})

test('close clears activity best-effort and drops connected state', async (t) => {
  const path = await makeSocketPath(t)
  const fake = await startFakeDiscord(path)
  t.after(() => fake.close())

  const client = new DiscordIpcClient('client-close')
  t.after(() => client.close())
  assert.equal(await client.connect([path]), true)
  await client.setActivity(card)
  await fake.waitFor((f) => f.opcode === 1 && f.payload?.args?.activity !== null)

  client.close()
  assert.equal(client.connected, false)
  const cleared = await fake.waitFor(
    (f) => f.opcode === 1 && f.payload?.cmd === 'SET_ACTIVITY' && f.payload?.args?.activity === null,
  )
  assert.equal(cleared.payload.args.pid, process.pid)
})

test('close cancels an in-flight handshake before it times out', async (t) => {
  const path = await makeSocketPath(t)
  const fake = await startFakeDiscord(path, { autoReady: false })
  t.after(() => fake.close())

  const client = new DiscordIpcClient('client-cancel', { handshakeTimeoutMs: 2000 })
  t.after(() => client.close())
  const pending = client.connect([path])
  await fake.waitFor((f) => f.opcode === 0)

  const started = Date.now()
  client.close()
  assert.equal(await pending, false)
  assert.ok(Date.now() - started < 1000, 'closed before the 2 s handshake timeout')
  assert.equal(client.connected, false)
})

test('connect returns false with missing candidates and setActivity stays silent', async (t) => {
  const path = await makeSocketPath(t)
  const missing = join(path, '..', 'absent.sock')
  const client = new DiscordIpcClient('client-none', { handshakeTimeoutMs: 100 })
  assert.equal(await client.connect([]), false)
  assert.equal(await client.connect([missing]), false)
  assert.equal(client.connected, false)
  await client.setActivity(card)
  client.close()
})

test('failed handshake times out and falls through to the next candidate', async (t) => {
  const badPath = await makeSocketPath(t)
  const goodPath = await makeSocketPath(t)
  const bad = await startFakeDiscord(badPath, { autoReady: false })
  const good = await startFakeDiscord(goodPath)
  t.after(() => bad.close())
  t.after(() => good.close())

  const client = new DiscordIpcClient('client-fallback', { handshakeTimeoutMs: 150 })
  t.after(() => client.close())
  const started = Date.now()
  assert.equal(await client.connect([badPath, goodPath]), true)
  assert.ok(Date.now() - started >= 120, 'waited for the bad handshake timeout')
  assert.equal(client.connected, true)
  assert.ok(bad.frames.some((f) => f.opcode === 0))

  await client.setActivity(card)
  await good.waitFor((f) => f.opcode === 1 && f.payload?.args?.activity !== null)
})

test('accepts a READY frame split across chunks', async (t) => {
  const path = await makeSocketPath(t)
  const fake = await startFakeDiscord(path, { splitReady: true })
  t.after(() => fake.close())

  const client = new DiscordIpcClient('client-split')
  t.after(() => client.close())
  assert.equal(await client.connect([path]), true)
  await client.setActivity(card)
  await fake.waitFor((f) => f.opcode === 1 && f.payload?.args?.activity !== null)
})

test('scheduleReconnect reports initial connection, drop, and scans again; cancel stops it', async (t) => {
  const path = await makeSocketPath(t)
  const fake = await startFakeDiscord(path)
  t.after(() => fake.close())

  const client = new DiscordIpcClient('client-reconnect', { handshakeTimeoutMs: 100 })
  t.after(() => client.close())
  const states = []
  let scans = 0
  const cancel = scheduleReconnect(
    client,
    () => {
      scans++
      return [path]
    },
    (up) => states.push(up),
  )
  t.after(() => cancel())

  await waitFor(() => states.includes(true))
  assert.equal(client.connected, true)
  assert.deepEqual(states, [true])
  assert.equal(scans, 1)

  await fake.close()
  await waitFor(() => states.includes(false))
  assert.deepEqual(states, [true, false])
  await waitFor(() => scans >= 2)

  cancel()
  const afterCancel = scans
  await delay(50)
  assert.equal(scans, afterCancel)
})

test('scheduleReconnect scans immediately while down, stays silent, and cancel stops retries', async () => {
  const client = new DiscordIpcClient('client-down', { handshakeTimeoutMs: 50 })
  let calls = 0
  let callbacks = 0
  const cancel = scheduleReconnect(
    client,
    () => {
      calls++
      return []
    },
    () => {
      callbacks++
    },
  )
  await waitFor(() => calls === 1)
  await delay(30)
  assert.equal(calls, 1)
  assert.equal(callbacks, 0)
  cancel()
  await delay(30)
  assert.equal(calls, 1)
})
