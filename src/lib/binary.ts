import { accessSync, constants } from 'node:fs'
import { join } from 'node:path'

function candidateNames(name: string, env: NodeJS.ProcessEnv, platform: string): string[] {
  if (platform !== 'win32') return [name]
  const extensions = (env.PATHEXT ?? '.EXE;.CMD;.BAT;.COM')
    .split(';')
    .map((ext) => ext.trim())
    .filter((ext) => ext.length > 0)
  const names = [name]
  for (const ext of extensions) names.push(`${name}${ext}`)
  return names
}

function isExecutable(file: string, platform: string): boolean {
  try {
    accessSync(file, constants.F_OK | (platform === 'win32' ? 0 : constants.X_OK))
    return true
  } catch {
    return false
  }
}

export function findBinary(
  name: string,
  env: NodeJS.ProcessEnv = process.env,
  platform: string = process.platform,
): string | null {
  try {
    if (typeof name !== 'string' || name.length === 0) return null
    const pathValue =
      platform === 'win32'
        ? env.PATH ?? env.Path ?? env.path ?? ''
        : env.PATH ?? ''
    if (typeof pathValue !== 'string' || pathValue.length === 0) return null
    const separator = platform === 'win32' ? ';' : ':'
    const directories = pathValue.split(separator)
    const names = candidateNames(name, env, platform)

    for (const rawDir of directories) {
      const dir = rawDir.trim().replace(/^"(.*)"$/, '$1')
      if (dir.length === 0) continue
      for (const candidate of names) {
        const full = join(dir, candidate)
        if (isExecutable(full, platform)) return full
      }
    }
    return null
  } catch {
    return null
  }
}
