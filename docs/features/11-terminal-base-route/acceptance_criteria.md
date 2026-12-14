---
id: feature.terminal-base-route.acceptance_criteria
type: acceptance_criteria
feature: terminal-base-route
status: draft
last_updated: 2026-12-14
---

# Terminal Base Route and Keep-Warm — Acceptance Criteria (BDD)

> **Purpose:** Defines the testable behavioral contract for the terminal base route and its keep-warm using atomic **GIVEN / WHEN / THEN** scenarios. Discussions and approvals of these scenarios are recorded in the PRD's **Review & Approval Record** ([prd.md](prd.md)), not here.

---

## 1. Scenario Coverage & Traceability Matrix

| Scenario ID | Requirement | Group | Summary | Status |
| :--- | :--- | :--- | :--- | :--- |
| `AC-01` | `FR-01.3`, `FR-01.4` | Happy Path | First open of a key builds one base and forks it | `Pending` |
| `AC-02` | `FR-01.4` | Happy Path | Later open forks the current base without a build | `Pending` |
| `AC-03` | `FR-01.3` | Happy Path | The base excludes the packet's own files from automatic loading | `Pending` |
| `AC-04` | `FR-01.1` | Happy Path | `--route system-prompt` and `--route fork` keep their earlier behavior | `Pending` |
| `AC-05` | `FR-01.5` | Edge Case | Parallel opens on a cold key build one base | `Pending` |
| `AC-06` | `FR-01.2` | Edge Case | A different model gets its own base | `Pending` |
| `AC-07` | `FR-01.6` | Error Handling | A build that fails twice starts nothing | `Pending` |
| `AC-08` | `FR-01.7` | Error Handling | A base that cannot be resumed is rebuilt once | `Pending` |
| `AC-09` | `FR-01.8` | Happy Path | Build, fork launch and ping are recorded with the key | `Pending` |
| `AC-10` | `FR-01.9` | Happy Path | `--print` prints the commands and changes nothing | `Pending` |
| `AC-11` | `FR-02.1`, `FR-02.2` | Edge Case | An expired base is rebuilt | `Pending` |
| `AC-12` | `FR-02.2` | Edge Case | A changed packet rebuilds the base | `Pending` |
| `AC-13` | `FR-02.3` | Edge Case | Later prompts in a fork do not count as base reads | `Pending` |
| `AC-14` | `FR-03.1` | Happy Path | A warm open prints the `warm` line with an estimated cost | `Pending` |
| `AC-15` | `FR-03.1` | Happy Path | A cold open prints the `cold` line | `Pending` |
| `AC-16` | `FR-03.2` | Happy Path | Without `--confirm` a rebuild asks nothing | `Pending` |
| `AC-17` | `FR-03.3` | Happy Path | With `--confirm` a cancel starts nothing | `Pending` |
| `AC-18` | `FR-03.3` | Edge Case | With `--confirm` a warm fork asks nothing | `Pending` |
| `AC-19` | `FR-03.4` | Happy Path | Packet changed with the old base current: keep forks the old base | `Pending` |
| `AC-20` | `FR-03.5` | Edge Case | `--confirm` with no terminal takes the default | `Pending` |
| `AC-21` | `FR-04.1`, `FR-04.2` | Happy Path | The first open starts one watcher with the default span | `Pending` |
| `AC-22` | `FR-04.2` | Edge Case | A second open does not start a second watcher | `Pending` |
| `AC-23` | `FR-04.2` | Happy Path | `--keep-warm 18:00` on a later open moves the running watcher's end time | `Pending` |
| `AC-24` | `FR-04.2` | Happy Path | `--keep-warm off` stops the running watcher | `Pending` |
| `AC-25` | `FR-04.1` | Error Handling | A past or invalid `--keep-warm` value is refused before anything starts | `Pending` |
| `AC-26` | `FR-04.3` | Edge Case | A watcher with a stale heartbeat is replaced | `Pending` |
| `AC-27` | `FR-04.4` | Happy Path | `keep-warm` starts a watcher without opening a session | `Pending` |
| `AC-28` | `FR-04.4` | Edge Case | `keep-warm stop` with no watcher exits 0 | `Pending` |
| `AC-29` | `FR-04.4`, `NG-02` | Edge Case | `keep-warm stop --all` leaves a desktop watcher running | `Pending` |
| `AC-30` | `FR-04.5` | Happy Path | Starting a watcher prints end time, costs, keep-awake and how to stop | `Pending` |
| `AC-31` | `FR-05.1`, `FR-05.2` | Happy Path | After 50 idle minutes one headless resume ping is sent | `Pending` |
| `AC-32` | `FR-05.1` | Edge Case | A fork's first request holds the ping back | `Pending` |
| `AC-33` | `FR-05.3` | Edge Case | A changed packet stops the watcher without a ping | `Pending` |
| `AC-34` | `FR-05.4` | Edge Case | Waking past the lifetime records a lapse and sends no ping | `Pending` |
| `AC-35` | `FR-05.4` | Edge Case | A lapsed watcher resumes after a new build | `Pending` |
| `AC-36` | `FR-05.5` | Happy Path | At the end time the watcher records `ended` and exits | `Pending` |
| `AC-37` | `FR-05.6` | Error Handling | Two failed pings record `error` and the watcher exits | `Pending` |
| `AC-38` | `FR-05.7` | Edge Case | An open during a ping waits for the ping | `Pending` |
| `AC-39` | `FR-05.8` | Edge Case | With no telemetry the watcher pings 50 minutes after its last known read | `Pending` |
| `AC-40` | `FR-06.1` | Happy Path | A running watcher holds idle sleep and releases it on exit | `Pending` |
| `AC-41` | `FR-06.1` | Edge Case | A lapse releases the sleep hold | `Pending` |
| `AC-42` | `FR-06.2` | Happy Path | `--no-keep-awake` runs the watcher without a sleep hold | `Pending` |
| `AC-43` | `FR-06.3` | Edge Case | With no keep-awake mechanism `status` says so | `Pending` |
| `AC-44` | `FR-07.1` | Happy Path | `status` shows the terminal base and its watcher apart from desktop bases | `Pending` |
| `AC-45` | `FR-07.2` | Happy Path | The status band shows the base and watcher end time | `Pending` |
| `AC-46` | `FR-07.3` | Error Handling | A fork reading far below the reference marks the base broken and the next open rebuilds it | `Pending` |

