---
id: feature.cli-keep-warm.prd
type: prd
feature: cli-keep-warm
status: draft
last_updated: 2026-12-14
---

# CLI Keep-Warm for Terminal Sessions — Product Requirements Document (PRD)

> **Purpose:** Keep a project's system-prompt cache warm across idle gaps (such as meetings or lunch breaks) for terminal Claude Code sessions (`faber-cache open` and `faber-cache run`), using a single activity-aware background watcher per cache key. Verification scenarios live in [acceptance_criteria.md](acceptance_criteria.md) (`AC-XX`). Builds on [feature 05](../05-claude-usage/prd.md) (system-prompt route) and aligns with [feature 06](../06-claude-desktop-base/prd.md) (desktop keep-warm semantics).

---

## 1. Capability Scope Matrix

| Capability | Target Release | Priority | Primary User / Caller | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Default keep-warm on `faber-cache open`** (4 hours, singleton per key) | `v0.6` | `P0 (Must Have)` | Developer in terminal | `Planned` |
| **Standalone `faber-cache keep-warm` & `stop`** commands | `v0.6` | `P0 (Must Have)` | Developer in terminal | `Planned` |
| **Activity-aware headless pings** (skip when active, no context growth) | `v0.6` | `P0 (Must Have)` | Background watcher | `Planned` |
| **Keep-awake hold** (default on, configurable off, tied to watcher) | `v0.6` | `P0 (Must Have)` | Background watcher (macOS) | `Planned` |
| **Sleep lapse, packet-change stop, and retry cap** | `v0.6` | `P0 (Must Have)` | Background watcher | `Planned` |
| **Keep-warm state in `faber-cache status` and CLI status band** | `v0.6` | `P1 (Should Have)` | Developer in terminal | `Planned` |

---

## 2. Problem Statement & Value

### 2.1 Problem
In the terminal (`system-prompt` route, feature 05), every turn sent in a `faber-cache open` session reads the project packet from prompt cache and refreshes its 1-hour lifetime. While the developer is actively messaging (at least once an hour), the cache stays warm automatically.

However, whenever the developer steps away for more than an hour (a meeting, lunch, or context-switching to another project), the 1-hour cache expires. The next `faber-cache open` session or next turn rewrites the entire project packet at the full 1-hour cache-write price (2x the input price). Feature 06 solved this for the Claude desktop app, but terminal users currently have no equivalent keep-warm mechanism.

### 2.2 Expected Outcome
- Starting `faber-cache open` automatically keeps that project's cache warm for **4 hours** by default (configurable or disableable per command or in config), with no extra setup.
- Opening multiple `faber-cache open` terminals for the same project never spawns duplicate timers or background jobs: **one singleton watcher per cache key** serves all terminals sharing that key.
- While the developer is actively working in any terminal for that key, the watcher sees the activity and sends **zero pings** (zero extra cost).
- During idle gaps longer than 50 minutes, the watcher sends a single short headless warm-up request (`0.1x` cache-read price, zero conversation history so context never grows), costing roughly 10–15x less than letting a 20K–40K token packet expire and rewrite.
- Developers can also start, extend, inspect, or stop keep-warm independently via `faber-cache keep-warm` and `faber-cache status`.

---

## 3. Explicit Non-Goals

- **NG-01:** Never spawns an interactive terminal window or keeps an interactive Claude session open solely to ping; all CLI keep-warm pings are single-turn headless requests.
- **NG-02:** Never runs as an always-on system daemon or login service (`launchd` / `systemd`); every watcher has an explicit finite end time and exits when that time is reached or when stopped.
- **NG-03:** Never reads Claude Code's internal session transcript files to detect activity; activity comes solely from FaberSEP Cache's own records and live session state.
- **NG-04:** Never warms a different engine that has no verified shared cache (such as Antigravity prefix mode); CLI keep-warm applies to Claude Code's `system-prompt` route only.
- **NG-05:** Never overrides the developer's manual sleep request or closed laptop lid; sleep after a lid close is handled via lapse detection.

---

## 4. Functional Requirements

### FR-01: Default keep-warm on `faber-cache open` (singleton per cache key)
1. When the developer runs `faber-cache open` on the `system-prompt` route, keep-warm is enabled by default for **4 hours** from launch (unless configured otherwise in cache config or overridden on the command line).
2. `faber-cache open` accepts `--keep-warm <value>` where `<value>` is:
   - a relative duration (such as `2h`, `4h`, `90m`),
   - a local clock time (`HH:MM`, 24-hour, on the current local day),
   - an ISO-8601 timestamp, or
   - `off` (disables keep-warm for this launch).
