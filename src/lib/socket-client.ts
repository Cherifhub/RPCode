import net from 'node:net'
import type { AgentPresenceEvent } from '../core/events.js'

const SEND_TIMEOUT_MS = 1_000
const ENSURE_DEADLINE_MS = 2_000

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export function sendEvent(socketPath: string, event: AgentPresenceEvent): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    let line: string
    try {
      line = `${JSON.stringify(event)}\n`
    } catch {
      resolve(false)
      return
    }

    let settled = false
    let socket: net.Socket | null = null
    let timer: NodeJS.Timeout | undefined

    const finish = (ok: boolean): void => {
      if (settled) return
      settled = true
      if (timer !== undefined) clearTimeout(timer)
      if (!ok && socket !== null) {
        try {
          socket.destroy()
        } catch {}
      }
      resolve(ok)
    }

    timer = setTimeout(() => finish(false), SEND_TIMEOUT_MS)
    timer.unref?.()

    try {
      socket = net.createConnection(socketPath)
    } catch {
      finish(false)
      return
    }

    socket.once('error', () => finish(false))
    socket.once('close', () => {
      if (!settled) finish(false)
    })
    socket.once('connect', () => {
      const active = socket
      if (active === null) {
        finish(false)
        return
      }
      try {
        active.write(line, () => {
          try {
            active.end()
          } catch {}
          finish(true)
        })
      } catch {
        finish(false)
      }
    })
  })
}

function probeDaemon(socketPath: string, timeoutMs: number): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    let settled = false
    let socket: net.Socket | null = null
    let timer: NodeJS.Timeout | undefined

    const finish = (ok: boolean): void => {
      if (settled) return
      settled = true
      if (timer !== undefined) clearTimeout(timer)
      if (socket !== null && !socket.destroyed) {
        try {
          socket.destroy()
        } catch {}
      }
      resolve(ok)
    }

    timer = setTimeout(() => finish(false), Math.max(1, timeoutMs))
    timer.unref?.()

    try {
      socket = net.createConnection(socketPath)
    } catch {
      finish(false)
      return
    }

    socket.once('connect', () => finish(true))
    socket.once('error', () => finish(false))
    socket.once('close', () => {
      if (!settled) finish(false)
    })
  })
}

export async function ensureDaemon(socketPath: string, spawn: () => void): Promise<boolean> {
  if (await probeDaemon(socketPath, 300)) return true

  try {
    spawn()
  } catch {}

  const deadline = Date.now() + ENSURE_DEADLINE_MS
  while (true) {
    const remaining = deadline - Date.now()
    if (remaining <= 0) return false
    if (await probeDaemon(socketPath, Math.min(250, remaining))) return true
    const left = deadline - Date.now()
    if (left <= 0) return false
    await delay(Math.min(50, left))
  }
}
