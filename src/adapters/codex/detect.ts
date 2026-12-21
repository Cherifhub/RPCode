import { statSync } from 'node:fs'
import os from 'node:os'
import { join } from 'node:path'
import { findBinary } from '../../lib/binary.js'
import type { Detection } from '../types.js'

function stripTrailingSlashes(value: string): string {
  const trimmed = value.replace(/\/+$/, '')
  return trimmed.length > 0 ? trimmed : '/'
}

function homeDir(env: NodeJS.ProcessEnv): string {
  return typeof env.HOME === 'string' && env.HOME.length > 0 ? stripTrailingSlashes(env.HOME) : os.homedir()
}

function codexHome(env: NodeJS.ProcessEnv): string {
  if (typeof env.CODEX_HOME === 'string' && env.CODEX_HOME.length > 0) {
    return stripTrailingSlashes(env.CODEX_HOME)
  }
  return join(homeDir(env), '.codex')
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

export async function detectCodex(
  env: NodeJS.ProcessEnv = process.env,
  platform: string = process.platform,
): Promise<Detection> {
  const signals: string[] = []
  const dir = codexHome(env)
  const configPath = join(dir, 'hooks.json')

  if (isDirectory(dir)) signals.push(`config directory ${dir}`)

  const binary = findBinary('codex', env, platform)
  if (binary !== null) signals.push(`binary ${binary}`)

  return { detected: signals.length > 0, signals, configPath }
}
