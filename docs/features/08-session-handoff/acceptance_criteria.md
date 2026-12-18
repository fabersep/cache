---
id: feature.session-handoff.acceptance_criteria
type: acceptance_criteria
feature: session-handoff
status: approved
last_updated: 2026-12-18
---

# Session Hand-off — Acceptance Criteria (BDD)

> **Purpose:** the testable contract for [prd.md](prd.md). Tests run against a fake Claude Code unless a scenario says "manual measurement" (a real run on a named version, cheapest model, recorded under `docs/research/` and in the findings ledger) or "manual check" (a person looks at the session). The desktop band warning is tested in feature 06 (`AC-57` to `AC-59`, `AC-65`, `AC-66`).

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
| `AC-07` | `FR-05` | Happy Path | The terminal status line warns at the threshold | `Draft` |
| `AC-08` | `FR-05` | Edge Case | The terminal status line below the threshold or without usage shows no warning | `Draft` |
| `AC-09` | `FR-05` | Happy Path | `open` sets the status line for its own session only | `Draft` |
| `AC-10` | `FR-05` | Edge Case | `open` keeps the developer's own status line | `Draft` |
| `AC-11` | `FR-02`, `FR-03` | Happy Path | A desktop hand-off leaves out the cached files and continues in a new fork of the base (manual check) | `Draft` |
| `AC-12` | `FR-02`, `FR-03` | Happy Path | A terminal hand-off continues after `/clear` with the packet read from cache (manual measurement) | `Draft` |
| `AC-13` | `FR-01` | Happy Path | The id option gives the named hand-off | `Draft` |
| `AC-14` | `FR-03` | Happy Path | Continue names the task and sets the desktop session title | `Draft` |
| `AC-15` | `FR-04` | Happy Path | Both skills are available in the terminal and in the desktop app from one plugin | `Draft` |
| `AC-16` | `FR-06` | Happy Path | The README says when to move on and what the summary holds and leaves out | `Draft` |
| `AC-17` | `FR-01` | Edge Case | A long session kept warm with no packet can hand off to a fork of the morning base | `Draft` |
| `AC-18` | `FR-01` | Happy Path | The done option removes only the named hand-off of the project | `Draft` |
| `AC-19` | `FR-02` | Happy Path | The hand-off reply says where the summary is and when it is removed | `Draft` |
| `AC-20` | `FR-03` | Happy Path | Continue removes the hand-off after reading it | `Draft` |
| `AC-21` | `FR-03` | Error Handling | Continue keeps the hand-off when it cannot read it | `Draft` |
| `AC-22` | `FR-05.5`, `FR-05.7` | Happy Path | The hand-off point grows with the session's start | `Draft` |
| `AC-23` | `FR-05.5` | Happy Path | The hand-off point follows the measured growth per request | `Draft` |
| `AC-24` | `FR-05.5`, `FR-05.8` | Edge Case | Before four requests the point is an estimate at 10K growth | `Draft` |
| `AC-25` | `FR-05.6` | Edge Case | Haiku 5.5 is capped below its price step | `Draft` |
| `AC-26` | `FR-05.1` | Edge Case | A developer's `handoffWarnAt` replaces the computed point | `Draft` |
| `AC-27` | `FR-05.5`, `FR-05.7` | Happy Path | The terminal status line keeps the session's start between calls | `Draft` |
| `AC-28` | `FR-05.7` | Edge Case | Old terminal session files are cleaned up | `Draft` |
| `AC-29` | `FR-05.6` | Edge Case | A Haiku session that starts above the cap warns from its first call | `Draft` |
| `AC-30` | `FR-05.7` | Edge Case | A terminal session file holds no message text | `Draft` |
| `AC-31` | `FR-05.5` | Edge Case | The terminal counts requests, not redraws, and switches from the estimate at four | `Draft` |
| `AC-32` | `FR-05.5` | Edge Case | A context below the start restarts the session | `Draft` |
| `AC-33` | `FR-05.5` | Edge Case | A switch to Haiku 5.5 brings its cap at once | `Draft` |
| `AC-34` | `FR-05.5` | Edge Case | The growth floor applies before rounding | `Draft` |
| `AC-35` | `FR-05.7` | Edge Case | Before the first `Stop`, a fork of a Haiku base uses the cap | `Draft` |
| `AC-36` | `FR-05.8` | Happy Path | The band says how the point was worked out | `Draft` |
| `AC-37` | `FR-05.8` | Edge Case | The warning shows at exactly the point | `Draft` |
| `AC-38` | `FR-05.9` | Error Handling | A status line call with no session ID gets a one-call estimate and no file | `Draft` |
| `AC-39` | `FR-05.9` | Error Handling | A bad `handoffWarnAt` is ignored | `Draft` |
| `AC-40` | `FR-05.9` | Error Handling | A garbled terminal session file restarts the session | `Draft` |
| `AC-41` | `FR-05.5` | Edge Case | Requests after a restart count from the restart | `Draft` |
| `AC-42` | `FR-05.5` | Edge Case | A request that leaves the context unchanged still counts | `Draft` |
| `AC-43` | `FR-05.5` | Edge Case | Before a fork's first message the line shows the context alone | `Draft` |
| `AC-44` | `FR-05.7` | Edge Case | Before the first `Stop`, a fork whose observed request is on Haiku 5.5 uses the cap | `Draft` |
| `AC-45` | `FR-05.9` | Error Handling | A call with no session ID writes no file | `Draft` |
| `AC-46` | `FR-05.9` | Error Handling | A replaced session file holds the restart | `Draft` |
| `AC-47` | `FR-05.5`, `FR-05.7` | Edge Case | A desktop fork counts requests from its restart | `Draft` |
| `AC-48` | `FR-07.1` | Happy Path | A new hand-off writes a `written` record | `Draft` |
| `AC-49` | `FR-07.2` | Happy Path | A continued hand-off writes a `continued` record with the summary size | `Draft` |
| `AC-50` | `FR-07.3` | Edge Case | A record holds no text, path or odd session ID | `Draft` |
| `AC-51` | `FR-07.4`, `FR-07.7` | Edge Case | Read-only and clean-up calls write no record | `Draft` |
| `AC-52` | `FR-07.5` | Error Handling | A failed append warns and the hand-off goes on | `Draft` |
| `AC-53` | `FR-07.6` | Edge Case | Other readers skip hand-off records | `Draft` |
| `AC-54` | `FR-07.4` | Error Handling | A refused hand-off writes no record | `Draft` |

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

