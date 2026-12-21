import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { codexAdapter } from '../../dist/adapters/codex/index.js'

const fixtureDir = fileURLToPath(new URL('../fixtures/codex/', import.meta.url))
const fixture = (name) => JSON.parse(readFileSync(`${fixtureDir}${name}.json`, 'utf8'))
const MODEL = 'gpt-5.2-codex'

function parseFixture(name) {
  const before = Date.now()
  const event = codexAdapter.translate(fixture(name))
  const after = Date.now()
  assert.ok(event, `expected Event for ${name}`)
  assert.equal(event.version, 1)
  assert.equal(event.agent, 'codex')
  assert.equal(event.sessionId, 'thr_codex-ses-1')
  assert.equal(event.project, 'demo-app')
  assert.equal(typeof event.time, 'number')
  assert.ok(event.time >= before && event.time <= after)
  return event
}

test('adapter exposes the shared AgentAdapter shape', () => {
  assert.equal(codexAdapter.id, 'codex')
  assert.equal(codexAdapter.label, 'Codex')
  assert.equal(typeof codexAdapter.detect, 'function')
  assert.equal(typeof codexAdapter.install, 'function')
  assert.equal(typeof codexAdapter.uninstall, 'function')
  assert.equal(typeof codexAdapter.translate, 'function')
})

test('every Codex fixture maps to its documented Event', () => {
  const expected = {
    'session.started': { type: 'session.started', model: MODEL },
    'prompt.submitted': { type: 'prompt.submitted', model: MODEL },
    'tool.started': { type: 'tool.started', model: MODEL, tool: 'Bash' },
    'tool.finished': { type: 'tool.finished', model: MODEL, tool: 'Bash' },
    'turn.finished': { type: 'turn.finished', model: MODEL },
    'session.ended': { type: 'session.ended' },
  }

  for (const [name, fields] of Object.entries(expected)) {
    const event = parseFixture(name)
    const { time, ...rest } = event
    assert.deepEqual(rest, {
      version: 1,
      agent: 'codex',
      sessionId: 'thr_codex-ses-1',
      project: 'demo-app',
      ...fields,
    })
  }
})

test('prompts, tool inputs, transcript paths, and other payload noise never enter the Event', () => {
  const prompt = parseFixture('prompt.submitted')
  assert.equal(JSON.stringify(prompt).includes('health check'), false)

  const tool = parseFixture('tool.started')
  const serialized = JSON.stringify(tool)
  assert.equal(serialized.includes('npm test'), false)
  assert.equal(serialized.includes('call_codex_01'), false)
  assert.equal(serialized.includes('transcript_path'), false)
  assert.equal(serialized.includes('rollout-codex-ses-1'), false)

  const stop = parseFixture('turn.finished')
  assert.equal(JSON.stringify(stop).includes('health check'), false)
})

test('project is always the basename of cwd, never a path', () => {
  for (const cwd of ['/home/alice/projects/secret-repo/', 'C:\\Users\\alice\\secret-repo']) {
    const event = codexAdapter.translate({
      session_id: 'codex-s2',
      cwd,
      hook_event_name: 'SessionStart',
      model: 'gpt-5.2-codex',
    })
    assert.equal(event.project, 'secret-repo')
    assert.equal(JSON.stringify(event).includes('alice'), false)
  }
})

test('model and tool are omitted when absent or empty', () => {
  const event = codexAdapter.translate({
    session_id: 'codex-s3',
    hook_event_name: 'SessionStart',
    model: '',
  })
  assert.deepEqual(event, {
    version: 1,
    agent: 'codex',
    sessionId: 'codex-s3',
    type: 'session.started',
    time: event.time,
  })
  assert.equal('model' in event, false)
  assert.equal('project' in event, false)
  assert.equal('tool' in event, false)

  const tool = codexAdapter.translate({
    session_id: 'codex-s4',
    hook_event_name: 'PreToolUse',
    tool_name: 42,
  })
  assert.equal('tool' in tool, false)
})

test('unknown events and malformed payloads return null', () => {
  const bad = [
    null,
    undefined,
    'string',
    42,
    [],
    {},
    { hook_event_name: 'SessionStart' },
    { session_id: 's', hook_event_name: 'NotARealHook' },
    { session_id: '', hook_event_name: 'SessionStart' },
    { session_id: 123, hook_event_name: 'SessionStart' },
    { session_id: '   ', hook_event_name: 'SessionStart' },
    { session_id: 's' },
    { session_id: 's', hook_event_name: 7 },
  ]
  for (const payload of bad) {
    assert.equal(codexAdapter.translate(payload), null, JSON.stringify(payload))
  }
})
