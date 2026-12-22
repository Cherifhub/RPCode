# Discord assets checklist

Discord Rich Presence art is uploaded to the rpcode Discord application. The keys below are **lowercase** and must match the Card builder exactly.

## Keys to upload

| Purpose                              | Asset key     | Display text field          | Recommended size |
| ------------------------------------ | ------------- | --------------------------- | ---------------- |
| Large image for Claude Code Sessions | `claude-code` | `large_text`: `Claude Code` | 1024×1024 PNG    |
| Large image for Codex Sessions       | `codex`       | `large_text`: `Codex`       | 1024×1024 PNG    |
| Large image for OpenCode Sessions    | `opencode`    | `large_text`: `OpenCode`    | 1024×1024 PNG    |
| Small image (rpcode logo)            | `rpcode`      | `small_text`: `rpcode`      | 1024×1024 PNG    |

The 1024×1024 rpcode logo source is committed at [`assets/rpcode.png`](rpcode.png). Discord lowercases uploaded asset keys; uploading with lowercase names from the start avoids mismatches.

![rpcode logo](rpcode.png)

## Upload checklist (maintainer)

- [x] rpcode logo source created at `assets/rpcode.png` (1024×1024 PNG).
- [ ] Create (or open) the Discord application named `rpcode`.
- [ ] Upload four Rich Presence art assets with the exact keys `claude-code`, `codex`, `opencode`, and `rpcode` (the `rpcode` key uses `assets/rpcode.png`; the three Agent icons still need artwork).
- [ ] Confirm each key is lowercase and has no spaces or prefix/suffix.
- [ ] Copy the application's Client ID and configure it as rpcode's built-in default (`DEFAULT_CONFIG.clientId`), or document/announce the override if not set.
- [ ] Verify a live unauthenticated `SET_ACTIVITY` handshake from a **non-tester** Discord account on the maintainer Linux machine (spike gate S1), with the official desktop client, Snap, Flatpak, and Vesktop socket paths checked as available.
- [ ] Start a Session in Claude Code, Codex, and OpenCode V2 and confirm the Card shows the Agent label, status, elapsed timer, and icons:
  - `details`: Agent label (`Claude Code`, `Codex`, `OpenCode`)
  - `state`: `Ready` / `Thinking` / `Working` / `Idle`
  - `assets.large_image`: matching lowercase Agent key
  - `assets.small_image`: `rpcode`
  - `timestamps.start`: Session anchor in **seconds**
- [ ] Confirm no optional fields (`project`, `model`, `tool`) appear with default privacy toggles off.
- [ ] Run `rpcode doctor` and save a screenshot/transcript for the README/release notes.
- [ ] Publish the npm package (`rpcode`, D1) and create the GitHub release only after the checks above pass.
