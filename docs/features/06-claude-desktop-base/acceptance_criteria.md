---
id: feature.claude-desktop-base.acceptance_criteria
type: acceptance_criteria
feature: claude-desktop-base
status: draft
last_updated: 2026-12-11
---

# Claude Desktop Base Plugin — Acceptance Criteria (BDD)

> **Purpose:** the testable contract for [prd.md](prd.md). Tests run against a fake Claude Code unless a scenario says "manual measurement" (a real desktop app run on a named version, cheapest model, recorded under `docs/research/` and in the findings ledger) or "manual check" (a person looks at the desktop app). Scenarios `AC-03` to `AC-18` came from feature 05 on 2026-12-10 (its `AC-23` and `AC-26` to `AC-62` desktop scenarios); `AC-01` and `AC-02` replace its `init` skill scenarios.

---

## 1. Scenario Coverage & Traceability Matrix

| Scenario ID | Requirement | Group | Summary | Status |
| :--- | :--- | :--- | :--- | :--- |
| `AC-01` | `FR-01` | Happy Path | Installing the plugin gives the `faber-base` skill | `Draft` |
| `AC-02` | `FR-01` | Error Handling | The skill without `faber-cache` names the install command and records nothing | `Draft` |
| `AC-03` | `FR-02` | Happy Path | The skill records a base for the project | `Draft` |
| `AC-04` | `FR-03` | Happy Path | Answering no to keep-warm schedules nothing | `Draft` |
| `AC-05` | `FR-03` | Error Handling | A keep-warm end time in the past is refused | `Draft` |
| `AC-06` | `FR-03` | Happy Path | The watcher exits with ping after 50 idle minutes and records a ping | `Draft` |
| `AC-07` | `FR-03` | Happy Path | The watcher exits with stop at the end time and is not restarted | `Draft` |
| `AC-08` | `FR-03` | Happy Path | A ping and a stop wake are counted and nothing follows the stop (manual measurement) | `Draft` |
| `AC-09` | `FR-03` | Edge Case | A fork has no watcher and a watcher outside the base stops at once | `Draft` |
| `AC-10` | `FR-02` | Happy Path | Forks of a skill base read the whole base (manual measurement) | `Draft` |
| `AC-11` | `FR-04` | Happy Path | Status shows a desktop base with ping attempts and an unconfirmed likely-warm time | `Draft` |
| `AC-12` | `FR-04` | Happy Path | Status shows keep-warm cost against one rewrite, estimates marked | `Draft` |
| `AC-13` | `FR-04` | Edge Case | A desktop base past its likely-warm time is unknown, not expired | `Draft` |
| `AC-14` | `FR-02`, `FR-04` | Error Handling | An interrupted base load stays an unconfirmed start | `Draft` |
| `AC-15` | `FR-04` | Edge Case | A base older than its packet is shown as stale | `Draft` |
| `AC-16` | `FR-05` | Happy Path | The status line shows likely-warm time, pings and read share (manual check) | `Draft` |
| `AC-17` | `FR-05` | Edge Case | The line shows likely warm after a ping with no later request | `Draft` |
| `AC-18` | `FR-05` | Edge Case | The line in a fork past the likely-warm time shows "unknown" | `Draft` |
| `AC-19` | `FR-03` | Happy Path | Turning keep-warm on shows the estimated cost first | `Draft` |
| `AC-20` | `FR-02` | Edge Case | A new session without Fork does not read the base (manual measurement) | `Draft` |
| `AC-21` | `FR-02` | Edge Case | The desktop packet leaves out the files the app already loads | `Draft` |
| `AC-22` | `FR-03`, `FR-04` | Happy Path | A fork's prompt holds the ping back and shows in status | `Draft` |
| `AC-23` | `FR-03` | Edge Case | A session without the fork note is not counted as fork activity | `Draft` |
| `AC-24` | `FR-03` | Edge Case | The command answers stop in a session whose ID is not the base's | `Draft` |
| `AC-25` | `FR-03` | Happy Path | A prompt in the base holds the ping back | `Draft` |
| `AC-26` | `FR-03` | Edge Case | After a short sleep the watcher pings at once | `Draft` |
| `AC-27` | `FR-03` | Edge Case | After a sleep longer than the lifetime the watcher does not wake the base | `Draft` |
| `AC-28` | `FR-03` | Happy Path | Keep-warm keeps an idle Mac awake until the end time by default | `Draft` |
| `AC-29` | `FR-03` | Edge Case | With keep-awake off, no sleep hold is taken | `Draft` |

---

## 2. BDD Authoring Rules

1. **Behavior Over Implementation:** observable command, session and file outcomes only.
2. **Atomic Scenarios:** each scenario checks one outcome.
3. **Observable Assertions:** token counts, file contents, printed lines and exit codes.

---

## 3. Detailed BDD Scenarios

### Group A: Plugin

