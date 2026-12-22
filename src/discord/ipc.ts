import { randomUUID } from 'node:crypto'
import net from 'node:net'
import type { PresenceActivity } from '../core/card.js'

const OPCODE_HANDSHAKE = 0
const OPCODE_FRAME = 1
const OPCODE_CLOSE = 2
const OPCODE_PING = 3
const OPCODE_PONG = 4
const DEFAULT_HANDSHAKE_TIMEOUT_MS = 5_000
const WRITE_TIMEOUT_MS = 1_000

export interface DiscordIpcOptions {
  handshakeTimeoutMs?: number
}

interface Frame {
  opcode: number
  payload: unknown
}

interface ParseState {
  buffer: Buffer
}

function encodeFrame(opcode: number, payload: unknown): Buffer {
  const json = Buffer.from(JSON.stringify(payload), 'utf8')
  const header = Buffer.alloc(8)
  header.writeUInt32LE(opcode >>> 0, 0)
  header.writeUInt32LE(json.length, 4)
  return Buffer.concat([header, json])
}

function takeFrames(state: ParseState, chunk: Buffer): Frame[] {
  state.buffer = state.buffer.length === 0 ? chunk : Buffer.concat([state.buffer, chunk])
  const frames: Frame[] = []

  while (state.buffer.length >= 8) {
    const opcode = state.buffer.readUInt32LE(0)
    const length = state.buffer.readUInt32LE(4)
    if (state.buffer.length < 8 + length) break
    const raw = state.buffer.subarray(8, 8 + length).toString('utf8')
    state.buffer = state.buffer.subarray(8 + length)

    let payload: unknown = null
    try {
      payload = JSON.parse(raw)
    } catch {
      payload = null
    }
    frames.push({ opcode, payload })
  }

  if (state.buffer.length === 0) state.buffer = Buffer.alloc(0)
  return frames
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

export class DiscordIpcClient {
  readonly #clientId: string
  readonly #handshakeTimeoutMs: number
  #socket: net.Socket | null = null
  #connected = false
  #generation = 0
  readonly #pendingSockets = new Set<net.Socket>()
  readonly #dropListeners = new Set<() => void>()

  constructor(clientId: string, options: DiscordIpcOptions = {}) {
    this.#clientId = clientId
    const timeout = options.handshakeTimeoutMs
    this.#handshakeTimeoutMs =
      typeof timeout === 'number' && Number.isFinite(timeout) && timeout > 0
        ? timeout
        : DEFAULT_HANDSHAKE_TIMEOUT_MS
  }

  get connected(): boolean {
    return this.#connected
  }

  onDisconnect(listener: () => void): () => void {
    this.#dropListeners.add(listener)
    return () => {
      this.#dropListeners.delete(listener)
    }
  }

  async connect(candidates: string[]): Promise<boolean> {
    if (this.#connected) return true
    const generation = this.#generation
    try {
      for (const candidate of candidates) {
        if (this.#generation !== generation) return false
        if (typeof candidate !== 'string' || candidate.length === 0) continue
        const socket = await this.#attemptHandshake(candidate)
        if (this.#generation !== generation) {
          if (socket !== null) {
            try {
              socket.destroy()
            } catch {}
          }
          return false
        }
        if (socket === null) continue
        if (this.#connected) {
          socket.destroy()
          return true
        }
        this.#attach(socket)
        return true
      }
    } catch {
      return false
    }
    return false
  }

  async setActivity(activity: PresenceActivity | null): Promise<void> {
    const socket = this.#socket
    if (!this.#connected || socket === null || socket.destroyed || !socket.writable) return

    let frame: Buffer
    try {
      frame = encodeFrame(OPCODE_FRAME, {
        cmd: 'SET_ACTIVITY',
        args: { pid: process.pid, activity },
        nonce: randomUUID(),
      })
    } catch {
      return
    }

    await new Promise<void>((resolve) => {
      let done = false
      let timer: NodeJS.Timeout | undefined
      const finish = (): void => {
        if (done) return
        done = true
        if (timer !== undefined) clearTimeout(timer)
        resolve()
      }
      timer = setTimeout(finish, WRITE_TIMEOUT_MS)
      timer.unref?.()
      try {
        socket.write(frame, () => finish())
      } catch {
        finish()
      }
    })
  }

  close(): void {
    this.#generation += 1
    for (const pending of this.#pendingSockets) {
      try {
        pending.destroy()
      } catch {}
    }
    this.#pendingSockets.clear()
    const socket = this.#socket
    this.#socket = null
    this.#connected = false
    if (socket === null || socket.destroyed) return

    let frame: Buffer | null = null
    try {
      frame = encodeFrame(OPCODE_FRAME, {
        cmd: 'SET_ACTIVITY',
        args: { pid: process.pid, activity: null },
        nonce: randomUUID(),
      })
    } catch {
      frame = null
    }

    if (frame === null || !socket.writable || socket.writableEnded) {
      try {
        socket.destroy()
      } catch {}
      return
    }

    let timer: NodeJS.Timeout | undefined
    const destroy = (): void => {
      if (timer !== undefined) {
        clearTimeout(timer)
        timer = undefined
      }
      if (!socket.destroyed) {
        try {
          socket.destroy()
        } catch {}
      }
    }

    try {
      socket.end(frame, destroy)
    } catch {
      destroy()
      return
    }
    timer = setTimeout(destroy, WRITE_TIMEOUT_MS)
    timer.unref?.()
  }

  #attemptHandshake(candidate: string): Promise<net.Socket | null> {
    return new Promise<net.Socket | null>((resolve) => {
      let socket: net.Socket
      try {
        socket = net.createConnection(candidate)
      } catch {
        resolve(null)
        return
      }

      const clientId = this.#clientId
      const state: ParseState = { buffer: Buffer.alloc(0) }
      let settled = false
      let timer: NodeJS.Timeout | undefined

      this.#pendingSockets.add(socket)
      const cleanup = (): void => {
        this.#pendingSockets.delete(socket)
        if (timer !== undefined) {
          clearTimeout(timer)
          timer = undefined
        }
        socket.removeListener('connect', onConnect)
        socket.removeListener('data', onData)
        socket.removeListener('error', onError)
        socket.removeListener('close', onClose)
      }

      const finish = (result: net.Socket | null): void => {
        if (settled) return
        settled = true
        cleanup()
        if (result === null) {
          try {
            socket.destroy()
          } catch {}
        }
        resolve(result)
      }

      const onConnect = (): void => {
        try {
          socket.write(encodeFrame(OPCODE_HANDSHAKE, { v: 1, client_id: clientId }))
        } catch {
          finish(null)
        }
      }

      const onData = (chunk: Buffer): void => {
        const frames = takeFrames(state, chunk)
        for (const frame of frames) {
          if (settled) return
          if (frame.opcode === OPCODE_PING) {
            try {
              socket.write(encodeFrame(OPCODE_PONG, frame.payload))
            } catch {
              finish(null)
              return
            }
            continue
          }
          if (frame.opcode === OPCODE_CLOSE) {
            finish(null)
            return
          }
          if (frame.opcode !== OPCODE_FRAME) continue
          const payload = asRecord(frame.payload)
          if (payload === null) continue
          if (payload.evt === 'ERROR') {
            finish(null)
            return
          }
          if (payload.evt === 'READY') {
            finish(socket)
            return
          }
        }
      }

      const onError = (): void => finish(null)
      const onClose = (): void => finish(null)

      socket.once('connect', onConnect)
      socket.on('data', onData)
      socket.once('error', onError)
      socket.once('close', onClose)
      timer = setTimeout(() => finish(null), this.#handshakeTimeoutMs)
      timer.unref?.()
    })
  }

  #attach(socket: net.Socket): void {
    this.#socket = socket
    this.#connected = true
    const state: ParseState = { buffer: Buffer.alloc(0) }

    const drop = (): void => {
      if (this.#socket !== socket) return
      this.#socket = null
      const wasConnected = this.#connected
      this.#connected = false
      if (!wasConnected) return
      for (const listener of [...this.#dropListeners]) {
        try {
          listener()
        } catch {}
      }
    }

    socket.on('data', (chunk: Buffer) => {
      const frames = takeFrames(state, chunk)
      for (const frame of frames) {
        if (frame.opcode === OPCODE_PING) {
          try {
            socket.write(encodeFrame(OPCODE_PONG, frame.payload))
          } catch {}
        } else if (frame.opcode === OPCODE_CLOSE) {
          try {
            socket.destroy()
          } catch {}
        }
      }
    })
    socket.on('error', () => {
      drop()
      try {
        socket.destroy()
      } catch {}
    })
    socket.on('close', () => {
      drop()
    })
  }
}
