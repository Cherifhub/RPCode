import type { AgentPresenceEvent } from '../../core/events.js'
import type { AgentAdapter, Detection, InstallContext, InstallResult } from '../types.js'
import { detectCodex } from './detect.js'
import { installCodex, uninstallCodex } from './install.js'
import { translateCodex } from './translate.js'

export const codexAdapter: AgentAdapter = {
  id: 'codex',
  label: 'Codex',
  detect(env: NodeJS.ProcessEnv = process.env): Promise<Detection> {
    return detectCodex(env)
  },
  install(ctx: InstallContext): Promise<InstallResult> {
    return installCodex(ctx)
  },
  uninstall(ctx: InstallContext): Promise<void> {
    return uninstallCodex(ctx)
  },
  translate(payload: unknown): AgentPresenceEvent | null {
    return translateCodex(payload)
  },
}
