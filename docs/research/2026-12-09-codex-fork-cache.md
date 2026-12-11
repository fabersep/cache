---
id: project.faber-cache.research.codex-fork-cache
type: research
status: draft
last_updated: 2026-12-09
---

# Codex CLI: does a fork read the base from the prompt cache? (2026-12-09)

> **Purpose:** answers [feature 01](../features/01-shared-base-sessions/prd.md) `OQ-06` (and informs `FR-07.4`): is there a non-interactive Codex fork, does it report cached tokens, and does it, or a plain fresh run, read a large shared prefix from OpenAI's cache?

**Verdict: no saving was observed, either way.** Fork and fresh runs cached the same fixed prefix (Codex's own tools and instructions, 13,056 tokens) and none of them cached the ~26K-token project packet, not even a fork started right after the base. On this model, at this size, `faber-cache` has nothing to save on Codex, so a Codex adapter is not worth building yet.

## 1. Setup

| Item | Value |
| :--- | :--- |
| CLI | `codex-cli 0.173.0` (macOS) |
| Model / effort / sandbox | `gpt-6-luna`, `model_reasoning_effort=low`, read-only |
| Packet | 75,301 bytes of this repository's docs (architecture, design review, master PRD, feature 01 PRD and acceptance criteria) behind one line: "Context packet. Read it; do not use tools. Reply with only the word OK." Request size is 39,434 input tokens, of which about 26K is the packet |
| Working folder | an empty folder outside any git repository (`--skip-git-repo-check`) |

Commands (the packet is read from stdin with `-`):

```bash
# base and fresh controls
codex exec --json --skip-git-repo-check -m gpt-6-luna -c model_reasoning_effort=low -s read-only - < packet.txt
# fork (options go BEFORE the session id; `fork` has no -s flag, so the sandbox is set with -c)
codex exec fork --json --skip-git-repo-check -m gpt-6-luna -c model_reasoning_effort=low -c sandbox_mode=read-only <BASE_SESSION_ID> "Reply with only the word DONE."
```

## 2. Results

Token counts come from the `turn.completed` event of `--json`, and the same numbers are in the session file (`token_count`, `last_token_usage`). `cache_write_input_tokens` was 0 in every run (OpenAI reports no cache-write count).

| # | Run | When | Input | Cached input | Cached share |
| :-- | :--- | :--- | ---: | ---: | ---: |
| 1 | Base (fresh) | t+0 | 39,434 | 13,056 | 33% |
| 2 | Fork of base | t+8 s | 39,452 | 13,056 | 33% |
| 3 | Fork of base | t+5 min 30 s | 39,452 | 13,056 | 33% |
| 4 | Control: fresh, same packet | t+25 s | 39,434 | 8,192 | 21% |
| 5 | Control: fresh, same packet | t+30 s | 39,434 | 13,056 | 33% |
| 6 | Control: fresh, same packet | t+6 min | 39,434 | 13,056 | 33% |

Notes:

- A fork's `--json` `turn.completed` reports the base's usage plus its own (78,886 input = 39,434 + 39,452). The fork's own first request is `last_token_usage` in its session file (rows 2 and 3 above). A tool that reads usage from a fork must take that field, not the event.
- The fork adds only about 18 tokens over the base (the new prompt), so it re-sends the whole base history; the request is not shortened.
- Cache hits are in blocks (8,192, then 13,056), so run 4 shows the cache can be partly cold even for the fixed prefix.

## 3. What sits before the packet (`R-04`)

The session file shows the order Codex sends: tool definitions, three developer messages (Codex instructions, skills list, multi-agent role), then a user message with the project's `AGENTS.md` and an `<environment_context>` block (working folder, current date, timezone, sandbox profile), then the packet. The cache stopped at 13,056 tokens in the best case, which is consistent with the tool definitions and developer messages (identical in every session) being cached; this boundary is inferred, not proven. Everything from the `AGENTS.md` and environment block onward was not read from cache.

Per-session values before the packet: working folder, date and timezone. A fork keeps the base's copy, so in a fork these do not differ from the base; across fresh runs they differ only when the folder or day changes. Neither explains the miss here, because the fresh controls ran from the same folder within seconds. The cause of the miss is not known.

## 4. Limits of this measurement

- One model (`gpt-6-luna`), one packet size (about 26K), one 5-minute delay, one account; three fresh and two fork runs. OpenAI documents automatic caching only from 1,024 tokens, in 128-token steps and with undocumented routing, so a miss can be a routing effect; a larger packet, another model or an explicit `prompt_cache_key` may behave differently.
- Fork support itself is confirmed: `codex exec fork <SESSION_ID> [PROMPT]` runs non-interactively, writes a new session file and reports `cached_input_tokens`.

## 5. Consequences for the spec

- `OQ-06`: close as "fork exists and reports cached tokens; no saving observed on `gpt-6-luna` at about 26K". Reopen only if a measurement shows a hit on the packet.
- `FR-07.4`: keep Codex out of v0.x. If revisited, first repeat with a larger packet and the explicit cache key before writing an adapter.