---

## 2. BDD Authoring Rules

1. **Behavior Over Implementation:** Describe observable user, CLI, API, or agent outcomes — never internal variable names, private functions, or class internals.
2. **Atomic Scenarios:** Each scenario verifies **one** concrete outcome. Split multi-step workflows into separate scenarios.
3. **Observable Assertions:** Replace vague assertions (*"works properly"*) with concrete results (*"exits with status 0 and outputs a valid JSON report containing..."*).

---

## 3. Detailed BDD Scenarios

### Group A: Terminal base route

#### Scenario AC-01: First open builds one base and forks it
- **GIVEN:** a project with a valid packet and no terminal base for its key
- **WHEN:** the developer runs `faber-cache open`
- **THEN:** one headless base session is built and recorded, and the interactive session starts as a fork of that base

#### Scenario AC-02: Later open forks the current base
- **GIVEN:** a terminal base for the key that was read 20 minutes ago, with an unchanged packet
- **WHEN:** the developer runs `faber-cache open`
- **THEN:** no base is built and the interactive session starts as a fork of the existing base

#### Scenario AC-03: The base leaves out the packet's own files from automatic loading
- **GIVEN:** a project whose packet includes its entry files
- **WHEN:** `open` builds the base
- **THEN:** the base session carries the packet in its system prompt and the packet's own files are excluded from automatic loading for that session only, with the developer's settings files unchanged

