import { test } from 'node:test'
import assert from 'node:assert/strict'
import { validateEvent } from '../../dist/core/events.js'

const valid = {
  version: 1,
  agent: 'claude-code',
  sessionId: 's1',
  type: 'prompt.submitted',
  model: 'claude-sonnet-4-5',
  project: '/home/alice/projects/demo-app',
  tool: 'Edit',
  time: 1734790000000,
}

test('validateEvent accepts a complete Event and reduces project to basename', () => {
  assert.deepEqual(validateEvent(valid), {
    ...valid,
    project: 'demo-app',
  })
})

test('validateEvent accepts every Event type', () => {
  for (const type of [
    'session.started',
    'prompt.submitted',
    'tool.started',
    'tool.finished',
    'turn.finished',
    'session.ended',
  ]) {
    const out = validateEvent({ ...valid, type })
    assert.ok(out, type)
    assert.equal(out.type, type)
  }
})

test('validateEvent passes through only known fields and drops empty optionals', () => {
  const out = validateEvent({
    ...valid,
    project: 'demo-app',
    model: '',
    tool: null,
    prompt: 'SECRET PROMPT',
    secret: 'do not keep',
  })
  assert.deepEqual(out, {
    version: 1,
    agent: 'claude-code',
    sessionId: 's1',
    type: 'prompt.submitted',
    project: 'demo-app',
    time: 1734790000000,
  })
  assert.deepEqual(Object.keys(out).sort(), ['agent', 'project', 'sessionId', 'time', 'type', 'version'])
})

test('validateEvent reduces Windows-style project paths and bare names stay unchanged', () => {
  assert.equal(validateEvent({ ...valid, project: 'C:\\Users\\alice\\demo-app' }).project, 'demo-app')
  assert.equal(validateEvent({ ...valid, project: 'demo-app' }).project, 'demo-app')
  assert.equal(validateEvent({ ...valid, project: '/home/alice/projects/demo-app/' }).project, 'demo-app')
})

test('validateEvent rejects malformed or incomplete input', () => {
  const cases = [
    null,
    undefined,
    'string',
    42,
    [],
    {},
    { ...valid, version: 2 },
    { ...valid, version: '1' },
    { ...valid, agent: '' },
    { ...valid, agent: '   ' },
    { ...valid, agent: 7 },
    { ...valid, sessionId: '' },
    { ...valid, sessionId: null },
    { ...valid, type: 'unknown.event' },
    { ...valid, time: '1734790000000' },
    { ...valid, time: NaN },
    { ...valid, time: Infinity },
  ]
  for (const input of cases) {
    assert.equal(validateEvent(input), null, JSON.stringify(input))
  }
})
