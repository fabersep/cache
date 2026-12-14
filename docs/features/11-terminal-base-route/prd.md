---
id: feature.terminal-base-route.prd
type: prd
feature: terminal-base-route
status: draft
last_updated: 2026-12-14
---

# Terminal Base Route and Keep-Warm — Product Requirements Document (PRD)

> **Purpose:** `faber-cache open` in the terminal starts every interactive session as a fork of one managed base session per cache key, instead of a fresh session with the packet in its system prompt, and a single background watcher per key keeps that base warm through idle gaps with a short headless resume request. Verification: [acceptance_criteria.md](acceptance_criteria.md) (`AC-XX`). Facts: [research/2026-12-14-cli-keep-warm-and-fork-gates.md](../../research/2026-12-14-cli-keep-warm-and-fork-gates.md). Changes the `open` row of [feature 05](../05-claude-usage/prd.md) `FR-10`; follows the keep-warm rules of [feature 06](../06-claude-desktop-base/prd.md) `FR-03` where the terminal allows. Replaces an earlier unmerged draft of a terminal keep-warm built on fresh headless pings, which the 2026-12-14 measurement showed cannot warm an interactive session.

---

## 1. Capability Scope Matrix

| Capability | Target Release | Priority | Primary User / Caller | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Terminal base route** for `faber-cache open`: one managed base per key, every session a fork of it | `v0.8` | `P0 (Must Have)` | Developer in the terminal | `Planned` |
| **Terminal keep-warm**: one watcher per key, headless resume ping after 50 idle minutes, until an end time | `v0.8` | `P0 (Must Have)` | Developer in the terminal | `Planned` |
| **Rebuild notice and optional confirmation** (cold, expired, packet changed) | `v0.8` | `P0 (Must Have)` | Developer in the terminal | `Planned` |
| **Terminal base and keep-warm in `status` and the terminal status band** | `v0.8` | `P1 (Should Have)` | Developer in the terminal | `Planned` |
| **Fresh-session route for `open`** (feature 05) | `v0.8` | `P0 (Must Have)` | Developer in the terminal | Removed (owner, 2026-12-14) |
| **`faber-cache run`, `warm` and MCP tools** stay on the system-prompt route (feature 05) | — | — | Orchestrating tool | Unchanged |

---

## 2. Problem Statement & Value

### 2.1 Problem
Since feature 05, `faber-cache open` starts a fresh interactive session with the packet added to the system prompt. Measured on 2026-12-14 (Claude Code 2.1.346, about 37K packet tokens):
- Every fresh interactive session reads the packet but writes Claude Code's own per-session tail again: about 12.3K tokens (skills, MCP tools, user memory), about $0.108 per open on Opus 5.5 list prices. This tail is Claude Code's, not this tool's; it remains even with all user settings off (6.7K).
- Nothing keeps the packet warm through an idle gap of more than an hour (a meeting, lunch), so the next open writes the whole packet again (about $0.40).
- A fresh headless `claude -p` request, even with the same flags, builds a prefix about 520 tokens shorter than an interactive session and reads none of its packet, in either direction. A headless ping therefore cannot keep a fresh-session route warm, and an interactive ping rewrites the 12.3K tail each time (break-even only after 2 to 3 idle hours).

The same measurement showed a cheaper path: an interactive fork of a base session (`--resume <base> --fork-session`) reads 93% of it and writes only 4.5K to 5.0K (about $0.050 per open), and a headless resume of the base (`claude -p --resume <base>`) reads it at 94% and writes 4.3K (about $0.047 per ping), because a resumed session replays the base's own system prompt.

### 2.2 Expected Outcome
- The developer keeps typing `faber-cache open`. The first open of a key builds the base and forks it; every later open forks it directly, at less than half the write of a fresh session.
- One watcher per key keeps the base warm for 4 hours by default (or until a chosen time), sending a ping only after 50 minutes with no session reading the base, so active work costs no ping.
- Every open says in one line whether it forks a warm base or builds one, and why; a developer who wants to decide can ask to be asked first.
- Headless work (`run`, fan-outs, the MCP tools) keeps the system-prompt route, which reads the whole packet with a small write and needs no base.

