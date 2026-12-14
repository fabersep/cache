---
id: project.faber-cache.research.antigravity-fork-cache
type: research
status: draft
last_updated: 2026-12-14
---

# Antigravity (`agy` 1.5.30): does a forked session read its warm base from cache? (2026-12-14)

> **Purpose:** check whether Antigravity's newer programmatic session fork (`agy acp` `session/fork`, introduced after the `1.5.20` check in [2026-11-28-engine-cache-facts.md §3b](2026-11-28-engine-cache-facts.md)) reuses the parent conversation's warm prompt cache, and whether the shared-base + fork model used for Claude Code can work on Antigravity CLI or Desktop.

---

## Summary

**Result: no.** Even when the parent session's prompt cache is confirmed warm immediately before and immediately after the fork, the forked session's first request reads **0 tokens from cache** (`0%` hit) and processes the entire inherited context as uncached input. The fork builds its own cache starting on its second turn.

Because every fork pays full uncached input cost for the whole base context on turn 1, branching a warm base into multiple parallel tasks does not save tokens on Antigravity.

---

## 1. Setup

- **Engine:** `agy 1.5.30` via `agy acp --stdio --sandbox`
- **Model:** `gemini-4-hydrogen-low` (lowest-cost tier)
- **Prompt:** a deterministic ~5K-token reference block inside a ~23K–25K-token total prompt (well above Gemini's 4,096-token implicit caching threshold)
- **Measurement:** token counts (`inputTokens`, `cachedReadTokens`, `cachedWriteTokens`, `outputTokens`) read directly from ACP `session/prompt` responses and cross-checked against each session's `transcript.jsonl` (`input_tokens`, `cache_read_tokens`, `output_tokens`)

---

## 2. Run 1 (initial run — forked before base warmed)

In the first run, the base was forked after turn 2 before verifying a cache hit on the base itself:

| Request | Uncached input | Cache read | Cache write | Read share |
| :--- | ---: | ---: | ---: | ---: |
| Base turn 1 (cold) | 24,571 | 0 | 0 | 0% |
| Base turn 2 (+4 s) | 25,831 | 0 | 0 | 0% |
| Fork turn 1 (+3 s, forked after turn 2) | 26,208 | 0 | 0 | 0% |
| Base turn 3 (+4 s, control) | 2,430 | 23,782 | 0 | 90.7% |

Because base turn 2 was still `0` cache read (implicit cache warm-up latency), run 1 did not separate fork misses from base warm-up timing. Run 2 removed that confound by waiting for a confirmed warm hit on the base before forking.

---

## 3. Run 2 (confound-free — forked after base confirmed warm)

In run 2, turns were spaced by 3 seconds until the base reported a warm cache read (`> 10,000` tokens), then `session/fork` was called, followed by two turns on the fork and a final control turn on the base:

| Request | Uncached input | Cache read | Cache write | Read share |
| :--- | ---: | ---: | ---: | ---: |
| Base turn 1 (cold) | 23,066 | 0 | 0 | 0% |
| Base turn 2 | 24,322 | 0 | 0 | 0% |
| **Base turn 3 (confirmed warm)** | 2,425 | **22,273** | 0 | **90.2%** |
| **Fork turn 1** (forked from warm base) | **25,081** | **0** | 0 | **0%** |
| Fork turn 2 (fork's own second turn) | 2,429 | 23,032 | 0 | 90.5% |
| **Base control** (immediately after fork) | 2,424 | **22,649** | 0 | **90.3%** |

Findings:

1. **The base was warm before and after the fork.** Base turn 3 read `22,273` tokens (`90.2%`) from cache, and the base control turn immediately after the fork still read `22,649` tokens (`90.3%`).
2. **The fork started completely cold.** Fork turn 1 read `0` tokens from cache and paid full uncached input for all `25,081` tokens.
3. **The fork cached itself on its own second turn.** Fork turn 2 read `23,032` tokens (`90.5%`), confirming implicit caching works within the forked conversation once it warms its own entry.

---

## 4. Why forks miss the parent's cache

1. **Per-conversation metadata in the system prompt:** Antigravity injects a `<user_information>` block containing `Conversation ID` and `Artifact Directory Path` into the system prompt before the first user message. A forked session receives a new conversation ID and artifact path, altering the prefix before any conversation history begins.
2. **Conversation-scoped caching:** Earlier tests on `agy 1.5.20` ([2026-11-28-engine-cache-facts.md §3b](2026-11-28-engine-cache-facts.md)) placed ~20K identical tokens *before* `<user_information>` (via workspace rules) and still observed `0%` cache read across separate conversations, while resuming the same conversation read `89%` from cache. Cache reuse therefore follows the conversation ID rather than sharing prefixes across forked or separate conversations.

---

## 5. Desktop app note

Antigravity Desktop runs the same language server and injects the same `<user_information>` block (`Conversation ID` and artifact directory path) into the system prompt, so a Desktop UI fork is expected to start cold in the same way.

- Existing Desktop transcripts on the test machine (160 conversations) contained no prior forked pairs to inspect passively.
- Direct measurement of a manual Desktop UI **Fork** click remains open; it can be verified at any time by forking a warm Desktop conversation, sending one short message, and checking `cache_read_tokens` in the forked session's `transcript.jsonl`.

---

## 6. Consequence for FaberSEP Cache

- On Claude Code (CLI and Desktop), branching one warm base into tasks A, B, C and D lets every fork read ~95–100% of the base from cache.
- On Antigravity, each fork pays 100% uncached input cost for the entire inherited base on turn 1 (Gemini implicit caching has no separate cache-write surcharge, `cachedWriteTokens: 0`, but gives no cache-read discount on a miss).
- Antigravity support for cache savings therefore remains unsupported until Antigravity provides cross-conversation or fork-inherited prompt caching.
