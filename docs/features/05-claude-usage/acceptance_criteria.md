---
id: feature.claude-usage.acceptance_criteria
type: acceptance_criteria
feature: claude-usage
status: draft
last_updated: 2026-12-09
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
| `AC-23` | `FR-04`, `FR-06` | Edge Case | A base older than its packet is shown as stale | `Draft` |
| `AC-24` | `FR-05` | Happy Path | Init writes the skill when the developer says yes | `Draft` |
| `AC-25` | `FR-05` | Edge Case | Init writes no skill when the developer says no | `Draft` |
| `AC-26` | `FR-05` | Happy Path | The skill records a base for the project | `Draft` |
| `AC-27` | `FR-05` | Happy Path | Answering no to keep-warm schedules nothing | `Draft` |
| `AC-28` | `FR-05` | Error Handling | A keep-warm end time in the past is refused | `Draft` |
| `AC-29` | `FR-05` | Happy Path | A job run before the end time records a ping | `Draft` |
| `AC-30` | `FR-05` | Happy Path | The first job run at or after the end time stops without a ping | `Draft` |
| `AC-31` | `FR-05` | Happy Path | A stop cycle's requests are counted and none follows it (manual measurement) | `Draft` |
| `AC-32` | `FR-05` | Edge Case | A fork stops its inherited job and its requests are counted (manual measurement) | `Draft` |
| `AC-33` | `FR-05` | Happy Path | Forks of a skill base read the whole base (manual measurement) | `Draft` |
| `AC-34` | `FR-06` | Happy Path | Status shows a key's runs and an unconfirmed likely-warm time | `Draft` |
| `AC-35` | `FR-06` | Happy Path | Status shows a desktop base with ping attempts and an unconfirmed likely-warm time | `Draft` |
| `AC-36` | `FR-06` | Happy Path | Status shows keep-warm cost against one rewrite, estimates marked | `Draft` |
| `AC-37` | `FR-06` | Edge Case | Status shows a key with no run in the lifetime as likely expired | `Draft` |
| `AC-38` | `FR-06` | Edge Case | Status with no record says so | `Draft` |
| `AC-39` | `FR-06` | Edge Case | Status says once that sessions it did not start are not seen | `Draft` |
| `AC-40` | `FR-06`, `FR-10` | Happy Path | Fork-route bases still appear in status | `Draft` |
| `AC-41` | `FR-07` | Happy Path | The desktop status line shows likely-warm time, pings and read share (manual check) | `Draft` |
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
| `AC-54` | `FR-06` | Edge Case | A desktop base past its likely-warm time is unknown, not expired | `Draft` |
| `AC-55` | `FR-05`, `FR-06` | Error Handling | An interrupted base load stays an unconfirmed start | `Draft` |
| `AC-56` | `FR-02`, `FR-10` | Edge Case | A CLI run keeps the read-only profile on the new route | `Draft` |
| `AC-57` | `FR-02` | Edge Case | An interactive session without a usage source is recorded as launched, usage unknown | `Draft` |
| `AC-58` | `FR-02` | Edge Case | A printed command is not recorded as a run | `Draft` |
| `AC-59` | `FR-06`, `FR-09` | Edge Case | Status says likely-warm is not scoped to the login | `Draft` |
| `AC-60` | `FR-03` | Edge Case | A fan-out after a login change still sends its warm-up | `Draft` |
| `AC-61` | `FR-07` | Edge Case | The desktop line shows likely warm after a ping with no later request | `Draft` |
| `AC-62` | `FR-07` | Edge Case | The desktop line in a fork past the likely-warm time shows "unknown" | `Draft` |
| `AC-63` | `FR-09` | Edge Case | Doctor lists the login limit until the login is part of the key | `Draft` |
| `AC-64` | `FR-02` | Happy Path | A second headless run reads the packet, against a paired control (manual measurement) | `Draft` |
| `AC-65` | `FR-06` | Edge Case | A launch without reported usage does not move the likely-warm time | `Draft` |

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

