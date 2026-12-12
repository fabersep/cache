---
id: feature.session-handoff.acceptance_criteria
type: acceptance_criteria
feature: session-handoff
status: draft
last_updated: 2026-12-12
---

# Session Hand-off — Acceptance Criteria (BDD)

> **Purpose:** the testable contract for [prd.md](prd.md). Tests run against a fake Claude Code unless a scenario says "manual measurement" (a real run on a named version, cheapest model, recorded under `docs/research/` and in the findings ledger) or "manual check" (a person looks at the session). The desktop band warning is tested in feature 06 (`AC-46` to `AC-48`).

---

## 1. Scenario Coverage & Traceability Matrix

| Scenario ID | Requirement | Group | Summary | Status |
| :--- | :--- | :--- | :--- | :--- |
| `AC-01` | `FR-01` | Happy Path | The hand-off command gives a file path and the leave-out list | `Draft` |
| `AC-02` | `FR-01` | Error Handling | The hand-off command in the desktop base is refused and creates nothing | `Draft` |
| `AC-03` | `FR-01` | Happy Path | The latest option gives the newest hand-off of the project and keeps it | `Draft` |
| `AC-04` | `FR-01` | Error Handling | The latest option without a hand-off says so | `Draft` |
| `AC-05` | `FR-01` | Edge Case | Hand-off files older than 7 days are removed when a new path is written | `Draft` |
| `AC-06` | `FR-01` | Happy Path | The hand-off command works in a terminal session with no desktop base | `Draft` |
| `AC-07` | `FR-05` | Happy Path | The terminal status line warns at the threshold | `Draft` |
| `AC-08` | `FR-05` | Edge Case | The terminal status line below the threshold or without usage shows no warning | `Draft` |
| `AC-09` | `FR-05` | Happy Path | `open` sets the status line for its own session only | `Draft` |
| `AC-10` | `FR-05` | Edge Case | `open` keeps the developer's own status line | `Draft` |
| `AC-11` | `FR-02`, `FR-03` | Happy Path | A desktop hand-off leaves out the cached files and continues in a new fork of the base (manual check) | `Draft` |
| `AC-12` | `FR-02`, `FR-03` | Happy Path | A terminal hand-off continues after `/clear` with the packet read from cache (manual measurement) | `Draft` |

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

#### Scenario AC-05: Hand-off files older than 7 days are removed when a new path is written
- **GIVEN:** hand-off files for the project written 8 days and 2 days ago
- **WHEN:** a session runs `faber-cache handoff --project .`
- **THEN:** the 8-day-old file is gone and the 2-day-old file is kept

#### Scenario AC-06: The hand-off command works in a terminal session with no desktop base
- **GIVEN:** no desktop base for the project, and a session started by `faber-cache open`
- **WHEN:** the session runs `faber-cache handoff --project .`
- **THEN:** it prints a new file path and the leave-out list

### Group B: Terminal warning

#### Scenario AC-07: The terminal status line warns at the threshold
- **GIVEN:** the default threshold, and status line input whose current usage is 140,000 read, 9,000 written and 1,500 input
- **WHEN:** `faber-cache statusline` runs with that input
- **THEN:** it prints the context as about 151K and the warning to run `/faber-handoff`, then `/clear` and `/faber-continue` for the same task, or `/clear` for a new task

#### Scenario AC-08: The terminal status line below the threshold or without usage shows no warning
- **GIVEN:** the default threshold
- **WHEN:** `faber-cache statusline` runs with a current usage of 120,000 in total, or with input that reports no usage
- **THEN:** it prints no warning in either case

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
