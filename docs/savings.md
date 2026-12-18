# What FaberSEP Cache saves

> The numbers behind the [README](../README.md), how they were found, and when the tool does not pay. Prices are Claude Opus 5.5 list prices per million tokens: input $4, cache read $0.20 (0.05x), one-hour cache write $8 (2x), output $20. These estimates assume a one-hour cache. Subscription usage limits and bills may differ.

## Where the saving comes from

When each session loads the same documents after a different first message, the prefixes diverge before those documents. In the measured setup, each fresh load writes them at twice the input price.

A base holds the project context once. A **fork** of the base starts with the base's history, which the cache already holds, so it reads the whole start at 0.05x and writes only its own new part.

| One session start (50K context: 20K app head, 30K project) | Cost |
| :--- | ---: |
| Fresh session | $0.244 |
| Fork of a warm base | $0.030 |
| Keep-warm ping (2 requests that read the base) | $0.026 |

These are the cost model's figures. **Recorded forks against modeled fresh starts** ([benchmark](benchmark.md)) — on the working day of 2026-12-17 a terminal fork's start cost $0.04 against $0.38 for the same start fresh (88%), a desktop fork's $0.04 against $0.35 (90%). Earlier days and the scripted terminal check (Haiku runs, priced at Opus rates) gave 87 to 90% as well.

## Session starts in a day

One developer's day with a desktop base: the base loaded once ($0.41), keep-warm on for 8 hours ($0.04 a ping after each quiet 50 minutes), and one fork per session ($0.04), against the same number of fresh sessions ($0.35 each). The start costs are the medians measured on 2026-12-17; the sessions are spread evenly over the day. The script is [`bench/figures/savings-chart.mjs`](../bench/figures/savings-chart.mjs).

<p align="center">
  <img src="assets/savings-one-developer.svg" alt="One developer's day of session starts with a base, against fresh sessions: 2 sessions -16%, 3 sessions 15%, 5 sessions 54%, 10 sessions 77%, 20 sessions 83%, 30 sessions 85%; limit 89%." width="820">
</p>

| Sessions a day | Pings | Fresh sessions | Base + forks | Saving |
| ---: | ---: | ---: | ---: | ---: |
| 2 | 8 | $0.70 | $0.81 | **-16% (loss)** |
| 3 | 9 | $1.05 | $0.89 | 15% |
| 5 | 5 | $1.75 | $0.81 | 54% |
| 10 | 0 | $3.50 | $0.81 | 77% |
| 20 | 0 | $7.00 | $1.21 | 83% |
| 30 | 0 | $10.50 | $1.61 | 85% |

- **It pays from 3 sessions a day** with keep-warm on all day. With 2 sessions the pings cost more than they save.
- **Without keep-warm**, when the sessions fall within the hour after the base or after each other's forks, the base pays from the 2nd session.
- The limit is 89%: a fork's start costs about a ninth of a fresh session's.
- **The saving grows with the project context.** Each 10K tokens of project files costs about $0.08 to write in a fresh session and about $0.002 to read in a fork. The figures above come from a 40K to 68K base. With 5K of project context a start saves about 55% instead of about 90%, because the fork's own part (about 3K written) and the app's start stay the same. Load what agents need, not everything: large files are also read on every request of a session.

## Team projections

These are illustrative list-price estimates for session starts alone. Each developer uses one desktop base per day, a one-hour cache, eight hours of keep-warm and 21 working days a month. The calculation scales one project’s rounded costs from 17 December across independent users. It assumes the same context and evenly spaced starts. Actual bills depend on plans, workload and rebuilds.

| Team | Sessions a day each | Saved a month | Saved a year |
| :--- | ---: | ---: | ---: |
| 1 developer | 10 | $56 | $678 |
| 1 developer | 20 | $122 | $1,459 |
| 10 developers | 20 | $1,216 | $14.6K |
| 20 developers | 30 | $3,734 | $44.8K |

## One real working day

