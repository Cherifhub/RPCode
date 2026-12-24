import net from "node:net"
import { spawn } from "node:child_process"
import { accessSync, constants, readFileSync } from "node:fs"
import { delimiter, join } from "node:path"
import os from "node:os"

const SEND_TIMEOUT_MS = 1000
const ENSURE_DEADLINE_MS = 2000

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function nonEmpty(value) {
  return typeof value === "string" && value.length > 0 ? value : null
}

function trimPosix(value) {
  const trimmed = value.replace(/\/+$/, "")
  return trimmed.length > 0 ? trimmed : "/"
}

export function agentPresenceConfigPath(env = process.env, platform = process.platform) {
  if (platform === "win32") {
    const base = nonEmpty(env.APPDATA) ?? join(os.homedir(), "AppData", "Roaming")
    return `${base.replace(/[\\/]+$/, "")}\\agent-presence\\config.json`
  }
  const xdg = nonEmpty(env.XDG_CONFIG_HOME)
  if (xdg !== null) return `${trimPosix(xdg)}/agent-presence/config.json`
  const home = nonEmpty(env.HOME) ?? os.homedir()
  return `${home.replace(/\/+$/, "")}/.config/agent-presence/config.json`
}

export function isDisabled(options = {}) {
  const env = options.env ?? process.env
  const platform = options.platform ?? process.platform
  if (env.AGENT_PRESENCE_DISABLED === "1") return true
  try {
    const raw = JSON.parse(readFileSync(agentPresenceConfigPath(env, platform), "utf8"))
    return raw !== null && typeof raw === "object" && !Array.isArray(raw) && raw.enabled === false
  } catch {
    return false
  }
}

export function agentPresenceSocketPath(env = process.env, platform = process.platform) {
  if (platform === "win32") return "\\\\.\\pipe\\agent-presence"
  const runtime = nonEmpty(env.XDG_RUNTIME_DIR)
  if (runtime !== null) return `${trimPosix(runtime)}/agent-presence.sock`
  const home = nonEmpty(env.HOME) ?? os.homedir()
  return `${home.replace(/\/+$/, "")}/.local/share/agent-presence/agent-presence.sock`
}

function sendLine(socketPath, event, timeoutMs) {
  return new Promise((resolve) => {
    let line
    try {
      line = `${JSON.stringify(event)}\n`
    } catch {
      resolve(false)
      return
    }

    let settled = false
    let socket = null
    let timer

    const finish = (ok) => {
      if (settled) return
      settled = true
      if (timer !== undefined) clearTimeout(timer)
      if (!ok && socket !== null) {
        try {
          socket.destroy()
        } catch {}
      }
      resolve(ok)
    }

    timer = setTimeout(() => finish(false), timeoutMs)
    timer.unref?.()

    try {
      socket = net.createConnection(socketPath)
    } catch {
      finish(false)
      return
    }

    socket.once("error", () => finish(false))
    socket.once("close", () => {
      if (!settled) finish(false)
    })
    socket.once("connect", () => {
      try {
        socket.write(line, () => {
          try {
            socket.end()
          } catch {}
          finish(true)
        })
      } catch {
        finish(false)
      }
    })
  })
}

function findAgentPresence(env, platform) {
  try {
    const pathValue =
      platform === "win32" ? env.PATH ?? env.Path ?? env.path ?? "" : env.PATH ?? ""
    if (typeof pathValue !== "string" || pathValue.length === 0) return null
    const directories = pathValue.split(platform === "win32" ? ";" : delimiter)
    const extensions =
      platform === "win32"
        ? (env.PATHEXT ?? ".EXE;.CMD;.BAT;.COM")
            .split(";")
            .map((ext) => ext.trim())
            .filter((ext) => ext.length > 0)
        : [""]
    const names = []
    for (const ext of extensions) names.push(`agent-presence${platform === "win32" ? ext.toLowerCase() : ext}`)
    if (platform === "win32") {
      for (const ext of extensions) names.push(`agent-presence${ext}`)
    }

    for (const rawDir of directories) {
      const dir = rawDir.trim().replace(/^"(.*)"$/, "$1")
      if (dir.length === 0) continue
      for (const name of names) {
        const file = join(dir, name)
        try {
          accessSync(file, constants.F_OK | (platform === "win32" ? 0 : constants.X_OK))
          return file
        } catch {}
      }
    }
    return null
  } catch {
    return null
  }
}

function spawnDaemon(env, platform) {
  const binary = findAgentPresence(env, platform)
  if (binary === null) return false
  try {
    const command = platform === "win32" && /\s/.test(binary) ? `"${binary}"` : binary
    const child = spawn(command, ["daemon"], {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
      shell: platform === "win32",
    })
    child.on("error", () => {})
    child.unref()
    return true
  } catch {
    return false
  }
}

export async function sendEvent(event, options = {}) {
  try {
    const env = options.env ?? process.env
    const platform = options.platform ?? process.platform
    const socketPath = options.socketPath ?? agentPresenceSocketPath(env, platform)

    if (await sendLine(socketPath, event, SEND_TIMEOUT_MS)) return true
    if (options.spawn === false) return false
    if (!spawnDaemon(env, platform)) return false

    const deadline = Date.now() + ENSURE_DEADLINE_MS
    while (Date.now() < deadline) {
      await delay(50)
      const remaining = deadline - Date.now()
      if (remaining <= 0) break
      if (await sendLine(socketPath, event, Math.min(SEND_TIMEOUT_MS, remaining))) return true
    }
    return false
  } catch {
    return false
  }
}