#### Scenario AC-15: A fan-out sends one warm-up before the tasks
- **GIVEN:** a project with packet files
- **WHEN:** five tasks are started in one `faber-cache run --tasks` call
- **THEN:** exactly one warm-up request finishes before any of the five tasks starts, and it is recorded as a warm-up run

#### Scenario AC-16: A single task sends no warm-up
- **GIVEN:** a project with packet files
- **WHEN:** one task is started with `faber-cache run`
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
- **GIVEN:** a desktop base recorded with one packet hash, and a packet file edited after it
- **WHEN:** the developer runs `faber-cache status`
- **THEN:** the base is shown as stale with the advice to start a new base

### Group E: Desktop morning base

#### Scenario AC-24: Init writes the skill when the developer says yes
- **GIVEN:** no `faber-base` skill in the developer's skills
- **WHEN:** the developer runs `faber-cache init` and answers "yes" to the skill question
- **THEN:** the `faber-base` skill is written to the developer's user-level skills

#### Scenario AC-25: Init writes no skill when the developer says no
- **GIVEN:** no `faber-base` skill in the developer's skills
- **WHEN:** the developer runs `faber-cache init` and answers "no" to the skill question
- **THEN:** no skill file is written

#### Scenario AC-26: The skill records a base for the project
- **GIVEN:** the skill is installed and a new desktop session is open in a project folder
- **WHEN:** the developer runs the skill
- **THEN:** a base is recorded for that project with its start time, packet hash and base ID, and `faber-cache status` shows it

#### Scenario AC-27: Answering no to keep-warm schedules nothing
- **GIVEN:** the skill is running in a new session
- **WHEN:** the developer answers "no" to keep-warm
- **THEN:** no recurring job is scheduled and the base is recorded with keep-warm off

#### Scenario AC-28: A keep-warm end time in the past is refused
- **GIVEN:** the skill is running at 14:00
- **WHEN:** the developer gives 13:00 as the end time
- **THEN:** the skill says the time has passed and asks again, and no job is scheduled

#### Scenario AC-29: A job run before the end time records a ping
- **GIVEN:** a base with keep-warm until 18:00
- **WHEN:** the job's command is called for that base at 15:00
- **THEN:** the command answers "ping" and one ping attempt is recorded for the base

#### Scenario AC-30: The first job run at or after the end time stops without a ping
- **GIVEN:** a base with keep-warm until 18:00
- **WHEN:** the job's command is called for that base at 18:10
- **THEN:** the command answers "stop" and a stop is recorded, with no ping

#### Scenario AC-31: A stop cycle's requests are counted and none follows it (manual measurement)
- **GIVEN:** a desktop base with keep-warm until a time 100 minutes ahead
- **WHEN:** the first job run after the end time completes and an hour passes
- **THEN:** the number of model requests from that run's trigger to its end is recorded, and the base makes no request after it

#### Scenario AC-32: A fork stops its inherited job and its requests are counted (manual measurement)
- **GIVEN:** a base with keep-warm on and a fork made with the app's Fork action
- **WHEN:** the inherited job fires in the fork
- **THEN:** the fork deletes its job, the number of model requests from the trigger to the end is recorded, no further job run happens in the fork, and the base keeps pinging

#### Scenario AC-33: Forks of a skill base read the whole base (manual measurement)
- **GIVEN:** a base started by the skill
- **WHEN:** two forks are made within the hour and each sends one message
- **THEN:** each fork's first request reads the base's whole prefix and writes under 1K tokens

### Group F: Status

#### Scenario AC-34: Status shows a key's runs and an unconfirmed likely-warm time
- **GIVEN:** a key with completed runs at 09:00, 09:20 and 09:50
- **WHEN:** the developer runs `faber-cache status --project .` at 10:00
- **THEN:** the key shows the three runs with their cache reads and writes, and "likely warm until 10:50" marked not confirmed

