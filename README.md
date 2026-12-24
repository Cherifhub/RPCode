<p align="center">
  <img src="assets/agent-presence.png" width="128" height="128" alt="Agent Presence logo">
</p>

<h1 align="center">Agent Presence</h1>

<p align="center">
  <strong>Discord Rich Presence for coding agents.</strong><br>
  Show what your coding Agent is doing — live — on your Discord profile.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/agent-presence"><img src="https://img.shields.io/npm/v/agent-presence" alt="npm version"></a>
  <a href="https://github.com/Cherifhub/agent-presence/actions/workflows/ci.yml"><img src="https://github.com/Cherifhub/agent-presence/actions/workflows/ci.yml/badge.svg" alt="CI status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/npm/l/agent-presence" alt="MIT license"></a>
</p>

```bash
npx agent-presence install
```

One command detects every supported Agent on your machine and sets Agent Presence up for all of them. No questions, no account, no telemetry.

```text
agent-presence install
Installing Claude Code: /home/you/.claude/settings.json
Installing Codex: /home/you/.codex/hooks.json
Installing OpenCode: /home/you/.config/opencode/plugins/agent-presence
Daemon running
Next steps:
Codex: run /hooks and trust Agent Presence
Claude Code: approve the workspace trust prompt on first launch so Hooks can run.
OpenCode: the Agent Presence plugin loads automatically on the next start.
Done
```

*Plain output shown. In a terminal, Agent Presence uses Clack intro, spinner, success, and note visuals with the same information.*

## What you get

A small Discord **Card** on your profile:

- The Agent name: `Claude Code`, `Codex`, or `OpenCode`
- The current status: `Ready`, `Thinking`, `Working`, or `Idle`
- Elapsed time since the Session started
- The Agent Presence logo

If you use several Agents or Sessions at once, the newest Event wins, so the Card does not flap between them. When every Agent goes quiet, the Card clears after 10 minutes by default — even if an Agent was killed without ending its Session cleanly.

## Privacy first

Agent Presence runs entirely on your machine. It sends nothing to an Agent Presence server and collects no analytics, crashes, or usage data. The only network-adjacent socket is your **local** Discord IPC socket.

By default the Card shows **only** the Agent, status, and elapsed time. Agent Presence never sends prompts, responses, file contents, code, transcripts, or AI-generated summaries.

Optional sharing toggles — all **off** by default:

| Setting | Default | What it adds to the Card |
|---|---|---|
| `shareProject` | `false` | Project folder **basename only** (never a full path) |
| `shareModel` | `false` | Model id (for example `claude-sonnet-4-5`) |
| `shareTool` | `false` | Name of the tool currently in use |

The Daemon drops these fields at ingest unless the matching toggle is enabled.

## Requirements and supported Agents

- **Node.js `>=20.12.0`**
- A local **Discord desktop** client. Browser Discord exposes no IPC and is not supported.

| Agent | Official Discord desktop (Linux / macOS / Windows) | Snap | Flatpak | Vesktop |
|---|---|---|---|---|
| **OpenCode** (V2 only) | ✅ | ✅ | ✅ | ✅ |
| **Claude Code** | ✅ | ✅ | ✅ | ✅ |
| **Codex** | ✅ | ✅ | ✅ | ✅ |

Snap and Flatpak packages of Discord run on Linux only. Windows uses Discord named pipes. Agent Presence also checks common Snap, Flatpak, and Vesktop socket locations, and `doctor` shows exactly where it looked.

> [!NOTE]
> Browser Discord is not supported because it has no local IPC socket. Phase 2 Adapters (Cursor, Antigravity, Gemini CLI) are not part of v1.

## Install

```bash
npx agent-presence install
```

`install` detects every supported Agent, merges the Agent Presence Hook or plugin into each detected Agent, writes default config if missing, and starts the Daemon.

### Per-Agent next steps

