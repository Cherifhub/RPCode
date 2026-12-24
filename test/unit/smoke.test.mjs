import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'

test('--version prints semver', () => {
  const out = execFileSync('node', ['dist/bin/agent-presence.js', '--version'], { encoding: 'utf8' })
  assert.match(out.trim(), /^\d+\.\d+\.\d+/)
})
