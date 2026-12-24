# Discord assets

Discord Rich Presence art is uploaded to the Discord application displayed as `Agent Presence` (project name Agent Presence, application ID `1584839578198482977`). The keys are **lowercase** and must match the Card builder exactly.

## Files and keys

| Purpose                               | File                                   | Asset key     | Display text field           | Size           |
| ------------------------------------- | -------------------------------------- | ------------- | ---------------------------- | -------------- |
| Large image for Claude Code Sessions  | [`claude-code.png`](claude-code.png)   | `claude-code` | `large_text`: `Claude Code`  | 1024×1024 PNG  |
| Large image for Codex Sessions        | [`codex.png`](codex.png)               | `codex`       | `large_text`: `Codex`        | 1024×1024 PNG  |
| Large image for OpenCode Sessions     | [`opencode.png`](opencode.png)         | `opencode`    | `large_text`: `OpenCode`     | 1024×1024 PNG  |
| Small image (Agent Presence logo)             | [`agent-presence.png`](agent-presence.png)             | `agentpresence`      | `small_text`: `agentpresence`       | 1024×1024 PNG  |

Discord lowercases uploaded asset keys; uploading with lowercase names avoids mismatches.

<p align="center">
  <img src="agent-presence.png" width="128" height="128" alt="Agent Presence logo">
</p>

## Asset sources

| File | Source and rights | Notes |
| --- | --- | --- |
| `agent-presence.png` | Original Agent Presence artwork, released under the project MIT License. | Terminal prompt mark on `#181717`; redrawn on 2026-12-22 to avoid Discord Blurple and Clyde-like shapes. |
| `claude-code.png` | Official Claude Code mark, © Anthropic. | Used only to identify Claude Code Sessions. No endorsement implied. |
| `codex.png` | Codex/OpenAI mark, © OpenAI. | Used only to identify Codex Sessions. No endorsement implied. |
| `opencode.png` | Official OpenCode dark logo from https://opencode.ai/brand, © OpenCode/Anomaly. | Downloaded 2026-12-22. Used only to identify OpenCode Sessions. No endorsement implied. |

Agent Presence is an independent open-source project. Agent Presence is not affiliated with, sponsored by, or endorsed by Anthropic, OpenAI, Anomaly/OpenCode, or Discord Inc. All names and logos belong to their respective owners.

## Upload checklist (maintainer)

- [x] Create the Discord application (application ID `1584839578198482977`).
- [x] Rename the Discord application to `Agent Presence` (2026-12-23).
- [x] Upload the three Agent art assets with the exact keys `claude-code`, `codex`, and `opencode`.
- [x] Upload the small logo under the exact key `agentpresence` (replaces the old `rpcode` key; uploaded 2026-12-23).
- [x] Confirm each key is lowercase and has no spaces or prefix/suffix.
- [x] Set the application icon to the redrawn `agent-presence.png`.
- [x] Configure the application ID as Agent Presence's built-in default (`DEFAULT_CLIENT_ID` in `src/core/config.ts`).
- [x] Verify a live unauthenticated `SET_ACTIVITY` handshake from a **non-tester** Discord account on the maintainer Linux machine (spike gate S1). Passed 2026-12-22 on Vesktop Flatpak (`/run/user/1000/discord-ipc-0`) under the previous `RPCode` name and `rpcode` small asset; evidence in `docs/discord-detection.md`.
- [x] After renaming the Discord app to `Agent Presence` and uploading the new `agentpresence` small asset, re-run the live OpenCode check and update S1 evidence. Re-verified 2026-12-23: Card showed `Agent Presence / OpenCode / Thinking` with the new small logo and counting timer.
- [x] Start a Session in OpenCode V2 and confirm the Card shows the OpenCode label, status, elapsed timer, and icons:
  - `details`: Agent label (`Claude Code`, `Codex`, `OpenCode`)
  - `state`: `Ready` / `Thinking` / `Working` / `Idle`
  - `assets.large_image`: matching lowercase Agent key
  - `assets.small_image`: `agentpresence`
  - `timestamps.start`: Session anchor in **seconds**
- [ ] Start live Sessions in Claude Code and Codex to confirm the same Card. **Accepted risk (2026-12-22):** maintainer has no subscription and neither binary is installed; fixtures remain synthetic.
- [x] Confirm no optional fields (`project`, `model`, `tool`) appear with default privacy toggles off. Verified on the live Card 2026-12-23.
- [ ] Run `agent-presence doctor` and save a screenshot/transcript for the release notes.
- [ ] Publish the npm package (`agent-presence`, D1) and create the GitHub release.
