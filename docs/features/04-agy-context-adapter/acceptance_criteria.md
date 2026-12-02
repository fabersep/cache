---
id: feature.agy-context-adapter.acceptance_criteria
type: acceptance_criteria
feature: agy-context-adapter
status: draft
last_updated: 2026-12-02
---

# Antigravity Context Adapter — Acceptance Criteria (BDD)

> **Purpose:** the testable contract for [prd.md](prd.md). Tests run against recorded `agy` output and fixture folders unless a scenario says "manual measurement" (a real `agy` run on a named version, recorded under `docs/research/`).

---

## 1. Scenario Coverage & Traceability Matrix

| Scenario ID | Requirement | Group | Summary | Status |
| :--- | :--- | :--- | :--- | :--- |
| `AC-01` | `FR-01` | Happy Path | A research gate is recorded with the agy version (manual measurement) | `Draft` |
| `AC-02` | `FR-02` | Happy Path | MCP servers are listed with their enabled state | `Draft` |
| `AC-03` | `FR-02` | Happy Path | The global instruction file is shown with an estimated size | `Draft` |
| `AC-04` | `FR-02` | Happy Path | Built-in skills are shown read-only with estimated or unknown sizes | `Draft` |
| `AC-05` | `FR-02` | Edge Case | The base total says it is an estimate and what it leaves out | `Draft` |
| `AC-06` | `FR-03` | Happy Path | Turning an MCP server off plans and runs the disable command with a backup | `Draft` |
| `AC-07` | `FR-03` | Edge Case | A built-in skill cannot be switched and says why | `Draft` |
| `AC-08` | `FR-05` | Happy Path | Verify lists the servers again and reports the new state | `Draft` |
| `AC-09` | `FR-05` | Edge Case | An IDE effect not shown by research is reported as not verifiable | `Draft` |
| `AC-10` | Edge cases | Error Handling | A failed disable command restores the backup | `Draft` |
| `AC-11` | Edge cases | Error Handling | A missing `agy` exits without writing | `Draft` |
| `AC-12` | `FR-03` | Edge Case | The global instruction file cannot be switched and says why | `Draft` |
| `AC-13` | `FR-02` | Happy Path | Built-in plugins are shown read-only | `Draft` |
| `AC-14` | `FR-02` | Happy Path | An IDE-only catalog item is shown with its badge | `Draft` |
| `AC-15` | `FR-03` | Error Handling | A scope other than user is refused | `Draft` |
| `AC-16` | `FR-04` | Happy Path | The plan makes no cache statement | `Draft` |

---

## 2. Scenarios

### AC-01: A research gate is recorded with the agy version (manual measurement)
**Given** a real agy installation of a named version and one open research gate
**When** the gate's question is checked
**Then** its answer, the commands run and their cost are recorded under `docs/research/` with the version
**And** this PRD states the answer before any adapter code that depends on it is merged.

### AC-02: MCP servers are listed with their enabled state
**Given** a recorded MCP list output with one enabled and one disabled server
**When** the adapter discovers
**Then** both servers are items of kind MCP server
**And** one is `on` and the other `off`, with the MCP list command as their state source.

### AC-03: The global instruction file is shown with an estimated size
**Given** a global instruction file of 4000 characters
**When** the adapter discovers
**Then** it is a memory-file item of about 1000 tokens, with tokens source `estimated`
**And** it is not switchable.

### AC-04: Built-in skills are shown read-only with estimated or unknown sizes
**Given** two built-in skill folders, one with a readable description of 400 characters and one with none
**When** the adapter discovers
**Then** the first skill shows about 100 tokens, `estimated`
**And** the second shows an unknown size
**And** neither can be switched.

### AC-05: The base total says it is an estimate and what it leaves out
**Given** a recorded MCP list and a global instruction file
**When** the screen opens
**Then** the footer marks the base total as an estimate
**And** names the kinds it leaves out (built-in tools, system prompt).

### AC-06: Turning an MCP server off plans and runs the disable command with a backup
**Given** an enabled MCP server and research showing which file the disable command changes
**When** the developer turns it off and presses enter
**Then** the plan shows the exact disable command and that file
**And** after confirming, the file is backed up, the command runs, and the server is `off`.

### AC-07: A built-in skill cannot be switched and says why
**Given** a built-in skill
**When** the developer presses space on it
**Then** its state does not change
**And** the line under the list says "no verified switch".

### AC-08: Verify lists the servers again and reports the new state
**Given** a save that disabled one MCP server
**When** verify runs
**Then** the MCP list is read again
**And** the result says the server is now off.

### AC-09: An IDE effect not shown by research is reported as not verifiable
**Given** research has not shown that the IDE reads the same MCP configuration
**When** an MCP server is turned off
**Then** the verify result adds that the effect on the IDE is "not verifiable from the CLI".

### AC-10: A failed disable command restores the backup
**Given** a pending MCP server toggle
**When** the developer saves and the disable command exits with an error
**Then** the backed-up file is restored
**And** the command's error is shown
**And** the server's state is unchanged.

### AC-11: A missing `agy` exits without writing
**Given** `agy` is not on the path
**When** the command runs with the Antigravity engine
**Then** it exits with "Antigravity CLI not found"
**And** nothing is written.

### AC-12: The global instruction file cannot be switched and says why
**Given** a global instruction file
**When** the developer presses space on it
**Then** its state does not change
**And** the line under the list says "shown for its size only".

### AC-13: Built-in plugins are shown read-only
**Given** a fixture folder with one built-in plugin
**When** the adapter discovers
**Then** the plugin is an item of kind plugin
**And** it cannot be switched, with reason "no verified switch".

### AC-14: An IDE-only catalog item is shown with its badge
**Given** a catalog item with surface `desktop` for Antigravity
**When** the screen opens
**Then** the item's name ends with "(IDE only)".

### AC-15: A scope other than user is refused
**Given** research `R-02` has not shown a project MCP configuration
**When** the command runs for Antigravity in project scope
**Then** it exits with a non-zero code and a line saying only the user scope is supported
**And** nothing is written.

### AC-16: The plan makes no cache statement
**Given** a pending MCP server toggle
**When** the developer presses enter
**Then** the plan says nothing about cache writes or warm bases.
