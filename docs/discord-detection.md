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

## S1 status: passed (2026-12-22)

The protocol is a local unauthenticated IPC handshake (`{v:1, client_id}`) followed by
`SET_ACTIVITY`. The maintainer created the `RPCode` Discord application (ID
`1584839578198482977`), uploaded the four art assets, and set `DEFAULT_CLIENT_ID` to
that ID.

Live result on Linux (Ubuntu 26.04, Wayland, Vesktop Flatpak):

- Discovered socket: `/run/user/1000/discord-ipc-0`.
- Owner account (`Cherif`) saw the Card for a live OpenCode Session: `RPCode / OpenCode / Thinking` with the timer counting. Large image `opencode`, small image `rpcode`.
- A separate normal Discord account (not owner, not on the `App Testers` list) saw the same live Card: `RPCode / OpenCode / Thinking / 0:08`.
- No Discord application approval or publish step was needed for that non-tester view.

> **Re-verified under the new name (2026-12-23):** the Discord application is displayed as
> `Agent Presence`, and the new logo `assets/agent-presence.png` is uploaded under small asset
> key `agentpresence`. The three Agent keys stay `claude-code`, `codex`, and `opencode`.
> A live OpenCode Session on Linux (`/run/user/1000/discord-ipc-0`) showed the owner-account
> Card `Agent Presence / OpenCode / Thinking / 18:16` with large image `opencode`, small
> image `agentpresence` (hover tooltip `agentpresence`), the new logo, and the timer counting.
> The original 2026-12-22 non-tester check above remains the latest non-tester evidence; this
> rename changes only the display name and small asset, not the app ID or IPC protocol.

If Discord rejects a non-tester with error `4006`, keep the shipped default but document
the per-user `clientId` / `AGENT_PRESENCE_CLIENT_ID` override as the fallback (decision E1 note).

## Asset keys

Discord lowercases uploaded asset keys. Upload keys as `agentpresence`, `claude-code`, `codex`,
`opencode`, all 1024×1024 PNG.
