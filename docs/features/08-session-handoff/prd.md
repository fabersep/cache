---
id: feature.session-handoff.prd
type: prd
feature: session-handoff
status: approved
last_updated: 2026-12-18
---

# Session Hand-off — Product Requirements Document (PRD)

> **Purpose:** how a developer moves one long task to a fresh session that starts from the cached project context, in the terminal (`faber-cache open`, [feature 05](../05-claude-usage/prd.md)) and in the desktop app (a fork of the morning base, [feature 06](../06-claude-desktop-base/prd.md)): a warning when a session reaches its hand-off point (computed for each session; on Opus 5.5 about 165K of context for a fork of a 50K base), a `faber-handoff` skill that writes a short summary of the task, and a `faber-continue` skill that reads it in the new session. Verification: [acceptance_criteria.md](acceptance_criteria.md) (`AC-XX`). Facts: [session-length research](../../research/2026-12-12-session-length.md).

---

## 1. Capability Scope Matrix

| Capability | Target Release | Priority | Primary User / Caller | Status |
| :--- | :--- | :--- | :--- | :--- |
| **`faber-cache handoff`** command: hand-off file path and leave-out list, newest hand-off | `v0.6` | `P1` | The skills | `Draft` |
| **`faber-handoff` and `faber-continue` skills** in the Claude plugin (terminal and desktop app) | `v0.6` | `P1` | Developer | `Draft` |
| **Context-size warning, desktop**: the status band (feature 06 `FR-05.6`) | `v0.6` | `P1` | Developer in the desktop app | `Draft` |
| **Context-size warning, terminal**: a status line for `faber-cache open` sessions | `v0.6` | `P2` | Developer in the terminal | `Draft`; research gate `R-01` |
| **Docs**: when to move on, and why `/compact` is or is not enough on each surface | `v0.6` | `P1` | Developer | `Draft` |
| **Hand-off point per session**: the warning point computed from the cost model for each session (start size, growth per request, model prices) in place of a fixed 150K | `v0.11` | `P1` | Developer on both surfaces | `Draft` |
| **Hand-off records**: one record line when a hand-off is written and one when it is continued, so the day report (feature 12 `FR-09`) finds hand-off pairs by itself | `v0.13` | `P2` | Maintainer, the benchmark | `Draft`, awaiting approval |

---

## 2. Problem Statement & Value

### 2.1 Problem
Every request reads the whole session from cache, so a long session gets dearer with each message. Before this tool, starting a new session meant writing the project context again, so letting one session grow to 400K or 500K tokens was reasonable. With the project context cached, a new session reads it at the cache-read price, and moving on costs mostly the summary of the task. With a 50K base on Opus 5.5 prices the cheapest point to move one task on is about 150K of context, and 150K to 200K is within a few percent of it; without a base the same model gives about 250K to 450K ([research](../../research/2026-12-12-session-length.md)). Developers do not see their context size, do not know the new point, and write long summaries that copy files the new session already has.

### 2.2 Expected Outcome
- A new, unrelated task always starts in a new session from the cached context (a fork of the base in the app, `/clear` or a new `faber-cache open` in the terminal).
- When one task's session reaches its hand-off point (`FR-05.5`: on Opus 5.5 at 10K growth a request about 105K to 115K above the session's start, so about 165K for a desktop fork of a 50K base and about 215K for a 100K start; more for faster growth; below 100K on Haiku 5.5), the developer sees a warning that moving on is cheaper from there. If they choose to move on, they run `faber-handoff`, start the new session, run `faber-continue`, and go on with each request reading the cached context plus a 2K to 3K summary. Keeping the session, or keeping it warm over a break (feature 06 `FR-06`), stays their choice (`OQ-01`).
- The developer always knows where the summary is and when it goes away: `faber-continue` removes it once read, and an unused one is removed after 7 days.
- The summary never copies the cached project files (master PRD, architecture, `CLAUDE.md`, `AGENTS.md`, the memory index).

