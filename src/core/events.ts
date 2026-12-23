export type EventType =
  | 'session.started'
  | 'prompt.submitted'
  | 'tool.started'
  | 'tool.finished'
  | 'turn.finished'
  | 'session.ended'

export interface AgentPresenceEvent {
  version: 1
  agent: string
  sessionId: string
  type: EventType
  model?: string
  project?: string
  tool?: string
  time: number
}

const EVENT_TYPES: ReadonlySet<string> = new Set<EventType>([
  'session.started',
  'prompt.submitted',
  'tool.started',
  'tool.finished',
  'turn.finished',
  'session.ended',
])

function nonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value : null
}

function basename(value: string): string {
  const parts = value.split(/[\\/]/).filter((part) => part.length > 0)
  return parts.length > 0 ? parts[parts.length - 1] : ''
}

export function validateEvent(input: unknown): AgentPresenceEvent | null {
  try {
    if (input === null || typeof input !== 'object' || Array.isArray(input)) return null
    const raw = input as Record<string, unknown>
    if (raw.version !== 1) return null
    const agent = nonEmptyString(raw.agent)
    const sessionId = nonEmptyString(raw.sessionId)
    if (agent === null || sessionId === null) return null
    if (typeof raw.type !== 'string' || !EVENT_TYPES.has(raw.type)) return null
    if (typeof raw.time !== 'number' || !Number.isFinite(raw.time)) return null

    const event: AgentPresenceEvent = {
      version: 1,
      agent,
      sessionId,
      type: raw.type as EventType,
      time: raw.time,
    }

    const model = nonEmptyString(raw.model)
    if (model !== null) event.model = model

    const project = nonEmptyString(raw.project)
    if (project !== null) {
      const name = basename(project)
      if (name.length > 0) event.project = name
    }

    const tool = nonEmptyString(raw.tool)
    if (tool !== null) event.tool = tool

    return event
  } catch {
    return null
  }
}
