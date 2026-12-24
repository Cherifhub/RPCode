import { resolveConfig } from '../core/config.js'
import { configPath, agentPresenceSocketPath } from '../lib/paths.js'
import {
  ADAPTERS,
  isInstalled,
  probeDaemon,
  readConfigRaw,
  setConfigEnabled,
  stopDaemon,
} from './shared.js'

export async function runStatus(
  args: string[],
  env: NodeJS.ProcessEnv = process.env,
): Promise<number> {
  if (args.includes('--help') || args.includes('-h')) {
    console.log('Usage: agent-presence status')
    return 0
  }
  if (args.length > 0) {
    console.log(`agent-presence: unknown option "${args[0]}"`)
    return 1
  }

  const cfg = await readConfigRaw(env)
  const config = resolveConfig(cfg.raw, env)
  const socketPath = agentPresenceSocketPath(env, process.platform)
  const daemon = await probeDaemon(socketPath, 300)
  console.log(`Daemon: ${daemon ? 'running' : 'not running'} (${socketPath})`)
  const invalidNote = cfg.error !== null ? `, invalid config: ${cfg.error}; using defaults` : ''
  console.log(
    `Config: ${configPath(env, process.platform)} (${config.enabled ? 'enabled' : 'disabled'}${invalidNote})`,
  )

  for (const adapter of ADAPTERS) {
    const detection = await adapter.detect(env)
    const installed = await isInstalled(adapter, detection, env)
    console.log(
      `${adapter.label}: ${installed ? 'installed' : 'not installed'} ` +
        `(${detection.detected ? 'detected' : 'not detected'})`,
    )
  }
  return 0
}

export async function runSetEnabled(
  enabled: boolean,
  args: string[],
  env: NodeJS.ProcessEnv = process.env,
): Promise<number> {
  if (args.includes('--help') || args.includes('-h')) {
    console.log(`Usage: agent-presence ${enabled ? 'on' : 'off'}`)
    return 0
  }
  if (args.length > 0) {
    console.log(`agent-presence: unknown option "${args[0]}"`)
    return 1
  }

  const path = await setConfigEnabled(enabled, env)
  if (enabled) {
    console.log(`Agent Presence enabled (${path})`)
    return 0
  }

  const socketPath = agentPresenceSocketPath(env, process.platform)
  const stopped = await stopDaemon(socketPath)
  console.log(`Agent Presence disabled (${path})${stopped ? '; Daemon stopped and Presence cleared' : ''}`)
  return 0
}
