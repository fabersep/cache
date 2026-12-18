---
id: feature.terminal-base-route.acceptance_criteria
type: acceptance_criteria
feature: terminal-base-route
status: in_review
last_updated: 2026-12-18
---

# Terminal Base Route and Keep-Warm — Acceptance Criteria (BDD)

> **Purpose:** Defines the testable behavioral contract for the terminal base route and its keep-warm using atomic **GIVEN / WHEN / THEN** scenarios. Discussions and approvals of these scenarios are recorded in the PRD's **Review & Approval Record** ([prd.md](prd.md)), not here.

---

## 1. Scenario Coverage & Traceability Matrix

| Scenario ID | Requirement | Group | Summary | Status |
| :--- | :--- | :--- | :--- | :--- |
| `AC-01` | `FR-01.3`, `FR-01.4` | Happy Path | First open of a key builds one base and forks it | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-02` | `FR-01.4` | Happy Path | Later open forks the current base without a build | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-03` | `FR-01.3` | Happy Path | The base excludes the packet's own files from automatic loading | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-04` | `FR-01.1` | Error Handling | `open --route system-prompt` is refused | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-05` | `FR-01.5` | Edge Case | Parallel opens on a cold key build one base | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-06` | `FR-01.2` | Edge Case | A different model gets its own base | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-07` | `FR-01.6` | Error Handling | A build that fails twice starts nothing | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-08` | `FR-01.7` | Error Handling | A base that cannot be resumed is rebuilt once | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-09` | `FR-01.8` | Happy Path | A build is recorded with its first-request counts and the key | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-10` | `FR-01.9` | Happy Path | `--print` prints the commands and changes nothing | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-11` | `FR-02.1`, `FR-02.2` | Edge Case | An expired base is rebuilt | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-12` | `FR-02.2` | Edge Case | A changed packet rebuilds the base | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-13` | `FR-02.3` | Edge Case | Later prompts in a fork do not count as base reads | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-14` | `FR-03.1` | Happy Path | A warm open prints the `warm` line with an estimated cost | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-15` | `FR-03.1` | Happy Path | A cold open prints the `cold` line | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-16` | `FR-03.2` | Happy Path | Without `--confirm` a rebuild asks nothing | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-17` | `FR-03.3` | Happy Path | With `--confirm` a cancel starts nothing | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-18` | `FR-03.3` | Edge Case | With `--confirm` a warm fork asks nothing | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-19` | `FR-03.4` | Happy Path | Packet changed with the old base current: keep forks the old base | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-20` | `FR-03.5` | Edge Case | `--confirm` with no terminal takes the default | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-21` | `FR-04.1`, `FR-04.2` | Happy Path | The first open starts one watcher with the default span | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-22` | `FR-04.2` | Edge Case | A second open does not start a second watcher | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-23` | `FR-04.2` | Happy Path | `--keep-warm 18:00` on a later open moves the running watcher's end time | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-24` | `FR-04.2` | Happy Path | `--keep-warm off` stops the running watcher | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-25` | `FR-04.1` | Error Handling | A past or invalid `--keep-warm` value is refused before anything starts | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-26` | `FR-04.3` | Edge Case | A watcher with a stale heartbeat is replaced | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-27` | `FR-04.4` | Happy Path | `keep-warm` starts a watcher without opening a session | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-28` | `FR-04.4` | Edge Case | `keep-warm stop` with no watcher exits 0 | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-29` | `FR-04.4`, `NG-02` | Edge Case | `keep-warm stop --all` leaves a desktop watcher running | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-30` | `FR-04.5` | Happy Path | Starting a watcher prints end time, costs, keep-awake and how to stop | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-31` | `FR-05.1`, `FR-05.2` | Happy Path | After 50 idle minutes one headless resume ping is sent | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-32` | `FR-05.1` | Edge Case | A fork's first request holds the ping back | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-33` | `FR-05.3` | Edge Case | A changed packet stops the watcher without a ping | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-34` | `FR-05.4` | Edge Case | Waking past the lifetime records a lapse and sends no ping | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-35` | `FR-05.4` | Edge Case | A lapsed watcher resumes after a new build | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-36` | `FR-05.5` | Happy Path | At the end time the watcher records `ended` and exits | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-37` | `FR-05.6` | Error Handling | Two failed pings record `error` and the watcher exits | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-38` | `FR-05.7` | Edge Case | An open during a ping waits for the ping | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-39` | `FR-05.8` | Edge Case | With no telemetry the watcher pings 50 minutes after its last known read | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-40` | `FR-06.1` | Happy Path | A running watcher holds idle sleep and releases it on exit | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-41` | `FR-06.1` | Edge Case | A lapse releases the sleep hold | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-42` | `FR-06.2` | Happy Path | `--no-keep-awake` runs the watcher without a sleep hold | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-43` | `FR-06.3` | Edge Case | With no keep-awake mechanism `status` says so | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-44` | `FR-07.1` | Happy Path | `status` shows the terminal base and its watcher apart from desktop bases | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-45` | `FR-07.2` | Happy Path | Before the first message, the status band shows the exact base and its likely-warm clock time (plus remaining minutes only if idle redraws are confirmed) | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-46` | `FR-07.3` | Error Handling | A fork reading far below the reference marks the base broken and the next open rebuilds it | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-47` | `FR-01.1` | Error Handling | `open --route fork` is refused | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-48` | `FR-01.7` | Error Handling | With `--confirm`, a cancel during recovery from a missing base starts nothing | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-49` | `FR-01.10` | Happy Path | The MCP open-command tool returns the same commands as `open --print` | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-50` | `FR-01.5` | Edge Case | An open while another fork waits at its prompt goes ahead at once | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-51` | `FR-05.7` | Edge Case | A ping that waited for the lock re-checks and skips after a fresh read | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-52` | `FR-03.4` | Happy Path | A kept previous base gets the fork recorded on it | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-53` | `FR-02.1` | Edge Case | A late first request of an old base's fork does not move the new base | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-54` | `FR-05.1` | Edge Case | A watcher started late pings at once when the read is already 50 minutes old | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-55` | `FR-04.3` | Edge Case | A replaced watcher that wakes exits without a ping | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-56` | `FR-05.9` | Edge Case | A detectable login change stops the watcher before a ping | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-57` | `FR-03.1` | Edge Case | With no recorded counts the cold line still shows an estimate for build and first fork | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-58` | `FR-07.3` | Edge Case | The first fork's write does not mark the base broken | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-59` | `FR-07.3` | Edge Case | Without reported first requests there is no health check | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-60` | `FR-02.4` | Edge Case | A rebuilt base's old session is not deleted | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-61` | `FR-06.4` | Edge Case | Terminal and desktop sleep holds are independent | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-62` | `FR-04.1` | Edge Case | A project setting overrides the global keep-warm span | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-63` | `FR-01.8` | Happy Path | A fork launch is recorded with the key | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-64` | `FR-01.8` | Happy Path | A ping is recorded with its first-request counts and the key | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-65` | `FR-03.4` | Edge Case | With two earlier packets' bases current, keep picks the most recent | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-66` | `FR-01.7` | Edge Case | Two terminals hitting the same missing base build one new base | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-67` | `FR-07.3` | Error Handling | A reference fork that reads less than the packet marks the base broken | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-68` | `FR-04.4` | Edge Case | `keep-warm --keep-warm off` on a cold key sends no request | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-69` | `FR-03.5` | Edge Case | `confirmRebuild` with no terminal takes the default | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-70` | `FR-03.3`, `FR-03.4` | Happy Path | `confirmRebuild` in a terminal offers rebuild, keep or cancel on a packet change | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-71` | `FR-01.10` | Edge Case | With no MCP-profile base, both returned commands carry the read-only profile | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-72` | `FR-01.4` | Happy Path | `--effort` and extra `--` arguments go to the fork only, never the base build or pings | `Passed` (automated, `test/terminal-fork-ux.test.ts`) |
| `AC-73` | `FR-01.4` | Error Handling | Refused flags after `--` (including `--model`) fail before anything starts | `Passed` (automated, `test/terminal-fork-ux.test.ts`) |
| `AC-74` | `FR-01.4` | Edge Case | Prefix-affecting flags after `--` warn before launch and pass through to the fork | `Passed` (automated, `test/terminal-fork-ux.test.ts`) |
| `AC-75` | `FR-01.9` | Happy Path | `open --print` puts `--effort` and `--` arguments on the fork command only and notes status-band fallback | `Passed` (automated, `test/terminal-fork-ux.test.ts`) |
| `AC-76` | `FR-01.10` | Error Handling | MCP open-command tool accepts `effort` only and rejects free pass-through arguments | `Passed` (automated, `test/terminal-fork-ux.test.ts`) |
| `AC-77` | `FR-01.2`, `FR-01.4`, `FR-02.1`, `FR-07.3` | Edge Case | On a split-cache setup, explicit `--effort` warns and does not refresh the base, reset pings, set reference read, or mark the base broken (depends on `OQ-05`) | `Passed` (automated, `test/terminal-fork-ux.test.ts`) |
| `AC-78` | `FR-07.2` | Happy Path | After the first message, the status band shows the first-request cache outcome, the fork's own cache expiry clock time (plus remaining minutes only if idle redraws are confirmed), and context size (no base times or watcher schedule) | `Passed` (automated, `test/terminal-fork-ux.test.ts`) |
| `AC-79` | `FR-07.2` | Edge Case | Before the first message, a fork shows its own recorded base even after another `open` rebuilds the key's base | `Passed` (automated, `test/terminal-fork-ux.test.ts`) |
| `AC-80` | `FR-07.2` | Edge Case | After the first message, a broken base or watcher error shows a short alarm tag with no base times (depends on `OQ-04`) | `Passed` (automated, `test/terminal-fork-ux.test.ts`) |
| `AC-81` | `FR-07.2` | Edge Case | Without telemetry, status-line redraws do not advance cache expiry, backfill is display-only, and first-request usage is captured only at request count 1 | `Passed` (automated, `test/terminal-fork-ux.test.ts`) |
| `AC-82` | `FR-07.2` | Edge Case | A nested `open` inside a fork gets its own fork identifier and does not overwrite the parent fork's live entry | `Passed` (automated, `test/terminal-fork-ux.test.ts`) |
| `AC-83` | `FR-01.8` | Edge Case | An interactive fork exiting with a non-zero status (e.g. Ctrl-C) is still recorded as a launched open | `Passed` (automated, `test/terminal-fork-ux.test.ts`) |
| `AC-84` | `FR-01.8` | Edge Case | A live fork entry is removed only after its final record is written, and dead or PID-reused live entries are swept on later `open` launches | `Passed` (automated, `test/terminal-fork-ux.test.ts`) |
| `AC-85` | `FR-07.2` | Happy Path | On the first status-line call with the fork identifier set, the session ID is stored in the live entry | `Passed` (automated, `test/terminal-fork-ux.test.ts`) |
| `AC-86` | `FR-07.2` | Edge Case | Without the fork-identifier environment variable and without telemetry, the band falls back to base-only before the first message and `unknown` first-request outcome after | `Passed` (automated, `test/terminal-fork-ux.test.ts`) |
| `AC-87` | `FR-07.2` | Edge Case | After a cold first request (zero cache read), the status band shows `cold` with written tokens | `Passed` (automated, `test/terminal-fork-ux.test.ts`) |
| `AC-88` | `FR-01.3` | Happy Path | A new base gets one warm-up resume before any fork; a failed warm-up keeps the base | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-89` | `FR-01.8` | Edge Case | A fork that died without writing its open record gets one recovered open record from its live entry on the next `open` or `stats`, counted in `stats` | `Passed` (automated, `test/terminal-live-recover.test.ts`, `test/terminal-fork-ux.test.ts`) |
| `AC-90` | `FR-02.5` | Edge Case | An expired short-lived base is not warm | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-91` | `FR-04.6` | Edge Case | A short lifetime prevents scheduled rewrites | `Passed` (automated, `test/terminal-base.test.ts`) |
| `AC-92` | `FR-04.6` | Edge Case | No standalone build for a known short setting | `Passed` (automated, `test/terminal-base.test.ts`) |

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

#### Scenario AC-04: The fresh-session route for `open` is refused
- **GIVEN:** a project with a valid packet
- **WHEN:** the developer runs `faber-cache open --route system-prompt`
- **THEN:** a message says the fresh-session route for `open` was replaced by the terminal base route, the exit status is not 0, and no base, session or watcher starts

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
- **THEN:** the build is tried twice, a message names the failure, the exit status is not 0, and no interactive session starts

#### Scenario AC-08: A base that cannot be resumed is rebuilt once
- **GIVEN:** a recorded current base whose session the engine no longer has
- **WHEN:** the developer runs `faber-cache open`
- **THEN:** the base is dropped, one new base is built, and the session starts as a fork of the new base

#### Scenario AC-09: A build is recorded
- **GIVEN:** a cold key
- **WHEN:** an open builds a base
- **THEN:** the records hold one build with its first-request input, cache write and cache read and the key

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
- **WHEN:** the developer runs `faber-cache open` without `--confirm` and with no `confirmRebuild` setting
- **THEN:** a new base is built on the new packet and forked

#### Scenario AC-13: Later fork prompts do not refresh the base
- **GIVEN:** keep-warm off, a base built at 09:00, and a fork whose first request was at 09:05 and later requests every 10 minutes until 10:30
- **WHEN:** `status` is run at 10:30
- **THEN:** the base's last read is 09:05 and its likely-warm time is 10:05

### Group C: Rebuild notice and confirmation

#### Scenario AC-14: Warm open prints one `warm` line
- **GIVEN:** a current terminal base started at 09:00
- **WHEN:** the developer runs `faber-cache open`
- **THEN:** exactly one line `warm: forking base` with the base start time and an estimated cost is printed before Claude Code starts

#### Scenario AC-15: Cold open prints one `cold` line
- **GIVEN:** no terminal base for the key, and recorded token counts from an earlier base of the key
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

#### Scenario AC-45: Before the first message, the band shows the base and likely-warm time
- **GIVEN:** an `open` session that is a fork of a terminal base built at 14:00, likely warm until 15:00, and the fork has not sent its first message yet at 14:12
- **WHEN:** the terminal status band is drawn
- **THEN:** it shows that the session is a fork of the 14:00 base, waiting for the first message, and that the base is likely warm until 15:00 (plus 48 minutes remaining only if `R-04` confirms idle timer redraws)

#### Scenario AC-46: A broken base is rebuilt
- **GIVEN:** a base with a reference read, and a later fork whose reported first-request cache read is below the reference by exactly half the packet's tokens
- **WHEN:** the developer runs `faber-cache open` again
- **THEN:** the line `expired: rebuilding base` names the broken read as the cause and a new base is built

### Group H: Routes, concurrency, ownership and recovery

#### Scenario AC-47: `open --route fork` is refused
- **GIVEN:** a project with a valid packet
- **WHEN:** the developer runs `faber-cache open --route fork`
- **THEN:** a message says `open` has only the terminal base route, the exit status is not 0, and no base, session or watcher starts

#### Scenario AC-48: Cancel during recovery starts nothing
- **GIVEN:** a recorded current base whose session the engine no longer has
- **WHEN:** the developer runs `faber-cache open --confirm` and answers cancel
- **THEN:** the failed fork launch is recorded, the base is marked gone, no new base is built, no second fork starts, and the exit status is 0

#### Scenario AC-49: MCP open command matches `--print`
- **GIVEN:** a key with a current base
- **WHEN:** an agent calls the MCP open-command tool for the project
- **THEN:** it returns the fork command that `faber-cache open --print` prints, with the read-only profile's tools and permission mode added

#### Scenario AC-50: A waiting fork does not block another open
- **GIVEN:** a fork of the key started and still at its first prompt
- **WHEN:** the developer runs `faber-cache open` in another terminal
- **THEN:** the second fork starts without waiting

#### Scenario AC-51: A ping re-checks after waiting for the lock
- **GIVEN:** a ping due at 09:50 that waits for the lock while an open's fork sends its first request at 09:50
- **WHEN:** the watcher gets the lock
- **THEN:** it sends no ping and its next ping is due 50 minutes after that first request

#### Scenario AC-52: A kept previous base gets the fork
- **GIVEN:** the developer answered keep for a previous base
- **WHEN:** the fork's launch is recorded
- **THEN:** the record names the previous base, not a base of the new packet

#### Scenario AC-53: An old base's fork does not move the new base
- **GIVEN:** a base rebuilt at 10:00 and a fork of the older base whose first request is reported at 10:20
- **WHEN:** `status` is run at 10:21
- **THEN:** the current base's last read is 10:00

#### Scenario AC-54: A late watcher pings at once
- **GIVEN:** a base last read at 09:00 and no watcher
- **WHEN:** a watcher starts at 09:52
- **THEN:** it sends one ping at once

#### Scenario AC-55: A replaced watcher exits on waking
- **GIVEN:** a watcher asleep long enough to be replaced, and its replacement running
- **WHEN:** the old watcher wakes
- **THEN:** it exits without a ping and the replacement's state and sleep hold are unchanged

#### Scenario AC-56: A login change stops the watcher
- **GIVEN:** a running watcher whose base was built on one identifiable login, and the active login is now another
- **WHEN:** the next ping is due
- **THEN:** no ping is sent and the watcher records `stopped (login changed)` and exits

#### Scenario AC-57: A cold estimate with no history
- **GIVEN:** a key with no recorded token counts and a packet of 30,000 tokens
- **WHEN:** the developer runs `faber-cache open`
- **THEN:** the `cold: building base` line shows 30,000 packet tokens to write and says the cost is unknown until the first build is recorded

#### Scenario AC-58: The first fork's write is not a broken read
- **GIVEN:** a new base and its first fork, whose first request writes the interactive part
- **WHEN:** that first request is reported
- **THEN:** the base is not marked broken

#### Scenario AC-59: No reported requests, no health check
- **GIVEN:** forks whose first requests are not reported
- **WHEN:** the developer runs `faber-cache status`
- **THEN:** the base's health is shown as unknown, not broken

#### Scenario AC-60: An old base session is kept
- **GIVEN:** a base that was rebuilt
- **WHEN:** the rebuild finishes
- **THEN:** the old base's session still exists in Claude Code's session store

#### Scenario AC-61: Independent sleep holds
- **GIVEN:** a running terminal watcher and a running desktop watcher, both holding idle sleep
- **WHEN:** the terminal watcher ends
- **THEN:** the desktop watcher's sleep hold is still in place

#### Scenario AC-62: A project setting overrides the global span
- **GIVEN:** a global keep-warm span of 4 hours and a project setting of 2 hours
- **WHEN:** the developer runs `faber-cache open` at 09:00 in that project
- **THEN:** the watcher's end time is 11:00

#### Scenario AC-63: A fork launch is recorded
- **GIVEN:** a key with a current base
- **WHEN:** an open launches a fork
- **THEN:** the records hold one fork launch with the key and the base

#### Scenario AC-64: A ping is recorded
- **GIVEN:** a running watcher
- **WHEN:** it sends a ping
- **THEN:** the records hold one ping with its first-request input, cache write and cache read and the key

#### Scenario AC-65: Keep picks the most recent previous base
- **GIVEN:** current bases of packets A (built 09:00) and B (built 09:30), and the packet now C
- **WHEN:** the developer runs `faber-cache open --confirm` and answers keep
- **THEN:** the fork is of the base of B, and the changed files listed are those that differ between B and C

#### Scenario AC-66: One rebuild for two terminals on a missing base
- **GIVEN:** a current base whose session the engine no longer has
- **WHEN:** two `faber-cache open` commands both fail to resume it, one after the other
- **THEN:** exactly one new base is built and both sessions are forks of it

#### Scenario AC-67: A reference read below the packet marks the base broken
- **GIVEN:** a base of a 30,000-token packet whose first fork has finished its first request
- **WHEN:** the second fork's first request reports a cache read of 0
- **THEN:** the base is marked broken and the next `open` rebuilds it

#### Scenario AC-68: Off on a cold key sends nothing
- **GIVEN:** a key with no base and no watcher
- **WHEN:** the developer runs `faber-cache keep-warm --keep-warm off`
- **THEN:** no base is built, no request is sent to the engine, and the exit status is 0

#### Scenario AC-69: Config confirmation with no terminal
- **GIVEN:** `confirmRebuild: true` in the config, an expired base, and standard input that is not a terminal
- **WHEN:** `faber-cache open` runs
- **THEN:** it prints that it took the default answer, rebuilds the base, and does not wait for input

#### Scenario AC-70: Config confirmation on a packet change
- **GIVEN:** `confirmRebuild: true` in the config, a terminal on standard input, a previous base still current and a changed packet
- **WHEN:** the developer runs `faber-cache open` without `--confirm` and answers cancel
- **THEN:** the three answers rebuild, keep and cancel were offered, no base is built, and no session starts

#### Scenario AC-71: MCP commands on a key with no MCP-profile base
- **GIVEN:** a current base of the developer's own `open` and no base for the MCP read-only profile
- **WHEN:** an agent calls the MCP open-command tool for the project
- **THEN:** it returns a build command and a fork command, both carrying the read-only profile's tools and permission mode

### Group I: Per-fork arguments, fork-centric status band and live lifecycle

#### Scenario AC-72: `--effort` and extra `--` arguments apply to the fork only
- **GIVEN:** a cold key for a project on a measured non-splitting setup
- **WHEN:** the developer runs `faber-cache open --effort high -- --verbose`
- **THEN:** the headless base build and keep-warm pings receive neither `--effort high` nor `--verbose`, and the interactive fork receives both

#### Scenario AC-73: Refused flags after `--` fail before anything starts
- **GIVEN:** a project with a valid packet
- **WHEN:** the developer runs `faber-cache open -- --model sonnet` or `faber-cache open -- --model=sonnet` (or passes `-m`, `-r`, `--resume`, `-c`, `--continue`, `--fork-session`, `--session-id`, `-p`, `--print`, `--output-format`, `--input-format`, `--settings`, `--setting-sources`, `--system-prompt`, `--system-prompt-file`, `--append-system-prompt`, `--append-system-prompt-file`, in either `--flag value` or `--flag=value` form)
- **THEN:** the command exits with a non-zero status before building or launching anything, and for `-m`/`--model` tells the developer to use `faber-cache open --model <name>`

#### Scenario AC-74: Prefix-affecting flags after `--` warn and pass through
- **GIVEN:** a key with a current base
- **WHEN:** the developer runs `faber-cache open -- --permission-mode plan`
- **THEN:** a warning states that the flag may change the cached prefix, and the interactive fork still starts with `--permission-mode plan`

#### Scenario AC-75: `open --print` scopes per-fork flags and notes status-band fallback
- **GIVEN:** a cold key for a project
- **WHEN:** the developer runs `faber-cache open --print --effort high -- --verbose`
- **THEN:** the printed build command omits `--effort high` and `--verbose`, the printed fork command includes both, a note states that printed commands fall back to the base-only status band before the first message, and nothing is built or started

#### Scenario AC-76: MCP open-command tool accepts `effort` only
- **GIVEN:** a key with a current base
- **WHEN:** an agent calls the MCP open-command tool with `effort: "high"`
- **THEN:** the returned fork command includes `--effort high` (and the build command if any omits it), and the tool provides no parameter for free pass-through arguments

#### Scenario AC-77: Explicit `--effort` on a split-cache setup does not touch base state *(depends on `OQ-05`)*
- **GIVEN:** a current base built at 09:00 on a setup where effort may split the cache (for example Bedrock or a non-measured model)
- **WHEN:** a fork is launched at 09:30 with an explicit `--effort high` and reports a first-request cache read of 0
- **THEN:** a warning was printed before launch, the fork's own usage is recorded, the base's last read remains 09:00, the watcher's next ping stays due at 09:50, and the base is not marked broken

#### Scenario AC-78: After the first message, the band shows the fork's own cache and first request
- **GIVEN:** a fork of a 14:00 base whose first request had 48,200 cache read, 4,500 cache write and 300 uncached input tokens (read share `48200 / 53000 = 91%`), whose own cache expires at 15:12, and whose current context is 62,000 tokens at 14:22
- **WHEN:** the terminal status band is drawn
- **THEN:** it shows the first-request cache outcome (48.2K read, 91%, 4.5K write), the fork's own expiry clock time 15:12 (plus 50 minutes remaining only if `R-04` confirms idle timer redraws), and context ~62K, and omits the base's likely-warm time and watcher schedule

#### Scenario AC-79: Pre-first-message band tracks the exact base session
- **GIVEN:** a fork launched from base A (built 14:00) before its first message, and another `open` then rebuilds the key as base B (built 14:10)
- **WHEN:** the older fork's terminal status band is drawn before its first message
- **THEN:** it still shows base A (14:00) and base A's likely-warm time, not base B

#### Scenario AC-80: Broken base or watcher error alarm after the first message *(depends on `OQ-04`)*
- **GIVEN:** an active fork past its first message whose base is marked broken (or whose watcher is in error)
- **WHEN:** the terminal status band is drawn
- **THEN:** it includes a short alarm tag (`base broken` or `keep-warm error`) alongside the fork's own cache time, with no base expiry or watcher schedule

#### Scenario AC-81: Status-line fallback without telemetry is display-only and does not extend cache expiry on redraws
- **GIVEN:** an active fork of a base last read at 09:00 where the developer exports their own telemetry (no local receiver), and the status-line command is invoked repeatedly between messages
- **WHEN:** the engine reports request count 1 at 09:10 and the same usage on a later redraw at 09:20
- **THEN:** first-request usage is captured only at request count 1, the 09:20 redraw does not move the fork's expiry time forward, and the base's last read remains 09:00 with no health check triggered

#### Scenario AC-82: Nested `open` inside a fork isolates its live entry
- **GIVEN:** an active fork with its own live fork identifier in the environment
- **WHEN:** `faber-cache open` is run inside that fork
- **THEN:** the inner fork receives a fresh fork identifier and does not overwrite or remove the outer fork's live entry

#### Scenario AC-83: Non-zero interactive exit still records an open
- **GIVEN:** a key with a current base
- **WHEN:** a launched interactive fork exits with a non-zero status (for example Ctrl-C)
- **THEN:** the session is still recorded as a launched open (not a launch error)

#### Scenario AC-84: Live entry lifecycle, PID reuse and dead-entry cleanup
- **GIVEN:** a launched fork whose live entry exists on disk, an older dead live entry whose process is gone, and a stale live entry whose PID is now reused by an unrelated process with a different start time
- **WHEN:** the active fork exits cleanly and a subsequent `open` runs
- **THEN:** the active fork's final record is written before its live entry is removed, and both the dead entry and the PID-reused entry are treated as dead and swept on the next `open`

#### Scenario AC-85: Session ID stored on the first status-line call
- **GIVEN:** an active fork whose live entry has no session ID yet and whose fork-identifier environment variable is set
- **WHEN:** the status-line command is invoked with a session ID in its input
- **THEN:** that session ID is stored in the fork's live entry

#### Scenario AC-86: Fallback when neither fork-identifier environment variable nor telemetry is available
- **GIVEN:** an interactive fork where the status-line command does not receive the fork-identifier environment variable and telemetry is unavailable
- **WHEN:** the terminal status band is drawn before the first message and again after the second message
- **THEN:** before the first message it falls back to the base-only band without guessing across live files, and after the second message it shows the first-request outcome as unknown alongside the status-line input's own cache expiry and context size

#### Scenario AC-87: Cold first-request outcome on the status band
- **GIVEN:** a fork whose first request had 0 cache read, 42,000 cache write and 100 uncached input tokens
- **WHEN:** the terminal status band is drawn after the first message
- **THEN:** it shows the first-request outcome as `cold` with 42K written tokens and 0 read alongside the fork's own cache expiry and context size

#### Scenario AC-88: A new base is warmed up once before any fork
- **GIVEN:** a key with no current base
- **WHEN:** the developer runs `faber-cache open`
- **THEN:** after the build and before the fork, one headless resume of the new base (no `--fork-session`) runs with the build's flags and the fixed warm-up message, is recorded as a warm-up with its token counts, and is not counted as a keep-warm ping; `open --print` prints the build, the warm-up and the fork command
- **AND:** when the warm-up fails, it is recorded as failed, the base stays current, and the fork still starts

#### Scenario AC-89: Recovered open record for a fork that died without cleanup
- **GIVEN:** a live fork entry whose `open` process is dead (or its PID reused) and no open record for its fork identifier, one with a first request reported and one that never sent a request, and a live fork that is still running
- **WHEN:** the next `open` or `stats` sweeps dead live entries, twice
- **THEN:** each dead fork gets exactly one open record, dated at its launch, marked as recovered, with its base session, its session and first-request usage when known (none otherwise) and no session total, before its live entry is removed; a dead fork that already has a record gets no second one; the running fork keeps its entry; and `stats` counts the recovered forks as closed opens

### Launch checks

#### Scenario AC-90: An expired short-lived base is not warm
- **GIVEN:** a five-minute terminal base last read ten minutes ago
- **WHEN:** the developer previews another open
- **THEN:** the old base is shown as expired

#### Scenario AC-91: A short lifetime prevents scheduled rewrites
- **GIVEN:** a terminal build reporting only five-minute writes
- **WHEN:** the developer opens an interactive session
- **THEN:** the fork launches with a notice that automatic keep-warm is off

#### Scenario AC-92: No standalone build for a known short setting
- **GIVEN:** an explicit five-minute setting and no base
- **WHEN:** the developer requests terminal keep-warm alone
- **THEN:** no model request is made
