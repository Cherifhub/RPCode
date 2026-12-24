import { mkdirSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

function nonEmpty(value: string | undefined): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

function homeDir(env: NodeJS.ProcessEnv): string {
  const home = nonEmpty(env.HOME) ?? os.homedir()
  return home.replace(/\/+$/, '')
}

function trimPosix(value: string): string {
  const trimmed = value.replace(/\/+$/, '')
  return trimmed.length > 0 ? trimmed : '/'
}

function trimWindows(value: string): string {
  return value.replace(/[\\/]+$/, '')
}

export function agentPresenceSocketPath(
  env: NodeJS.ProcessEnv = process.env,
  platform: string = process.platform,
): string {
  if (platform === 'win32') return '\\\\.\\pipe\\agent-presence'

  const runtime = nonEmpty(env.XDG_RUNTIME_DIR)
  if (runtime !== null) return `${trimPosix(runtime)}/agent-presence.sock`

  return `${homeDir(env)}/.local/share/agent-presence/agent-presence.sock`
}

export function configDir(
  env: NodeJS.ProcessEnv = process.env,
  platform: string = process.platform,
): string {
  if (platform === 'win32') {
    const base =
      nonEmpty(env.APPDATA) ??
      path.win32.join(os.homedir(), 'AppData', 'Roaming')
    return `${trimWindows(base)}\\agent-presence`
  }

  const xdg = nonEmpty(env.XDG_CONFIG_HOME)
  if (xdg !== null) return `${trimPosix(xdg)}/agent-presence`
  return `${homeDir(env)}/.config/agent-presence`
}

export function configPath(
  env: NodeJS.ProcessEnv = process.env,
  platform: string = process.platform,
): string {
  const dir = configDir(env, platform)
  return platform === 'win32' ? `${dir}\\config.json` : `${dir}/config.json`
}

export function runtimeDir(
  env: NodeJS.ProcessEnv = process.env,
  platform: string = process.platform,
): string {
  if (platform === 'win32') {
    const base =
      nonEmpty(env.LOCALAPPDATA) ??
      nonEmpty(env.APPDATA) ??
      path.win32.join(os.homedir(), 'AppData', 'Local')
    return `${trimWindows(base)}\\agent-presence`
  }

  const xdg = nonEmpty(env.XDG_RUNTIME_DIR)
  if (xdg !== null) return trimPosix(xdg)
  return `${homeDir(env)}/.local/share/agent-presence`
}

export function ensureDirSync(dir: string): void {
  mkdirSync(dir, { recursive: true })
}

export async function ensureDir(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true })
}
