import type { AgentPresenceEvent } from '../core/events.js'
import { claudeCodeAdapter } from '../adapters/claude-code/index.js'
import { codexAdapter } from '../adapters/codex/index.js'
import { opencodeAdapter } from '../adapters/opencode/index.js'
import type { AgentAdapter } from '../adapters/types.js'

const MAX_STDIN_BYTES = 1024 * 1024

function adapterFor(agentId: string): AgentAdapter | null {
  switch (agentId) {
    case claudeCodeAdapter.id:
      return claudeCodeAdapter
    case codexAdapter.id:
      return codexAdapter
    case opencodeAdapter.id:
      return opencodeAdapter
    default:
      return null
  }
}

export async function runHook(
  agentId: string,
  input: AsyncIterable<Buffer>,
  send: (event: AgentPresenceEvent) => Promise<boolean>,
): Promise<number> {
  try {
    if (typeof agentId !== 'string' || agentId.length === 0) return 0
    const adapter = adapterFor(agentId)
    if (adapter === null) return 0

    const chunks: Buffer[] = []
    let total = 0
    for await (const chunk of input) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array)
      total += buffer.length
      if (total > MAX_STDIN_BYTES) return 0
      chunks.push(buffer)
    }
    if (total === 0) return 0

    let payload: unknown
    try {
      payload = JSON.parse(Buffer.concat(chunks, total).toString('utf8'))
    } catch {
      return 0
    }

    const event = adapter.translate(payload)
    if (event === null) return 0

    try {
      await send(event)
    } catch {}
    return 0
  } catch {
    return 0
  }
}