#### Scenario AC-07: The terminal status line warns at the threshold
- **GIVEN:** `handoffWarnAt` set to 150000, and status line input whose current usage is 140,000 read, 9,000 written and 1,500 input
- **WHEN:** `faber-cache statusline` runs with that input
- **THEN:** it prints the context as about 151K and the warning to run `/faber-handoff`, then `/clear` and `/faber-continue` for the same task, or `/clear` for a new task

#### Scenario AC-08: The terminal status line below the threshold or without usage shows no warning
- **GIVEN:** `handoffWarnAt` set to 150000
- **WHEN:** `faber-cache statusline` runs with a current usage of 120,000 in total, or with input that reports no usage
- **THEN:** for 120,000 it prints `context ~120K of ~150K` and no warning, and with no usage it prints nothing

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

#### Scenario AC-16: The README says when to move on and what the summary holds and leaves out
- **GIVEN:** the released README
- **WHEN:** a reader looks for moving to a new session
- **THEN:** it says a new task always moves on, the same task at the hand-off point the warning computes for the session (on Opus 5.5 at 10K growth a request about 105K to 115K above its start, below 100K on Haiku 5.5), lists what the summary holds and leaves out, and says for each surface what `/compact` does, with the desktop row marked as not yet measured until research gate `R-03` answers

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

