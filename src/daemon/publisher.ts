import type { PresenceActivity } from '../core/card.js'
import { buildCard } from '../core/card.js'
import type { AgentPresenceConfig } from '../core/config.js'
import type { SessionTable } from '../core/sessions.js'
import type { DiscordIpcClient } from '../discord/ipc.js'

export const MIN_PUBLISH_INTERVAL_MS = 5_000

export interface PublisherDeps {
  table: SessionTable
  config: AgentPresenceConfig
  discord: Pick<DiscordIpcClient, 'connected' | 'setActivity'>
  now?: () => number
}

export interface Publisher {
  tick(): Promise<void>
}

function sameCard(a: PresenceActivity | null, b: PresenceActivity | null): boolean {
  if (a === b) return true
  if (a === null || b === null) return false
  return (
    a.type === b.type &&
    a.details === b.details &&
    a.state === b.state &&
    a.timestamps.start === b.timestamps.start &&
    a.assets.large_image === b.assets.large_image &&
    a.assets.large_text === b.assets.large_text &&
    a.assets.small_image === b.assets.small_image &&
    a.assets.small_text === b.assets.small_text
  )
}

export function createPublisher(deps: PublisherDeps): Publisher {
  const { table, config, discord } = deps
  const now = deps.now ?? Date.now
  let lastCard: PresenceActivity | null = null
  let lastPublishedAt = Number.NEGATIVE_INFINITY
  let chain: Promise<void> = Promise.resolve()

  async function runTick(): Promise<void> {
    try {
      const at = now()
      table.pruneStale(at, config.staleMinutes)

      if (!discord.connected) {
        lastCard = null
        lastPublishedAt = Number.NEGATIVE_INFINITY
        return
      }

      const session = table.best(at)
      const desired = session === null ? null : buildCard(session, config)
      if (sameCard(desired, lastCard)) return
      if (at - lastPublishedAt < MIN_PUBLISH_INTERVAL_MS) return

      await discord.setActivity(desired)
      lastCard = desired
      lastPublishedAt = at
    } catch {}
  }

  function tick(): Promise<void> {
    chain = chain.then(runTick, runTick)
    return chain
  }

  return { tick }
}
