---
id: feature.savings-benchmark.acceptance_criteria
type: acceptance_criteria
feature: savings-benchmark
status: approved
last_updated: 2026-12-18
---

# Savings Benchmark (Claude Code, terminal and desktop) — Acceptance Criteria (BDD)

> **Purpose:** Defines the testable behavioral contract for the Savings Benchmark using atomic **GIVEN / WHEN / THEN** scenarios. Discussions and approvals of these scenarios are recorded in the PRD's **Review & Approval Record** ([prd.md](prd.md)), not here.

---

## 1. Scenario Coverage & Traceability Matrix

| Scenario ID | Requirement | Group | Summary | Status |
| :--- | :--- | :--- | :--- | :--- |
| `AC-01` | `FR-01` | Happy Path | Fresh start prices the head as read and the rest as written | `Passing` |
| `AC-02` | `FR-01` | Happy Path | Both fresh-start figures are labelled; the README uses the conservative one | `Passing` |
| `AC-03` | `FR-01` | Happy Path | Every figure in tokens and dollars, with the price source named | `Passing` |
| `AC-04` | `FR-02` | Happy Path | Per-fork start figures for terminal forks | `Passing` |
| `AC-05` | `FR-02` | Happy Path | Per-fork start figures for desktop forks | `Passing` |
| `AC-06` | `FR-02` | Happy Path | Median, lowest saving and the fork at which the base paid for itself | `Passing` |
| `AC-07` | `FR-02` | Edge Case | First request taken from the session file when the record lacks it | `Passing` |
| `AC-08` | `FR-02` | Edge Case | Fork with no first request anywhere is listed and left out of medians | `Passing` |
| `AC-09` | `FR-03` | Happy Path | Day total counts each session's own requests once | `Passing` |
| `AC-10` | `FR-03` | Happy Path | Two one-long-session counterfactuals and the saving against each | `Passing` |
| `AC-11` | `FR-03` | Edge Case | Idle gap over an hour makes the counterfactual rewrite its context | `Passing` |
| `AC-12` | `FR-03` | Happy Path | Forks past 200K are listed with the hand-off estimate at 150K | `Passing` |
| `AC-13` | `FR-03` | Happy Path | Counterfactual figures are labelled as a model | `Passing` |
| `AC-14` | `FR-04` | Happy Path | Gap series without keep-warm: each fork's read share, misses marked | `Passing` |
| `AC-15` | `FR-04` | Happy Path | Gap series with keep-warm: 65-minute fork's read and the pings between | `Passing` |
| `AC-16` | `FR-04` | Edge Case | Engine update during a run is marked and excluded | `Passing` |
| `AC-17` | `FR-05` | Happy Path | Plain arm is a fresh session that loads the project itself | `Pending` |
| `AC-18` | `FR-05` | Happy Path | Headless check reports per-task and total cost, read share, wall time and break-even | `Pending` |
| `AC-19` | `FR-05` | Edge Case | Run marker and arm order keep earlier cache from helping either arm | `Pending` |
| `AC-20` | `FR-05` | Happy Path | Old benchmark results stay, marked as superseded | `Pending` |
| `AC-21` | `FR-06` | Happy Path | Measured fresh session sets the head size | `Passing` |
| `AC-22` | `FR-06` | Edge Case | Measured fresh session differs from the assumed head | `Passing` |
| `AC-23` | `FR-07` | Happy Path | Result file holds versions, model, token counts and prices | `Passing` |
| `AC-24` | `FR-07` | Validation | Result files and report hold no private data | `Passing` |
| `AC-25` | `FR-07` | Happy Path | Report states each success criterion as met or not met | `Passing` |
| `AC-26` | `FR-07` | Happy Path | Met targets lead to a redrawn README table and chart | `Pending` |
| `AC-27` | `FR-07` | Edge Case | Unmet target is published with the measured number | `Passing` |
| `AC-28` | `FR-07` | Edge Case | Incomplete day is reported but does not redraw the README | `Passing` |
| `AC-29` | `FR-07` | Happy Path | Research ledger gets one row per answer | `Pending` |
| `AC-30` | `FR-01` | Happy Path | Base-only turns are not part of the project context | `Passing` |
| `AC-31` | `FR-02` | Edge Case | Fork on another model than its base is excluded | `Passing` |
| `AC-32` | `FR-02` | Happy Path | Terminal fork after a keep-warm ping is reported as such | `Passing` |
| `AC-33` | `FR-03` | Happy Path | A compaction in the counterfactual is priced | `Passing` |
| `AC-34` | `FR-04` | Happy Path | Gap answers are written into the specs they close | `Passing` |
| `AC-35` | `FR-05` | Edge Case | Scripted session above 100K on Haiku is flagged | `Passing` |
| `AC-36` | `FR-02` | Edge Case | `SC-04` is judged per base; a base with fewer than 3 forks is listed, not judged | `Passing` |
| `AC-37` | `FR-02` | Edge Case | A fork whose first step is a compaction is marked and excluded | `Passing` |
| `AC-38` | `FR-02` | Edge Case | Worktrees count as one project; an open terminal fork counts | `Passing` |
| `AC-39` | `FR-08` | Happy Path | Three arms start from the same grown session | `Draft` |
| `AC-40` | `FR-08` | Happy Path | Per-arm switch cost, total and pay-back against staying | `Draft` |
| `AC-41` | `FR-08` | Happy Path | The measured hand-off is shown next to the day report's model of it | `Draft` |
| `AC-42` | `FR-08` | Edge Case | An arm that does not read the grown session is marked `cold start` | `Draft` |
| `AC-43` | `FR-09` | Happy Path | A hand-off pair is priced from its records and session files | `Draft` |
| `AC-44` | `FR-09` | Edge Case | A terminal hand-off with one session ID starts again at the first smaller request | `Draft` |
| `AC-45` | `FR-09` | Edge Case | Unpaired hand-offs are listed and kept out of the totals | `Draft` |
| `AC-46` | `FR-09` | Edge Case | The hand-off section holds no hand-off or session ID | `Draft` |
| `AC-47` | `FR-09` | Edge Case | A day before hand-off records has no hand-off section | `Draft` |
| `AC-48` | `FR-09` | Edge Case | A continued hand-off written on an earlier day | `Draft` |
| `AC-49` | `FR-09` | Edge Case | A hand-off that never pays back | `Draft` |
| `AC-50` | `FR-09` | Happy Path | The compact comparison follows the surface | `Draft` |
| `AC-51` | `FR-08`, `SC-08` | Happy Path | `SC-08` is judged on totals with switch cost | `Draft` |
| `AC-52` | `FR-09` | Happy Path | A terminal hand-off continued in a new session starts at its first request | `Draft` |

