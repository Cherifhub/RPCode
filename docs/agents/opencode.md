# OpenCode V2 Adapter

Verified locally on 2026-12-21 against OpenCode `v2.6.6`.

Sources: `https://opencode.ai/docs/build/plugins/server/` and the OpenCode OpenAPI
document (`https://opencode.ai/docs/openapi.json`) for `V2Event` schemas.

> Fixture provenance: `test/fixtures/opencode/*.json` are synthetic payloads built from
> the published V2 event schemas (checked against v2.6.6 docs), not live-captured model
> sessions. A model turn was not run during this spike to avoid provider usage/cost.
> Replace with live captures when convenient; the event types below are the contract.

## Plugin format

V2 plugins export a default object created by `Plugin.define`:

```ts
import { Plugin } from "@opencode/plugin"

export default Plugin.define({
  id: "agent-presence",
  setup(ctx) {
    const controller = new AbortController()
    void (async () => {
      for await (const event of ctx.event.subscribe({ signal: controller.signal })) {
        // translate and send Event
      }
    })()
    return () => controller.abort()
  },
})
```

Local plugin folders are auto-discovered under the OpenCode config directory:

`~/.config/opencode/plugins/<name>/` (or `$XDG_CONFIG_HOME/opencode/plugins/<name>/`).

Agent Presence installs `index.ts` and `socket-client.mjs` into
`<configDir>/opencode/plugins/agent-presence/`. The plugin is self-contained because OpenCode
loads it directly.

## Event mapping

V2 event envelope fields: `type`, `created`, `location.directory`, `data`.

| OpenCode V2 event | Agent Presence Event `type` | Notes |
| --- | --- | --- |
| `session.created` | `session.started` | `data.sessionID`; `model` from `data.model.id` |
| `session.step.started` | `prompt.submitted` | `data.sessionID`; `model` from `data.model.id`; each model step starts Thinking |
| `session.tool.input.started` | `tool.started` | `data.sessionID`; `tool` from `data.name` |
| `session.tool.success` | `tool.finished` | `data.sessionID`; keeps model/tool already stored in Daemon |
| `session.tool.failed` | `tool.finished` | same |
| `session.idle` | `turn.finished` | `data.sessionID` |
| `session.execution.interrupted` | `turn.finished` | `data.sessionID` |
| `session.deleted` | `session.ended` | `data.sessionID` |
| all other events | `null` | ignored |

Derived fields:

- `sessionId` = `data.sessionID`.
- `project` = basename of `location.directory` (never the full path).
- `model` = `data.model.id` when present.
- `tool` = `data.name` when present.
- `agent` = `"opencode"`.
- `time` = Hook/plugin process time in ms.

`session.tool.called` is intentionally not translated; the tool name arrives on
`session.tool.input.started`, which fire before the tool executes.

## Fixtures

`test/fixtures/opencode/<agent-presence-event-type>.json` holds one synthetic V2 event envelope per
Agent Presence Event type. File basename = expected translated `type`. `tool.finished.json` uses
`session.tool.success`; `session.tool.failed` has the same mapping. The
`prompt.submitted.json` fixture uses `session.step.started`; `session.execution.interrupted`
and `session.idle` both map to `turn.finished`.

## Plugin socket note

`plugin/socket-client.mjs` is a standalone plain-ESM mirror of the Daemon socket client
(connect, send one JSON line, 1 s timeout, spawn `agent-presence daemon` on a missed connect).
It also mirrors the config path (`XDG_CONFIG_HOME`/`HOME`/`APPDATA`) and disabled gate:
the plugin skips sending and therefore never spawns the Daemon when config has
`enabled: false` or `AGENT_PRESENCE_DISABLED=1`. OpenCode loads the plugin without the Agent Presence
package on its module path, so the mirror must stay in sync with `src/lib/socket-client.ts`
and `src/lib/paths.ts` if the socket protocol or config path changes.
