import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import net from 'node:net'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import { DEFAULT_CONFIG } from '../../dist/core/config.js'
import { configPath, agentPresenceSocketPath } from '../../dist/lib/paths.js'

const repoRoot = fileURLToPath(new URL('../..', import.meta.url))
const binPath = join(repoRoot, 'dist', 'bin', 'agent-presence.js')
const claudeFixture = await readFile(join(repoRoot, 'test/fixtures/claude-code/prompt.submitted.json'), 'utf8')

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function waitFor(predicate, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await predicate()) return true
    await delay(10)
  }
  return false
}

async function tempRoot() {
  return mkdtemp(join(tmpdir(), 'agent-presence-cli-'))
}

function cleanup(t, root, env) {
  const socketPath = agentPresenceSocketPath(env, process.platform)
  t.after(async () => {
    await stopDaemonBestEffort(socketPath)
    await rm(root, { recursive: true, force: true })
  })
}

async function makeEnv(root) {
  const home = join(root, 'home')
  const emptyTmp = join(root, 'emptytmp')
  await mkdir(home, { recursive: true })
  await mkdir(emptyTmp, { recursive: true })
  const env = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    APPDATA: join(root, 'appdata'),
    LOCALAPPDATA: join(root, 'localappdata'),
    XDG_RUNTIME_DIR: join(root, 'run'),
    TMPDIR: emptyTmp,
    TMP: emptyTmp,
    TEMP: emptyTmp,
    AGENT_PRESENCE_NO_GLOBAL_INSTALL: '1',
    AGENT_PRESENCE_TEST_NO_GLOBAL: '1',
  }
  for (const key of [
    'XDG_CONFIG_HOME',
    'CODEX_HOME',
    'AGENT_PRESENCE_CLIENT_ID',
    'AGENT_PRESENCE_DISABLED',
    'DISCORD_IPC_PATH',
  ]) {
    delete env[key]
  }
  return { home, emptyTmp, env }
}

function runCli(args, env, input) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [binPath, ...args], {
      cwd: repoRoot,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    })
    let stdout = ''
    let stderr = ''
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      child.kill('SIGKILL')
    }, 20000)

    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk) => (stdout += chunk))
    child.stderr.on('data', (chunk) => (stderr += chunk))
    child.on('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.on('close', (code, signal) => {
      clearTimeout(timer)
      if (timedOut) {
        reject(new Error(`cli timed out: ${args.join(' ')}\n${stdout}\n${stderr}`))
        return
      }
      resolve({ code: code ?? (signal ? 1 : 0), stdout, stderr })
    })
    child.stdin.on('error', () => {})
    child.stdin.end(input ?? '')
  })
}

async function stopDaemonBestEffort(socketPath) {
  await new Promise((resolve) => {
    let socket
    try {
      socket = net.createConnection(socketPath)
    } catch {
      resolve()
      return
    }
    const timer = setTimeout(() => {
      try {
        socket.destroy()
      } catch {}
      resolve()
    }, 300)
    socket.once('error', () => {
      clearTimeout(timer)
      resolve()
    })
    socket.once('connect', () => {
      try {
        socket.write('{"control":"stop"}\n')
        socket.end()
      } catch {}
      clearTimeout(timer)
      setTimeout(resolve, 50)
    })
  })
}

async function listBackups(dir) {
  try {
    return (await readdir(dir)).filter((name) => name.includes('.agent-presence-bak.')).sort()
  } catch {
    return []
  }
}