---

## 3. Explicit Non-Goals

- **NG-01:** no change to `faber-cache run`, `warm`, the MCP tools or the library: they stay on feature 05's system-prompt route. A terminal base is never used by a headless task.
- **NG-02:** no use of a terminal base from the desktop app, and no use of a desktop base (feature 06) from the terminal. The two keep separate records, watchers and commands; stopping one never touches the other.
- **NG-03:** no always-on service. A watcher is started only by `open` or `keep-warm`, has a finite end time, and exits at that time or when stopped; nothing is installed as a login item or system service.
- **NG-04:** no engine other than Claude Code. `agy` keeps its prefix route (feature 04); Codex is out of scope.
- **NG-05:** no reading of Claude Code's session files or message content to detect activity; activity comes from this tool's own records and the documented telemetry event of feature 05 `R-07`.
- **NG-06:** no override of a sleep the developer asks for or a closed lid; after such a sleep the lapse rules (`FR-05.4`) apply.

---

## 4. Functional Requirements

### FR-01: Terminal base route for `open`
1. `faber-cache open` on Claude Code always uses the terminal base route. Feature 05's fresh-session route for `open` is removed (owner, 2026-12-14, `OQ-02`): `open --route system-prompt` is refused with a message that names this feature. `--route fork` keeps feature 01's fork route as before.
2. A terminal base belongs to one cache key: project, model, effort where it splits the cache (feature 05 `FR-09.2`), Claude Code version, packet hash, the fingerprint of the tool list and of the settings that shape the system prompt, and the active login where Claude Code reports it (feature 05 `FR-09.1`). Every key has at most one current terminal base.
3. When the key has no current base, or its base is past its lifetime (`FR-02.1`), `open` builds one: a headless Claude Code session in the project folder, with the packet added to the system prompt and the packet's own files excluded from automatic loading exactly as feature 05 `FR-02.2` does, with the developer's own settings, MCP servers, plugins and skills, and with one fixed short first message. Its session ID, key, packet hash and build time are recorded. The first interactive fork of a new base also writes the interactive part of the prefix (about 11K tokens, once per base); later forks read the whole base (`R-01`).
4. `open` then starts the developer's interactive session as a fork of the base (`--resume <base> --fork-session`) in the project folder, with the developer's own permissions and the flags `open` passes through. A key with a current base is forked directly, with no build.
5. The build and the fork happen under the key's lock (feature 01 `FR-03.2`): a second `open` of the same key that arrives during a build waits for it and forks the new base; it never builds a second one.
6. A failed build (the engine exits with an error or gives no session ID) is retried once; after a second failure `open` says so and starts nothing.
7. A fork that cannot resume the base (the engine reports no such session) drops the base, builds a new one once and forks it; a second failure stops with a clear message.
8. Each build, fork launch and ping is recorded with the key; a headless build and a ping record their first request's input, cache write and cache read (feature 01 `FR-09`). A fork's first request is recorded from the telemetry event of feature 05 `R-07` when it is available, otherwise as unknown.
9. `faber-cache open --print` prints the commands a launch would run (the build when one is needed, then the fork) and builds, forks, starts and changes nothing.