#### Scenario AC-01: Installing the plugin gives the `faber-base` skill
- **GIVEN:** the desktop app without the plugin
- **WHEN:** the developer installs the plugin
- **THEN:** `faber-base` is available as a skill in every project

#### Scenario AC-02: The skill without `faber-cache` names the install command and records nothing
- **GIVEN:** the plugin is installed and `faber-cache` is not on the path
- **WHEN:** the developer runs `faber-base`
- **THEN:** the skill shows the install command for `@fabersep/cache`, and no base is recorded

### Group B: Morning base

#### Scenario AC-03: The skill records a base for the project
- **GIVEN:** the plugin is installed and a new desktop session is open in a project folder
- **WHEN:** the developer runs the skill
- **THEN:** a base is recorded for that project with its start time, packet hash and base ID, and `faber-cache status` shows it

#### Scenario AC-10: Forks of a skill base read the whole base (manual measurement)
- **GIVEN:** a base started by the skill
- **WHEN:** two forks are made within the hour and each sends one message
- **THEN:** each fork's first request reads the base's whole prefix and writes under 1K tokens

#### Scenario AC-20: A new session without Fork does not read the base (manual measurement)
- **GIVEN:** a base started by the skill 10 minutes ago in a project
- **WHEN:** a new session (not a fork) is opened in the same project and sends one message
- **THEN:** its first request's cache read is no larger than a new session's in a project with no base, and the result is recorded in the findings ledger

#### Scenario AC-21: The desktop packet leaves out the files the app already loads
- **GIVEN:** a FaberSEP project with `CLAUDE.md` (which imports `AGENTS.md` and the memory index), master PRD and architecture
- **WHEN:** the developer runs `faber-base`
- **THEN:** the packet files the skill reads with `Read` hold master PRD and architecture only, and the output lists `CLAUDE.md`, `AGENTS.md` and the memory index as loaded by the app

### Group C: Keep-warm

#### Scenario AC-04: Answering no to keep-warm schedules nothing
- **GIVEN:** the skill is running in a new session
- **WHEN:** the developer answers "no" to keep-warm
- **THEN:** no watcher is started and the base is recorded with keep-warm off

#### Scenario AC-05: A keep-warm end time in the past is refused
- **GIVEN:** the skill is running at 14:00
- **WHEN:** the developer gives 13:00 as the end time
- **THEN:** the skill says the time has passed and asks again, and no watcher is started

#### Scenario AC-06: The watcher exits with ping after 50 idle minutes and records a ping
- **GIVEN:** a base with keep-warm until 18:00 whose watcher started at 14:00, and no prompt from the base or a fork since
- **WHEN:** the clock reaches 14:50
- **THEN:** the watcher exits with the ping exit code, one ping is recorded for the base, and the base starts a new watcher

#### Scenario AC-07: The watcher exits with stop at the end time and is not restarted
- **GIVEN:** a base with keep-warm until 18:00 whose watcher started at 17:40
- **WHEN:** the clock reaches 18:00
- **THEN:** the watcher exits with the stop exit code, a stop is recorded with no ping, and no new watcher is started

#### Scenario AC-08: A ping and a stop wake are counted and nothing follows the stop (manual measurement)
- **GIVEN:** a desktop base with keep-warm, a short test gap and an end time 15 minutes ahead
- **WHEN:** one ping wake and the stop wake happen and an hour passes
- **THEN:** the number of model requests of each wake is recorded, each reads the whole base, and the base makes no request after the stop wake

#### Scenario AC-09: A fork has no watcher and a watcher outside the base stops at once
- **GIVEN:** a base with keep-warm on, a fork made with the app's Fork action, and a watcher started by hand in the fork
- **WHEN:** the fork's first request ends and the hand-started watcher runs
- **THEN:** the fork's `Stop` hook input lists no background task from the base, and the hand-started watcher exits with stop at once, recording a fork stop

#### Scenario AC-19: Turning keep-warm on shows the estimated cost first
- **GIVEN:** the skill is running at 09:00 with a packet of about 37K tokens
- **WHEN:** the developer answers 18:00 as the end time
- **THEN:** before the watcher is started, the skill shows the estimated cost of one ping and of a fully idle span up to 18:00, next to the cost of writing the base again, marked as estimated

#### Scenario AC-22: A fork's prompt holds the ping back and shows in status
- **GIVEN:** a base with keep-warm until 18:00 whose watcher started at 14:00, and the hook recorded a prompt from a fork of that base at 14:30
- **WHEN:** the clock reaches 14:50, and the developer runs `faber-cache status`
- **THEN:** the watcher is still waiting (no ping), and status shows the fork's prompt at 14:30 and "likely warm until 15:30" marked not confirmed

