---
id: project.faber-cache.benchmark
type: research
status: draft
last_updated: 2026-12-18
---

# Savings benchmark

> **What this page is:** the measured answer to the two claims FaberSEP Cache makes to a Claude Code user: (1) a new session starts much cheaper as a fork of a warm base than as a fresh session, and (2) a working day costs less in total, because cheap starts let you move to a new session at about 150K to 200K of context instead of letting one session grow. Spec: [feature 12](features/12-savings-benchmark/prd.md). Scripts and raw results: [`bench/`](../bench/README.md).

Every dollar figure is priced at **Claude Opus 5.5 list prices** (input $4, one-hour cache write $8, cache read $0.20, output $20 per million tokens) from each request's own token counts, whatever model ran it. Scripted runs use Haiku 5.5 for their own cost; their token counts carry over to other models, their dollar figures here are Opus-priced and labelled.

## Status

| Benchmark | State | Result |
| :--- | :--- | :--- |
| Start benchmark, terminal (`FR-02.1`) | Working day run (2026-12-17); scripted check run (2026-12-17) | Working day: every fork read 100% of its base, one after a keep-warm ping; median start saving 88%; the day's base paid back at its 2nd fork |
| Start benchmark, desktop (`FR-02.2`) | Working day run (2026-12-17) | Every fork read 100% of its base; median start saving 90%; base paid back at fork 2 |
| Day benchmark (`FR-03`) | Working day run (2026-12-17) | 31% below one session compacting at 500K (terminal 28%, desktop 33%); earlier days 23% to 34% |
| Hand-off check (`FR-08`) | Scripted run (2026-12-18), one run | `SC-08` not met: after a hand-off at 164K, 20 detail questions cost $1.22 in total against $0.89 staying and $0.98 after `/compact`; the summary lost file details, so the hand-off arm made 34 requests instead of 20 |
| Hand-off, after the fact (`FR-09` model) | Two real hand-offs (2026-12-17) | Each cost about $0.25 and paid back after about 12 requests in the model; net $1.26 and $0.36 |
| Gap check (`FR-04`) | Run (2026-12-17) | Keep-warm off: forks at 10 and 55 minutes read 100% of the base, the 65-minute fork read 22% and wrote the base again (miss). Keep-warm on: every fork read 100%; each ping wrote 0.3K to 1.0K |
| Headless task check (`FR-05`) | Run (2026-12-17) | Default route: 7 to 11% saved at 10 tasks that need the project docs, none on tasks that do not; fork route: 64% and 30 to 35% |

The README's "What it saves" table and chart are drawn from the 2026-12-17 working day: the day is complete and meets every `P0` target (feature 12 §2.3). The chart and the [team projections](savings.md#team-projections) apply that day's median start costs to a day of 2 to 30 sessions ([`bench/figures/savings-chart.mjs`](../bench/figures/savings-chart.mjs)).

## Method

### The start: a fork against a fresh session (`FR-01`)

For every fork, its **first request** is compared with the same start as a fresh Claude Code session in the same project and model. Only the input side counts (fresh input, cache write, cache read); the reply is the same either way, so its output tokens are shown next to the figures but not in the saving.