test('install detects all 3 agents, second run is a no-op, uninstall preserves user hooks', async (t) => {
  const root = await tempRoot()
  const { home, env } = await makeEnv(root)
  const socketPath = agentPresenceSocketPath(env, process.platform)
  cleanup(t, root, env)

  await mkdir(join(home, '.claude'), { recursive: true })
  await mkdir(join(home, '.codex'), { recursive: true })
  await mkdir(join(home, '.config', 'opencode'), { recursive: true })
  await mkdir(join(home, '.config', 'opencode', 'plugins', 'user-plugin'), { recursive: true })
  await writeFile(join(home, '.config', 'opencode', 'plugins', 'user-plugin', 'index.ts'), '// keep\n')

  const originalClaude = {
    custom: { keep: true },
    hooks: {
      SessionStart: [{ matcher: '', hooks: [{ type: 'command', command: 'echo user-start' }] }],
    },
  }
  const claudePath = join(home, '.claude', 'settings.json')
  await writeFile(claudePath, JSON.stringify(originalClaude, null, 2) + '\n')

  const first = await runCli(['install'], env)
  const firstOut = first.stdout + first.stderr
  assert.equal(first.code, 0, firstOut)
  assert.match(firstOut, /Claude Code/)
  assert.match(firstOut, /Codex/)
  assert.match(firstOut, /OpenCode/)
  assert.match(firstOut, /Codex: run \/hooks and trust Agent Presence/)

  const claude = JSON.parse(await readFile(claudePath, 'utf8'))
  assert.deepEqual(claude.custom, { keep: true })
  assert.deepEqual(claude.hooks.SessionStart[0], originalClaude.hooks.SessionStart[0])
  for (const event of ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'Stop', 'SessionEnd']) {
    const ours = claude.hooks[event].filter(
      (group) => group.matcher === '' && group.hooks?.[0]?.command === 'agent-presence hook claude-code',
    )
    assert.equal(ours.length, 1, event)
  }

  const codexPath = join(home, '.codex', 'hooks.json')
  const codex = JSON.parse(await readFile(codexPath, 'utf8'))
  for (const event of ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'Stop', 'SessionEnd']) {
    const ours = codex.hooks[event].filter(
      (group) => group.matcher === '' && group.hooks?.[0]?.command === 'agent-presence hook codex',
    )
    assert.equal(ours.length, 1, event)
  }

  const opencodeTarget = join(home, '.config', 'opencode', 'plugins', 'agent-presence')
  assert.deepEqual((await readdir(opencodeTarget)).sort(), ['index.ts', 'socket-client.mjs'])
  assert.equal(
    await readFile(join(home, '.config', 'opencode', 'plugins', 'user-plugin', 'index.ts'), 'utf8'),
    '// keep\n',
  )

  const cfgPath = configPath(env, process.platform)
  assert.deepEqual(JSON.parse(await readFile(cfgPath, 'utf8')), DEFAULT_CONFIG)
  assert.equal(await waitFor(() => existsSync(socketPath) || process.platform === 'win32'), true)

  const snapshot = {
    claude: await readFile(claudePath),
    codex: await readFile(codexPath),
    config: await readFile(cfgPath),
    opencodeIndex: await readFile(join(opencodeTarget, 'index.ts')),
    opencodeSocket: await readFile(join(opencodeTarget, 'socket-client.mjs')),
    claudeBackups: await listBackups(join(home, '.claude')),
    codexBackups: await listBackups(join(home, '.codex')),
  }

  const second = await runCli(['install'], env)
  assert.equal(second.code, 0, second.stdout + second.stderr)
  assert.deepEqual(await readFile(claudePath), snapshot.claude)
  assert.deepEqual(await readFile(codexPath), snapshot.codex)
  assert.deepEqual(await readFile(cfgPath), snapshot.config)
  assert.deepEqual(await readFile(join(opencodeTarget, 'index.ts')), snapshot.opencodeIndex)
  assert.deepEqual(await readFile(join(opencodeTarget, 'socket-client.mjs')), snapshot.opencodeSocket)
  assert.deepEqual(await listBackups(join(home, '.claude')), snapshot.claudeBackups)
  assert.deepEqual(await listBackups(join(home, '.codex')), snapshot.codexBackups)

  const uninstall = await runCli(['uninstall'], env)
  const uninstallOut = uninstall.stdout + uninstall.stderr
  assert.equal(uninstall.code, 0, uninstallOut)
  assert.match(uninstallOut, /Claude Code/)
  assert.match(uninstallOut, /Codex/)
  assert.match(uninstallOut, /OpenCode/)

  const claudeAfterText = await readFile(claudePath, 'utf8')
  assert.equal(claudeAfterText.includes('agent-presence hook claude-code'), false)
  const claudeAfter = JSON.parse(claudeAfterText)
  assert.deepEqual(claudeAfter, originalClaude)
  assert.equal(claudeAfterText, JSON.stringify(originalClaude, null, 2) + '\n')

  const codexAfterText = await readFile(codexPath, 'utf8')
  assert.equal(codexAfterText.includes('agent-presence hook codex'), false)

  assert.equal(existsSync(opencodeTarget), false)
  assert.equal(
    await readFile(join(home, '.config', 'opencode', 'plugins', 'user-plugin', 'index.ts'), 'utf8'),
    '// keep\n',
  )
  assert.equal(existsSync(cfgPath), true)

  const status = await runCli(['status'], env)
  assert.equal(status.code, 0, status.stdout + status.stderr)
  assert.match(status.stdout + status.stderr, /Daemon:\s*not running/i)
})

