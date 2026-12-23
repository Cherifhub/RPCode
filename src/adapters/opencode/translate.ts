import type { EventType, AgentPresenceEvent } from '../../core/events.js'

const V2_EVENT_TYPES: Readonly<Record<string, EventType>> = {
  'session.created': 'session.started',
  'session.step.started': 'prompt.submitted',
  'session.tool.input.started': 'tool.started',
  'session.tool.success': 'tool.finished',
  'session.tool.failed': 'tool.finished',
  'session.idle': 'turn.finished',
  'session.execution.interrupted': 'turn.finished',
  'session.deleted': 'session.ended',
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value : null
}

function asObject(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function basename(value: string): string | null {
  const parts = value.split(/[\\/]/).filter((part) => part.length > 0)
  return parts.length > 0 ? parts[parts.length - 1] : null
}

export function translateOpencode(payload: unknown): AgentPresenceEvent | null {
  try {
    const envelope = asObject(payload)
    if (envelope === null) return null

    const rawType = nonEmptyString(envelope.type)
    if (rawType === null) return null
    const type = V2_EVENT_TYPES[rawType]
    if (type === undefined) return null

    const data = asObject(envelope.data)
    if (data === null) return null
    const sessionId = nonEmptyString(data.sessionID)
    if (sessionId === null) return null

    const event: AgentPresenceEvent = {
      version: 1,
      agent: 'opencode',
      sessionId,
      type,
      time: Date.now(),
    }

    const location = asObject(envelope.location)
    const directory = location === null ? null : nonEmptyString(location.directory)
    if (directory !== null) {
      const project = basename(directory)
      if (project !== null) event.project = project
    }

    const model = asObject(data.model)
    const modelId = model === null ? null : nonEmptyString(model.id)
    if (modelId !== null) event.model = modelId

    const tool = nonEmptyString(data.name)
    if (tool !== null) event.tool = tool

    return event
  } catch {
    return null
  }
}
