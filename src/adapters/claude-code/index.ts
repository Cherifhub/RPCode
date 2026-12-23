import type { AgentPresenceEvent } from '../../core/events.js'
import type { AgentAdapter, Detection, InstallContext, InstallResult } from '../types.js'
import { detectClaudeCode } from './detect.js'
import { installClaudeCode, uninstallClaudeCode } from './install.js'
import { translateClaudeCode } from './translate.js'

export const claudeCodeAdapter: AgentAdapter = {
  id: 'claude-code',
  label: 'Claude Code',
  detect(env: NodeJS.ProcessEnv = process.env): Promise<Detection> {
    return detectClaudeCode(env)
  },
  install(ctx: InstallContext): Promise<InstallResult> {
    return installClaudeCode(ctx)
  },
  uninstall(ctx: InstallContext): Promise<void> {
    return uninstallClaudeCode(ctx)
  },
  translate(payload: unknown): AgentPresenceEvent | null {
    return translateClaudeCode(payload)
  },
}
