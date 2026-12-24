import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { chmod, lstat, mkdir, mkdtemp, readdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { claudeCodeAdapter } from '../../dist/adapters/claude-code/index.js'
import { detectClaudeCode } from '../../dist/adapters/claude-code/detect.js'
import { HOOK_COMMAND } from '../../dist/adapters/claude-code/install.js'

const EVENTS = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'Stop', 'SessionEnd']

async function tempDir(t) {
  const dir = await mkdtemp(join(tmpdir(), 'agent-presence-claude-test-'))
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

test('HOOK_COMMAND is the frozen Claude Code hook string', () => {
  assert.equal(HOOK_COMMAND, 'agent-presence hook claude-code')
})

test('detect uses ~/.claude or a claude binary on PATH', async (t) => {
  const root = await tempDir(t)
  const emptyPath = join(root, 'empty-bin')
  await mkdir(emptyPath)

  const missing = await detectClaudeCode({ HOME: root, PATH: emptyPath }, process.platform)
  assert.equal(missing.detected, false)
  assert.deepEqual(missing.signals, [])
  assert.equal(missing.configPath, join(root, '.claude', 'settings.json'))

  await mkdir(join(root, '.claude'))
  const byDir = await detectClaudeCode({ HOME: root, PATH: emptyPath }, process.platform)
  assert.equal(byDir.detected, true)
  assert.ok(byDir.signals.some((s) => s.includes('.claude')))
  assert.equal(byDir.configPath, join(root, '.claude', 'settings.json'))

  const root2 = await tempDir(t)
  const bin = join(root2, 'bin')
  await mkdir(bin)
  const binary = join(bin, process.platform === 'win32' ? 'claude.exe' : 'claude')
  await writeFile(binary, '#!/bin/sh\nexit 0\n')
  if (process.platform !== 'win32') await chmod(binary, 0o755)
  const env = { HOME: root2, PATH: bin, ...(process.platform === 'win32' ? { PATHEXT: '.EXE' } : {}) }
  const byBinary = await detectClaudeCode(env, process.platform)
  assert.equal(byBinary.detected, true)
  assert.ok(byBinary.signals.some((s) => s.includes('claude')))
  assert.equal(byBinary.configPath, join(root2, '.claude', 'settings.json'))
})

test('install merges one group per event, preserves user entries, and backs up existing settings', async (t) => {
  const root = await tempDir(t)
  const claudeDir = join(root, '.claude')
  await mkdir(claudeDir)
  const settingsPath = join(claudeDir, 'settings.json')
  const original = {
    model: 'sonnet',
    custom: { keep: true },
    hooks: {
      SessionStart: [{ matcher: 'startup', hooks: [{ type: 'command', command: 'echo user-start' }] }],
      PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'echo user-pre' }] }],
    },
  }
  const originalText = JSON.stringify(original, null, 2) + '\n'
  await writeFile(settingsPath, originalText)

  const result = await claudeCodeAdapter.install({ configDir: root, dryRun: false })
  assert.equal(result.configPath, settingsPath)
  assert.ok(result.backupPath)
  assert.ok(result.backupPath.startsWith(join(claudeDir, 'settings.json.agent-presence-bak.')))
  assert.equal(await readFile(result.backupPath, 'utf8'), originalText)
  assert.deepEqual(result.notes, [])

  const merged = JSON.parse(await readFile(settingsPath, 'utf8'))
  assert.equal(merged.model, 'sonnet')
  assert.deepEqual(merged.custom, { keep: true })
  assert.deepEqual(merged.hooks.SessionStart[0], original.hooks.SessionStart[0])
  assert.deepEqual(merged.hooks.PreToolUse[0], original.hooks.PreToolUse[0])
  assert.equal(merged.hooks.SessionStart.length, 2)
  assert.equal(merged.hooks.PreToolUse.length, 2)

  for (const event of EVENTS) {
    assert.ok(Array.isArray(merged.hooks[event]), event)
    const ours = merged.hooks[event].filter(isRpcGroup)
    assert.equal(ours.length, 1, event)
    assert.deepEqual(ours[0], {
      matcher: '',
      hooks: [{ type: 'command', command: HOOK_COMMAND }],
    })
  }
})

