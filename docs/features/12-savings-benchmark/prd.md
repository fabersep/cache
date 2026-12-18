---
id: feature.savings-benchmark.prd
type: prd
feature: savings-benchmark
status: approved
last_updated: 2026-12-18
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
| **Hand-off check**: the same follow-up task after a hand-off, in the grown session and after a real `/compact`, scripted; and a hand-off section in the day report from hand-off records (feature 08 `FR-07`) | `v1.1` | `P1` | Maintainer, the README's hand-off advice | `Draft`, awaiting approval |
| **Published report**: `docs/benchmark.md`, raw results, README table and chart from measured numbers | `v1.0` | `P0` | Every reader of the README | `Planned` |

---

## 2. Problem Statement & Value

### 2.1 Problem

- The README's headline curve ("83% at 50 sessions") is a **cost model** built from measured request shapes, not a measurement. Only one point on it (one desktop day, 15 forks, 72%) was measured.
- The only benchmark in the repository (`bench/`, 2026-11-29, Claude Code 2.1.330) measures six one-sentence headless tasks with the packet glued in front of the task. That is not how a developer works, the real competitor (a normal Claude Code session that loads `CLAUDE.md` / `AGENTS.md` itself) is not in it, and terminal `open` and the desktop app are not covered.
- Terminal `open` changed three times since then (fork route, warm-up resume, recovered records, feature 11). A real-use check of 2026-12-15 (not published as a research note; its figures priced the whole fork prefix as written by a fresh session) found terminal first requests 62% to 85% cheaper, taken before the warm-up fix, and desktop forks reading 98% of the base with first requests 93% cheaper. Both rest on a single day, and the more conservative pricing of `FR-01` gives lower figures (about 82% for the desktop day of 2026-12-12 with the measured head).
- The larger claim, that short sessions are cheaper than one long one, is today a counterfactual from one day's request sizes.

### 2.2 Expected Outcome

A maintainer runs the benchmark, the developer does one normal working day with the tool, and the result is a dated report with every number traced to token counts:

1. **Start:** for terminal and desktop, how much of a fork's first request came from cache and how much cheaper that request was than the same start as a fresh session.
2. **Day:** the day's total with base and forks (hand-off at about 150K to 200K) against the same work as one session that grows to 500K or compacts, plus the base's own costs (build, warm-up, pings).
3. **Gaps:** whether a fork still reads the base 10, 55 and 65 minutes after the last read, with and without keep-warm.

The README's table and chart are then redrawn from these numbers.

### 2.3 Success criteria

The benchmark is a measurement, so a run never fails because the numbers are low; it reports them. These are the **publishing targets**: the README may state the saving as proven only when the run meets them, otherwise it states the measured number with its shortfall.

Start savings in `SC-02` to `SC-04` use the conservative fresh-start price of `FR-01.2`.

| ID | Priority | Claim | Target |
| :--- | :--- | :--- | :--- |
| **SC-01** | `P0` | A fork reads its base | Every developer fork of a warmed base, the first one included, reads at least 95% of the base's prefix on its first request (`FR-02.3`; desktop forks read 98% on 2026-12-15) |
| **SC-02** | `P0` | A start is much cheaper (desktop) | Median first-request saving against a fresh session at least 80% |
| **SC-03** | `P0` | A start is much cheaper (terminal) | Median first-request saving at least 75% with the warm-up fix |
| **SC-04** | `P0` | Each base pays for itself | Each base's own costs (build, warm-up, pings, stop) are covered by the start savings of its own forks by its third fork. A base with fewer than 3 forks that day (one cut short by an engine update, or one left from another session) is listed and not judged |
| **SC-05** | `P0` | The day costs less | The day's total with base and forks is at least 20% lower than the same work as one session that compacts at 500K (`FR-03.2` a); the 2026-12-12 day gave 18% against compaction at 200K and 35% at 400K |
| **SC-06** | `P1` | Gaps | A fork 55 minutes after the base's last read reads the base with no ping; a fork 65 minutes after the last read reads it only when keep-warm pinged |
| **SC-07** | `P1` | Headless tasks | Reported only, no target: the number of tasks at which `faber-cache run` becomes cheaper than plain sessions (`FR-05`) |
| **SC-08** | `P1` | A hand-off pays | In the hand-off check (`FR-08`), the hand-off arm's total (its switch cost and the 20 follow-up messages) is below the stay arm's total and below the compact arm's total (switch cost included) |

