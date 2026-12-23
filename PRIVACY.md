# AgentPresence Privacy Policy

Last updated: 2026-12-23

AgentPresence is a local-only Discord Rich Presence tool for coding Agents. It has no developer-operated server, no accounts, no analytics, and no telemetry. AgentPresence is an independent open-source project and is not affiliated with Discord Inc., Anthropic, OpenAI, or Anomaly/OpenCode.

## What AgentPresence does not collect

- AgentPresence does not collect personal data.
- AgentPresence does not send prompts, responses, file contents, code, transcripts, or AI-generated summaries.
- AgentPresence has no analytics, crash reporting, advertising, or usage tracking.

## Data stored on your machine

AgentPresence stores only local files needed to work:

- The installed npm package files.
- Local config at `$XDG_CONFIG_HOME/agentpresence/config.json` (default `~/.config/agentpresence/config.json`) on Linux/macOS, and `%APPDATA%\agentpresence\config.json` on Windows. This may include `enabled`, an optional `clientId` override, an optional `discordIpcPath` override, the `shareProject`, `shareModel`, and `shareTool` toggles, and `staleMinutes`.
- A local socket or named pipe used by Hooks and the OpenCode plugin to reach the Daemon: `$XDG_RUNTIME_DIR/agentpresence.sock` or `~/.local/share/agentpresence/agentpresence.sock` on Linux/macOS, and `\\.\pipe\agentpresence` on Windows.
- Hook entries added to your Agent configs (Claude Code `settings.json`, Codex `hooks.json`, and the OpenCode plugin folder), plus local `.agentpresence-bak.<timestamp>` backup files when AgentPresence changes an existing config.

These files stay on your machine until you remove them with `agentpresence uninstall --purge` or delete them yourself.

## What leaves your machine

- AgentPresence sends Discord Rich Presence activity (`SET_ACTIVITY`) only to the **local Discord desktop client** through Discord's local IPC socket or named pipe. AgentPresence does not operate a remote server.
- The default Card contains the Agent label, status, elapsed time, and image/text fields (`agentpresence` and per-Agent image keys). Discord may display this Card to you and to other Discord users according to Discord's own features, settings, and privacy policy.
- Optional fields are **off by default**. If you turn on `shareProject`, `shareModel`, or `shareTool`, the Card adds only the project folder basename, model name, or tool name respectively. Full paths, prompts, responses, file contents, code, transcripts, and AI-generated summaries are never sent.
- Installing or upgrading via npm contacts the npm registry under npm's own terms and privacy policy.
- Opening links to GitHub contacts GitHub under GitHub's own terms and privacy policy.

## Your controls

- Disable Presence at any time with `agentpresence off` or `AGENTPRESENCE_DISABLED=1`.
- Remove Hooks and the OpenCode plugin with `agentpresence uninstall`; add `--purge` to also remove AgentPresence config and runtime state.
- Delete any remaining `.agentpresence-bak.<timestamp>` backup files yourself.

## Changes and contact

Updates to this policy are posted in the AgentPresence repository. Questions or issues can be raised at <https://github.com/Cherifhub/AgentPresence/issues>. Do not include secrets, tokens, or personal data in public issues.
