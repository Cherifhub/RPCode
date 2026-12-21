import net from 'node:net'
import { rm } from 'node:fs/promises'

export function encodeFrame(opcode, payload) {
  const json = Buffer.from(JSON.stringify(payload), 'utf8')
  const header = Buffer.alloc(8)
  header.writeUInt32LE(opcode >>> 0, 0)
  header.writeUInt32LE(json.length, 4)
  return Buffer.concat([header, json])
}

const READY_PAYLOAD = {
  cmd: 'DISPATCH',
  evt: 'READY',
  nonce: null,
  data: {
    v: 1,
    config: {},
    user: { id: '1', username: 'tester', discriminator: '0001', avatar: null },
  },
}

export async function startFakeDiscord(socketPath, options = {}) {
  const { autoReady = true, splitReady = false } = options

  if (process.platform !== 'win32') {
    await rm(socketPath, { force: true })
  }

  const frames = []
  const sockets = new Set()
  const timers = new Set()

  const server = net.createServer((socket) => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
    socket.on('error', () => {})
    let buffer = Buffer.alloc(0)

    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk])
      while (buffer.length >= 8) {
        const opcode = buffer.readUInt32LE(0)
        const length = buffer.readUInt32LE(4)
        if (buffer.length < 8 + length) break
        const raw = buffer.subarray(8, 8 + length).toString('utf8')
        buffer = buffer.subarray(8 + length)

        let payload = null
        try {
          payload = JSON.parse(raw)
        } catch {}

        frames.push({ opcode, payload, raw })

        if (opcode === 0 && autoReady) {
          const ready = encodeFrame(1, READY_PAYLOAD)
          if (splitReady) {
            socket.write(ready.subarray(0, 5))
            const timer = setTimeout(() => {
              timers.delete(timer)
              if (!socket.destroyed) socket.write(ready.subarray(5))
            }, 20)
            timers.add(timer)
          } else {
            socket.write(ready)
          }
        }
        if (opcode === 3) {
          socket.write(encodeFrame(4, payload))
        }
      }
    })
  })

  await new Promise((resolve, reject) => {
    const onError = (err) => reject(err)
    server.once('error', onError)
    server.listen(socketPath, () => {
      server.removeListener('error', onError)
      resolve()
    })
  })

  async function waitFor(predicate, timeoutMs = 2000) {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      const found = frames.find(predicate)
      if (found) return found
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    throw new Error('fake-discord: timed out waiting for frame')
  }

  let closed = false
  async function close() {
    if (closed) return
    closed = true
    for (const timer of timers) clearTimeout(timer)
    timers.clear()
    for (const socket of sockets) socket.destroy()
    sockets.clear()
    await new Promise((resolve) => server.close(() => resolve()))
    if (process.platform !== 'win32') {
      await rm(socketPath, { force: true })
    }
  }

  return {
    path: socketPath,
    socketPath,
    frames,
    sockets,
    waitFor,
    close,
  }
}
