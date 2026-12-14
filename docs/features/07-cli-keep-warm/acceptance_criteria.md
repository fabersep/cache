---
id: feature.cli-keep-warm.acceptance_criteria
type: acceptance_criteria
feature: cli-keep-warm
status: draft
last_updated: 2026-12-14
---

# CLI Keep-Warm for Terminal Sessions — Acceptance Criteria (BDD)

> **Purpose:** Defines the testable behavioral contract for CLI Keep-Warm using atomic **GIVEN / WHEN / THEN** scenarios. Serves as the shared verification truth for developers, reviewers, and AI coding agents. Discussions and approvals of these scenarios are recorded in the PRD's **Review & Approval Record** ([prd.md](prd.md)), not here.

---

## 1. Scenario Coverage & Traceability Matrix

| Scenario ID | Requirement | Group | Summary | Status |
| :--- | :--- | :--- | :--- | :--- |
| `AC-01` | `FR-01` | Happy Path | `faber-cache open` starts a 4-hour keep-warm watcher by default and prints a one-line notice | `Pending` |
| `AC-02` | `FR-01` | Happy Path | A second `faber-cache open` for the same key reuses the running watcher without starting a duplicate | `Pending` |
| `AC-03` | `FR-01` | Happy Path | `faber-cache open --keep-warm <time>` updates an existing watcher's end time | `Pending` |
| `AC-04` | `FR-01` | Edge Case | `faber-cache open --keep-warm off` starts no watcher and stops any running watcher for that key | `Pending` |
| `AC-05` | `FR-01` | Edge Case | `faber-cache open --print` neither starts nor modifies any watcher | `Pending` |
| `AC-06` | `FR-01` | Error Handling | Invalid or past `--keep-warm` value fails before launching Claude or a watcher | `Pending` |
| `AC-07` | `FR-02` | Happy Path | `faber-cache keep-warm` starts a watcher for the interactive profile defaulting to 4 hours | `Pending` |
| `AC-08` | `FR-02` | Happy Path | `faber-cache keep-warm stop` stops the watcher and releases keep-awake immediately | `Pending` |
| `AC-09` | `FR-02` | Edge Case | `faber-cache keep-warm stop --all` stops all running CLI watchers across projects and models | `Pending` |
| `AC-10` | `FR-02` | Edge Case | `faber-cache keep-warm stop` when no watcher is running exits 0 with a plain message | `Pending` |
| `AC-11` | `FR-02` | Error Handling | `faber-cache keep-warm` refuses unsupported engines or non-system-prompt routes | `Pending` |
| `AC-12` | `FR-03` | Happy Path | Watcher skips pinging when another session for the same key sent a request within 50 minutes | `Pending` |
| `AC-13` | `FR-03` | Happy Path | Watcher sends one headless warm-up ping after 50 idle minutes and records its usage | `Pending` |
| `AC-14` | `FR-04` | Happy Path | Watcher stops cleanly at the configured end time and releases keep-awake | `Pending` |
| `AC-15` | `FR-04` | Edge Case | Watcher stops without pinging when a project packet file changes | `Pending` |
| `AC-16` | `FR-04` | Edge Case | Watcher records lapsed without pinging after a 60+ minute sleep gap, and resumes on new activity | `Pending` |
| `AC-17` | `FR-04` | Error Handling | Watcher retries a failed ping once and stops with error state on a second consecutive failure | `Pending` |
| `AC-18` | `FR-04` | Edge Case | A killed watcher with a stale heartbeat is reported as stopped (no watcher) and replaced cleanly | `Pending` |
| `AC-19` | `FR-05` | Happy Path | Keep-awake is active while waiting and released on stop, lapse, or exit | `Pending` |
| `AC-20` | `FR-05` | Edge Case | `--no-keep-awake` or config `keepAwake: false` runs keep-warm without acquiring a sleep hold | `Pending` |
| `AC-21` | `FR-06` | Happy Path | `faber-cache status` shows CLI keep-warm end time, watcher status, pings, keep-awake, and cost | `Pending` |
| `AC-22` | `FR-06` | Happy Path | CLI status band displays keep-warm end time and ping count when a watcher is active for the key | `Pending` |
| `AC-23` | `FR-02` | Edge Case | CLI keep-warm and desktop keep-warm stay completely isolated when both run for the same project | `Pending` |

---

## 2. BDD Authoring Rules

1. **Behavior Over Implementation:** Describe observable user, CLI, or watcher outcomes — never internal variable names, private functions, or class internals.
2. **Atomic Scenarios:** Each scenario verifies **one** concrete outcome. Split multi-step workflows into separate scenarios.
3. **Observable Assertions:** Use concrete observable results (exit codes, printed lines, recorded warm-ups, status fields).