### Group D: Hand-off point per session (`v0.11`)

#### Scenario AC-22: The hand-off point grows with the session's start
- **GIVEN:** no `handoffWarnAt` set, two desktop forks on Opus 5.5 with 11 own requests each growing 10K a request, one whose first request was 50K and one whose first request was 100K
- **WHEN:** the `Stop` hook records each fork
- **THEN:** the first fork's hand-off point is 165K and the second's is 215K, and the band shows each as `of ~165K` and `of ~215K` below the point

#### Scenario AC-23: The hand-off point follows the measured growth per request
- **GIVEN:** no `handoffWarnAt` set, a desktop fork on Opus 5.5 whose first request was 50K, now at 450K after 11 own requests (40K a request)
- **WHEN:** the `Stop` hook records it
- **THEN:** the hand-off point is 250K (the 200K growth limit), and the band shows the hand-off warning with the point

#### Scenario AC-24: Before four requests the point is an estimate at 10K growth
- **GIVEN:** no `handoffWarnAt` set, a desktop fork on Opus 5.5 whose first request was 50K and whose last is 80K, with 2 own requests
- **WHEN:** the `Stop` hook records it and the band draws
- **THEN:** the band shows `context ~80K of ~165K (estimate)`

#### Scenario AC-25: Haiku 5.5 is capped below its price step
- **GIVEN:** no `handoffWarnAt` set, a terminal session on Haiku 5.5 whose first context was 50K
- **WHEN:** `faber-cache statusline` runs with a current context of 96K
- **THEN:** it prints the hand-off warning with a point of 95K and the words "Haiku price rises above 100K"

#### Scenario AC-26: A developer's `handoffWarnAt` replaces the computed point
- **GIVEN:** `handoffWarnAt` is 120000, a desktop fork on Opus 5.5 whose first request was 100K, and a terminal session on Haiku 5.5
- **WHEN:** each session reaches a context of 121K
- **THEN:** both show the hand-off warning with a point of 120K, and the band's details say "set in settings"

#### Scenario AC-27: The terminal status line keeps the session's start between calls
- **GIVEN:** no `handoffWarnAt` set, a terminal session on Opus 5.5 whose first status line call reported a 50K context at request count 1
- **WHEN:** later calls report 60K, 70K, 80K and 90K at request counts 2 to 5 for the same session ID
- **THEN:** the last call prints `context ~90K of ~155K`

#### Scenario AC-28: Old terminal session files are cleaned up
- **GIVEN:** a `statusline/` session file last written 8 days ago, one written today, and a file in `statusline/` that is not a session file
- **WHEN:** any one of `faber-cache handoff --latest --project .`, `faber-cache handoff --done` with another hand-off's id, `faber-cache desktop-base --project .` or `faber-cache open --print --project .` runs
- **THEN:** the 8-day-old session file is gone, and today's file and the other file stay

#### Scenario AC-29: A Haiku session that starts above the cap warns from its first call
- **GIVEN:** no `handoffWarnAt` set, a terminal session on Haiku 5.5
- **WHEN:** the first status line call of the session reports a 98K context
- **THEN:** it prints the hand-off warning with a point of 95K and the words "Haiku price rises above 100K"

#### Scenario AC-30: A terminal session file holds no message text
- **GIVEN:** the terminal session of `AC-27`, whose status line input also carries the session's transcript path and model name
- **WHEN:** the last call has run
- **THEN:** the session's file under `statusline/` holds the 50K start, the 90K last context, the request count and the model, and no message text or transcript path

#### Scenario AC-31: The terminal counts requests, not redraws, and switches from the estimate at four
- **GIVEN:** no `handoffWarnAt` set, a terminal session on Opus 5.5 whose status line calls report request counts 1, 2, 2, 3 and 4 with contexts 50K, 54K, 54K, 58K and 62K
- **WHEN:** `faber-cache statusline` runs for each call
- **THEN:** the fourth call prints `context ~58K of ~155K (estimate)` and the fifth prints `context ~62K of ~115K`