- **Conservative fresh start (the headline):** the engine's head (system prompt and tools) read from cache, as a fresh session reads it when another session ran in the last hour; the **project context** written at the one-hour price; the fork's own new part as the fork paid for it. This is the case least favourable to the base.
- **Project context** is the base's size after the turn that loaded the packet (desktop: the base's recorded skill-turn size; terminal: the build request), less the head. What only a base carries (the skill's own turns, the warm-up, pings, the stop) is not in it.
- **Head:** measured from one real fresh session per surface on the day (`FR-06`), never assumed for a complete day.
- **Whole prefix written:** the simpler figure of the 2026-12-15 check (the fork's whole first-request prefix written) is shown next to it, labelled; the README uses the conservative one.
- **Base read share** (`SC-01`): the fork's first-request cache read divided by the base's prefix.
- **Pay-back fork** (`SC-04`): per base, the fork of that base, in time order, at which its forks' start savings add up to the base's own costs (build, warm-up, pings, stop). A base with fewer than 3 forks that day (one cut short by a Claude Code update, or one left from another session) is listed and not judged; the total of all bases is shown next to it.
- Left out of the medians, but listed: a fork with no first request, a fork on another model than its base (model switch), a fork whose first request after a Claude Code update wrote the base again (engine update), and a fork whose first step was `/compact` (compacted first).

### The day: base and forks against one long session (`FR-03`)

The day's total is every request of every base and fork, each request once, in the session that sent it (a fork's file can hold its parent's requests under the fork's own ID; those are dropped by message ID).

The comparison is **a model built from the day's measured request sizes, not a second run**: the forks' own requests in time order as one session that started fresh once with the project context, each request reading the session's context so far and writing its own new part. Two variants: it compacts when it reaches 500K, or 200K. A compaction is one request that reads the whole context and writes a 5K summary as output; the next context is the head, the project context and a 50K summary, written again. An idle gap of over an hour between two requests makes the next one write the whole context again. A third baseline is every fork as a fresh session.

Forks that went past 200K are listed with their cost above 150K and the estimated cost had they been handed off at 150K (a 5K summary, then a new fork of the base).

## Gap check (`FR-04`)

Run 2026-12-17 on Haiku, Claude Code 2.1.348, faber-cache 0.10.0 ([result](../bench/results/2026-12-17-gap-check.json), [how](../bench/README.md#gap-check-gap-checkmjs)). Two terminal bases of about 53.1K tokens, built and warmed up as `open` does, in throwaway projects; each gap is counted from the base's last read (the previous fork's first request, or a ping). The two series ran at the same time; no engine update during the run.

| Series | Fork | Minutes since last read | Read | Write | Base read | Miss |
| :--- | :--- | ---: | ---: | ---: | ---: | :--- |
| Keep-warm off | after 10 min | 10 | 53,126 | 1,542 | 100% | no |
| Keep-warm off | after 55 min | 55 | 53,392 | 1,276 | 100% | no |
| Keep-warm off | after 65 min | 65 | 11,522 | 43,186 | 22% | **yes** |
| Keep-warm on | after 10 min | 10 | 53,119 | 1,542 | 100% | no |
| Keep-warm on | after 55 min (ping at 50) | 4.9 | 53,388 | 1,542 | 100% | no |
| Keep-warm on | after 65 min (ping at 50) | 14.9 | 54,429 | 810 | 100% | no |

The two pings (the watcher's own headless resume, sent 50 minutes after the last read) read 53,369 and 54,410 and wrote 1,038 and 266.

- **Lifetime:** a fork 55 minutes after the last read still reads the whole base with nothing keeping it warm; a fork 65 minutes after it reads only the engine's shared head (11.5K) and writes the rest of the base again (43.2K, about $0.35 at Opus 5.5 list prices against about $0.02 for a warm fork). The one-hour lifetime counted from the last read holds.
- **Keep-warm:** a ping 50 minutes after the last read keeps the base warm; the fork 65 minutes after the previous fork read 100%. One ping costs less than a tenth of the write it saves.

This answers feature 01 `FR-11` for the terminal base mode and the cache-lifetime half of feature 11 `R-02`.

## Headless task check (`FR-05`)

Runs of 2026-12-17: Claude Code 2.1.348, FaberSEP Cache 0.9.2, Haiku 5.5, ten tasks per arm, one after another, each arm first once ([raw](../bench/results/)). Plain arm: a fresh `claude -p` in a throwaway copy of this repository, loading `CLAUDE.md` / `AGENTS.md` itself. Cache arm: `faber-cache run` once per task, packet `AGENTS.md`, `CLAUDE.md`, master PRD and architecture (about 9K tokens). Opus-priced from each session's own tokens; no session passed 100K.

Two task sets: **simple** (each task reads one source file; the PRD and architecture are not needed) and **context** (each task needs the PRD or the architecture, which a plain session reads with its tools).

| Tasks | Cache route | Saved after 1 task | after 3 | after 10 | Break-even |
| :--- | :--- | ---: | ---: | ---: | ---: |
| simple | system-prompt (default in 0.9.2) | −65% / −85% | −28% / −40% | **−4% / −8%** | never in 10 |
| context | system-prompt (default in 0.9.2) | −45% / −38% | −13% / −3% | **7% / 11%** | 7 tasks |
| simple | fork (`--route fork --mode default`; default now) | −144% / −85% | −22% / 9% | **30% / 35%** | 3 to 5 tasks |
| context | fork (`--route fork --mode default`; default now) | −93% / −53% | 25% / 31% | **64% / 64%** | 2 to 3 tasks |

(cache-first run / plain-first run.)

**Why the system-prompt route saves little.** Both arms write about 9K tokens per task again: the session context Claude Code puts in the messages of every new session (environment, skills list, hook text) and the task's own work. The system-prompt route starts a new session per task, so it reads only the packet (in the system prompt) from cache; that saves what a plain session would load again, which in this repository is a small entry file, plus the docs when a task needs them. The fork route resumes one base, so a task also reads that session context from cache (its first request read 95 to 100% of the base in the 2026-11-28 measurement), and the saving grows with every task.

**Not a defect, and not removed:** `run` pays on the system-prompt route only when the packet holds what the tasks would otherwise load (a large entry file, or docs the tasks need), after several tasks. The fork route paid in every set here, and it is now the default of `run`; that was decided in its own spec (feature 05 `FR-11`), not in this benchmark (`NG-03`).

## Terminal starts: scripted check (`FR-02.1`, `FR-06`)

`bench/terminal-start.mjs` runs the real `faber-cache open` in a pseudo-terminal, so the forks are real interactive Claude Code sessions, without waiting for a working day: one plain interactive `claude` session first (the measured head, `FR-06`), then 5 forks of one terminal base, one short message each; before fork 4, one keep-warm ping (the watcher's own headless resume). Runs of 2026-12-17 on Haiku 5.5, Claude Code 2.1.348, FaberSEP Cache 0.9.2, in throwaway copies of two projects (this repository, and the project of the 2026-12-15 check).

| | This repository | Other project |
| :--- | ---: | ---: |
| Measured head (fresh interactive session's first-request read) | 12.7K | 10.9K |
| Base prefix; project context | 44.5K; 31.7K | 42.1K; 31.2K |
| Base read share, 5 forks (fork 4 after a ping) | 100% each | 100% each |
| Fork's own first-request write | 2.7K to 3.0K | 2.7K to 3.0K |
| Median start saving, conservative (whole prefix written) | **89%** (92%) | **89%** (92%) |
| Lowest saving | 88% | 88% |
| Base costs: build, warm-up, ping | $0.27, $0.11, $0.01 | $0.25, $0.11, $0.01 |
| Base paid back at | fork 2 | fork 2 |

Against the targets: `SC-01` met (every fork, the first and the one after a ping included, read the whole base), `SC-03` met (89% against 75%), `SC-04` met (fork 2). The 2026-12-15 terminal figure (56%) came from two forks opened before the warm-up fix of feature 11 `FR-01.3`, which read 72% of the base; the forks after a resume that day saved 77 to 78%, and with the measured head (11K to 13K instead of the assumed 20K) the saving is higher still.

A fork after a headless ping read the whole base: the interactive half of feature 11 `R-02` holds (a headless ping keeps an interactive fork's read at the bar, and no part is written again after a ping-only gap).

Fresh sessions in practice: the measured plain terminal sessions wrote 19.3K and 20.4K on their first request; the conservative fresh start prices the base's whole project context (about 31K) as written, because the comparison is the same start with the same context (`FR-01.2`). A plain desktop session that is the first of the hour reads nothing at all (seen on 7 of 10 plain desktop sessions between 2026-12-11 and 2026-12-16; the others read a head of 19.7K to 21.8K, which is what the assumed 20K desktop head stands for).

## Earlier real days (`FR-02.2`, `FR-03`)

`bench/day-report.mjs` on the records of five earlier days ([raw](../bench/results/)), all on Opus 5.5. None is a complete benchmark day (no terminal forks except 2026-12-15, no measured fresh session that day: the desktop head is the assumed 20K), so they do not redraw the README; they show how the targets look on real work.

| Day | Desktop forks; base read | Median start saving | Base paid back at | Day with base and forks | One session at 500K / 200K | Saving against 500K / 200K |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: |
| 2026-12-12 | 15; not recorded¹ | 87% | n/a¹ | $56.32 | $85.23 / $67.88 | **34%** / 17% |
| 2026-12-13 (a) | 3; 100% | 77% | fork 2 | $4.92 | $6.44 / $6.64 | 24% / 26% |
| 2026-12-13 (b) | 3; 100% | 90% | fork 2 | $5.15 | $5.99 / $6.53 | 14% / 21% |
| 2026-12-14 | 5; 100% | 90% | fork 3 | $19.00 | $24.75 / $24.46 | **23%** / 22% |
| 2026-12-15 (desktop) | 4; 100% | 93% | fork 2 | $13.93 | $19.84 / $18.37 | **30%** / 24% |
| 2026-12-15 (terminal) | 4; 72% to 100% | 56% (before the warm-up fix) | fork 4 | $16.28 | $21.03 / $18.47 | **23%** / 12% |

¹ The first plugin version did not record the base's packet turn, so the base's prefix and own costs are missing that day; its day total leaves out about $0.8 of base costs (the [desktop working day](research/2026-12-12-desktop-working-day.md) note).

`SC-05` (at least 20% below one session compacting at 500K) holds on every day with 4 or more forks (23% to 34%); the one day under it had 3 short forks.

## Working day 2026-12-17

One real working day on this repository, Opus 5.5, Claude Code 2.1.348 and 2.1.352, faber-cache 0.10.0 ([report](../bench/results/2026-12-17-day.md), [raw](../bench/results/2026-12-17-day.json)). The project counts across its git worktrees. One fresh session per surface was measured (`FR-06`). This is a different project from the 2026-12-15 check (`OQ-02` said the same project; the owner chose this one).

| ID | Claim | Target | Measured | Result |
| :--- | :--- | :--- | :--- | :--- |
| SC-01 | A fork reads its base | every fork reads at least 95% of its base | 10 of 10 forks; lowest 100% | met |
| SC-02 | A start is much cheaper (desktop) | median saving at least 80% | 90% | met |
| SC-03 | A start is much cheaper (terminal) | median saving at least 75% | 88% | met |
| SC-04 | Each base pays for itself | by its third fork | terminal: fork 2; desktop: fork 2 | met |
| SC-05 | The day costs less | at least 20% below one session compacting at 500K | 31% | met |

| | Terminal | Desktop |
| :--- | ---: | ---: |
| Forks (counted) | 6 (5) | 5 (5) |
| One start: fresh session / fork (median) | $0.38 / $0.04 | $0.35 / $0.04 |
| Head measured from a fresh session | 0K (a fresh terminal session read nothing from cache; two sessions measured) | 28.4K |
| Day with base and forks | $10.23 | $13.10 |
| One session compacting at 500K / 200K | $14.26 / $12.37 | $19.56 / $17.79 |
| Every fork as a fresh session | $10.55 | $14.22 |

- **Three terminal bases that day.** One was left from another session in the morning (1 fork) and one was replaced after 4 minutes because Claude Code updated from 2.1.348 to 2.1.352 (1 fork). They are listed and not judged for `SC-04`. The day's base had 4 forks and paid for itself at its 2nd. All three together paid back at the 6th fork.
- **Against every fork as a fresh session, the day is only 3% (terminal) and 8% (desktop) cheaper.** The base saves on each start, about $0.30 to $0.34, and the start is a small part of a fork's work. The day saves more against one long session (28% and 33%), and that figure is a model.
- **A fresh terminal session read nothing from cache.** Two plain `claude` sessions in the terminal each wrote their whole first request (34.4K and 34.5K). So a terminal fresh start pays the whole prefix as a write. A desktop fresh session read 28.4K of its head.
- A desktop fork of the next day whose first step was `/compact` read 29% of its base. It is outside this day and would be marked `compacted first`.

### What changes when setup is included?

Using the unrounded costs in the [day report data](../bench/results/2026-12-17-day.json), add all base costs to the first-request input costs of the five counted forks on each interface. Compare that sum with the same five modeled fresh starts.

| Starts including setup | With bases | Fresh | Saving |
| :--- | ---: | ---: | ---: |
| Terminal, three bases | $1.56 | $1.88 | 17% |
| Desktop, one base | $0.63 | $1.75 | 64% |

For the whole day, compare the fresh-session totals with the long-session totals at the 500K threshold. Starting fresh for each task alone costs 26.0% less in the terminal and 27.3% less on desktop in the model. Neither simulated session reached that compaction threshold. This workflow effect accounts for much of the 28% and 33% comparison. The incremental comparison with fresh sessions uses a different denominator (3% and 8%).

## Hand-off, measured after the fact

Two real hand-offs on 2026-12-17 in the desktop app: `/faber-handoff` in a fork at about 181K and 184K, then `/faber-continue` in a new fork of the base. Counted from the session files. The comparison is a model: the same follow-up requests in the old session, each carrying the old context (about 110K more), read from cache.

| | Hand-off 1 | Hand-off 2 |
| :--- | ---: | ---: |
| Old session's context at the hand-off | 181K | 184K |
| New fork's first request (read from the base) | 72K (69K) | 72K (69K) |
| Hand-off cost: summary turn + new start | $0.22 + $0.04 | $0.20 + $0.04 |
| Follow-up requests | 67 | 24 |
| Avoided: the extra context read on each follow-up request | $1.46 | $0.54 |
| **Net saving** | **$1.26** | **$0.36** |
| Peak context: with hand-off / in one session | 184K / 293K | 115K / 227K |

- A hand-off pays for itself after about 12 follow-up requests (about $0.02 of extra context per request against about $0.25 once).
- Against `/compact` at the same point (a model: read the whole context, write a 5K summary, write the head, project context and a 50K summary again), the compaction turn alone is about $1.08, and the context after it is about 46K larger than after a hand-off.
- The model assumes the follow-up requests stay the same after a hand-off. The scripted check below measured that they need not: see there.

## Hand-off check (scripted)

One run on Haiku 5.5 (2026-12-18, [`bench/handoff-check.mjs`](../bench/handoff-check.mjs), result [`bench/results/2026-12-18-handoff-check.md`](../bench/results/2026-12-18-handoff-check.md)). A terminal base (44K) in a throwaway copy of this repository, one fork grown to 164K by reading 11 source files for a module guide, then three forks of that session, each given the same 20 follow-up questions about the files read (exported names and imports):

| Arm | Switch | 20 follow-ups | Total | Requests | Peak context |
| :--- | ---: | ---: | ---: | ---: | ---: |
| Stay in the grown session | — | $0.89 | **$0.89** | 20 | 177K |
| `/compact`, then the questions | $0.29 | $0.69 | $0.98 | 20 | 166K |
| `/faber-handoff`, new base fork with `/faber-continue`, then the questions | $0.24 | $0.98 | $1.22 | 34 | 170K |

- **`SC-08` not met.** Staying was cheapest over 20 questions; neither the compact nor the hand-off arm paid back within them.
- The hand-off summary did not keep each file's exported names and imports, so the hand-off arm read files again: 34 requests against 20, and 15K output tokens against 5K. A summary that drops a detail costs it back later. The follow-up questions here ask for exactly such details, which is close to the worst case for a summary.
- Staying is cheap per request because the grown context is read from cache: at Opus prices about $0.04 a question at 170K. The hand-off's gain is the smaller context, which pays back only over many requests that need no detail the summary lost.
- The day report's model, applied to the same hand-off from its records, gives a net saving of $0.59 paid back at request 10, because it assumes the follow-up requests are the same in both sessions. The measured run did not hold that assumption: read the model's figures (above, and in the day report) as an upper bound.
- The compaction request read 137K of the 164K from cache and sent the rest as new input; the first question after it wrote the compacted context again ($0.21).
- Haiku's price step: every stay request was above 100K (20), against 1 for compact and 3 for hand-off.

## Not measured here

- Answer quality (`NG-01`), and engines other than Claude Code (`NG-02`).
- A controlled long task done both ways: the one-long-session figures are a model from real request sizes (`OQ-04`). The after-the-fact hand-off figures are a model too; the scripted hand-off check is one run of one kind of task.
- Compaction's loss of detail, and that one session cannot run tasks in parallel: neither is priced.
- The 2026-11-29 headless A/B in `bench/results/` is **superseded** by the headless check above: its plain arm had the packet glued in front of each task instead of a session that loads the project itself, its tasks used no tools, and the product's routes have changed since.
