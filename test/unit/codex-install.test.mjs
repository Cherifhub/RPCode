import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { codexAdapter } from '../../dist/adapters/codex/index.js'
import { detectCodex } from '../../dist/adapters/codex/detect.js'
import { HOOK_COMMAND } from '../../dist/adapters/codex/install.js'

const EVENTS = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'Stop', 'SessionEnd']
const TRUST_NOTE = 'Codex: run /hooks and trust Agent Presence'

async function tempDir(t) {
  const dir = await mkdtemp(join(tmpdir(), 'agent-presence-codex-test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}

function isRpcGroup(group) {
  return (
    group?.matcher === '' &&
    Array.isArray(group?.hooks) &&
    group.hooks.length === 1 &&
    group.hooks[0]?.type === 'command' &&
    group.hooks[0]?.command === HOOK_COMMAND
  )
}

test('HOOK_COMMAND is the frozen Codex hook string', () => {
  assert.equal(HOOK_COMMAND, 'agent-presence hook codex')
})

test('detect uses CODEX_HOME, ~/.codex, or a codex binary on PATH', async (t) => {
  const root = await tempDir(t)
  const emptyPath = join(root, 'empty-bin')
  await mkdir(emptyPath)

  const missing = await detectCodex({ HOME: root, PATH: emptyPath }, process.platform)
  assert.equal(missing.detected, false)
  assert.deepEqual(missing.signals, [])
  assert.equal(missing.configPath, join(root, '.codex', 'hooks.json'))

  await mkdir(join(root, '.codex'))
  const byDir = await detectCodex({ HOME: root, PATH: emptyPath }, process.platform)
  assert.equal(byDir.detected, true)
  assert.ok(byDir.signals.some((s) => s.includes('.codex')))
  assert.equal(byDir.configPath, join(root, '.codex', 'hooks.json'))

  const customHome = join(root, 'custom-codex-home')
  await mkdir(customHome)
  const byCodexHome = await detectCodex(
    { HOME: join(root, 'other'), CODEX_HOME: customHome, PATH: emptyPath },
    process.platform,
  )
  assert.equal(byCodexHome.detected, true)
  assert.equal(byCodexHome.configPath, join(customHome, 'hooks.json'))

  const root2 = await tempDir(t)
  const bin = join(root2, 'bin')
  await mkdir(bin)
  const binary = join(bin, process.platform === 'win32' ? 'codex.exe' : 'codex')
  await writeFile(binary, '#!/bin/sh\nexit 0\n')
  if (process.platform !== 'win32') await chmod(binary, 0o755)
  const env = { HOME: root2, PATH: bin, ...(process.platform === 'win32' ? { PATHEXT: '.EXE' } : {}) }
  const byBinary = await detectCodex(env, process.platform)
  assert.equal(byBinary.detected, true)
  assert.ok(byBinary.signals.some((s) => s.includes('codex')))
  assert.equal(byBinary.configPath, join(root2, '.codex', 'hooks.json'))
})

test('install creates hooks.json with agent-presence groups and the trust note', async (t) => {
  const root = await tempDir(t)
  const configPath = join(root, '.codex', 'hooks.json')
  const result = await codexAdapter.install({ configDir: root, dryRun: false })
  assert.equal(result.configPath, configPath)
  assert.equal(result.backupPath, null)
  assert.deepEqual(result.notes, [TRUST_NOTE])
  assert.equal(existsSync(configPath), true)

  const parsed = JSON.parse(await readFile(configPath, 'utf8'))
  assert.equal(typeof parsed.description, 'string')
  for (const event of EVENTS) {
    assert.equal(parsed.hooks[event].filter(isRpcGroup).length, 1, event)
  }
})

test('install merges one group per event, preserves user entries, and backs up existing hooks', async (t) => {
  const root = await tempDir(t)
  const codexDir = join(root, '.codex')
  await mkdir(codexDir)
  const hooksPath = join(codexDir, 'hooks.json')
  const original = {
    description: 'my hooks',
    custom: { keep: true },
    hooks: {
      SessionStart: [{ matcher: 'startup', hooks: [{ type: 'command', command: 'echo user-start' }] }],
      PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'echo user-pre' }] }],
    },
  }
  const originalText = JSON.stringify(original, null, 2) + '\n'
  await writeFile(hooksPath, originalText)

  const result = await codexAdapter.install({ configDir: root, dryRun: false })
  assert.equal(result.configPath, hooksPath)
  assert.equal(result.notes.length, 1)
  assert.equal(result.notes[0], TRUST_NOTE)
  assert.ok(result.backupPath)
  assert.ok(result.backupPath.startsWith(join(codexDir, 'hooks.json.agent-presence-bak.')))
  assert.equal(await readFile(result.backupPath, 'utf8'), originalText)

  const merged = JSON.parse(await readFile(hooksPath, 'utf8'))
  assert.equal(merged.description, 'my hooks')
  assert.deepEqual(merged.custom, { keep: true })
  assert.deepEqual(merged.hooks.SessionStart[0], original.hooks.SessionStart[0])
  assert.deepEqual(merged.hooks.PreToolUse[0], original.hooks.PreToolUse[0])
  assert.equal(merged.hooks.SessionStart.length, 2)
  assert.equal(merged.hooks.PreToolUse.length, 2)
  for (const event of EVENTS) {
    assert.equal(merged.hooks[event].filter(isRpcGroup).length, 1, event)
  }
})

