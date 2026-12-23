import { lstat, unlink } from 'node:fs/promises'
import net from 'node:net'
import { dirname } from 'node:path'
import type { AgentPresenceConfig } from '../core/config.js'
import { validateEvent } from '../core/events.js'
import { SessionTable } from '../core/sessions.js'
import type { DiscordIpcClient } from '../discord/ipc.js'
import { scheduleReconnect } from '../discord/reconnect.js'
import { discordSocketCandidates } from '../discord/sockets.js'
import { ensureDirSync } from '../lib/paths.js'
import { createPublisher } from './publisher.js'

const MAX_LINE_BYTES = 64 * 1024
const TICK_INTERVAL_MS = 1_000

export interface StartDaemonDeps {
  config: AgentPresenceConfig
  discord: DiscordIpcClient
  socketPath: string
  now?: () => number
  env?: NodeJS.ProcessEnv
}

export interface DaemonHandle {
  stop(): Promise<void>
  socketPath: string
}

function usesFilesystemSocket(socketPath: string): boolean {
  return process.platform !== 'win32' && !socketPath.startsWith('\\\\')
}

function isStopControl(value: unknown): boolean {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  return (value as Record<string, unknown>).control === 'stop'
}

function probeUnixSocket(socketPath: string): Promise<'live' | 'stale' | 'unknown'> {
  return new Promise((resolve) => {
    let settled = false
    let socket: net.Socket | null = null
    let timer: NodeJS.Timeout | undefined

    const finish = (status: 'live' | 'stale' | 'unknown'): void => {
      if (settled) return
      settled = true
      if (timer !== undefined) clearTimeout(timer)
      if (socket !== null && !socket.destroyed) {
        try {
          socket.destroy()
        } catch {}
      }
      resolve(status)
    }

    timer = setTimeout(() => finish('unknown'), 300)
    timer.unref?.()
    try {
      socket = net.createConnection(socketPath)
    } catch {
      finish('unknown')
      return
    }
    socket.once('connect', () => finish('live'))
    socket.once('error', (error: NodeJS.ErrnoException) => {
      finish(error.code === 'ECONNREFUSED' ? 'stale' : 'unknown')
    })
    socket.once('close', () => finish('unknown'))
  })
}

async function clearStaleUnixSocket(socketPath: string): Promise<void> {
  let info
  try {
    info = await lstat(socketPath)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
    throw error
  }
  if (!info.isSocket()) return
  if ((await probeUnixSocket(socketPath)) !== 'stale') return
  try {
    await unlink(socketPath)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
}

export async function startDaemon(deps: StartDaemonDeps): Promise<DaemonHandle> {
  const { config, discord, socketPath } = deps
  const env = deps.env ?? process.env
  const now = deps.now ?? Date.now
  const table = new SessionTable()
  const publisher = createPublisher({ table, config, discord, now })

  const connections = new Set<net.Socket>()
  let tickTimer: NodeJS.Timeout | undefined
  let cancelReconnect: (() => void) | undefined
  let stopping: Promise<void> | null = null

  const server = net.createServer()
  const stop = (): Promise<void> => {
    if (stopping !== null) return stopping
    stopping = (async () => {
      if (cancelReconnect !== undefined) cancelReconnect()
      if (tickTimer !== undefined) {
        clearInterval(tickTimer)
        tickTimer = undefined
      }
      try {
        discord.close()
      } catch {}
      for (const socket of connections) {
        try {
          socket.destroy()
        } catch {}
      }
      connections.clear()
      await new Promise<void>((resolve) => {
        try {
          server.close(() => resolve())
        } catch {
          resolve()
        }
      })
      if (usesFilesystemSocket(socketPath)) {
        try {
          await unlink(socketPath)
        } catch {}
      }
    })()
    return stopping
  }

  const handleLine = (line: string): void => {
    let parsed: unknown
    try {
      parsed = JSON.parse(line)
    } catch {
      return
    }

    if (isStopControl(parsed)) {
      void stop()
      return
    }

    const event = validateEvent(parsed)
    if (event === null) return
    table.apply(event, config)
    void publisher.tick()
  }

  server.on('connection', (socket) => {
    connections.add(socket)
    socket.on('close', () => connections.delete(socket))
    socket.on('error', () => {})

    let buffer: Buffer = Buffer.alloc(0)
    let discarding = false

    socket.on('data', (chunk: Buffer) => {
      let data = chunk
      if (discarding) {
        const newline = data.indexOf(0x0a)
        if (newline === -1) return
        data = data.subarray(newline + 1)
        discarding = false
      }

      buffer = buffer.length === 0 ? data : Buffer.concat([buffer, data])
      while (true) {
        const newline = buffer.indexOf(0x0a)
        if (newline === -1) {
          if (buffer.length > MAX_LINE_BYTES) {
            buffer = Buffer.alloc(0)
            discarding = true
          }
          break
        }

        const lineBuffer = buffer.subarray(0, newline)
        buffer = buffer.subarray(newline + 1)
        if (lineBuffer.length > MAX_LINE_BYTES) continue
        const line = lineBuffer.toString('utf8').trim()
        if (line.length > 0) handleLine(line)
        if (buffer.length === 0) break
      }
    })
  })

  if (usesFilesystemSocket(socketPath)) {
    ensureDirSync(dirname(socketPath))
    await clearStaleUnixSocket(socketPath)
  }

  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error): void => {
      server.removeListener('listening', onListening)
      reject(error)
    }
    const onListening = (): void => {
      server.removeListener('error', onError)
      resolve()
    }
    server.once('error', onError)
    server.once('listening', onListening)
    server.listen(socketPath)
  })

  server.on('error', () => {})

  tickTimer = setInterval(() => {
    void publisher.tick()
  }, TICK_INTERVAL_MS)
  tickTimer.unref?.()

  const candidates = (): string[] => {
    const list = discordSocketCandidates(env, process.platform)
    const override = config.discordIpcPath
    if (typeof override === 'string' && override.length > 0) {
      return [override, ...list.filter((candidate) => candidate !== override)]
    }
    return list
  }

  cancelReconnect = scheduleReconnect(discord, candidates, () => {
    void publisher.tick()
  })

  return { stop, socketPath }
}
