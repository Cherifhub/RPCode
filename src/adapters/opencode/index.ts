import type { AgentPresenceEvent } from '../../core/events.js'
import type { AgentAdapter, Detection, InstallContext, InstallResult } from '../types.js'
import { detectOpencode } from './detect.js'
import { installOpencode, uninstallOpencode } from './install.js'
import { translateOpencode } from './translate.js'

export const opencodeAdapter: AgentAdapter = {
  id: 'opencode',
  label: 'OpenCode',
  detect(env: NodeJS.ProcessEnv = process.env): Promise<Detection> {
    return detectOpencode(env)
  },
  install(ctx: InstallContext): Promise<InstallResult> {
    return installOpencode(ctx)
  },
  uninstall(ctx: InstallContext): Promise<void> {
    return uninstallOpencode(ctx)
  },
  translate(payload: unknown): AgentPresenceEvent | null {
    return translateOpencode(payload)
  },
}
