import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import net from 'node:net'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { opencodeAdapter } from '../../dist/adapters/opencode/index.js'
import { detectOpencode } from '../../dist/adapters/opencode/detect.js'

const sourcePluginDir = fileURLToPath(new URL('../../src/adapters/opencode/plugin/', import.meta.url))

async function tempDir(t) {
  const dir = await mkdtemp(join(tmpdir(), 'agentpresence-opencode-test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}

test('detect uses XDG_CONFIG_HOME, ~/.config, or an opencode binary on PATH', async (t) => {
  const root = await tempDir(t)
  const emptyPath = join(root, 'empty-bin')
  await mkdir(emptyPath)

  const missing = await detectOpencode({ HOME: root, PATH: emptyPath }, process.platform)
  assert.equal(missing.detected, false)
  assert.deepEqual(missing.signals, [])
  assert.equal(missing.configPath, join(root, '.config', 'opencode'))

  await mkdir(join(root, '.config', 'opencode'), { recursive: true })
  const byDir = await detectOpencode({ HOME: root, PATH: emptyPath }, process.platform)
  assert.equal(byDir.detected, true)
  assert.ok(byDir.signals.some((s) => s.includes('opencode')))
  assert.equal(byDir.configPath, join(root, '.config', 'opencode'))

  const customXdg = join(root, 'custom-xdg')
  await mkdir(join(customXdg, 'opencode'), { recursive: true })
  const byXdg = await detectOpencode(
    { HOME: join(root, 'other'), XDG_CONFIG_HOME: customXdg, PATH: emptyPath },
    process.platform,
  )
  assert.equal(byXdg.detected, true)
  assert.equal(byXdg.configPath, join(customXdg, 'opencode'))

  const root2 = await tempDir(t)
  const bin = join(root2, 'bin')
  await mkdir(bin)
  const binary = join(bin, process.platform === 'win32' ? 'opencode.exe' : 'opencode')
  await writeFile(binary, '#!/bin/sh\nexit 0\n')
  if (process.platform !== 'win32') await chmod(binary, 0o755)
  const env = { HOME: root2, PATH: bin, ...(process.platform === 'win32' ? { PATHEXT: '.EXE' } : {}) }
  const byBinary = await detectOpencode(env, process.platform)
  assert.equal(byBinary.detected, true)
  assert.ok(byBinary.signals.some((s) => s.includes('opencode')))
  assert.equal(byBinary.configPath, join(root2, '.config', 'opencode'))
})

test('install copies both plugin files byte-identically into <configDir>/opencode/plugins/agentpresence', async (t) => {
  const root = await tempDir(t)
  const target = join(root, 'opencode', 'plugins', 'agentpresence')
  const sibling = join(root, 'opencode', 'plugins', 'other')
  await mkdir(sibling, { recursive: true })
  await writeFile(join(sibling, 'index.ts'), '// user plugin\n')

  const result = await opencodeAdapter.install({ configDir: root, dryRun: false })
  assert.equal(result.configPath, target)
  assert.equal(result.backupPath, null)
  assert.deepEqual(result.notes, [])

  assert.deepEqual((await readdir(target)).sort(), ['index.ts', 'socket-client.mjs'])
  for (const file of ['index.ts', 'socket-client.mjs']) {
    const source = await readFile(join(sourcePluginDir, file))
    const installed = await readFile(join(target, file))
    assert.deepEqual(installed, source, file)
  }
  assert.equal(await readFile(join(sibling, 'index.ts'), 'utf8'), '// user plugin\n')
})

test('second install is a byte-identical no-op that leaves mtimes untouched', async (t) => {
  const root = await tempDir(t)
  const target = join(root, 'opencode', 'plugins', 'agentpresence')
  await opencodeAdapter.install({ configDir: root, dryRun: false })
  const before = {}
  for (const file of ['index.ts', 'socket-client.mjs']) {
    const info = await stat(join(target, file))
    before[file] = {
      mtimeMs: info.mtimeMs,
      bytes: await readFile(join(target, file)),
    }
  }

  await new Promise((resolve) => setTimeout(resolve, 25))
  const second = await opencodeAdapter.install({ configDir: root, dryRun: false })
  assert.equal(second.configPath, target)
  assert.equal(second.backupPath, null)
  assert.deepEqual((await readdir(target)).sort(), ['index.ts', 'socket-client.mjs'])
  for (const file of ['index.ts', 'socket-client.mjs']) {
    const info = await stat(join(target, file))
    assert.equal(info.mtimeMs, before[file].mtimeMs, file)
    assert.deepEqual(await readFile(join(target, file)), before[file].bytes, file)
  }
})

test('dryRun writes nothing and creates no directories', async (t) => {
  const root = await tempDir(t)
  const result = await opencodeAdapter.install({ configDir: root, dryRun: true })
  assert.equal(result.configPath, join(root, 'opencode', 'plugins', 'agentpresence'))
  assert.equal(result.backupPath, null)
  assert.equal(result.notes.length, 0)
  assert.equal(existsSync(join(root, 'opencode')), false)
})

test('uninstall removes only the agentpresence plugin dir; dryRun keeps it', async (t) => {
  const root = await tempDir(t)
  const target = join(root, 'opencode', 'plugins', 'agentpresence')
  const sibling = join(root, 'opencode', 'plugins', 'other')
  await mkdir(sibling, { recursive: true })
  await writeFile(join(sibling, 'index.ts'), '// user plugin\n')
  await opencodeAdapter.install({ configDir: root, dryRun: false })

  await opencodeAdapter.uninstall({ configDir: root, dryRun: true })
  assert.equal(existsSync(join(target, 'index.ts')), true)

  await opencodeAdapter.uninstall({ configDir: root, dryRun: false })
  assert.equal(existsSync(target), false)
  assert.equal(await readFile(join(sibling, 'index.ts'), 'utf8'), '// user plugin\n')
  assert.equal(existsSync(join(root, 'opencode', 'plugins')), true)

  await opencodeAdapter.uninstall({ configDir: root, dryRun: false })
  assert.equal(existsSync(target), false)

  const bare = await tempDir(t)
  await opencodeAdapter.uninstall({ configDir: bare, dryRun: false })
  assert.equal(existsSync(join(bare, 'opencode')), false)
})

test('installed socket-client mirrors the Daemon socket path and sends one JSON line', async (t) => {
  const root = await tempDir(t)
  const target = join(root, 'opencode', 'plugins', 'agentpresence')
  await opencodeAdapter.install({ configDir: root, dryRun: false })
  const clientUrl = pathToFileURL(join(target, 'socket-client.mjs')).href
  const { sendEvent, agentpresenceSocketPath } = await import(clientUrl)

  assert.equal(agentpresenceSocketPath({ XDG_RUNTIME_DIR: '/run/user/1000' }, 'linux'), '/run/user/1000/agentpresence.sock')
  assert.equal(agentpresenceSocketPath({ HOME: '/home/alice' }, 'linux'), '/home/alice/.local/share/agentpresence/agentpresence.sock')
  assert.equal(agentpresenceSocketPath({}, 'win32'), '\\\\.\\pipe\\agentpresence')

  const socketPath =
    process.platform === 'win32'
      ? `\\\\.\\pipe\\agentpresence-opencode-${process.pid}-${randomUUID()}`
      : join(root, 'daemon.sock')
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
  })

  const event = {
    version: 1,
    agent: 'opencode',
    sessionId: 'ses-plugin-1',
    type: 'prompt.submitted',
    time: 123,
  }
  const ok = await sendEvent(event, { socketPath, spawn: false })
  assert.equal(ok, true)
  const deadline = Date.now() + 1000
  while (lines.length === 0 && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  assert.equal(lines.length, 1)
  assert.deepEqual(JSON.parse(lines[0]), event)
  assert.equal(await sendEvent(event, { socketPath: `${socketPath}-missing`, spawn: false }), false)
})

test('installed socket-client honors disabled config, XDG_CONFIG_HOME, and AGENTPRESENCE_DISABLED', async (t) => {
  const root = await tempDir(t)
  const target = join(root, 'opencode', 'plugins', 'agentpresence')
  await opencodeAdapter.install({ configDir: root, dryRun: false })
  const clientUrl = pathToFileURL(join(target, 'socket-client.mjs')).href
  const { isDisabled, agentpresenceConfigPath } = await import(clientUrl)

  const home = join(root, 'home')
  await mkdir(home)
  assert.equal(agentpresenceConfigPath({ HOME: home }, 'linux'), join(home, '.config', 'agentpresence', 'config.json'))
  assert.equal(
    agentpresenceConfigPath({ XDG_CONFIG_HOME: join(root, 'xdg') }, 'linux'),
    join(root, 'xdg', 'agentpresence', 'config.json'),
  )
  assert.equal(
    agentpresenceConfigPath({ APPDATA: 'C:\\Users\\alice\\AppData\\Roaming' }, 'win32'),
    'C:\\Users\\alice\\AppData\\Roaming\\agentpresence\\config.json',
  )

  const env = { HOME: home }
  assert.equal(isDisabled({ env, platform: 'linux' }), false)
  const cfgDir = join(home, '.config', 'agentpresence')
  await mkdir(cfgDir, { recursive: true })
  const cfgPath = join(cfgDir, 'config.json')
  await writeFile(cfgPath, JSON.stringify({ enabled: false }))
  assert.equal(isDisabled({ env, platform: 'linux' }), true)
  assert.equal(isDisabled({ env: { ...env, AGENTPRESENCE_DISABLED: '1' }, platform: 'linux' }), true)

  await writeFile(cfgPath, JSON.stringify({ enabled: true }))
  assert.equal(isDisabled({ env, platform: 'linux' }), false)

  const xdg = join(root, 'xdg')
  await mkdir(join(xdg, 'agentpresence'), { recursive: true })
  await writeFile(join(xdg, 'agentpresence', 'config.json'), JSON.stringify({ enabled: false }))
  assert.equal(isDisabled({ env: { ...env, XDG_CONFIG_HOME: xdg }, platform: 'linux' }), true)

  await writeFile(cfgPath, '{ invalid')
  assert.equal(isDisabled({ env, platform: 'linux' }), false)
})
