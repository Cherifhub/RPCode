<p align="center">
  <img src="assets/rpcode.png" width="128" height="128" alt="rpcode logo">
</p>

# rpcode

**Discord Rich Presence for coding agents.** Show what your coding Agent is doing — live — on your Discord profile.

```bash
npx rpcode install
```

One command detects every supported Agent installed on your machine and sets rpcode up for all of them. No questions, no accounts, no telemetry.

```text
rpcode install
Installing Claude Code: /home/you/.claude/settings.json
Installing Codex: /home/you/.codex/hooks.json
Installing OpenCode: /home/you/.config/opencode/plugins/rpcode
Daemon running
Next steps:
Codex: run /hooks and trust rpcode
Claude Code: approve the workspace trust prompt on first launch so Hooks can run.
OpenCode: the rpcode plugin loads automatically on the next start.
Done
```

*(Plain output shown; in a terminal rpcode uses Clack intro, spinner, success, and note visuals with the same information.)*

## What you get

A small Discord **Card** on your profile:

- The Agent name (`Claude Code`, `Codex`, or `OpenCode`)
- The current status: `Ready`, `Thinking`, `Working`, or `Idle`
- Elapsed time since the Session started
- Small rpcode logo

If you use several Agents or Sessions at once, the newest Event wins — no flapping between Cards. When all Agents go quiet, the Card clears after 10 minutes by default, even if an Agent was killed without ending its Session cleanly.

## Privacy first

rpcode runs entirely on your machine. It sends nothing to any rpcode server and collects no analytics, crashes, or usage data. The only network-adjacent socket is your **local** Discord IPC socket.

By default the Card shows **only** the Agent, status, and elapsed time. rpcode never sends prompts, responses, file contents, code, transcripts, or AI-generated summaries. Optional sharing toggles — all **off** by default:

| Setting | Default | What it would add to the Card |
|---|---|---|
| `shareProject` | `false` | Project folder **basename only** (never a full path) |
| `shareModel` | `false` | Model id (for example `claude-sonnet-4-5`) |
| `shareTool` | `false` | Tool name currently in use |

The Daemon drops these fields at ingest unless the matching toggle is enabled.

## Supported Agents and Discord clients

Requires **Node.js `>=20.12.0`** and a local **Discord desktop** client (browser Discord exposes no IPC and is unsupported).

| Agent | Official Discord desktop (Linux / macOS / Windows) | Snap | Flatpak | Vesktop |
|---|---|---|---|---|
| **OpenCode** (V2 only) | ✅ | ✅ | ✅ | ✅ |
| **Claude Code** | ✅ | ✅ | ✅ | ✅ |
| **Codex** | ✅ | ✅ | ✅ | ✅ |

Snap and Flatpak packages of Discord run on Linux only. Windows uses Discord named pipes. rpcode also checks common Snap, Flatpak, and Vesktop socket locations and lets `doctor` show exactly where it looked. Browser Discord is not supported because it has no local IPC socket.

Phase 2 Adapters (Cursor, Antigravity, Gemini CLI) are not part of v1.

### Per-Agent next steps after install

- **Claude Code** — rpcode merges command Hooks into `~/.claude/settings.json` (preserving your existing entries and writing a `.rpcode-bak.<timestamp>` backup first). Approve the workspace trust prompt on first launch so Hooks can run.
- **Codex** — rpcode merges command Hooks into `~/.codex/hooks.json` (or `$CODEX_HOME/hooks.json`). Run `/hooks` and trust rpcode. The Hook command string is frozen, so trust survives rpcode upgrades.
- **OpenCode V2** — rpcode copies its plugin to `$XDG_CONFIG_HOME/opencode/plugins/rpcode/` (default `~/.config/opencode/plugins/rpcode/`). OpenCode loads it automatically on the next start. OpenCode V1 is not supported.

The Daemon starts in the background on demand (from `install` or the first Hook/plugin Event). If Discord is not running yet, the Daemon stays silent and rescans for Discord every 30 seconds — Presence appears as soon as Discord starts.

## Commands

| Command | What it does |
|---|---|
| `npx rpcode install` | Ensure the `rpcode` binary, detect all Agents, install rpcode for each detected Agent, write default config if missing, start the Daemon |
| `npx rpcode install --dry-run` | Show what would be detected/installed without changing files or starting the Daemon |
| `npx rpcode install --agents claude-code,codex` | Limit installation to specific Agent ids |
| `npx rpcode uninstall` | Remove only rpcode entries/plugin folder; stop the Daemon. Existing user Hooks and plugins are preserved |
| `npx rpcode uninstall --purge` | Also delete rpcode config and runtime state |
| `npx rpcode status` | Show Daemon state, config path, and per-Agent detected/installed state |
| `npx rpcode doctor` | Diagnose Agents, installation state, Daemon socket, and Discord IPC discovery |
| `npx rpcode off` / `npx rpcode on` | Disable rpcode (stops the Daemon and clears Presence) or re-enable it |
| `npx rpcode --version` / `--help` | Version and usage |

Install needs the `rpcode` command on your `PATH` for Hooks to call later. If it is not there, `install` runs `npm install -g rpcode` for you; if that fails it stops with instructions instead of writing broken Hooks. Set `RPCODE_NO_GLOBAL_INSTALL=1` to skip this step (used for development/tests).

