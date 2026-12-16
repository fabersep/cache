---
id: project.faber-cache.research.terminal-base-first-resume
type: research
status: draft
last_updated: 2026-12-16
---

# Claude Code CLI: why the first resume of a terminal base misses about 11K (2026-12-16)

> **Question:** A terminal base (feature 11) is built with one headless request. Why does the first request that resumes it (a keep-warm ping or a fork) read only the tools and system prompt, and write the message part (about 11K tokens) again?
> **Answer:**
> 1. **Claude Code sends the base's context message in two forms.** After the first user message, Claude Code adds a `system`-role message to `messages`: the environment block, the skills list and other session context (about 11.5K tokens here). On the build's only request that message is the last one and carries the cache breakpoint, so it goes out as a **list with one text block** (with `cache_control`). On every later request it is history and goes out as a **plain string** with the same text. The two forms do not share a cache entry, so the build's entry for the message part is never read; only the tools and system prompt entry (before it) is.
> 2. **Once a resumed request has written the string form, every later resume reads the whole base.** The same holds for the following exchanges: a list block that only lost its `cache_control` still matches, a list turned into a string does not.
> 3. **Fixed on our side:** `faber-cache` now sends one warm-up resume of the new base right after the build, under the build's lock (feature 11 `FR-01.3`). The miss is paid once at build time instead of by the first ping and by every fork that starts before one resumed request has finished. Measured after the fix: the first fork read the whole base and wrote 766 tokens.
> 4. The build's own message-part write (about 11.5K) is still never read. Removing it needs a change in Claude Code (one form for that message); not in our hands.

## 1. Setup

One scratch Git project with a 22 KB packet of word salad as the appended system prompt file and the project's entry file excluded through `--settings` (as `sharedArgs` does), Claude Code `2.1.348`, `claude-haiku-5-5`. To see the request bodies, Claude Code ran with `ANTHROPIC_BASE_URL` set to a small local proxy that saved each `/v1/messages` body and forwarded it to the API unchanged. Usage is the first request of each call, from the stream-json output. One run per cell.

## 2. Before the fix: build, then two headless resumes

| Step | Command | Input | Cache write (1h) | Cache read |
| :--- | :--- | ---: | ---: | ---: |
| 1 | Build (`claude -p`, one message) | 2 | 41,931 | 0 |
| 2 | Resume 1 (`claude -p --resume <base>`) | 2 | **12,139** | **30,368** |
| 3 | Resume 2 (`claude -p --resume <base>`) | 2 | 800 | 41,953 |

The same shape as the real-use run of 2026-12-15 on another project (build wrote 40,766; the first ping and the first two forks read 29,540 and wrote 11.9K to 15.7K; later forks read 40,788) and as the 2026-12-14 notes ([cli-keep-warm-and-fork-gates](2026-12-14-cli-keep-warm-and-fork-gates.md) §7, §8).

## 3. What differs between the build and the first resume

Comparing the saved bodies of steps 1 and 2:

- `tools` (16) and `system` (3 blocks, breakpoints on the last two) are identical. Resume 1's read of 30,368 is this part.
- `messages[0]` (user: three `<system-reminder>` context blocks and the build message) is identical.
- `messages[1]` (`role: "system"`: the environment block, skills list and the rest of the session context, 32,483 characters) has **the same text** in both, but:
  - build: `content: [{ type: "text", text: …, cache_control: { type: "ephemeral", ttl: "1h" } }]` (it is the last message and holds the breakpoint);
  - resume 1: `content: "…"` (a plain string; the breakpoints are now on the assistant reply and on the new trailing `system` message).
- `messages[0]` and `messages[1]` together are about 45K characters, about 11.5K tokens: the size of the miss.

Resume 2 confirms the rule. Its body carries resume 1's history: resume 1's assistant reply is still a list block, now without `cache_control`, and resume 1's trailing `system` message is now a string. Resume 2 read up to the end of that assistant reply (41,953) and wrote only what followed it (800), so removing `cache_control` keeps the match, and turning a list into a string breaks it.

Not caused by print mode against interactive mode, MCP or deferred-tool reminders, or the date line: every one of those parts was identical in the two bodies. It does explain why "a base's own first request is not fully reused" (master PRD `GAP-01`, feature 11 `R-01`, `R-03`) in every Claude Code session, not only in `faber-cache`: the first request's trailing context message changes form once it is history.

## 4. After the fix: build, warm-up resume, then a fork

The built `faber-cache keep-warm` on a fresh key (so `buildTerminalBase` ran with the new warm-up), then the fork command `faber-cache open --print` gives for the warm key, run headless with one short message.

| Step | Record | Input | Cache write (1h) | Cache read |
| :--- | :--- | ---: | ---: | ---: |
| 1 | `build` | 2 | 43,021 | 0 |
| 2 | `warmup` (`claude -p --resume <base>`) | 2 | 12,398 | 30,891 |
| 3 | Fork (`--resume <base> --fork-session`) | 2 | **766** | **43,042** |

The first fork reads the whole base. The warm-up costs what the first ping or fork paid before (about 12K written once per base) and no more; it saves the repeat of that write by every fork that started before one resumed request had finished (two such forks in the 2026-12-15 run), and it makes the first fork's read a valid health reference.

## 5. Not measured

- An interactive fork after the warm-up was not run here (a headless fork was); the 2026-12-15 real-use data already shows that interactive forks after a headless ping read the whole base.
- Whether a later Claude Code version sends that message in one form; recheck on each version (the warm-up then only costs one short exchange).
