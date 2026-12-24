import { join } from 'node:path'
import {
  backupFile,
  installHookGroups,
  readJsonFile,
  removeHookGroups,
  writeJsonAtomic,
} from '../../lib/json.js'
import type { InstallContext, InstallResult } from '../types.js'

export const HOOK_COMMAND = 'agent-presence hook claude-code'

export const CLAUDE_CODE_EVENTS = [
  'SessionStart',
  'UserPromptSubmit',
  'PreToolUse',
  'PostToolUse',
  'Stop',
  'SessionEnd',
] as const

function settingsPath(ctx: InstallContext): string {
  return join(ctx.configDir, '.claude', 'settings.json')
}

export async function installClaudeCode(ctx: InstallContext): Promise<InstallResult> {
  const configPath = settingsPath(ctx)
  const file = await readJsonFile(configPath)
  const { merged, changed } = installHookGroups(file.value ?? {}, CLAUDE_CODE_EVENTS, HOOK_COMMAND)

  if (!changed || ctx.dryRun) {
    return { configPath, backupPath: null, notes: [] }
  }

  let backupPath: string | null = null
  if (file.raw !== null) backupPath = await backupFile(configPath, file.raw)
  await writeJsonAtomic(configPath, merged)

  return { configPath, backupPath, notes: [] }
}

export async function uninstallClaudeCode(ctx: InstallContext): Promise<void> {
  const configPath = settingsPath(ctx)
  const file = await readJsonFile(configPath)
  if (file.value === null) return
  const { merged, changed } = removeHookGroups(file.value, HOOK_COMMAND)
  if (!changed || ctx.dryRun) return
  await writeJsonAtomic(configPath, merged)
}
