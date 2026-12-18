---
id: feature.usage-stats-card.prd
type: prd
feature: usage-stats-card
status: in_review
last_updated: 2026-12-18
---

# Usage Stats and Share Card — Product Requirements Document (PRD)

> **Purpose:** Defines the intended behavior, user goals, functional requirements (`FR-XX`), boundaries, and edge cases for local usage stats across the terminal, runner and desktop routes, daily and weekly summaries, and an anonymous share card (**WHAT** and **WHY**). Verification scenarios live in [acceptance_criteria.md](acceptance_criteria.md). Builds on the run records and `stats` of [feature 01](../01-shared-base-sessions/prd.md) (`FR-09`) and on the desktop base of [feature 06](../06-claude-desktop-base/prd.md). This is the "Benchmark card" planned in the [master PRD](../../master-prd.md) §5.

---

## 1. Capability Scope Matrix

| Capability | Target Release | Priority | Primary User / Caller | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Desktop activity history** (base starts, pings, forks, stops kept as records) | `v0.6` | `P0 (Must Have)` | Developer using the desktop base | `Built` (2026-12-12) |
| **Desktop fork usage** (each fork's first request read from the engine's own session files) | `v0.6` | `P0 (Must Have)` | Developer using the desktop base | `Built` (2026-12-12) |
| **Daily and weekly summary** (`faber-cache stats --today`, `--week`) | `v0.6` | `P0 (Must Have)` | Developer with many agents | `Built` (2026-12-12) |
| **Conservative saving for the desktop route** | `v0.6` | `P0 (Must Have)` | Developer, maintainer | `Built` (2026-12-12) |
| **Anonymous share card** (`faber-cache stats --card`) | `v0.6` | `P1 (Should Have)` | Developer who shares results; maintainer who publishes them | `Built` (2026-12-12) |
| **Share card in the README** (how to make a card) | `v0.6` | `P2 (Nice to Have)` | Developer | `Built` (2026-12-12) |
| **Start saving against fresh sessions** (the headline desktop saving, `FR-04.7` to `FR-04.10`; card format 2) | `v0.7` | `P0 (Must Have)` | Developer, maintainer | `Built` (2026-12-12) |
| **Active and legacy terminal `open` sessions in `stats`** | `v0.9` | `P1 (Should Have)` | Developer in the terminal | `Built` (2026-12-14) |

---

## 2. Problem Statement & Value

### 2.1 Problem
- `faber-cache stats` covers the terminal and runner routes (records written by `run`, `open`, `warm`), but the desktop base writes no records: only counters in its base list (ping count, fork session IDs, last prompt times). A replaced base keeps no history of its own beyond those counters.
- Nothing records how much a desktop fork actually read from cache. The desktop hooks carry no token usage, so the desktop saving is unknown, not even estimated.
- `stats` filters by `--since` only. A developer cannot ask "what did today give me" or "this week" in one short command, and the output is grouped per project and profile, with no total.
- The project is about to be shared with other developers. To show real savings (for example in the README), the maintainers need a short, anonymous summary that a user can copy and send, without paths, project names, session IDs or machine names.

### 2.2 Expected Outcome
- One command shows, for today or the last seven days: how many desktop bases were started, how many forks were made, how many pings were sent, how much of each fork's start came from cache, how many terminal and runner runs there were, what it all cost, and a conservative saving, as tokens and as dollars at list price.
- Another flag prints a short anonymous card. The user sees it and, if they want, copies it and sends it wherever they choose.
- Everything stays on the developer's machine; this tool sends nothing anywhere.

---

## 3. Explicit Non-Goals

- **NG-01 (No upload, no telemetry):** the tool never sends stats or cards over the network, not even optionally. Sharing is the user copying the card by hand.
- **NG-02 (No collection channel):** there is no service, issue, form or publishing step for cards; a user who wants to share a card copies it and sends it wherever they choose.
- **NG-03 (No message content):** stats read only token counts, session IDs, request identities, times and model names from the engine's session files, never prompts, replies, file contents or tool output.
- **NG-04 (Claude Code only for desktop usage):** desktop fork usage is read for Claude Code session files only; other engines' desktop apps are out of scope.
- **NG-05 (No exact desktop saving):** both desktop savings are estimates: the start saving (`FR-04.7`) prices a fresh session from the fork's own first request, and the floor (`FR-04.2`) counts only the packet's share. The app's own shared head, which every new session reads from cache anyway, is never counted as saved.
- **NG-06 (No history before this version):** desktop pings and stops before this version are known only as the counters already in the base list; bases still listed are read once for their forks (`FR-02.4`), older activity is not reconstructed.
- **NG-07 (macOS only for desktop usage):** desktop fork usage is read on macOS; Windows is not covered in this version (no Windows machine to verify on).