test('doctor explains missing Discord instead of failing', async (t) => {
  const root = await tempRoot()
  const { env } = await makeEnv(root)
  cleanup(t, root, env)

  const result = await runCli(['doctor'], env)
  const output = result.stdout + result.stderr
  assert.equal(result.code, 0, output)
  assert.match(output, /discord/i)
  assert.match(output, /not found/i)
  assert.match(output, /browser Discord is unsupported/i)
})

test('doctor reports invalid config and the built-in client ID', async (t) => {
  const root = await tempRoot()
  const { env } = await makeEnv(root)
  cleanup(t, root, env)
  const cfgPath = configPath(env, process.platform)
  await mkdir(join(cfgPath, '..'), { recursive: true })
  await writeFile(cfgPath, '{ invalid\n')

  const result = await runCli(['doctor'], env)
  const output = result.stdout + result.stderr
  assert.equal(result.code, 0, output)
  assert.match(output, /Config: .*invalid: invalid JSON; using defaults/)
  assert.match(output, /Client ID: configured/)
})

test('installer aborts corrupt Claude config, keeps it untouched, and still installs Codex', async (t) => {
  const root = await tempRoot()
  const { home, env } = await makeEnv(root)
  const socketPath = agentPresenceSocketPath(env, process.platform)
  cleanup(t, root, env)

  await mkdir(join(home, '.claude'), { recursive: true })
  await mkdir(join(home, '.codex'), { recursive: true })
  const claudePath = join(home, '.claude', 'settings.json')
  const corrupt = '{ not valid json\n'
  await writeFile(claudePath, corrupt)

  const result = await runCli(['install'], env)
  const output = result.stdout + result.stderr
  assert.notEqual(result.code, 0, output)
  assert.match(output, /Claude Code/)
  assert.match(output, /Codex/)
  assert.equal(await readFile(claudePath, 'utf8'), corrupt)
  const codexText = await readFile(join(home, '.codex', 'hooks.json'), 'utf8')
  assert.equal(codexText.includes('agent-presence hook codex'), true)
})

test('hook command prints {} and exits 0, forwards a fixture Event, and drops malformed stdin', async (t) => {
  const root = await tempRoot()
  const { env } = await makeEnv(root)
  await mkdir(env.XDG_RUNTIME_DIR, { recursive: true })
  const socketPath = agentPresenceSocketPath(env, process.platform)
  const lines = []
  const server = net.createServer((socket) => {
    let buffer = ''
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8')
      let index
      while ((index = buffer.indexOf('\n')) !== -1) {
        lines.push(buffer.slice(0, index))
        buffer = buffer.slice(index + 1)
      }
    })
    socket.on('error', () => {})
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(socketPath, () => resolve())
  })
  t.after(async () => {
    await new Promise((resolve) => server.close(() => resolve()))
    if (process.platform !== 'win32') await rm(socketPath, { force: true })
    await rm(root, { recursive: true, force: true })
  })

  const valid = await runCli(['hook', 'claude-code'], env, claudeFixture)
  assert.equal(valid.code, 0, valid.stderr)
  assert.equal(valid.stdout.trim(), '{}')
  assert.equal(await waitFor(() => lines.length >= 1), true)
  const event = JSON.parse(lines[0])
  assert.equal(event.version, 1)
  assert.equal(event.agent, 'claude-code')
  assert.equal(event.type, 'prompt.submitted')
  assert.equal(event.sessionId, 'claude-ses-1')
  assert.equal(event.project, 'demo-app')
  assert.equal(JSON.stringify(event).includes('health check'), false)

  const bad = await runCli(['hook', 'claude-code'], env, 'not json')
  assert.equal(bad.code, 0, bad.stderr)
  assert.equal(bad.stdout.trim(), '{}')
  const unknown = await runCli(['hook', 'unknown-agent'], env, claudeFixture)
  assert.equal(unknown.code, 0, unknown.stderr)
  assert.equal(unknown.stdout.trim(), '{}')
  await delay(100)
  assert.equal(lines.length, 1)
})

