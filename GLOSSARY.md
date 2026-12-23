# Glossary

Use these words for these concepts in docs, code, and tests. No synonyms.

- **Agent** — a coding tool. v1: OpenCode, Claude Code, Codex.
- **Session** — one conversation in one Agent, identified by the Agent's session id.
- **Presence** — the Discord profile status. It shows one Card.
- **Card** — the Presence content: `details`, `state`, timestamps, assets.
- **Hook** — a signal an Agent sends to a command at lifecycle points (JSON on stdin).
- **Event** — one normalized Agent Presence Event produced by an Adapter.
- **Adapter** — the per-Agent translator + installer + detector. One folder per Agent.
- **Daemon** — the single background Agent Presence process. It owns the one Discord IPC connection.
- **Card builder** — pure function: best Session + config → Card (activity object).
