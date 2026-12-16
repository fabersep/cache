---
id: feature.savings-benchmark.prd
type: prd
feature: savings-benchmark
status: draft
last_updated: 2026-12-16
---

# Savings Benchmark (Claude Code, terminal and desktop) — Product Requirements Document (PRD)

> **Purpose:** A repeatable benchmark that proves, with measured token counts, the two claims FaberSEP Cache makes to a Claude Code user: **(1) a new session starts much cheaper** as a fork of a warm base than as a fresh session, and **(2) a working day costs less in total**, because cheap starts let the developer move to a new session at about 150K to 200K of context instead of letting one session grow to 400K to 500K. It replaces the headless A/B of 2026-11-29 (`bench/ab.mjs`), whose plain arm, tasks and engine version no longer match the product, and it turns the cost-model figures in the README into measured ones. Verification: [acceptance_criteria.md](acceptance_criteria.md) (`AC-XX`). Facts: [research ledger](../../research/README.md), [desktop working day](../../research/2026-12-12-desktop-working-day.md), [session length](../../research/2026-12-12-session-length.md), [cost model](../../research/2026-12-11-cost-model-base-and-forks.md), [terminal base first resume](../../research/2026-12-16-terminal-base-first-resume.md). Builds on the start saving of [feature 07](../07-usage-stats-card/prd.md) `FR-04.7`, the hand-off of [feature 08](../08-session-handoff/prd.md) and the terminal base of [feature 11](../11-terminal-base-route/prd.md); closes the measurement part of [feature 01](../01-shared-base-sessions/prd.md) `FR-11` for Claude Code.

---

## 1. Capability Scope Matrix

| Capability | Target Release | Priority | Primary User / Caller | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Start benchmark**: a fork's first request against the same start as a fresh session, terminal and desktop | `v1.0` | `P0` | Maintainer, before publishing numbers | `Planned` |
| **Day benchmark**: a real working day's total against the same work as one long session | `v1.0` | `P0` | Maintainer | `Planned` |
| **Gap check**: forks 10, 55 and 65 minutes after the last read of the base, with and without keep-warm (feature 01 `FR-11`, feature 11 `R-02`) | `v1.0` | `P1` | Maintainer | `Planned` |
| **Headless task check**: `faber-cache run` against plain `claude -p` sessions that load the project themselves | `v1.0` | `P1` | Maintainer, runner users | `Planned` |
| **Published report**: `docs/benchmark.md`, raw results, README table and chart from measured numbers | `v1.0` | `P0` | Every reader of the README | `Planned` |

---

## 2. Problem Statement & Value

### 2.1 Problem

- The README's headline curve ("83% at 50 sessions") is a **cost model** built from measured request shapes, not a measurement. Only one point on it (one desktop day, 15 forks, 72%) was measured.
- The only benchmark in the repository (`bench/`, 2026-11-29, Claude Code 2.1.330) measures six one-sentence headless tasks with the packet glued in front of the task. That is not how a developer works, the real competitor (a normal Claude Code session that loads `CLAUDE.md` / `AGENTS.md` itself) is not in it, and terminal `open` and the desktop app are not covered.
- Terminal `open` changed three times since then (fork route, warm-up resume, recovered records, feature 11). Its real-use numbers of 2026-12-15 (first request 62% to 85% cheaper) were taken before the warm-up fix; the desktop numbers of the same day (98% read, 93% cheaper first request) are better but rest on a single day.
- The larger claim, that short sessions are cheaper than one long one, is today a counterfactual from one day's request sizes.

### 2.2 Expected Outcome

A maintainer runs the benchmark, the developer does one normal working day with the tool, and the result is a dated report with every number traced to token counts:

1. **Start:** for terminal and desktop, how much of a fork's first request came from cache and how much cheaper that request was than the same start as a fresh session.
2. **Day:** the day's total with base and forks (hand-off at about 150K to 200K) against the same work as one session that grows to 500K or compacts, plus the base's own costs (build, warm-up, pings).
3. **Gaps:** whether a fork still reads the base 10, 55 and 65 minutes after the last read, with and without keep-warm.

The README's table and chart are then redrawn from these numbers.

### 2.3 Success criteria

The benchmark is a measurement, so a run never fails because the numbers are low; it reports them. These are the **publishing targets**: the README may state the saving as proven only when the run meets them, otherwise it states the measured number with its shortfall.

| ID | Claim | Target |
| :--- | :--- | :--- |
| **SC-01** | A fork reads its base | Every fork after the first resume of its base reads at least 95% of the base's prefix on its first request (desktop measured 98%) |
| **SC-02** | A start is much cheaper (desktop) | Median first-request saving against a fresh session at least 85% (measured 93% on 2026-12-15) |
| **SC-03** | A start is much cheaper (terminal) | Median first-request saving at least 80% after the warm-up fix (measured 84% to 85% after the first ping on 2026-12-15) |
| **SC-04** | The base pays for itself | The base's own costs (build, warm-up, pings, stop) are covered by the start savings by the third fork of the day |
| **SC-05** | The day costs less | The day's total with base and forks is at least 20% lower than the same work as one session that grows to 500K (the 2026-12-12 day gave 18% to 35% against compacting sessions) |
| **SC-06** | Gaps | A fork 55 minutes after the last read reads the base with no ping; a fork 65 minutes after the last read reads it only when keep-warm pinged |

