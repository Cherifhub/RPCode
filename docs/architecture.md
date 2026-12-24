# Agent Presence architecture

Status: v1 implemented against the approved design spec (`docs/superpowers/specs/2026-12-21-rpcode-design.md`). Live Discord IPC (S1) passed on 2026-12-22; live Claude Code/Codex Hook capture (S3) is an accepted risk because no subscription is available. See [Current state & release gates](#current-state--release-gates).

## Data flow

```text
Agent ──Hook──▶ Adapter ──Event──▶ Daemon ──SET_ACTIVITY──▶ Discord IPC ──▶ Discord profile
                     ▲                │
OpenCode V2 plugin ──┘                └── Card builder (pure, in core/)
```

- **Hook / OpenCode V2 plugin** — Agent lifecycle signals. Claude Code and Codex run `agent-presence hook <agent>`; the OpenCode V2 plugin subscribes to `ctx.event.subscribe` inside OpenCode.
- **Adapter** — per-Agent `detect()`, `install(ctx)`, `uninstall(ctx)`, and pure `translate(payload)`.
- **Event** — one normalized Agent Presence message. Adapters produce Events; nothing else does.
- **Daemon** — single background process. Owns the local agent-presence socket, Session table, Card builder, publisher, and the one Discord IPC connection.
- **Discord IPC** — hand-rolled Discord framing over `node:net` to the local Discord client socket (or Windows named pipe). No TCP ports, no Agent Presence server, no telemetry.

Dependency rule: `core/` imports nothing. Adapters know Agent words only. `discord/` knows the wire protocol only. `daemon/` wires core + discord + socket server. `cli/` wires adapters + daemon control. `bin/` dispatches one command. No cycles. Only `src/cli/ui.ts` imports `@clack/prompts` (dynamically, TTY only); Hook, Daemon, and Discord paths import zero npm packages.

## Repository layout

```text
src/
├── bin/agent-presence.ts              # entry: parse args, dispatch one command (dynamic imports)
├── cli/                       # install, uninstall, status, doctor, shared helpers, ui (Clack + plain fallback)
├── core/                      # events, sessions, card, config — pure, zero imports
├── daemon/                    # server (local socket, control line), publisher (throttle/dedupe/stale)
├── discord/                   # ipc (framing/handshake/SET_ACTIVITY), sockets (candidate discovery), reconnect
├── hook/hook.ts               # shared Hook program: bounded stdin → translate → send → always exit 0
├── adapters/
│   ├── types.ts               # AgentAdapter / Detection / InstallContext / InstallResult
│   ├── claude-code/           # detect · install (settings.json merge) · translate
│   ├── codex/                 # detect · install (hooks.json merge) · translate
│   └── opencode/              # detect · install (plugin copy) · translate · plugin/ (index.ts + socket-client.mjs)
└── lib/                       # paths (XDG/AppData) · atomic JSON merge/backup · binary lookup · socket client
test/                          # plain .mjs node:test importing dist/
├── fixtures/                  # synthetic Agent payloads per Event
├── unit/                      # translate · sessions · card · config · adapters · UI-ish helpers
├── integration/               # fake Discord IPC · daemon · Hook e2e · CLI install/uninstall · npm pack
└── helpers/                   # fake Discord server
```

TypeScript compiles `src/` to `dist/` (`npm run build`); users receive compiled JavaScript. `src/adapters/opencode/plugin/` is excluded from `tsc` because OpenCode loads its `.ts` plugin source directly and the plugin folder is copied byte-for-byte at install time. `package.json#files` ships `dist` and `src/adapters/opencode/plugin`, so the copy source always resolves from an installed package.

## Event schema (v1)

```json
{
  "version": 1,
  "agent": "claude-code",
  "sessionId": "abc123",
  "type": "tool.started",
  "model": "optional string",
  "project": "optional basename only, never a full path",
  "tool": "optional string",
  "time": 1734790000000
}
```

`type` is one of `session.started`, `prompt.submitted`, `tool.started`, `tool.finished`, `turn.finished`, `session.ended`. Adapters drop unknown payloads (`null`); the Daemon validates incoming Events and drops invalid ones silently.

## Session table and Card rules

- Table keyed by `agent + sessionId`. Stores status, first-seen time (timer anchor, never reset while the Session lives), last Event time, and optional `model`/`project`/`tool`. Optional fields are dropped at ingest unless the matching share toggle is enabled; Adapters may still include them in Events.
- Best Session = latest Event time; tie-break prefers a running status (`Thinking`/`Working`) over `Idle`.
- Status labels: `session.started → Ready`, `prompt.submitted → Thinking`, `tool.started → Working`, `tool.finished → Working`, `turn.finished → Idle`, `session.ended → remove Session`.
- Card (G1, fixed minimal): `type: 0` (Playing), `details: "<Agent label>"`, `state: "<status>"` plus enabled shares joined with ` · `, `timestamps.start` = anchor in **seconds**, `assets.large_image` = per-Agent lowercase key (`claude-code`, `codex`, `opencode`), `assets.large_text` = Agent label, `assets.small_image` = `agentpresence`, `assets.small_text` = `agentpresence`.
- Stale rule: no Events for `staleMinutes` (default 10) → clear Presence and empty the table. This also clears sessions from Agents killed without `session.ended`.
- Publish rule: dedupe identical Cards; minimum 5 s between `SET_ACTIVITY` publishes.

## Daemon

- Socket: Linux/macOS `$XDG_RUNTIME_DIR/agent-presence.sock` (fallback `~/.local/share/agent-presence/agent-presence.sock`); Windows `\\.\pipe\agent-presence`. The server listens on the socket itself, so a second Daemon fails fast. A stale Unix socket left by a crashed Daemon is detected with a short connection probe and removed before rebinding; a live listener is left alone and still yields `EADDRINUSE`.
- Accepts newline-delimited JSON Events (and the CLI `{"control":"stop"}` line). Malformed or oversized lines are dropped and never fatal.
- Owns Discord connection lifecycle: first successful handshake wins, rescan every 30 s while disconnected via `scheduleReconnect`, 30 s retry interval, and Discord candidate discovery from `discord/sockets.ts` (override always first → platform prefixes → extra client dirs).
- Spawned on demand by `install`, hooks, or the OpenCode plugin. No systemd/launchd service install in v1.
- `agent-presence status` probes the socket; `agent-presence off` and `uninstall` stop the Daemon with `{"control":"stop"}` and the server removes its filesystem socket. Runtime directory holds the socket path used by `status`/`off`. Deviation from the design spec's PID-file line: v1 does not maintain a PID file; socket probing is the single liveness check, avoiding stale-PID races.

## Discord IPC

Framing is opcode `u32 LE` + length `u32 LE` + JSON payload. Handshake opcode `0`: `{"v":1,"client_id":"…"}`; success is FRAME opcode `1` with a `READY` dispatch. `SET_ACTIVITY` sends `{cmd, args:{pid, activity}, nonce}`; clearing sends `activity: null`. Discovery order and client directories are documented in `docs/discord-detection.md`. Browser Discord exposes no local IPC socket and is unsupported; `doctor` says so plainly.

The built-in Discord application client ID is `DEFAULT_CLIENT_ID = 1584839578198482977` (`DEFAULT_CONFIG.clientId`). Users can override with config `clientId` or `AGENT_PRESENCE_CLIENT_ID`; IPC socket override is config `discordIpcPath` or `DISCORD_IPC_PATH`.

## Adapters (v1)

Each Adapter exports `detect()`, `install(ctx)`, `uninstall(ctx)`, and `translate(payload)`. Detection uses an Agent config dir or its binary on `PATH` (filesystem scan, no shell).

- **Claude Code** — detects `~/.claude/` or `claude`; config `~/.claude/settings.json`; merges Hook groups for `SessionStart`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`, `Stop`, `SessionEnd` with command `agent-presence hook claude-code`; preserves user entries; backs up changed files; corrupt JSON aborts that Agent untouched.
- **Codex** — detects `$CODEX_HOME/` (default `~/.codex/`) or `codex`; config `hooks.json`; same six Hook events with the frozen command `agent-presence hook codex`; adds `description: "Agent Presence hooks"` only when creating a new file; notes `/hooks` trust. Frozen command strings are required for Codex trust stability.
- **OpenCode V2 only** — detects `$XDG_CONFIG_HOME/opencode/` (default `~/.config/opencode/`) or `opencode`; copies `index.ts` + `socket-client.mjs` byte-identically to `<config>/opencode/plugins/agent-presence/`, leaving sibling user plugins alone; plugin listens to V2 events, translates them with the same mapping, and sends Events to the Daemon socket with on-demand Daemon spawn. Event names and payload shapes are recorded in `docs/agents/opencode.md`. Like the Hook path, the plugin skips sending when config has `enabled: false` or `AGENT_PRESENCE_DISABLED=1`, avoiding Daemon spawns while off.

Install context convention: Claude Code and Codex adapters receive the home root as `configDir`; OpenCode receives the config base (`$XDG_CONFIG_HOME` or `~/.config`) so it installs into `<base>/opencode/plugins/agent-presence/`. Hook environment variable names (`HOME`, `XDG_CONFIG_HOME`, `CODEX_HOME`) are honored by the corresponding detectors; the install context also carries the environment so Codex installs/uninstalls to `$CODEX_HOME/hooks.json` when `CODEX_HOME` is set. `agent-presence hook <agent>` skips sending when config is disabled or `AGENT_PRESENCE_DISABLED=1`, so disabled Hooks never spawn or wait for the Daemon. Config writes preserve existing file permissions and follow symlinks to their target; backups keep the source mode.

Hook program (`agent-presence hook <agent>`): reads stdin with a 1 MB budget → `translate` → one-line JSON to the Daemon socket (spawning Daemon on demand) → prints `{}` → exits 0. It catches everything and never surfaces failures into the Agent.

## CLI

Commands: `install [--agents a,b] [--dry-run]`, `uninstall [--purge]`, `status`, `doctor`, `on`, `off`, `hook <agent>`, hidden `daemon`, plus `--version`/`--help`.

- **install** — ensures `agent-presence` is available globally (`npm install -g agent-presence` unless already on `PATH` / from an installed location; skipped with `AGENT_PRESENCE_NO_GLOBAL_INSTALL=1`), detects Agents, runs every detected/supported Adapter (or `--agents` subset), writes default config if absent, starts the Daemon, prints summaries + per-Agent next steps. `--dry-run` detects and prints the plan without writing or starting anything. A corrupt Agent config increments failures and exits non-zero while other Agents still install.
- **uninstall** — removes only Agent Presence Hooks/plugin folders; stops the Daemon. `--purge` also removes config and Agent Presence runtime state.
- **status** — Daemon socket probe, config path + enabled state, per-Agent detected/installed state.
- **doctor** — version, Node version, config path plus invalid-config notice, client ID configured/not-set status, per-Agent detection signals + installed state, Daemon socket state (including stale socket warning), live Discord socket probe with candidate paths or a plain "not found" explanation (including that browser Discord is unsupported). Exit 0 even when Discord is missing.
- **on/off** — flips `enabled` in config; `off` also stops the Daemon and clears Presence.
- **ui** — TTY uses `@clack/prompts` visuals (intro, spinner, success, note, outro) with no interactive questions in v1; non-TTY falls back to plain lines with the same information. Clack is loaded by dynamic `import` only from `src/cli/ui.ts`, keeping `hook`/`daemon` startup free of npm dependency loading. If the dynamic import fails, the UI falls back to plain lines.

Config: `$XDG_CONFIG_HOME/agent-presence/config.json` (default `~/.config/agent-presence/config.json`) on Linux/macOS; `%APPDATA%\agent-presence\config.json` on Windows. Fields: `enabled`, `clientId`, `discordIpcPath`, `shareProject`, `shareModel`, `shareTool`, `staleMinutes`. Env overrides: `AGENT_PRESENCE_CLIENT_ID`, `DISCORD_IPC_PATH`, `AGENT_PRESENCE_DISABLED=1`. Defaults are privacy-first (`share*` all false, `staleMinutes: 10`).

## Tests and CI

- `node --test` plain `.mjs` tests run against compiled `dist/`, including fake Discord IPC servers and fake Agent fixtures. No network or real Discord is required.
- `test/integration/pack.test.mjs` checks `npm pack --dry-run` only ships `dist/**`, `src/adapters/opencode/plugin/**`, `package.json`, `README.md`, `LICENSE` — no tests, docs, or other sources — and stays well under the 2 MB install target (currently ~26 KB packed).
- CI (`.github/workflows/ci.yml`): GitHub Actions matrix Linux/macOS/Windows × Node 20/22: `npm ci`, `npm run build`, `npm test` (decision I1).
- Maintainer live checks: run a real Discord client with the Agent Presence application ID and verify Presence from a non-tester account; run Claude Code and Codex sessions with their live Hook payloads; then publish npm package (D1: try unscoped `agent-presence`) and GitHub release.

## Current state & release gates

Implemented and verified locally:

- Core Event schema, Session table, Card builder, config resolution; Discord IPC client/framing/discovery/reconnect; Daemon socket server + publisher; Claude Code, Codex, and OpenCode V2 Adapters; unified CLI with TTY Clack visuals and non-TTY plain fallback; `doctor`/`status`/`on`/`off`/`uninstall`/`hook` wiring.
- Fake-Discord integration coverage, temp-home CLI install/idempotence/uninstall tests, corrupt-config isolation, Hook exit-0/stdout/dispatch, `npm pack` contents check.
- OpenCode plugin was additionally loaded under a local OpenCode v2.6.6 `serve` run with a temp `XDG_CONFIG_HOME` and reported no plugin errors.

Release gates:

- **S1 live Discord IPC — passed 2026-12-22 (under the previous `RPCode` name).** The maintainer created the `RPCode` Discord application (ID `1584839578198482977`), uploaded all four art assets, and ran a live OpenCode Session on Linux. The owner account saw the Card, and a separate normal Discord account (not owner, not a tester) saw the same live Card: `RPCode / OpenCode / Thinking / timer counting`. The friend check needed no Discord app approval or publish step. Evidence is recorded in `docs/discord-detection.md`. **Re-verified under the new name (2026-12-23):** the Discord app displays as `Agent Presence` with the new logo uploaded as the `agentpresence` small asset. A live owner-account OpenCode Session showed `Agent Presence / OpenCode / Thinking` with the new small logo and a counting timer; the original 2026-12-22 non-tester check remains the latest non-tester evidence.
- **S3 live Claude Code / Codex Hook capture — accepted risk (2026-12-22).** The maintainer has no Claude Code or Codex subscription, and neither binary is installed locally. Adapters remain pinned to documented payloads and synthetic fixtures; live capture can be done later and fixtures/tests updated if fields differ.
- **Publish — approved 2026-12-22.** Publish the npm package (`agent-presence`, D1 name attempt), push the public GitHub repository, and create release `v0.1.0`. No telemetry will ever be added (non-goal).
