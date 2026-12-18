---
id: feature.claude-usage.acceptance_criteria
type: acceptance_criteria
feature: claude-usage
status: in_review
last_updated: 2026-12-18
---

# Claude Code Usage and Integration — Acceptance Criteria (BDD)

> **Purpose:** the testable contract for [prd.md](prd.md). Tests run against a fake Claude Code unless a scenario says "manual measurement" (a real Claude Code run on a named version, cheapest model, recorded under `docs/research/` and in the findings ledger) or "manual check" (a person looks at the desktop app). Discussions and approvals are recorded in the PRD's Review & Approval Record.

---

## 1. Scenario Coverage & Traceability Matrix

| Scenario ID | Requirement | Group | Summary | Status |
| :--- | :--- | :--- | :--- | :--- |
| `AC-01` | `FR-01` | Happy Path | The packet holds the present files in order and lists the skipped ones | `Draft` |
| `AC-02` | `FR-01` | Error Handling | No packet file at all refuses to start | `Draft` |
| `AC-03` | `FR-01` | Edge Case | A file time change alone gives the same packet bytes | `Draft` |
| `AC-04` | `FR-01` | Happy Path | The packet starts with the snapshot note and no time stamp | `Draft` |
| `AC-05` | `FR-01` | Error Handling | A packet file that fails the scan refuses to start | `Draft` |
| `AC-06` | `FR-02` | Happy Path | A terminal session gets the packet in its system prompt | `Draft` |
| `AC-07` | `FR-02` | Happy Path | The packet's own files are not auto-loaded a second time | `Draft` |
| `AC-08` | `FR-02` | Edge Case | The developer's own exclusions stay in force | `Draft` |
| `AC-09` | `FR-02` | Edge Case | The developer's settings files are unchanged after a run | `Draft` |
| `AC-10` | `FR-02` | Happy Path | Print mode shows the command and starts nothing | `Draft` |
| `AC-11` | `FR-02`, `FR-06` | Edge Case | Status says when a printed command's packet is outdated | `Draft` |
| `AC-12` | `FR-02` | Happy Path | A second fresh session reads the packet, against a paired control (manual measurement) | `Draft` |
| `AC-13` | `FR-02`, `FR-09` | Edge Case | The first run after a model change is marked new key with the model | `Draft` |
| `AC-14` | `FR-02` | Edge Case | A run shows its raw numbers and no hit or miss label | `Draft` |
| `AC-15` | `FR-03` | Happy Path | A fan-out sends one warm-up before the tasks | `Draft` |
| `AC-16` | `FR-03` | Edge Case | A single task sends no warm-up | `Draft` |
| `AC-17` | `FR-03` | Edge Case | A call that waited on the lock sends its own warm-up after the first | `Draft` |
| `AC-18` | `FR-03` | Error Handling | A warm-up that fails twice lets the tasks run and says so | `Draft` |
| `AC-19` | `FR-03` | Happy Path | After the warm-up every parallel task is a hit (manual measurement) | `Draft` |
| `AC-20` | `FR-04` | Happy Path | A changed packet file is recorded as a packet change | `Draft` |
| `AC-21` | `FR-04` | Edge Case | Six changes in seven days give a churn warning naming the files | `Draft` |
| `AC-22` | `FR-04` | Edge Case | Five changes in seven days give no warning | `Draft` |
| `AC-23` | `FR-04`, `FR-06` | Edge Case | A base older than its packet is shown as stale | Moved to feature 06 `AC-15` |
| `AC-24` | `FR-05` | Happy Path | Init writes the skill when the developer says yes | Moved to feature 06 `AC-01` |
| `AC-25` | `FR-05` | Edge Case | Init writes no skill when the developer says no | Moved to feature 06 `AC-02` |
| `AC-26` | `FR-05` | Happy Path | The skill records a base for the project | Moved to feature 06 `AC-03` |
| `AC-27` | `FR-05` | Happy Path | Answering no to keep-warm schedules nothing | Moved to feature 06 `AC-04` |
| `AC-28` | `FR-05` | Error Handling | A keep-warm end time in the past is refused | Moved to feature 06 `AC-05` |
| `AC-29` | `FR-05` | Happy Path | A job run before the end time records a ping | Moved to feature 06 `AC-06` |
| `AC-30` | `FR-05` | Happy Path | The first job run at or after the end time stops without a ping | Moved to feature 06 `AC-07` |
| `AC-31` | `FR-05` | Happy Path | A stop cycle's requests are counted and none follows it (manual measurement) | Moved to feature 06 `AC-08` |
| `AC-32` | `FR-05` | Edge Case | A fork stops its inherited job and its requests are counted (manual measurement) | Moved to feature 06 `AC-09` |
| `AC-33` | `FR-05` | Happy Path | Forks of a skill base read the whole base (manual measurement) | Moved to feature 06 `AC-10` |
| `AC-34` | `FR-06` | Happy Path | Status shows a key's runs and an unconfirmed likely-warm time | `Draft` |
| `AC-35` | `FR-06` | Happy Path | Status shows a desktop base with ping attempts and an unconfirmed likely-warm time | Moved to feature 06 `AC-11` |
| `AC-36` | `FR-06` | Happy Path | Status shows keep-warm cost against one rewrite, estimates marked | Moved to feature 06 `AC-12` |
| `AC-37` | `FR-06` | Edge Case | Status shows a key with no run in the lifetime as likely expired | `Draft` |
| `AC-38` | `FR-06` | Edge Case | Status with no record says so | `Draft` |
| `AC-39` | `FR-06` | Edge Case | Status says once that sessions it did not start are not seen | `Draft` |
| `AC-40` | `FR-06`, `FR-10` | Happy Path | Fork-route bases still appear in status | `Draft` |
| `AC-41` | `FR-07` | Happy Path | The desktop status line shows likely-warm time, pings and read share (manual check) | Moved to feature 06 `AC-16` |
| `AC-42` | `FR-08` | Happy Path | Context control shows fork mode's measured default state | `Draft` |
| `AC-43` | `FR-08` | Edge Case | An unmeasured version shows fork mode's default as unknown | `Draft` |
| `AC-44` | `FR-08` | Happy Path | Turning fork mode on changes only that setting | `Draft` |
| `AC-45` | `FR-08` | Happy Path | The screen confirms fork mode's new state after the save | `Draft` |
| `AC-46` | `FR-09` | Edge Case | Status makes no claim about effort before it is measured | `Draft` |
| `AC-47` | `FR-10` | Happy Path | The fork option runs today's fork route | `Draft` |
| `AC-48` | `FR-10` | Edge Case | MCP runs keep the read-only profile on the new route | `Draft` |
| `AC-49` | `FR-10` | Edge Case | Antigravity runs are unchanged | `Draft` |
| `AC-50` | `FR-01` | Edge Case | A file the developer excludes is left out of the packet | `Draft` |
| `AC-51` | `FR-02` | Edge Case | No run on this route is labeled hit or miss | `Draft` |
| `AC-52` | `FR-03` | Happy Path | A warm-up on a warm cache reads the packet, against a paired control (manual measurement) | `Draft` |
| `AC-53` | `FR-03` | Error Handling | A fan-out with a failed warm-up runs its tasks after one retry | `Draft` |
| `AC-54` | `FR-06` | Edge Case | A desktop base past its likely-warm time is unknown, not expired | Moved to feature 06 `AC-13` |
| `AC-55` | `FR-05`, `FR-06` | Error Handling | An interrupted base load stays an unconfirmed start | Moved to feature 06 `AC-14` |
| `AC-56` | `FR-02`, `FR-10` | Edge Case | A CLI run keeps the read-only profile on the new route | `Draft` |
| `AC-57` | `FR-02` | Edge Case | An interactive session without a usage source is recorded as launched, usage unknown | `Draft` |
| `AC-58` | `FR-02` | Edge Case | A printed command is not recorded as a run | `Draft` |
| `AC-59` | `FR-06`, `FR-09` | Edge Case | Status says likely-warm is not scoped to the login | `Draft` |
| `AC-60` | `FR-03` | Edge Case | A fan-out after a login change still sends its warm-up | `Draft` |
| `AC-61` | `FR-07` | Edge Case | The desktop line shows likely warm after a ping with no later request | Moved to feature 06 `AC-17` |
| `AC-62` | `FR-07` | Edge Case | The desktop line in a fork past the likely-warm time shows "unknown" | Moved to feature 06 `AC-18` |
| `AC-63` | `FR-09` | Edge Case | Doctor lists the login limit until the login is part of the key | `Draft` |
| `AC-64` | `FR-02` | Happy Path | A second headless run reads the packet, against a paired control (manual measurement) | `Draft` |
| `AC-65` | `FR-06` | Edge Case | A launch without reported usage does not move the likely-warm time | `Draft` |
| `AC-66` | `FR-11.1` | Happy Path | A run with no route forks a fresh base in default-prompt mode | `Verified` (`test/run-fork-default.test.ts`) |
| `AC-67` | `FR-11.1` | Happy Path | The system-prompt option keeps the system-prompt route | `Verified` (`test/run-fork-default.test.ts`) |
| `AC-68` | `FR-11.4` | Happy Path | The first single run of the hour builds a base and forks its warm-up | `Verified` (`test/run-fork-default.test.ts`) |
| `AC-69` | `FR-11.4` | Happy Path | A fan-out with no route builds one base, warms it once and forks every task | `Verified` (`test/run-fork-default.test.ts`) |
| `AC-70` | `FR-11.5` | Error Handling | Without the per-machine-sections setting, a run with no route falls back to the system-prompt route | `Verified` (`test/run-fork-default.test.ts`) |
| `AC-71` | `FR-11.5` | Error Handling | Without the per-machine-sections setting, default-prompt mode named by the caller is still refused | `Verified` (`test/run-fork-default.test.ts`) |
| `AC-72` | `FR-11.1` | Edge Case | A mode without a route runs on the fork route | `Verified` (`test/run-fork-default.test.ts`) |
| `AC-73` | `FR-11.6` | Happy Path | A warm with no route builds the base that the next run forks | `Verified` (`test/run-fork-default.test.ts`) |
| `AC-74` | `FR-11.7` | Edge Case | An MCP run with no route forks with the read-only profile | `Verified` (`test/run-fork-default.test.ts`) |
| `AC-75` | `FR-11.2` | Happy Path | The headless check is re-run on the default route and reported (manual measurement) | `Passed` (manual, 2026-12-18, 0.12.0: [benchmark](../../benchmark.md#headless-task-check-fr-05)) |
| `AC-76` | `FR-11.4` | Edge Case | A run with one expected use builds no base | `Verified` (`test/run-fork-default.test.ts`) |
| `AC-77` | `FR-11.5` | Edge Case | The fallback line goes to standard error, not to the JSON output | `Verified` (`test/run-fork-default.test.ts`) |
| `AC-78` | `FR-11.5` | Error Handling | Without the per-machine-sections setting, a warm with no route sends the system-prompt warm-up | `Verified` (`test/run-fork-default.test.ts`) |
| `AC-79` | `FR-11.1` | Edge Case | The fork option without a mode keeps fixed-prompt mode | `Verified` (`test/run-fork-default.test.ts`) |
| `AC-80` | `FR-11.5` | Edge Case | The fallback note is kept next to a failed warm-up note | `Verified` (`test/run-fork-default.test.ts`) |
| `AC-81` | `FR-11.3` | Happy Path | A default-route run keeps the developer's own MCP servers and hooks | `Verified` (`test/run-fork-default.test.ts`) |
| `AC-82` | `FR-11.4` | Edge Case | A fresh base is forked with no new warm-up | `Verified` (`test/run-fork-default.test.ts`) |
| `AC-83` | `FR-11.4` | Edge Case | One expected use with three tasks still builds and runs every task | `Verified` (`test/run-fork-default.test.ts`) |
| `AC-84` | `FR-11.4` | Edge Case | A one-task list builds as a single task does | `Verified` (`test/run-fork-default.test.ts`) |
| `AC-85` | `FR-11.4` | Edge Case | A one-task list with one expected use builds no base | `Verified` (`test/run-fork-default.test.ts`) |
| `AC-86` | `FR-01.5` | Edge Case | Outside imports stay out of the packet | `Passed` (automated, `test/system-prompt.test.ts`) |
| `AC-87` | `FR-01.5` | Edge Case | Links cannot expand the selected folder | `Passed` (automated, `test/system-prompt.test.ts`) |
| `AC-88` | `FR-01.5` | Edge Case | The local list can select a shared document | `Passed` (automated, `test/system-prompt.test.ts`) |

---

## 2. BDD Authoring Rules

1. **Behavior Over Implementation:** observable command, session and file outcomes only.
2. **Atomic Scenarios:** each scenario checks one outcome.
3. **Observable Assertions:** token counts, file contents, printed lines and exit codes.

---

## 3. Detailed BDD Scenarios

### Group A: Packet

#### Scenario AC-01: The packet holds the present files in order and lists the skipped ones
- **GIVEN:** a project with `AGENTS.md` and `CLAUDE.md` but no master PRD or architecture file, and a memory index
- **WHEN:** the developer runs `faber-cache status --project .`
- **THEN:** the packet lists the memory index, `AGENTS.md` and `CLAUDE.md` in that order, and lists master PRD and architecture as skipped

#### Scenario AC-02: No packet file at all refuses to start
- **GIVEN:** a folder with none of the packet files
- **WHEN:** the developer runs `faber-cache open --project .`
- **THEN:** the command exits with an error that lists the files it looked for, and no Claude Code session is started

#### Scenario AC-03: A file time change alone gives the same packet bytes
- **GIVEN:** a rendered packet, and a packet file whose change time is then updated without a content change
- **WHEN:** the packet is rendered again
- **THEN:** the new packet file has the same name and the same bytes as the first

#### Scenario AC-04: The packet starts with the snapshot note and no time stamp
- **GIVEN:** any project with packet files
- **WHEN:** the packet is rendered
- **THEN:** its first lines list the packet's files and content hash, say that a file's current content is what reading the file returns, and contain no date or time

#### Scenario AC-05: A packet file that fails the scan refuses to start
- **GIVEN:** an `AGENTS.md` that holds a machine path
- **WHEN:** the developer runs `faber-cache open --project .`
- **THEN:** the command exits with the scan finding and no Claude Code session is started

### Group B: System-prompt route

#### Scenario AC-06: A terminal session gets the packet in its system prompt
- **GIVEN:** a project with packet files
- **WHEN:** the developer runs `faber-cache open --project .`
- **THEN:** Claude Code is started in the project folder with the rendered packet added to its system prompt and with the developer's own settings sources

#### Scenario AC-07: The packet's own files are not auto-loaded a second time
- **GIVEN:** a project whose `CLAUDE.md` and `AGENTS.md` are in the packet, and another auto-loaded file that is not
- **WHEN:** a session is started by `faber-cache open`
- **THEN:** that session's start excludes the two packet files from automatic loading and still loads the other file

#### Scenario AC-08: The developer's own exclusions stay in force
- **GIVEN:** the developer's user settings exclude a file from automatic loading
- **WHEN:** a session is started by `faber-cache open`
- **THEN:** that file is still excluded in the session, next to the packet's own files

#### Scenario AC-09: The developer's settings files are unchanged after a run
- **GIVEN:** the developer's user and project settings files
- **WHEN:** `faber-cache run` finishes a task
- **THEN:** every settings file has the same content as before the run

#### Scenario AC-10: Print mode shows the command and starts nothing
- **GIVEN:** a project with packet files
- **WHEN:** the developer runs `faber-cache open --project . --print`
- **THEN:** the full command is printed with the rendered packet file's path, and no Claude Code process is started

#### Scenario AC-11: Status says when a printed command's packet is outdated
- **GIVEN:** a command printed by `faber-cache open --print`, and `AGENTS.md` edited afterwards
- **WHEN:** the developer runs `faber-cache status`
- **THEN:** the output says the printed command opens an older packet and to print it again

#### Scenario AC-12: A second fresh session reads the packet, against a paired control (manual measurement)
- **GIVEN:** a packet of about 20K tokens, a first session on it within the last hour, and the same two sessions run without the packet as a control
- **WHEN:** a second session is started by `faber-cache open` and sends one message
- **THEN:** its first request's cache read exceeds the control's second-session read by at least 90% of the packet's tokens, the packet's tokens being the difference in total input (uncached input, cache read and cache write) between the two arms' first requests

#### Scenario AC-13: The first run after a model change is marked new key with the model
- **GIVEN:** recorded runs on one model, then a first run on the same packet on another model
- **WHEN:** the developer runs `faber-cache status`
- **THEN:** the new run is marked "new key" with the model as the changed part

#### Scenario AC-14: A run shows its raw numbers and no hit or miss label
- **GIVEN:** a key with earlier runs
- **WHEN:** a later run on that key reads 11,284 tokens and writes 37,800 tokens in its first request
- **THEN:** the run is recorded and shown with those two numbers and with no hit or miss label

### Group C: Runner fan-out

Scenarios of this group run on the system-prompt route (`--route system-prompt`); the default fork route's fan-out is Group L.

#### Scenario AC-15: A fan-out sends one warm-up before the tasks
- **GIVEN:** a project with packet files
- **WHEN:** five tasks are started in one `faber-cache run --tasks` call
- **THEN:** exactly one warm-up request finishes before any of the five tasks starts, and it is recorded as a warm-up run

#### Scenario AC-16: A single task sends no warm-up
- **GIVEN:** a project with packet files
- **WHEN:** one task is started with `faber-cache run --route system-prompt`
- **THEN:** no warm-up request is sent

#### Scenario AC-17: A call that waited on the lock sends its own warm-up after the first
- **GIVEN:** two `faber-cache run --tasks` calls for the same key started at the same time
- **WHEN:** the second call takes the lock after the first call's warm-up has finished
- **THEN:** the second call sends its own warm-up before its tasks, and the two warm-ups never run at the same time

#### Scenario AC-18: A warm-up that fails twice lets the tasks run and says so
- **GIVEN:** a cold key and an engine that fails the warm-up request twice
- **WHEN:** five tasks are started in one call
- **THEN:** the five tasks run and each record says "warm-up failed"

#### Scenario AC-19: After the warm-up every parallel task is a hit (manual measurement)
- **GIVEN:** a cold key with a packet of about 20K tokens
- **WHEN:** five tasks are started in one call
- **THEN:** each task's first request reads at least 90% of the packet's tokens more than a paired task without the packet

### Group D: Packet stability

#### Scenario AC-20: A changed packet file is recorded as a packet change
- **GIVEN:** a project whose packet was rendered before
- **WHEN:** `AGENTS.md` is edited and a new session is started
- **THEN:** a packet change is recorded with the new hash, the time and `AGENTS.md` as the changed file

#### Scenario AC-21: Six changes in seven days give a churn warning naming the files
- **GIVEN:** six recorded packet changes in the last seven days, four of them in `AGENTS.md`
- **WHEN:** the developer runs `faber-cache status`
- **THEN:** a churn warning is shown that names `AGENTS.md` first and advises keeping often-edited files out of the packet

#### Scenario AC-22: Five changes in seven days give no warning
- **GIVEN:** five recorded packet changes in the last seven days
- **WHEN:** the developer runs `faber-cache doctor`
- **THEN:** no churn warning is shown

#### Scenario AC-23: A base older than its packet is shown as stale
Moved to [feature 06](../06-claude-desktop-base/acceptance_criteria.md) `AC-15` on 2026-12-10.

### Group E: Desktop morning base

#### Scenario AC-24: Init writes the skill when the developer says yes
Moved to [feature 06](../06-claude-desktop-base/acceptance_criteria.md) `AC-01` on 2026-12-10.

#### Scenario AC-25: Init writes no skill when the developer says no
Moved to [feature 06](../06-claude-desktop-base/acceptance_criteria.md) `AC-02` on 2026-12-10.

#### Scenario AC-26: The skill records a base for the project
Moved to [feature 06](../06-claude-desktop-base/acceptance_criteria.md) `AC-03` on 2026-12-10.

#### Scenario AC-27: Answering no to keep-warm schedules nothing
Moved to [feature 06](../06-claude-desktop-base/acceptance_criteria.md) `AC-04` on 2026-12-10.

#### Scenario AC-28: A keep-warm end time in the past is refused
Moved to [feature 06](../06-claude-desktop-base/acceptance_criteria.md) `AC-05` on 2026-12-10.

#### Scenario AC-29: A job run before the end time records a ping
Moved to [feature 06](../06-claude-desktop-base/acceptance_criteria.md) `AC-06` on 2026-12-10.

#### Scenario AC-30: The first job run at or after the end time stops without a ping
Moved to [feature 06](../06-claude-desktop-base/acceptance_criteria.md) `AC-07` on 2026-12-10.

#### Scenario AC-31: A stop cycle's requests are counted and none follows it (manual measurement)
Moved to [feature 06](../06-claude-desktop-base/acceptance_criteria.md) `AC-08` on 2026-12-10.

#### Scenario AC-32: A fork stops its inherited job and its requests are counted (manual measurement)
Moved to [feature 06](../06-claude-desktop-base/acceptance_criteria.md) `AC-09` on 2026-12-10.

#### Scenario AC-33: Forks of a skill base read the whole base (manual measurement)
Moved to [feature 06](../06-claude-desktop-base/acceptance_criteria.md) `AC-10` on 2026-12-10.

### Group F: Status

#### Scenario AC-34: Status shows a key's runs and an unconfirmed likely-warm time
- **GIVEN:** a key with completed runs at 09:00, 09:20 and 09:50
- **WHEN:** the developer runs `faber-cache status --project .` at 10:00
- **THEN:** the key shows the three runs with their cache reads and writes, and "likely warm until 10:50" marked not confirmed

#### Scenario AC-35: Status shows a desktop base with ping attempts and an unconfirmed likely-warm time
Moved to [feature 06](../06-claude-desktop-base/acceptance_criteria.md) `AC-11` on 2026-12-10.

#### Scenario AC-36: Status shows keep-warm cost against one rewrite, estimates marked
Moved to [feature 06](../06-claude-desktop-base/acceptance_criteria.md) `AC-12` on 2026-12-10.

#### Scenario AC-37: Status shows a key with no run in the lifetime as likely expired
- **GIVEN:** a key whose last completed run was 90 minutes ago
- **WHEN:** the developer runs `faber-cache status`
- **THEN:** the key is shown as likely expired and the output says the next session writes the packet once

#### Scenario AC-38: Status with no record says so
- **GIVEN:** a project with packet files and no recorded run or base
- **WHEN:** the developer runs `faber-cache status`
- **THEN:** the output shows the packet and says "no record yet"

#### Scenario AC-39: Status says once that sessions it did not start are not seen
- **GIVEN:** a project with recorded runs
- **WHEN:** the developer runs `faber-cache status`
- **THEN:** the output says exactly once that sessions not started by this tool are not counted

#### Scenario AC-40: Fork-route bases still appear in status
- **GIVEN:** a fork-route base built with `--route fork`
- **WHEN:** the developer runs `faber-cache status`
- **THEN:** the base is shown with its freshness and uses, as before this feature

### Group G: Desktop status line

#### Scenario AC-41: The desktop status line shows likely-warm time, pings and read share (manual check)
Moved to [feature 06](../06-claude-desktop-base/acceptance_criteria.md) `AC-16` on 2026-12-10.

### Group H: Fork mode

#### Scenario AC-42: Context control shows fork mode's measured default state
- **GIVEN:** no settings file sets fork mode, and the installed version and surface have a measured default
- **WHEN:** the developer opens `faber-cache context`
- **THEN:** fork mode is listed next to `excludeDynamicSystemPromptSections` with that measured state, "not set" as its source, and its one-line explanation

#### Scenario AC-43: An unmeasured version shows fork mode's default as unknown
- **GIVEN:** no settings file sets fork mode, and the installed version has no measured default for headless runs
- **WHEN:** the developer opens `faber-cache context`
- **THEN:** fork mode's headless default is shown as "unknown"

#### Scenario AC-44: Turning fork mode on changes only that setting
- **GIVEN:** fork mode is turned off in the user settings file
- **WHEN:** the developer turns it on in `faber-cache context` and saves
- **THEN:** the user settings file no longer turns fork mode off, and every other key in it is unchanged

#### Scenario AC-45: The screen confirms fork mode's new state after the save
- **GIVEN:** the developer has just turned fork mode on and saved
- **WHEN:** the screen re-reads the settings
- **THEN:** fork mode is shown as on with the user settings file as its source

### Group I: Cache keys

#### Scenario AC-46: Status makes no claim about effort before it is measured
- **GIVEN:** two runs on the same key except the effort setting, and effort not yet measured
- **WHEN:** the developer runs `faber-cache status`
- **THEN:** the output neither names effort as a key part nor says it is not one

### Group J: Compatibility

#### Scenario AC-47: The fork option runs today's fork route
- **GIVEN:** a project with packet files
- **WHEN:** the developer runs `faber-cache run --route fork --mode fixed` with a task
- **THEN:** the task runs as a fork of a base, as feature 01 specifies, and its record names the fork route

#### Scenario AC-48: MCP runs keep the read-only profile on the new route
- **GIVEN:** a project whose config names an editing profile
- **WHEN:** an agent calls `cache_run` over MCP with route `system-prompt`
- **THEN:** the task runs on the system-prompt route with the read-only profile

#### Scenario AC-49: Antigravity runs are unchanged
- **GIVEN:** a project configured for `agy`
- **WHEN:** the developer runs `faber-cache run` with a task
- **THEN:** the task runs on the prefix route, as feature 01 (`FR-07.3`) specifies

### Group K: Added in review

#### Scenario AC-50: A file the developer excludes is left out of the packet
- **GIVEN:** a project whose `CLAUDE.md` imports a file that the developer's own settings exclude from automatic loading
- **WHEN:** the packet is rendered
- **THEN:** that file's content is not in the packet, and `status` lists it as excluded by the developer

#### Scenario AC-51: No run on this route is labeled hit or miss
- **GIVEN:** runs on the system-prompt route with any cache numbers
- **WHEN:** the developer runs `faber-cache stats`
- **THEN:** none of them is counted as a hit or a miss, and the fork route's runs keep their feature 01 flags

#### Scenario AC-52: A warm-up on a warm cache reads the packet, against a paired control (manual measurement)
- **GIVEN:** a packet of about 20K tokens read by a session 10 minutes earlier, and a matched control without the packet prepared the same way
- **WHEN:** a fan-out sends its warm-up, and the control sends the same warm-up
- **THEN:** the warm-up's first-request cache read exceeds the control's by at least 90% of the packet's tokens

#### Scenario AC-53: A fan-out with a failed warm-up runs its tasks after one retry
- **GIVEN:** an engine that fails the warm-up request once and then succeeds
- **WHEN:** five tasks are started in one call
- **THEN:** the warm-up is sent twice, the tasks start after the second succeeds, and no record says "warm-up failed"

#### Scenario AC-54: A desktop base past its likely-warm time is unknown, not expired
Moved to [feature 06](../06-claude-desktop-base/acceptance_criteria.md) `AC-13` on 2026-12-10.

#### Scenario AC-55: An interrupted base load stays an unconfirmed start
Moved to [feature 06](../06-claude-desktop-base/acceptance_criteria.md) `AC-14` on 2026-12-10.

#### Scenario AC-56: A CLI run keeps the read-only profile on the new route
- **GIVEN:** the developer's own settings allow editing tools, and the project uses the default profile
- **WHEN:** the developer runs `faber-cache run` with a task
- **THEN:** the task runs with the read-only profile's tools and permission mode

#### Scenario AC-57: An interactive session without a usage source is recorded as launched, usage unknown
- **GIVEN:** no documented Claude Code output gives this tool an interactive session's usage
- **WHEN:** the developer opens a session with `faber-cache open` and sends a message
- **THEN:** the session is recorded as launched, and `status` shows its usage as unknown

#### Scenario AC-58: A printed command is not recorded as a run
- **GIVEN:** a project with packet files
- **WHEN:** the developer runs `faber-cache open --print`
- **THEN:** no run or launch is recorded

#### Scenario AC-59: Status says likely-warm is not scoped to the login
- **GIVEN:** an installed Claude Code version for which no documented output identifies the active login
- **WHEN:** the developer runs `faber-cache status`
- **THEN:** the likely-warm line says it is not scoped to the login

#### Scenario AC-60: A fan-out after a login change still sends its warm-up
- **GIVEN:** the system-prompt route (`--route system-prompt`), no documented output identifies the active login, so the key is unchanged, and the key has a completed run 10 minutes ago made under another login
- **WHEN:** five tasks are started in one call
- **THEN:** one warm-up request is sent before the tasks

#### Scenario AC-61: The desktop line shows likely warm after a ping with no later request
Moved to [feature 06](../06-claude-desktop-base/acceptance_criteria.md) `AC-17` on 2026-12-10.

#### Scenario AC-62: The desktop line in a fork past the likely-warm time shows "unknown"
Moved to [feature 06](../06-claude-desktop-base/acceptance_criteria.md) `AC-18` on 2026-12-10.

#### Scenario AC-63: Doctor lists the login limit until the login is part of the key
- **GIVEN:** an installed Claude Code version for which no documented output identifies the active login
- **WHEN:** the developer runs `faber-cache doctor`
- **THEN:** the output says that the likely-warm time in `status` is not scoped to the login

#### Scenario AC-64: A second headless run reads the packet, against a paired control (manual measurement)
- **GIVEN:** a packet of about 20K tokens, a first `faber-cache run --route system-prompt` on it within the last hour, and a matched control without the packet run the same way
- **WHEN:** a second `faber-cache run --route system-prompt` sends one task
- **THEN:** its first request's cache read exceeds the control's second-run read by at least 90% of the packet's tokens

#### Scenario AC-65: A launch without reported usage does not move the likely-warm time
- **GIVEN:** a key whose last headless run was at 09:00, and a session opened with `faber-cache open` at 09:40 whose usage was not reported
- **WHEN:** the developer runs `faber-cache status` at 09:50
- **THEN:** the key is shown "likely warm until 10:00"

### Group L: Fork route as the default of `run` (`FR-11`, 2026-12-17)

Unless a scenario says otherwise, `excludeDynamicSystemPromptSections` is on in the Claude Code user settings and the project has packet files.

#### Scenario AC-66: A run with no route forks a fresh base in default-prompt mode
- **GIVEN:** a fresh fork-route base for the project's default-prompt key
- **WHEN:** the developer runs `faber-cache run` with a task and no `--route`
- **THEN:** the task's record has route `fork`, mode `default`, and that base

#### Scenario AC-67: The system-prompt option keeps the system-prompt route
- **GIVEN:** no fork-route base for the project
- **WHEN:** the developer runs `faber-cache run --route system-prompt` with a task
- **THEN:** the task runs with the packet in the system prompt and no fork-route base is built

#### Scenario AC-68: The first single run of the hour builds a base and forks its warm-up
- **GIVEN:** no fork-route base for the project's default-prompt key and no earlier call for that key
- **WHEN:** the developer runs `faber-cache run` with one task and no `--uses`
- **THEN:** one build and one warm-up are recorded, and the task runs as a fork of the warm-up session

#### Scenario AC-69: A fan-out with no route builds one base, warms it once and forks every task
- **GIVEN:** no fork-route base for the project's default-prompt key
- **WHEN:** the developer runs `faber-cache run --tasks` with three tasks and no `--route`
- **THEN:** one build and one warm-up are recorded, and all three tasks run as forks of the warm-up session

#### Scenario AC-70: Without the per-machine-sections setting, a run with no route falls back to the system-prompt route
- **GIVEN:** `excludeDynamicSystemPromptSections` is off
- **WHEN:** the developer runs `faber-cache run` with a task and neither `--route` nor `--mode`
- **THEN:** the task runs on the system-prompt route and its record's note says "fork route needs excludeDynamicSystemPromptSections"

#### Scenario AC-71: Without the per-machine-sections setting, default-prompt mode named by the caller is still refused
- **GIVEN:** `excludeDynamicSystemPromptSections` is off
- **WHEN:** the developer runs `faber-cache run --mode default` with a task
- **THEN:** the command is refused with the reason, and no session is started

#### Scenario AC-72: A mode without a route runs on the fork route
- **GIVEN:** no fork-route base for the project
- **WHEN:** the developer runs `faber-cache run --mode fixed --uses 2` with a task and no `--route`
- **THEN:** the task's record has route `fork` and mode `fixed`

#### Scenario AC-73: A warm with no route builds the base that the next run forks
- **GIVEN:** no fork-route base for the project
- **WHEN:** the developer runs `faber-cache warm`, then `faber-cache run` with one task, both with no route
- **THEN:** the run's record names the base that `warm` built, and no second build is recorded

#### Scenario AC-74: An MCP run with no route forks with the read-only profile
- **GIVEN:** an agent connected to `faber-cache mcp`, and a project whose config names an editing profile
- **WHEN:** the agent calls `cache_run` with two tasks and no route
- **THEN:** both tasks run as forks of one default-prompt base with the read-only profile's tools and permission mode

#### Scenario AC-75: The headless check is re-run on the default route and reported (manual measurement)
- **GIVEN:** the released version with this change, Claude Code's released version, the cheapest model
- **WHEN:** the feature 12 headless check runs ten tasks per arm with no `--route`, for the simple and the context set, once cache-first and once plain-first
- **THEN:** the four results, with the saving after 1, 3 and 10 tasks, are in the benchmark document

#### Scenario AC-76: A run with one expected use builds no base
- **GIVEN:** no fork-route base for the project's default-prompt key
- **WHEN:** the developer runs `faber-cache run --uses 1` with a task
- **THEN:** the task is recorded as a no-base run with the packet in front, and no build is recorded

#### Scenario AC-77: The fallback line goes to standard error, not to the JSON output
- **GIVEN:** `excludeDynamicSystemPromptSections` is off
- **WHEN:** the developer runs `faber-cache run --json` with a task and no route
- **THEN:** standard output is valid JSON with the run's record, and the line naming the setting is on standard error

#### Scenario AC-78: Without the per-machine-sections setting, a warm with no route sends the system-prompt warm-up
- **GIVEN:** `excludeDynamicSystemPromptSections` is off
- **WHEN:** the developer runs `faber-cache warm` with no route
- **THEN:** one system-prompt warm-up is recorded, and no fork-route base is built

#### Scenario AC-79: The fork option without a mode keeps fixed-prompt mode
- **GIVEN:** no fork-route base for the project
- **WHEN:** the developer runs `faber-cache run --route fork --uses 2` with a task
- **THEN:** the build record names the fixed-prompt mode

#### Scenario AC-80: The fallback note is kept next to a failed warm-up note
- **GIVEN:** `excludeDynamicSystemPromptSections` is off, and an engine that fails every warm-up request
- **WHEN:** the developer runs `faber-cache run --tasks` with two tasks and no route
- **THEN:** each task's record note contains both "warm-up failed" and "fork route needs excludeDynamicSystemPromptSections"

#### Scenario AC-81: A default-route run keeps the developer's own MCP servers and hooks
- **GIVEN:** the developer's settings name an MCP server and a hook
- **WHEN:** the developer runs `faber-cache run` with a task and no route
- **THEN:** the session is started without the options that turn off the developer's settings sources and MCP servers

#### Scenario AC-82: A fresh base is forked with no new warm-up
- **GIVEN:** a fork-route base for the default-prompt key, built and warmed 10 minutes ago
- **WHEN:** the developer runs `faber-cache run --tasks` with two tasks and no route
- **THEN:** no build and no warm-up are recorded, and both tasks run as forks of the existing warm-up session

#### Scenario AC-83: One expected use with three tasks still builds and runs every task
- **GIVEN:** no fork-route base for the project's default-prompt key
- **WHEN:** the developer runs `faber-cache run --uses 1 --tasks` with three tasks and no route
- **THEN:** one build and one warm-up are recorded, and three fork runs follow

#### Scenario AC-84: A one-task list builds as a single task does
- **GIVEN:** no fork-route base for the project's default-prompt key
- **WHEN:** the developer runs `faber-cache run --tasks` with a list of one task and no route
- **THEN:** one build and one warm-up are recorded, and the task runs as a fork of the warm-up session

#### Scenario AC-85: A one-task list with one expected use builds no base
- **GIVEN:** no fork-route base for the project's default-prompt key
- **WHEN:** the developer runs `faber-cache run --uses 1 --tasks` with a list of one task and no route
- **THEN:** the task is recorded as a no-base run with the packet in front, and no build is recorded

### Launch checks

#### Scenario AC-86: Outside imports stay out of the packet
- **GIVEN:** a project entry imports an internal document that imports a file outside the project
- **WHEN:** the packet is built
- **THEN:** the outside content is omitted and the omission is reported locally

#### Scenario AC-87: Links cannot expand the selected folder
- **GIVEN:** a listed project file or imported file points outside the project through a link
- **WHEN:** a base is prepared
- **THEN:** the linked outside content is absent from the packet

#### Scenario AC-88: The local list can select a shared document
- **GIVEN:** a developer explicitly adds an external document to the local list
- **WHEN:** the packet is built
- **THEN:** the selected document is included once and remains subject to the scan
