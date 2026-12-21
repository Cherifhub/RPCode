# rpcode — Design Spec

- **Status:** Approved by Cherif (conversation, 2026-12-21)
- **Tagline:** rpcode — Discord Rich Presence for coding agents
- **License:** MIT (decision H1)

## Glossary (ubiquitous language — use these words everywhere)

- **Agent** — a coding tool. v1: OpenCode, Claude Code, Codex.
- **Session** — one conversation in one Agent, identified by the Agent's session id.
- **Presence** — the Discord profile status. It shows one Card.
- **Card** — the Presence content: `details`, `state`, timestamps, assets.
- **Hook** — a signal an Agent sends to a command at lifecycle points (JSON on stdin).
- **Event** — one normalized rpcode message (schema below). Adapters produce Events; nothing else does.
- **Adapter** — the per-Agent translator + installer + detector. One folder per Agent.
- **Daemon** — the single background rpcode process. It owns the one Discord IPC connection.
- **Card builder** — pure function: best Session + config → Card (activity object).

No synonyms. Docs, code, and tests use only these words for these concepts.

## Goal

Show what coding Agents are doing on a Discord profile, live, for every user:

```bash
npx rpcode install   # detects all installed Agents, installs for all of them
```

**Non-goals (v1):** PreMiD presence, AI summaries of work, template engine, VS Code extension Agents without Hooks (Copilot/Cline), party/join secrets, OpenCode V1, Cursor/Antigravity/Gemini CLI (phase 2, same Adapter contract).

**Lightweight rule (cost-benefit):** a dependency must be small, pure JS, remove more code than it weighs, and stay out of Hook/Daemon hot paths where possible. Target: install < 2 MB, Hook run < ~100 ms, Daemon silent when idle except a Discord rescan every 30 s, no telemetry ever.

## Locked decisions

| # | Decision |
|---|---|
| A1 | Clack (`@clack/prompts`) for **install visuals only** — intro, task/spinner lines, success logs, closing note. **No interactive questions in v1.** Non-TTY output falls back to plain log lines with identical information. |
| B2 | **TypeScript** in `src/`, compiled to `dist/` (shipped). Users never install the compiler. Tests are plain `.mjs` importing `dist/`. Only runtime dependency tree: Clack (CLI import path only). |
| C1 | Hook/Plugin → Daemon over a **local socket / Windows named pipe** (`node:net`). No ports. |
| D1 | Try unscoped npm name `rpcode` first; scoped `@<username>/rpcode` fallback at publish time if npm rejects it. |
| E1 | **Maintainer-owned Discord application** named `rpcode`; its client ID ships as the default. Config/env override allowed. Spike S1 must verify unauthenticated `SET_ACTIVITY` for a non-tester account. |
| F1 | OpenCode **V2 only** in v1. |
| G1 | **Fixed minimal Card** + privacy toggles `shareProject`, `shareModel`, `shareTool` — all **off** by default. No template engine. |
| H1 | MIT license. |
| I1 | CI fake-Discord tests on Linux/macOS/Windows + maintainer live test on Linux. |

## Architecture

```text
Agent ──Hook──▶ Adapter ──Event──▶ Daemon ──SET_ACTIVITY──▶ Discord IPC ──▶ Discord profile
                     ▲                │
OpenCode V2 plugin ──┘                └── Card builder (pure, in core/)
```

Dependency rule: `core/` imports nothing. Adapters know Agent words only. `discord/` knows wire protocol only. `daemon/` wires core + discord + socket server. `cli/` wires adapters + daemon control. `bin/` wires nothing. No cycles.

### Event schema (v1)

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

`type` ∈ `session.started | prompt.submitted | tool.started | tool.finished | turn.finished | session.ended`. Adapters drop unknown payloads (return `null`). The Daemon validates with `core/events.ts` and drops invalid Events silently.

### Session table + Card rules (pure, in `core/`)

- Table keyed by `agent + sessionId`. Stores: status, first-seen time (timer anchor, never reset while Session lives), last Event time, optional model/project/tool (kept only if the matching share toggle is on — the Adapter still sends them; the Daemon drops them at ingest when off).
- Best Session = latest Event time; tie-break: running (Thinking/Working) over Idle.
- Status labels: `session.started → Ready`, `prompt.submitted → Thinking`, `tool.started → Working`, `tool.finished → Working`, `turn.finished → Idle`, `session.ended → remove Session`.
- Card: `type: 0` (Playing), `details: "<Agent label>"`, `state: "<status>"` plus enabled shares joined with ` · `, `timestamps.start` = anchor in **seconds**, `assets.large_image` = per-Agent key (`claude-code`, `codex`, `opencode`), `assets.large_text` = Agent label, `assets.small_image` = `rpcode`, `assets.small_text` = `rpcode`. Asset keys are lowercase (Discord lowercases uploads).
- Stale rule: no Events for 10 minutes (configurable `staleMinutes`) → clear Presence, empty the table.
- Publish rule: dedupe identical Cards; minimum 5 s between publishes.