The README is redrawn only when every `P0` target is met (`FR-07.3`).

---

## 3. Explicit Non-Goals

- **NG-01:** No answer-quality scoring. Both arms send the model the same project context; the benchmark measures what is read and written, not what the model answers.
- **NG-02:** No Antigravity or Codex arms. Both are measured as not saving (research ledger); they stay out until an adapter exists.
- **NG-03:** No new product behavior. The benchmark reads what `faber-cache` already records and what Claude Code's own session files hold; if a number it needs is not recorded, the gap is reported, not patched here (a product change gets its own spec).
- **NG-04:** No message text, file contents, project names, folder paths, session IDs or account data in published results (`AGENTS.md` rule for this public repository).
- **NG-05:** No multi-model matrix in the first version. Token counts are measured on one model per surface; the shares read and written carry over to other models, but dollar savings depend on each model's cache read ratio (0.05x on Opus and Sonnet 5.5, 0.1x on Haiku 5.5, which also costs more above 100K). Every dollar figure in the report and README is priced at Claude Opus 5.5 list prices, stated next to it; runs on Haiku report their token counts and their Opus-priced figures, labelled as such. The price file of the product is not changed (`NG-03`).
- **NG-06:** No fixed rehearsal of a developer's day in a script. Interactive sessions in the terminal and the desktop app are driven by the developer; the benchmark collects and prices them.

---

## 4. Functional Requirements

### FR-01: What counts as the "without FaberSEP Cache" start

1. For every fork the benchmark compares its **first request** with the same start as a fresh Claude Code session in the same project and model.
2. **Conservative fresh start** (the headline): the engine's shared head (system prompt and tools) **read** from cache, as a fresh session reads it when another session ran in the last hour; the **project context** the base loaded **written** at the one-hour cache write price; the fork's own new part (its first message and what follows the base) as in the fork. This is the case least favourable to the base.
   - **Output is left out of the start comparison on both sides:** a start's cost is the input side of the first request (fresh input, cache write, cache read). The reply is the same with or without a base; its output tokens are reported next to the start figures but not in the saving. The day benchmark (`FR-03`) includes output.
