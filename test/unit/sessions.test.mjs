import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SessionTable } from '../../dist/core/sessions.js'
import { DEFAULT_CONFIG } from '../../dist/core/config.js'

const event = (over = {}) => ({
  version: 1,
  agent: 'claude-code',
  sessionId: 's1',
  type: 'session.started',
  time: 1734790000000,
  ...over,
})

test('statuses map per spec and anchor never resets', () => {
  const table = new SessionTable()
  const steps = [
    ['session.started', 'Ready'],
    ['prompt.submitted', 'Thinking'],
    ['tool.started', 'Working'],
    ['tool.finished', 'Working'],
    ['turn.finished', 'Idle'],
  ]
  let t = 1734790000000
  for (const [type, status] of steps) {
    table.apply(event({ type, time: t }), DEFAULT_CONFIG)
    const state = table.best(t)
    assert.equal(state.status, status)
    assert.equal(state.anchorMs, 1734790000000)
    assert.equal(state.lastMs, t)
    t += 1000
  }
  assert.equal(table.size, 1)
})

test('session.ended removes the Session and size tracks entries', () => {
  const table = new SessionTable()
  table.apply(event({ sessionId: 's1' }), DEFAULT_CONFIG)
  table.apply(event({ agent: 'codex', sessionId: 's2', time: 1734790001000 }), DEFAULT_CONFIG)
  assert.equal(table.size, 2)
  table.apply(event({ type: 'session.ended', time: 1734790002000 }), DEFAULT_CONFIG)
  assert.equal(table.size, 1)
  assert.equal(table.best(1734790002000).agent, 'codex')
  table.apply(event({ agent: 'nobody', sessionId: 'missing', type: 'session.ended', time: 1734790003000 }), DEFAULT_CONFIG)
  assert.equal(table.size, 1)
})

test('best picks latest event and switches as new Sessions become active', () => {
  const table = new SessionTable()
  table.apply(event({ agent: 'claude-code', sessionId: 's1', type: 'prompt.submitted', time: 1000 }), DEFAULT_CONFIG)
  assert.equal(table.best(1000).agent, 'claude-code')
  table.apply(event({ agent: 'codex', sessionId: 's2', type: 'tool.started', time: 2000 }), DEFAULT_CONFIG)
  assert.equal(table.best(2000).agent, 'codex')
  table.apply(event({ agent: 'claude-code', sessionId: 's1', type: 'tool.finished', time: 3000 }), DEFAULT_CONFIG)
  assert.equal(table.best(3000).agent, 'claude-code')
  table.apply(event({ agent: 'claude-code', sessionId: 's1', type: 'turn.finished', time: 3000 }), DEFAULT_CONFIG)
  assert.equal(table.best(3000).status, 'Idle')
})

test('tie on lastMs prefers a non-Idle status', () => {
  const table = new SessionTable()
  table.apply(event({ agent: 'codex', sessionId: 's2', type: 'turn.finished', time: 2000 }), DEFAULT_CONFIG)
  assert.equal(table.best(2000).status, 'Idle')
  table.apply(event({ agent: 'claude-code', sessionId: 's1', type: 'tool.started', time: 2000 }), DEFAULT_CONFIG)
  assert.equal(table.best(2000).agent, 'claude-code')
  table.apply(event({ agent: 'codex', sessionId: 's2', type: 'prompt.submitted', time: 2000 }), DEFAULT_CONFIG)
  assert.notEqual(table.best(2000).status, 'Idle')
})

test('apply drops model/project/tool at ingest unless the matching share toggle is on', () => {
  const shared = { ...DEFAULT_CONFIG, shareProject: true, shareModel: true, shareTool: true }
  const payload = { model: 'm', project: 'demo-app', tool: 'Edit' }

  const hidden = new SessionTable()
  hidden.apply(event({ ...payload }), DEFAULT_CONFIG)
  let state = hidden.best(1734790000000)
  assert.equal(state.model, undefined)
  assert.equal(state.project, undefined)
  assert.equal(state.tool, undefined)

  const shown = new SessionTable()
  shown.apply(event({ ...payload, type: 'prompt.submitted' }), shared)
  state = shown.best(1734790000000)
  assert.equal(state.model, 'm')
  assert.equal(state.project, 'demo-app')
  assert.equal(state.tool, 'Edit')

  shown.apply(event({ type: 'tool.finished' }), shared)
  state = shown.best(1734790000000)
  assert.equal(state.model, 'm')
  assert.equal(state.project, 'demo-app')
  assert.equal(state.tool, 'Edit')

  shown.apply(event({ type: 'turn.finished' }), DEFAULT_CONFIG)
  state = shown.best(1734790000000)
  assert.equal(state.model, undefined)
  assert.equal(state.project, undefined)
  assert.equal(state.tool, undefined)
})

test('pruneStale removes quiet Sessions, reports change, and leaves fresh ones', () => {
  const table = new SessionTable()
  const start = 1734790000000
  table.apply(event({ sessionId: 's1', time: start }), DEFAULT_CONFIG)
  table.apply(event({ agent: 'codex', sessionId: 's2', time: start + 5 * 60_000 }), DEFAULT_CONFIG)

  assert.equal(table.pruneStale(start + 9 * 60_000, 10), false)
  assert.equal(table.size, 2)

  assert.equal(table.pruneStale(start + 10 * 60_000, 10), true)
  assert.equal(table.size, 1)
  assert.equal(table.best(start + 10 * 60_000).sessionId, 's2')

  assert.equal(table.pruneStale(start + 15 * 60_000, 10), true)
  assert.equal(table.size, 0)
  assert.equal(table.best(start + 15 * 60_000), null)

  assert.equal(table.pruneStale(start + 20 * 60_000, 10), false)
})

test('best returns null for an empty table and pruneStale handles zero Sessions', () => {
  const table = new SessionTable()
  assert.equal(table.best(1000), null)
  assert.equal(table.pruneStale(1000, 10), false)
})
