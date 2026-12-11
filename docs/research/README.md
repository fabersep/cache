---
id: project.faber-cache.research.findings
type: research
status: draft
last_updated: 2026-12-11
---

# Findings ledger

Every measurement made for FaberSEP Cache, one row each, so the whole picture is in one place. The details (setup, commands, every request) stay in the dated notes this ledger links to.

**How to add a row:** when a measurement is done, add one row to its engine's table (newest first), with the date, the question in a few words, the answer, the numbers that carry it, and the note. A result whose note is not merged yet says `PR open`. A later result that changes an earlier one adds a new row and marks the old row `superseded`; rows are not deleted.

Cache terms used below: **read** = input tokens read from the prompt cache (0.1x the input price), **write** = tokens written to the cache (2x for a one-hour entry), **share** = read / (read + write + input) of one request.

---

## What we can claim today (Claude Code)

1. A fresh session rewrites the project's `CLAUDE.md` every time; only the fixed head (system prompt and tools) is read from cache.
2. A fork of a warm base reads 95 to 100% of it, headless or interactive, and writes only its own task.
3. Six short tasks cost 63 to 72% less as forks of one base than as six fresh sessions with the same context.
4. A long session kept warm by one small message before the hour ends costs about 5% of writing its context again.
5. In the CLI, project context passed with `--append-system-prompt-file` is read from cache by every later fresh session, headless or interactive, with no fork; with `claudeMdExcludes` the auto-loaded files are not sent twice. A custom output style is not cached.
6. A cache read refreshes the 1-hour lifetime, so context used at least once an hour stays warm; a packet edit or a Claude Code update costs one full rewrite.
7. In the desktop app, the app's own Fork action reads the whole parent from cache, including a base loaded by a skill; any fork inside the hour refreshes the base, and a skill can start its own ping loop with a stop time. A base built in the CLI does not carry over to the app, and a new session opened without Fork does not read a base either.
8. A desktop fork with another effort still reads its base; a fork switched to another model writes the whole base again, so one base serves one model.
9. In the desktop app, a large command output does not enter the session (it becomes a short preview), so a base loads its packet with `Read` calls; a keep-warm job run costs two requests that read the whole base, whatever it decides.
10. In the desktop app, keep-warm can be a background command of the base that waits outside the model and wakes it only after a gap with no base or fork prompt (2 requests per ping, 1 to stop); forks do not inherit it, and it survives a short sleep of the Mac.
11. In the desktop app, hooks and commands can tell a fork from its base: a command sees its own session ID, a fork's `SessionStart` says `resume`, and a fork's first prompt carries the app's note with the parent's session ID (app text, not a field).
12. Named subagents carry no project context and share almost nothing between spawns; fork subagents read their parent like a faber-cache fork does.

Not yet measured: forks 10 and 55 minutes after the build and the cache's expiry (feature 01 `FR-11`); the system-prompt route with a real project over a working day.

---

## Claude Code