#### Scenario AC-04: Earlier routes stay available
- **GIVEN:** a project with a terminal base
- **WHEN:** the developer runs `faber-cache open --route system-prompt`
- **THEN:** a fresh session starts with the packet in its system prompt, as in feature 05, and no fork of the terminal base is made

#### Scenario AC-05: Parallel opens on a cold key build one base
- **GIVEN:** a key with no terminal base
- **WHEN:** five `faber-cache open` commands start within the same second
- **THEN:** exactly one base is built and all five sessions are forks of it

#### Scenario AC-06: Another model gets its own base
- **GIVEN:** a terminal base for the project on one model
- **WHEN:** the developer runs `faber-cache open --model` with another model
- **THEN:** a second base is built for the second model and the first base is untouched

#### Scenario AC-07: A build that fails twice starts nothing
- **GIVEN:** an engine that fails every base build
- **WHEN:** the developer runs `faber-cache open`
- **THEN:** the build is tried twice, a message names the failure and suggests `--route system-prompt`, the exit status is not 0, and no interactive session starts

#### Scenario AC-08: A base that cannot be resumed is rebuilt once
- **GIVEN:** a recorded current base whose session the engine no longer has
- **WHEN:** the developer runs `faber-cache open`
- **THEN:** the base is dropped, one new base is built, and the session starts as a fork of the new base

#### Scenario AC-09: Build, launch and ping are recorded with the key
- **GIVEN:** a cold key with keep-warm on
- **WHEN:** an open builds a base, launches a fork, and the watcher later sends a ping
- **THEN:** the records hold a build and a ping with their first-request input, cache write and cache read, and a fork launch, each with the same key

#### Scenario AC-10: `--print` changes nothing
- **GIVEN:** a key with no terminal base
- **WHEN:** the developer runs `faber-cache open --print`
- **THEN:** the build command and the fork command are printed, and no base, session, watcher or record is created

### Group B: Base lifetime

#### Scenario AC-11: An expired base is rebuilt
- **GIVEN:** a terminal base last read 70 minutes ago and no watcher
- **WHEN:** the developer runs `faber-cache open`
- **THEN:** a new base is built and forked, and the old base is not forked

#### Scenario AC-12: A changed packet rebuilds the base
- **GIVEN:** a current terminal base and a packet file edited since it was built
- **WHEN:** the developer runs `faber-cache open` without `--confirm`
- **THEN:** a new base is built on the new packet and forked

#### Scenario AC-13: Later fork prompts do not refresh the base
- **GIVEN:** a base built at 09:00 and a fork whose first request was at 09:05 and later requests every 10 minutes until 10:30
- **WHEN:** `status` is run at 10:30
- **THEN:** the base's last read is 09:05 and its likely-warm time is 10:05

### Group C: Rebuild notice and confirmation

#### Scenario AC-14: Warm open prints one `warm` line
- **GIVEN:** a current terminal base started at 09:00
- **WHEN:** the developer runs `faber-cache open`
- **THEN:** exactly one line `warm: forking base` with the base start time and an estimated cost is printed before Claude Code starts

#### Scenario AC-15: Cold open prints one `cold` line
- **GIVEN:** no terminal base for the key
- **WHEN:** the developer runs `faber-cache open`
- **THEN:** exactly one line `cold: building base` with an estimated cost is printed before the build

#### Scenario AC-16: Without `--confirm` a rebuild asks nothing
- **GIVEN:** an expired base
- **WHEN:** the developer runs `faber-cache open` without `--confirm` and with no `confirmRebuild` setting
- **THEN:** the `expired: rebuilding base` line is printed and the base is rebuilt without a question

#### Scenario AC-17: With `--confirm` a cancel starts nothing
- **GIVEN:** no terminal base for the key
- **WHEN:** the developer runs `faber-cache open --confirm` and answers cancel
- **THEN:** no base is built, no session starts, no record is written, and the exit status is 0

#### Scenario AC-18: With `--confirm` a warm fork asks nothing
- **GIVEN:** a current terminal base with an unchanged packet
- **WHEN:** the developer runs `faber-cache open --confirm`
- **THEN:** no question is asked and the session starts as a fork of the base

