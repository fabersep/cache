---
id: project.faber-cache.research.desktop-hook-title-compact-gates
type: research
status: draft
last_updated: 2026-12-12
---

# Desktop gates: hook guard, session titles, compact in a fork (2026-12-12)

> **Question:** feature 06 `R-09` (can the plugin's `UserPromptSubmit` hook see and stop a base skill prompt with no model request?), feature 06 `R-10` (can the model set the session title, and does hook context on a fork's first prompt reach the model without lowering the fork's read of the base?), feature 08 `R-03` (what does `/compact` in a desktop fork keep, and what does its first request write?).
> **Answer:** only the first half of `R-10` is answered: **yes, the model sets the session title through the app's session title tool**, with no approval asked when the title was app-generated. The tool is deferred, so the model must load it before calling it. `R-09`, the hook half of `R-10` and `R-03` need prompts typed by the developer in the app and a probe hook in every session; they cannot be run by an agent alone (section 3) and are left open, in the order of section 4.

## 1. Setup

- Desktop app (Code tab), Claude Code `2.1.345`, macOS, claude.ai subscription login.
- A fork of a desktop base (made with the app's Fork action), on the base's model.
- Session state from the app's session tools; requests from the session files (`~/.claude/projects/<slug>/<session>.jsonl`).

## 2. `R-10`, first half: the title tool

| Step | Result |
| :--- | :--- |
| Tool in the session | The app's session title tool is listed as a deferred tool: it must be loaded (tool search) before its first call |
| Call on the fork itself (`session_id: "self"`) | Renamed from the app-generated "<skill title> (fork)" to the task name; the app asked nothing |
| Check | The session metadata showed the new title at once |

Per the tool's own description, a title the developer set by hand is not replaced without the developer's approval, and an unattended session cannot replace it at all. That matches feature 06 `FR-07.5` (never rename after the first prompt). The instruction the hook adds on a fork's first prompt (`FR-07.3`) should name the tool, because the model has to load it first.

## 3. Why the other gates were not run by an agent

Three ways were tried, and none gives a valid run:

1. **Sessions started by an agent** (the app's start-session tool, cheapest model, low effort, in a folder with a probe `UserPromptSubmit` hook in `.claude/settings.local.json`): the app wraps the given prompt in its own brief, so the skill command is not the start of the prompt and is not handled as a slash command. The probe hook did not run for these prompts at all (its log stayed empty), while the plugin's own hook does run for prompts the developer types (it recorded this fork's activity).
2. **A fork started by an agent:** its worktree is cut from the default branch, not from the session's commits, so a probe hook committed on the session's branch was not there. The fork reported no added context, which does not answer the gate.
3. **A probe hook in the user's settings** (to reach every session, including forks): refused by the agent's permission checks, since it changes the user's own settings. This needs the developer.

## 4. Left open, in order of importance

1. **`R-10`, hook half:** it touches every fork's first request (its cache read and write), so it decides whether `FR-07.3` is safe to build. Steps: with a probe hook that adds a short line of context to a prompt holding a marker, fork a base; first prompt with the marker; check that the model repeats the line and that the first request reads the whole base.
2. **`R-09`:** decides whether the guard of `FR-02.6` stops a second base before any cost (about one base write, ~66K tokens) or only warns. Steps: in two new sessions on the cheapest model, type the base skill command with the plugin prefix (probe exits with code 2) and without it (probe returns a `block` decision); check the probe log for the prompt text and the session file for no model request.
3. **feature 08 `R-03`:** informs the hand-off design but blocks nothing built. Steps: in a fork of a base, type `/compact`, then ask, without reading files, for a line of a packet file; compare the compact request and the first request after it with the base's size.
