import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { opencodeAdapter } from '../../dist/adapters/opencode/index.js'

const fixtureDir = fileURLToPath(new URL('../fixtures/opencode/', import.meta.url))
const fixture = (name) => JSON.parse(readFileSync(`${fixtureDir}${name}.json`, 'utf8'))
const MODEL = 'claude-sonnet-4-5'

function parseFixture(name) {
  const before = Date.now()
  const event = opencodeAdapter.translate(fixture(name))
  const after = Date.now()
  assert.ok(event, `expected Event for ${name}`)
  assert.equal(event.version, 1)
  assert.equal(event.agent, 'opencode')
  assert.equal(event.sessionId, 'ses_opencode-1')
  assert.equal(event.project, 'demo-app')
  assert.equal(typeof event.time, 'number')
  assert.ok(event.time >= before && event.time <= after)
  return event
}

test('adapter exposes the shared AgentAdapter shape', () => {
  assert.equal(opencodeAdapter.id, 'opencode')
  assert.equal(opencodeAdapter.label, 'OpenCode')
  assert.equal(typeof opencodeAdapter.detect, 'function')
  assert.equal(typeof opencodeAdapter.install, 'function')
  assert.equal(typeof opencodeAdapter.uninstall, 'function')
  assert.equal(typeof opencodeAdapter.translate, 'function')
})

test('every OpenCode fixture maps to its documented Event', () => {
  const expected = {
    'session.started': { type: 'session.started', model: MODEL },
    'prompt.submitted': { type: 'prompt.submitted', model: MODEL },
    'tool.started': { type: 'tool.started', tool: 'bash' },
    'tool.finished': { type: 'tool.finished' },
    'turn.finished': { type: 'turn.finished' },
    'session.ended': { type: 'session.ended' },
  }

  for (const [name, fields] of Object.entries(expected)) {
    const event = parseFixture(name)
    const { time, ...rest } = event
    assert.deepEqual(rest, {
      version: 1,
      agent: 'opencode',
      sessionId: 'ses_opencode-1',
      project: 'demo-app',
      ...fields,
    })
  }
})

test('event payloads, ids, and paths never leak except the project basename', () => {
  const serialized = JSON.stringify([
    parseFixture('session.started'),
    parseFixture('prompt.submitted'),
    parseFixture('tool.started'),
    parseFixture('tool.finished'),
    parseFixture('turn.finished'),
    parseFixture('session.ended'),
  ])
  assert.equal(serialized.includes('/home/alice'), false)
  assert.equal(serialized.includes('anthropic'), false)
  assert.equal(serialized.includes('providerID'), false)
  assert.equal(serialized.includes('msg_opencode'), false)
  assert.equal(serialized.includes('tool_opencode'), false)
  assert.equal(serialized.includes('evt_'), false)
  assert.equal(serialized.includes('durable'), false)
  assert.equal(serialized.includes('build'), false)
})

test('tool failure and interrupted execution map like success and idle', () => {
  const base = fixture('tool.started')
  const failed = opencodeAdapter.translate({
    ...base,
    type: 'session.tool.failed',
    data: { sessionID: 'ses_opencode-2', name: 'bash', error: 'boom' },
  })
  assert.equal(failed.type, 'tool.finished')
  assert.equal(failed.sessionId, 'ses_opencode-2')
  assert.equal(failed.tool, 'bash')
  assert.equal(JSON.stringify(failed).includes('boom'), false)

  const interrupted = opencodeAdapter.translate({
    ...fixture('turn.finished'),
    type: 'session.execution.interrupted',
    data: { sessionID: 'ses_opencode-2' },
  })
  assert.equal(interrupted.type, 'turn.finished')
  assert.equal(interrupted.sessionId, 'ses_opencode-2')
})

test('project is the basename of location.directory, never a path', () => {
  const event = opencodeAdapter.translate({
    type: 'session.created',
    location: { directory: 'C:\\Users\\alice\\secret-repo\\' },
    data: { sessionID: 'ses-s2' },
  })
  assert.equal(event.project, 'secret-repo')
  assert.equal(JSON.stringify(event).includes('alice'), false)
})

test('model and tool are omitted when missing or malformed', () => {
  const event = opencodeAdapter.translate({
    type: 'session.created',
    data: { sessionID: 'ses-s3', model: { id: '' }, location: { directory: '' }, name: 42 },
  })
  assert.deepEqual(event, {
    version: 1,
    agent: 'opencode',
    sessionId: 'ses-s3',
    type: 'session.started',
    time: event.time,
  })
  assert.equal('model' in event, false)
  assert.equal('project' in event, false)
  assert.equal('tool' in event, false)

  const dataModel = opencodeAdapter.translate({
    type: 'session.step.started',
    data: { sessionID: 'ses-s4', model: 'not-an-object', name: '' },
  })
  assert.equal('model' in dataModel, false)
  assert.equal('tool' in dataModel, false)
})

test('unknown types and malformed envelopes return null', () => {
  const good = fixture('session.started')
  const bad = [
    null,
    undefined,
    'string',
    42,
    [],
    {},
    { type: 'session.created' },
    { type: 'session.created', data: null },
    { type: 'session.created', data: [] },
    { type: 'session.created', data: {} },
    { type: 'session.created', data: { sessionID: '' } },
    { type: 'session.created', data: { sessionID: 123 } },
    { type: 'session.created', data: { sessionID: '   ' } },
    { type: 'session.tool.called', data: { sessionID: 's' } },
    { type: 'message.created', location: good.location, data: { sessionID: 's' } },
    { type: 'unknown.event', data: { sessionID: 's' } },
    { type: 42, data: { sessionID: 's' } },
  ]
  for (const payload of bad) {
    assert.equal(opencodeAdapter.translate(payload), null, JSON.stringify(payload))
  }
})
