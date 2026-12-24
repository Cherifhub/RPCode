import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = fileURLToPath(new URL('../..', import.meta.url))

function packedFiles() {
  const result = spawnSync('npm', ['pack', '--dry-run', '--json'], {
    cwd: repoRoot,
    encoding: 'utf8',
    shell: process.platform === 'win32',
    windowsHide: true,
  })
  assert.equal(result.status, 0, result.stderr || result.stdout)
  const parsed = JSON.parse(result.stdout)
  const entry = Array.isArray(parsed) ? parsed[0] : parsed['agent-presence'] ?? Object.values(parsed)[0]
  assert.ok(entry && Array.isArray(entry.files), 'npm pack --json returned no file list')
  return entry
}

test('npm pack ships dist, OpenCode plugin files, and metadata only', () => {
  const entry = packedFiles()
  const paths = entry.files.map((file) => file.path)

  assert.ok(paths.includes('package.json'))
  assert.ok(paths.includes('README.md'))
  assert.ok(paths.includes('LICENSE'))
  assert.ok(paths.includes('dist/bin/agent-presence.js'))
  assert.ok(paths.includes('dist/adapters/opencode/plugin/index.ts') || paths.includes('src/adapters/opencode/plugin/index.ts'))
  assert.ok(paths.some((path) => path.endsWith('adapters/opencode/plugin/index.ts')))
  assert.ok(paths.some((path) => path.endsWith('adapters/opencode/plugin/socket-client.mjs')))

  for (const path of paths) {
    assert.equal(path.startsWith('test/'), false, `test file packed: ${path}`)
    if (path.startsWith('src/')) {
      assert.equal(
        path.startsWith('src/adapters/opencode/plugin/'),
        true,
        `unexpected source file packed: ${path}`,
      )
    }
    assert.equal(path.startsWith('.superpowers/'), false, `ledger file packed: ${path}`)
  }

  assert.ok(entry.size < 2_000_000, `tarball too large: ${entry.size} bytes`)
})

test('README carries the hero command and docs/assets checklist exist', () => {
  const readme = readFileSync(join(repoRoot, 'README.md'), 'utf8')
  assert.match(readme, /npx agent-presence install/)
  assert.match(readme, /privacy/i)
  assert.match(readme, /doctor/i)
  assert.match(readme, /uninstall/)
  assert.equal(readme.includes('implementation in progress'), false)

  assert.equal(existsSync(join(repoRoot, 'docs', 'architecture.md')), true)
  assert.equal(existsSync(join(repoRoot, 'assets', 'README.md')), true)
})