---

## 3. Detailed BDD Scenarios

### Group A: Default Keep-Warm on `faber-cache open` (FR-01)

#### Scenario AC-01: `faber-cache open` starts a 4-hour keep-warm watcher by default
- **GIVEN:** A project with a valid packet and no running CLI keep-warm watcher for its key
- **WHEN:** The developer runs `faber-cache open`
- **THEN:** One background watcher is started with an end time 4 hours from launch, keep-awake is enabled by default on macOS, and a single notice line reports the end time, keep-awake state, and how to turn it off before the interactive session launches.

#### Scenario AC-02: Opening a second terminal for the same key reuses the running watcher
- **GIVEN:** A live CLI keep-warm watcher is already running for a project's key
- **WHEN:** The developer runs `faber-cache open` in the same project with the same model and no `--keep-warm` flag
- **THEN:** No second watcher process is started, the existing watcher keeps its original end time, and the new interactive session launches normally.

#### Scenario AC-03: Passing an explicit `--keep-warm` time updates the running watcher
- **GIVEN:** A live CLI keep-warm watcher is running for a project's key until `15:00`
- **WHEN:** The developer runs `faber-cache open --keep-warm 18:00`
- **THEN:** No second watcher process is started, and the running watcher adopts `18:00` as its new end time.

#### Scenario AC-04: Passing `--keep-warm off` disables keep-warm and stops any running watcher
- **GIVEN:** A live CLI keep-warm watcher is running for a project's key
- **WHEN:** The developer runs `faber-cache open --keep-warm off`
- **THEN:** The running watcher stops and releases its sleep hold, no new watcher is started, and the interactive session launches normally.

#### Scenario AC-05: `faber-cache open --print` has no watcher side effects
- **GIVEN:** A project with a valid packet and no running watcher
- **WHEN:** The developer runs `faber-cache open --print`
- **THEN:** The launch command is printed, exit status is 0, and no watcher is started or modified.

#### Scenario AC-06: Invalid or past `--keep-warm` value is refused before launch
- **GIVEN:** A project with a valid packet and current local time `14:00`
- **WHEN:** The developer runs `faber-cache open --keep-warm 13:00` or `faber-cache open --keep-warm banana`
- **THEN:** The command exits non-zero with a clear validation error, and neither Claude nor any watcher is started.

---

### Group B: Standalone `faber-cache keep-warm` Command (FR-02)

#### Scenario AC-07: `faber-cache keep-warm` starts a watcher without opening a session
- **GIVEN:** A project with a valid packet and no running watcher
- **WHEN:** The developer runs `faber-cache keep-warm`
- **THEN:** A singleton watcher starts for the `interactive` profile with a 4-hour end time, no interactive Claude session is launched, and the command prints the end time and exits with status 0.

#### Scenario AC-08: `faber-cache keep-warm stop` stops the project's watcher
- **GIVEN:** A live CLI keep-warm watcher is running for a project's key
- **WHEN:** The developer runs `faber-cache keep-warm stop`
- **THEN:** The watcher stops, its sleep hold is released immediately, its recorded state becomes `stopped`, and the command exits with status 0.

#### Scenario AC-09: `faber-cache keep-warm stop --all` stops every running CLI watcher
- **GIVEN:** Two live CLI keep-warm watchers are running (for two different projects or models)
- **WHEN:** The developer runs `faber-cache keep-warm stop --all`
- **THEN:** Both watchers stop, both sleep holds are released, and the command reports how many watchers were stopped.

#### Scenario AC-10: `faber-cache keep-warm stop` is idempotent when nothing is running
- **GIVEN:** No CLI keep-warm watcher is running for the project
- **WHEN:** The developer runs `faber-cache keep-warm stop`
- **THEN:** The command reports that no watcher is running and exits with status 0.

#### Scenario AC-11: `faber-cache keep-warm` refuses unsupported engines or routes
- **GIVEN:** A project with a valid packet
- **WHEN:** The developer runs `faber-cache keep-warm --engine agy` or `faber-cache keep-warm --route fork`
- **THEN:** The command exits non-zero explaining that CLI keep-warm applies only to Claude Code's `system-prompt` route, and starts no watcher.

---

### Group C: Activity-Aware Headless Pings (FR-03)

#### Scenario AC-12: Active work in another terminal suppresses unnecessary pings
- **GIVEN:** A live CLI keep-warm watcher is running for a key, and an interactive `open` session (or headless `run`) for that same key sent a request 20 minutes ago
- **WHEN:** The watcher reaches its 50-minute check from its own start time
- **THEN:** Zero warm-up requests are sent, ping count stays 0, and the watcher schedules its next check for 50 minutes after that recent request.