3. An invalid value or a time in the past is refused with a clear error before any Claude session or watcher starts.
4. **Singleton per cache key:** At most one CLI keep-warm watcher runs per cache key at any time.
   - If no live watcher exists for the key (and keep-warm is not `off`), `open` starts one detached background watcher for that key.
   - If a live watcher already exists for the key and the developer passed no `--keep-warm` flag, `open` does **not** start a second watcher and leaves the existing watcher running unchanged.
   - If a live watcher already exists and the developer passed an explicit `--keep-warm <time|duration>`, the running watcher adopts the new end time without spawning a second process.
   - If a live watcher already exists and the developer passed `--keep-warm off`, the running watcher is stopped cleanly.
5. When `open` starts or attaches to keep-warm, it prints one short notice before launching Claude: the end time (local `HH:MM`), whether keep-awake is on, and how to turn it off (`--keep-warm off` or `faber-cache keep-warm stop`).
6. `faber-cache open --print` never starts, modifies, or stops a watcher.

### FR-02: Standalone `faber-cache keep-warm` command
1. `faber-cache keep-warm [--project <dir>] [--model <m>] [--profile <p>] [--until <duration|HH:MM|ISO>] [--no-keep-awake]` starts (or updates the end time of) the singleton watcher for that key without opening an interactive session.
2. When `--until` is omitted, it defaults to 4 hours. When `--profile` is omitted, it defaults to `interactive` so the warmed system-prompt prefix matches `faber-cache open` sessions.
3. `faber-cache keep-warm stop [--project <dir>] [--model <m>] [--profile <p>] [--all]` stops the running watcher for the resolved key (or all running CLI watchers when `--all` is given), releases its keep-awake hold immediately, and exits cleanly even if no watcher is running (reporting that none was active).
4. `faber-cache keep-warm` refuses engines other than Claude Code or routes other than `system-prompt` with a clear explanation.
5. **Strict isolation from Desktop keep-warm (feature 06):** CLI keep-warm and desktop keep-warm use separate state, separate watcher processes, and separate commands. Running `faber-cache keep-warm` or `faber-cache keep-warm stop` (including `--all`) affects **only** CLI watchers and never stops, modifies, or interferes with a running Claude desktop base watcher. Both may run simultaneously for the same project (each holds its own independent sleep assertion on macOS).

### FR-03: Activity-aware headless pings
1. The watcher sleeps outside the model (zero requests while waiting) and checks at an idle threshold of **50 minutes** (derived from cache lifetime minus 10 minutes).
2. Before sending a ping, the watcher reads the latest recorded request timestamp for the same cache key across completed records and currently active `open` sessions.
3. **Active skip:** If a request for that key occurred less than 50 minutes ago, the watcher sends **no ping** and sleeps until 50 minutes after that latest request (or until the end time, whichever is earlier).
4. **Idle ping:** If 50 minutes or more (and less than one full cache lifetime, 60 minutes) have elapsed with no request for that key, the watcher sends one single-turn headless warm-up request using the exact same packet file, model, profile, and per-run exclusions as the key. Because each ping is a fresh headless request, conversation context never grows.
5. Every ping is recorded as a warm-up record for that key so its actual token usage and cost appear in `faber-cache status` and `faber-cache stats`.

### FR-04: Lifecycle, sleep lapse, packet change, and error handling
1. **End time:** At or after the configured end time, the watcher stops cleanly, marks its state as `stopped`, releases its sleep hold, and exits.
2. **Packet change:** Before each ping, if the project's current rendered packet hash differs from the watcher's key, the watcher does **not** ping the outdated packet; it marks its state as `stopped (packet changed)`, releases its sleep hold, and exits.
3. **Sleep / lapse:** If the watcher wakes (for example after laptop sleep) and one full cache lifetime (60 minutes) or more has passed since the last activity for that key, the cache has already expired. The watcher does **not** send a cold rewrite ping: it marks its state as `lapsed`, releases its sleep hold, and waits passively until either:
   - a new `open` or `run` request refreshes that key before the end time (the watcher resumes active monitoring and re-acquires keep-awake), or
   - the end time arrives (the watcher records `lapsed-ended` and exits).
4. **Error cap:** A failed ping is retried once. After a second consecutive failure, the watcher marks its state as `error`, releases its sleep hold, and exits so it never loops indefinitely.
5. **Heartbeat:** While running, the watcher periodically updates a heartbeat timestamp in its state file. If the heartbeat goes stale (for example after a crash or forced kill), `status` reports `stopped (no watcher)` and a later `open` or `keep-warm` call replaces it cleanly.