#### Scenario AC-35: Status shows a desktop base with ping attempts and an unconfirmed likely-warm time
- **GIVEN:** a desktop base started at 09:00 with keep-warm until 18:00 and three recorded ping attempts, the last at 11:15
- **WHEN:** the developer runs `faber-cache status` at 11:30
- **THEN:** the base is shown with start 09:00, keep-warm until 18:00, `3` ping attempts, and "likely warm until 12:15" marked as not confirmed

#### Scenario AC-36: Status shows keep-warm cost against one rewrite, estimates marked
- **GIVEN:** a desktop base with three pings whose token counts were not reported to this tool
- **WHEN:** the developer runs `faber-cache status`
- **THEN:** the cost of the pings is shown as estimated from the packet size and the measured requests per ping, next to the cost of writing the packet again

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
- **GIVEN:** the optional desktop add-on is on and a base with keep-warm is open
- **WHEN:** the base session's last request was 10 minutes ago
- **THEN:** the line shows "likely warm" for 50 more minutes marked not confirmed, the ping attempts, the keep-warm end time, and the last request's cache read and write with its read share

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
- **WHEN:** an agent calls `cache_run` over MCP
- **THEN:** the task runs on the system-prompt route with the read-only profile

#### Scenario AC-49: Antigravity runs are unchanged
- **GIVEN:** a project configured for `agy`
- **WHEN:** the developer runs `faber-cache run` with a task
- **THEN:** the task runs on the prefix route, as feature 04 specifies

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
- **GIVEN:** a desktop base whose last recorded attempt was 90 minutes ago
- **WHEN:** the developer runs `faber-cache status`
- **THEN:** the base's state is shown as "unknown", with the note that forks may have kept it warm

#### Scenario AC-55: An interrupted base load stays an unconfirmed start
- **GIVEN:** the skill's command recorded a base, and the session was closed before its first reply
- **WHEN:** the developer runs `faber-cache status`
- **THEN:** the base is shown as started and not confirmed, and no confirmed cache event is shown for it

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
- **GIVEN:** no documented output identifies the active login, so the key is unchanged, and the key has a completed run 10 minutes ago made under another login
- **WHEN:** five tasks are started in one call
- **THEN:** one warm-up request is sent before the tasks

#### Scenario AC-61: The desktop line shows likely warm after a ping with no later request
- **GIVEN:** the optional desktop add-on is on in a base whose last ping attempt was recorded 10 minutes ago, and the session reported no request after it
- **WHEN:** the line is drawn
- **THEN:** the base's state is "likely warm", marked not confirmed

#### Scenario AC-62: The desktop line in a fork past the likely-warm time shows "unknown"
- **GIVEN:** the optional desktop add-on is on in a fork whose own last request was 90 minutes ago, and the base's last recorded attempt was 80 minutes ago
- **WHEN:** the line is drawn
- **THEN:** the base's state is "unknown"

#### Scenario AC-63: Doctor lists the login limit until the login is part of the key
- **GIVEN:** an installed Claude Code version for which no documented output identifies the active login
- **WHEN:** the developer runs `faber-cache doctor`
- **THEN:** the output says that the likely-warm time in `status` is not scoped to the login

#### Scenario AC-64: A second headless run reads the packet, against a paired control (manual measurement)
- **GIVEN:** a packet of about 20K tokens, a first `faber-cache run` on it within the last hour, and a matched control without the packet run the same way
- **WHEN:** a second `faber-cache run` sends one task
- **THEN:** its first request's cache read exceeds the control's second-run read by at least 90% of the packet's tokens

#### Scenario AC-65: A launch without reported usage does not move the likely-warm time
- **GIVEN:** a key whose last headless run was at 09:00, and a session opened with `faber-cache open` at 09:40 whose usage was not reported
- **WHEN:** the developer runs `faber-cache status` at 09:50
- **THEN:** the key is shown "likely warm until 10:00"