### 2.3 How each surface moves on

| | Terminal (`faber-cache open`) | Desktop app (morning base) |
| :--- | :--- | :--- |
| Where the project context sits | In the system prompt (`--append-system-prompt-file`) | In the base's history (loaded with `Read`) |
| New session for the same task | `/clear` in the same session, or a new `faber-cache open` | The app's Fork action on the **base** (not on the long fork) |
| Cost of moving on | The summary only | The summary plus the fork's own notes (about 2.5K written) |
| `/compact` | Keeps the project context: compaction keeps the system prompt, which Claude Code renders again from the same launch flags and the same packet file (reasoning from the snapshot documentation; `R-02`). A guided `/compact` is an acceptable alternative; `faber-handoff` gives a summary file and the leave-out rules | Loses it: the packet files are part of the summarized history, and the compacted session no longer starts from the warm base. Use `faber-handoff` |
| Warning at the hand-off point | Status line (`R-01`) | Status band (feature 06 `FR-05.6`) |

---

## 3. Explicit Non-Goals

- **NG-01:** the tool never forks, clears, compacts or starts a session for the developer; the developer takes that step (feature 06 `NG-01`).
- **NG-02:** no automatic summary: the summary is written only when the developer runs `faber-handoff`.
- **NG-03:** headless runs (`faber-cache run`, MCP) get no hand-off; their tasks are short.
- **NG-04:** the product reads no Claude Code or app internal files to write a summary, and no message content at all (feature 05 `NG-06`, feature 06 `NG-04`); the summary comes from the model in the session. A session's size comes from documented outputs or, in the desktop app, from the last request's size feature 06 `FR-05.4` records.
- **NG-05:** the developer's settings files are not changed (feature 05 `NG-03`).

---

## 4. Functional Requirements

