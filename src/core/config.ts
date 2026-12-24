export interface AgentPresenceConfig {
  enabled: boolean
  clientId: string | null
  discordIpcPath: string | null
  shareProject: boolean
  shareModel: boolean
  shareTool: boolean
  staleMinutes: number
}

export const DEFAULT_CLIENT_ID = '1584839578198482977'

export const DEFAULT_CONFIG: AgentPresenceConfig = Object.freeze({
  enabled: true,
  clientId: DEFAULT_CLIENT_ID,
  discordIpcPath: null,
  shareProject: false,
  shareModel: false,
  shareTool: false,
  staleMinutes: 10,
})

function asRecord(raw: unknown): Record<string, unknown> {
  return raw !== null && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {}
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback
}

function nonEmpty(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

function positiveMinutes(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback
}

export function resolveConfig(
  raw: unknown,
  env: Record<string, string | undefined> = {},
): AgentPresenceConfig {
  const input = asRecord(raw)

  let enabled = bool(input.enabled, DEFAULT_CONFIG.enabled)
  if (env.AGENT_PRESENCE_DISABLED === '1') enabled = false

  const clientId =
    nonEmpty(env.AGENT_PRESENCE_CLIENT_ID) ?? nonEmpty(input.clientId) ?? DEFAULT_CONFIG.clientId
  const discordIpcPath =
    nonEmpty(env.DISCORD_IPC_PATH) ??
    nonEmpty(input.discordIpcPath) ??
    DEFAULT_CONFIG.discordIpcPath

  return {
    enabled,
    clientId,
    discordIpcPath,
    shareProject: bool(input.shareProject, DEFAULT_CONFIG.shareProject),
    shareModel: bool(input.shareModel, DEFAULT_CONFIG.shareModel),
    shareTool: bool(input.shareTool, DEFAULT_CONFIG.shareTool),
    staleMinutes: positiveMinutes(input.staleMinutes, DEFAULT_CONFIG.staleMinutes),
  }
}
