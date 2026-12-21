# Discord detection

Checked on the maintainer machine on 2026-12-21 (Ubuntu 26.04, Wayland, Node v26.13.1).

## Verified locally

- `$XDG_RUNTIME_DIR` is `/run/user/1000`.
- `/run/user/1000/discord-ipc-0` exists and is a symlink to
  `.flatpak/dev.vencord.Vesktop/xdg-run/discord-ipc-0`.
- That means the installed client is Vesktop's Flatpak build (`dev.vencord.Vesktop`).
- The first official candidate, `$XDG_RUNTIME_DIR/discord-ipc-0`, already reaches it.
  The extra client-directory candidates are a fallback for other installs.

## Candidate order

1. Explicit override: `DISCORD_IPC_PATH` env, then `discordIpcPath` config.
2. Windows: `\\?\pipe\discord-ipc-{0..9}`.
3. Linux/macOS prefixes in order: `$XDG_RUNTIME_DIR`, `$TMPDIR`, `$TMP`, `$TEMP`, `/tmp`;
   for each non-empty prefix, slots `discord-ipc-{0..9}`.
4. Extra client dirs: `~/.config/discord`, `~/.config/vesktop`,
   `~/snap/discord/common/.config/discord`,
   `~/.var/app/com.discordapp.Discord/config/discord`,
   `~/.var/app/dev.vencord.Vesktop/config/vesktop`,
   and on macOS `~/Library/Application Support/discord`.

Slots are `{0..9}` under each prefix/directory. The first candidate that completes
the IPC handshake wins. Browser Discord exposes no local IPC socket and is unsupported.

## S1 status: live handshake pending

The protocol is a local unauthenticated IPC handshake (`{v:1, client_id}`) followed by
`SET_ACTIVITY`. The endpoint was confirmed present above, but the live handshake and
`SET_ACTIVITY` were **not** run: this session has no maintainer-owned Discord
application client ID, and changing the user's visible Discord status requires that
app. Before release the maintainer must:

1. Create the `rpcode` Discord application and record its client ID as the default.
2. Connect from a Discord account that is **not** on the app's tester list.
3. Send one Playing activity and clear it.
4. Record the result here.

If Discord rejects a non-tester with error `4006`, keep the shipped default but document
the per-user `clientId` / `RPCODE_CLIENT_ID` override as the fallback (decision E1 note).

## Asset keys

Discord lowercases uploaded asset keys. Upload keys as `rpcode`, `claude-code`, `codex`,
`opencode`, all 1024×1024 PNG.
