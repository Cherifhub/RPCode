import { statSync } from 'node:fs'
import os from 'node:os'
import { join } from 'node:path'
import { findBinary } from '../../lib/binary.js'
import type { Detection } from '../types.js'

function homeDir(env: NodeJS.ProcessEnv): string {
  return typeof env.HOME === 'string' && env.HOME.length > 0 ? env.HOME.replace(/\/+$/, '') : os.homedir()
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

export async function detectClaudeCode(
  env: NodeJS.ProcessEnv = process.env,
  platform: string = process.platform,
): Promise<Detection> {
  const signals: string[] = []
  const configPath = join(homeDir(env), '.claude', 'settings.json')

  if (isDirectory(join(homeDir(env), '.claude'))) {
    signals.push(`config directory ${join(homeDir(env), '.claude')}`)
  }

  const binary = findBinary('claude', env, platform)
  if (binary !== null) signals.push(`binary ${binary}`)

  return { detected: signals.length > 0, signals, configPath }
}
