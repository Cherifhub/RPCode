import type { DiscordIpcClient } from './ipc.js'

const RETRY_MS = 30_000

export function scheduleReconnect(
  client: DiscordIpcClient,
  candidates: () => string[],
  onChange: (up: boolean) => void,
): () => void {
  let cancelled = false
  let notifiedUp = false
  let scanning = false
  let timer: NodeJS.Timeout | null = null
  let removeDisconnect: (() => void) | null = null

  const notify = (up: boolean): void => {
    if (up === notifiedUp) return
    notifiedUp = up
    try {
      onChange(up)
    } catch {}
  }

  const clearTimer = (): void => {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
  }

  const schedule = (delayMs: number): void => {
    if (cancelled) return
    clearTimer()
    timer = setTimeout(() => {
      timer = null
      void scan()
    }, delayMs)
    timer.unref?.()
  }

  const attachWatcher = (): void => {
    if (removeDisconnect !== null) return
    removeDisconnect = client.onDisconnect(() => {
      if (cancelled) return
      notify(false)
      if (!scanning) schedule(0)
    })
  }

  async function scan(): Promise<void> {
    if (cancelled || scanning) return
    clearTimer()

    if (client.connected) {
      notify(true)
      attachWatcher()
      return
    }

    scanning = true
    let ok = false
    try {
      const list = candidates()
      ok = await client.connect(Array.isArray(list) ? list : [])
    } catch {
      ok = false
    }
    scanning = false
    if (cancelled) return

    if (ok && client.connected) {
      notify(true)
      attachWatcher()
      return
    }
    if (ok && !client.connected) {
      notify(false)
      schedule(0)
      return
    }
    notify(false)
    schedule(RETRY_MS)
  }

  attachWatcher()
  if (client.connected) {
    notify(true)
  } else {
    void scan()
  }

  return () => {
    cancelled = true
    clearTimer()
    if (removeDisconnect !== null) {
      removeDisconnect()
      removeDisconnect = null
    }
  }
}
