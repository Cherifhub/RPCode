# Codex Adapter

Source: official Codex hooks documentation (`https://developers.openai.com/codex/hooks`),
fetched 2026-12-21.

> Fixture provenance: the Codex binary was not on `PATH` in this environment and the
> maintainer has no Codex subscription, so `test/fixtures/codex/*.json` are synthetic
> payloads built from the documented schemas, not live-captured transcripts. Live
> capture is an accepted risk for v0.1.0; replace fixtures when Codex is available.

## Install shape

File: `$CODEX_HOME/hooks.json`, default `~/.codex/hooks.json`.
Create it when missing; preserve existing user groups when present:

```json
{
  "description": "Agent Presence hooks",
  "hooks": {
    "SessionStart": [
      { "matcher": "", "hooks": [{ "type": "command", "command": "agent-presence hook codex" }] }
    ]
  }
}
```

Events installed: `SessionStart`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`, `Stop`,
`SessionEnd`. Command string is the frozen constant `agent-presence hook codex`. Codex records
trust against a hash of the exact hook definition; never template the command with
versions, paths, or environment values.

After install, Codex prints a warning to review hooks. Open `/hooks` and trust Agent Presence.

## Input fields

Common fields: `session_id`, `cwd`, `hook_event_name`, `model` (active model slug),
`transcript_path` (unstable, unused).

Event-specific fields used by Agent Presence:

- `SessionStart`: `source`.
- `UserPromptSubmit`: `prompt` (must never leave the Hook), `turn_id`.
- `PreToolUse`: `tool_name`, `tool_use_id`, `tool_input` (unused), `turn_id`.
- `PostToolUse`: `tool_name`, `tool_use_id`, `tool_input`, `tool_response`, `turn_id`.
- `Stop`: `stop_hook_active`, `last_assistant_message` (unused), `turn_id`.
- `SessionEnd`: `reason`.

## Field mapping

| Hook event | Event `type` |
| --- | --- |
| `SessionStart` | `session.started` |
| `UserPromptSubmit` | `prompt.submitted` |
| `PreToolUse` | `tool.started` |
| `PostToolUse` | `tool.finished` |
| `Stop` | `turn.finished` |
| `SessionEnd` | `session.ended` |

- `sessionId` = `session_id`.
- `project` = basename of `cwd` (never a full path).
- `model` = `model` when present.
- `tool` = `tool_name` when present.
- `time` = Hook process time in ms.
- Unknown event or missing `session_id` → `null` (no Event).

## Fixtures

`test/fixtures/codex/<agent-presence-event-type>.json` holds one synthetic Hook payload per Agent Presence
Event type, using the documented field names above. File basename = expected translated
`type`. Live-captured payloads can replace them without changing field names.

## Output contract

Print `{}` on stdout and exit `0`. Codex's `Stop` hook expects JSON when it exits 0
(plain text is invalid); `{}` is valid and makes no continuation decision. Any malformed
stdin still prints `{}` and exits 0.
