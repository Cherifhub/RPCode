import type { AgentPresenceEvent } from '../core/events.js'

export interface Detection {
  detected: boolean
  signals: string[]
  configPath: string
}

export interface InstallContext {
  configDir: string
  dryRun: boolean
  env?: NodeJS.ProcessEnv
}

export interface InstallResult {
  configPath: string
  backupPath: string | null
  notes: string[]
}

export interface AgentAdapter {
  id: string
  label: string
  detect(env?: NodeJS.ProcessEnv): Promise<Detection>
  install(ctx: InstallContext): Promise<InstallResult>
  uninstall(ctx: InstallContext): Promise<void>
  translate(payload: unknown): AgentPresenceEvent | null
}