### FR-01: Hand-off command
1. `faber-cache handoff --project <p>` prints the path of a new hand-off file under the cache home (`handoffs/<project key>/`, the file name holding the time) and the leave-out list: the files of the project's packet (feature 05 `FR-01`) and the files Claude Code loads into every session by itself (entry files with their imports, the memory index). It creates the folder, not the file.
2. Run in a recorded desktop base session with a packet (its `CLAUDE_CODE_SESSION_ID` is a morning base's, feature 06 `FR-03.5`), it exits with an error that the base needs no hand-off and creates nothing. A base with no packet (feature 06 `FR-06`, a long session kept warm) is a task session: the hand-off works there, and its next step names a fork of the project's newest current morning base on the same model (by start time; with several, the newest, named by its session title or start time); with no such base, it says to start one with `faber-cache-base` first.
3. `faber-cache handoff --latest --project <p>` prints the path of the project's newest hand-off file; `--id <name>` prints a given one. With none, it exits with an error that there is no hand-off for the project and prints no path.
4. **Clean-up of old hand-offs:** there is no daemon or timer (master PRD `NG-05`); the clean-up runs inside commands that already run. Each `faber-cache handoff` call (any option), each `faber-cache desktop-base` and each `faber-cache open` lists the cache home's `handoffs/` folder and removes hand-off files of any project older than 7 days (by the time in the file name). It only lists one folder, so it adds no noticeable time; a failure to remove is ignored and retried on the next call.
5. `--latest` and `--id` never remove the file they print (the 7-day clean-up of `FR-01.4` still runs). `faber-cache handoff --done <id or path> --project <p>` removes that one hand-off file of the project and no other named file (the 7-day clean-up still runs); a name that is not a hand-off of the project is refused.

### FR-02: `faber-handoff` skill
1. The skill runs `faber-cache handoff --project .`, writes the summary to the printed path with `Write`, and replies with where the summary is saved (the path), that `/faber-continue` in the new session reads it and then removes it, that an unused summary is removed after 7 days, and the next step for the surface it runs on, in one line: in the desktop app "fork the base (not this session), then run `/faber-continue` as its first message"; in the terminal "run `/clear`, then `/faber-continue`" (or the same in a new `faber-cache open`).
2. **The summary holds** the task's goal, the decisions made and why, the current state (what is done, what changed and where, the branch or PR), the open steps, and facts found that are in no file (commands that worked, causes ruled out). It aims at 2K to 3K tokens and at most about 4K.
3. **The summary leaves out** the content of every file on the leave-out list (for a FaberSEP project master PRD, architecture, `CLAUDE.md`, `AGENTS.md`, the memory index): the new session already holds them and reads them from cache. It may name such a file or a section of it. Other files are named by path, not pasted.
4. On an error from the command (for example in the base) the skill shows it and writes nothing.

### FR-03: `faber-continue` skill
1. Run as the first message of the new session, it runs `faber-cache handoff --latest --project .` (or `--id` when the developer names one), reads the file with `Read`, and says in one line which task it continues and the first open step.
4. Only after the `Read` succeeded it runs `faber-cache handoff --done <id> --project .`, so the used summary is gone and a later `--latest` cannot pick it again; the content is in the new session. If the read failed, the file stays.
2. With no hand-off for the project it says so and stops.
3. It sets the session's title to the task's short name from the summary followed by "(cont.)", through the app's session title tool in the desktop app (feature 06 `FR-07.4`); in the terminal it sets nothing.

### FR-04: Packaging
1. Both skills ship in the FaberSEP Cache Claude plugin (feature 06 `FR-01`), which Claude Code loads in the terminal as well as in the desktop app; the plugin's description and README say it serves both. The command is `faber-cache handoff` (not desktop-only).

### FR-05: Context-size warning
1. The warning threshold is the session's hand-off point, computed for each session (`FR-05.5` to `FR-05.8`). When the developer sets `handoffWarnAt` in the plugin's settings file (`~/.faber/cache/desktop-plugin.json`), that fixed number replaces the computed point on both surfaces, the Haiku cap (`FR-05.6`) included. (Until `v0.11` the threshold was a fixed 150,000.)
2. A session's context is its last request's cache read, cache write and input together, as a documented output reports it.
3. **Desktop app:** the status band shows it (feature 06 `FR-05.6`).
4. **Terminal:** `faber-cache statusline` prints one line for Claude Code's `statusLine` setting: the context size with the hand-off point (`FR-05.8`), and at or above the point the warning "same task: /faber-handoff, then /clear and /faber-continue; new task: /clear". `faber-cache open` sets it for its own session only, through the per-run settings it already passes (feature 05 `FR-02.2`), and only when the developer has no status line of their own; otherwise it sets nothing and the docs show how to call `faber-cache statusline` from the developer's own status line script. Below the point it prints the context and the point; when the status line input reports no usage it prints nothing. Built only if `R-01` confirms a documented status line field for the current context.
5. **Hand-off point (`v0.11`):** the best point of the cost model ([research](../../research/2026-12-12-session-length.md) §1) with no idle breaks (`p` = 0), worked out in this order: the growth part `g = sqrt(2 · R · d / r)`; `g` kept between 60K and 200K, so a tiny or huge `d` cannot put the warning at once or never; the point `C* = B + g`, rounded to the nearest 5K (a half rounds up); then the price-step cap (`FR-05.6`). Inputs:
   - `B`, the session's start: the context of its first own request (desktop: the `FR-05.4` first request of the fork or no-packet base; terminal: the context of the first status line call whose `prompt_cache` is an object, since before a fork's first message `prompt_cache` is null and the usage repeats the base's last request (feature 11 `R-04`); while it is null the line prints the context alone, with no point, and writes no file; when the input has no `prompt_cache` field at all, the first call that reports usage).
   - `n`, the session's own requests since its start or last restart: desktop, the request count `FR-05.4` records minus the count at the start or last restart, plus 1 (the start's count is 1); terminal, `prompt_cache.requests` from the status line input (main-conversation requests only, feature 11 `R-04`; a request that leaves the context unchanged still counts) minus the counter at the start or last restart, plus 1, or, when the input has no `prompt_cache` field, the number of calls since the start whose context differed from the previous call's, plus 1.
   - `d`, growth per request: `(C - B) / (n - 1)`, where `C` is the current context, once `n` is at least 4; 10K before that. A negative `d` counts as 0 (the 60K floor then applies).
   - `r`, the cache-read ratio of the model family of the session's latest request in `data/list-prices.json` (0.05 for Opus 5.5 and Sonnet 5.5). A model not in the table uses read 0.1, write1h 2 and output 5, and no price step.
   - `R`, the cost of moving on in input-token units: a 4K summary written as output and to the 1-hour cache, `(output + write1h) · 4K`, plus in the desktop app the new fork's own notes, `write1h · 2.5K`. On Opus 5.5 prices: 33K units in the app, 28K in the terminal.
   - **Restart:** when the current context is below `B` (a `/compact`, or a `/clear` that keeps the session ID) or the terminal request counter goes down, the session starts again: `B` becomes the current context and `n` 1. The restart's start and counter are kept with the session's inputs (desktop: the `Stop` hook's record; terminal: the session file), so later calls, and the band after an app restart, count from it.
   - **Model switch:** the point follows the model of the latest request (a switch to Haiku 5.5 brings its cap at once); `B` and `n` stay.
   - Worked examples (`d` = 10K): desktop, Opus 5.5, `B` = 50K gives 165K, `B` = 100K gives 215K; desktop, a model at read 0.1, `B` = 50K gives 130K; terminal, Opus 5.5, `B` = 50K gives 155K; desktop, Opus 5.5, `B` = 52K and `d` = 1K gives 110K (growth part held at 60K, then rounded).
6. **Price step (any model family; Haiku 5.5 today):** a model family whose list price rises above a prompt size (`priceStepAbove` in `data/list-prices.json`; Haiku 5.5: 100,000 tokens, five times the price) caps the point at 95% of that size (95K on Haiku 5.5), whatever `FR-05.5` gives. When the cap applies, the warning names the family and the size (on Haiku 5.5: "Haiku price rises above 100K"). Nothing in the rule is specific to one model: another family gets the same cap by setting `priceStepAbove` in the table. A session whose start is already at or above the cap shows the warning from its first request. The table gains a Haiku 5.5 family (its ratios and dollar price, list prices checked 2026-12-12), which `stats` also uses (feature 07 `FR-05`) at its base price: `stats` does not apply a price step, so a request above the step is counted at the lower price (`OQ-03`). Assumed: the step counts the whole prompt, cache reads included (research note §2).
7. **Where the inputs live:** desktop, the `Stop` hook works the point out from what `FR-05.4` records for the session (first request, last request size, request count) plus the model of the last request (a new field), and stores it with the session's usage as the point and its inputs; the band reads it. Before the session's first `Stop`, and for a record made before these fields existed, the band uses 150K, capped by the price step when the model of the request it observed is a price-step model; when the observed request names no model, it uses the base's recorded model, so a fork that switched to Haiku 5.5 before its first turn ended shows the cap only from that turn's `Stop` (a known limit). Terminal, `faber-cache statusline` keeps one small file per session under `statusline/<session id>.json` in the cache home (start, counter at the start or last restart, last context, request count, model, last write time); a file counts as valid only when start, counters and last context are non-negative numbers and the model is text; only session IDs of letters, digits and dashes get a file. Files whose last write is more than 7 × 24 hours old are removed by the same clean-up as hand-off files (`FR-01.4`), which removes nothing else from `statusline/`. Neither keeps message content.
8. **What the developer sees:** below the point, the context and the point (`context ~120K of ~165K`); at or above it (the point included), the context, the point and the warning (`context ~170K, hand-off point ~165K: same task: ...`). The desktop band (feature 06 `FR-05.6`) also says how the point was worked out: "start 50K, +10K a request, Opus 5.5", or "set in settings" when `handoffWarnAt` is set, or the Haiku cap. Before `d` is measured (`n` below 4) the point is marked as an estimate (`context ~58K of ~155K (estimate)`).
9. **Bad inputs:** a status line input with no session ID, or with a session ID that is not letters, digits and dashes, gets no file and a point from that call alone (start = current context, an estimate). A session file that cannot be read or parsed, or is not valid (`FR-05.7`), is replaced, and the session restarts at the current call (`n` 1, an estimate). A `handoffWarnAt` that is not a positive whole number is ignored, and the computed point applies. None of these stops the line or the band from drawing.

### FR-06: Docs
1. The README says when to move on (new task: always; same task: at the hand-off point the warning computes for the session, on Opus 5.5 about 105K to 115K above its start at 10K growth a request, below 100K on Haiku 5.5), what the summary holds and leaves out, and for each surface what `/compact` does (§2.3), with the cost model linked.

### FR-07: Hand-off records (`v0.13`)
1. Each `faber-cache handoff --project <p>` that prints a new path (`FR-01.1`) appends one **hand-off record** to the cache home's monthly record file: kind `handoff`, event `written`, the time, the project key (the main checkout, as hand-off files use), the model when the command environment names one (else none), the hand-off ID, the surface the command's next step was worked out for (`desktop` or `terminal`), and the calling session's ID from `CLAUDE_CODE_SESSION_ID` (none when it is unset).
2. Each `faber-cache handoff --done <id or path> --project <p>` that removes a hand-off (`FR-01.5`, `FR-03.4`) appends one hand-off record with event `continued`: the time, the project key, the hand-off ID, the calling session's ID, and the summary file's size in bytes, taken just before it is removed.
3. A record holds no summary text, no path and no file names. A session ID that is not letters, digits and dashes is recorded as none.
4. A refused call (the desktop base of `FR-01.2`, a name that is not a hand-off of the project) and the read-only calls (`--latest`, `--id`) write no record.
5. A failed append never fails the command: it prints one warning on standard error and goes on, as desktop records do (feature 07 `FR-02.3`).
6. Every reader of the record files other than the day report (`stats`, `status`, `doctor`, `report`, the desktop usage backfill) skips hand-off records; no total, count or saving changes because of them.
7. The 7-day clean-up (`FR-01.4`) writes no record: a hand-off with a `written` record and no `continued` record was not continued.

---

## 5. Primary User / Execution Flow

```mermaid
flowchart TD
    A["Working on one task"] --> B{"Warning: hand-off point reached?"}
    B -->|"No"| A
    B -->|"Yes, new task"| N["Desktop: fork the base. Terminal: /clear"]
    B -->|"Yes, same task"| C["/faber-handoff: summary file, cached files left out"]
    C --> D{"Surface"}
    D -->|"Desktop"| E["Fork the base"]
    D -->|"Terminal"| F["/clear, or a new faber-cache open"]
    E --> G["/faber-continue reads the summary"]
    F --> G
    G --> A
```

---

## 6. Edge Cases & Failure Modes

| Condition | Expected System Response |
| :--- | :--- |
| **`faber-handoff` run in the desktop base** | Refused; nothing written (`FR-01.2`) |
| **`faber-continue` with no hand-off for the project** | Says so and stops (`FR-03.2`) |
| **Desktop: the developer forks the long fork instead of the base** | The new session still carries the long history; the skill's reply says to fork the base |
| **Terminal: the developer has their own status line** | `open` does not replace it; no warning unless the developer calls `faber-cache statusline` from it (`FR-05.4`) |
| **Terminal: packet file changed during the session** | After `/clear` or `/compact` the new prompt holds the new packet and is written once; the hand-off still applies |
| **Status line or band reports no usage** | No warning (`FR-05.4`, feature 06 `FR-05.6`) |
| **Fewer than 4 requests in the session** | The point uses 10K growth per request and is marked as an estimate (`FR-05.5`, `FR-05.8`) |
| **Model not in the price table** | Read 0.1, write1h 2, output 5, and no price step (`FR-05.5`) |
| **Context drops below the start (`/compact`, `/clear` keeping the session ID)** | The session starts again from the current context (`FR-05.5`) |
| **Model switched during the session** | The point follows the latest request's model; `B` and `n` stay (`FR-05.5`) |
| **Desktop session before its first `Stop`, or an old record** | 150K, capped when the observed request's model (or, when it names none, the base's model) has a price step (`FR-05.7`) |
| **No or odd session ID, garbled session file, bad `handoffWarnAt`** | One-call estimate, file replaced, or setting ignored; the line still draws (`FR-05.9`) |
| **Session starts at or above the Haiku cap** | The warning shows from the first request and names the price step (`FR-05.6`) |
| **`handoffWarnAt` set** | The fixed number wins on both surfaces, the Haiku cap included (`FR-05.1`) |
| **Terminal session file cannot be written** | The status line uses the current context as the start for that call and the 10K fallback; the line still prints (`FR-05.7`) |
| **Two tasks of one project hand off on the same day** | Each writes its own file; `faber-continue` takes the newest, `--id` picks another |
| **Hand-off files older than 7 days** | Removed by the next `handoff`, `desktop-base` or `open` call (`FR-01.4`) |
| **A hand-off is continued** | `faber-continue` removes it after reading it (`FR-03.4`); a hand-off never continued stays until the 7-day clean-up |
| **`faber-continue` cannot read the file** | The file stays; nothing is removed (`FR-03.4`) |
| **Hand-off record cannot be appended** | One warning on standard error; the hand-off itself goes on (`FR-07.5`) |
| **`handoff` run with no session ID in the environment** | The record holds no session; the day report lists the hand-off as unpaired (feature 12 `FR-09.4`) |
| **`/compact` in a desktop fork** | Not this tool's action; the docs explain it drops the packet files and the warm base |

