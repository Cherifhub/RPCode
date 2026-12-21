import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { claudeCodeAdapter } from '../../dist/adapters/claude-code/index.js'

const fixtureDir = fileURLToPath(new URL('../fixtures/claude-code/', import.meta.url))
const fixture = (name) => JSON.parse(readFileSync(`${fixtureDir}${name}.json`, 'utf8'))

function parseFixture(name) {
  const before = Date.now()
  const event = claudeCodeAdapter.translate(fixture(name))
  const after = Date.now()
  assert.ok(event, `expected Event for ${name}`)
  assert.equal(event.version, 1)
  assert.equal(event.agent, 'claude-code')
  assert.equal(event.sessionId, 'claude-ses-1')
  assert.equal(event.project, 'demo-app')
  assert.equal(typeof event.time, 'number')
  assert.ok(event.time >= before && event.time <= after)
  return event
}

test('adapter exposes the shared AgentAdapter shape', () => {
  assert.equal(claudeCodeAdapter.id, 'claude-code')
  assert.equal(claudeCodeAdapter.label, 'Claude Code')
  assert.equal(typeof claudeCodeAdapter.detect, 'function')
  assert.equal(typeof claudeCodeAdapter.install, 'function')
  assert.equal(typeof claudeCodeAdapter.uninstall, 'function')
  assert.equal(typeof claudeCodeAdapter.translate, 'function')
})

test('every Claude Code fixture maps to its documented Event', () => {
  const expected = {
    'session.started': { type: 'session.started', model: 'claude-sonnet-4-5' },
    'prompt.submitted': { type: 'prompt.submitted' },
    'tool.started': { type: 'tool.started', tool: 'Read' },
    'tool.finished': { type: 'tool.finished', tool: 'Read' },
    'turn.finished': { type: 'turn.finished' },
    'session.ended': { type: 'session.ended' },
  }

  for (const [name, fields] of Object.entries(expected)) {
    const event = parseFixture(name)
    const { time, ...rest } = event
    assert.deepEqual(rest, {
      version: 1,
      agent: 'claude-code',
      sessionId: 'claude-ses-1',
      project: 'demo-app',
      ...fields,
    })
  }
})

test('prompts, transcript paths, and other payload noise never enter the Event', () => {
  const prompt = parseFixture('prompt.submitted')
  assert.equal(JSON.stringify(prompt).includes('health check'), false)

  const tool = parseFixture('tool.finished')
  const serialized = JSON.stringify(tool)
  assert.equal(serialized.includes('README'), false)
  assert.equal(serialized.includes('transcript_path'), false)
  assert.equal(serialized.includes('claude-ses-1.jsonl'), false)

  const stop = parseFixture('turn.finished')
  assert.equal(JSON.stringify(stop).includes('health check'), false)
})

test('project is always the basename of cwd, never a path', () => {
  for (const cwd of ['/home/alice/projects/secret-repo/', 'C:\\Users\\alice\\secret-repo']) {
    const event = claudeCodeAdapter.translate({
      session_id: 's2',
      cwd,
      hook_event_name: 'SessionStart',
      source: 'startup',
    })
    assert.equal(event.project, 'secret-repo')
    assert.equal(JSON.stringify(event).includes('alice'), false)
  }
})

test('model and tool are omitted when absent or empty', () => {
  const event = claudeCodeAdapter.translate({
    session_id: 's3',
    hook_event_name: 'SessionStart',
    model: '',
  })
  assert.deepEqual(event, {
    version: 1,
    agent: 'claude-code',
    sessionId: 's3',
    type: 'session.started',
    time: event.time,
  })
  assert.equal('model' in event, false)
  assert.equal('project' in event, false)
  assert.equal('tool' in event, false)

  const tool = claudeCodeAdapter.translate({
    session_id: 's4',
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
    assert.equal(claudeCodeAdapter.translate(payload), null, JSON.stringify(payload))
  }
})
