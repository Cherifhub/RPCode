import { test } from 'node:test'
import assert from 'node:assert/strict'
import { discordSocketCandidates } from '../../dist/discord/sockets.js'

test('win32 candidates are pipes 0-9', () => {
  const c = discordSocketCandidates({}, 'win32')
  assert.equal(c[0], '\\\\?\\pipe\\discord-ipc-0')
  assert.equal(c[9], '\\\\?\\pipe\\discord-ipc-9')
  assert.equal(c.length, 10)
})

test('win32 env override comes first, slots follow, no unix dirs', () => {
  const c = discordSocketCandidates(
    { DISCORD_IPC_PATH: '\\\\?\\pipe\\custom-discord', HOME: 'C:\\Users\\alice' },
    'win32',
  )
  assert.equal(c[0], '\\\\?\\pipe\\custom-discord')
  assert.equal(c[1], '\\\\?\\pipe\\discord-ipc-0')
  assert.equal(c.length, 11)
  assert.ok(c.every((p) => p.startsWith('\\\\?\\pipe\\')))
})

test('linux order: env override, env prefixes, /tmp, extra client dirs last', () => {
  const c = discordSocketCandidates(
    {
      XDG_RUNTIME_DIR: '/run/user/1000',
      DISCORD_IPC_PATH: '/custom/sock',
      HOME: '/home/alice',
    },
    'linux',
  )
  assert.equal(c[0], '/custom/sock')
  assert.equal(c[1], '/run/user/1000/discord-ipc-0')
  assert.equal(c[10], '/run/user/1000/discord-ipc-9')
  assert.equal(c[11], '/tmp/discord-ipc-0')
  assert.equal(c[20], '/tmp/discord-ipc-9')
  assert.equal(c[21], '/home/alice/.config/discord/discord-ipc-0')
  assert.ok(c.includes('/home/alice/.config/vesktop/discord-ipc-0'))
  assert.ok(c.includes('/home/alice/snap/discord/common/.config/discord/discord-ipc-0'))
  assert.ok(c.includes('/home/alice/.var/app/com.discordapp.Discord/config/discord/discord-ipc-0'))
  assert.ok(c.includes('/home/alice/.var/app/dev.vencord.Vesktop/config/vesktop/discord-ipc-0'))
  assert.equal(c.some((p) => p.includes('Library/Application Support')), false)
})

test('linux prefix order is XDG_RUNTIME_DIR, TMPDIR, TMP, TEMP, /tmp; empties filtered', () => {
  const c = discordSocketCandidates(
    {
      XDG_RUNTIME_DIR: '/run/user/7',
      TMPDIR: '/t1',
      TMP: '',
      TEMP: '/t3',
      HOME: '/home/alice',
    },
    'linux',
  )
  assert.equal(c[0], '/run/user/7/discord-ipc-0')
  assert.equal(c[10], '/t1/discord-ipc-0')
  assert.equal(c[20], '/t3/discord-ipc-0')
  assert.equal(c[30], '/tmp/discord-ipc-0')
  assert.ok(c.every((p) => !p.includes('/t2/')))
})

test('trailing slashes in prefixes and duplicate candidates are normalized', () => {
  const c = discordSocketCandidates(
    {
      XDG_RUNTIME_DIR: '/run/user/1000/',
      TMPDIR: '/tmp',
      TMP: '/tmp',
      TEMP: '/tmp',
      DISCORD_IPC_PATH: '/tmp/discord-ipc-0',
    },
    'linux',
  )
  assert.equal(c[0], '/tmp/discord-ipc-0')
  assert.equal(c.filter((p) => p === '/tmp/discord-ipc-0').length, 1)
  assert.ok(c.includes('/run/user/1000/discord-ipc-0'))
  assert.equal(c.includes('/run/user/1000/discord-ipc-0/'), false)
})

test('macOS adds the Library application support dir last', () => {
  const c = discordSocketCandidates({ HOME: '/Users/alice' }, 'darwin')
  assert.ok(c.includes('/Users/alice/.config/discord/discord-ipc-0'))
  const library = c.indexOf('/Users/alice/Library/Application Support/discord/discord-ipc-0')
  assert.ok(library > 0)
  assert.equal(library, c.length - 10)
  assert.equal(c.at(-1), '/Users/alice/Library/Application Support/discord/discord-ipc-9')
})

test('HOME falling back to os.homedir still yields extra client dirs', () => {
  const c = discordSocketCandidates({}, 'linux')
  assert.ok(c.some((p) => p.endsWith('/.config/discord/discord-ipc-0')))
  assert.ok(c.some((p) => p.endsWith('/.var/app/dev.vencord.Vesktop/config/vesktop/discord-ipc-0')))
})