---

## 7. Open Questions & Dependencies

| ID | Question / Dependency | Impact | Status |
| :--- | :--- | :--- | :--- |
| **R-01** | Does Claude Code's documented `statusLine` input report the current context (last request's usage) in an interactive terminal session? | `FR-05.4` | `Answered` (2026-12-12): yes; `context_window.current_usage` is the last request, its sum the context; zeros after `/compact` and absent after `/clear` until the next request ([research](../../research/2026-12-12-feature08-terminal-gates.md) §1) |
| **R-02** | In a `faber-cache open` session, does the first request after `/clear`, and after `/compact`, read the packet from cache? | §2.3, `FR-02.1` | `Answered` (2026-12-12): yes, both; the first request read what a new `open` session reads (matched control), and only the messages part was written again ([research](../../research/2026-12-12-feature08-terminal-gates.md) §2) |
| **R-03** | In a desktop fork, what does `/compact` keep of the base's `Read` results, and what does its first request write? | §2.3, docs | `Answered` (2026-12-18, [research](../../research/2026-12-18-desktop-guard-and-compact-gates.md)): the summary keeps none of the packet files' text and the model can no longer quote them; the first request after the compact reads only the app's head (19,614) and writes 37,394 (about half of a ~69K base), against about 1K for a new fork. A hand-off to a new fork is the cheaper way on |
| **D-01** | Feature 06 band (`FR-05.6`) and plugin (`FR-01`) | `FR-04`, `FR-05.3` | Feature 06 change in the same PR |
| **OQ-01** | Is the hand-off the default path for a long session, over keeping it warm (feature 06 `FR-06`)? | §2.2, `FR-05` | `Closed` (owner, 2026-12-12): no default; both are the developer's choice. The tool only warns at the threshold, with the cheaper point from the cost model (feature 06 `OQ-03`) |
| **OQ-02** | Are hand-off files removed after 7 days, and who removes them? | `FR-01.4`, `FR-01.5`, `FR-02.1`, `FR-03.4` | `Closed` (owner, 2026-12-12): yes, after 7 days, and the developer is told where the summary is and when it goes. `faber-continue` removes it once read; the 7-day clean-up runs inside `handoff`, `desktop-base` and `open`, with no daemon |
| **OQ-03** | Does `stats` (feature 07) price Haiku 5.5 requests above 100K at the higher step price, or all at the base price? | `FR-05.6`, feature 07 `FR-05` | `Closed` (owner, 2026-12-17): base price; the step belongs to one model, and the stats are a general estimate |