#### Scenario AC-13: Idle gap of 50 minutes triggers one headless warm-up ping
- **GIVEN:** A live CLI keep-warm watcher is running for a key and no request for that key occurred in the last 50 minutes (and less than 60 minutes have elapsed)
- **WHEN:** The watcher reaches its 50-minute check
- **THEN:** Exactly one single-turn headless warm-up request is sent with that key's packet, model, and profile, ping count increments by 1, and a warm-up usage record is written.

---

### Group D: Lifecycle, Sleep Lapse, Packet Change, and Errors (FR-04)

#### Scenario AC-14: Watcher stops automatically at the end time
- **GIVEN:** A live CLI keep-warm watcher with an end time of `18:00`
- **WHEN:** The clock reaches `18:00`
- **THEN:** The watcher sends no further pings, marks its state as `stopped`, releases its sleep hold, and exits cleanly.

#### Scenario AC-15: Packet file edit stops the watcher instead of warming stale context
- **GIVEN:** A live CLI keep-warm watcher for a project whose packet includes `AGENTS.md`
- **WHEN:** `AGENTS.md` is edited and the watcher reaches its next check
- **THEN:** No ping is sent, the watcher marks its state as `stopped (packet changed)`, releases its sleep hold, and exits.

#### Scenario AC-16: Sleep past one lifetime lapses without rewriting and resumes on new activity
- **GIVEN:** A live CLI keep-warm watcher whose key's last request was 70 minutes ago (after system sleep) and whose end time is still in the future
- **WHEN:** The watcher wakes and checks the elapsed time
- **THEN:** No cold rewrite ping is sent, state becomes `lapsed`, keep-awake is released; if a new `open` or `run` request for the same key arrives before the end time, the watcher resumes active monitoring and re-acquires keep-awake.

#### Scenario AC-17: Two consecutive ping failures stop the watcher with an error state
- **GIVEN:** A live CLI keep-warm watcher that attempts a ping while the engine returns an error
- **WHEN:** The initial ping fails and the single retry also fails
- **THEN:** The watcher does not retry a third time, records state `error` with the exit code, releases its sleep hold, and exits.

#### Scenario AC-18: Stale heartbeat after an unexpected kill is detected and replaced cleanly
- **GIVEN:** A watcher state file whose process was killed externally and whose heartbeat is older than 2 minutes
- **WHEN:** The developer runs `faber-cache status` and then `faber-cache open`
- **THEN:** `status` reports `stopped (no watcher)`, and `open` starts a fresh singleton watcher cleanly.

---

### Group E: Keep-Awake & Visibility (FR-05, FR-06)

#### Scenario AC-19: Keep-awake hold is tied to the watcher lifecycle
- **GIVEN:** A macOS host with keep-awake enabled by default
- **WHEN:** A CLI keep-warm watcher starts and is later stopped via `faber-cache keep-warm stop`
- **THEN:** A sleep hold is active while the watcher is running and is released immediately when the watcher stops.

#### Scenario AC-20: Disabling keep-awake runs keep-warm without holding sleep
- **GIVEN:** A macOS host
- **WHEN:** The developer runs `faber-cache keep-warm --no-keep-awake` (or sets `keepAwake: false` in config)
- **THEN:** The watcher runs normally, no sleep hold is acquired, and `faber-cache status` reports keep-awake as `off (computer may sleep)`.

#### Scenario AC-21: `faber-cache status` reports CLI keep-warm details
- **GIVEN:** A project with an active CLI keep-warm watcher that has sent 1 ping until `18:00`
- **WHEN:** The developer runs `faber-cache status --project <dir>` (with or without `--json`)
- **THEN:** The output includes the keep-warm end time (local `HH:MM`), watcher status (`running`), ping count (`1`), keep-awake status, and warm-up cost against one packet rewrite.

#### Scenario AC-22: Terminal status band displays active CLI keep-warm info
- **GIVEN:** An interactive `faber-cache open` session whose key has an active CLI keep-warm watcher until `18:00` with 1 ping
- **WHEN:** The `AbovePrompt` status band renders
- **THEN:** The band displays the keep-warm end time (`18:00`) and ping count alongside the packet status and cache expiry time.

#### Scenario AC-23: CLI keep-warm never interferes with a running desktop keep-warm watcher
- **GIVEN:** Both a desktop base keep-warm watcher (feature 06) and a CLI keep-warm watcher (feature 07) are active for the same project
- **WHEN:** The developer runs `faber-cache keep-warm stop --all`
- **THEN:** Only the CLI watcher stops and releases its own sleep hold; the desktop base record and desktop watcher remain running and unchanged.
