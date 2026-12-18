# Antigravity and Codex

FaberSEP Cache saves money on **Claude Code** only, in the terminal and in the desktop app. The idea works only where a new session can start as a copy of a warm one and read that copy from the engine's prompt cache. On the other two engines we measured, it does not.

| Engine | Can a session be forked? | Does the fork read the base from cache? | Result |
| :--- | :--- | :--- | :--- |
| **Claude Code** | Yes (`--fork-session`, the desktop app's Fork) | Yes: 100% of the base on every fork of the measured day | Supported |
| **Antigravity** (`agy`, CLI and desktop app) | Yes (`session/fork` in `agy acp`) | No: the fork's first request reads 0 tokens from cache, even with the base warm just before and after | No saving |
| **Codex** (CLI) | Yes (`codex exec fork`) | Only Codex's own fixed start (about 13K); the project context was never read from cache, by forks or by fresh runs | No saving |

- **Antigravity:** a fork processes the whole inherited context as new input on its first turn and builds its own cache from its second turn. Separate conversations do not share a cache either. `faber-cache run --engine agy` still runs tasks, with the packet in front of each one, and says that no saving is promised. [Measurement, 2026-12-14](research/2026-12-14-antigravity-fork-cache.md)
- **Codex:** the fork command exists and reports cached tokens, but the cached part stayed at Codex's fixed prefix. There is no Codex adapter. [Measurement, 2026-12-09](research/2026-12-09-codex-fork-cache.md)

Both are checked again when their engines change. If a newer version reads a fork's context from cache, support follows.

[Back to the README](../README.md)