---

## 2. BDD Authoring Rules

1. **Behavior Over Implementation:** Describe observable outcomes of the benchmark and its report, not script internals.
2. **Atomic Scenarios:** Each scenario verifies one concrete outcome.
3. **Observable Assertions:** Every assertion names a figure, a label or a file the maintainer can check.

---

## 3. Detailed BDD Scenarios

### Group A: The fresh-start comparison

#### Scenario AC-01: Fresh start prices the head as read and the rest as written
- **GIVEN:** a measured fresh session on the same surface whose head is 20K, a base whose project context is 40K, and a fork whose own new part is 3K
- **WHEN:** the benchmark prices the same start as a fresh session
- **THEN:** the fresh start is 20K read at the cache read price plus 40K written at the one-hour cache write price plus the fork's 3K own part as the fork paid for it, and the saving compares only the input side of both starts, with the reply's output tokens shown separately

#### Scenario AC-02: Both fresh-start figures are labelled
- **GIVEN:** a fork with a 70K first-request prefix, a 20K measured head and a 40K project context
- **WHEN:** the report is written
- **THEN:** it shows the conservative figure (head read) and the whole-prefix-written figure side by side, each labelled, and the README table uses the conservative one

#### Scenario AC-03: Every figure in tokens and dollars
- **GIVEN:** a run on Claude Opus 5.5
- **WHEN:** the report is written
- **THEN:** every start, base and day figure shows its token counts and its dollar amount, and the report names the list prices used