test('second install is a byte-identical no-op with no new backup', async (t) => {
  const root = await tempDir(t)
  const claudeDir = join(root, '.claude')
  await mkdir(claudeDir)
  const settingsPath = join(claudeDir, 'settings.json')
  await writeFile(settingsPath, '{}\n')

  await claudeCodeAdapter.install({ configDir: root, dryRun: false })
  const afterFirst = await readFile(settingsPath, 'utf8')
  const filesAfterFirst = (await readdir(claudeDir)).sort()

  const second = await claudeCodeAdapter.install({ configDir: root, dryRun: false })
  assert.equal(second.configPath, settingsPath)
  assert.equal(second.backupPath, null)
  assert.deepEqual(second.notes, [])
  assert.equal(await readFile(settingsPath, 'utf8'), afterFirst)
  assert.deepEqual((await readdir(claudeDir)).sort(), filesAfterFirst)
})

test('install creates settings and .claude directory when missing, without a backup', async (t) => {
  const root = await tempDir(t)
  const settingsPath = join(root, '.claude', 'settings.json')
  const result = await claudeCodeAdapter.install({ configDir: root, dryRun: false })
  assert.equal(result.configPath, settingsPath)
  assert.equal(result.backupPath, null)
  assert.equal(existsSync(settingsPath), true)
  const parsed = JSON.parse(await readFile(settingsPath, 'utf8'))
  for (const event of EVENTS) {
    assert.equal(parsed.hooks[event].filter(isRpcGroup).length, 1)
  }
})

test('dryRun writes nothing and leaves missing config absent', async (t) => {
  const root = await tempDir(t)
  const result = await claudeCodeAdapter.install({ configDir: root, dryRun: true })
  assert.equal(result.configPath, join(root, '.claude', 'settings.json'))
  assert.equal(result.backupPath, null)
  assert.equal(existsSync(join(root, '.claude')), false)

  const existingRoot = await tempDir(t)
  const claudeDir = join(existingRoot, '.claude')
  await mkdir(claudeDir)
  const settingsPath = join(claudeDir, 'settings.json')
  await writeFile(settingsPath, '{}\n')
  const dry = await claudeCodeAdapter.install({ configDir: existingRoot, dryRun: true })
  assert.equal(dry.backupPath, null)
  assert.equal(await readFile(settingsPath, 'utf8'), '{}\n')
  assert.deepEqual(await readdir(claudeDir), ['settings.json'])
})

test('corrupt settings.json aborts install and leaves the file byte-identical', async (t) => {
  const root = await tempDir(t)
  const claudeDir = join(root, '.claude')
  await mkdir(claudeDir)
  const settingsPath = join(claudeDir, 'settings.json')
  const corrupt = '{ not valid json\n'
  const corruptBytes = Buffer.from(corrupt)
  await writeFile(settingsPath, corruptBytes)

  await assert.rejects(claudeCodeAdapter.install({ configDir: root, dryRun: false }))
  assert.deepEqual(await readFile(settingsPath), corruptBytes)
  assert.deepEqual(await readdir(claudeDir), ['settings.json'])

  const nonObject = '[]\n'
  await writeFile(settingsPath, nonObject)
  await assert.rejects(claudeCodeAdapter.install({ configDir: root, dryRun: false }))
  assert.equal(await readFile(settingsPath, 'utf8'), nonObject)
  assert.deepEqual(await readdir(claudeDir), ['settings.json'])

  const badHooks = '{"hooks": []}\n'
  await writeFile(settingsPath, badHooks)
  await assert.rejects(claudeCodeAdapter.install({ configDir: root, dryRun: false }))
  assert.equal(await readFile(settingsPath, 'utf8'), badHooks)
  assert.deepEqual(await readdir(claudeDir), ['settings.json'])
})

test('uninstall removes only agent-presence entries, preserving user settings and hooks', async (t) => {
  const root = await tempDir(t)
  const claudeDir = join(root, '.claude')
  await mkdir(claudeDir)
  const settingsPath = join(claudeDir, 'settings.json')
  const original = {
    model: 'sonnet',
    hooks: {
      SessionStart: [{ matcher: 'startup', hooks: [{ type: 'command', command: 'echo user-start' }] }],
      PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'echo user-pre' }] }],
    },
  }
  await writeFile(settingsPath, JSON.stringify(original, null, 2) + '\n')

  await claudeCodeAdapter.install({ configDir: root, dryRun: false })
  await claudeCodeAdapter.uninstall({ configDir: root, dryRun: false })

  const after = JSON.parse(await readFile(settingsPath, 'utf8'))
  assert.deepEqual(after, original)
  assert.equal(JSON.stringify(after).includes(HOOK_COMMAND), false)

  await claudeCodeAdapter.uninstall({ configDir: root, dryRun: false })
  assert.deepEqual(JSON.parse(await readFile(settingsPath, 'utf8')), original)
})