### Daemon

- Socket: Linux/macOS `$XDG_RUNTIME_DIR/rpcode.sock` (fallback `~/.local/share/rpcode/rpcode.sock`); Windows `\\.\pipe\rpcode`. Single-instance by bind: a second start fails fast and exits.
- Accepts newline-delimited JSON Events. Malformed lines are dropped, never fatal.
- Owns the Discord connection lifecycle (below) and the publisher loop.
- Spawns on demand: Hook/Plugin connects; on `ENOENT`/refused it starts `rpcode daemon` detached and retries once. No systemd/launchd/service install in v1.
- PID + socket path in the runtime dir for `status`/`off`.

### Discord IPC (`src/discord/`)

Hand-rolled, `node:net` only (~150 lines). Framing: opcode `u32 LE` + length `u32 LE` + JSON.

- Handshake opcode 0: `{"v":1,"client_id":"…"}`. Success = FRAME opcode 1 with `READY` dispatch.
- `SET_ACTIVITY`: `{cmd, args:{pid, activity}, nonce}`. Clear = `activity: null`.
- Socket discovery (`sockets.ts`), first successful handshake wins, rescan every 30 s while disconnected, backoff capped at 30 s:
  - Override first: env `DISCORD_IPC_PATH` or config `discordIpcPath`.
  - Windows: `\\?\pipe\discord-ipc-{0..9}`.
  - Linux/macOS official prefixes, in doc order: `$XDG_RUNTIME_DIR`, `$TMPDIR`, `$TMP`, `$TEMP`, `/tmp`, slots `{0..9}`.
  - Extra client dirs (belt and braces, verified by `doctor`): `~/.config/discord`, `~/.config/vesktop`, `~/snap/discord/common/.config/discord`, `~/.var/app/com.discordapp.Discord/config/discord`, `~/.var/app/dev.vencord.Vesktop/config/vesktop`, macOS `~/Library/Application Support/discord`.
- Browser Discord exposes no IPC: unsupported, `doctor` says so plainly.

### Adapters (v1: three)

Each Adapter exports exactly: `detect(): Promise<Detection>`, `install(ctx)`, `uninstall(ctx)`, `translate(payload: unknown): Event | null`.

- **Detection:** Agent config dir exists OR Agent binary found on `PATH` (filesystem PATH scan, no shell).
  - Claude Code: `~/.claude/` or binary `claude`. Config: `~/.claude/settings.json`.
  - Codex: `$CODEX_HOME/` (default `~/.codex/`) or binary `codex`. Config: `~/.codex/hooks.json`.
  - OpenCode: `$XDG_CONFIG_HOME/opencode/` (default `~/.config/opencode/`) or binary `opencode`.
- **Claude Code:** command Hooks for `SessionStart`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`, `Stop`, `SessionEnd`. Installer merges a hook group (matcher `""`, command `rpcode hook claude-code`) into `settings.json`, preserving all user entries. Backup written first; parse failure aborts that Agent untouched.
- **Codex:** same command Hooks in `hooks.json` (`SessionStart`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`, `Stop`, `SessionEnd`). Command string is **stable forever** (Codex trust is a hash of the definition; changing it forces re-trust). Installer prints the next step: open `/hooks` and trust rpcode.
- **OpenCode (V2):** plugin files copied to `<config>/opencode/plugins/rpcode/` (`index.ts` + `socket-client.mjs`, the only shipped `.ts` — OpenCode loads it). Plugin subscribes via `ctx.event.subscribe`, translates with the same pure logic shape, sends Events to the Daemon socket. Exact V2 event names/shapes are **spike S2 output**, recorded in `docs/agents/opencode.md` before Adapter code.

Hook program (`rpcode hook <agent>`): read stdin → `translate` → send one-line JSON to Daemon socket → print `{}` → exit 0. **Always** exit 0, catch everything, budget ~1 s, fail silent. (Spike S3 confirms required stdout per event per Agent; `{}` is the safe universal no-op.)

### CLI

Commands: `install [--agents a,b] [--dry-run]`, `uninstall [--purge]`, `status`, `doctor`, `on`, `off`, `hook <agent>`, `daemon` (hidden).