- **Claude Code** — Agent Presence merges command Hooks into `~/.claude/settings.json`, preserves your existing entries, and writes a `.agent-presence-bak.<timestamp>` backup first. Approve the workspace trust prompt on first launch so Hooks can run.
- **Codex** — Agent Presence merges command Hooks into `~/.codex/hooks.json` (or `$CODEX_HOME/hooks.json`). Run `/hooks` and trust Agent Presence. The Hook command string is frozen, so trust survives Agent Presence upgrades.
- **OpenCode V2** — Agent Presence copies its plugin to `$XDG_CONFIG_HOME/opencode/plugins/agent-presence/` (default `~/.config/opencode/plugins/agent-presence/`). OpenCode loads it automatically on the next start. OpenCode V1 is not supported.

The Daemon starts in the background on demand, from `install` or the first Hook/plugin Event. If Discord is not running yet, the Daemon stays silent and rescans for Discord every 30 seconds; Presence appears as soon as Discord starts.

Install needs the `agent-presence` command on your `PATH` so Hooks can call it later. If it is not there, `install` runs `npm install -g agent-presence` for you. If that fails, it stops with instructions instead of writing broken Hooks. Set `AGENT_PRESENCE_NO_GLOBAL_INSTALL=1` to skip this step (useful for development and tests).

## Commands

| Command | What it does |
|---|---|
| `npx agent-presence install` | Ensure the `agent-presence` binary, detect all Agents, install Agent Presence for each detected Agent, write default config if missing, start the Daemon |
| `npx agent-presence install --dry-run` | Show what would be detected and installed without changing files or starting the Daemon |
| `npx agent-presence install --agents claude-code,codex` | Limit installation to specific Agent ids |
| `npx agent-presence uninstall` | Remove only Agent Presence entries and the plugin folder; stop the Daemon. Existing user Hooks and plugins are preserved |
| `npx agent-presence uninstall --purge` | Also delete Agent Presence config and runtime state |
| `npx agent-presence status` | Show Daemon state, config path, and per-Agent detected/installed state |
| `npx agent-presence doctor` | Diagnose Agents, installation state, Daemon socket, and Discord IPC discovery |
| `npx agent-presence off` / `npx agent-presence on` | Disable Agent Presence (stops the Daemon and clears Presence) or re-enable it |
| `npx agent-presence --version` / `--help` | Version and usage |

## Configuration

Config lives at `$XDG_CONFIG_HOME/agent-presence/config.json` (default `~/.config/agent-presence/config.json`) on Linux and macOS, and `%APPDATA%\agent-presence\config.json` on Windows.

```json
{
  "enabled": true,
  "clientId": "1584839578198482977",
  "discordIpcPath": null,
  "shareProject": false,
  "shareModel": false,
  "shareTool": false,
  "staleMinutes": 10
}
```

`clientId` is the public Discord application ID used for Presence. The built-in value works for normal use. Set your own only if you run a fork or a private Discord application.

Environment overrides:

| Variable | Effect |
|---|---|
| `AGENT_PRESENCE_CLIENT_ID` | Overrides `clientId` (use your own Discord application ID) |
| `DISCORD_IPC_PATH` | Overrides Discord IPC socket discovery |
| `AGENT_PRESENCE_DISABLED=1` | Disables Agent Presence without editing config |
| `AGENT_PRESENCE_NO_GLOBAL_INSTALL=1` | Skips the automatic global npm install step in `install` |

The Daemon reads config when it starts. After editing config, restart it with `agent-presence off` and then `agent-presence on`, or let the next Agent Event start it.

## Troubleshooting

Start with:

```bash
npx agent-presence doctor
```

Example output:

```text
agent-presence 0.1.0
Node: v22.12.0
Config: /home/you/.config/agent-presence/config.json
Client ID: configured
Claude Code: detected — installed (config directory /home/you/.claude)
Codex: detected — installed (config directory /home/you/.codex)
OpenCode: detected — installed (config directory /home/you/.config/opencode, binary /home/you/.opencode/bin/opencode)
Daemon: running (/run/user/1000/agent-presence.sock)
Discord: found at /run/user/1000/discord-ipc-0
```

Common findings:

