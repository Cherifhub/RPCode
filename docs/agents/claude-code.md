# Claude Code Adapter

Source: official Claude Code hooks reference (`https://code.claude.com/docs/en/hooks`),
fetched 2026-12-21.

> Fixture provenance: the Claude Code binary was not on `PATH` in this environment and
> the maintainer has no Claude Code subscription, so `test/fixtures/claude-code/*.json`
> are synthetic payloads built from the documented schemas, not live-captured
> transcripts. Live capture is an accepted risk for v0.1.0; replace fixtures when a live
> Hook capture is available, since field names are the documented contract.

## Install shape

File: `~/.claude/settings.json` (or `<configDir>/.claude/settings.json` for tests).
Merge one matcher group per event into `hooks`, preserving every existing user entry:

```json
{
  "hooks": {
    "SessionStart": [
      { "matcher": "", "hooks": [{ "type": "command", "command": "agent-presence hook claude-code" }] }
    ]
  }
}
```

Events installed: `SessionStart`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`, `Stop`,
`SessionEnd`. The command string is the frozen constant `agent-presence hook claude-code`.

## Input fields

Common fields: `session_id`, `cwd`, `hook_event_name`, `transcript_path` (unstable,
unused), optional `prompt_id`, `permission_mode`, `agent_id`, `agent_type`.

Event-specific fields used by Agent Presence:

- `SessionStart`: `source`, optional `model` (present when an active model is known).
- `UserPromptSubmit`: `prompt` (must never leave the Hook).
- `PreToolUse`: `tool_name`, `tool_input` (unused), `tool_use_id`.
- `PostToolUse`: `tool_name`, `tool_input`, `tool_response`, `tool_use_id`.
- `Stop`: `stop_hook_active`, `last_assistant_message` (unused).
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

`test/fixtures/claude-code/<agent-presence-event-type>.json` holds one synthetic Hook payload
per Agent Presence Event type, using the documented field names above. File basename = expected
translated `type`. Live-captured payloads can replace them without changing field names.

## Output contract

Print `{}` on stdout and exit `0` for every event. Claude Code treats exit 0 with JSON
output as success; `{}` carries no decision and never blocks a tool call or prompt.
`SessionEnd` discards output. Any malformed stdin still exits 0 with `{}` so the Agent
never shows a Hook failure.
