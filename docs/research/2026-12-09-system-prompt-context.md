---
id: research.system-prompt-context.2026-12-09
type: research
status: draft
last_updated: 2026-12-09
---

# Project context in the system prompt: does a fresh session read it from cache? (2026-12-09)

> **Question:** fresh Claude Code sessions read only the fixed head from cache and rewrite `CLAUDE.md` every time (it sits in the first message). If the same context sits in the system prompt, does a second fresh session read it from cache without forks or habit changes?
> **Answer:** yes for `--append-system-prompt-file`; no for a custom output style. The settings-only route that the desktop app could honour did not work, so the desktop step was not run.

## 1. Setup

- Claude Code `2.1.332`, model `haiku` (`claude-haiku-5-5`), macOS, non-interactive `claude -p ... --output-format json < /dev/null`, token numbers from `usage` in the JSON result.
- Context: a generated text file of about 34,500 characters (about 14K tokens as `CLAUDE.md`, 8.5K reported by `/context` for the Project memory file; the system-prompt variants add about 14K to the first request). Every variant used its own salt so no variant could hit another's cache.
- Each variant: one fresh empty folder, two fresh sessions run back to back (under a minute apart) with different prompts (`Reply with the single word: one`, then `... two`). Request 1 = first session, request 2 = second session. All folders sit outside the repo and the temp area (a `CLAUDE.md` under the system temp folder was not loaded, so the first attempt measured nothing).
- The measuring setup also loads user-level memory files and plugins; that content is identical in every variant and is why a roughly 14K block is rewritten in every second request, controls included (section 6).
- Prompt cache lifetime is 1 hour for these requests, so the two sessions of a variant are well inside it.

## 2. Control: nothing added

| Variant | Command | Req | Input | Cache write | Cache read |
| :--- | :--- | :--- | ---: | ---: | ---: |
| no context | `claude -p "<p>" --model haiku --output-format json` | 1 | 2 | 17,042 | 11,275 |
| no context | same | 2 | 2 | 14,229 | 14,084 |

The head (system prompt, tools, user memory) is about 28K tokens; the second session reads roughly 11-14K of it and rewrites the rest.

## 3. Route 1: context as `CLAUDE.md` (baseline)

| Req | Input | Cache write | Cache read |
| :--- | ---: | ---: | ---: |
| 1 | 2 | 31,077 | 11,275 |
| 2 | 2 | 28,267 | 14,083 |

Command: `claude -p "<p>" --model haiku --output-format json`, with `CLAUDE.md` in the folder. The second session rewrites the whole context (write 28,267 vs 14,229 in the control: the extra ~14K is `CLAUDE.md`) and reads only the head. Matches the earlier finding.

## 4. Route 2: `--append-system-prompt-file`

| Req | Input | Cache write | Cache read |
| :--- | ---: | ---: | ---: |
| 1 | 2 | 30,990 | 11,284 |
| 2 | 2 | 14,231 | 28,044 |

Command: `claude -p "<p>" --model haiku --output-format json --append-system-prompt-file <context file>`. The second session **reads the context from cache**: read 28,044 (up from 14,083), write 14,231 (the same as the control). The context cost is moved from a rewrite to a read in every later fresh session.

## 5. Route 3: custom output style (settings only)

| Variant | Req | Input | Cache write | Cache read |
| :--- | --- | ---: | ---: | ---: |
| style, default | 1 | 2 | 42,356 | 0 |
| style, default | 2 | 2 | 28,259 | 14,092 |
| style + `--exclude-dynamic-system-prompt-sections` | 1 | 2 | 30,704 | 11,284 |
| style + `--exclude-dynamic-system-prompt-sections` | 2 | 2 | 29,030 | 12,962 |
| style, `excludeDynamicSystemPromptSections: false` | 1 | 2 | 31,159 | 11,284 |
| style, `excludeDynamicSystemPromptSections: false` | 2 | 2 | 28,347 | 14,093 |

Setup: `.claude/settings.json` with `{"outputStyle":"Ctx"}` and `.claude/output-styles/ctx.md` with frontmatter `name`, `description`, `keep-coding-instructions: true` and the context as body. The style was applied (the first run answered differently from the control, `output_tokens` 160 against 3), but in all three variants the second session rewrote the context (write about 28-29K) and read only the head. An output style is **not** cached across fresh sessions; it behaves like `CLAUDE.md`.

## 6. Dynamic sections

The user settings of the measuring machine already set `excludeDynamicSystemPromptSections: true`, so the runs above were "on" unless stated. Added measurements:

| Variant | Setting | Req 1 write / read | Req 2 write / read |
| :--- | :--- | ---: | ---: |
| append file | on (user setting) | 30,990 / 11,284 | 14,231 / 28,044 |
| append file | on (`--exclude-dynamic-system-prompt-sections`) | 30,711 / 11,284 | 15,073 / 26,917 |
| append file | off (`--settings '{"excludeDynamicSystemPromptSections":false}'`) | 30,981 / 11,284 | 14,233 / 28,035 |
| no context | on (flag) | 16,752 / 11,275 | 15,069 / 12,953 |
| no context | on (user setting; the section 2 control) | 17,042 / 11,275 | 14,229 / 14,084 |

No-context with the setting off was not run. In `-p` runs the user setting gave the same numbers as an explicit "off" (append file: 28,044 against 28,035 read), while the CLI flag moved about 1.1K from read to write, so the user setting's effect in `-p` mode is unconfirmed.

1. The switch does not decide whether the appended context is read: it is read with it on and off (26.9K to 28.0K).
2. A block of about 14-15K is rewritten in the second request in every variant, controls included. It is not the appended text; it is what sits after it (user memory and the first message).

## 7. Verdict

1. **Route 2 works in the CLI.** `--append-system-prompt-file` moves the project context out of the rewritten part: the second fresh session reads it (28,044 read, 14,231 written) instead of rewriting it (14,083 read, 28,267 written).
2. **Route 3 does not work.** A custom output style is not cached across fresh sessions with either dynamic-sections setting.
3. **Desktop step not run.** The plan was to test the desktop app only if the output-style route worked in the CLI. It did not, so no desktop session was started. Whether the Code tab can pass `--append-system-prompt-file` (or honour another setting that appends to the system prompt) is open; see section 8.
4. Feature 01 `FR-11` for an adapter built on this route still needs its own measurement (more prompts, a real project context, interactive sessions); this note covers two prompts and one synthetic context.

## 8. Other ways to append to the system prompt

Read from the Claude Code docs (only the first ~100K characters of the settings and environment-variable references were read; a later key could be missed):

1. No `settings.json` key and no environment variable appends custom text to the system prompt. The settings page points to `CLAUDE.md` files or `--append-system-prompt` for standing instructions.
2. `outputStyle` is documented as honoured by the desktop app (a settings file field), but section 5 shows it is not cached across fresh sessions.
3. Skills and hook `additionalContext` reach the conversation as system reminders, not the system prompt. Plugin output styles are still output styles.
4. The docs do not say whether the desktop Code tab can pass `--append-system-prompt[-file]`. Open question for a later desktop check.
5. The docs say appended text follows the default prompt; they do not say where output style text sits relative to dynamic sections.
