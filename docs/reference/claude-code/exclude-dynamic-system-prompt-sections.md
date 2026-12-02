---
id: project.faber-cache.reference.claude-code.exclude-dynamic-system-prompt-sections
type: reference
status: verified
last_updated: 2026-12-02
---

# `excludeDynamicSystemPromptSections` (Claude Code)

> **In one line:** moves the parts of Claude Code's system prompt that change from machine to machine, folder to folder and day to day into the first message, so the system prompt itself stays the same everywhere and can be read from the prompt cache. Checked on Claude Code `2.1.330`. Listed in the settings section of `faber-cache context` ([feature 02](../../features/02-context-control/prd.md), [feature 03 `FR-05`](../../features/03-claude-context-adapter/prd.md)).

---

## 1. What it does

Claude Code's default system prompt has a fixed part (how the agent works, the tool rules) and **per-machine sections**: the working folder, environment facts (platform, shell, OS version), the memory file paths and the git status (branch, recent commits, changed files).

With the setting **off** (the default), those sections are inside the system prompt.
With the setting **on**, Claude Code sends them in the first user message instead. The model still sees them; only their place changes.

It has effect only with Claude Code's default system prompt. A session started with its own `--system-prompt` has no such sections to move.

## 2. Why it matters for cost

The prompt cache stores a request's **exact prefix**: tools, then the system prompt, then the messages. Any difference ends the cached part at that point.

- **Off:** the system prompt holds the folder, the date and the git status. A session in another folder, on another day or after a new commit has a different system prompt, so everything after the tool list is written to the cache again, at a higher price than a read.
- **On:** the system prompt is the same in every folder and on every day. A new session reads the tool list and the system prompt from the cache, and only the first message, with its per-machine sections, is new.

Measured (2026-11-28, `2.1.330`, setting on): a fork started from another project's folder read the same 28.5K tokens from cache as forks in the original folder ([research §1, finding 4](../../research/2026-11-28-engine-cache-facts.md)).

It is also required by FaberSEP Cache's **default-prompt mode** ([feature 01 `FR-01.6`](../../features/01-shared-base-sessions/prd.md)): that mode is refused when the setting is off, because its bases would not survive a change of folder or day.

## 3. How to set it

In a Claude Code settings file, usually the user file (`~/.claude/settings.json`), so that it covers every project:

```json
{
  "excludeDynamicSystemPromptSections": true
}
```

The same for one run only: `claude --exclude-dynamic-system-prompt-sections`.

From FaberSEP Cache: `faber-cache context`, then space on the setting in the Settings section and enter to save.

## 4. How to check it

- `faber-cache context --list` shows the setting with its state and the file that sets it.
- In a session, the folder, platform and git status appear at the start of the first message (for example in a transcript), not in the system prompt.

## 5. Trade-offs

- **Nothing is hidden from the model.** The same facts arrive one message later.
- **The first message is a little longer** and differs per session, as it would anyway.
- **One rewrite after switching.** Turning it on or off changes the system prompt, so the next session writes it to the cache once.
- **No effect with a custom system prompt** (`--system-prompt`).

## 6. Sources

- `claude --help`, Claude Code `2.1.330`: the `--exclude-dynamic-system-prompt-sections` flag and what it moves ([research §2](../../research/2026-11-28-engine-cache-facts.md)).
- Measurement of 2026-11-28 with the setting on ([research §1](../../research/2026-11-28-engine-cache-facts.md)).
