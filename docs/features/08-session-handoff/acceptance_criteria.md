---
id: feature.session-handoff.acceptance_criteria
type: acceptance_criteria
feature: session-handoff
status: approved
last_updated: 2026-12-18
---

# Session Hand-off — Acceptance Criteria (BDD)

> **Purpose:** the testable contract for [prd.md](prd.md). Tests run against a fake Claude Code unless a scenario says "manual measurement" (a real run on a named version, cheapest model, recorded under `docs/research/` and in the findings ledger) or "manual check" (a person looks at the session). The desktop band's context size is tested in feature 06 (`AC-57` to `AC-59`, `AC-65`, `AC-66`). The hand-off point scenarios (`AC-22` to `AC-27`, `AC-29` to `AC-47`) were removed with the warning on 2026-12-18 (prd `OQ-04`); their IDs are not reused.

---

## 1. Scenario Coverage & Traceability Matrix

| Scenario ID | Requirement | Group | Summary | Status |
| :--- | :--- | :--- | :--- | :--- |
| `AC-01` | `FR-01` | Happy Path | The hand-off command gives a file path and the leave-out list | `Draft` |
| `AC-02` | `FR-01` | Error Handling | The hand-off command in the desktop base is refused and creates nothing | `Draft` |
| `AC-03` | `FR-01` | Happy Path | The latest option gives the newest hand-off of the project and keeps it | `Draft` |
| `AC-04` | `FR-01` | Error Handling | The latest option without a hand-off says so | `Draft` |
| `AC-05` | `FR-01` | Edge Case | Hand-off files older than 7 days are removed by the next hand-off, base or open command | `Draft` |
| `AC-06` | `FR-01` | Happy Path | The hand-off command works in a terminal session with no desktop base | `Draft` |
| `AC-07` | `FR-05` | Happy Path | The terminal status line shows the context size and no hand-off warning | `Draft` |
| `AC-08` | `FR-05` | Edge Case | The terminal status line without usage prints nothing | `Draft` |
| `AC-09` | `FR-05` | Happy Path | `open` sets the status line for its own session only | `Draft` |
| `AC-10` | `FR-05` | Edge Case | `open` keeps the developer's own status line | `Draft` |
| `AC-11` | `FR-02`, `FR-03` | Happy Path | A desktop hand-off leaves out the cached files and continues in a new fork of the base (manual check) | `Draft` |
| `AC-12` | `FR-02`, `FR-03` | Happy Path | A terminal hand-off continues after `/clear` with the packet read from cache (manual measurement) | `Draft` |
| `AC-13` | `FR-01` | Happy Path | The id option gives the named hand-off | `Draft` |
| `AC-14` | `FR-03` | Happy Path | Continue names the task and sets the desktop session title | `Draft` |
| `AC-15` | `FR-04` | Happy Path | Both skills are available in the terminal and in the desktop app from one plugin | `Draft` |
| `AC-16` | `FR-06` | Happy Path | The README says when a hand-off fits and what the summary holds and leaves out, with no saving claimed | `Draft` |
| `AC-17` | `FR-01` | Edge Case | A long session kept warm with no packet can hand off to a fork of the morning base | `Draft` |
| `AC-18` | `FR-01` | Happy Path | The done option removes only the named hand-off of the project | `Draft` |
| `AC-19` | `FR-02` | Happy Path | The hand-off reply says where the summary is and when it is removed | `Draft` |
| `AC-20` | `FR-03` | Happy Path | Continue removes the hand-off after reading it | `Draft` |
| `AC-21` | `FR-03` | Error Handling | Continue keeps the hand-off when it cannot read it | `Draft` |
| `AC-22` | `FR-05.5`, `FR-05.7` | Happy Path | ~~The hand-off point grows with the session's start~~ | `Removed` (2026-12-18, prd `OQ-04`) |
| `AC-23` | `FR-05.5` | Happy Path | ~~The hand-off point follows the measured growth per request~~ | `Removed` (2026-12-18, prd `OQ-04`) |
| `AC-24` | `FR-05.5`, `FR-05.8` | Edge Case | ~~Before four requests the point is an estimate at 10K growth~~ | `Removed` (2026-12-18, prd `OQ-04`) |
| `AC-25` | `FR-05.6` | Edge Case | ~~Haiku 5.5 is capped below its price step~~ | `Removed` (2026-12-18, prd `OQ-04`) |
| `AC-26` | `FR-05.1` | Edge Case | ~~A developer's `handoffWarnAt` replaces the computed point~~ | `Removed` (2026-12-18, prd `OQ-04`) |
| `AC-27` | `FR-05.5`, `FR-05.7` | Happy Path | ~~The terminal status line keeps the session's start between calls~~ | `Removed` (2026-12-18, prd `OQ-04`) |
| `AC-28` | `FR-05.7` | Edge Case | Old terminal session files are cleaned up | `Draft` |
| `AC-29` | `FR-05.6` | Edge Case | ~~A Haiku session that starts above the cap warns from its first call~~ | `Removed` (2026-12-18, prd `OQ-04`) |
| `AC-30` | `FR-05.7` | Edge Case | ~~A terminal session file holds no message text~~ | `Removed` (2026-12-18, prd `OQ-04`) |
| `AC-31` | `FR-05.5` | Edge Case | ~~The terminal counts requests, not redraws, and switches from the estimate at four~~ | `Removed` (2026-12-18, prd `OQ-04`) |
| `AC-32` | `FR-05.5` | Edge Case | ~~A context below the start restarts the session~~ | `Removed` (2026-12-18, prd `OQ-04`) |
| `AC-33` | `FR-05.5` | Edge Case | ~~A switch to Haiku 5.5 brings its cap at once~~ | `Removed` (2026-12-18, prd `OQ-04`) |
| `AC-34` | `FR-05.5` | Edge Case | ~~The growth floor applies before rounding~~ | `Removed` (2026-12-18, prd `OQ-04`) |
| `AC-35` | `FR-05.7` | Edge Case | ~~Before the first `Stop`, a fork of a Haiku base uses the cap~~ | `Removed` (2026-12-18, prd `OQ-04`) |
| `AC-36` | `FR-05.8` | Happy Path | ~~The band says how the point was worked out~~ | `Removed` (2026-12-18, prd `OQ-04`) |
| `AC-37` | `FR-05.8` | Edge Case | ~~The warning shows at exactly the point~~ | `Removed` (2026-12-18, prd `OQ-04`) |
| `AC-38` | `FR-05.9` | Error Handling | ~~A status line call with no session ID gets a one-call estimate and no file~~ | `Removed` (2026-12-18, prd `OQ-04`) |
| `AC-39` | `FR-05.9` | Error Handling | ~~A bad `handoffWarnAt` is ignored~~ | `Removed` (2026-12-18, prd `OQ-04`) |
| `AC-40` | `FR-05.9` | Error Handling | ~~A garbled terminal session file restarts the session~~ | `Removed` (2026-12-18, prd `OQ-04`) |
| `AC-41` | `FR-05.5` | Edge Case | ~~Requests after a restart count from the restart~~ | `Removed` (2026-12-18, prd `OQ-04`) |
| `AC-42` | `FR-05.5` | Edge Case | ~~A request that leaves the context unchanged still counts~~ | `Removed` (2026-12-18, prd `OQ-04`) |
| `AC-43` | `FR-05.5` | Edge Case | ~~Before a fork's first message the line shows the context alone~~ | `Removed` (2026-12-18, prd `OQ-04`) |
| `AC-44` | `FR-05.7` | Edge Case | ~~Before the first `Stop`, a fork whose observed request is on Haiku 5.5 uses the cap~~ | `Removed` (2026-12-18, prd `OQ-04`) |
| `AC-45` | `FR-05.9` | Error Handling | ~~A call with no session ID writes no file~~ | `Removed` (2026-12-18, prd `OQ-04`) |
| `AC-46` | `FR-05.9` | Error Handling | ~~A replaced session file holds the restart~~ | `Removed` (2026-12-18, prd `OQ-04`) |
| `AC-47` | `FR-05.5`, `FR-05.7` | Edge Case | ~~A desktop fork counts requests from its restart~~ | `Removed` (2026-12-18, prd `OQ-04`) |
| `AC-48` | `FR-05.1`, `FR-05.7` | Edge Case | A `handoffWarnAt` setting has no effect, and the status line writes no session file | `Draft` |

