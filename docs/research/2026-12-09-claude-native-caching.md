---
id: project.faber-cache.research.claude-native-caching
type: research
status: draft
last_updated: 2026-12-09
---

# Claude Code: what it already caches on its own (2026-12-09)

> **Purpose:** before any saving is claimed, what fresh sessions, named subagents and fork subagents already get from the prompt cache without faber-cache. Setup for every row: Claude Code `2.1.332`, model `haiku` (`claude-haiku-5-5`), `claude -p --output-format stream-json --verbose` in a fresh folder that holds a generated `CLAUDE.md` (about 6,600 words, about 14K tokens, auto-loaded, never pasted) and four one-line subagent definitions under `.claude/agents/`. The user setup was the full personal one (user MCP servers, plugins, skills), which is why the fixed head is about 14K. Counts are per request from the usage block (input / cache write / cache read); subagent counts come from the subagent's own transcript (`<session>/subagents/*.jsonl`). Samples are small (1 to 3 per cell); the pattern, not the last digit, is the finding.

Commands (flag variant `-x` adds `--exclude-dynamic-system-prompt-sections`):

```bash
claude -p --model haiku --output-format stream-json --verbose [-x] "Say only the word ok."
claude -p --model haiku --output-format stream-json --verbose [-x] --allowedTools=Agent -- "<spawn a subagent twice>"
CLAUDE_CODE_FORK_SUBAGENT=1 claude -p ... --allowedTools=Agent -- "<spawn subagent_type fork twice>"
```

---

## 1. Fresh sessions with an auto-loaded `CLAUDE.md`

Two (three) separate `claude -p` runs in the same folder, different first prompts, seconds to minutes apart.

| Run | Flag | Cache write | Cache read |
| :--- | :--- | ---: | ---: |
| 1 (cold) | off | 28,353 | 0 |
| 2 | off | 14,260 | 14,096 |
| 3 | off | 14,256 | 14,096 |
| 1 | on | 16,790 | 11,275 |
| 2 | on | 15,116 | 12,953 |
| 3 | on | 15,110 | 12,953 |

1. **Only the fixed head is read from cache** (system prompt, tool definitions, deferred-tool list: 14.1K with the flag off, 13.0K on). The project's `CLAUDE.md` (about 14K) and the first prompt are written again in every fresh session; the second session does **not** read the project files from cache.
2. Why: the request's cache breakpoints sit at the head and at the end of the request. A different first prompt changes everything after the head, so nothing between the two is reusable. Identical first prompts would be (see §2, same-prompt rows).
3. `excludeDynamicSystemPromptSections` moves cwd, environment and memory paths out of the head into the first message: the head read shrinks by about 1.1K and the write grows by the same amount. Total (write + read) is unchanged at about 28.3K. It makes the head shareable across folders (see [engine facts §1](2026-11-28-engine-cache-facts.md)); it does not make `CLAUDE.md` cacheable.
4. A run's first request reads whatever the head cache holds from earlier sessions; run 1 (off) was cold because the head had expired, run 1 (on) read 11.3K from earlier runs.

## 2. Named subagents (Agent tool)

A subagent starts **only** with its own system prompt (1,810 characters for a one-line definition), the tools its definition allows (here `Read`) and the task prompt as its single user message. It does **not** get the parent conversation, the parent's system prompt or the project `CLAUDE.md`. Its whole first request was about 5.4K tokens against the parent's 28K. The subagent's cache-key hashes (system, tools) were identical with the flag on and off, so the flag does not change a subagent's request.

| Case | Cache write | Cache read |
| :--- | ---: | ---: |
| First spawn of a new agent type (cold), flag off | 4,467 | 958 |
| First spawn of a new agent type (cold), flag on | 4,465 | 958 |
| Second spawn, same type, different task prompt, seconds later (off / on) | 3,946 / 3,944 | 1,479 / 1,479 |
| Two parallel spawns, same type, different prompts (on) | 4,461 / 4,461 | 958 / 958 |
| Spawn with an identical task prompt to an earlier spawn, minutes later (off / on) | 648 | 4,766 |

1. **Without a repeat of the same prompt, a subagent reads only about 1K (the shared head) to 1.5K tokens from cache** and writes the other 3.9K to 4.5K. The second spawn of the same type reads 521 tokens more than the first, not the whole agent prefix.
2. **Two cold parallel subagents of one type did not share the prefix** (`OQ-03`): both wrote 4,461 and read 958. Both started before either had written the agent prefix, so this is the cold-start race also seen with parallel forks; whether parallel spawns after a warm spawn share it was not measured.
3. **A spawn whose request is byte-identical to an earlier one (same prompt) reads the whole 4.8K from cache** and writes 648; the entry survived across separate sessions and between flag on and off.
4. The cache flag has no effect on subagent cost; the subagent was small to begin with.
5. A subagent has no `CLAUDE.md`, so a project's stable context is not in its prefix: giving it the context means pasting it into the task prompt (paid in full per spawn, per point 1) or letting it `Read` files.

## 3. Fork subagents

`CLAUDE_CODE_FORK_SUBAGENT=1` with `subagent_type: fork`. Without the variable the type was not used (no subagent request was made). A fork inherits the parent conversation, system prompt and tools.

| Case | Cache write | Cache read |
| :--- | ---: | ---: |
| Parent first request, flag off (cold) | 28,355 | 0 |
| Fork 1 of the parent, flag off | 449 | 28,355 |
| Fork 2, flag off (next turn) | 451 | 29,708 |
| Parent first request, flag on | 16,943 | 11,127 |
| Fork 1 / fork 2, flag on | 449 / 451 | 28,070 / 29,338 |

1. **A fork reads the parent's entire prefix from cache (98% to 99%) and writes only its own task prompt (about 450 tokens)**, including with the flag on or off, with a cold parent, and for the second fork.
2. This is the same reuse a `faber-cache` fork gets from a warmed base ([engine facts §1](2026-11-28-engine-cache-facts.md): 98% for forks of a resumed fork), with two differences: a fork subagent lives inside the parent's session and shares its cache lifetime, and its result returns to the parent as a hand-back message instead of a separate session.

## 4. What this means for faber-cache

1. **A fresh session pays for the project's context on every start.** About 14K tokens of `CLAUDE.md` were rewritten in each session; only the fixed head is warm. This is the saving faber-cache's shared base can claim for new sessions: later tasks read project context at cache price instead of write price.
2. **Named subagents are not a substitute for a base.** They carry no project context and share almost nothing between spawns, so a spawn-per-task design neither reuses context nor saves on it. A saving claim must not count them as a cache win.
3. **Fork subagents already match a faber-cache fork's cache behaviour** (about 98%) inside one session. A faber-cache fork is still needed to start a task in a new session or process, after the parent session ended, or from a prepared base the developer did not build in the current conversation; it should not be sold as better than a fork subagent for work that stays in one session.
4. **`excludeDynamicSystemPromptSections` shifts about 1K between write and read and leaves the total unchanged;** report it as a cross-folder sharing setting, not as a saving per session.
5. Open: the `CLAUDE.md` size where a shared base starts to pay, the cache lifetime of a parent with forks (5 minutes versus 1 hour), whether `CLAUDE_CODE_FORK_SUBAGENT` is available outside this version, and whether parallel named subagents share a prefix after one warm spawn (and for how long), were not measured.
