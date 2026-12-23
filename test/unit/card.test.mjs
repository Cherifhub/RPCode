import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildCard } from '../../dist/core/card.js'
import { DEFAULT_CONFIG } from '../../dist/core/config.js'

const session = {
  agent: 'claude-code',
  sessionId: 's1',
  status: 'Working',
  anchorMs: 1734790000999,
  lastMs: 1734790060000,
  model: 'm',
  project: 'secret-repo',
  tool: 'Edit',
}

test('minimal card hides project/model/tool', () => {
  const card = buildCard(session, DEFAULT_CONFIG)
  assert.deepEqual(card, {
    type: 0,
    details: 'Claude Code',
    state: 'Working',
    timestamps: { start: 1734790000 },
    assets: {
      large_image: 'claude-code',
      large_text: 'Claude Code',
      small_image: 'agentpresence',
      small_text: 'agentpresence',
    },
  })
})

test('share toggles append fields in project, model, tool order', () => {
  const cfg = { ...DEFAULT_CONFIG, shareProject: true, shareModel: true }
  const card = buildCard(session, cfg)
  assert.equal(card.details, 'Claude Code')
  assert.match(card.state, /secret-repo/)
  assert.match(card.state, /· m/)
  assert.equal(card.state, 'Working · secret-repo · m')

  const all = buildCard(session, { ...DEFAULT_CONFIG, shareProject: true, shareModel: true, shareTool: true })
  assert.equal(all.state, 'Working · secret-repo · m · Edit')

  const toolOnly = buildCard(session, { ...DEFAULT_CONFIG, shareTool: true })
  assert.equal(toolOnly.state, 'Working · Edit')
})

test('share toggles skip fields missing from the Session', () => {
  const bare = { ...session, model: undefined, project: undefined, tool: undefined }
  const card = buildCard(bare, { ...DEFAULT_CONFIG, shareProject: true, shareModel: true, shareTool: true })
  assert.equal(card.state, 'Working')
})

test('agent labels and lowcase asset keys map for all v1 Agents', () => {
  const expected = {
    'claude-code': 'Claude Code',
    codex: 'Codex',
    opencode: 'OpenCode',
  }
  for (const [agent, label] of Object.entries(expected)) {
    const card = buildCard({ ...session, agent }, DEFAULT_CONFIG)
    assert.equal(card.details, label)
    assert.equal(card.assets.large_image, agent)
    assert.equal(card.assets.large_text, label)
    assert.equal(card.assets.small_image, 'agentpresence')
    assert.equal(card.assets.small_text, 'agentpresence')
  }
})

test('unknown agent shows raw id and falls back to the agentpresence asset image', () => {
  const card = buildCard({ ...session, agent: 'future-agent' }, DEFAULT_CONFIG)
  assert.equal(card.details, 'future-agent')
  assert.equal(card.assets.large_image, 'agentpresence')
  assert.equal(card.assets.large_text, 'future-agent')
})

test('timestamps are floored whole seconds', () => {
  assert.equal(buildCard({ ...session, anchorMs: 1734790000999 }, DEFAULT_CONFIG).timestamps.start, 1734790000)
  assert.equal(buildCard({ ...session, anchorMs: 1734790000000 }, DEFAULT_CONFIG).timestamps.start, 1734790000)
})