#### Scenario AC-19: Keep forks the previous base
- **GIVEN:** a base of the previous packet read 10 minutes ago and a packet file changed since
- **WHEN:** the developer runs `faber-cache open --confirm` and answers keep
- **THEN:** the session starts as a fork of the previous base and no new base is built

#### Scenario AC-20: `--confirm` with no terminal takes the default
- **GIVEN:** an expired base and standard input that is not a terminal
- **WHEN:** `faber-cache open --confirm` runs
- **THEN:** it prints that it took the default answer, rebuilds the base, and does not wait for input

### Group D: Keep-warm watcher

#### Scenario AC-21: First open starts one watcher with the default span
- **GIVEN:** no terminal watcher for the key and no keep-warm setting
- **WHEN:** the developer runs `faber-cache open` at 09:00
- **THEN:** one detached watcher runs for the key with an end time of 13:00

#### Scenario AC-22: A second open does not start a second watcher
- **GIVEN:** a running watcher for the key
- **WHEN:** the developer runs `faber-cache open` without `--keep-warm`
- **THEN:** still exactly one watcher runs for the key, with its end time unchanged

#### Scenario AC-23: A later open moves the end time
- **GIVEN:** a running watcher ending at 13:00
- **WHEN:** the developer runs `faber-cache open --keep-warm 18:00`
- **THEN:** the same watcher's end time is 18:00 from its next check, and no second watcher starts

#### Scenario AC-24: `--keep-warm off` stops the watcher
- **GIVEN:** a running watcher for the key
- **WHEN:** the developer runs `faber-cache open --keep-warm off`
- **THEN:** the watcher stops, its sleep hold is released, and the session still starts

#### Scenario AC-25: An invalid keep-warm value is refused
- **GIVEN:** the time is 14:00
- **WHEN:** the developer runs `faber-cache open --keep-warm 09:00`
- **THEN:** a message says the time has passed, the exit status is not 0, and no base, session or watcher starts

#### Scenario AC-26: A stale watcher is replaced
- **GIVEN:** a watcher for the key whose process was killed, so its heartbeat is stale
- **WHEN:** the developer runs `faber-cache open`
- **THEN:** a new watcher starts for the key

#### Scenario AC-27: `keep-warm` starts a watcher without a session
- **GIVEN:** a current terminal base and no watcher
- **WHEN:** the developer runs `faber-cache keep-warm --keep-warm 2h`
- **THEN:** one watcher runs for the key ending two hours from now, and no interactive session starts

#### Scenario AC-28: `keep-warm stop` with no watcher
- **GIVEN:** no terminal watcher for the key
- **WHEN:** the developer runs `faber-cache keep-warm stop`
- **THEN:** it prints that no watcher was running and exits with status 0

#### Scenario AC-29: Stopping all terminal watchers leaves the desktop watcher
- **GIVEN:** a running terminal watcher and a running desktop base watcher for the same project
- **WHEN:** the developer runs `faber-cache keep-warm stop --all`
- **THEN:** the terminal watcher stops and the desktop watcher keeps running

#### Scenario AC-30: Starting a watcher prints one keep-warm line
- **GIVEN:** no watcher for the key
- **WHEN:** `faber-cache open` starts one
- **THEN:** one line shows the end time, the estimated cost of one ping and of a fully idle span against one rebuild, whether the computer is kept awake, and the command that stops it

### Group E: Pings, lapse and stop

#### Scenario AC-31: 50 idle minutes send one ping
- **GIVEN:** a base built at 09:00, a running watcher, and no fork's first request since
- **WHEN:** the time reaches 09:50
- **THEN:** exactly one headless resume of the base is sent with the fixed short message, and it is recorded with its token counts

#### Scenario AC-32: A fork's first request holds the ping back
- **GIVEN:** a base built at 09:00 and a fork whose first request was reported at 09:30
- **WHEN:** the time reaches 09:50
- **THEN:** no ping is sent, and the next ping is due at 10:20

