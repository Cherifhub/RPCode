import { rm } from 'node:fs/promises'
import { configDir, agentPresenceSocketPath, runtimeDir } from '../lib/paths.js'
import { ADAPTERS, adapterContext, stopDaemon } from './shared.js'
import type { Ui } from './ui.js'

function parseArgs(args: string[]): { ok: true; purge: boolean; help: boolean } | { ok: false; error: string } {
  let purge = false
  let help = false
  for (const arg of args) {
    if (arg === '--purge') purge = true
    else if (arg === '--help' || arg === '-h') help = true
    else return { ok: false, error: `agent-presence: unknown option "${arg}"` }
  }
  return { ok: true, purge, help }
}

export async function runUninstall(
  args: string[],
  ui: Ui,
  env: NodeJS.ProcessEnv = process.env,
): Promise<number> {
  const parsed = parseArgs(args)
  if (!parsed.ok) {
    ui.note(parsed.error)
    return 1
  }
  if (parsed.help) {
    ui.note('Usage: agent-presence uninstall [--purge]')
    return 0
  }

  ui.intro(parsed.purge ? 'agent-presence uninstall --purge' : 'agent-presence uninstall')

  let failures = 0
  for (const adapter of ADAPTERS) {
    try {
      await ui.task(`Removing ${adapter.label}`, async () => {
        await adapter.uninstall(adapterContext(adapter, env, false))
        return ''
      })
    } catch {
      failures += 1
    }
  }

  const socketPath = agentPresenceSocketPath(env, process.platform)
  const stopped = await stopDaemon(socketPath)
  ui.success(stopped ? 'Daemon stopped' : 'Daemon not running')

  if (parsed.purge) {
    const cfgDir = configDir(env, process.platform)
    await rm(cfgDir, { recursive: true, force: true })
    if (
      process.platform !== 'win32' &&
      typeof env.XDG_RUNTIME_DIR === 'string' &&
      env.XDG_RUNTIME_DIR.length > 0
    ) {
      await rm(socketPath, { force: true })
    } else {
      await rm(runtimeDir(env, process.platform), { recursive: true, force: true })
    }
    ui.success('Config and runtime state purged')
  }

  ui.outro(failures > 0 ? 'Finished with errors' : 'Done')
  return failures > 0 ? 1 : 0
}