test('second install is a byte-identical no-op with no new backup', async (t) => {
  const root = await tempDir(t)
  const codexDir = join(root, '.codex')
  await mkdir(codexDir)
  const hooksPath = join(codexDir, 'hooks.json')
  await writeFile(hooksPath, '{}\n')

  await codexAdapter.install({ configDir: root, dryRun: false })
  const afterFirst = await readFile(hooksPath, 'utf8')
  const filesAfterFirst = (await readdir(codexDir)).sort()

  const second = await codexAdapter.install({ configDir: root, dryRun: false })
  assert.equal(second.configPath, hooksPath)
  assert.equal(second.backupPath, null)
  assert.equal(await readFile(hooksPath, 'utf8'), afterFirst)
  assert.deepEqual((await readdir(codexDir)).sort(), filesAfterFirst)
})

test('dryRun writes nothing and leaves missing config absent', async (t) => {
  const root = await tempDir(t)
  const result = await codexAdapter.install({ configDir: root, dryRun: true })
  assert.equal(result.configPath, join(root, '.codex', 'hooks.json'))
  assert.equal(result.backupPath, null)
  assert.equal(existsSync(join(root, '.codex')), false)

  const existingRoot = await tempDir(t)
  const codexDir = join(existingRoot, '.codex')
  await mkdir(codexDir)
  const hooksPath = join(codexDir, 'hooks.json')
  await writeFile(hooksPath, '{}\n')
  const dry = await codexAdapter.install({ configDir: existingRoot, dryRun: true })
  assert.equal(dry.backupPath, null)
  assert.equal(await readFile(hooksPath, 'utf8'), '{}\n')
  assert.deepEqual(await readdir(codexDir), ['hooks.json'])
})

test('corrupt hooks.json aborts install and leaves the file byte-identical', async (t) => {
  const root = await tempDir(t)
  const codexDir = join(root, '.codex')
  await mkdir(codexDir)
  const hooksPath = join(codexDir, 'hooks.json')
  for (const content of ['{ not valid json\n', '[]\n', '{"hooks": []}\n']) {
    await writeFile(hooksPath, content)
    await assert.rejects(codexAdapter.install({ configDir: root, dryRun: false }))
    assert.equal(await readFile(hooksPath, 'utf8'), content)
    assert.deepEqual(await readdir(codexDir), ['hooks.json'])
  }
})

test('uninstall removes only agent-presence entries and preserves user settings and hooks', async (t) => {
  const root = await tempDir(t)
  const codexDir = join(root, '.codex')
  await mkdir(codexDir)
  const hooksPath = join(codexDir, 'hooks.json')
  const original = {
    description: 'my hooks',
    hooks: {
      SessionStart: [{ matcher: 'startup', hooks: [{ type: 'command', command: 'echo user-start' }] }],
      PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'echo user-pre' }] }],
    },
  }
  await writeFile(hooksPath, JSON.stringify(original, null, 2) + '\n')

  await codexAdapter.install({ configDir: root, dryRun: false })
  await codexAdapter.uninstall({ configDir: root, dryRun: false })

  const after = JSON.parse(await readFile(hooksPath, 'utf8'))
  assert.deepEqual(after, original)
  assert.equal(JSON.stringify(after).includes(HOOK_COMMAND), false)

  await codexAdapter.uninstall({ configDir: root, dryRun: false })
  assert.deepEqual(JSON.parse(await readFile(hooksPath, 'utf8')), original)
})

test('install then uninstall on a new config restores an empty object, and uninstall on missing is a no-op', async (t) => {
  const root = await tempDir(t)
  await codexAdapter.install({ configDir: root, dryRun: false })
  const hooksPath = join(root, '.codex', 'hooks.json')
  assert.ok(JSON.parse(await readFile(hooksPath, 'utf8')).hooks)
  await codexAdapter.uninstall({ configDir: root, dryRun: false })
  assert.deepEqual(JSON.parse(await readFile(hooksPath, 'utf8')), {})

  const bare = await tempDir(t)
  await codexAdapter.uninstall({ configDir: bare, dryRun: false })
  assert.equal(existsSync(join(bare, '.codex')), false)
})

test('install and uninstall honor CODEX_HOME', async (t) => {
  const root = await tempDir(t)
  const customHome = join(root, 'custom-codex-home')
  const ctx = { configDir: root, dryRun: false, env: { HOME: root, CODEX_HOME: customHome } }
  const result = await codexAdapter.install(ctx)
  const hooksPath = join(customHome, 'hooks.json')
  assert.equal(result.configPath, hooksPath)
  const parsed = JSON.parse(await readFile(hooksPath, 'utf8'))
  assert.equal(parsed.hooks.Stop.filter(isRpcGroup).length, 1)
  assert.equal(existsSync(join(root, '.codex')), false)

  await codexAdapter.uninstall(ctx)
  assert.deepEqual(JSON.parse(await readFile(hooksPath, 'utf8')), {})
})

test('uninstall strips agent-presence from a mixed group without dropping user hooks', async (t) => {
  const root = await tempDir(t)
  const codexDir = join(root, '.codex')
  await mkdir(codexDir)
  const hooksPath = join(codexDir, 'hooks.json')
  const mixed = {
    hooks: {
      Stop: [
        {
          matcher: '',
          hooks: [
            { type: 'command', command: HOOK_COMMAND },
            { type: 'command', command: 'echo user-stop' },
          ],
        },
      ],
    },
  }
  await writeFile(hooksPath, JSON.stringify(mixed, null, 2) + '\n')
  await codexAdapter.uninstall({ configDir: root, dryRun: false })
  const after = JSON.parse(await readFile(hooksPath, 'utf8'))
  assert.deepEqual(after.hooks.Stop, [
    { matcher: '', hooks: [{ type: 'command', command: 'echo user-stop' }] },
  ])
})