- `install` (no flags): ensure global binary exists (`npm install -g rpcode` if `rpcode` not on PATH), detect Agents, install for **all detected**, start Daemon, write default config if absent, print per-Agent summary + next steps. Visuals via Clack when TTY; plain lines otherwise. No questions.
- `uninstall`: remove only rpcode entries (matched by exact command string / plugin folder), stop Daemon. `--purge` also deletes config + logs.
- `doctor`: per-Agent detected/installed, Daemon state, Discord candidate found (path), config path, versions. The support command.
- Config: `$XDG_CONFIG_HOME/rpcode/config.json` (Windows `%APPDATA%\rpcode\config.json`): `enabled`, `clientId`, `discordIpcPath`, `shareProject`, `shareModel`, `shareTool`, `staleMinutes`. Env overrides: `RPCODE_CLIENT_ID`, `DISCORD_IPC_PATH`, `RPCODE_DISABLED=1`.

## Repo layout

```text
rpcode/
├── package.json            # bin ./dist/bin/rpcode.js · files [dist, plugins] · engines node>=20.12
├── tsconfig.json           # src → dist (publish)
├── README.md  LICENSE  GLOSSARY.md
├── assets/                 # logo.png 1024px (source for Discord upload)
├── docs/
│   ├── architecture.md     # this spec, kept current
│   ├── discord-detection.md
│   └── agents/             # claude-code.md · codex.md · opencode.md (spike findings)
├── src/
│   ├── bin/rpcode.ts       # entry: parse args, dispatch one command
│   ├── cli/                # install · uninstall · status · doctor · on/off · ui (Clack + plain fallback)
│   ├── core/               # events · sessions · card · config (pure, zero imports)
│   ├── daemon/             # server (socket, lock, spawn) · publisher (throttle/dedupe/stale)
│   ├── discord/            # ipc (framing/handshake/SET_ACTIVITY) · sockets · reconnect
│   ├── hook/hook.ts        # shared Hook program logic
│   ├── adapters/
│   │   ├── claude-code/    # detect · install · translate
│   │   ├── codex/          # detect · install · translate
│   │   └── opencode/       # detect · install · translate · plugin/ (index.ts + socket-client.mjs)
│   └── lib/                # paths (XDG/AppData) · atomic JSON · binary lookup · silent log
└── test/                   # plain .mjs node:test against dist/
    ├── fixtures/           # recorded Hook JSON per Agent per event (from spikes/docs)
    ├── unit/               # translate · card · sessions · config merge
    ├── integration/        # fake Discord IPC server · hook→daemon→fake Discord
    └── install/            # temp-home install/uninstall, idempotence (run twice)
```

CI: GitHub Actions, `node:test`, matrix ubuntu/macos/windows × Node 20/22, `npm run build && npm test` (decision I1).

## Spikes (phase 0, before Adapter code)

- **S1 Discord:** with a fresh maintainer app, verify unauthenticated `SET_ACTIVITY` after handshake from a **non-tester** account; record socket paths found on the maintainer's Linux (which Discord client?) in `docs/discord-detection.md`.
- **S2 OpenCode V2:** throwaway logging plugin; record exact event type strings + payload shapes for session/prompt/tool/stop lifecycle into `docs/agents/opencode.md`.
- **S3 Claude Code + Codex Hooks:** confirm payload fields used by translators and required stdout per event; save fixture JSON under `test/fixtures/`.

## Phases

0. Spikes S1–S3 → docs + fixtures.
1. Core + Discord IPC + Daemon, proven against fake Discord (integration tests).
2. CLI install/uninstall/status/doctor with Clack visuals + plain fallback.
3. Claude Code + Codex Adapters (Hook program end-to-end).
4. OpenCode V2 plugin Adapter.
5. Public polish: README with install GIF/screenshots, Discord assets uploaded (logo + 3 Agent icons, keys lowercase), `doctor` output in troubleshooting docs, first npm publish (D1 naming attempt), GitHub release.

## Risks

- Tester-limit enforcement on unauthenticated `SET_ACTIVITY` → S1 gates E1; fallback is E2-style per-user app ID via config (already supported by override).
- Codex Hook trust hash changes if the command string ever changes → command string frozen in `core` constants, never templated with versions/paths.
- OpenCode V2 event churn → all V2 knowledge isolated in the OpenCode Adapter + its docs file.
- Discord socket path variance (Snap/Flatpak/Vesktop) → scanner tries official prefixes **and** client dirs; `doctor` makes misses visible.
- Clack in non-TTY (piped `npx`) → `cli/ui.ts` detects TTY and degrades to plain lines with the same content.

## Success criteria (v1)

One command installs for all detected Agents; Presence shows correct Agent/status/elapsed within seconds; closing all Agents clears Presence within the stale window; `uninstall` restores configs to only-user-entries; `doctor` explains every failure mode above; zero Hook failures ever surface inside an Agent (exit 0 always).
