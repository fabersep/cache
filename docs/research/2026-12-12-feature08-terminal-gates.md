---
id: project.faber-cache.research.feature08-terminal-gates
type: research
status: draft
last_updated: 2026-12-12
---

# Claude Code: the terminal research gates of feature 08 (2026-12-12)

> **Purpose:** answers to feature 08 research gates `R-01` (does the status line input report the current context) and `R-02` (does the first request after `/clear`, and after `/compact`, in a `faber-cache open` session read the packet from cache). One run each, stopped once the first result answered the question.

## 0. Setup

- Claude Code `2.1.345`, macOS, model `haiku` (`claude-haiku-5-5`), effort `low`, claude.ai subscription login.
- The session was the command `faber-cache open --print` gives for this repository: `claude --model haiku --append-system-prompt-file <packet> --settings <claudeMdExcludes for the packet's auto-loaded files>`, plus `--effort low` and a `statusLine` command in the same per-run settings. The status line command appended its stdin JSON to a log. The packet was this repository's terminal packet (35.4 KB, about 13.6K tokens).
- Started from a clean environment (only `HOME`, `USER`, `PATH`, `TERM`), driven by `expect` in a terminal.
- **S1:** one session: prompt `one`, prompt `two`, `/compact`, prompt `three`, `/clear`, prompt `four`.
- **Controls:** **C1**, **C3**: a new launch of the same command with one prompt; **C2**: the same command without `--append-system-prompt-file`, one prompt.
- Usage numbers come from the status line input; the session files were read by the measurer only to check them and to see where the packet sits in the request.

## 1. R-01: does the status line input report the current context?

**Answer: yes.** `context_window.current_usage` is the last main-thread request's usage, so `input_tokens + cache_creation_input_tokens + cache_read_input_tokens` is the session's current context.

| Moment (S1) | `current_usage`: input / write / read | Sum | `total_input_tokens` | `used_percentage` |
| :--- | ---: | ---: | ---: | ---: |
| Before the first request | absent | — | 0 | null |
| After `one` | 2 / 42,421 / 0 | 42,423 | 42,423 | 4 |
| After `two` | 2 / 11,747 / 30,712 | 42,461 | 42,461 | 4 |
| After `/compact` | 0 / 0 / 0 | 0 | 0 | 0 |
| After `three` | 2 / 14,308 / 29,207 | 43,517 | 43,517 | 4 |
| After `/clear` (new session ID) | absent | — | 0 | null |
| After `four` | 2 / 13,337 / 29,207 | 42,546 | 42,546 | 4 |

1. The values matched the session file's usage for the same requests.
2. `total_input_tokens` equalled the sum in every update, so in this version it is the last request's size, not a running total. `used_percentage` is that size against `context_window_size` (1,000,000 here).
3. After `/compact` the input reports zeros, and after `/clear` (which starts a new session ID) it reports no `current_usage`, until the next request. Feature 08 `FR-05.4` already says to print nothing when no usage is reported. A zero value should be treated the same way.
4. `prompt_cache` gives session totals (`requests`, `cache_write_tokens`, `hit_ratio`). Its counters were not reset by `/compact`.
5. Updates are debounced (feature 05 `R-07`). Each request here produced one update with its usage.

## 2. R-02: after `/clear` and `/compact`, is the packet read from cache?

**Answer: yes, both.** The first request after `/compact` and after `/clear` read exactly what a new `open` session's first request read (the matched control). Only the messages part (about 13K: the environment block and the reminders) was written again, as in any new session.

| Request | Write | Read | Total |
| :--- | ---: | ---: | ---: |
| S1 first after `/compact` (`three`) | 14,308 | **29,207** | 43,517 |
| S1 first after `/clear` (`four`) | 13,337 | **29,207** | 42,546 |
| C3: new launch, same command (matched control) | 13,280 | **29,219** | 42,501 |
| C2: new launch, no packet | 16,175 | 12,695 | 28,872 |

1. **Where the packet sits:** the request's system prompt has three blocks. The packet is at the end of the third block, and there is a 1-hour cache breakpoint on that block. The breakpoints were `system[1]` (global scope), `system[2]` and the first message. The messages (environment, reminders, prompt) come after it.
2. **Why the read holds the packet:** with the packet a request is about 42.5K, and without it about 28.9K, so the packet is about 13.6K. After `/clear` the request wrote only 13,337, about the size of the messages part alone. If the packet had been written again, the write would have been the packet plus the messages, about 27K. The read of 29,207 is the tools and the whole system prompt, packet included.
3. **`/compact`:** the compacted request keeps the same system prompt and puts the summary and the previous answer in front of the environment message. It wrote 971 more than after `/clear` (the summary), and its read was the same.
4. The compaction request itself was not counted. It does not appear in the status line, and its cost is the session's full context once.

## 3. Seen on the way, not isolated

1. **C1**, a new launch of the same command about one minute after S1, read **0** and wrote 42,498. C3, a few minutes later, read 29,219. The cause was not isolated (one run). The feature 05 release gate 1 result (a second session reads the packet) still holds, as C3 and the post-`/clear` request show.
2. Within S1, the second request (`two`) read only 30,712 of the 42,421 the first one wrote. The messages part was written again on the second request (the request's thread `create` followed by `continue`). This does not touch the packet, which is in the system prompt.

## 4. What this changes

1. Feature 08 `FR-05.4` (terminal status line) can be built on `context_window.current_usage`. Print nothing when it is absent or sums to zero.
2. Feature 08 §2.3 holds for the terminal: after `/clear` or `/compact` in an `open` session, the packet costs a cache read, not a rewrite. Moving on there costs only the messages part (about 13K here) and the summary.