One desktop base on Opus 5.5 and 15 forks of it, one per task, over a working day ([details](research/2026-12-12-desktop-working-day.md)):

- **Every fork read the whole base from cache** (65K to 69K tokens, 91 to 96% of its first request). None missed, including one opened 48 minutes after keep-warm stopped.
- **Starts:** $1.81 with the base (opening it $0.66, 4 pings and the stop $0.16, 15 forks' first requests $0.98) against **$6.54** for 15 fresh sessions: **72% less**.
- **Keep-warm:** 2 of the 4 pings prevented an expiry (gaps of 95 and 62 minutes between forks); each expiry would have cost about $0.37 to write the base again.

The whole day cost $46.93. Most of it is the work itself: every request sends the session's whole conversation again (read from cache at 0.05x), and that is the same with or without a base. So the starts' saving is a small share of the whole bill; what the base also changes is how you can work.

## Short forks instead of one long session

Without a base, a fresh session is expensive, so people tend to keep one session open all day. Its context grows, and **every request pays for all of it again**:

- At 100K of context each request reads about $0.02 just to re-send the conversation; at 300K, $0.06.
- After an idle hour the whole context is written again at 2x: about $2.40 for 300K.
- Compaction keeps it under the limit but loses detail on every summary.

With a base, a new task is a cheap new fork, so sessions stay short. On the real day, the same 15 tasks as **one session that compacts** would have cost:

| Way of working | Day's cost | The base + forks day saved |
| :--- | ---: | ---: |
| **Base + 15 forks (what happened)** | **$46.93** | |
| One session, compacted at 200K | $57.18 | 18% |
| One session, compacted at 400K | $71.76 | 35% |

**Modeled from more days** ([benchmark](benchmark.md)): against one session that compacts at 500K, the day with base and forks cost 23 to 34% less on every day with 4 or more forks; against compaction at 200K, 12 to 24%.

**Move on at the session's hand-off point.** When one task keeps going, a short summary and a new fork are cheaper than carrying the context ([session length](research/2026-12-12-session-length.md)). The point is computed for each session from its start, its growth per request and its model's prices: on Opus 5.5 at 10K a request about 165K for a 50K base. On the real day, 8 forks went past 150K; the two longest (268K and 298K) were 36% of the day's cost, and moving on at 150K would have saved about $3.50. Two real hand-offs on 2026-12-17 each paid back after about 12 requests ([benchmark](benchmark.md#hand-off-measured-after-the-fact)). `/faber-handoff` and `/faber-continue` do this in two steps.

## Headless tasks (terminal)

Measured 2026-12-17 against plain `claude -p` sessions that load the project themselves ([benchmark](benchmark.md#headless-task-check-fr-05)): the system-prompt route (`--route system-prompt`) saved 7 to 11% after 10 tasks that need the project docs and nothing on tasks that do not; the fork route in default-prompt mode saved 64% and 30 to 35%, and is now the default of `faber-cache run` (feature 05 `FR-11`). The earlier figure of 63 to 72% (2026-11-29) gave the plain sessions the whole packet in front of each task and is superseded.

## When it does not pay

- **One or two sessions a day with keep-warm on all day.** Turn keep-warm off, or start the base only on busy days.
- **A tiny project context.** With a few hundred tokens of project files there is little to save.
- **Switching models.** Each model has its own cache; a fork on another model writes the whole base again.
- **Antigravity (`agy`) and Codex.** An Antigravity fork starts cold, and a Codex fork reads only Codex's own fixed start; neither reads the project context from cache.

## How the numbers were found

- The cost model uses request shapes measured in the desktop app and the CLI ([research ledger](research/README.md)): what a fork, a ping and a stop read and write.
- The real day was calculated from Claude Code's own session files: per session only its own requests, each request once; no message text. The fresh-session and long-session figures are counterfactuals built from that day's request sizes, not separate runs.
- `faber-cache stats --today` counts interactive terminal opens and estimates savings for desktop and headless work; `faber-cache stats --card` makes an anonymous card you can share.