---

## 2. BDD Authoring Rules

1. **Behavior Over Implementation:** observable command, session and file outcomes only.
2. **Atomic Scenarios:** each scenario checks one outcome.
3. **Observable Assertions:** token counts, file contents, printed lines and exit codes.

---

## 3. Detailed BDD Scenarios

### Group A: Hand-off command

#### Scenario AC-01: The hand-off command gives a file path and the leave-out list
- **GIVEN:** a desktop base for the project and a session whose session ID differs from the base's
- **WHEN:** the session runs `faber-cache handoff --project .`
- **THEN:** it prints a new file path under the cache home's `handoffs/` folder for the project, and a leave-out list naming the packet's files and the files Claude Code loads by itself

#### Scenario AC-02: The hand-off command in the desktop base is refused and creates nothing
- **GIVEN:** a desktop base for the project
- **WHEN:** the base session runs `faber-cache handoff --project .`
- **THEN:** it exits with an error that the base needs no hand-off, and no file or folder is created under `handoffs/`

#### Scenario AC-03: The latest option gives the newest hand-off of the project and keeps it
- **GIVEN:** two hand-off files for the project, written at 14:00 and 15:00, and one for another project written at 15:30
- **WHEN:** a session runs `faber-cache handoff --latest --project .`
- **THEN:** it prints the path of the 15:00 file, and the file is still there afterwards

