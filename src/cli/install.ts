import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import type { AgentAdapter, Detection } from '../adapters/types.js'
import { findBinary } from '../lib/binary.js'
import { agentPresenceSocketPath } from '../lib/paths.js'
import { ensureDaemon } from '../lib/socket-client.js'
import {
  ADAPTERS,
  adapterContext,
  ensureDefaultConfig,
  loadConfig,
  spawnDaemonProcess,
} from './shared.js'
import type { Ui } from './ui.js'

interface InstallArgs {
  agents: string[] | null
  dryRun: boolean
  help: boolean
}

function parseArgs(args: string[]): { ok: true; value: InstallArgs } | { ok: false; error: string } {
  const value: InstallArgs = { agents: null, dryRun: false, help: false }
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]
    if (arg === '--dry-run') {
      value.dryRun = true
    } else if (arg === '--help' || arg === '-h') {
      value.help = true
    } else if (arg === '--agents' || arg.startsWith('--agents=')) {
      let raw: string | undefined
      if (arg === '--agents') {
        raw = args[index + 1]
        index += 1
      } else {
        raw = arg.slice('--agents='.length)
      }
      if (raw === undefined || raw.trim().length === 0) {
        return { ok: false, error: 'agent-presence: --agents needs a comma-separated list' }
      }
      const agents = raw
        .split(',')
        .map((part) => part.trim())
        .filter((part) => part.length > 0)
      if (agents.length === 0) {
        return { ok: false, error: 'agent-presence: --agents needs at least one Agent id' }
      }
      const validIds = new Set(ADAPTERS.map((adapter) => adapter.id))
      for (const agent of agents) {
        if (!validIds.has(agent)) {
          return {
            ok: false,
            error: `agent-presence: unknown Agent "${agent}". Valid Agents: ${ADAPTERS.map((a) => a.id).join(', ')}`,
          }
        }
      }
      value.agents = [...new Set(agents)]
    } else {
      return { ok: false, error: `agent-presence: unknown option "${arg}"` }
    }
  }
  return { ok: true, value }
}

function isTransientBinPath(path: string): boolean {
  const normalized = path.replace(/\\/g, '/')
  return normalized.includes('/_npx/') || normalized.includes('/node_modules/.bin/')
}

export function shouldInstallGlobal(ownPath: string, foundOnPath: string | null): boolean {
  const owned = ownPath.replace(/\\/g, '/')
  if (foundOnPath !== null && !isTransientBinPath(foundOnPath)) return false
  if (!isTransientBinPath(owned) && owned.includes('/node_modules/agent-presence/')) return false
  return true
}

function ensureGlobalBinary(ui: Ui, env: NodeJS.ProcessEnv): boolean {
  if (
    env.AGENT_PRESENCE_NO_GLOBAL_INSTALL === '1' ||
    env.AGENT_PRESENCE_TEST_NO_GLOBAL === '1' ||
    env.AGENT_PRESENCE_NO_GLOBAL_INSTALL === 'true'
  ) {
    return true
  }

  const foundOnPath = findBinary('agent-presence', env, process.platform)
  const ownPath = fileURLToPath(import.meta.url)
  if (!shouldInstallGlobal(ownPath, foundOnPath)) return true

  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
  const result = spawnSync(npm, ['install', '-g', 'agent-presence'], {
    stdio: 'inherit',
    env,
    windowsHide: true,
    shell: process.platform === 'win32',
  })
  if (result.error !== undefined || result.status !== 0) {
    ui.note('Could not install agent-presence globally. Run: npm install -g agent-presence')
    return false
  }
  return true
}

export async function runInstall(
  args: string[],
  ui: Ui,
  env: NodeJS.ProcessEnv = process.env,
): Promise<number> {
  const parsed = parseArgs(args)
  if (!parsed.ok) {
    ui.note(parsed.error)
    return 1
  }
  if (parsed.value.help) {
    ui.note(
      'Usage: agent-presence install [--agents claude-code,codex,opencode] [--dry-run]\n' +
        'Detects supported Agents and installs Agent Presence hooks for all of them.',
    )
    return 0
  }

  const { agents, dryRun } = parsed.value
  ui.intro(dryRun ? 'agent-presence install --dry-run' : 'agent-presence install')

  if (!dryRun && !ensureGlobalBinary(ui, env)) {
    ui.outro('Install aborted')
    return 1
  }

  const records: Array<{ adapter: AgentAdapter; detection: Detection }> = await Promise.all(
    ADAPTERS.map(async (adapter) => ({ adapter, detection: await adapter.detect(env) })),
  )
  const selected = records.filter(
    (record) => agents === null || agents.includes(record.adapter.id),
  )

  if (dryRun) {
    const lines = selected.map(({ adapter, detection }) => {
      const status = detection.detected
        ? `detected (${detection.signals.join(', ')}) → would install`
        : 'not detected → would skip'
      return `- ${adapter.label}: ${status}`
    })
    lines.push('- Config: would create if missing')
    if (selected.some(({ detection }) => detection.detected)) {
      lines.push('- Daemon: would start in background')
    } else {
      lines.push('- Daemon: no Agents detected; would not start')
    }
    ui.note(lines.join('\n'), 'Dry run')
    ui.outro('Dry run complete; nothing was changed')
    return 0
  }

  let failures = 0
  const installedLabels: string[] = []
  const notes: string[] = []

  for (const { adapter, detection } of selected) {
    if (!detection.detected) continue
    try {
      await ui.task(`Installing ${adapter.label}`, async () => {
        const result = await adapter.install(adapterContext(adapter, env, false))
        for (const note of result.notes) {
          if (!notes.includes(note)) notes.push(note)
        }
        return result.configPath
      })
      installedLabels.push(adapter.label)
    } catch {
      failures += 1
    }
  }

  if (installedLabels.length === 0 && failures === 0) {
    const selectedDetected = selected.some(({ detection }) => detection.detected)
    if (agents !== null && selected.length > 0 && !selectedDetected) {
      ui.note('None of the selected Agents were detected. Omit --agents to auto-detect.')
    } else {
      ui.note('No supported Agents detected. Install OpenCode, Claude Code, or Codex and re-run.')
    }
  }

  await ensureDefaultConfig(env)

  if (installedLabels.length > 0) {
    const config = await loadConfig(env)
    if (!config.enabled) {
      ui.note('Agent Presence is disabled in config; Daemon not started.')
    } else {
      const socketPath = agentPresenceSocketPath(env, process.platform)
      const started = await ensureDaemon(socketPath, () => spawnDaemonProcess(env))
      if (started) {
        ui.success('Daemon running')
      } else {
        ui.note(`Daemon did not start; inspect the socket path ${socketPath} with agent-presence doctor.`)
      }
    }
  }

  if (installedLabels.includes('Claude Code')) {
    notes.push('Claude Code: approve the workspace trust prompt on first launch so Hooks can run.')
  }
  if (installedLabels.includes('OpenCode')) {
    notes.push('OpenCode: the Agent Presence plugin loads automatically on the next start.')
  }
  if (notes.length > 0) {
    ui.note(notes.join('\n'), 'Next steps')
  }

  ui.outro(failures > 0 ? 'Finished with errors' : 'Done')
  return failures > 0 ? 1 : 0
}