### FR-05: Keep-awake (default on)
1. While a CLI watcher is actively running (not `lapsed`, `stopped`, or `error`), it prevents idle system sleep until the end time or until the watcher exits, matching feature 06 `FR-03.8`.
2. On macOS, keep-awake is tied directly to the watcher process (`caffeinate -i` bound to the watcher's PID) so the hold is released automatically if the watcher stops, lapses, or is terminated.
3. Keep-awake can be disabled per command (`--no-keep-awake`) or globally in `~/.faber/cache/config.json` (`keepAwake: false`).
4. On platforms where no keep-awake mechanism is available, keep-warm still runs normally, `status` reports keep-awake as `not available on this system`, and sleep lapse handling (`FR-04.3`) applies.

### FR-06: Visibility in `faber-cache status` and CLI status band
1. `faber-cache status --project <p>` displays the CLI keep-warm state for each matching system-prompt key: end time (local `HH:MM`), watcher status (`running`, `lapsed`, `stopped`, `stopped (packet changed)`, `stopped (no watcher)`, `error`), ping count, keep-awake state, and warm-up cost vs one packet rewrite.
2. When a CLI keep-warm watcher is active for the current `faber-cache open` key, the terminal `AbovePrompt` status band includes the keep-warm end time (local `HH:MM`) and ping count alongside the packet status and expiry time.

---

## 5. Primary User / Execution Flow

```mermaid
flowchart TD
    A["Developer runs faber-cache open"] --> B{"--keep-warm flag?"}
    B -->|"off"| C["Stop existing watcher for key if any; launch Claude"]
    B -->|"default (4h) or explicit time"| D{"Live watcher for key?"}
    D -->|No| E["Start singleton detached watcher (with keep-awake) + print 1-line notice"]
    D -->|Yes, no flag| F["Reuse running watcher unchanged + print 1-line notice"]
    D -->|Yes, explicit time| G["Update running watcher end time + print 1-line notice"]
    E --> H["Launch interactive Claude session"]
    F --> H
    G --> H
    E --> I["Watcher sleeps; checks activity every 50 min"]
    I --> J{"Activity < 50 min ago?"}
    J -->|Yes| I
    J -->|No, < 60 min| K["Send 1 headless warm-up ping (0.1x read)"]
    K --> I
    J -->|"No, >= 60 min (lapsed)"| L["Release keep-awake; wait for next session or end time"]
```

---

## 6. Edge Cases & Failure Modes

| Condition | Expected System Response |
| :--- | :--- |
| **Past time or invalid `--keep-warm` / `--until` value** | Exit non-zero with a clear validation message; start no Claude session and no watcher |
| **Five `faber-cache open` terminals opened in the same project** | Exactly one watcher runs for that key; the other four reuse it without spawning duplicates |
| **Two `faber-cache open` terminals on different models (e.g. Sonnet and Opus)** | Keys differ by model, so each model maintains its own independent singleton watcher |
| **Developer edits a packet file (e.g. `AGENTS.md`) while watcher runs** | At next check, watcher detects the hash change, stops cleanly (`stopped (packet changed)`), and sends no ping for the stale packet |
| **Laptop lid closed for 90 minutes, then opened** | Watcher sees >= 60 min elapsed, records `lapsed`, releases keep-awake, and sends no cold rewrite ping; resumes if developer starts working again before end time |
| **Watcher process killed externally (`SIGKILL`)** | Heartbeat becomes stale; `status` reports `stopped (no watcher)`; next `open` or `keep-warm` starts a fresh watcher cleanly |
| **Auth expires or network drops during a ping** | Retries once; on second failure records `error`, releases keep-awake, and exits cleanly |
| **`faber-cache keep-warm stop` with no watcher running** | Prints that no watcher was running and exits with status 0 |
| **CLI and desktop keep-warm running simultaneously for the same project** | Both run independently with separate state and separate sleep assertions; stopping CLI keep-warm leaves the desktop watcher untouched, and `status` lists them in separate sections |

---

## 7. Open Questions & Dependencies

| ID | Question / Dependency | Impact | Status |
| :--- | :--- | :--- | :--- |
| **OQ-01** | Should `config.json` support both global `keepWarm: { enabled, durationMin, keepAwake }` and per-project overrides? | Config ergonomics | `Open` (proposed default: global + per-project override) |
| **OQ-02** | Verify in a live measurement that a headless `claude -p --profile interactive` warm-up ping refreshes the exact prefix read by an interactive `faber-cache open` session after 50 minutes. | Core saving guarantee | `Open` (must be measured before release, per feature 01 `FR-11`) |

---

## 8. Review & Approval Record

> One row per event, appended at the end, never rewritten. **Kind:** `discussion`, `waiver` or `approval`. **Scope:** the requirement and scenario IDs covered, an ID-less item by section and first words, or `whole spec`. **Outcome** of a discussion: `done`, `cap`, `budget`, `stalemate`, `stopped` or `error` (only `done` qualifies); a waiver holds the owner's reason, an approval the approver. **Ledger:** a publishable reference, or `private`. Rules: `rules/documentation-rules.md` §6.

| Date | Kind | Scope | Author model | Reviewer model | Outcome | Ledger |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