---

## 3. Explicit Non-Goals

- **NG-01:** No answer-quality scoring. Both arms send the model the same project context; the benchmark measures what is read and written, not what the model answers.
- **NG-02:** No Antigravity or Codex arms. Both are measured as not saving (research ledger); they stay out until an adapter exists.
- **NG-03:** No new product behavior. The benchmark reads what `faber-cache` already records and what Claude Code's own session files hold; if a number it needs is not recorded, the gap is reported, not patched here (a product change gets its own spec).
- **NG-04:** No message text, file contents, project names, folder paths, session IDs or account data in published results (`AGENTS.md` rule for this public repository).
- **NG-05:** No multi-model matrix in the first version. Token counts are measured on one model per surface; dollar figures are priced with each model's own list price ratios, which every current Claude model shares.
- **NG-06:** No fixed rehearsal of a developer's day in a script. Interactive sessions in the terminal and the desktop app are driven by the developer; the benchmark collects and prices them.

---

## 4. Functional Requirements

### FR-01: What counts as the "without FaberSEP Cache" start

1. For every fork the benchmark compares its **first request** with the same start as a fresh Claude Code session in the same project and model.
2. The fresh start is priced as: the engine's shared head (system prompt and tools) **read** from cache, as a fresh session reads it when another session ran in the last hour; everything after the head in the fork's first-request prefix **written** at the one-hour cache write price; the fork's own new part as in the fork. This is the case least favourable to the base.
3. The head size per surface comes from a **measured** fresh session (`FR-06`), not from an assumption. The benchmark also reports the second, simpler figure used on 2026-12-15 (whole prefix written) and labels which is which; the README uses the first.
4. Every figure is reported in tokens and in dollars. Dollars use the model's list prices (`data/list-prices.json`), and the headline table uses Claude Opus 5.5 prices, stated next to it.

### FR-02: Start benchmark (terminal and desktop)

1. **Terminal:** the developer opens at least 5 forks with `faber-cache open` on a real project with the current release (warm-up resume included), at least one before and one after a keep-warm ping, on one day.
2. **Desktop:** the developer starts one base with `/faber-cache-base` and at least 5 forks of it in the Claude desktop app on the same project and model, on one day.
3. For each fork the benchmark reports: its first-request prefix size, the share read from cache, its write, its cost, the fresh-start cost (`FR-01`) and the saving.
4. Per surface it reports the median and the lowest saving, the base's own costs (build, warm-up, pings, stop) and the fork number at which the base paid for itself.
5. The first request of each fork comes from what `faber-cache` recorded for it (terminal `open` records, desktop session records); when a record lacks it, from the session's own file in Claude Code's project folder, counting only that session's requests, each request once.

### FR-03: Day benchmark (whole day against one long session)

1. On the day of `FR-02`, the benchmark sums every request of the base and of every fork (only each session's own requests; a fork's copied history is not counted twice).
2. It builds the counterfactual: the same requests, in the same order, as **one session** that started fresh once, with its context growing by the forks' own new parts, under two variants: (a) it grows without compaction up to 500K and then compacts once; (b) it compacts at 200K. Idle gaps longer than one hour make the counterfactual session write its whole context again.
3. It reports the day's total with base and forks, each counterfactual total and the saving against each.
4. It reports separately the forks that went past 200K, what they cost above 150K, and the estimated cost had they been handed off at 150K (summary of about 5K, then a new fork), so the effect of the hand-off rule is visible.
5. The counterfactual is labelled as a model built from measured request sizes, never as a second run.

### FR-04: Gap check (cache lifetime)

1. A scripted run on the cheapest model builds one terminal base and starts headless forks of it at 10, 55 and 65 minutes after the base's last read: one series with keep-warm off, one with keep-warm on.
2. For each fork it reports the share of the base read and the write; a fork that writes the base again is marked as a miss.
3. It records the Claude Code version, since an engine update can drop the cache once (research ledger, 2026-12-09).
4. The answer is written into feature 01 `FR-11` and feature 11 `R-02`.

### FR-05: Headless task check (`faber-cache run`)

1. The plain arm is what a developer or a runner does without the tool: a fresh `claude -p` in the project folder that loads `CLAUDE.md` / `AGENTS.md` itself, with the same model, tools and task.
2. The cache arm runs the same tasks through `faber-cache run` with its default route.
3. Tasks are realistic: each needs the project context and at least one tool call; the run uses 1, 3 and 10 tasks.
4. A random run marker in the context keeps cache from an earlier run from helping either arm; each arm also runs first once.
5. It reports per task and in total: cost, cache read share, and wall time, and the number of tasks at which the cache arm becomes cheaper.
6. It replaces `bench/ab.mjs`; the old results stay in `bench/results/` with their date, marked as superseded.

