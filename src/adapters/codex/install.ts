import { basename, join } from 'node:path'
import {
  backupFile,
  installHookGroups,
  readJsonFile,
  removeHookGroups,
  writeJsonAtomic,
} from '../../lib/json.js'
import type { InstallContext, InstallResult } from '../types.js'

export const HOOK_COMMAND = 'agent-presence hook codex'
export const TRUST_NOTE = 'Codex: run /hooks and trust Agent Presence'
export const HOOKS_DESCRIPTION = 'Agent Presence hooks'

export const CODEX_EVENTS = [
  'SessionStart',
  'UserPromptSubmit',
  'PreToolUse',
  'PostToolUse',
  'Stop',
  'SessionEnd',
] as const

function hooksPath(ctx: InstallContext): string {
  const codexHome = ctx.env?.CODEX_HOME
  if (typeof codexHome === 'string' && codexHome.length > 0) {
    const trimmed = codexHome.replace(/\/+$/, '')
    return join(trimmed.length > 0 ? trimmed : '/', 'hooks.json')
  }
  const dir = basename(ctx.configDir) === '.codex' ? ctx.configDir : join(ctx.configDir, '.codex')
  return join(dir, 'hooks.json')
}

export async function installCodex(ctx: InstallContext): Promise<InstallResult> {
  const configPath = hooksPath(ctx)
  const file = await readJsonFile(configPath)
  const { merged: withHooks, changed } = installHookGroups(file.value ?? {}, CODEX_EVENTS, HOOK_COMMAND)
  const notes = [TRUST_NOTE]

  if (!changed) {
    return { configPath, backupPath: null, notes }
  }

  const merged =
    file.raw === null && withHooks.description === undefined
      ? { description: HOOKS_DESCRIPTION, ...withHooks }
      : withHooks

  if (ctx.dryRun) {
    return { configPath, backupPath: null, notes }
  }

  let backupPath: string | null = null
  if (file.raw !== null) backupPath = await backupFile(configPath, file.raw)
  await writeJsonAtomic(configPath, merged)

  return { configPath, backupPath, notes }
}

export async function uninstallCodex(ctx: InstallContext): Promise<void> {
  const configPath = hooksPath(ctx)
  const file = await readJsonFile(configPath)
  if (file.value === null) return
  const { merged, changed } = removeHookGroups(file.value, HOOK_COMMAND, {
    descriptionToDrop: HOOKS_DESCRIPTION,
  })
  if (!changed || ctx.dryRun) return
  await writeJsonAtomic(configPath, merged)
}