#### Scenario AC-32: A context below the start restarts the session
- **GIVEN:** no `handoffWarnAt` set, a terminal session on Opus 5.5 that started at 50K and is at 140K after 10 requests
- **WHEN:** the next status line call for the same session ID reports a 30K context
- **THEN:** it prints `context ~30K of ~135K (estimate)`

#### Scenario AC-33: A switch to Haiku 5.5 brings its cap at once
- **GIVEN:** no `handoffWarnAt` set, a desktop fork that started on Opus 5.5 at 50K and is at 110K after 7 requests
- **WHEN:** its next request runs on Haiku 5.5 at a context of 120K and the `Stop` hook records it
- **THEN:** the band shows the hand-off warning with a point of 95K and the words "Haiku price rises above 100K"

#### Scenario AC-34: The growth floor applies before rounding
- **GIVEN:** no `handoffWarnAt` set, a desktop fork on Opus 5.5 whose first request was 52K and whose fourth is 55K
- **WHEN:** the `Stop` hook records it and the band draws
- **THEN:** the band shows `context ~55K of ~110K`

#### Scenario AC-35: Before the first `Stop`, a fork of a Haiku base uses the cap
- **GIVEN:** no `handoffWarnAt` set, a fork of a base recorded on Haiku 5.5, with no `Stop` recorded yet
- **WHEN:** the band observes a first request of 96K
- **THEN:** the band shows the hand-off warning with a point of 95K

#### Scenario AC-36: The band says how the point was worked out
- **GIVEN:** the first fork of `AC-22`
- **WHEN:** the band draws
- **THEN:** its details read "start 50K, +10K a request, Opus 5.5"

#### Scenario AC-37: The warning shows at exactly the point
- **GIVEN:** `handoffWarnAt` set to 150000
- **WHEN:** `faber-cache statusline` runs with a current context of exactly 150,000
- **THEN:** it prints the hand-off warning

#### Scenario AC-38: A status line call with no session ID gets a one-call estimate and no file
- **GIVEN:** no `handoffWarnAt` set, and status line input on Opus 5.5 with an 80K context and no session ID
- **WHEN:** `faber-cache statusline` runs with that input
- **THEN:** it prints `context ~80K of ~185K (estimate)`

#### Scenario AC-39: A bad `handoffWarnAt` is ignored
- **GIVEN:** `handoffWarnAt` set to `"abc"`, and the terminal session of `AC-27`
- **WHEN:** the last call runs
- **THEN:** it prints `context ~90K of ~155K`

#### Scenario AC-40: A garbled terminal session file is replaced
- **GIVEN:** no `handoffWarnAt` set, and a session file under `statusline/` for the session that is not valid JSON
- **WHEN:** a status line call for that session on Opus 5.5 reports a 70K context at request count 10
- **THEN:** it prints `context ~70K of ~175K (estimate)`

#### Scenario AC-41: Requests after a restart count from the restart
- **GIVEN:** the terminal session of `AC-32` after its restart at 30K, at request count 11
- **WHEN:** the next three calls report 34K, 38K and 42K at request counts 12, 13 and 14
- **THEN:** the call at count 13 prints `context ~38K of ~135K (estimate)` and the call at count 14 prints `context ~42K of ~95K`

#### Scenario AC-42: A request that leaves the context unchanged still counts
- **GIVEN:** no `handoffWarnAt` set, a terminal session on Opus 5.5
- **WHEN:** its status line calls report request counts 1, 2, 3 and 4 with contexts 50K, 50K, 56K and 62K
- **THEN:** the fourth call prints `context ~62K of ~115K`

#### Scenario AC-43: Before a fork's first message the line shows the context alone
- **GIVEN:** no `handoffWarnAt` set, a terminal fork whose status line input has `prompt_cache` null and usage repeating the base's last request of 60K
- **WHEN:** `faber-cache statusline` runs with that input
- **THEN:** it prints `context ~60K` with no point, and no file is written under `statusline/`

