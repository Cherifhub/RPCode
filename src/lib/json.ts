import { existsSync } from 'node:fs'
import {
  chmod,
  lstat,
  mkdir,
  readFile,
  readlink,
  realpath,
  rename,
  stat,
  unlink,
  writeFile,
} from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'

export type JsonObject = Record<string, unknown>

export interface JsonFile {
  value: JsonObject | null
  raw: string | null
}

export function isPlainObject(value: unknown): value is JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export async function readJsonFile(path: string): Promise<JsonFile> {
  let raw: string
  try {
    raw = await readFile(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return { value: null, raw: null }
    }
    throw error
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error(`agent-presence: ${path} is not valid JSON`)
  }
  if (!isPlainObject(parsed)) {
    throw new Error(`agent-presence: ${path} must contain a JSON object`)
  }
  return { value: parsed, raw }
}

export function readHooksObject(settings: JsonObject): JsonObject {
  if (settings.hooks === undefined) return {}
  if (!isPlainObject(settings.hooks)) {
    throw new Error('agent-presence: settings "hooks" must be an object')
  }
  return settings.hooks
}

export function readEventGroups(hooks: JsonObject, event: string): unknown[] {
  const value = hooks[event]
  if (value === undefined) return []
  if (!Array.isArray(value)) {
    throw new Error(`agent-presence: settings "hooks.${event}" must be an array`)
  }
  return value
}

export function isRpcHook(hook: unknown, command: string): boolean {
  if (!isPlainObject(hook)) return false
  return hook.type === 'command' && hook.command === command
}

function groupHasRpcHook(group: unknown, command: string): boolean {
  if (!isPlainObject(group) || !Array.isArray(group.hooks)) return false
  return group.hooks.some((hook) => isRpcHook(hook, command))
}

export function installHookGroups(
  settings: JsonObject,
  events: readonly string[],
  command: string,
): { merged: JsonObject; changed: boolean } {
  const hooks = readHooksObject(settings)
  const mergedHooks: JsonObject = {}
  for (const [event, value] of Object.entries(hooks)) {
    if (typeof value === 'undefined') continue
    mergedHooks[event] = value
  }

  let changed = false
  for (const event of events) {
    const existing = readEventGroups(hooks, event)
    if (existing.some((group) => groupHasRpcHook(group, command))) continue
    mergedHooks[event] = [
      ...existing,
      { matcher: '', hooks: [{ type: 'command', command }] },
    ]
    changed = true
  }

  if (!changed) return { merged: settings, changed: false }
  return { merged: { ...settings, hooks: mergedHooks }, changed: true }
}

export function removeHookGroups(
  settings: JsonObject,
  command: string,
  options: { descriptionToDrop?: string } = {},
): { merged: JsonObject; changed: boolean } {
  if (settings.hooks === undefined) return { merged: settings, changed: false }
  const hooks = readHooksObject(settings)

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
      const remaining = group.hooks.filter((hook) => !isRpcHook(hook, command))
      if (remaining.length === group.hooks.length) {
        groups.push(group)
        continue
      }
      changed = true
      if (remaining.length > 0) {
        groups.push({ ...group, hooks: remaining })
      }
    }

    if (groups.length > 0) mergedHooks[event] = groups
  }

  if (!changed) return { merged: settings, changed: false }

  const merged: JsonObject = { ...settings }
  if (Object.keys(mergedHooks).length > 0) {
    merged.hooks = mergedHooks
  } else {
    delete merged.hooks
  }
  if (
    options.descriptionToDrop !== undefined &&
    merged.hooks === undefined &&
    merged.description === options.descriptionToDrop
  ) {
    delete merged.description
  }
  return { merged, changed: true }
}

interface WritableTarget {
  path: string
  mode: number | null
}

async function resolveWritableTarget(path: string): Promise<WritableTarget> {
  try {
    const resolved = await realpath(path)
    const info = await stat(resolved)
    return { path: resolved, mode: info.mode & 0o777 }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }

  try {
    const info = await lstat(path)
    if (info.isSymbolicLink()) {
      const target = resolve(dirname(path), await readlink(path))
      try {
        const targetInfo = await stat(target)
        return { path: target, mode: targetInfo.mode & 0o777 }
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
        return { path: target, mode: null }
      }
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }

  return { path, mode: null }
}

export async function writeJsonAtomic(path: string, value: JsonObject): Promise<void> {
  const target = await resolveWritableTarget(path)
  const dir = dirname(target.path)
  const tmp = join(dir, `.agent-presence-tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  await mkdir(dir, { recursive: true })
  try {
    await writeFile(tmp, `${JSON.stringify(value, null, 2)}\n`, {
      encoding: 'utf8',
      mode: target.mode ?? 0o666,
    })
    if (target.mode !== null) await chmod(tmp, target.mode)
    await rename(tmp, target.path)
  } catch (error) {
    try {
      await unlink(tmp)
    } catch {}
    throw error
  }
}

export async function backupFile(path: string, raw: string): Promise<string> {
  let mode = 0o600
  try {
    mode = (await stat(path)).mode & 0o777
  } catch {}
  let stamp = Date.now()
  let backupPath = `${path}.agent-presence-bak.${stamp}`
  while (existsSync(backupPath)) {
    stamp += 1
    backupPath = `${path}.agent-presence-bak.${stamp}`
  }
  await writeFile(backupPath, raw, { encoding: 'utf8', mode })
  await chmod(backupPath, mode)
  return backupPath
}