## Troubleshooting with `doctor`

```bash
npx rpcode doctor
```

Example output:

```text
rpcode 0.1.0
Node: v22.12.0
Config: /home/you/.config/rpcode/config.json
Claude Code: detected — installed (config directory /home/you/.claude)
Codex: detected — installed (config directory /home/you/.codex)
OpenCode: detected — installed (config directory /home/you/.config/opencode, binary /home/you/.opencode/bin/opencode)
Daemon: running (/run/user/1000/rpcode.sock)
Discord: found at /run/user/1000/discord-ipc-0
```

Common findings:

- **`Discord: not found`** — start the Discord desktop app (or Vesktop/Snap/Flatpak). Browser Discord is unsupported. If Discord is running and you use a custom install, set `DISCORD_IPC_PATH` or `discordIpcPath` in config.
- **Codex Hooks do not fire** — run `/hooks` in Codex and trust rpcode.
- **Claude Code Hooks do not fire** — approve the workspace trust prompt on first launch and check that `~/.claude/settings.json` still contains the rpcode Hook entries.
- **OpenCode is not detected** — rpcode supports OpenCode **V2 only**; check that `opencode` is on `PATH` or `$XDG_CONFIG_HOME/opencode/` exists, then restart OpenCode after install.
- **Daemon not running** — check `rpcode status`; `rpcode off` disables rpcode, and `rpcode on` (or the next Agent Event) brings it back. A corrupt Agent config file aborts only that Agent and leaves the file untouched, while other Agents still install.
- **Presence disappeared** — after 10 quiet minutes without Events the Card clears by design. Override with `staleMinutes` in config.
- **No Presence with a custom build** — the built-in Discord application client ID is maintainer-supplied; until it is configured, set `RPCODE_CLIENT_ID` or `clientId` to your own Discord application ID.

## Configuration

Config lives at `$XDG_CONFIG_HOME/rpcode/config.json` (default `~/.config/rpcode/config.json`) on Linux/macOS, and `%APPDATA%\rpcode\config.json` on Windows.

```json
{
  "enabled": true,
  "clientId": null,
  "discordIpcPath": null,
  "shareProject": false,
  "shareModel": false,
  "shareTool": false,
  "staleMinutes": 10
}
```

Environment overrides:

| Variable | Effect |
|---|---|
| `RPCODE_CLIENT_ID` | Overrides `clientId` (use your own Discord application ID) |
| `DISCORD_IPC_PATH` | Overrides Discord IPC socket discovery |
| `RPCODE_DISABLED=1` | Disables rpcode without editing config |
| `RPCODE_NO_GLOBAL_INSTALL=1` | Skips the automatic global npm install step in `install` |

The Daemon reads config when it starts. After editing config, restart it (for example `rpcode off` then `rpcode on`, with the next Agent Event starting the Daemon).

## How it works

```text
Agent ──Hook──▶ Adapter ──Event──▶ Daemon ──SET_ACTIVITY──▶ Discord IPC ──▶ Discord profile
                     ▲                │
OpenCode V2 plugin ──┘                └── Card builder (pure, in core/)
```

- Thin per-Agent **Adapters** translate Agent payloads into one normalized **Event**.
- A single **Daemon** owns the local rpcode socket, the Session table, the Card builder, and the one Discord IPC connection.
- Hooks and the OpenCode plugin talk to the Daemon over a local socket (Windows named pipe), with no TCP ports.
- rpcode is written in TypeScript and ships compiled JavaScript in `dist/`; the only runtime npm dependency is `@clack/prompts`, imported only by the CLI visuals and never by Hook/Daemon hot paths.

More detail: [docs/architecture.md](docs/architecture.md) · Agent findings: [docs/agents/claude-code.md](docs/agents/claude-code.md), [docs/agents/codex.md](docs/agents/codex.md), [docs/agents/opencode.md](docs/agents/opencode.md) · Discord sockets: [docs/discord-detection.md](docs/discord-detection.md).

## Development

```bash
npm install
npm run build
npm test
```

Tests use Node's built-in `node:test` against the compiled `dist/` output, with a fake Discord IPC server for integration tests. There is no test dependency on the network. `npm pack --dry-run` shows the published tarball (only `dist/`, the OpenCode plugin source files it loads, `package.json`, `README.md`, and `LICENSE`).

### Maintainer Discord asset checklist

Discord Rich Presence assets are uploaded to the rpcode Discord application; keys are lowercase and must match exactly:

- [ ] `claude-code` — Claude Code Agent icon, 1024×1024 PNG
- [ ] `codex` — Codex Agent icon, 1024×1024 PNG
- [ ] `opencode` — OpenCode Agent icon, 1024×1024 PNG
- [ ] `rpcode` — rpcode logo, 1024×1024 PNG

See [assets/README.md](assets/README.md) for the full upload checklist and verification steps. Publishing the npm package, setting the built-in Discord application client ID, and uploading assets are maintainer release steps; see [docs/architecture.md](docs/architecture.md#current-state--release-gates).

## License

MIT. rpcode is an independent project and is not affiliated with, sponsored by, or endorsed by Anthropic (Claude Code), OpenAI (Codex), OpenCode, or Discord. All product and company names are trademarks of their respective owners.