#### Scenario AC-44: Before the first `Stop`, a fork whose observed request is on Haiku 5.5 uses the cap
- **GIVEN:** no `handoffWarnAt` set, a fork of a base recorded on Opus 5.5, with no `Stop` recorded yet
- **WHEN:** the band observes a first request of 96K that names Haiku 5.5 as its model
- **THEN:** the band shows the hand-off warning with a point of 95K

#### Scenario AC-45: A call with no session ID writes no file
- **GIVEN:** the status line input of `AC-38`
- **WHEN:** `faber-cache statusline` runs with that input
- **THEN:** no file is written under `statusline/`

#### Scenario AC-46: A replaced session file holds the restart
- **GIVEN:** the garbled session file of `AC-40`
- **WHEN:** the call of `AC-40` has run
- **THEN:** the session file is valid and holds a 70K start at request count 10

#### Scenario AC-47: A desktop fork counts requests from its restart
- **GIVEN:** no `handoffWarnAt` set, a desktop fork on Opus 5.5 that started at 50K, whose 11th request dropped to 30K after `/compact`
- **WHEN:** its 12th to 14th requests reach 34K, 38K and 42K and the `Stop` hook records it
- **THEN:** the band shows `context ~42K of ~105K`

### Group E: Hand-off records

#### Scenario AC-48: A new hand-off writes a `written` record
- **GIVEN:** a terminal session whose `CLAUDE_CODE_SESSION_ID` is `abc-123`, in a project with no hand-off yet
- **WHEN:** it runs `faber-cache handoff --project .`
- **THEN:** the month's record file gains one line of kind `handoff`, event `written`, with the printed hand-off ID, surface `terminal`, session `abc-123` and the project key of the main checkout

#### Scenario AC-49: A continued hand-off writes a `continued` record with the summary size
- **GIVEN:** a hand-off whose summary file holds 9,000 bytes
- **WHEN:** a session with `CLAUDE_CODE_SESSION_ID` `def-456` runs `faber-cache handoff --done` with that hand-off's ID
- **THEN:** the file is removed, and the record file gains one line of kind `handoff`, event `continued`, with that hand-off ID, session `def-456` and size 9,000

#### Scenario AC-50: A record holds no text, path or odd session ID
- **GIVEN:** a summary file that contains the words "secret plan" and a `CLAUDE_CODE_SESSION_ID` of `a/b c`
- **WHEN:** the hand-off is written and then continued
- **THEN:** neither record line holds "secret plan", the hand-off file's path or the cache home's path, and both hold no session

#### Scenario AC-51: Read-only and clean-up calls write no record
- **GIVEN:** a project with one hand-off 8 days old and one from today
- **WHEN:** `faber-cache handoff --latest` runs, which also removes the 8-day-old file by the 7-day clean-up
- **THEN:** the record file gains no hand-off line

#### Scenario AC-52: A failed append warns and the hand-off goes on
- **GIVEN:** a records folder that cannot be written
- **WHEN:** `faber-cache handoff --project .` runs
- **THEN:** it prints the path and the leave-out list, exits 0, and prints one warning about the record on standard error

#### Scenario AC-53: Other readers skip hand-off records
- **GIVEN:** a day with two run records, one desktop base and three hand-off records
- **WHEN:** `faber-cache stats --today`, `faber-cache status`, `faber-cache doctor` and `faber-cache report` run
- **THEN:** each prints the same totals, counts, savings and record lines as for the day without the hand-off records

#### Scenario AC-54: A refused hand-off writes no record
- **GIVEN:** a recorded desktop base session with a packet, and a project whose hand-offs do not include the name `not-a-handoff`
- **WHEN:** the base runs `faber-cache handoff --project .`, and another session runs `faber-cache handoff --done not-a-handoff --project .`
- **THEN:** both exit with an error and the record file gains no hand-off line