### Group B: Start benchmark

#### Scenario AC-04: Per-fork start figures for terminal forks
- **GIVEN:** a day with 5 terminal forks opened with the current release on one project
- **WHEN:** the benchmark runs on that day
- **THEN:** the report lists each of the 5 forks with its first-request prefix size, its base read share (cache read divided by the base's prefix), its first-request read share, its write, its cost, its fresh-start cost and its saving

#### Scenario AC-05: Per-fork start figures for desktop forks
- **GIVEN:** a day with one desktop base and 5 forks of it
- **WHEN:** the benchmark runs on that day
- **THEN:** the report lists each of the 5 forks with the same figures as the terminal forks

#### Scenario AC-06: Median, lowest saving and pay-back fork
- **GIVEN:** a surface with forks whose savings are 93%, 92%, 94%, 90% and 93%, and base costs (build, warm-up, pings, stop) equal to the savings of the first two forks
- **WHEN:** the report is written
- **THEN:** it shows a median of 93%, a lowest of 90%, the base's own costs by kind, and that the base paid for itself at the second fork

#### Scenario AC-07: First request from the session file
- **GIVEN:** a terminal fork whose record was recovered after its terminal was closed and holds no first request
- **WHEN:** the benchmark reads that fork
- **THEN:** it takes the first request from the fork's own session file, counting only that session's requests, and marks the source

#### Scenario AC-08: Fork with no first request
- **GIVEN:** a fork that was launched but never sent a request
- **WHEN:** the report is written
- **THEN:** the fork is listed as "no first request" and is not part of the median or the lowest saving

### Group C: Day benchmark

#### Scenario AC-09: Day total counts each session's own requests once
- **GIVEN:** a day with one base and forks whose session files also hold the base's copied history
- **WHEN:** the day total is computed
- **THEN:** every request is counted once, in the session that sent it, and the copied history of each fork is not counted again

#### Scenario AC-10: Two one-long-session counterfactuals
- **GIVEN:** the requests of a measured day
- **WHEN:** the day benchmark runs
- **THEN:** the report shows the day's total with base and forks, the total as one session that compacts each time it reaches 500K, the total as one session that compacts each time it reaches 200K, the total with every fork as a fresh session, and the saving against each

#### Scenario AC-11: Idle gap in the counterfactual
- **GIVEN:** a measured day where, across all forks in time order, no request was sent for 90 minutes
- **WHEN:** the one-long-session counterfactual reaches the first request after that gap
- **THEN:** its next request writes the whole context of that session again at the one-hour write price

#### Scenario AC-12: Forks past 200K and the hand-off estimate
- **GIVEN:** a day where two forks went past 200K of context
- **WHEN:** the report is written
- **THEN:** it lists both forks with their peak context, what they cost above 150K, and the estimated cost had each been handed off at 150K with a 5K summary and a new fork

#### Scenario AC-13: Counterfactuals labelled as a model
- **GIVEN:** any day report
- **WHEN:** a reader looks at the one-long-session figures
- **THEN:** they are labelled as a model built from the day's measured request sizes, not as a separate run

### Group D: Gap check

#### Scenario AC-14: Gap series without keep-warm
- **GIVEN:** a terminal base on the cheapest model with keep-warm off
- **WHEN:** forks start 10, 55 and 65 minutes after the base's last read
- **THEN:** the report shows for each fork the share of the base read and its write, and marks every fork that wrote the base again as a miss

#### Scenario AC-15: Gap series with keep-warm
- **GIVEN:** a terminal base on the cheapest model with keep-warm on
- **WHEN:** a fork starts 65 minutes after the last fork's first request
- **THEN:** the report shows whether the fork read the base, the pings sent in between and their writes

#### Scenario AC-16: Engine update during a run
- **GIVEN:** a run during which the Claude Code version changes
- **WHEN:** the first request after the change writes the base again
- **THEN:** that request is marked "engine update", reported with both versions and left out of the medians and the gap verdict

### Group E: Headless task check

#### Scenario AC-17: Plain arm loads the project itself
- **GIVEN:** a project with an entry file the engine loads at start
- **WHEN:** the plain arm runs a task
- **THEN:** it starts a fresh headless session in a throwaway copy of the project with the same model and tools as the cache arm, and the project context reaches the model only through the engine's own loading and the task's tool calls

#### Scenario AC-18: Headless check figures
- **GIVEN:** runs of 1, 3 and 10 tasks in both arms
- **WHEN:** the report is written
- **THEN:** it shows per task and in total each arm's cost, cache read share and wall time, and the smallest number of tasks at which the cache arm is cheaper

#### Scenario AC-19: Earlier cache helps neither arm
- **GIVEN:** two runs of the headless check on the same day
- **WHEN:** the second run starts
- **THEN:** its throwaway project copy has an entry file that starts with a new run marker, so neither arm reads cache written by the first run, the real project's files are unchanged, and each arm has run first once across the pair

#### Scenario AC-20: Old results stay
- **GIVEN:** the benchmark results of 2026-11-29 in the results folder
- **WHEN:** the new headless check is published
- **THEN:** the old files stay with their date and the benchmark page marks them as superseded with the reason

### Group F: Fresh-session reference

#### Scenario AC-21: Measured fresh session sets the head
- **GIVEN:** a new Claude Code version on the developer's machine
- **WHEN:** the fresh-session reference runs on a surface
- **THEN:** the report holds that session's first-request read and write, and the head size used by the fresh-start comparison equals the measured read

#### Scenario AC-22: Measured fresh session differs from the assumed head
- **GIVEN:** a measured fresh session that read 14K where the previous reference was 20K
- **WHEN:** the report is written
- **THEN:** it shows both values and computes every fresh start of that run with 14K

### Group G: Report and publishing

#### Scenario AC-23: Result file contents
- **GIVEN:** a finished run
- **WHEN:** its result file is written
- **THEN:** the file holds the date, surface, Claude Code version, FaberSEP Cache version, model, token counts per request kind and the prices used

#### Scenario AC-24: No private data
- **GIVEN:** a run on a real project
- **WHEN:** the result file and the report are written
- **THEN:** they contain no message text, file contents, project names, folder paths, session IDs, account names or e-mail addresses; sessions appear as neutral labels such as "fork 3"

#### Scenario AC-25: Success criteria stated
- **GIVEN:** a complete run
- **WHEN:** the benchmark page is written
- **THEN:** it lists each success criterion with its target, the measured value and "met" or "not met"

#### Scenario AC-26: Met targets redraw the README
- **GIVEN:** a complete run that meets every P0 target
- **WHEN:** the report is published
- **THEN:** the README's measured-savings table and chart show the new measured numbers, and the savings page marks which of its rows are measured and which come from the cost model

#### Scenario AC-27: Unmet target published
- **GIVEN:** a run where the terminal median start saving is 76% against an 80% target
- **WHEN:** the report is published
- **THEN:** the benchmark page shows 76%, "not met" and the known cause, and the README does not claim the target

#### Scenario AC-28: Incomplete day
- **GIVEN:** a working day with 3 desktop forks
- **WHEN:** the report is written
- **THEN:** it is marked incomplete, its figures are shown, and the README is not redrawn from it

#### Scenario AC-29: Research ledger rows
- **GIVEN:** a run that answers the gap check and measures a fresh-session head
- **WHEN:** the report is published
- **THEN:** the research ledger gains one row for each answer with the key numbers and a link to the report

### Group H: Added coverage

#### Scenario AC-30: Base-only turns are not part of the project context
- **GIVEN:** a desktop base whose packet-loading turn ended at 60K with a 20K head, followed by two keep-warm pings
- **WHEN:** the benchmark sets the project context for the fresh-start price
- **THEN:** the project context is 40K, and neither the base skill's own instructions and replies beyond that turn nor the pings, the warm-up or the stop add to it

#### Scenario AC-31: Fork on another model is excluded
- **GIVEN:** a day where one fork ran on another model than its base and wrote the whole base again
- **WHEN:** the report is written
- **THEN:** that fork is listed as a model switch and is not part of the median, the lowest saving or the base read check

#### Scenario AC-32: Terminal fork after a keep-warm ping
- **GIVEN:** a terminal day where one fork was opened after the base's last read was a keep-warm ping
- **WHEN:** the report is written
- **THEN:** that fork is marked "after a ping" with its base read share, which answers whether a headless ping keeps an interactive fork's read at the bar

#### Scenario AC-33: A compaction in the counterfactual is priced
- **GIVEN:** a one-long-session counterfactual that reaches 200K in the variant that compacts at 200K
- **WHEN:** the compaction happens
- **THEN:** one request reading the whole 200K context and writing a 5K summary as output is added, and the next request writes the head, the project context and a 50K summary again

#### Scenario AC-34: Gap answers are written into the specs they close
- **GIVEN:** a finished gap check
- **WHEN:** its report is published
- **THEN:** feature 01's measurement requirement and the cache-lifetime half of feature 11's open gap question show the answer with a link to the report, and the interactive half of feature 11's question is answered only from the terminal day

#### Scenario AC-35: Scripted session above 100K on Haiku is flagged
- **GIVEN:** a scripted run on Haiku 5.5 where one session's request passes 100K
- **WHEN:** the report is written
- **THEN:** that session is flagged as having entered Haiku's higher price tier above 100K, and the report keeps pricing its tokens at Opus list prices

#### Scenario AC-36: Pay-back per base
- **GIVEN:** a day with one terminal base that had 1 fork before an engine update and a second base with 4 forks that paid for itself at its second fork
- **WHEN:** the report is written
- **THEN:** `SC-04` is met from the second base, and the first base is listed as not judged with its number of forks

#### Scenario AC-37: Compacted first
- **GIVEN:** a fork whose session file shows a compaction before its first request
- **WHEN:** the benchmark reads that fork
- **THEN:** the fork is marked `compacted first` and left out of the medians and of `SC-01`

#### Scenario AC-38: One project, open forks
- **GIVEN:** a desktop base started in a git worktree of the project, and a terminal fork of the main checkout that is still open
- **WHEN:** the report runs for the main checkout or for the worktree
- **THEN:** both count for the project, the open fork from its live entry, and no session ID of it appears in the output

### Group I: Hand-off check

#### Scenario AC-39: Three arms start from the same grown session
- **GIVEN:** a scripted run with `--grow 150000` whose grown session reached 151K
- **WHEN:** the stay, compact and hand-off arms start
- **THEN:** each arm's first request reads at least 95% of the grown session's context from cache, the hand-off arm's new fork reads at least 95% of the terminal base, and none of the run's records or hand-off files is in the developer's cache home

#### Scenario AC-40: Per-arm switch cost, total and pay-back against staying
- **GIVEN:** a finished run whose hand-off arm's running total falls below the stay arm's after follow-up message 9 and stays below
- **WHEN:** the result is written
- **THEN:** the hand-off arm shows its summary turn and new start as its switch cost, its total over 20 follow-up messages, its peak context, and pay-back `9`; an arm that never falls below the stay arm shows `not within 20`

#### Scenario AC-41: The measured hand-off is shown next to the day report's model of it
- **GIVEN:** a finished run with its hand-off records in the throwaway cache home
- **WHEN:** the result is written
- **THEN:** the hand-off arm's measured net saving against the stay arm is shown next to the net saving `FR-09` gives from the same records, both in dollars at Opus 5.5 list prices

#### Scenario AC-42: An arm that does not read the grown session is marked `cold start`
- **GIVEN:** a compact arm whose first request reads less than 95% of the grown session's context
- **WHEN:** the result is written
- **THEN:** that arm is marked `cold start`, its figures are shown, and no pay-back or comparison is given for it

#### Scenario AC-43: A hand-off pair is priced from its records and session files
- **GIVEN:** a day with a desktop fork at 181K that wrote a hand-off, and a new fork that continued it, started at 72K and made 67 more requests
- **WHEN:** the day report runs
- **THEN:** its hand-off section shows the old context 181K, the summary turn's cost, the continue turn's cost with the new start's base read, 67 follow-up requests, the avoided cost of 109K extra context read on each, the net saving, the pay-back request and the compact comparison, with the avoided cost and the compact comparison labelled as a model

#### Scenario AC-44: A terminal hand-off with one session ID starts again at the first smaller request
- **GIVEN:** a terminal session that wrote a hand-off at 170K, ran `/clear`, then continued it under the same session ID with a first request at 45K
- **WHEN:** the day report runs
- **THEN:** the summary turn ends before the 45K request, the 45K request is the new start, the follow-up begins after the turn that wrote the `continued` record, and no request is counted twice

#### Scenario AC-45: Unpaired hand-offs are listed and kept out of the totals
- **GIVEN:** a day with one paired hand-off, one `written` record with no `continued` record, one `written` record with no session, and one `continued` record with no `written` record in the 7 days before it
- **WHEN:** the day report runs
- **THEN:** the second is listed as `not continued` with its summary turn's cost, the third as `no session`, the fourth as `no written record`, and the section's totals hold only the paired hand-off

#### Scenario AC-46: The hand-off section holds no hand-off or session ID
- **GIVEN:** a day with two paired hand-offs
- **WHEN:** the day report writes its JSON and Markdown files
- **THEN:** they name the hand-offs `hand-off 1` and `hand-off 2` and hold none of their hand-off IDs or session IDs

#### Scenario AC-47: A day before hand-off records has no hand-off section
- **GIVEN:** a day whose sessions ran `/faber-handoff` and `/faber-continue` but whose record files hold no hand-off line
- **WHEN:** the day report runs
- **THEN:** the report has no hand-off section and lists no hand-off

#### Scenario AC-48: A continued hand-off written on an earlier day
- **GIVEN:** a hand-off written on 2026-12-20 and continued on 2026-12-21
- **WHEN:** the day reports for 2026-12-20 and 2026-12-21 run
- **THEN:** the pair appears in the 2026-12-20 report only, and the 2026-12-21 report does not list it as `no written record`

#### Scenario AC-49: A hand-off that never pays back
- **GIVEN:** a pair whose switch cost is $0.25 and whose 5 follow-up requests avoid $0.10 in total
- **WHEN:** the day report runs
- **THEN:** the pair shows pay-back `not paid back` and a net saving of −$0.15

#### Scenario AC-50: The compact comparison follows the surface
- **GIVEN:** a desktop pair and a terminal pair with the same old context of 180K, a head of 20K, a project context of 30K and a base prefix of 50K
- **WHEN:** the day report runs
- **THEN:** the desktop pair's compact comparison writes the head, the project context and a 50K summary again, and the terminal pair's reads the 50K base prefix and writes only the 50K summary

#### Scenario AC-51: `SC-08` is judged on totals with switch cost
- **GIVEN:** a run whose hand-off arm costs $0.30 to switch and $0.90 over the follow-up, the stay arm $1.40 and the compact arm $1.10 to switch and $0.40 over the follow-up
- **WHEN:** the result is written
- **THEN:** the hand-off arm's total $1.20 is shown below the stay arm's $1.40 and the compact arm's $1.50, and `SC-08` is marked met

#### Scenario AC-52: A terminal hand-off continued in a new session starts at its first request
- **GIVEN:** a terminal session that wrote a hand-off at 170K, and a new `faber-cache open` session that continued it with a first request at 60K
- **WHEN:** the day report runs
- **THEN:** the new session's 60K request is the new start, and no request of the old session after its summary turn is counted in the pair
