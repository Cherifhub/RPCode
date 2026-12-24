# Agent Presence Privacy Policy

Last updated: 2026-12-23

Agent Presence is a local-only Discord Rich Presence tool for coding Agents. It has no developer-operated server, no accounts, no analytics, and no telemetry. Agent Presence is an independent open-source project and is not affiliated with Discord Inc., Anthropic, OpenAI, or Anomaly/OpenCode.

## What Agent Presence does not collect

- Agent Presence does not collect personal data.
- Agent Presence does not send prompts, responses, file contents, code, transcripts, or AI-generated summaries.
- Agent Presence has no analytics, crash reporting, advertising, or usage tracking.

## Data stored on your machine

Agent Presence stores only local files needed to work:

- The installed npm package files.
- Local config at `$XDG_CONFIG_HOME/agent-presence/config.json` (default `~/.config/agent-presence/config.json`) on Linux/macOS, and `%APPDATA%\agent-presence\config.json` on Windows. This may include `enabled`, an optional `clientId` override, an optional `discordIpcPath` override, the `shareProject`, `shareModel`, and `shareTool` toggles, and `staleMinutes`.
- A local socket or named pipe used by Hooks and the OpenCode plugin to reach the Daemon: `$XDG_RUNTIME_DIR/agent-presence.sock` or `~/.local/share/agent-presence/agent-presence.sock` on Linux/macOS, and `\\.\pipe\agent-presence` on Windows.
- Hook entries added to your Agent configs (Claude Code `settings.json`, Codex `hooks.json`, and the OpenCode plugin folder), plus local `.agent-presence-bak.<timestamp>` backup files when Agent Presence changes an existing config.

These files stay on your machine until you remove them with `agent-presence uninstall --purge` or delete them yourself.

## What leaves your machine

- Agent Presence sends Discord Rich Presence activity (`SET_ACTIVITY`) only to the **local Discord desktop client** through Discord's local IPC socket or named pipe. Agent Presence does not operate a remote server.
- The default Card contains the Agent label, status, elapsed time, and image/text fields (`agentpresence` and per-Agent image keys). Discord may display this Card to you and to other Discord users according to Discord's own features, settings, and privacy policy.
- Optional fields are **off by default**. If you turn on `shareProject`, `shareModel`, or `shareTool`, the Card adds only the project folder basename, model name, or tool name respectively. Full paths, prompts, responses, file contents, code, transcripts, and AI-generated summaries are never sent.
- Installing or upgrading via npm contacts the npm registry under npm's own terms and privacy policy.
- Opening links to GitHub contacts GitHub under GitHub's own terms and privacy policy.

## Your controls

- Disable Presence at any time with `agent-presence off` or `AGENT_PRESENCE_DISABLED=1`.
- Remove Hooks and the OpenCode plugin with `agent-presence uninstall`; add `--purge` to also remove Agent Presence config and runtime state.
- Delete any remaining `.agent-presence-bak.<timestamp>` backup files yourself.

## Changes and contact

Updates to this policy are posted in the Agent Presence repository. Questions or issues can be raised at <https://github.com/Cherifhub/agent-presence/issues>. Do not include secrets, tokens, or personal data in public issues.
