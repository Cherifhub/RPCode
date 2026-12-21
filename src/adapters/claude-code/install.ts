import { existsSync } from 'node:fs'
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { InstallContext, InstallResult } from '../types.js'

export const HOOK_COMMAND = 'rpcode hook claude-code'

export const CLAUDE_CODE_EVENTS = [
  'SessionStart',
  'UserPromptSubmit',
  'PreToolUse',
  'PostToolUse',
  'Stop',
  'SessionEnd',
] as const

type JsonObject = Record<string, unknown>

function isPlainObject(value: unknown): value is JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function settingsPath(ctx: InstallContext): string {
  return join(ctx.configDir, '.claude', 'settings.json')
}

function isRpcHook(hook: unknown): boolean {
  if (!isPlainObject(hook)) return false
  return hook.type === 'command' && hook.command === HOOK_COMMAND
}

function groupHasRpcHook(group: unknown): boolean {
  if (!isPlainObject(group) || !Array.isArray(group.hooks)) return false
  return group.hooks.some(isRpcHook)
}

async function readSettings(path: string): Promise<{ settings: JsonObject; raw: string | null }> {
  let raw: string
  try {
    raw = await readFile(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return { settings: {}, raw: null }
    }
    throw error
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error(`rpcode: ${path} is not valid JSON`)
  }
  if (!isPlainObject(parsed)) {
    throw new Error(`rpcode: ${path} must contain a JSON object`)
  }
  return { settings: parsed, raw }
}

function readHooks(settings: JsonObject): JsonObject {
  if (settings.hooks === undefined) return {}
  if (!isPlainObject(settings.hooks)) {
    throw new Error('rpcode: settings.json "hooks" must be an object')
  }
  return settings.hooks
}

function readEventArray(hooks: JsonObject, event: string): unknown[] {
  const value = hooks[event]
  if (value === undefined) return []
  if (!Array.isArray(value)) {
    throw new Error(`rpcode: settings.json "hooks.${event}" must be an array`)
  }
  return value
}

async function atomicWrite(path: string, contents: string): Promise<void> {
  const dir = dirname(path)
  const tmp = join(dir, `.settings.json.rpcode-tmp-${process.pid}-${Date.now()}`)
  await mkdir(dir, { recursive: true })
  try {
    await writeFile(tmp, contents, 'utf8')
    await rename(tmp, path)
  } catch (error) {
    try {
      await unlink(tmp)
    } catch {}
    throw error
  }
}

async function writeBackup(path: string, raw: string): Promise<string> {
  let stamp = Date.now()
  let backupPath = `${path}.rpcode-bak.${stamp}`
  while (existsSync(backupPath)) {
    stamp += 1
    backupPath = `${path}.rpcode-bak.${stamp}`
  }
  await writeFile(backupPath, raw, 'utf8')
  return backupPath
}

export async function installClaudeCode(ctx: InstallContext): Promise<InstallResult> {
  const configPath = settingsPath(ctx)
  const { settings, raw } = await readSettings(configPath)
  const hooks = readHooks(settings)

  const mergedHooks: JsonObject = {}
  for (const [event, value] of Object.entries(hooks)) {
    if (typeof value === 'undefined') continue
    mergedHooks[event] = value
  }

  let changed = false
  for (const event of CLAUDE_CODE_EVENTS) {
    const existing = readEventArray(hooks, event)
    if (existing.some(groupHasRpcHook)) continue
    mergedHooks[event] = [
      ...existing,
      { matcher: '', hooks: [{ type: 'command', command: HOOK_COMMAND }] },
    ]
    changed = true
  }

  if (!changed) {
    return { configPath, backupPath: null, notes: [] }
  }

  const merged: JsonObject = { ...settings, hooks: mergedHooks }
  const contents = `${JSON.stringify(merged, null, 2)}\n`
  const rawBefore = raw
  let backupPath: string | null = null

  if (ctx.dryRun) {
    return { configPath, backupPath: null, notes: [] }
  }

  if (rawBefore !== null) {
    backupPath = await writeBackup(configPath, rawBefore)
  }
  await atomicWrite(configPath, contents)

  return { configPath, backupPath, notes: [] }
}

export async function uninstallClaudeCode(ctx: InstallContext): Promise<void> {
  const configPath = settingsPath(ctx)
  const { settings } = await readSettings(configPath)
  if (settings.hooks === undefined) return
  const hooks = readHooks(settings)

  const mergedHooks: JsonObject = {}
  let changed = false

  for (const [event, value] of Object.entries(hooks)) {
    if (typeof value === 'undefined') continue
    if (!Array.isArray(value)) {
      mergedHooks[event] = value
      continue
    }

    const groups: unknown[] = []
    for (const group of value) {
      if (!isPlainObject(group) || !Array.isArray(group.hooks)) {
        groups.push(group)
        continue
      }
      const remaining = group.hooks.filter((hook) => !isRpcHook(hook))
      if (remaining.length === group.hooks.length) {
        groups.push(group)
        continue
      }
      changed = true
      if (remaining.length > 0) {
        groups.push({ ...group, hooks: remaining })
      }
    }

    if (groups.length > 0) {
      mergedHooks[event] = groups
    }
  }

  if (!changed) return

  const merged: JsonObject = { ...settings }
  if (Object.keys(mergedHooks).length > 0) {
    merged.hooks = mergedHooks
  } else {
    delete merged.hooks
  }

  if (ctx.dryRun) return

  const contents = `${JSON.stringify(merged, null, 2)}\n`
  await atomicWrite(configPath, contents)
}
