---
id: feature.claude-usage.acceptance_criteria
type: acceptance_criteria
feature: claude-usage
status: draft
last_updated: 2026-12-09
---

# Claude Code Usage and Integration — Acceptance Criteria (BDD)

> **Purpose:** the testable contract for [prd.md](prd.md). Tests run against a fake Claude Code unless a scenario says "manual measurement" (a real Claude Code run on a named version, cheapest model, recorded under `docs/research/` and in the findings ledger). Discussions and approvals are recorded in the PRD's Review & Approval Record.

---

## 1. Scenario Coverage & Traceability Matrix

| Scenario ID | Requirement | Group | Summary | Status |
| :--- | :--- | :--- | :--- | :--- |
| `AC-01` | `FR-01` | Happy Path | The packet holds the present files in order and lists the skipped ones | `Draft` |
| `AC-02` | `FR-01` | Error Handling | No packet file at all refuses to start | `Draft` |
| `AC-03` | `FR-01` | Edge Case | Unchanged files give a byte-identical packet | `Draft` |
| `AC-04` | `FR-01` | Happy Path | The packet starts with the snapshot note | `Draft` |
| `AC-05` | `FR-02` | Happy Path | A terminal session gets the packet in its system prompt | `Draft` |
| `AC-06` | `FR-02` | Happy Path | The packet's own files are not auto-loaded a second time | `Draft` |
| `AC-07` | `FR-02` | Edge Case | The developer's settings files are unchanged after a run | `Draft` |
| `AC-08` | `FR-02` | Happy Path | Print mode shows the command and starts nothing | `Draft` |
| `AC-09` | `FR-02` | Happy Path | A second fresh session reads the packet from cache (manual measurement) | `Draft` |
| `AC-10` | `FR-03` | Happy Path | A cold fan-out sends one warm-up before the tasks | `Draft` |
| `AC-11` | `FR-03` | Edge Case | A warm fan-out sends no warm-up | `Draft` |
| `AC-12` | `FR-03` | Happy Path | After the warm-up every parallel task reads the packet (manual measurement) | `Draft` |
| `AC-13` | `FR-04` | Happy Path | A changed packet file is recorded as a packet change | `Draft` |
| `AC-14` | `FR-04` | Edge Case | Six changes in seven days give a churn warning naming the files | `Draft` |
| `AC-15` | `FR-04` | Edge Case | Five changes in seven days give no warning | `Draft` |
| `AC-16` | `FR-04`, `FR-06` | Edge Case | A base older than its packet is shown as stale | `Draft` |
| `AC-17` | `FR-05` | Happy Path | Init installs the skill only when the developer agrees | `Draft` |
| `AC-18` | `FR-05` | Happy Path | The skill records a base for the project | `Draft` |
| `AC-19` | `FR-05` | Happy Path | The skill asks for a keep-warm end time and accepts "no" | `Draft` |
| `AC-20` | `FR-05` | Error Handling | A keep-warm end time in the past is refused | `Draft` |
| `AC-21` | `FR-05` | Happy Path | Keep-warm stops itself at the chosen time (manual measurement) | `Draft` |
| `AC-22` | `FR-05` | Edge Case | A fork stops the ping job it inherited (manual measurement) | `Draft` |
| `AC-23` | `FR-05` | Happy Path | Forks of a skill base read the whole base (manual measurement) | `Draft` |
| `AC-24` | `FR-06` | Happy Path | Status shows packet, expiry, base, pings and cost | `Draft` |
| `AC-25` | `FR-06` | Edge Case | Status shows an expired cache with what to do | `Draft` |
| `AC-26` | `FR-07` | Happy Path | The desktop status line shows warm state and pings (manual check) | `Draft` |
| `AC-27` | `FR-08` | Happy Path | Context control shows fork mode with its state and source | `Draft` |
| `AC-28` | `FR-08` | Happy Path | Fork mode can be turned on from context control | `Draft` |
| `AC-29` | `FR-09` | Edge Case | A read drop after a model change names the model as the cause | `Draft` |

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

#### Scenario AC-03: Unchanged files give a byte-identical packet
- **GIVEN:** a project whose packet files have not changed
- **WHEN:** two sessions are started an hour apart
- **THEN:** both sessions receive packet files with the same bytes

#### Scenario AC-04: The packet starts with the snapshot note
- **GIVEN:** any project with packet files
- **WHEN:** the packet is rendered
- **THEN:** its first lines say it is a copy taken at the newest file's change time and that a file's current content is what reading the file returns

### Group B: System-prompt route

#### Scenario AC-05: A terminal session gets the packet in its system prompt
- **GIVEN:** a project with packet files
- **WHEN:** the developer runs `faber-cache open --project .`
- **THEN:** Claude Code is started in the project folder with the rendered packet added to its system prompt and with the developer's own settings sources

#### Scenario AC-06: The packet's own files are not auto-loaded a second time
- **GIVEN:** a project whose `CLAUDE.md` and `AGENTS.md` are in the packet
- **WHEN:** a session is started by `faber-cache open`
- **THEN:** that session's start excludes those two files from automatic loading and keeps every other auto-loaded file

#### Scenario AC-07: The developer's settings files are unchanged after a run
- **GIVEN:** the developer's user and project settings files
- **WHEN:** `faber-cache run` finishes a task
- **THEN:** every settings file has the same content as before the run

#### Scenario AC-08: Print mode shows the command and starts nothing
- **GIVEN:** a project with packet files
- **WHEN:** the developer runs `faber-cache open --project . --print`
- **THEN:** the full command is printed and no Claude Code process is started

#### Scenario AC-09: A second fresh session reads the packet from cache (manual measurement)
- **GIVEN:** a packet of about 20K tokens and a first session on it within the last hour
- **WHEN:** a second session is started by `faber-cache open` and sends one message
- **THEN:** that message's cache read covers the packet and its cache write is under the packet's size