---

## 4. Functional Requirements

### FR-01: Daily and weekly summary
1. `faber-cache stats --today` covers the current local calendar day; `faber-cache stats --week` covers the last seven local calendar days including today. The existing `--since YYYY-MM-DD` and `--project <dir>` keep working; `--today`, `--week` and `--since` exclude each other.
2. The summary starts with one total block for the period across all projects and routes:
   - desktop: bases started, forks made, pings sent, forks whose usage is known, and the mean share of a fork's first request read from cache;
   - terminal and runners: runs, runs that started from a base or packet, builds, warm-ups, and interactive `open` sessions (including currently active terminal `open` forks alongside completed ones with an active count shown when greater than zero, deduplicated by fork identifier so a closing fork is never counted twice, and filtered by launch time under `--today`, `--week` and `--since`; dead live entries with no final record are dropped, subject to `OQ-06`);
   - cost: what the period paid and the saving, as input-token equivalents and as dollars at list price (`FR-05`): for the desktop route the start saving first (`FR-04.7`: what the starts cost with the base against fresh sessions, and the share saved), then the floor (`FR-04.2`); for the terminal route the saving of feature 01 `FR-09.6`. Interactive `open` session totals are excluded from paid cache overhead in every route (including legacy `system-prompt` `open` records, which are counted in `opens` and in first-request cache read and write totals).
3. Under the total, one block per project in the same plain words as today's `stats` output; desktop activity appears as its own route in that project's block, and a terminal-base row shows its active open count when at least one fork is running.
4. With no activity in the period, the command says so in one line and exits with status 0.
5. `--json` prints the same summary as one JSON object (period, totals, per-project rows including an active-opens count, unknown counts).
6. `faber-cache stats` with no period flag keeps its current behavior, adds the desktop route to each project's block, and includes currently active terminal `open` forks alongside completed records.
7. If the period includes interactive opens, count them separately and say their savings are not calculated, even with missing usage. When other routes contribute savings, identify that scope. Never report no starts solely because the interactive savings are unknown.

