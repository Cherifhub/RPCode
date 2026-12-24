import { existsSync } from 'node:fs'
import net from 'node:net'
import { resolveConfig } from '../core/config.js'
import { discordSocketCandidates } from '../discord/sockets.js'
import { configPath, agentPresenceSocketPath } from '../lib/paths.js'
import { ADAPTERS, getVersion, isInstalled, probeDaemon, readConfigRaw } from './shared.js'

function probePipe(socketPath: string, timeoutMs: number): Promise<boolean> {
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

async function findDiscordSocket(
  candidates: string[],
  platform: string,
): Promise<string | null> {
  if (platform !== 'win32') {
    for (const candidate of candidates) {
      try {
        if (!existsSync(candidate)) continue
      } catch {
        continue
      }
      if (await probePipe(candidate, 150)) return candidate
    }
    return null
  }

  const results = await Promise.all(candidates.map((candidate) => probePipe(candidate, 150)))
  const index = results.findIndex((found) => found)
  return index === -1 ? null : candidates[index]
}

export async function runDoctor(
  args: string[],
  env: NodeJS.ProcessEnv = process.env,
): Promise<number> {
  if (args.includes('--help') || args.includes('-h')) {
    console.log('Usage: agent-presence doctor')
    return 0
  }

  console.log(`agent-presence ${getVersion()}`)
  console.log(`Node: ${process.version}`)
  const cfgPath = configPath(env, process.platform)
  const cfg = await readConfigRaw(env)
  const cfgStatus =
    cfg.error !== null ? ` (invalid: ${cfg.error}; using defaults)` : cfg.exists ? '' : ' (not created)'
  console.log(`Config: ${cfgPath}${cfgStatus}`)
  const config = resolveConfig(cfg.raw, env)
  console.log(
    `Client ID: ${config.clientId !== null ? 'configured' : 'not set (set AGENT_PRESENCE_CLIENT_ID or config clientId)'}`,
  )

  for (const adapter of ADAPTERS) {
    try {
      const detection = await adapter.detect(env)
      const installed = await isInstalled(adapter, detection, env)
      const signals =
        detection.signals.length > 0
          ? detection.signals.join(', ')
          : 'no config directory or binary on PATH'
      console.log(
        `${adapter.label}: ${detection.detected ? 'detected' : 'not detected'} — ` +
          `${installed ? 'installed' : 'not installed'} (${signals})`,
      )
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      console.log(`${adapter.label}: error — ${message}`)
    }
  }

  const socketPath = agentPresenceSocketPath(env, process.platform)
  const daemon = await probeDaemon(socketPath, 300)
  let daemonStatus = daemon ? 'running' : 'not running'
  if (!daemon && process.platform !== 'win32') {
    try {
      if (existsSync(socketPath)) daemonStatus = 'socket present but not responding (stale?)'
    } catch {}
  }
  console.log(`Daemon: ${daemonStatus} (${socketPath})`)

  const base = discordSocketCandidates(env, process.platform)
  const override = config.discordIpcPath
  const candidates =
    override !== null && override.length > 0
      ? [override, ...base.filter((candidate) => candidate !== override)]
      : base
  const found = await findDiscordSocket(candidates, process.platform)
  if (found !== null) {
    console.log(`Discord: found at ${found}`)
  } else {
    console.log(
      'Discord: not found — start Discord desktop/Vesktop/Snap/Flatpak, or set DISCORD_IPC_PATH; browser Discord is unsupported',
    )
  }

  return 0
}
