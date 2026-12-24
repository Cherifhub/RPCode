import { test } from 'node:test'
import assert from 'node:assert/strict'
import { shouldInstallGlobal } from '../../dist/cli/install.js'

const npxOwn =
  '/home/you/.npm/_npx/abc123/node_modules/agent-presence/dist/cli/install.js'
const globalOwn =
  '/usr/local/lib/node_modules/agent-presence/dist/cli/install.js'
const localDevOwn = '/home/you/agent-presence/dist/cli/install.js'

test('npx transient run asks for a persistent global install', () => {
  assert.equal(
    shouldInstallGlobal(npxOwn, '/home/you/.npm/_npx/abc123/node_modules/.bin/agent-presence'),
    true,
  )
  assert.equal(shouldInstallGlobal(npxOwn, null), true)
})

test('existing non-transient binary on PATH or global install location skips install', () => {
  assert.equal(shouldInstallGlobal(npxOwn, '/usr/local/bin/agent-presence'), false)
  assert.equal(shouldInstallGlobal(globalOwn, null), false)
  assert.equal(shouldInstallGlobal(localDevOwn, '/home/you/.nvm/versions/node/v22/bin/agent-presence'), false)
})

test('local checkout or transient node_modules bin still needs a global binary', () => {
  assert.equal(shouldInstallGlobal(localDevOwn, null), true)
  assert.equal(
    shouldInstallGlobal(localDevOwn, '/home/you/app/node_modules/.bin/agent-presence'),
    true,
  )
})

test('Windows paths use the same transient detection', () => {
  assert.equal(
    shouldInstallGlobal(
      'C:\\Users\\you\\AppData\\Local\\npm-cache\\_npx\\abc\\node_modules\\agent-presence\\dist\\cli\\install.js',
      'C:\\Users\\you\\AppData\\Local\\npm-cache\\_npx\\abc\\node_modules\\.bin\\agent-presence.cmd',
    ),
    true,
  )
  assert.equal(
    shouldInstallGlobal(
      'C:\\Users\\you\\AppData\\Roaming\\npm\\node_modules\\agent-presence\\dist\\cli\\install.js',
      null,
    ),
    false,
  )
})