#### Scenario AC-33: A changed packet stops the watcher
- **GIVEN:** a running watcher and a packet file edited since the base was built
- **WHEN:** the next ping is due
- **THEN:** no ping is sent, the watcher records `stopped (packet changed)` and exits

#### Scenario AC-34: Waking past the lifetime records a lapse
- **GIVEN:** a base last read at 09:00 and a computer asleep from 09:10 to 10:30
- **WHEN:** the watcher wakes at 10:30
- **THEN:** it records `lapsed`, sends no ping, and keeps running

#### Scenario AC-35: A lapsed watcher resumes after a new build
- **GIVEN:** a lapsed watcher before its end time
- **WHEN:** an `open` rebuilds the base
- **THEN:** the watcher leaves `lapsed`, counts idle time from the new build, and pings 50 minutes later if nothing reads the base

#### Scenario AC-36: The end time ends the watcher
- **GIVEN:** a running watcher ending at 13:00
- **WHEN:** the time reaches 13:00
- **THEN:** it records `ended`, releases its sleep hold, and exits without a ping

#### Scenario AC-37: Two failed pings end the watcher with an error
- **GIVEN:** a running watcher and an engine that fails every ping
- **WHEN:** a ping is due
- **THEN:** the ping is tried twice, the watcher records `error` with the engine's message, releases its sleep hold, and exits

#### Scenario AC-38: An open during a ping waits for it
- **GIVEN:** a ping of the key in progress
- **WHEN:** the developer runs `faber-cache open`
- **THEN:** the fork starts only after the ping has finished

#### Scenario AC-39: No telemetry means forks are not counted
- **GIVEN:** a base built at 09:00, a fork launched at 09:30 whose first request was not reported
- **WHEN:** the time reaches 09:50
- **THEN:** a ping is sent

### Group F: Keep-awake

#### Scenario AC-40: A running watcher holds idle sleep until it exits
- **GIVEN:** macOS and keep-awake on
- **WHEN:** a watcher starts and later reaches its end time
- **THEN:** an idle-sleep hold tied to the watcher exists while it runs and is gone after it exits

#### Scenario AC-41: A lapse releases the sleep hold
- **GIVEN:** a running watcher holding idle sleep
- **WHEN:** it records `lapsed`
- **THEN:** the sleep hold is released

#### Scenario AC-42: `--no-keep-awake` runs without a hold
- **GIVEN:** macOS
- **WHEN:** the developer runs `faber-cache open --no-keep-awake`
- **THEN:** a watcher runs and no idle-sleep hold exists

#### Scenario AC-43: No keep-awake mechanism
- **GIVEN:** a system with no keep-awake mechanism
- **WHEN:** a watcher runs and the developer runs `faber-cache status`
- **THEN:** keep-awake is shown as `not available on this system` and the watcher is `running`

### Group G: Status and band

#### Scenario AC-44: `status` shows the terminal base and watcher
- **GIVEN:** a terminal base with a running watcher and a desktop base for the same project
- **WHEN:** the developer runs `faber-cache status --project .`
- **THEN:** the terminal base is shown in its own section with its last read and what read it, likely-warm time marked not confirmed, forks launched, and the watcher's state, end time, ping count, keep-awake and ping cost against one rebuild, apart from the desktop base

#### Scenario AC-45: The band shows the base and the watcher
- **GIVEN:** an `open` session that is a fork of a terminal base with a running watcher
- **WHEN:** the terminal status band is drawn
- **THEN:** it shows that the session is a fork of the terminal base, the base's likely-warm time, and the watcher's end time and ping count

#### Scenario AC-46: A broken base is rebuilt
- **GIVEN:** a fork whose reported first-request cache read is below the base's reference read by more than half the packet's tokens
- **WHEN:** the developer runs `faber-cache open` again
- **THEN:** the line `expired: rebuilding base` names the broken read as the cause and a new base is built