| Date | Question | Answer | Key numbers | Source |
| :--- | :--- | :--- | :--- | :--- |
| 2026-12-11 | Watcher with its answer in the exit code, and the Mac's sleep | Ping wake 2 requests, stop wake 1 (the notification carries the exit code, so the output is not read). The watcher survived a 7-minute sleep and pinged on waking; the wake read the whole base | Haiku, ~65K base: ping writes ~780, reads the base twice; stop writes 390; `clock-jump` 426 s, wake read 65,253 | [desktop-watcher-exit-code-and-sleep](2026-12-11-desktop-watcher-exit-code-and-sleep.md) (PR open) |
| 2026-12-11 | Can keep-warm wait outside the model and wake the desktop base only after a gap? | Yes: a background command started in the base wakes the idle session when it exits; the wake reads the whole base; fork prompts recorded by a hook held the ping back; forks do not inherit the background command | Haiku, ~66K base, 3-min test gap: two ping wakes (3 requests each, ~950 written), no wake during fork prompts, one stop wake (2 requests); fork read 67,517 | [desktop-background-watcher](2026-12-11-desktop-background-watcher.md) (PR open) |
| 2026-12-10 | Does a desktop base loaded by one large command output give forks the packet? | No: a 97.9 KB Bash output became a 2.2 KB preview and a file path, so the packet never entered the base; load it with `Read` calls instead. Forks still read the whole (small) base | Base first request write 17,884, read 29,453; forks read 54,854, write 489 and 739 | [desktop-base-load-and-ping-cost](2026-12-10-desktop-base-load-and-ping-cost.md) (PR open) |
| 2026-12-10 | What does one keep-warm job run cost, and can a run skip the ping? | Ping run 2 requests, stop run 3, each reading the whole base and writing about 100; a run answering "skip" costs the same as a ping. Forks did not inherit the job this time (they did on 2026-12-09) | Haiku, ~55K base: ping writes 74-86 + 117, reads ~54.5K twice; stop writes 74 + 117 + 97; base grows ~190 per run | [desktop-base-load-and-ping-cost](2026-12-10-desktop-base-load-and-ping-cost.md) (PR open) |
| 2026-12-10 | Does a desktop fork read its base after a model or effort change? | Effort change: yes, the whole base. Model change: no, the whole base is written again on the new model (the cache is per model) | Haiku low base. Forks: unchanged read 64,018 / write 508; effort medium read 64,018 / write 622; Sonnet read 0 / write 65,078 | [desktop-fork-model-effort](2026-12-10-desktop-fork-model-effort.md) (PR open) |
| 2026-12-10 | Can a hook or a command tell a desktop fork from its base, and which base it came from? | Yes. Commands and hooks see `CLAUDE_CODE_SESSION_ID`; a fork gets a new ID and `SessionStart` `source: "resume"` (new session: `"startup"`); the fork's first `UserPromptSubmit` prompt holds the app's fork note naming the parent's host session ID. The note is app text and may change with an app version | Haiku, desktop app: two forks, one new session, hook logs of all four sessions | [desktop-fork-signal §1-2](2026-12-10-desktop-fork-signal.md) (PR open) |
| 2026-12-10 | Does a new desktop session without Fork read a base in the same folder? | No: it reads only the shared head and writes its auto-loaded files again; forks read the whole base | Base 63,934. Forks: read 63,934, write 508 and 629. New session: read 29,453, write 17,663 | [desktop-fork-signal §3](2026-12-10-desktop-fork-signal.md) (PR open) |
| 2026-12-09 | Do forks of a desktop base loaded by Read calls or by a skill read the whole base? | Yes; the skill call does not break the match | Haiku, ~78K base: forks read 78,186 (Read-loaded) and 78,335 (skill-loaded), write 618 to 697 | [desktop-morning-base-tests §2](2026-12-09-desktop-morning-base-tests.md) (PR open) |
| 2026-12-09 | Does a fork refresh the desktop base's 1-hour lifetime? | Yes: forks at +55 and +106 min, no pings, both read the base; a lone fork at +122 min missed | Both forks read 77,505, write about 1K. Miss: read 20,012 (shared head), write 58,038 | [desktop-morning-base-tests §3](2026-12-09-desktop-morning-base-tests.md) (PR open) |
| 2026-12-09 | Can a skill start its own keep-warm ping with a stop time, and do forks read the pings? | Yes (`CronCreate` job that deletes itself at the stop time); forks read the ping turns too, but inherit the job and ping until the stop time | Ping reads 81.1K to 82.1K, writes about 190 per cycle; fork after pings read 81,719, write 663 | [desktop-morning-base-tests §4](2026-12-09-desktop-morning-base-tests.md) (PR open) |
| 2026-12-09 | What does a desktop fork show, and does making one cost anything in the base? | Only a 'Forked from' line; the base shows 'Received N messages', UI only, no request | none | [desktop-morning-base-tests §5](2026-12-09-desktop-morning-base-tests.md) (PR open) |
| 2026-12-09 | Does a cache read refresh the 1-hour lifetime? | Yes: a packet used at least once an hour stays warm | Base at 0 min wrote 49,151; reads at 50 and 100 min each read 34,910 (the entry from 0 could not survive 100 min without the refresh) | [cli-route-small-tests §6](2026-12-09-cli-route-small-tests.md) (PR open) |
| 2026-12-09 | Does a Claude Code update keep the cache? | No: the first request after an update rewrites everything once | 2.1.332 to 2.1.340 mid-test: unchanged packet, fresh session wrote 51,030, read 0 | [cli-route-small-tests §1](2026-12-09-cli-route-small-tests.md) (PR open) |
| 2026-12-09 | Does an interactive CLI session read the system-prompt packet? | Yes | Second interactive session: write 14,751, read 36,344 | [cli-route-small-tests §5](2026-12-09-cli-route-small-tests.md) (PR open) |
| 2026-12-09 | What does a packet change cost? | One full packet rewrite, wherever the edit is; the next session reads again | ~37K written after an edit at the end or the start; next session reads ~34.5K | [cli-route-small-tests §4](2026-12-09-cli-route-small-tests.md) (PR open) |
| 2026-12-09 | Runner fan-out: 5 parallel tasks with the same system-prompt packet | All read it after one warm-up; without the warm-up all write it | Warmed: 5 x read 34,854, write ~14,230. Cold: 5 x write ~37,790, read 11,284 | [cli-route-small-tests §3](2026-12-09-cli-route-small-tests.md) (PR open) |
| 2026-12-09 | Can the double load (packet plus auto-loaded `CLAUDE.md`/`AGENTS.md`) be switched off? | Yes, with `claudeMdExcludes`; `--setting-sources ""` removes more but also drops user MCP servers, plugins and skills | Second session write: double load 25,920; project files excluded 14,230; all memory files excluded 11,007; no setting sources 5,903 | [cli-route-small-tests §2](2026-12-09-cli-route-small-tests.md) (PR open) |
| 2026-12-09 | Does a fork made with the desktop app's Fork action read the parent from cache? | Yes, the whole prefix | Four app forks (Opus): read 61,176 / 284,651 / 284,651 / 168,582, equal to the parent's prefix; write 6K to 13K of their own | [desktop-fork-cache-check §1](2026-12-09-desktop-fork-cache-check.md) (PR open) |
| 2026-12-09 | Does a CLI-built base warm a session opened in the app (`claude --desktop --resume <id>`)? | No: the app adds its own tools and prompt, so the first app request rewrites everything | Warm CLI fork read 48,419; first app message read 0, wrote 89,247 (CLI 2.1.332 vs app 2.1.335, version not separated) | [desktop-fork-cache-check §2](2026-12-09-desktop-fork-cache-check.md) (PR open) |
| 2026-12-09 | Do fresh sessions read project context from cache when it sits in the system prompt? | Yes with `--append-system-prompt-file` (CLI); no with a custom output style (cached like `CLAUDE.md`, i.e. rewritten). No setting appends to the system prompt, so the desktop app has no route yet | ~14K context, two fresh sessions. `CLAUDE.md`: second session write 28,267, read 14,083. Append file: write 14,231, read 28,044. Output style: write about 28-29K, read about 13-14K. `excludeDynamicSystemPromptSections` does not change the result | [system-prompt-context](2026-12-09-system-prompt-context.md) (PR open) |
| 2026-12-09 | Does a small message before the hour ends keep a long session's cache? | Yes | Desktop session of about 143K tokens, 61 minutes from the last request to the return, one ping at minute 42 (app's `/loop`). First request after the return: read 143,081, write 67. Ping cost about 15K input-equivalents against about 286K to write the context again: about 95% saved | Measured in a desktop-app session; numbers from its session file |
| 2026-12-09 | Can the desktop app start a session from a warm base? | Not documented for local sessions; `claude --desktop --resume <id>` opens a CLI session in the app as the same session. The app's manual Fork action exists (seen in the app), cache match unmeasured | No paid run | [desktop-warm-base-path](2026-12-09-desktop-warm-base-path.md) (PR open) |
| 2026-12-09 | Do fresh sessions read an auto-loaded `CLAUDE.md` from cache? | No: only the fixed head | ~14K `CLAUDE.md`: second and third session write 14,256 to 14,260, read 14,096 (the head) | [claude-native-caching §1](2026-12-09-claude-native-caching.md) (PR open) |
| 2026-12-09 | Does `excludeDynamicSystemPromptSections` save per session? | No: moves about 1.1K from read to write, total unchanged | Head read 14.1K off, 13.0K on; total about 28.3K both | [claude-native-caching §1](2026-12-09-claude-native-caching.md) (PR open) |
| 2026-12-09 | What does a named subagent start with, and is it cached? | Own system prompt, its tools and the task only (no parent conversation, no `CLAUDE.md`). Reads only the shared head; parallel spawns of one type do not share a prefix (`OQ-03`: no) | First spawn write 4,467 / read 958; second spawn write 3,946 / read 1,479; identical repeat prompt read 4,766 | [claude-native-caching §2](2026-12-09-claude-native-caching.md) (PR open) |
| 2026-12-09 | Does a fork subagent read its parent from cache? | Yes, like a faber-cache fork | Forks write about 450, read 28,070 to 29,708 (98 to 99%), flag on or off | [claude-native-caching §3](2026-12-09-claude-native-caching.md) (PR open) |
| 2026-12-02 | Does denying a tool shrink every new session? | Yes, `permissions.deny` removes the tool from the list | Code-tab session base 61.2K to 48.8K after denying `Artifact` | [claude-context-discovery §2](2026-12-02-claude-context-discovery.md) |
| 2026-11-29 | Packet as the first message or in the system prompt (`--append-system-prompt-file`), forks | Both cache; the system prompt is not drawn on screen | 30K packet. Message: first fork read 30,258, write 84. System prompt: first fork read 28,833 (95%), write 1,430; later forks read 30,263, write 0 | [engine-cache-facts §1e](2026-11-28-engine-cache-facts.md) |
| 2026-11-29 | Six tasks: fresh sessions with the packet in front vs forks of one base | Forks 63 to 72% cheaper | Haiku, ~20K packet. Fixed mode $0.0222 vs $0.0067 (70%); default mode $0.0271 vs $0.0076 to $0.0099 (63 to 72%). Wall clock 14 to 23 s plain vs 19 to 26 s with cache (build included) | [bench/](../../bench/README.md) |
| 2026-11-29 | Does an interactive `faber-cache open` fork read the base? (`OQ-04`) | Yes | Interactive fork first request read 53,166 of 53,168 (100%), write 5,234 (its own session additions) | [engine-cache-facts §1d](2026-11-28-engine-cache-facts.md) |
| 2026-11-29 | First v0.1 CLI runs | Forks pass the 90% bar | Fixed mode forks 96.1%; default mode fork of the warm-up 100% | [engine-cache-facts §1c](2026-11-28-engine-cache-facts.md) |
| 2026-11-28 | Fixed-prompt mode, read-only tools, forks of a base | No warm-up needed | 13.5K packet: forks of the base read 12,870 (95.2%), write about 985; fork of a fork 100% | [engine-cache-facts §1b](2026-11-28-engine-cache-facts.md) |
| 2026-11-28 | Default prompt, forks of a base | Forks of the base read 70%; forks of a warm-up fork 98% | Forks of the base write about 12.6K, read 28,543; forks of the warm-up write about 700, read 40,782. Working folder does not break the match | [engine-cache-facts §1](2026-11-28-engine-cache-facts.md) |

