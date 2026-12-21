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

function configBase(env: NodeJS.ProcessEnv): string {
  if (typeof env.XDG_CONFIG_HOME === 'string' && env.XDG_CONFIG_HOME.length > 0) {
    return stripTrailingSlashes(env.XDG_CONFIG_HOME)
  }
  return join(homeDir(env), '.config')
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

export async function detectOpencode(
  env: NodeJS.ProcessEnv = process.env,
  platform: string = process.platform,
): Promise<Detection> {
  const signals: string[] = []
  const dir = join(configBase(env), 'opencode')

  if (isDirectory(dir)) signals.push(`config directory ${dir}`)

  const binary = findBinary('opencode', env, platform)
  if (binary !== null) signals.push(`binary ${binary}`)

  return { detected: signals.length > 0, signals, configPath: dir }
}