test('install with no detected Agents writes config and does not start the daemon', async (t) => {
  const root = await tempRoot()
  const { env, emptyTmp } = await makeEnv(root)
  env.PATH = emptyTmp
  cleanup(t, root, env)

  const result = await runCli(['install'], env)
  const output = result.stdout + result.stderr
  assert.equal(result.code, 0, output)
  assert.match(output, /No supported Agents detected/)
  const cfgPath = configPath(env, process.platform)
  assert.deepEqual(JSON.parse(await readFile(cfgPath, 'utf8')), DEFAULT_CONFIG)
  const status = await runCli(['status'], env)
  assert.match(status.stdout + status.stderr, /Daemon:\s*not running/i)
})

test('install honors CODEX_HOME for hooks and uninstall', async (t) => {
  const root = await tempRoot()
  const { home, env } = await makeEnv(root)
  const customHome = join(root, 'custom-codex-home')
  await mkdir(customHome, { recursive: true })
  env.CODEX_HOME = customHome
  cleanup(t, root, env)

  const install = await runCli(['install'], env)
  assert.equal(install.code, 0, install.stdout + install.stderr)
  const hooksPath = join(customHome, 'hooks.json')
  assert.equal((await readFile(hooksPath, 'utf8')).includes('agent-presence hook codex'), true)
  assert.equal(existsSync(join(home, '.codex')), false)

  const uninstall = await runCli(['uninstall'], env)
  assert.equal(uninstall.code, 0, uninstall.stdout + uninstall.stderr)
  assert.equal((await readFile(hooksPath, 'utf8')).includes('agent-presence hook codex'), false)
})

test('on/off flip config.enabled and off stops the daemon and ignores Hook Events', async (t) => {
  const root = await tempRoot()
  const { home, env } = await makeEnv(root)
  await mkdir(join(home, '.codex'), { recursive: true })
  cleanup(t, root, env)

  const install = await runCli(['install'], env)
  assert.equal(install.code, 0, install.stdout + install.stderr)

  const off = await runCli(['off'], env)
  assert.equal(off.code, 0, off.stdout + off.stderr)
  const cfgPath = configPath(env, process.platform)
  assert.equal(JSON.parse(await readFile(cfgPath, 'utf8')).enabled, false)
  const status = await runCli(['status'], env)
  assert.match(status.stdout + status.stderr, /Daemon:\s*not running/i)

  await mkdir(env.XDG_RUNTIME_DIR, { recursive: true })
  const socketPath = agentPresenceSocketPath(env, process.platform)
  const lines = []
  const server = net.createServer((socket) => {
    socket.on('data', (chunk) => {
      lines.push(chunk.toString('utf8'))
    })
    socket.on('error', () => {})
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(socketPath, () => resolve())
  })
  try {
    const hook = await runCli(['hook', 'claude-code'], env, claudeFixture)
    assert.equal(hook.code, 0, hook.stderr)
    assert.equal(hook.stdout.trim(), '{}')
    await delay(100)
    assert.equal(lines.length, 0)
  } finally {
    await new Promise((resolve) => server.close(() => resolve()))
    if (process.platform !== 'win32') await rm(socketPath, { force: true })
  }

  const on = await runCli(['on'], env)
  assert.equal(on.code, 0, on.stdout + on.stderr)
  assert.equal(JSON.parse(await readFile(cfgPath, 'utf8')).enabled, true)
})