### FR-06: Fresh-session reference

1. Once per surface and Claude Code version, the benchmark measures a real fresh session in the same project and model: its first request's read and write. This gives the head size of `FR-01.3` and checks the counterfactual against reality.
2. When the measured fresh session reads more or less than the head the counterfactual assumes, the report shows both and uses the measured one.

### FR-07: Report and publishing

1. Every run writes one machine-readable result file under `bench/results/` (date, surface, Claude Code and `faber-cache` versions, model, token counts per request kind, prices used), with no data excluded by `NG-04`.
2. `docs/benchmark.md` holds the method, one table per benchmark, the success criteria with met / not met, and what was not measured.
3. After a run that meets the targets, the README's "What it saves, measured" table and the savings chart are redrawn from the measured numbers, and `docs/savings.md` marks which rows are measured and which still come from the cost model.
4. A target that is not met is published with the measured number and the reason, never left out.
5. The research ledger (`docs/research/README.md`) gets one row per answer (`FR-04`, `FR-06`).

---

## 5. Primary Flow

```mermaid
flowchart TD
    A["Install the current release"] --> B["Measure one fresh session per surface (FR-06)"]
    B --> C["One working day: terminal forks via open, desktop forks of one base (FR-02)"]
    C --> D["Collect records and session files: token counts only"]
    D --> E["Start figures per fork against a fresh start (FR-01, FR-02)"]
    D --> F["Day total against one long session (FR-03)"]
    A --> G["Scripted runs: gap check (FR-04) and headless tasks (FR-05)"]
    E --> H["Result files and docs/benchmark.md (FR-07)"]
    F --> H
    G --> H
    H --> I{"Targets met?"}
    I -->|Yes| J["Redraw README table and chart"]
    I -->|No| K["Publish measured numbers with the shortfall"]
```

---

## 6. Edge Cases & Failure Modes

| Condition | Expected Response |
| :--- | :--- |
| **A fork's first request is not recorded** (telemetry off, record recovered after the terminal was closed) | Taken from the session file; if that is missing too, the fork is listed as "no first request" and left out of the medians |
| **Claude Code updates during the day** | The first request after the update that writes the base again is marked "engine update", reported, and left out of the medians |
| **A fork on another model than its base** | Reported as a model switch (the cache is per model), left out of the medians |
| **A session above 100K on Haiku 5.5** | Priced at the higher rate above 100K; the scripted runs keep Haiku sessions below 100K |
| **Fewer forks than `FR-02` asks for** | The report is written and marked incomplete; the README is not redrawn |
| **The counterfactual has an idle gap over an hour** | The one-long-session variant writes its whole context again at that point (`FR-03.2`) |
| **A result would contain a path, project name or session ID** | Replaced by a neutral label before the file is written (`NG-04`) |

---

## 7. Open Questions & Dependencies

| ID | Question / Dependency | Impact | Status |
| :--- | :--- | :--- | :--- |
| **OQ-01** | Are the targets in §2.3 right, or should the README only report measured numbers with no targets? Proposed: keep them as publishing targets | What "proven" means in the README | `Open` |
| **OQ-02** | Which project for the working day: this repository, or a larger one with a bigger packet (the 2026-12-15 day used another FaberSEP project)? Proposed: the same project as 2026-12-15, so the before/after warm-up comparison holds | Comparability | `Open` |
| **OQ-03** | Opus 5.5 for the working day (real cost, as the developer works) and Haiku for the scripted runs? Proposed: yes; token shares carry over, dollars are priced per model | Cost of running the benchmark | `Open` |
| **OQ-04** | Does the day benchmark need one controlled long task done both ways (one long session against hand-offs), or is the counterfactual from real request sizes enough? Proposed: counterfactual only in v1.0 (owner rule: only tests that prove the core value) | `FR-03` cost and credibility | `Open` |
| **D-01** | The terminal records must hold each fork's first request (feature 11 `FR-01.8`, built in v0.9.2) | `FR-02.5` | `Met` |

---

## 8. Review & Approval Record

> One row per event, appended at the end, never rewritten. **Kind:** `discussion`, `waiver` or `approval`. **Scope:** the requirement and scenario IDs covered, an ID-less item by section and first words, or `whole spec`. **Outcome** of a discussion: `done`, `cap`, `budget`, `stalemate`, `stopped` or `error` (only `done` qualifies); a waiver holds the owner's reason, an approval the approver. **Ledger:** a publishable reference, or `private`. Rules: `rules/documentation-rules.md` §6.

| Date | Kind | Scope | Author model | Reviewer model | Outcome | Ledger |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