3. **Project context** is what a fresh session would also have to load: the packet files and the engine's own start-up context. It excludes what only a base carries: the base skill's instructions and replies, the warm-up resume, keep-warm pings and their replies, and the stop. It is measured as the base's size at the end of the turn that loaded the packet (desktop: the base's recorded skill-turn size; terminal: the build request's size) minus the head.
4. The head size per surface comes from a **measured** fresh session (`FR-06`), not from an assumption.
5. The report also shows the simpler figure used in the 2026-12-15 check (the fork's whole first-request prefix written), labelled as such; the README uses the conservative one.
6. Every figure is reported in tokens and in dollars at Claude Opus 5.5 list prices (`NG-05`).

### FR-02: Start benchmark (terminal and desktop)

1. **Terminal:** the developer opens at least 5 forks with `faber-cache open` on a real project with the current release (warm-up resume included), at least one before and one after a keep-warm ping, on one day. A fork after a ping answers the interactive half of feature 11 `R-02`: whether a headless ping keeps an interactive fork's read at the bar.
2. **Desktop:** the developer starts one base with `/faber-cache-base` and at least 5 forks of it in the Claude desktop app on the same project and model, on one day.
3. For each fork the benchmark reports: its first-request prefix size; its **base read share** (cache read of the first request divided by the base's prefix size, the measure of `SC-01`); its first-request read share (cache read divided by the whole first request); its write; its input-side cost and its output tokens; the fresh-start cost (`FR-01`) and the saving.
4. Per surface it reports the median and the lowest saving, each base's own costs (build, warm-up, pings, stop), its number of forks and the fork number at which that base paid for itself (`SC-04`), and the same for all bases together.
6. A project is one repository: records and session files from any git worktree of it count for the project. A terminal fork still open when the report runs (its `open` record is written on exit) counts from its live entry.
7. A fork whose first step is a compaction (`/compact`) is listed with the mark `compacted first` and left out of the medians and of `SC-01`: its first request is the compacted context, not a start from the base.
5. The first request of each fork comes from what `faber-cache` recorded for it (terminal `open` records, desktop session records); when a record lacks it, from the session's own file in Claude Code's project folder, counting only that session's requests, each request once.

### FR-03: Day benchmark (whole day against one long session)

1. On the day of `FR-02`, the benchmark sums every request of the base and of every fork (only each session's own requests; a fork's copied history is not counted twice).
2. It builds the counterfactual: the forks' own requests (base build, warm-up, pings and stop are left out), in time order across all forks, as **one session** that started fresh once with the project context (`FR-01.3`), its context growing by each request's own new part, under two variants: (a) it compacts each time it reaches 500K; (b) it compacts each time it reaches 200K. A compaction is priced as one request that reads the whole context and writes a 5K summary as output, after which the context is the head, the project context and a 50K summary written again (the 2026-12-12 day's assumption). An idle gap of more than one hour between two consecutive requests of this merged stream makes the next request write the whole context again.
3. It reports the day's total with base and forks, each counterfactual total and the saving against each, and a third baseline: the same forks as fresh sessions (each fork's first request at the fresh-start price of `FR-01.2`, its later requests as measured).
4. It reports separately the forks that went past 200K, what they cost above 150K, and the estimated cost had they been handed off at 150K (summary of about 5K, then a new fork), so the effect of the hand-off rule is visible.
5. The counterfactual is labelled as a model built from measured request sizes, never as a second run.

### FR-04: Gap check (cache lifetime)

1. A scripted run on the cheapest model builds one terminal base and starts headless forks of it at 10, 55 and 65 minutes after the base's last read: one series with keep-warm off, one with keep-warm on.
2. For each fork it reports the share of the base read and the write; a fork that writes the base again is marked as a miss.
3. It records the Claude Code version, since an engine update can drop the cache once (research ledger, 2026-12-09).
4. The answer is written into feature 01 `FR-11` and into the cache-lifetime half of feature 11 `R-02` (its interactive half comes from `FR-02.1`).

### FR-05: Headless task check (`faber-cache run`)

1. The plain arm is what a developer or a runner does without the tool: a fresh `claude -p` in the project folder that loads `CLAUDE.md` / `AGENTS.md` itself, with the same model, tools and task.
2. The cache arm runs the same tasks through `faber-cache run` with its default route.
3. Tasks are realistic: each needs the project context and at least one tool call; the run uses 1, 3 and 10 tasks, on the cheapest model, each session kept below 100K.
4. Both arms run in a throwaway copy of the project whose entry file starts with a random run marker, so neither arm can read cache written by an earlier run and the real project's files are never changed; each arm runs first once across a pair of runs.
5. It reports per task and in total: cost, cache read share, and wall time, and the number of tasks at which the cache arm becomes cheaper.
6. It replaces `bench/ab.mjs`; the old results stay in `bench/results/` with their date, marked as superseded.

### FR-06: Fresh-session reference

1. Once per surface and Claude Code version, the benchmark measures a real fresh session in the same project and model: its first request's read and write. This gives the head size of `FR-01.3` and checks the counterfactual against reality.
2. When the measured fresh session reads more or less than the head the counterfactual assumes, the report shows both and uses the measured one.

### FR-07: Report and publishing

1. Every run writes one machine-readable result file under `bench/results/` (date, surface, Claude Code and `faber-cache` versions, model, token counts per request kind, prices used), with no data excluded by `NG-04`.
2. `docs/benchmark.md` holds the method, one table per benchmark, the success criteria with met / not met, and what was not measured.
3. After a run that meets every `P0` target (§2.3), the README's "What it saves, measured" table and the savings chart are redrawn from the measured numbers, and `docs/savings.md` marks which rows are measured and which still come from the cost model.
4. A target that is not met is published with the measured number and the reason, never left out.
5. The research ledger (`docs/research/README.md`) gets one row per answer (`FR-04`, `FR-06`).


### FR-08: Hand-off check (scripted, `v1.1`)

1. A scripted run on the cheapest model (Haiku 5.5) in a throwaway copy of the project whose entry file starts with a random run marker (as `FR-05.4`) and with a throwaway cache home, so its records and hand-off files never mix with the developer's; with the current release and the plugin's `faber-handoff` and `faber-continue` skills.
2. **Grown session:** one terminal base built as `open` builds it, and one fork of it driven through a fixed list of messages that read the project's source files and answer about them, one task, until the fork's context reaches the run's hand-off point (`--grow`, default 150,000, the point of `FR-03.4`).
3. **Three arms**, each a new fork of the grown session started within its cache lifetime, so every arm starts from the same cached context. An arm whose first request reads less than 95% of the grown session's context, or whose new base fork (hand-off arm) reads less than 95% of the base, is marked `cold start`: its figures are shown, and it gets no pay-back and no comparison. The compaction request reads only the base prefix from cache and sends the conversation as new input (`R-01`), so the compact arm is a cold start when its compaction reads less than 95% of the base prefix. When the stay arm is a cold start, no arm is compared and `SC-08` is not judged.
   - **stay:** the follow-up messages;
   - **compact:** `/compact`, then the follow-up messages;
   - **hand-off:** `/faber-handoff`; then a new fork of the terminal base with `/faber-continue` as its first message, then the follow-up messages.
4. **Follow-up:** the same fixed list of 20 messages in every arm, continuing the grown session's task; each needs something the grown session found. A summary that lost a detail shows as extra tool calls and tokens; answers are not scored (`NG-01`).
5. Per arm the run reports: the switch cost (stay: none; compact: the compaction turn; hand-off: the summary turn and the whole continue turn, with the definitions of `FR-09.2`), each follow-up request's context, read, write and output, the arm's total, its peak context, and for compact and hand-off the follow-up message after which the arm's running total stays below the stay arm's (its pay-back), or `not within 20`.
6. Next to the measured hand-off arm it shows what the day report's model (`FR-09.2`) gives for the same hand-off from its records, so the model is checked against a run.
7. One run; every dollar figure at Opus 5.5 list prices (`NG-05`); requests above 100K flagged as Haiku's higher tier (as `AC-35`); the Claude Code and `faber-cache` versions recorded; one result file under `bench/results/` with neutral labels (`FR-07.1`).
8. When `/compact` or a plugin skill cannot run in a headless resume (`R-01`), that arm is driven in a pseudo-terminal, as the terminal start check does.

### FR-09: Hand-off section of the day report (`v1.1`)

1. The day report pairs the project's hand-off records (feature 08 `FR-07`): a `written` record of the day with the `continued` record of the same hand-off ID up to 7 days later.
2. For each pair it reports, from the session files' token counts:
   - A **turn ends** at the first request whose reply calls no tool (stop reason `end_turn` in the session file), or at the session's last request.
   - the **old context**: the context of the old session's last request before the `written` record (the request that ran `faber-cache handoff`);
   - the **summary turn**: the old session's requests from that request up to the end of its turn, and their cost;
   - the **continue turn**: the continuing session's requests from its **new start** up to the end of the turn in which the `continued` record was written, and their cost. The new start is, when the `continued` record names another session than the `written` record (a desktop fork, or a new `faber-cache open` in the terminal), the continuing session's first own request; when both name one session (a terminal `/clear` keeps the session ID), the first request after the summary turn whose context is below the old context. The new start's read from the base and the summary size from the record are shown;
   - the **switch cost**: the summary turn and the continue turn;
   - the **follow-up**: the continuing session's requests after the continue turn, up to the session's end or its next `written` record, their count, and the peak context with the hand-off;
   - the **avoided cost**: for each follow-up request, the old context minus the new start's context (never below 0), priced as a cache read, as if the old session had gone on; the peak context without the hand-off is the peak with it plus that difference;
   - the **net saving** (avoided cost less the switch cost) and the **pay-back request** (the follow-up request at which the avoided cost first covers the switch cost), or `not paid back`;
   - the **compact comparison**, by the `written` record's surface: on the desktop as in `FR-03.2` (one request that reads the whole context and writes a 5K summary as output, then the head, the project context and a 50K summary written again); in the terminal one request that reads the whole context and writes a 5K summary as output, then the base's prefix read and a 50K summary written (a terminal `/compact` keeps the packet in cache, feature 08 `R-02`); its cost and its context against the hand-off's.
3. The avoided cost and the compact comparison are labelled as a model built from measured request sizes (as `FR-03.5`).
4. A hand-off with no `continued` record is listed as `not continued` with its summary turn's cost; one whose `written` or `continued` record has no session, or whose session file is missing, is listed as `no session`; a `continued` record whose `written` record is not found within the 7 days before it is listed as `no written record`. None of these is in the totals. A `continued` record whose `written` record is on an earlier day belongs to that earlier day's report and is not listed on its own day.
5. The section ends with the day's totals: hand-offs paired, their summary turns and new starts, avoided cost and net saving.
6. A day before hand-off records exist has no hand-off section; hand-offs are not looked for in slash commands of the session files.
7. Hand-offs are labelled `hand-off 1`, `hand-off 2` in time order; no hand-off ID or session ID is written (`NG-04`).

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
| **A scripted session above 100K on Haiku 5.5** | Flagged in the report: it enters Haiku's higher price tier, which raises the run's own cost and would distort any figure priced at Haiku rates (the report's figures are at Opus prices, `NG-05`); the gap and headless runs (`FR-04`, `FR-05`) are sized to stay below 100K; the hand-off check (`FR-08`) crosses it on purpose and is flagged |
| **Fewer forks than `FR-02` asks for** | The report is written and marked incomplete; the README is not redrawn |
| **The counterfactual has an idle gap over an hour** | The one-long-session variant writes its whole context again at that point (`FR-03.2`) |
| **Hand-off check: `/compact` or a skill does not run headless** | That arm runs in a pseudo-terminal (`FR-08.8`) |
| **Hand-off check: an arm's fork does not read the grown session (or the hand-off arm's new fork the base) from cache** | The arm is marked `cold start`, its figures are shown but not compared; a cold stay arm leaves `SC-08` not judged (`FR-08.3`) |
| **Day report: a hand-off written but never continued, or with no session** | Listed as `not continued` or `no session`, left out of the totals (`FR-09.4`) |
| **Terminal hand-off: the old and the new session share one session ID (`/clear`)** | The new start is the first request after the summary turn whose context is below the old context (`FR-09.2`) |
| **A result would contain a path, project name or session ID** | Replaced by a neutral label before the file is written (`NG-04`) |

---

## 7. Open Questions & Dependencies

| ID | Question / Dependency | Impact | Status |
| :--- | :--- | :--- | :--- |
| **OQ-01** | Are the targets in §2.3 right, or should the README only report measured numbers with no targets? With the conservative fresh-start price the 2026-12-12 desktop day gives about 82% per start, so the targets are set at 80% (desktop) and 75% (terminal) instead of the first draft's 85% and 80%. Proposed: keep them as publishing targets at these values | What "proven" means in the README | `Closed` (owner, 2026-12-16): as proposed |
| **OQ-02** | Which project for the working day: this repository, or a larger one with a bigger packet (the 2026-12-15 day used another FaberSEP project)? Proposed: the same project as 2026-12-15, so the before/after warm-up comparison holds | Comparability | `Closed` (owner, 2026-12-16): as proposed |
| **OQ-03** | Opus 5.5 for the working day (real cost, as the developer works) and Haiku for the scripted runs? Proposed: yes; token shares carry over, and every dollar figure is priced at Opus 5.5 list prices, labelled (`NG-05`) | Cost of running the benchmark | `Closed` (owner, 2026-12-16): as proposed |
| **OQ-04** | Does the day benchmark need one controlled long task done both ways (one long session against hand-offs), or is the counterfactual from real request sizes enough? Proposed: counterfactual only in v1.0 (owner rule: only tests that prove the core value) | `FR-03` cost and credibility | `Closed` (owner, 2026-12-16): as proposed |
| **OQ-06** | `OQ-04` kept the one-long-session figures a model. Does the hand-off advice need the controlled run of `FR-08`, or is the day report's model (`FR-09`) enough? Proposed: both; the run is small (one Haiku run, three arms of 20 messages, under $1 of its own cost) and checks the model the day report uses every day | `FR-08` cost and credibility | `Closed` (2026-12-18): owner chose both; `FR-08` and `FR-09` stay |
| **OQ-05** | Should the headless task check (`FR-05`) get a publishing target, or stay reported only? Proposed: reported only (`SC-07`); the README's claim rests on the start and day benchmarks | README claims for runners | `Closed` (owner, 2026-12-16): as proposed |
| **R-01** | Can a headless resume (`claude -p --resume <id>`) run `/compact` and the plugin's `faber-handoff` and `faber-continue` skills, and record their requests in the session file? | `FR-08.3`, `FR-08.8` | `Answered` (2026-12-18, Haiku 5.5): both run headless, so no arm needs a pseudo-terminal; the skills' requests are in the session file, but the compaction's own request is not (only its boundary), so the check takes it from the run's totals less the parent session's requests |
| **D-02** | Hand-off records (feature 08 `FR-07`) | `FR-08.6`, `FR-09` | `Open`: built with `FR-09` |
| **D-01** | The terminal records must hold each fork's first request (feature 11 `FR-01.8`, built in v0.9.2) | `FR-02.5` | `Met` |

---

## 8. Review & Approval Record

> One row per event, appended at the end, never rewritten. **Kind:** `discussion`, `waiver` or `approval`. **Scope:** the requirement and scenario IDs covered, an ID-less item by section and first words, or `whole spec`. **Outcome** of a discussion: `done`, `cap`, `budget`, `stalemate`, `stopped` or `error` (only `done` qualifies); a waiver holds the owner's reason, an approval the approver. **Ledger:** a publishable reference, or `private`. Rules: `rules/documentation-rules.md` §6.

| Date | Kind | Scope | Author model | Reviewer model | Outcome | Ledger |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 2026-12-16 | discussion | whole spec | claude-opus-5-5 | gemini-4-neon-medium | done | private |
| 2026-12-16 | approval | whole spec | — | — | approved by the owner, `OQ-01` to `OQ-05` as proposed | private |
| 2026-12-17 | waiver | `FR-07.3`, `AC-26`: README redrawn before the complete working day | — | — | owner: the scripted terminal check (real interactive forks, measured head) proves the terminal start, and the earlier real days cover the desktop starts and the day; the README is revised from these numbers now, the working day stays the full check | private |
| 2026-12-18 | approval | `SC-04` (judged per base), `FR-02.4`, `FR-02.6`, `FR-02.7`, `AC-36` to `AC-38` | — | — | approved by the owner after the first working-day report; no separate discussion | private |
| 2026-12-18 | discussion | SC-08, FR-08, FR-09, §1 hand-off check row, §6 hand-off and Haiku rows, R-01, OQ-06, D-02, AC-39 to AC-52 | claude-opus-5-5 | gemini-4-neon-medium | done | private |
| 2026-12-18 | approval | SC-08, FR-08, FR-09, §1 hand-off check row, §6 hand-off and Haiku rows, R-01, OQ-06, D-02, AC-39 to AC-52 (`v1.1`) | — | — | approved by the owner; `OQ-06` answered: both | private |