### FR-02: Desktop activity history
1. These desktop events each append one line to the host-local records (the same monthly files as feature 01 `FR-09.1`): a base recorded (`faber-cache desktop-base`), a ping attempt, a fork's first prompt, a keep-warm stop (end time, fork stop, error), a base replaced, and a base turn end (written by the `Stop` hook at the end of each turn of a base, so a ping's wake has an end).
2. Each line holds the time, project, model, the desktop base's ID, the session ID it concerns, and the event kind. A fork's line also holds the base it was forked from.
3. Writing a record never changes what the desktop commands print or how long they take beyond a file append; a failed append is reported on standard error and the command still succeeds.
4. The first time `stats` runs after an upgrade, bases still in the base list add one "base recorded" line each and one "fork first prompt" line per listed fork session (time unknown is recorded as the base's start time and marked `backfilled`); this happens once per base.

### FR-03: Desktop usage from session files
1. For each recorded desktop base, fork and ping, `stats` uses the counts feature 06 `FR-05.4` recorded and, for what those lack, reads the engine's own session file for that recorded session at the path the `Stop` hook gave, if present, taking only session IDs, request identities (to count a request once), request times and token counts: input, cache write (with the one-hour part when given), cache read and output (feature 05 `NG-06`). A session with no hook record (for example a backfilled base) and no readable file is `unknown`; when the file is gone but hook records exist, the recorded numbers are used and only what needs the file (ping wakes) is `unknown`.
2. A **request** is counted once even when the session file repeats it across several lines.
3. For a fork, its **own requests** are the requests whose session ID is the fork's (requests copied from the parent's history carry the parent's ID and are never counted for the fork); the **first own request** is the earliest of them. A recorded or backfilled time is never used to pick requests; when no request carries the fork's session ID, its usage is `unknown`.
4. For a ping, its cost is every request in the base's session file from the ping's recorded time up to the base's next `Stop` hook record, which ends that wake (measured: 2 requests for a ping, 1 for a stop, feature 06 `FR-03.3`); a wake whose requests cannot be found is `unknown`.
5. For the base, the **head** is its first request's size and cache read, and the **packet load** is the size of its last request in the skill's turn minus the size of its first request, both as recorded by feature 06 `FR-05.4`; this measures the packet (plus the skill's own short command output, a list of paths) only when the skill's turn was the session's first, as recorded (feature 06 `FR-05.4`); a sub-base (feature 06 `FR-02.7`) reads no packet files, so it takes its parent base's head and packet size (or the byte estimate when the parent's is unknown) for its forks' saving and adds no packet load cost of its own; for a base refreshed in a session that already held other work, the packet size is estimated from bytes (`FR-03.8`). No tool names, message text or file names are read to find it. A base with no packet (feature 06 `FR-06`) has no packet saving: its forks and pings are listed apart as kept-warm sessions with their costs, and add nothing to and take nothing from the packet saving.
6. Results are cached under the cache home by session ID and file size, so a later `stats` reads only files that grew.
7. A missing, unreadable or unrecognized session file never fails `stats`: that session's usage is `unknown`, counted in the summary's unknown count, and left out of every sum, mean and saving.
8. When the packet load cannot be measured, the packet size is estimated from the packet's bytes at 4 bytes per token and marked `estimated` wherever it is used.
9. When no session file of a recorded desktop session could be read in the last 7 days, `faber-cache doctor` says desktop usage could not be read and names the Claude Code version.

### FR-04: Saving
1. Terminal and runner routes keep the saving of feature 01 `FR-09.6`.
2. For the desktop route, each fork with known usage saves `clamp(fork's first-request cache read − head read, 0, packet tokens) × (1 − cache-read ratio)` input-token equivalents: the packet read from cache instead of sent as fresh input. The **head read** is the cache read of the base's request before the first packet file was read (`FR-03.5`), the part every new session reads anyway; when it is unknown, the saving of that base's forks is `unknown`, not zero.
3. From the desktop route's total saving, the period subtracts the packet load's cost in the base (its cache write) and every ping's cost (input, cache write, cache read and output of the ping's request), so the saving is net of what the base and keep-warm cost.
4. A fork whose first request read less than head plus packet is counted with what it read above the head (a fork that read only the head, a cache miss, saves nothing); a fork with unknown usage adds nothing and is counted as unknown.
5. A net saving at or below zero is shown as "not paid back yet" with the forks, pings and costs that led to it, never as a negative saving.
6. Weights are the model's own price ratios from the shipped price table, as feature 06 `FR-04.4` uses them (for example cache read 0.05 of input on Claude Opus 5.5), so `stats` and `status` agree; feature 01 `FR-09.6` (input 1, cache write 1.25 five-minute or 2 one-hour, cache read 0.1, output 5) is the fallback when the model's prices are unknown. The `0.1` in `FR-04.2` is that model's cache-read ratio.
7. **Start saving (the headline, changed 2026-12-12).** For the desktop route, the period compares what its sessions' starts cost with the base against what the same starts would cost as fresh sessions with the same context:
   - **with the base:** each base started in the period (its own requests up to the end of the turn the skill ran, from the base's session file and its first `base turn end` record), every ping and stop, and every fork's first own request;
   - **as fresh sessions:** for each fork with known usage, a fresh session whose first request has the same size: the app's shared head read from cache and the rest written with a one-hour lifetime, plus the same uncached input. The shared head is the measured desktop value (`DESKTOP_SHARED_HEAD_TOKENS`, 20K; feature 06 §2.3), capped at the request's size;
   - the saving is the difference, in input-token equivalents and dollars at list price, with its share of the fresh-session cost ("starts cost 1.8 instead of 6.5, 72% less").
8. A fork with unknown usage, or of a base whose opening cost is unknown, is left out of both sides of `FR-04.7` and counted as unknown; when a base's opening cost cannot be read, it is estimated as its first request's size plus the packet size (`FR-03.5`) written with a one-hour lifetime, and marked `estimated`.
9. The packet-only saving of `FR-04.2` to `FR-04.5` stays as the **floor**, shown on one line under the start saving; "not paid back yet" (`FR-04.5`) applies to the start saving, and to the floor only when the start saving is also at or below zero.
10. A base with no packet (feature 06 `FR-06`) has no start saving; its forks and pings stay listed apart as kept-warm sessions (`FR-03.5`).

### FR-05: Dollars at list price
1. The package ships a dated table of public list prices per model family (dollars per million fresh input tokens); dollars are input-token equivalents times that price.
2. Every dollar figure says "at list price" and the table's date; a developer on a subscription plan is told in one line that list price is a comparison, not a bill.
3. A model not in the table gets no dollar figure, only input-token equivalents.
4. Terminal and runner rows keep dollars from the engine's own reported cost where feature 01 already has them; the total block uses list price for every route so the routes add up.

### FR-06: Anonymous share card
1. `faber-cache stats --card` prints a card for the chosen period (`--today`, `--week` or `--since`; default `--week`): a few plain lines for a person, then one line of JSON for collecting. The share card counts completed sessions only and excludes still-running interactive `open` sessions (subject to `OQ-05`).
2. The card holds only: card format version (2 from `FR-04.7`; format 1 had no start fields; excluding legacy `system-prompt` `open` totals from `paid` under `FR-01.2` is a bug correction within format 2 with no field or type change), `faber-cache` version, Claude Code version (major and minor), model family or families, number of days in the period and days with activity, number of projects, desktop bases, forks, pings, forks with known usage, mean fork cache-read share, packet size rounded to the nearest thousand tokens (range when several), terminal and runner runs, paid and saved input-token equivalents rounded to the nearest thousand, saved share, the starts' cost with the base and as fresh sessions rounded to the nearest thousand and the start saving's share, and dollars at list price with the table's date.
3. The card holds no project name, path, session or base ID, host or user name, e-mail address, exact time or calendar date.
4. Before printing, the card text is scanned with the same secret and machine-path rules as the packet hygiene scan; a finding blocks the card and names the field.
5. The card ends with one line saying nothing was sent and that the user may copy the card and share it anywhere they choose.
6. The human-readable card distinguishes completed interactive opens from headless runs and identifies the same savings limitation as the summary. Keep format 2 JSON unchanged.

### FR-07: Share card in the README
1. The README, or the user guide it links to, explains how to see the stats (`faber-cache stats --today`, `--week`) and how to make a card (`faber-cache stats --card`), and that the card is shared only by the user copying it, wherever they choose.
2. The card's JSON line is stable within a card format version, so anyone who receives cards can add them up by hand or with a script.

---

## 5. Primary User / Execution Flow

```mermaid
flowchart TD
    A["Developer: faber-cache stats --today / --week / --card"] --> B{"Flags valid?"}
    B -->|No| C["Error naming the conflicting flags, exit 2"]
    B -->|Yes| D["Read records for the period"]
    D --> E["For desktop bases, forks, pings: read token counts from session files (cached)"]
    E --> F["Compute totals, conservative saving, list-price dollars"]
    F --> G{"--card?"}
    G -->|No| H["Print total block + per-project blocks (or JSON)"]
    G -->|Yes| I["Build anonymous card, hygiene scan"]
    I --> J{"Finding?"}
    J -->|Yes| K["Refuse, name the field"]
    J -->|No| L["Print card text + JSON line + how to share"]
```

---

## 6. Edge Cases & Failure Modes

| Condition | Expected System Response |
| :--- | :--- |
| **No records at all** | One line "no activity in this period", exit 0; `--card` says there is nothing to share |
| **Conflicting period flags** (`--today` with `--week` or `--since`) | Error naming the flags, exit 2, nothing printed otherwise |
| **Session file missing or moved** | That session counts as `unknown`; summary shows the unknown count |
| **Session file format changed after an app update** | Same as missing; `faber-cache doctor` says desktop usage could not be read and on which engine version |
| **Fork file holds the parent's copied history** | Only requests carrying the fork's own session ID count for the fork; times never pick requests (`FR-03.3`) |
| **Same request repeated over several lines** | Counted once (`FR-03.2`) |
| **Packet load not measurable** (base read the packet in an unusual order) | Packet size estimated from bytes and marked `estimated` (`FR-03.8`) |
| **Ping failed before the request** | The ping attempt is counted; its cost is zero; no request is matched to it |
| **Net desktop saving at or below zero** | "Not paid back yet" with the numbers that led to it (`FR-04.5`) |
| **Model not in the price table** | No dollars for that model; tokens only (`FR-05.3`) |
| **Card scan finds a path or secret** | Card refused, field named (`FR-06.4`) |
| **Record append fails** (disk full, permissions) | Desktop command still succeeds; warning on standard error (`FR-02.3`) |
| **Period crosses a month** | Both monthly record files are read |
| **Terminal `open` fork still running when `stats` runs** | Counted in `stats` as an active open (filtered by launch time); excluded from `--card`; deduplicated by fork identifier once the final record is written (`FR-01.2`, `FR-06.1`) |
| **Live terminal fork entry whose process died without a final record** | Dropped from `stats` (no fabricated record) and swept on a later `open` (`FR-01.2`) |
| **Legacy `system-prompt` `open` records from before v0.8** | Included in `opens` and first-request cache read/write totals, and excluded from `paid` (`FR-01.2`) |

---

## 7. Open Questions & Dependencies

| ID | Question / Dependency | Impact | Status |
| :--- | :--- | :--- | :--- |
| **OQ-01** | Sharing route for cards | `FR-06.5`, `FR-07` | `Answered` 2026-12-12 (owner): the user runs the command, sees the result and, if they want, copies and sends it wherever they choose; the tool sends nothing |
| **OQ-02** | May the tool read Claude Code's own session files, whose format is not documented? | `FR-03` | `Answered` 2026-12-12 (owner): yes, with `unknown` on any file it cannot read |
| **OQ-03** | Saving baseline for the desktop route | `FR-04` | `Answered` 2026-12-12 (owner): conservative, packet share only, net of base and pings. **Changed** 2026-12-12 (owner) after the first real working day ([research](../../research/2026-12-12-desktop-working-day.md)): the packet-only figure showed about $0.37 for a day whose starts cost 72% less than fresh sessions; the headline becomes the start comparison against fresh sessions (`FR-04.7`), the packet-only figure stays as the floor |
| **GAP-01** | Session files were seen to repeat one request across several lines and to copy the parent's history into a fork's file (checked on one machine, 2026-12-12); recheck on each Claude Code version | `FR-03.2`, `FR-03.3` | `Open`: owner handles it in a separate session |
| **GAP-02** | Where the desktop app keeps session files on Windows is unverified | `FR-03.1` | `Answered` 2026-12-12 (owner): no Windows machine (only a Linux runner); Windows is out of scope for this version (`NG-07`) |
| **OQ-04** | Which repository issue (or form) collects cards, and how a user gives consent to publish | `FR-07.1` | `Answered` 2026-12-12 (owner): none; no collection or publishing step (`NG-02`) |
| **OQ-05** | Should `stats --card` include still-running `open` sessions or only completed ones? Proposed default: completed ones only | `FR-06.1`, `AC-43` | `Closed` (owner, 2026-12-14): completed sessions only |
| **OQ-06** | When a live terminal fork's process dies without writing a final record (e.g. terminal window closed), should `stats` drop it (proposed default) or show it as "ended, usage unknown"? | `FR-01.2`, `AC-41` | `Closed` (owner, 2026-12-14): drop it and sweep on a later `open` |

---

## 8. Review & Approval Record

> One row per event, appended at the end, never rewritten. **Kind:** `discussion`, `waiver` or `approval`. **Scope:** the requirement and scenario IDs covered, an ID-less item by section and first words, or `whole spec`. **Outcome** of a discussion: `done`, `cap`, `budget`, `stalemate`, `stopped` or `error` (only `done` qualifies); a waiver holds the owner's reason, an approval the approver. **Ledger:** a publishable reference, or `private`. Rules: `rules/documentation-rules.md` §6.

| Date | Kind | Scope | Author model | Reviewer model | Outcome | Ledger |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 2026-12-12 | discussion | whole spec | claude-opus-5-5 | gpt-6.2-sol | budget | private |
| 2026-12-12 | discussion | whole spec | claude-opus-5-5 | gemini-4-neon-medium | done | private |
| 2026-12-12 | approval | whole spec (`FR-01` to `FR-07`, `AC-01` to `AC-35`) | — | — | approved by the owner | private |
| 2026-12-12 | approval | `FR-04.7` to `FR-04.10`, `FR-01.2`, `FR-06.2`, `NG-05`, `OQ-03`, `AC-36` to `AC-39` (start saving against fresh sessions; card format 2) | — | — | approved by the owner after the first working-day measurement | private |
| 2026-12-14 | discussion | FR-01.2, FR-01.3, FR-01.5, FR-01.6, FR-06.1, FR-06.2, §1, §6, §7 (OQ-05, OQ-06), AC-40 to AC-43 | gemini-4-neon-medium | claude-opus (medium) | done | private |
| 2026-12-14 | approval | FR-01.2, FR-01.3, FR-01.5, FR-01.6, FR-06.1, FR-06.2, §1, §6, §7 (OQ-05, OQ-06), AC-40 to AC-43 | — | — | approved by the owner with all proposed defaults | private |
| 2026-12-18 | waiver | FR-01.7, FR-06.6, AC-44 to AC-46 | — | — | The owner accepted the two-round design discussion as sufficient and waived a separate text review for this scope. | private |
| 2026-12-18 | approval | FR-01.7, FR-06.6, AC-44 to AC-46 | — | — | The owner approved the scoped requirements and acceptance criteria for implementation. | private |