test('install then uninstall on an empty config restores an empty object, and uninstall on missing files is a no-op', async (t) => {
  const root = await tempDir(t)
  await claudeCodeAdapter.install({ configDir: root, dryRun: false })
  const settingsPath = join(root, '.claude', 'settings.json')
  assert.ok(JSON.parse(await readFile(settingsPath, 'utf8')).hooks)
  await claudeCodeAdapter.uninstall({ configDir: root, dryRun: false })
  assert.deepEqual(JSON.parse(await readFile(settingsPath, 'utf8')), {})

  const bare = await tempDir(t)
  await claudeCodeAdapter.uninstall({ configDir: bare, dryRun: false })
  assert.equal(existsSync(join(bare, '.claude')), false)
})

test('uninstall dryRun and corrupt config leave files unchanged/untouched', async (t) => {
  const root = await tempDir(t)
  const claudeDir = join(root, '.claude')
  await mkdir(claudeDir)
  const settingsPath = join(claudeDir, 'settings.json')
  await claudeCodeAdapter.install({ configDir: root, dryRun: false })
  const installed = await readFile(settingsPath, 'utf8')
  await claudeCodeAdapter.uninstall({ configDir: root, dryRun: true })
  assert.equal(await readFile(settingsPath, 'utf8'), installed)

  const corrupt = '{broken\n'
  await writeFile(settingsPath, corrupt)
  await assert.rejects(claudeCodeAdapter.uninstall({ configDir: root, dryRun: false }))
  assert.equal(await readFile(settingsPath, 'utf8'), corrupt)
})

test('uninstall strips agent-presence from a mixed group without dropping user hooks', async (t) => {
  const root = await tempDir(t)
  const claudeDir = join(root, '.claude')
  await mkdir(claudeDir)
  const settingsPath = join(claudeDir, 'settings.json')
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
  await writeFile(settingsPath, JSON.stringify(mixed, null, 2) + '\n')
  await claudeCodeAdapter.uninstall({ configDir: root, dryRun: false })
  const after = JSON.parse(await readFile(settingsPath, 'utf8'))
  assert.deepEqual(after.hooks.Stop, [
    { matcher: '', hooks: [{ type: 'command', command: 'echo user-stop' }] },
  ])
})

test('install preserves existing file permissions and backup mode', async (t) => {
  if (process.platform === 'win32') {
    t.skip('POSIX file modes')
    return
  }
  const root = await tempDir(t)
  const claudeDir = join(root, '.claude')
  await mkdir(claudeDir)
  const settingsPath = join(claudeDir, 'settings.json')
  await writeFile(settingsPath, '{}\n', { mode: 0o600 })
  await chmod(settingsPath, 0o600)

  const result = await claudeCodeAdapter.install({ configDir: root, dryRun: false })
  assert.equal((await stat(settingsPath)).mode & 0o777, 0o600)
  assert.ok(result.backupPath)
  assert.equal((await stat(result.backupPath)).mode & 0o777, 0o600)
})

test('install follows a settings symlink instead of replacing it', async (t) => {
  if (process.platform === 'win32') {
    t.skip('symlink creation may require privileges on Windows')
    return
  }
  const root = await tempDir(t)
  const claudeDir = join(root, '.claude')
  const dotfiles = join(root, 'dotfiles')
  await mkdir(claudeDir)
  await mkdir(dotfiles)
  const target = join(dotfiles, 'settings.json')
  await writeFile(target, '{"model":"sonnet"}\n', { mode: 0o640 })
  await chmod(target, 0o640)
  const settingsPath = join(claudeDir, 'settings.json')
  await symlink(target, settingsPath)

  const result = await claudeCodeAdapter.install({ configDir: root, dryRun: false })
  assert.equal((await lstat(settingsPath)).isSymbolicLink(), true)
  const merged = JSON.parse(await readFile(target, 'utf8'))
  assert.equal(merged.model, 'sonnet')
  assert.equal(merged.hooks.SessionStart.filter(isRpcGroup).length, 1)
  assert.equal((await stat(target)).mode & 0o777, 0o640)
  assert.ok(result.backupPath)
  assert.equal(await readFile(result.backupPath, 'utf8'), '{"model":"sonnet"}\n')
})
