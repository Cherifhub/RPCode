import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_CLIENT_ID, DEFAULT_CONFIG, resolveConfig } from '../../dist/core/config.js'

test('DEFAULT_CONFIG is privacy-first and stable', () => {
  assert.equal(DEFAULT_CLIENT_ID, '1584839578198482977')
  assert.deepEqual(DEFAULT_CONFIG, {
    enabled: true,
    clientId: DEFAULT_CLIENT_ID,
    discordIpcPath: null,
    shareProject: false,
    shareModel: false,
    shareTool: false,
    staleMinutes: 10,
  })
  assert.equal(Object.isFrozen(DEFAULT_CONFIG), true)
})

test('resolveConfig merges known keys only', () => {
  const cfg = resolveConfig(
    {
      enabled: false,
      clientId: '123456789',
      discordIpcPath: '/tmp/discord-ipc-9',
      shareProject: true,
      shareModel: true,
      shareTool: true,
      staleMinutes: 3,
      extra: 'ignored',
      template: 'ignored',
    },
    {},
  )
  assert.deepEqual(cfg, {
    enabled: false,
    clientId: '123456789',
    discordIpcPath: '/tmp/discord-ipc-9',
    shareProject: true,
    shareModel: true,
    shareTool: true,
    staleMinutes: 3,
  })
  assert.equal('extra' in cfg, false)
  assert.equal('template' in cfg, false)
})

test('resolveConfig falls back to defaults for missing or invalid raw input', () => {
  for (const raw of [undefined, null, 'bad', 42, [], true]) {
    assert.deepEqual(resolveConfig(raw, {}), DEFAULT_CONFIG)
  }
  assert.deepEqual(
    resolveConfig(
      {
        enabled: 'yes',
        clientId: 99,
        discordIpcPath: '',
        shareProject: 1,
        shareModel: 'true',
        shareTool: null,
        staleMinutes: -5,
      },
      {},
    ),
    DEFAULT_CONFIG,
  )
  assert.equal(resolveConfig({ staleMinutes: 0 }, {}).staleMinutes, 10)
  assert.equal(resolveConfig({ staleMinutes: NaN }, {}).staleMinutes, 10)
  assert.equal(resolveConfig({ staleMinutes: '15' }, {}).staleMinutes, 10)
  assert.equal(resolveConfig({ staleMinutes: 0.5 }, {}).staleMinutes, 0.5)
})

test('environment overrides client id, IPC path, and disable flag', () => {
  const raw = { enabled: true, clientId: 'file-id', discordIpcPath: '/file.sock', shareModel: true }
  const cfg = resolveConfig(raw, {
    AGENT_PRESENCE_CLIENT_ID: 'env-id',
    DISCORD_IPC_PATH: '/env.sock',
    AGENT_PRESENCE_DISABLED: '1',
  })
  assert.equal(cfg.clientId, 'env-id')
  assert.equal(cfg.discordIpcPath, '/env.sock')
  assert.equal(cfg.enabled, false)
  assert.equal(cfg.shareModel, true)
})

test('empty env values do not override, and disabled flag only turns off', () => {
  const cfg = resolveConfig(
    { clientId: 'file-id', discordIpcPath: '/file.sock', enabled: false },
    { AGENT_PRESENCE_CLIENT_ID: '', DISCORD_IPC_PATH: '', AGENT_PRESENCE_DISABLED: '0' },
  )
  assert.equal(cfg.clientId, 'file-id')
  assert.equal(cfg.discordIpcPath, '/file.sock')
  assert.equal(cfg.enabled, false)

  const enabled = resolveConfig(undefined, { AGENT_PRESENCE_CLIENT_ID: 'env-id', DISCORD_IPC_PATH: '/env.sock' })
  assert.equal(enabled.enabled, true)
  assert.equal(enabled.clientId, 'env-id')
  assert.equal(enabled.discordIpcPath, '/env.sock')
})

test('resolveConfig does not mutate raw input', () => {
  const raw = { clientId: 'abc', shareTool: true, unknown: 1 }
  const snapshot = JSON.stringify(raw)
  resolveConfig(raw, { AGENT_PRESENCE_CLIENT_ID: 'override' })
  assert.equal(JSON.stringify(raw), snapshot)
})
