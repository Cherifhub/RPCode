import os from 'node:os'

const SLOTS = Array.from({ length: 10 }, (_, i) => i)

function stripTrailingSlashes(value: string): string {
  return value.replace(/\/+$/, '')
}

export function discordSocketCandidates(
  env: NodeJS.ProcessEnv,
  platform: string,
): string[] {
  const candidates: string[] = []
  const seen = new Set<string>()
  const add = (candidate: string): void => {
    if (candidate.length === 0 || seen.has(candidate)) return
    seen.add(candidate)
    candidates.push(candidate)
  }

  const override = typeof env.DISCORD_IPC_PATH === 'string' ? env.DISCORD_IPC_PATH : ''
  if (override.length > 0) add(override)

  if (platform === 'win32') {
    for (const slot of SLOTS) add(`\\\\?\\pipe\\discord-ipc-${slot}`)
    return candidates
  }

  const prefixes = [env.XDG_RUNTIME_DIR, env.TMPDIR, env.TMP, env.TEMP, '/tmp']
  for (const rawPrefix of prefixes) {
    if (typeof rawPrefix !== 'string' || rawPrefix.length === 0) continue
    const prefix = stripTrailingSlashes(rawPrefix)
    for (const slot of SLOTS) add(`${prefix}/discord-ipc-${slot}`)
  }

  const home = (typeof env.HOME === 'string' && env.HOME.length > 0 ? env.HOME : os.homedir())
  const homeDir = stripTrailingSlashes(home)
  const extraDirs = [
    '.config/discord',
    '.config/vesktop',
    'snap/discord/common/.config/discord',
    '.var/app/com.discordapp.Discord/config/discord',
    '.var/app/dev.vencord.Vesktop/config/vesktop',
  ]
  if (platform === 'darwin') extraDirs.push('Library/Application Support/discord')

  for (const dir of extraDirs) {
    for (const slot of SLOTS) add(`${homeDir}/${dir}/discord-ipc-${slot}`)
  }

  return candidates
}