#### Scenario AC-04: The latest option without a hand-off says so
- **GIVEN:** no hand-off file for the project
- **WHEN:** a session runs `faber-cache handoff --latest --project .`
- **THEN:** it exits with an error that there is no hand-off for the project and prints no path

#### Scenario AC-05: Hand-off files older than 7 days are removed by the next hand-off, base or open command
- **GIVEN:** hand-off files written 8 days and 2 days ago, for this project and for another project
- **WHEN:** any one of `faber-cache handoff --latest --project .`, `faber-cache desktop-base --project .` or `faber-cache open --print --project .` runs
- **THEN:** both 8-day-old files are gone and both 2-day-old files are kept

#### Scenario AC-06: The hand-off command works in a terminal session with no desktop base
- **GIVEN:** no desktop base for the project, and a session started by `faber-cache open`
- **WHEN:** the session runs `faber-cache handoff --project .`
- **THEN:** it prints a new file path and the leave-out list

### Group B: Terminal warning

#### Scenario AC-07: The terminal status line shows the context size and no hand-off warning
- **GIVEN:** status line input whose current usage is 140,000 read, 9,000 written and 1,500 input
- **WHEN:** `faber-cache statusline` runs with that input
- **THEN:** it prints `context ~151K`, with no hand-off point and no hand-off advice

#### Scenario AC-08: The terminal status line without usage prints nothing
- **GIVEN:** status line input that reports no usage
- **WHEN:** `faber-cache statusline` runs with that input
- **THEN:** it prints nothing

#### Scenario AC-48: A `handoffWarnAt` setting has no effect, and the status line writes no session file
- **GIVEN:** `handoffWarnAt` set to 100000 in the plugin's settings, and status line input with a session ID and a current usage of 150,500 in total
- **WHEN:** `faber-cache statusline` runs with that input
- **THEN:** it prints `context ~151K` with no hand-off advice, and no file is written under `statusline/`

#### Scenario AC-09: `open` sets the status line for its own session only
- **GIVEN:** a developer with no status line in their settings
- **WHEN:** they run `faber-cache open --print`
- **THEN:** the printed command's per-run settings set `faber-cache statusline` as the status line, and the developer's settings files are unchanged

#### Scenario AC-10: `open` keeps the developer's own status line
- **GIVEN:** a developer whose user settings set a status line
- **WHEN:** they run `faber-cache open --print`
- **THEN:** the printed command's per-run settings set no status line

### Group C: End to end

#### Scenario AC-11: A desktop hand-off leaves out the cached files and continues in a new fork of the base (manual check)
- **GIVEN:** a fork of a `faber-cache-base` base that worked on a task, with master PRD and architecture in the packet
- **WHEN:** the developer runs `/faber-handoff`, forks the base again and runs `/faber-continue` as the new fork's first message
- **THEN:** the summary file holds the goal, decisions, state and open steps, names but does not copy master PRD, architecture, `CLAUDE.md`, `AGENTS.md` or the memory index, is under about 4K tokens, and the new fork's first request reads the whole base from cache

