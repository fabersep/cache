---
id: project.faber-cache.research.desktop-guard-and-compact-gates
type: research
status: draft
last_updated: 2026-12-18
---

# Desktop gates: hook guard and `/compact` in a fork (2026-12-18)

> **Question:** feature 06 `R-09` (does the plugin's `UserPromptSubmit` hook see a base skill prompt as text, and does stopping it make no model request?) and feature 08 `R-03` (what does `/compact` in a desktop fork keep of the base's `Read` results, and what does its first request write?).
> **Answer:** `R-09`: **yes.** The hook gets the prompt exactly as typed, with or without the plugin prefix, and both an exit code 2 and a `block` decision stop it with no model request. `R-03`: **`/compact` drops the packet.** The summary keeps none of the packet files' text, the model can no longer quote them, and the first request after it reads only the app's head (19.6K) and writes 37.4K. The same run showed that the base health check of feature 09 `FR-04.1` takes this write for a broken base (section 4).

## 1. Setup

- Desktop app (Code tab), Claude Code `2.1.347` (the app's own runtime), macOS, claude.ai subscription login.
- A morning base made with `faber-cache-base` (plugin `0.10.0`, `claude-opus-5-5`, two packet files, master PRD and architecture), keep-warm on, the base's cache warm.
- Prompts typed by the developer. Requests and hook results from the session files (`~/.claude/projects/<slug>/<session>.jsonl`); the hook input from the probe's own log.
- `R-09` only: a temporary probe `UserPromptSubmit` hook in the user's settings that logs its input, exits with code 2 when the prompt holds `exit2`, and prints `{"decision":"block"}` when it holds `blockjson`. Removed after the test.

## 2. `R-09`: the guard before any request

Two new sessions (not forks), each with one typed prompt while the base was active:

| Prompt typed | Probe | Session file |
| :--- | :--- | :--- |
| `/faber-cache-desktop:faber-cache-base exit2` | Saw `"prompt": "/faber-cache-desktop:faber-cache-base exit2"`; exit code 2 | One `system` entry "UserPromptSubmit operation blocked by hook" with the hook's standard error; no assistant message, no API request |
| `/faber-cache-base blockjson` | Saw `"prompt": "/faber-cache-base blockjson"`; `block` decision | The same entry with the decision's reason; `promptKept: false`; no assistant message, no API request |

- The hook input holds the raw text, before the skill is expanded, so a match on the skill name works with or without the plugin prefix. It also holds `session_id`, `transcript_path`, `cwd` and `permission_mode`, and no model (as `R-08` found for `SessionStart`).
- Nothing reached the model: no request, no cost. The app shows the reason as a warning and does not keep the prompt, so after a stop the developer types `/faber-cache-base new` again to start a base anyway.

Consequence: the guard of feature 06 `FR-02.6` can stop a second base before any request, as the spec describes. Until it is built, the guard is the warning only.

## 3. Feature 08 `R-03`: `/compact` in a desktop fork

A fork of the base (about 69.2K tokens before the compact), first prompt `/compact`, then a question asking for the heading of master PRD section 7 without reading files.

| Step | Cache write | Cache read |
| :--- | ---: | ---: |
| Base, last request before the fork | 308 | 68,836 |
| The compact itself (14.6 s) | not in the session file | not in the session file |
| First request after the compact | 37,394 | 19,614 |
| Next requests | 971, 154 | 57,008, 57,979 |

- The summary (about 5.2K characters) names the packet files and the skill's steps but keeps none of their text: no master PRD section, no architecture table.
- Asked for the section 7 heading, the model said it could not quote it any more because the packet had been summarized, and asked to read the file.
- The first request after the compact reads only the app's shared head (system prompt and tools, 19.6K) and writes the rest again: the summary, the app's context message and the fork note (37.4K). The session goes on at about 57K, without the packet.

Consequence for feature 08: `/compact` in a desktop fork is not a cheaper way to go on. It loses the packet and writes about half a base; a hand-off to a new fork of the base (`faber-handoff`, `faber-continue`) keeps the packet and writes about 1K at its start. The edge case row "`/compact` in a desktop fork" (the docs explain it drops the packet files and the warm base) is confirmed.

## 4. Side finding: a compact fork marks the base broken

After the compact fork's first request, the plugin's `Stop` hook judged the fork (feature 09 `FR-04.1`): its first request wrote 37,394 tokens inside the base's likely-warm time, above the packet size (~7,957), so the base was marked `broken`, and every session of the base showed `base broken` in the status band. The base was not broken: the same base's prefix was read in full by the fork made just before (69,148 read). The write came from the compact, not from a lost cache.

The judgement should skip a fork whose first request comes after a compact (a `compact_boundary` entry in the session file before its first request). This is a fix for feature 09, outside these gates.
