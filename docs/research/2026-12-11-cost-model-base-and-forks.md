---
id: project.faber-cache.research.cost-model-base-and-forks
type: research
status: draft
last_updated: 2026-12-11
---

# Cost model: a base with forks against fresh sessions and one long session (2026-12-11)

> **Question:** with a 50K-token base on Claude Opus 5.5, what does a fork, a ping and a working day cost, and from how many sessions a day does a base pay?
> **Answer (model, from measured request shapes):** a fork's first request costs about $0.03 against about $0.24 for a fresh session that loads the same project context, even when the app's shared head is already warm. With keep-warm on all day (worst case, 10 pings), a base pays from **3 sessions a day**; it saves **66% at 10**, **77% at 20**, **83% at 50**, and tends to **88%**. The larger saving is in the working style it allows: many short forks instead of one session that grows to hundreds of thousands of tokens, where every request re-reads the whole context and an idle hour rewrites all of it.

This is a calculation, not a benchmark. The request shapes come from the measurements in this folder (pings, stops, fork writes); the release benchmark (feature 05 and 06 section 8, benchmark input) is what proves the totals.

## 1. How the cache behaves (what the model rests on)

- **An entry is a whole prefix.** The cache stores an entry for the request's prefix up to each breakpoint, not a delta. A base is entry `ABC`; a fork's first request (`ABC` + `D`) reads `ABC` and creates `ABCD`; the fork's next request reads `ABCD` and creates `ABCDE`.
- **Writing bills only the new part.** The fork's first request pays `ABC` at the read price and only `D` at the write price; the base is not written again.
- **A read refreshes only the entry it hits.** Reading `ABCD` does not refresh `ABC`. So a base stays warm through its own requests (and pings) and through **new** forks' first requests, not through work inside an existing fork ([v05-release-gates-desktop §4](2026-12-11-v05-release-gates-desktop.md)).
- **Why a fresh session cannot share project context.** A fresh session's prefix is the app's head (system prompt and tools), then the user's own first message, then whatever files it reads. The first message differs per session, so the files read after it never match another session's prefix: each fresh session writes its project context again, even within the hour. Only the head is shared (about 20K to 30K tokens; 29,444 measured in the desktop app).

## 2. Prices and assumptions

Claude Opus 5.5 list prices per million tokens: input $4; cache read $0.20 (0.05x); 1-hour cache write $8 (2x; the desktop app and Claude Code use one-hour entries); output $20. On a claude.ai subscription the same tokens count against usage limits instead of dollars; the ratios hold.

- Base: 50K tokens in total; about 20K of it is the app's shared head (warm if any session ran in the last hour), 30K is project context.
- Fork's first request: reads the base, writes about 2.5K (the app's fork notes and the message; measured 2,450 and 2,562 with a background command running, 489 to 739 without).
- Ping: 2 requests, each reading the base, about 800 written in total (measured). Stop: 1 request, about 400 written.
- Keep-warm worst case: 10 pings in a 9-hour day (one per 50 idle minutes).
- Output and the work after each session's first request are left out: they are the same with or without a base.

## 3. Unit costs

| Item | Calculation | Cost |
| :--- | :--- | ---: |
| Open the base (head warm) | 20K read + 30K write | $0.244 |
| Open the base (cold) | 50K write | $0.40 |
| Fork, before any message | no request | $0 |
| Fork's first request | 50K read + 2.5K write | $0.030 |
| One ping | 2 x 50K read + 800 write | $0.026 |
| Stop | 50K read + 400 write | $0.013 |
| Fresh session loading the same context (head warm) | 20K read + 30K write | $0.244 |
| Fresh session (cold) | 50K write | $0.40 |

One ping costs about 7.5% of writing the base again; ten pings cost less than one cold rewrite.

## 4. A working day

Fresh sessions at $0.244 each (head warm: the case least favourable to the base) against a base with all-day keep-warm (open $0.244 + 10 pings $0.26 + stop $0.013 = $0.517 fixed) plus $0.03 per fork:

| Sessions a day | Fresh sessions | Base + forks | Saving |
| ---: | ---: | ---: | ---: |
| 2 | $0.49 | $0.58 | -18% (loss) |
| 3 | $0.73 | $0.61 | 17% |
| 5 | $1.22 | $0.67 | 45% |
| 10 | $2.44 | $0.82 | 66% |
| 20 | $4.88 | $1.12 | 77% |
| 50 | $12.20 | $2.02 | 83% |
| limit | | | 88% (1 - 0.03 / 0.244) |

- **Break-even with all-day keep-warm:** 0.517 + 0.03 N = 0.244 N, so N = 2.4: from 3 sessions a day.
- **Without keep-warm**, when the sessions fall within the hour after the base (or after each other's forks): the fixed part is only the base, and 2 sessions already save 38%.
- With the cold-head prices ($0.40 a fresh session) every saving is larger.

## 5. One long session against short forks

A session that keeps growing pays its whole context on every request at the read price, and its whole context at the write price after any idle hour:

- **Reads.** Illustration: 200 requests in one session growing from 50K to 500K (average about 275K) read about 55M tokens, about **$11**. The same 200 requests as 20 forks of 10 requests, each growing from 50K to about 95K (average about 72K), read about 14.4M, about **$2.9**, plus 20 first requests ($0.60): about 70% less.
- **The idle-hour rewrite.** A 500K session left for an hour writes 500K again on its next request: about **$4** at once. A fork left for an hour writes only its own tail (3,810 measured), while the base part stays warm through pings.
- **Quality.** Short contexts keep the model on the task; not priced here.

## 6. What to claim, and what still needs a benchmark

Claimable from this model and the measurements: a fork's first request costs about an eighth of a fresh session that loads the same context; with all-day keep-warm a base pays from 3 sessions a day and saves about two thirds at 10. To verify with the benchmark before quoting as measured: the day totals of section 4 on a real project, and the long-session comparison of section 5 on real work (same tasks, one long session against base and forks).