#### Scenario AC-12: A terminal hand-off continues after `/clear` with the packet read from cache (manual measurement)
- **GIVEN:** a `faber-cache open` session that worked on a task
- **WHEN:** the developer runs `/faber-handoff`, then `/clear`, then `/faber-continue`
- **THEN:** the summary follows the rules of `AC-11`, and the first request after `/clear` reads at least 90% of the packet's tokens above a matched control

#### Scenario AC-13: The id option gives the named hand-off
- **GIVEN:** a project with two hand-off files written at 10:00 and 11:00
- **WHEN:** the developer runs the hand-off command with the id of the 10:00 file
- **THEN:** the path of the 10:00 file is printed and both files stay

#### Scenario AC-14: Continue names the task and sets the desktop session title
- **GIVEN:** a hand-off whose summary names the task "fix keep-warm lapse" and its first open step
- **WHEN:** the developer runs `/faber-continue` as the first message of a new fork of the base in the desktop app
- **THEN:** the reply names that task and its first open step in one line, and the session's title becomes "fix keep-warm lapse (cont.)"; in a terminal session the same reply is given and no title is set

#### Scenario AC-15: Both skills are available in the terminal and in the desktop app from one plugin
- **GIVEN:** the FaberSEP Cache Claude plugin is installed
- **WHEN:** the developer lists the plugin's skills in a terminal session and in a desktop session
- **THEN:** `faber-handoff` and `faber-continue` are listed in both, and the plugin's description says it serves both surfaces

#### Scenario AC-16: The README says when a hand-off fits and what the summary holds and leaves out, with no saving claimed
- **GIVEN:** the released README
- **WHEN:** a reader looks for moving to a new session
- **THEN:** it says a new task always moves on; the same task moves on with a hand-off when the developer wants a fresh session, so the project's files stay whole while the desktop `/compact` loses them; a task that depends on many small details stays in its session; it lists what the summary holds and leaves out and says for each surface what `/compact` does; and it names no hand-off point and no saving

#### Scenario AC-17: A long session kept warm with no packet can hand off to a fork of the morning base
- **GIVEN:** a desktop session kept warm with no packet and a morning base of the same project on the same model
- **WHEN:** the developer runs `/faber-handoff` in it
- **THEN:** the summary file is written, and the reply says to fork the morning base, not this session, and run `/faber-continue` there; with no morning base on that model it says to start one first

#### Scenario AC-18: The done option removes only the named hand-off of the project
- **GIVEN:** a project with two hand-off files written at 10:00 and 11:00, and a file in another project's folder
- **WHEN:** a session runs `faber-cache handoff --done` with the id of the 10:00 file, and then with the path of the other project's file
- **THEN:** the 10:00 file is gone and the 11:00 file stays; the second call exits with an error and the other project's file stays

#### Scenario AC-19: The hand-off reply says where the summary is and when it is removed
- **GIVEN:** a fork of a desktop base that worked on a task
- **WHEN:** the developer runs `/faber-handoff`
- **THEN:** the reply names the summary file's path, says `/faber-continue` reads it and then removes it, says an unused summary is removed after 7 days, and gives the next step

#### Scenario AC-20: Continue removes the hand-off after reading it
- **GIVEN:** one hand-off file for the project
- **WHEN:** the developer runs `/faber-continue` in a new session and the file is read
- **THEN:** the reply names the task, the file is gone afterwards, and a second `faber-cache handoff --latest --project .` says there is no hand-off

#### Scenario AC-21: Continue keeps the hand-off when it cannot read it
- **GIVEN:** a hand-off file the session cannot read (for example its permission is removed)
- **WHEN:** the developer runs `/faber-continue`
- **THEN:** the skill reports the read error and the file is still there

### Group D: Old terminal session files

The hand-off point scenarios of `v0.11` (`AC-22` to `AC-27`, `AC-29` to `AC-47`) were removed on 2026-12-18 with the warning (prd `OQ-04`); their text is in the git history. `AC-28` stays: session files left by earlier versions are still cleaned up.

#### Scenario AC-28: Old terminal session files are cleaned up
- **GIVEN:** a `statusline/` session file last written 8 days ago, one written today, and a file in `statusline/` that is not a session file
- **WHEN:** any one of `faber-cache handoff --latest --project .`, `faber-cache handoff --done` with another hand-off's id, `faber-cache desktop-base --project .` or `faber-cache open --print --project .` runs
- **THEN:** the 8-day-old session file is gone, and today's file and the other file stay
