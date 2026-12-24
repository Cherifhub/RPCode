#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const HELP = `agent-presence — Discord Rich Presence for coding agents

Usage: agent-presence <command> [options]

Commands:
  install [--agents a,b] [--dry-run]  Detect Agents and install Agent Presence hooks
  uninstall [--purge]                 Remove Agent Presence hooks (and config/state with --purge)
  status                              Show Daemon, config, and Agent install state
  doctor                              Diagnose Agents, Daemon socket, and Discord IPC
  on | off                            Enable or disable Agent Presence
  hook <agent>                        Agent Hook entry point (reads JSON on stdin)
  daemon                              Run the Agent Presence Daemon in the foreground
  --version                           Print the Agent Presence version
  --help                              Show this help
`

function isHookDisabled(env: NodeJS.ProcessEnv, path: string): boolean {
  if (env.AGENT_PRESENCE_DISABLED === '1') return true
  try {
    const raw: unknown = JSON.parse(readFileSync(path, 'utf8'))
    return (
      raw !== null &&
      typeof raw === 'object' &&
      !Array.isArray(raw) &&
      (raw as Record<string, unknown>).enabled === false
    )
  } catch {
    return false
  }
}

async function runHookCommand(agentId: string): Promise<number> {
  try {
    const [{ runHook }, { agentPresenceSocketPath, configPath }, { sendEvent, ensureDaemon }] =
      await Promise.all([
        import('../hook/hook.js'),
        import('../lib/paths.js'),
        import('../lib/socket-client.js'),
      ])

    if (isHookDisabled(process.env, configPath(process.env, process.platform))) {
      await runHook(agentId, process.stdin, async () => false)
    } else {
      const socketPath = agentPresenceSocketPath(process.env, process.platform)

      const spawnDaemon = (): void => {
        try {
          const binPath = fileURLToPath(new URL('./agent-presence.js', import.meta.url))
          const child = spawn(process.execPath, [binPath, 'daemon'], {
            detached: true,
            stdio: 'ignore',
            env: process.env,
            windowsHide: true,
          })
          child.on('error', () => {})
          child.unref()
        } catch {}
      }

      await runHook(agentId, process.stdin, async (event) => {
        if (await sendEvent(socketPath, event)) return true
        await ensureDaemon(socketPath, spawnDaemon)
        return sendEvent(socketPath, event)
      })
    }
  } catch {}
  try {
    process.stdout.write('{}\n')
  } catch {}
  return 0
}

async function runDaemonCommand(): Promise<number> {
  const [{ loadConfig }, { agentPresenceSocketPath }, { DiscordIpcClient }, { startDaemon }] =
    await Promise.all([
      import('../cli/shared.js'),
      import('../lib/paths.js'),
      import('../discord/ipc.js'),
      import('../daemon/server.js'),
    ])

  const config = await loadConfig(process.env)
  if (!config.enabled) return 0

  const socketPath = agentPresenceSocketPath(process.env, process.platform)
  const discord = new DiscordIpcClient(config.clientId ?? '')
  const daemon = await startDaemon({ config, discord, socketPath })

  let exiting = false
  const shutdown = (): void => {
    if (exiting) return
    exiting = true
    void daemon.stop().finally(() => {
      process.exitCode = 0
    })
  }
  process.once('SIGTERM', shutdown)
  process.once('SIGINT', shutdown)
  return 0
}

async function main(): Promise<number> {
  const args = process.argv.slice(2)
  const command = args[0] ?? ''

  if (command === '--version' || command === '-v' || command === 'version') {
    const { getVersion } = await import('../cli/shared.js')
    console.log(getVersion())
    return 0
  }

  if (command === '--help' || command === '-h' || command === 'help' || command === '') {
    console.log(HELP.trimEnd())
    return command === '' ? 1 : 0
  }

  if (command === 'hook') {
    try {
      return await runHookCommand(args[1] ?? '')
    } catch {
      return 0
    }
  }

  if (command === 'daemon') {
    try {
      return await runDaemonCommand()
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      try {
        process.stderr.write(`agent-presence daemon: ${message}\n`)
      } catch {}
      return 1
    }
  }

  const rest = args.slice(1)

  if (command === 'install') {
    const [{ runInstall }, { createUi }] = await Promise.all([
      import('../cli/install.js'),
      import('../cli/ui.js'),
    ])
    return runInstall(rest, createUi(process.stdout.isTTY === true), process.env)
  }

  if (command === 'uninstall') {
    const [{ runUninstall }, { createUi }] = await Promise.all([
      import('../cli/uninstall.js'),
      import('../cli/ui.js'),
    ])
    return runUninstall(rest, createUi(process.stdout.isTTY === true), process.env)
  }

  if (command === 'status') {
    const { runStatus } = await import('../cli/status.js')
    return runStatus(rest, process.env)
  }

  if (command === 'doctor') {
    const { runDoctor } = await import('../cli/doctor.js')
    return runDoctor(rest, process.env)
  }

  if (command === 'on' || command === 'off') {
    const { runSetEnabled } = await import('../cli/status.js')
    return runSetEnabled(command === 'on', rest, process.env)
  }

  console.log(`agent-presence: unknown command "${command}" (run agent-presence --help)`)
  return 1
}

main()
  .then((code) => {
    process.exitCode = code
  })
  .catch((error) => {
    const message = error instanceof Error ? error.message : String(error)
    console.error(`agent-presence: ${message}`)
    process.exitCode = 1
  })