- **`Discord: not found`** — start the Discord desktop app, Vesktop, Snap, or Flatpak. Browser Discord is unsupported. For a custom install, set `DISCORD_IPC_PATH` or `discordIpcPath` in config.
- **Codex Hooks do not fire** — run `/hooks` in Codex and trust Agent Presence.
- **Claude Code Hooks do not fire** — approve the workspace trust prompt on first launch and check that `~/.claude/settings.json` still contains the Agent Presence Hook entries.
- **OpenCode is not detected** — Agent Presence supports OpenCode **V2 only**. Check that `opencode` is on `PATH` or `$XDG_CONFIG_HOME/opencode/` exists, then restart OpenCode after install.
- **Daemon not running** — check `agent-presence status`. `agent-presence off` disables Agent Presence; `agent-presence on` or the next Agent Event brings it back. A corrupt Agent config aborts only that Agent and leaves the file untouched while other Agents still install.
- **Presence disappeared** — after 10 quiet minutes without Events the Card clears by design. Override this with `staleMinutes` in config.

## How it works

```text
Agent ──Hook──▶ Adapter ──Event──▶ Daemon ──SET_ACTIVITY──▶ Discord IPC ──▶ Discord profile
                     ▲                │
OpenCode V2 plugin ──┘                └── Card builder (pure, in core/)
```

- Thin per-Agent **Adapters** translate Agent payloads into one normalized **Event**.
- A single **Daemon** owns the local Agent Presence socket, the Session table, the Card builder, and the one Discord IPC connection.
- Hooks and the OpenCode plugin talk to the Daemon over a local socket (Windows named pipe), with no TCP ports.
- Agent Presence is written in TypeScript and ships compiled JavaScript in `dist/`. The only runtime npm dependency is `@clack/prompts`, imported only by the CLI visuals and never by Hook, Daemon, or Discord hot paths.

More detail: [docs/architecture.md](docs/architecture.md) · Agent findings: [docs/agents/claude-code.md](docs/agents/claude-code.md), [docs/agents/codex.md](docs/agents/codex.md), [docs/agents/opencode.md](docs/agents/opencode.md) · Discord sockets: [docs/discord-detection.md](docs/discord-detection.md).

## Development

```bash
npm install
npm run build
npm test
```

Tests use Node's built-in `node:test` against the compiled `dist/` output, with a fake Discord IPC server for integration tests. They need no network and no real Discord account. `npm pack --dry-run` shows the published tarball: only `dist/`, the OpenCode plugin source files it loads, `package.json`, `README.md`, and `LICENSE`.

See [AGENTS.md](AGENTS.md) for coding-agent conventions and [GLOSSARY.md](GLOSSARY.md) for the project vocabulary.

### Maintainer release checklist

Discord Rich Presence assets belong to the Discord application displayed as `Agent Presence` (project name Agent Presence). Keys are lowercase and must match exactly:

- [x] `agentpresence` — Agent Presence logo, 1024×1024 PNG (uploaded after renaming the Discord app to `Agent Presence`)
- [x] `claude-code` — Claude Code Agent icon, 1024×1024 PNG
- [x] `codex` — Codex Agent icon, 1024×1024 PNG
- [x] `opencode` — OpenCode Agent icon, 1024×1024 PNG

See [assets/README.md](assets/README.md) for the full checklist, asset sources, and verification steps. Publishing the npm package and creating the GitHub release are maintainer release steps; see [docs/architecture.md](docs/architecture.md#current-state--release-gates).

## Disclaimer

Agent Presence is an independent open-source project. Agent Presence is not affiliated with, sponsored by, or endorsed by Anthropic, OpenAI, Anomaly/OpenCode, or Discord Inc. Claude Code, Codex, OpenCode, Discord, Clyde, and related names and logos belong to their respective owners and are used only to identify the corresponding product or Agent.

Agent Presence is released under the [MIT License](LICENSE). Terms: [TERMS.md](TERMS.md) · Privacy: [PRIVACY.md](PRIVACY.md).