#### Scenario AC-23: A session without the fork note is not counted as fork activity
- **GIVEN:** a base, and a new session in the same project whose first prompt has no fork note
- **WHEN:** that session submits prompts and the base's watcher has run for 30 minutes
- **THEN:** no fork activity is recorded for the base

#### Scenario AC-24: The command answers stop in a session whose ID is not the base's
- **GIVEN:** a base recorded with its session ID, and the keep-warm command called with that base ID from a session with another session ID
- **WHEN:** the command runs before the keep-warm end time
- **THEN:** it answers "stop" and records a fork stop, with no ping

#### Scenario AC-25: A prompt in the base holds the ping back
- **GIVEN:** a base with keep-warm whose watcher started at 14:00, and the developer sent a prompt in the base at 14:40
- **WHEN:** the clock reaches 14:50
- **THEN:** the watcher is still waiting, and it exits with ping at 15:30 if nothing else happens

#### Scenario AC-26: After a short sleep the watcher pings at once
- **GIVEN:** a base with keep-warm whose watcher started at 14:00, and the Mac asleep from 14:10 to 14:55
- **WHEN:** the Mac wakes at 14:55
- **THEN:** the watcher exits with the ping exit code within its first check, and a ping is recorded

#### Scenario AC-27: After a sleep longer than the lifetime the watcher does not wake the base
- **GIVEN:** a base with keep-warm until 18:00 whose watcher started at 12:00, and the Mac asleep from 12:10 to 13:30
- **WHEN:** the Mac wakes at 13:30
- **THEN:** the watcher records keep-warm as lapsed and does not exit, no request is sent by the base, and `faber-cache status` shows the lapse

#### Scenario AC-28: Keep-warm keeps an idle Mac awake until the end time by default
- **GIVEN:** a base on macOS with keep-warm until 18:00 and default settings
- **WHEN:** the watcher is running at 14:00
- **THEN:** an idle-sleep hold tied to the watcher's process is active, and it is gone after the watcher's stop at 18:00

#### Scenario AC-29: With keep-awake off, no sleep hold is taken
- **GIVEN:** the plugin's settings have `keepAwake: false`
- **WHEN:** keep-warm is turned on
- **THEN:** no sleep hold is taken, and the skill and `status` say the computer may sleep

### Group D: Status

#### Scenario AC-11: Status shows a desktop base with ping attempts and an unconfirmed likely-warm time
- **GIVEN:** a desktop base started at 09:00 with keep-warm until 18:00 and three recorded ping attempts, the last at 11:15
- **WHEN:** the developer runs `faber-cache status` at 11:30
- **THEN:** the base is shown with start 09:00, keep-warm until 18:00, `3` ping attempts, and "likely warm until 12:15" marked as not confirmed

#### Scenario AC-12: Status shows keep-warm cost against one rewrite, estimates marked
- **GIVEN:** a desktop base with three pings whose token counts were not reported to this tool
- **WHEN:** the developer runs `faber-cache status`
- **THEN:** the cost of the pings is shown as estimated from the packet size and the measured requests per ping, next to the cost of writing the base again

#### Scenario AC-13: A desktop base past its likely-warm time is unknown, not expired
- **GIVEN:** a desktop base whose last recorded attempt was 90 minutes ago
- **WHEN:** the developer runs `faber-cache status`
- **THEN:** the base's state is shown as "unknown", with the note that forks may have kept it warm

#### Scenario AC-14: An interrupted base load stays an unconfirmed start
- **GIVEN:** the skill's command recorded a base, and the session was closed before its first reply
- **WHEN:** the developer runs `faber-cache status`
- **THEN:** the base is shown as started and not confirmed, and no confirmed cache event is shown for it

#### Scenario AC-15: A base older than its packet is shown as stale
- **GIVEN:** a desktop base recorded with one packet hash, and a packet file edited after it
- **WHEN:** the developer runs `faber-cache status`
- **THEN:** the base is shown as stale with the advice to start a new base

### Group E: Status line

#### Scenario AC-16: The status line shows likely-warm time, pings and read share (manual check)
- **GIVEN:** the plugin's status line is on and a base with keep-warm is open
- **WHEN:** the base session's last request was 10 minutes ago
- **THEN:** the line shows "likely warm" for 50 more minutes marked not confirmed, the ping attempts, the keep-warm end time, and the last request's cache read and write with its read share

#### Scenario AC-17: The line shows likely warm after a ping with no later request
- **GIVEN:** the plugin's status line is on in a base whose last ping attempt was recorded 10 minutes ago, and the session reported no request after it
- **WHEN:** the line is drawn
- **THEN:** the base's state is "likely warm", marked not confirmed

#### Scenario AC-18: The line in a fork past the likely-warm time shows "unknown"
- **GIVEN:** the plugin's status line is on in a fork whose own last request was 90 minutes ago, and the base's last recorded attempt was 80 minutes ago
- **WHEN:** the line is drawn
- **THEN:** the base's state is "unknown"
