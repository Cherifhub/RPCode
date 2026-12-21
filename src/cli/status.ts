import { configPath, rpcodeSocketPath } from '../lib/paths.js'
import {
  ADAPTERS,
  isInstalled,
  loadConfig,
  probeDaemon,
  setConfigEnabled,
  stopDaemon,
} from './shared.js'

export async function runStatus(
  args: string[],
  env: NodeJS.ProcessEnv = process.env,
): Promise<number> {
  if (args.includes('--help') || args.includes('-h')) {
    console.log('Usage: rpcode status')
    return 0
  }
  if (args.length > 0) {
    console.log(`rpcode: unknown option "${args[0]}"`)
    return 1
  }

  const config = await loadConfig(env)
  const socketPath = rpcodeSocketPath(env, process.platform)
  const daemon = await probeDaemon(socketPath, 300)
  console.log(`Daemon: ${daemon ? 'running' : 'not running'} (${socketPath})`)
  console.log(`Config: ${configPath(env, process.platform)} (${config.enabled ? 'enabled' : 'disabled'})`)

  for (const adapter of ADAPTERS) {
    const detection = await adapter.detect()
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
    console.log(`Usage: rpcode ${enabled ? 'on' : 'off'}`)
    return 0
  }
  if (args.length > 0) {
    console.log(`rpcode: unknown option "${args[0]}"`)
    return 1
  }

  const path = await setConfigEnabled(enabled, env)
  if (enabled) {
    console.log(`rpcode enabled (${path})`)
    return 0
  }

  const socketPath = rpcodeSocketPath(env, process.platform)
  const stopped = await stopDaemon(socketPath)
  console.log(`rpcode disabled (${path})${stopped ? '; Daemon stopped and Presence cleared' : ''}`)
  return 0
}