### Group C: Runner fan-out

#### Scenario AC-10: A cold fan-out sends one warm-up before the tasks
- **GIVEN:** a project whose packet has no recorded read within the last hour
- **WHEN:** five tasks are started together through `faber-cache run`
- **THEN:** exactly one warm-up request finishes before any of the five tasks starts, and it is recorded as a warm-up run

#### Scenario AC-11: A warm fan-out sends no warm-up
- **GIVEN:** a project whose packet was read 10 minutes ago
- **WHEN:** five tasks are started together
- **THEN:** no warm-up request is sent

#### Scenario AC-12: After the warm-up every parallel task reads the packet (manual measurement)
- **GIVEN:** a cold packet of about 20K tokens
- **WHEN:** five tasks are started together
- **THEN:** each task's first request reads the packet from cache

### Group D: Packet stability

#### Scenario AC-13: A changed packet file is recorded as a packet change
- **GIVEN:** a project whose packet was rendered before
- **WHEN:** `AGENTS.md` is edited and a new session is started
- **THEN:** a packet change is recorded with the new hash, the time and `AGENTS.md` as the changed file

#### Scenario AC-14: Six changes in seven days give a churn warning naming the files
- **GIVEN:** six recorded packet changes in the last seven days, four of them in `AGENTS.md`
- **WHEN:** the developer runs `faber-cache status`
- **THEN:** a churn warning is shown that names `AGENTS.md` first and advises keeping often-edited files out of the packet

#### Scenario AC-15: Five changes in seven days give no warning
- **GIVEN:** five recorded packet changes in the last seven days
- **WHEN:** the developer runs `faber-cache doctor`
- **THEN:** no churn warning is shown

#### Scenario AC-16: A base older than its packet is shown as stale
- **GIVEN:** a desktop base recorded with one packet hash, and a packet file edited after it
- **WHEN:** the developer runs `faber-cache status`
- **THEN:** the base is shown as stale with the advice to start a new base

### Group E: Desktop morning base

#### Scenario AC-17: Init installs the skill only when the developer agrees
- **GIVEN:** no `faber-base` skill in the developer's skills
- **WHEN:** the developer runs `faber-cache init` and answers "no" to the skill question
- **THEN:** no skill file is written

#### Scenario AC-18: The skill records a base for the project
- **GIVEN:** the skill is installed and a new desktop session is open in a project folder
- **WHEN:** the developer runs the skill
- **THEN:** a base is recorded for that project with its start time and packet hash, and `faber-cache status` shows it

#### Scenario AC-19: The skill asks for a keep-warm end time and accepts "no"
- **GIVEN:** the skill is running in a new session
- **WHEN:** the developer answers "no" to keep-warm
- **THEN:** no recurring job is scheduled and the base is recorded with keep-warm off

#### Scenario AC-20: A keep-warm end time in the past is refused
- **GIVEN:** the skill is running at 14:00
- **WHEN:** the developer gives 13:00 as the end time
- **THEN:** the skill says the time has passed and asks again, and no job is scheduled

#### Scenario AC-21: Keep-warm stops itself at the chosen time (manual measurement)
- **GIVEN:** a base with keep-warm until a time 100 minutes ahead
- **WHEN:** the end time passes
- **THEN:** the job has deleted itself, no ping follows it, and each earlier ping is recorded

#### Scenario AC-22: A fork stops the ping job it inherited (manual measurement)
- **GIVEN:** a base with keep-warm on and a fork made with the app's Fork action
- **WHEN:** the inherited job fires in the fork
- **THEN:** the fork stops its job, no further ping comes from the fork, and the base keeps pinging

#### Scenario AC-23: Forks of a skill base read the whole base (manual measurement)
- **GIVEN:** a base started by the skill
- **WHEN:** two forks are made within the hour and each sends one message
- **THEN:** each fork's first request reads the base's whole prefix and writes under 1K tokens

### Group F: Status and visibility

#### Scenario AC-24: Status shows packet, expiry, base, pings and cost
- **GIVEN:** a project with a warm packet and a desktop base with three pings
- **WHEN:** the developer runs `faber-cache status --project .`
- **THEN:** the output shows the packet files and tokens, the expiry time, the base start and keep-warm end, `3` pings, and the cost of the pings against writing the packet again

#### Scenario AC-25: Status shows an expired cache with what to do
- **GIVEN:** a project whose last recorded read was 90 minutes ago
- **WHEN:** the developer runs `faber-cache status`
- **THEN:** the cache is shown as expired and the output says the next session writes the packet once

#### Scenario AC-26: The desktop status line shows warm state and pings (manual check)
- **GIVEN:** the optional desktop add-on is on and a base with keep-warm is open
- **WHEN:** a ping has been sent
- **THEN:** the line above the prompt shows the base as warm, the minutes to expiry, the ping count and the keep-warm end time

#### Scenario AC-27: Context control shows fork mode with its state and source
- **GIVEN:** fork mode is not set in any settings file
- **WHEN:** the developer opens `faber-cache context`
- **THEN:** fork mode is listed next to `excludeDynamicSystemPromptSections` as on by default, with its one-line explanation

#### Scenario AC-28: Fork mode can be turned on from context control
- **GIVEN:** fork mode is turned off in the user settings file
- **WHEN:** the developer turns it on in `faber-cache context` and saves
- **THEN:** the user settings file no longer turns fork mode off, and every other key in it is unchanged

#### Scenario AC-29: A read drop after a model change names the model as the cause
- **GIVEN:** two recorded runs on the same packet, the second on another model with a cache read under the bar
- **WHEN:** the developer runs `faber-cache status`
- **THEN:** the drop is shown with the model change as its cause
