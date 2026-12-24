import { Plugin } from "@opencode/plugin"
import { isDisabled, sendEvent } from "./socket-client.mjs"

const V2_EVENT_TYPES = {
  "session.created": "session.started",
  "session.step.started": "prompt.submitted",
  "session.tool.input.started": "tool.started",
  "session.tool.success": "tool.finished",
  "session.tool.failed": "tool.finished",
  "session.idle": "turn.finished",
  "session.execution.interrupted": "turn.finished",
  "session.deleted": "session.ended",
}

function nonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0 ? value : null
}

function asObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value : null
}

function basename(value) {
  const parts = value.split(/[\\/]/).filter((part) => part.length > 0)
  return parts.length > 0 ? parts[parts.length - 1] : null
}

function translateEvent(payload) {
  try {
    const envelope = asObject(payload)
    if (envelope === null) return null

    const rawType = nonEmptyString(envelope.type)
    if (rawType === null) return null
    const type = V2_EVENT_TYPES[rawType]
    if (type === undefined) return null

    const data = asObject(envelope.data)
    if (data === null) return null
    const sessionId = nonEmptyString(data.sessionID)
    if (sessionId === null) return null

    const event = {
      version: 1,
      agent: "opencode",
      sessionId,
      type,
      time: Date.now(),
    }

    const location = asObject(envelope.location)
    const directory = location === null ? null : nonEmptyString(location.directory)
    if (directory !== null) {
      const project = basename(directory)
      if (project !== null) event.project = project
    }

    const model = asObject(data.model)
    const modelId = model === null ? null : nonEmptyString(model.id)
    if (modelId !== null) event.model = modelId

    const tool = nonEmptyString(data.name)
    if (tool !== null) event.tool = tool

    return event
  } catch {
    return null
  }
}

export default Plugin.define({
  id: "agent-presence",
  setup(ctx) {
    const controller = new AbortController()
    void (async () => {
      try {
        for await (const event of ctx.event.subscribe({ signal: controller.signal })) {
          try {
            const translated = translateEvent(event)
            if (translated !== null && !isDisabled()) await sendEvent(translated)
          } catch {}
        }
      } catch {}
    })()
    return () => controller.abort()
  },
})