### FR-02: Base lifetime and when it is rebuilt
1. A terminal base counts as current while the last request that read it (its build, a ping, or a fork's first request) is less than one cache lifetime old (60 minutes), less a safety margin (feature 01 `FR-10.3`, 5 minutes).
2. A base is rebuilt, never forked, when: it has expired (`FR-02.1`); the current packet hash differs from the base's; or any other key part changed (the key differs, so it is simply a new key).
3. Later prompts inside a fork do not count as reads of the base: they read the fork's own, longer cache entry (measured for the desktop app, feature 06 `FR-03.6`). Only a fork's **first** request refreshes the base.
4. Old base sessions are not deleted; they stay under Claude Code's own clean-up (feature 01 `FR-08.6`).

### FR-03: Rebuild notice and optional confirmation
1. Before it starts Claude Code, every `open` prints exactly one status line with its case and an estimated cost: `warm: forking base` (with the base's start time), `cold: building base` (no base for this key yet), `expired: rebuilding base` (with when it was last read), or `packet changed: rebuilding base` (with the changed files). Costs come from recorded token counts with the model's list prices (feature 07 `FR-04`), marked as estimated.
2. By default `open` proceeds without asking.
3. With `--confirm`, or `confirmRebuild: true` in the config, `open` asks before any build (cold, expired or packet changed): proceed or cancel. A cancel starts nothing and changes nothing. A warm fork never asks.
4. When the packet changed and the base of the previous packet is still current, the confirmation offers three answers: **rebuild** (build a base on the new packet and fork it), **keep** (fork the previous base this time; its packet copy is older, and its snapshot note tells the model to read files for current content), or **cancel**. Without `--confirm`, the default is rebuild.
5. When standard input is not a terminal, `--confirm` takes the default answer (rebuild) and says so; `open` never waits on input that cannot come.

### FR-04: Terminal keep-warm watcher (one per key)
1. Keep-warm is on by default. `open` and `keep-warm` take `--keep-warm <value>`: a duration (`90m`, `4h`), a local time (`HH:MM`, 24-hour, today), or `off`. With no value the span is 4 hours from now (`keepWarmHours` in the config). A time that has passed, or a value that is not a duration or time, is refused before anything is built or started.
2. At most one terminal watcher runs per key. `open` starts one when none runs for the key. When one runs, `open` without `--keep-warm` leaves it as it is; with a time or duration it sets the running watcher's end time (taken at its next check); with `off` it stops it.
3. The watcher is a detached `faber-cache` process that outlives the terminal that started it and waits without sending any request. It holds a heartbeat in its state; a watcher whose heartbeat is stale counts as not running (crash, kill, restart) and may be replaced.
4. `faber-cache keep-warm [--project <dir>] [--model <m>] [--keep-warm <value>]` starts or updates the watcher of the key `open` would use, without opening a session; it builds the base first when the key has none (with the `FR-03.1` line). `faber-cache keep-warm stop [--project <dir>] [--model <m>]` stops that key's watcher, and `--all` stops every terminal watcher; with none running it says so and exits with status 0. Neither command ever stops or changes a desktop watcher (`NG-02`).
5. When `open` or `keep-warm` starts or updates a watcher it prints one line: the end time, the estimated cost of one ping and of a fully idle span against one rebuild, whether the computer is kept awake, and how to stop it.

### FR-05: Pings, lapse and stop
1. The watcher counts idle time from the latest of: its own start, the base's build, its last ping, and the first request of any fork of the base. It sends a ping when that time is 50 minutes old (the lifetime less 10 minutes, as feature 06).
2. A ping is one headless resume of the base (`claude -p --resume <base>`) with one fixed short message and the same model, effort and per-run settings as the base. It is recorded with its token counts. It adds one short exchange to the base, so later forks carry it (`R-03`).
3. Before a ping the watcher checks the packet: if the project's current packet hash differs from the base's, it sends no ping, records `stopped (packet changed)` and exits; the next `open` follows `FR-03.4`.
4. **Lapse:** if the watcher finds the base's last read one lifetime old or more (after a sleep, or a fork whose first request was not reported), the cache is gone and a ping would only write it again: it records `lapsed`, sends no ping, releases keep-awake, and waits without pinging until a new build or a fork's first request refreshes the key (then it resumes) or the end time comes.
5. **End time:** at or after the end time it records `ended`, releases keep-awake and exits.
6. **Failure:** a failed ping is retried once; after a second failure it records `error` with the engine's message, releases keep-awake and exits. A ping whose resume reports no such session records `error (base gone)` and exits; the next `open` rebuilds.
7. A ping and an `open` of the same key never run at the same moment: both take the key's lock, so a fork never starts while a ping appends to the base.
8. Unknown fork activity: when the telemetry event is not available, forks' first requests are not seen; the watcher then pings after 50 minutes from its last known read, as if no fork had run (feature 06 `FR-03.6`).

### FR-06: Keep-awake
1. While a terminal watcher is running and not lapsed, it keeps the computer from idle sleep until its end time or until it exits. On macOS it starts `caffeinate -i` tied to its own process, so the hold ends with the watcher.
2. `--no-keep-awake` on `open` or `keep-warm`, or `keepAwake: false` in the config, turns it off.
3. Where no keep-awake mechanism exists, keep-warm runs without it, `status` shows keep-awake as `not available on this system`, and `FR-05.4` covers a sleep.
4. A terminal watcher and a desktop watcher hold their sleep assertions independently.

### FR-07: Status and the terminal status band
1. `faber-cache status --project <p>` shows each terminal base of the project in its own section, apart from desktop bases: key, base start, packet (current or stale), last read and what read it (build, ping, a fork's first request), forks launched, "likely warm until" one lifetime after the last read (not confirmed), and the watcher: state (`running`, `lapsed`, `ended`, `stopped (packet changed)`, `stopped (no watcher)`, `error`), end time, ping count, keep-awake, and the cost of pings against one rebuild.
2. The terminal status band of an `open` session shows that the session is a fork of a terminal base, the base's likely-warm time and, while a watcher runs, its end time and ping count.
3. The cache health of feature 09 applies to terminal bases: a fork whose reported first-request cache read falls below the base's reference read by at least half the packet's tokens marks the base broken, and the next `open` rebuilds it with the `expired` line naming the cause.

---

## 5. Primary User / Execution Flow

```mermaid
flowchart TD
    A["faber-cache open"] --> B{"Current base for this key?"}
    B -->|"Yes, packet unchanged"| F["Line: warm: forking base"]
    B -->|"No base"| C["Line: cold: building base"]
    B -->|"Expired"| D["Line: expired: rebuilding base"]
    B -->|"Packet changed"| E["Line: packet changed: rebuilding base"]
    C --> G{"--confirm?"}
    D --> G
    E --> G
    G -->|"No"| H["Build headless base (under key lock)"]
    G -->|"Yes: rebuild"| H
    G -->|"Yes: keep (packet changed, old base current)"| F
    G -->|"Yes: cancel"| X["Start nothing"]
    H --> F
    F --> I["Interactive fork: --resume base --fork-session"]
    I --> J{"Watcher for this key?"}
    J -->|"No, keep-warm not off"| K["Start detached watcher until end time"]
    J -->|"Yes"| L["Leave it, or set its end time / stop it per --keep-warm"]
    K --> M["Watcher: 50 idle min -> claude -p --resume base"]
```

---

## 6. Edge Cases & Failure Modes

| Condition | Expected System Response |
| :--- | :--- |
| **Five `open` terminals of one project within a minute, no base yet** | One base is built; all five fork it; one watcher runs |
| **Two `open` terminals on different models** | Two keys: two bases, two watchers |
| **A packet file is edited while forks run** | Running forks keep their copy; the watcher stops at its next check (`stopped (packet changed)`); the next `open` rebuilds, or with `--confirm` offers rebuild, keep or cancel |
| **Lid closed for 90 minutes** | The watcher finds the base past its lifetime, records `lapsed`, sends no ping; the next `open` shows `expired: rebuilding base` |
| **Only one long fork is used all afternoon** | Its later prompts do not refresh the base; the watcher pings after 50 minutes, so the next new fork still reads the base |
| **Watcher killed** | Heartbeat goes stale; `status` shows `stopped (no watcher)`; the next `open` starts a new one |
| **Claude Code updated during the day** | New key: the next `open` builds a new base; the old key's watcher stops at its end time or by `keep-warm stop` |
| **Login changed** | With the login in the key, a new key; without it (API key or token logins, feature 05 `R-08`), `status` may show a base likely warm for the wrong account and the fork writes it again; `doctor` lists this limit |
| **Base session deleted by Claude Code's clean-up** | The fork reports no such session; `open` rebuilds once (`FR-01.7`) |
| **`--confirm` with no terminal on standard input** | Takes the default (rebuild) and says so |
| **Invalid or past `--keep-warm`** | Refused before any build or start |
| **`keep-warm stop` with no watcher** | Says none was running; exit status 0 |
| **Terminal and desktop keep-warm on the same project** | Independent; each stop command touches only its own watcher; `status` lists them in separate sections |

---

## 7. Open Questions & Dependencies

| ID | Question / Dependency | Impact | Status |
| :--- | :--- | :--- | :--- |
| **R-01** | Does an interactive fork of a **headless-built** base read it at the release-gate bar? | `FR-01.3` | `Answered` 2026-12-14: yes from the second fork (100% read, 2.6K write); the first fork reads 80% and writes the interactive part once (13.7K). [note](../../research/2026-12-14-cli-keep-warm-and-fork-gates.md) §7 |
| **R-02** | Does a headless resume ping 50 minutes after the last read keep an interactive fork's read at the bar, and does a fork 65 minutes after the last read write the base again? Also: does a headless ping keep the interactive part of the prefix warm, or does the first fork after a ping-only gap write it again (about 11K)? | `FR-05.1`, `FR-02.1` | `Open`: measured from real use through records and `stats`, not a release gate (owner, 2026-12-14) |
| **R-03** | Write size of consecutive headless resume pings with no fork between them (an earlier headless-to-headless warm-up wrote 411 tokens), and whether a ping with `--fork-session` (so the base never grows) refreshes the base the same way | `FR-05.2`, cost line of `FR-04.5` | `Open`: measured from real use through records and `stats`, not a release gate (owner, 2026-12-14) |
| **OQ-01** | Master PRD §2.2 ("no daemon of its own; the only keep-warm is a job inside a desktop base") and `NG-02` ("no daemon or timer of this tool's own"): a terminal watcher is a detached process of this tool with a finite end time. Recommended: amend both to allow a detached watcher started only by `open` or `keep-warm`, with an end time the developer chose or the default span | Master PRD | `Closed` (owner, 2026-12-14): as recommended; master PRD §2.2 and `NG-02` amended |
| **OQ-02** | Should the terminal base become the default route for `open` at once, or ship behind `--route base` until `R-01` and `R-02` pass? Recommended: default once the release gate passes; until then behind `--route base` | `FR-01.1` | `Closed` (owner, 2026-12-14): the terminal base is the only route for `open`; the fresh-session route for `open` is removed (`FR-01.1`) |
| **OQ-03** | Config shape: one global `keepWarmHours`, `keepAwake` and `confirmRebuild`, with per-project overrides? Recommended: global with per-project override, the same names as the desktop plugin's settings | `FR-03.3`, `FR-04.1`, `FR-06.2` | `Closed` (owner, 2026-12-14): as recommended |

---

## 8. What is measured to prove it

Release gate (as feature 01 `FR-11`), on the released Claude Code version with the cheapest model and the measurer's real setup:
1. Interactive forks of a base built the way `FR-01.3` builds it read at least 90% of the base's tokens from cache, against a matched fresh-session control (`R-01`).
2. Five `open` launches in parallel on a cold key: one build, five forks reading at the bar.

Measured from real use, through records and `stats`, not as a release gate (owner, 2026-12-14):
1. Pings that kept the base warm: a fork after a ping reads at the bar; a fork more than an hour after the last read with no ping writes the base again (`R-02`).
2. The write of consecutive pings with no fork between them, used for the cost line (`R-03`).

---

## 9. Review & Approval Record

> One row per event, appended at the end, never rewritten. **Kind:** `discussion`, `waiver` or `approval`. **Scope:** the requirement and scenario IDs covered, an ID-less item by section and first words, or `whole spec`. **Outcome** of a discussion: `done`, `cap`, `budget`, `stalemate`, `stopped` or `error` (only `done` qualifies); a waiver holds the owner's reason, an approval the approver. **Ledger:** a publishable reference, or `private`. Rules: `rules/documentation-rules.md` §6.

| Date | Kind | Scope | Author model | Reviewer model | Outcome | Ledger |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
