import type { AgentPresenceConfig } from './config.js'
import type { EventType, AgentPresenceEvent } from './events.js'

export interface SessionState {
  agent: string
  sessionId: string
  status: string
  anchorMs: number
  lastMs: number
  model?: string
  project?: string
  tool?: string
}

const STATUS: Record<Exclude<EventType, 'session.ended'>, string> = {
  'session.started': 'Ready',
  'prompt.submitted': 'Thinking',
  'tool.started': 'Working',
  'tool.finished': 'Working',
  'turn.finished': 'Idle',
}

function keyOf(agent: string, sessionId: string): string {
  return `${agent}\u0000${sessionId}`
}

export class SessionTable {
  readonly #sessions = new Map<string, SessionState>()

  get size(): number {
    return this.#sessions.size
  }

  apply(event: AgentPresenceEvent, config: AgentPresenceConfig): void {
    const key = keyOf(event.agent, event.sessionId)

    if (event.type === 'session.ended') {
      this.#sessions.delete(key)
      return
    }

    const status = STATUS[event.type]
    if (status === undefined) return

    let state = this.#sessions.get(key)
    if (state === undefined) {
      state = {
        agent: event.agent,
        sessionId: event.sessionId,
        status,
        anchorMs: event.time,
        lastMs: event.time,
      }
      this.#sessions.set(key, state)
    } else {
      state.status = status
      state.lastMs = Math.max(state.lastMs, event.time)
    }

    if (!config.shareModel) delete state.model
    else if (event.model !== undefined) state.model = event.model

    if (!config.shareProject) delete state.project
    else if (event.project !== undefined) state.project = event.project

    if (!config.shareTool) delete state.tool
    else if (event.tool !== undefined) state.tool = event.tool
  }

  best(_nowMs: number): SessionState | null {
    let best: SessionState | null = null
    for (const state of this.#sessions.values()) {
      if (best === null) {
        best = state
        continue
      }
      if (state.lastMs > best.lastMs) {
        best = state
      } else if (state.lastMs === best.lastMs && best.status === 'Idle' && state.status !== 'Idle') {
        best = state
      }
    }
    return best === null ? null : { ...best }
  }

  pruneStale(nowMs: number, staleMinutes: number): boolean {
    const cutoffMs = staleMinutes * 60_000
    let changed = false
    for (const [key, state] of this.#sessions) {
      if (nowMs - state.lastMs >= cutoffMs) {
        this.#sessions.delete(key)
        changed = true
      }
    }
    return changed
  }
}
