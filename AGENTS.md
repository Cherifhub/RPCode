# AGENTS.md

Agent Presence is a Discord Rich Presence tool for coding Agents. One Daemon owns one Discord IPC connection and shows the best live Session as a Card. Display name: **Agent Presence**. Slug, package name, and command: **agent-presence**. Discord asset keys stay **agentpresence**. Repository URLs use `Cherifhub/agent-presence`.

Read [GLOSSARY.md](GLOSSARY.md) before naming anything. The project words (Agent, Session, Presence, Card, Hook, Event, Adapter, Daemon, Card builder) have no synonyms.

## Commands

```bash
npm install
npm run build        # tsc: src/ -> dist/
npm test             # build, then node --test against dist/
npm pack --dry-run   # verify the published file list
```

Run `npm test` before every commit. It must pass on Linux, macOS, and Windows; CI runs Node 20 and 22.

## Read next

- Architecture, data flow, invariants → [docs/architecture.md](docs/architecture.md)
- Discord socket paths and client variants → [docs/discord-detection.md](docs/discord-detection.md)
- Claude Code Hook payloads → [docs/agents/claude-code.md](docs/agents/claude-code.md)
- Codex Hook payloads and trust → [docs/agents/codex.md](docs/agents/codex.md)
- OpenCode V2 events and plugin → [docs/agents/opencode.md](docs/agents/opencode.md)
- Approved requirements → [docs/superpowers/specs/2026-12-21-rpcode-design.md](docs/superpowers/specs/2026-12-21-rpcode-design.md)

## Layout

- `src/core/` — pure Event, Session, Card, and config logic. Imports nothing.
- `src/adapters/<agent>/` — per-Agent `detect`, `install`, `uninstall`, `translate`. One folder per Agent.
- `src/daemon/` — local socket server and Card publisher.
- `src/discord/` — IPC framing, handshake, `SET_ACTIVITY`, socket discovery.
- `src/hook/` — shared Hook program for Claude Code and Codex.
- `src/cli/` — install, uninstall, status, doctor, shared helpers, Clack UI.
- `src/lib/` — paths, atomic JSON, binary lookup, socket client.
- `test/unit/` and `test/integration/` — plain `.mjs` tests. Fixtures are named by canonical Event type.

## Invariants

- **Privacy defaults stay off.** `shareProject`, `shareModel`, and `shareTool` default to `false`, and the Daemon drops those fields at ingest unless the matching toggle is on. Never send prompts, responses, file contents, transcripts, or generated summaries.
- **The Hook is invisible to the Agent.** It reads bounded stdin (1 MB), sends at most one Event, prints `{}`, always exits 0, and catches every error.
- **Hot paths stay dependency-free.** Only `src/cli/ui.ts` may import `@clack/prompts`, and only by dynamic import. Hook, Daemon, and Discord paths import zero npm packages.
- **Card keys are frozen.** Asset keys are lowercase: `claude-code`, `codex`, `opencode`, `agentpresence`. Timestamps are seconds. Card shape is fixed by decision G1.
- **The Discord client ID is public, not a secret.** Never commit a Client Secret, bot token, or user token. `DEFAULT_CLIENT_ID` in `src/core/config.ts` is the public application ID.
- **Sockets, not ports.** Hooks and the plugin talk to the Daemon over a local Unix socket or Windows named pipe. No TCP listener.
- **OpenCode V2 only.** The plugin source under `src/adapters/opencode/plugin/` is copied byte-for-byte at install time and is excluded from `tsc`. It must stay in sync with `src/lib/socket-client.ts` and `src/lib/paths.ts`.
- **Published files are minimal.** `package.json#files` ships only `dist` and `src/adapters/opencode/plugin`. Keep tests, docs, and other sources out of the tarball.

## Conventions

- TypeScript, strict mode, ES modules, no semicolons, single quotes.
- Keep Adapter logic in its Agent folder; keep shared logic in `core/` or `lib/`.
- Add or update a test for every behavior change. Prefer a fixture named after the Event it produces.
- Update the matching doc when a protocol, path, or user-visible behavior changes.
- Do not commit `.opencode/`, `.superpowers/`, `dist/`, `node_modules/`, or backup files.
- Do not leave `agent-presence daemon` processes running after tests.

## Release gates

S1 live Discord IPC passed on 2026-12-22. S3 live Claude Code/Codex Hook capture is an accepted risk for v0.1.0 (no subscription available; fixtures stay synthetic). GitHub push, npm publish, and the GitHub release need explicit maintainer approval. See [docs/architecture.md](docs/architecture.md#current-state--release-gates).
