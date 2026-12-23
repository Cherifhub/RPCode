import type { AgentPresenceConfig } from './config.js'
import type { SessionState } from './sessions.js'

export interface PresenceActivity {
  type: 0
  details: string
  state: string
  timestamps: { start: number }
  assets: {
    large_image: string
    large_text: string
    small_image: string
    small_text: string
  }
}

const AGENT_LABELS: Record<string, string> = {
  'claude-code': 'Claude Code',
  codex: 'Codex',
  opencode: 'OpenCode',
}

export function buildCard(session: SessionState, config: AgentPresenceConfig): PresenceActivity {
  const known = Object.prototype.hasOwnProperty.call(AGENT_LABELS, session.agent)
  const label = known ? AGENT_LABELS[session.agent] : session.agent

  const parts: string[] = [session.status]
  if (config.shareProject && session.project) parts.push(session.project)
  if (config.shareModel && session.model) parts.push(session.model)
  if (config.shareTool && session.tool) parts.push(session.tool)

  return {
    type: 0,
    details: label,
    state: parts.join(' · '),
    timestamps: { start: Math.floor(session.anchorMs / 1000) },
    assets: {
      large_image: known ? session.agent : 'agentpresence',
      large_text: label,
      small_image: 'agentpresence',
      small_text: 'agentpresence',
    },
  }
}
