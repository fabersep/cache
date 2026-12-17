---
id: project.faber-cache.research.desktop-fork-hook-context
type: research
status: draft
last_updated: 2026-12-17
---

# Desktop gate: hook context on a fork's first prompt (2026-12-17)

> **Question:** feature 06 `R-10`, hook half: does context added by a `UserPromptSubmit` hook on a fork's first prompt reach the model without lowering the fork's read of the base?
> **Answer:** **yes, both.** The plugin's own fork first-prompt hook (`FR-07.3`) added its title instruction; the model received it and acted on it, and the fork's first request read the whole base from cache. The first half of `R-10` (the title tool) was answered on 2026-12-12 ([desktop-hook-title-compact-gates](2026-12-12-desktop-hook-title-compact-gates.md)).

## 1. Setup

- Desktop app (Code tab), Claude Code `2.1.352`, macOS, claude.ai subscription login, `claude-opus-5-5`.
- A morning base made with `faber-cache-base` (plugin `0.10.0`; two packet files, master PRD and architecture), keep-warm on.
- A fork of that base made with the app's Fork action in day-to-day use (no probe hook: the plugin's own hook is the one under test), first prompt typed by the developer.
- Requests from the session files (`~/.claude/projects/<slug>/<session>.jsonl`, `message.usage` of each unique assistant message).

This differs from the card's plan (cheapest model, a probe hook): the plugin's shipped hook does exactly what the gate asks about, so a real fork answers it without changing the user's settings.

## 2. Result

| Request | Cache write | Cache read |
| :--- | ---: | ---: |
| Base, last request before the fork | 308 | 68,836 |
| Fork, first request (prompt plus the hook's added context) | 2,793 | 69,148 |

- **Context reached the model:** the fork's session file holds a `hook_additional_context` attachment with the plugin's instruction ("this session is a fork of the project's base. Set this session's title ..."), and the model loaded the app's session title tool and renamed the fork to its task, as the instruction asked.
- **Read not lowered:** the fork's first request read 69,148 tokens, at least the base's whole prefix (68,836 read + 308 written on the base's last request). The write (2,793) is the base's last reply, the app's fork note, the hook's context and the prompt.
- The base's own last request was 69 minutes before the fork; other forks of the same base were working in between and kept the prefix warm. This run does not test a base left alone for the whole lifetime.

## 3. Consequence

`FR-07.3` (the title instruction the hook adds on a fork's first prompt) is safe as built: the added context sits after the cached prefix and costs only its own few tokens of write. `R-10` is answered in full. Still open, in the order of the 2026-12-12 note §4: `R-09` (the guard before any request) and feature 08 `R-03` (`/compact` in a fork); both need prompts typed by the developer.
