import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { runHook } from '../../dist/hook/hook.js'

const fixtureDir = fileURLToPath(new URL('../fixtures/claude-code/', import.meta.url))
const fixtureText = (name) => readFileSync(`${fixtureDir}${name}.json`, 'utf8')

async function* stdin(chunks) {
  for (const chunk of chunks) {
    yield Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8')
  }
}

function collector() {
  const events = []
  const send = async (event) => {
    events.push(event)
    return true
  }
  return { events, send }
}

test('runHook translates each Claude Code fixture, sends exactly one Event, and exits 0', async () => {
  for (const name of [
    'session.started',
    'prompt.submitted',
    'tool.started',
    'tool.finished',
    'turn.finished',
    'session.ended',
  ]) {
    const { events, send } = collector()
    const code = await runHook('claude-code', stdin([fixtureText(name)]), send)
    assert.equal(code, 0)
    assert.equal(events.length, 1)
    assert.equal(events[0].type, name)
    assert.equal(events[0].agent, 'claude-code')
    assert.equal(events[0].sessionId, 'claude-ses-1')
    assert.equal(events[0].project, 'demo-app')
  }
})

test('runHook handles a fixture split across multiple stdin chunks', async () => {
  const text = fixtureText('prompt.submitted')
  const { events, send } = collector()
  const code = await runHook('claude-code', stdin([text.slice(0, 10), text.slice(10, 40), text.slice(40)]), send)
  assert.equal(code, 0)
  assert.equal(events.length, 1)
  assert.equal(events[0].type, 'prompt.submitted')
  assert.equal(JSON.stringify(events[0]).includes('health check'), false)
})

test('runHook consumes stdin with unbuffered byte chunks', async () => {
  const bytes = Buffer.from(fixtureText('tool.started'), 'utf8')
  async function* chunks() {
    for (const byte of bytes) yield Buffer.from([byte])
  }
  const { events, send } = collector()
  assert.equal(await runHook('claude-code', chunks(), send), 0)
  assert.equal(events.length, 1)
  assert.equal(events[0].tool, 'Read')
})

test('garbage, partial, and non-Event stdin never sends and still exits 0', async () => {
  const payloads = [
    [],
    [''],
    ['not json'],
    ['{'],
    ['[]'],
    ['null'],
    ['42'],
    ['{}'],
    [JSON.stringify({ hook_event_name: 'SessionStart', cwd: '/tmp/x' })],
    [JSON.stringify({ session_id: 's1', hook_event_name: 'UnknownHook' })],
    [JSON.stringify({ session_id: '', hook_event_name: 'SessionStart' })],
  ]
  for (const chunks of payloads) {
    const { events, send } = collector()
    const code = await runHook('claude-code', stdin(chunks), send)
    assert.equal(code, 0)
    assert.equal(events.length, 0, JSON.stringify(chunks))
  }
})

test('runHook stays silent and exits 0 when send fails or throws, and for unknown agents', async () => {
  const sent = []
  const failingSend = async (event) => {
    sent.push(event)
    return false
  }
  assert.equal(await runHook('claude-code', stdin([fixtureText('session.started')]), failingSend), 0)
  assert.equal(sent.length, 1)

  const throwingSend = async () => {
    throw new Error('daemon unavailable')
  }
  assert.equal(await runHook('claude-code', stdin([fixtureText('session.started')]), throwingSend), 0)

  const never = async () => {
    throw new Error('should not be called')
  }
  assert.equal(await runHook('unknown-agent', stdin([fixtureText('session.started')]), never), 0)
  assert.equal(await runHook('', stdin([fixtureText('session.started')]), never), 0)
})

test('runHook survives a failing input stream and oversized stdin without sending', async () => {
  const failing = {
    async *[Symbol.asyncIterator]() {
      yield Buffer.from('{"session_id":"s1"')
      throw new Error('stream broke')
    },
  }
  const { events, send } = collector()
  assert.equal(await runHook('claude-code', failing, send), 0)
  assert.equal(events.length, 0)

  const huge = '{"session_id":"s1","hook_event_name":"UserPromptSubmit","prompt":"' + 'x'.repeat(1_100_000) + '"}'
  assert.equal(await runHook('claude-code', stdin([huge]), send), 0)
  assert.equal(events.length, 0)
})