## Antigravity (`agy`) (paused: Claude first)

| Date | Question | Answer | Key numbers | Source |
| :--- | :--- | :--- | :--- | :--- |
| 2026-12-09 | Does `agy` 1.5.26 add a non-interactive fork? | No (`--help`: only `--continue`, `--conversation`, `conversations list/clean/compact`) | none | `agy --help` |
| 2026-11-29 | Does an interactive `/fork` read the base's cache? | No: a fork starts cold; the cache follows the conversation ID | Fork's first request 21,489 input, 0 read; the base resumed 20 s later still read from cache | Branch `claude/agy-fork-check` (not merged) |
| 2026-11-29 | Do separate `agy` conversations share a cached prefix? | No | Three runs, ~32.5K packet, 0 / 1 / 10 min: 0 read each. Packet as `AGENTS.md`: 0 read. Resuming the same conversation: 89% read | [engine-cache-facts §3b](2026-11-28-engine-cache-facts.md) |

## Codex (paused: Claude first)

| Date | Question | Answer | Key numbers | Source |
| :--- | :--- | :--- | :--- | :--- |
| 2026-12-09 | Does a Codex fork read the base from cache? (`OQ-06`) | Fork exists (`codex exec fork`), but no saving: fork and fresh runs read only Codex's fixed prefix, never the packet | `gpt-6-luna` low, ~26K packet in a 39.4K request: base, forks at 8 s and 5.5 min, and fresh runs all read 13,056 (33%) or less | [codex-fork-cache](2026-12-09-codex-fork-cache.md) (PR open) |
