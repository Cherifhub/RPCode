import type { EventType, AgentPresenceEvent } from '../../core/events.js'

const HOOK_EVENT_TYPES: Readonly<Record<string, EventType>> = {
  SessionStart: 'session.started',
  UserPromptSubmit: 'prompt.submitted',
  PreToolUse: 'tool.started',
  PostToolUse: 'tool.finished',
  Stop: 'turn.finished',
  SessionEnd: 'session.ended',
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value : null
}

function basename(value: string): string | null {
  const parts = value.split(/[\\/]/).filter((part) => part.length > 0)
  return parts.length > 0 ? parts[parts.length - 1] : null
}

export function translateClaudeCode(payload: unknown): AgentPresenceEvent | null {
  try {
    if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) return null
    const raw = payload as Record<string, unknown>

    const sessionId = nonEmptyString(raw.session_id)
    if (sessionId === null) return null

    const hookEventName = nonEmptyString(raw.hook_event_name)
    if (hookEventName === null) return null
    const type = HOOK_EVENT_TYPES[hookEventName]
    if (type === undefined) return null

    const event: AgentPresenceEvent = {
      version: 1,
      agent: 'claude-code',
      sessionId,
      type,
      time: Date.now(),
    }

    const model = nonEmptyString(raw.model)
    if (model !== null) event.model = model

    const projectPath = nonEmptyString(raw.cwd)
    if (projectPath !== null) {
      const project = basename(projectPath)
      if (project !== null) event.project = project
    }

    const tool = nonEmptyString(raw.tool_name)
    if (tool !== null) event.tool = tool

    return event
  } catch {
    return null
  }
}
