import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import net from 'node:net'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { claudeCodeAdapter } from '../adapters/claude-code/index.js'
import { HOOK_COMMAND as CLAUDE_CODE_HOOK } from '../adapters/claude-code/install.js'
import { codexAdapter } from '../adapters/codex/index.js'
import { HOOK_COMMAND as CODEX_HOOK } from '../adapters/codex/install.js'
import { opencodeAdapter } from '../adapters/opencode/index.js'
import type { AgentAdapter, Detection, InstallContext } from '../adapters/types.js'
import { DEFAULT_CONFIG, resolveConfig, type AgentPresenceConfig } from '../core/config.js'
import { isPlainObject, writeJsonAtomic } from '../lib/json.js'
import { configPath } from '../lib/paths.js'

export const ADAPTERS: readonly AgentAdapter[] = [claudeCodeAdapter, codexAdapter, opencodeAdapter]

function nonEmpty(value: string | undefined): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

function stripTrailingSlashes(value: string): string {
  const trimmed = value.replace(/[\\/]+$/, '')
  return trimmed.length > 0 ? trimmed : value
}

export function homeDir(env: NodeJS.ProcessEnv = process.env): string {
  const home = nonEmpty(env.HOME) ?? nonEmpty(env.USERPROFILE) ?? null
  return resolve(home ?? process.cwd())
}

export function opencodeConfigBase(env: NodeJS.ProcessEnv = process.env): string {
  const xdg = nonEmpty(env.XDG_CONFIG_HOME)
  if (xdg !== null) return stripTrailingSlashes(xdg)
  return join(homeDir(env), '.config')
}

export function adapterContext(
  adapter: AgentAdapter,
  env: NodeJS.ProcessEnv,
  dryRun: boolean,
): InstallContext {
  if (adapter.id === 'opencode') {
    return { configDir: opencodeConfigBase(env), dryRun, env }
  }
  return { configDir: homeDir(env), dryRun, env }
}

export async function readConfigRaw(
  env: NodeJS.ProcessEnv = process.env,
): Promise<{ raw: Record<string, unknown>; exists: boolean; error: string | null }> {
  const path = configPath(env, process.platform)
  let text: string
  try {
    text = await readFile(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return { raw: {}, exists: false, error: null }
    }
    const message = error instanceof Error ? error.message : String(error)
    return { raw: {}, exists: true, error: message }
  }
  try {
    const parsed: unknown = JSON.parse(text)
    if (isPlainObject(parsed)) return { raw: parsed, exists: true, error: null }
    return { raw: {}, exists: true, error: 'expected a JSON object' }
  } catch {
    return { raw: {}, exists: true, error: 'invalid JSON' }
  }
}

export async function loadConfig(env: NodeJS.ProcessEnv = process.env): Promise<AgentPresenceConfig> {
  const { raw } = await readConfigRaw(env)
  return resolveConfig(raw, env)
}

export async function ensureDefaultConfig(
  env: NodeJS.ProcessEnv = process.env,
): Promise<{ path: string; created: boolean }> {
  const path = configPath(env, process.platform)
  if (existsSync(path)) return { path, created: false }
  await writeJsonAtomic(path, { ...DEFAULT_CONFIG })
  return { path, created: true }
}

export async function setConfigEnabled(
  enabled: boolean,
  env: NodeJS.ProcessEnv = process.env,
): Promise<string> {
  const path = configPath(env, process.platform)
  const { raw } = await readConfigRaw(env)
  const current = resolveConfig(raw, {})
  await writeJsonAtomic(path, {
    enabled,
    clientId: current.clientId,
    discordIpcPath: current.discordIpcPath,
    shareProject: current.shareProject,
    shareModel: current.shareModel,
    shareTool: current.shareTool,
    staleMinutes: current.staleMinutes,
  })
  return path
}

async function hasHookCommand(path: string, command: string): Promise<boolean> {
  try {
    const parsed: unknown = JSON.parse(await readFile(path, 'utf8'))
    if (!isPlainObject(parsed) || !isPlainObject(parsed.hooks)) return false
    for (const event of Object.values(parsed.hooks)) {
      if (!Array.isArray(event)) continue
      for (const group of event) {
        if (!isPlainObject(group) || !Array.isArray(group.hooks)) continue
        for (const hook of group.hooks) {
          if (
            isPlainObject(hook) &&
            hook.type === 'command' &&
            hook.command === command
          ) {
            return true
          }
        }
      }
    }
    return false
  } catch {
    return false
  }
}

export async function isInstalled(
  adapter: AgentAdapter,
  detection: Detection,
  _env: NodeJS.ProcessEnv = process.env,
): Promise<boolean> {
  if (adapter.id === 'opencode') {
    const pluginDir = join(detection.configPath, 'plugins', 'agent-presence')
    return existsSync(join(pluginDir, 'index.ts')) && existsSync(join(pluginDir, 'socket-client.mjs'))
  }
  if (adapter.id === 'claude-code') {
    return hasHookCommand(detection.configPath, CLAUDE_CODE_HOOK)
  }
  if (adapter.id === 'codex') {
    return hasHookCommand(detection.configPath, CODEX_HOOK)
  }
  return false
}

export function probeDaemon(socketPath: string, timeoutMs = 300): Promise<boolean> {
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

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export async function stopDaemon(socketPath: string, waitMs = 1500): Promise<boolean> {
  if (!(await probeDaemon(socketPath, 150))) return false

  const sent = await new Promise<boolean>((resolve) => {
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
    timer = setTimeout(() => finish(false), 500)
    timer.unref?.()
    try {
      socket = net.createConnection(socketPath)
    } catch {
      finish(false)
      return
    }
    socket.once('error', () => finish(false))
    socket.once('connect', () => {
      try {
        socket?.write('{"control":"stop"}\n', () => finish(true))
      } catch {
        finish(false)
      }
    })
  })

  if (!sent) return false

  const deadline = Date.now() + waitMs
  while (Date.now() < deadline) {
    if (!(await probeDaemon(socketPath, Math.min(100, Math.max(1, deadline - Date.now()))))) {
      return true
    }
    await delay(25)
  }
  return false
}

export function spawnDaemonProcess(env: NodeJS.ProcessEnv = process.env): void {
  try {
    const binPath = fileURLToPath(new URL('../bin/agent-presence.js', import.meta.url))
    const child = spawn(process.execPath, [binPath, 'daemon'], {
      detached: true,
      stdio: 'ignore',
      env,
      windowsHide: true,
    })
    child.on('error', () => {})
    child.unref()
  } catch {}
}

export function getVersion(): string {
  try {
    const pkgPath = fileURLToPath(new URL('../../package.json', import.meta.url))
    const parsed = JSON.parse(readFileSync(pkgPath, 'utf8')) as { version?: unknown }
    return typeof parsed.version === 'string' ? parsed.version : '0.0.0'
  } catch {
    return '0.0.0'
  }
}