---

## 8. What is measured to prove it

1. `R-02` and `R-03` on the cheapest model, recorded under `docs/research/` and in the findings ledger.
2. One hand-off per surface (manual check): the summary is under about 4K tokens, names but does not copy the leave-out files, and the new session's first request reads the cached context (desktop: the whole base; terminal: the packet, against a control).
3. Hand-off records (`FR-07`): tests against the fake engine; the first real use is the day report of feature 12 `FR-09`.

---

## 9. Review & Approval Record

> One row per event, appended at the end, never rewritten. **Kind:** `discussion`, `waiver` or `approval`. Rules: `rules/documentation-rules.md` §6.

| Date | Kind | Scope | Author model | Reviewer model | Outcome | Ledger |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 2026-12-12 | discussion | whole spec | claude-opus-5-5 | gpt-6.2-sol | budget | private |
| 2026-12-12 | discussion | whole spec | claude-opus-5-5 | gemini-4-neon-medium | done | private |
| 2026-12-12 | waiver | §2.2, FR-01.4, FR-01.5, FR-02.1, FR-03.4, §6 clean-up rows, OQ-01, OQ-02, AC-05, AC-18 to AC-21: edits made after the two reviews | — | — | owner: written from the owner's own answers; no further review round needed | private |
| 2026-12-12 | approval | whole spec (`v0.6` build), with feature 06 `FR-05.6`, `AC-57` to `AC-59`, `AC-65`, `AC-66` | — | — | approved by the owner; `R-03` stays open and the README marks the desktop `/compact` row as not yet measured | private |
| 2026-12-17 | discussion | FR-01.5, FR-05.1, FR-05.4 to FR-05.9, FR-06.1, §1, §2.2, §2.3, §4, §6, OQ-03, AC-07, AC-08, AC-16, AC-22 to AC-47; feature 06 §2.2, FR-05.6, §4, §6, AC-57, AC-58, AC-65 | claude-opus-5-5 | gpt-6.3-astra (high) | stalemate | private |
| 2026-12-17 | waiver | OQ-03, FR-05.6 (`stats` at base price; price step generic per family): the item left with the owner by the 2026-12-17 discussion | — | — | owner: answered OQ-03 (base price; model-specific, general estimate) | private |
| 2026-12-17 | approval | FR-01.5, FR-05.1, FR-05.4 to FR-05.9, FR-06.1, §1, §2.2, §2.3, §4, §6, OQ-03, AC-07, AC-08, AC-16, AC-22 to AC-47 (`v0.11` build, with feature 06) | — | — | approved by the owner | private |
| 2026-12-18 | discussion | FR-07, §1 hand-off records row, §6 two hand-off record rows, §8 item 3, AC-48 to AC-54 | claude-opus-5-5 | gemini-4-neon-medium | done | private |
| 2026-12-18 | approval | FR-07, §1 hand-off records row, §6 two hand-off record rows, §8 item 3, AC-48 to AC-54 (`v0.13`) | — | — | approved by the owner | private |
