---
id: feature.context-control.acceptance_criteria
type: acceptance_criteria
feature: context-control
status: draft
last_updated: 2026-12-02
---

# Context Control — Acceptance Criteria (BDD)

> **Purpose:** the testable contract for [prd.md](prd.md). Engine behavior is replaced by a fake adapter in tests unless a scenario says "manual measurement".

---

## 1. Scenario Coverage & Traceability Matrix

| Scenario ID | Requirement | Group | Summary | Status |
| :--- | :--- | :--- | :--- | :--- |
| `AC-01` | `FR-01` | Happy Path | `--list` prints settings, then context items, and writes nothing | `Draft` |
| `AC-02` | `FR-01`, `FR-02` | Happy Path | `--json` prints every item with the model's fields | `Draft` |
| `AC-03` | `FR-01` | Error Handling | An engine with no adapter exits with a plain line | `Draft` |
| `AC-04` | `FR-04` | Happy Path | Settings are a separate section above the context items | `Draft` |
| `AC-05` | `FR-04` | Happy Path | Context items are grouped and sorted by size | `Draft` |
| `AC-06` | `FR-04`, `FR-05` | Happy Path | The cursor on a setting shows its explanation and page | `Draft` |
| `AC-07` | `FR-04` | Happy Path | Space toggles and the footer shows the new total | `Draft` |
| `AC-08` | `FR-03`, `FR-06` | Happy Path | Saving writes only the changed key, with a backup | `Draft` |
| `AC-09` | `FR-06` | Error Handling | A file changed since it was read is not overwritten | `Draft` |
| `AC-10` | `FR-06` | Error Handling | A change a higher scope overrides is refused | `Draft` |
| `AC-11` | `FR-03`, `FR-06` | Happy Path | After saving, verify reports each change and the totals | `Draft` |
| `AC-12` | `FR-02`, `FR-04` | Edge Case | A not-switchable item cannot be toggled and says why | `Draft` |
| `AC-13` | `FR-05` | Edge Case | A setting checked on an older engine version says so | `Draft` |
| `AC-14` | `FR-05` | Edge Case | A setting with no reference page is rejected by the test suite | `Draft` |
| `AC-15` | `FR-02`, `NG-01` | Edge Case | No tool, skill, plugin or MCP name is hard-coded | `Draft` |
| `AC-16` | `FR-07` | Happy Path | The save screen warns that warm bases rebuild | `Draft` |
| `AC-17` | Edge cases | Error Handling | Invalid settings JSON is shown read-only | `Draft` |
| `AC-18` | Edge cases | Edge Case | Without a terminal the command behaves as `--list` | `Draft` |

---

## 2. Scenarios

### AC-01: `--list` prints settings, then context items, and writes nothing
**Given** a fake adapter returning two settings and five context items
**When** `faber-cache context --list` runs
**Then** the output has a "Settings" section with the two settings, then a "Context" section with the five items
**And** no settings file's content or modification time changed.

### AC-02: `--json` prints every item with the model's fields
**Given** the same fake adapter
**When** `faber-cache context --json` runs
**Then** the output parses as JSON
**And** every item has `engine`, `kind`, `id`, `name`, `state`, `stateSource`, `tokens`, `tokensSource` and `switchable`
**And** every `setting` item also has `summary`, `effect` and `docs`.

### AC-03: An engine with no adapter exits with a plain line
**Given** no adapter is registered for `codex`
**When** `faber-cache context --engine codex` runs
**Then** it exits with a non-zero code
**And** prints one line naming the engine and saying it is planned.

### AC-04: Settings are a separate section above the context items
**Given** the interactive screen is open
**Then** all `setting` items are above a separating rule
**And** no `setting` item appears among the context items.

### AC-05: Context items are grouped and sorted by size
**Given** built-in tools of 12000, 800 and 600 tokens and an MCP server with two tools of 300 and 200 tokens
**When** the screen opens
**Then** the built-in tools appear in the order 12000, 800, 600 with a group total of 13400
**And** the two MCP tools are folded under their server, which shows 500.

### AC-06: The cursor on a setting shows its explanation and page
**Given** the cursor is on a setting
**Then** the line under the list shows the setting's `summary`, its `effect` and its reference page path.

### AC-07: Space toggles and the footer shows the new total
**Given** a switchable built-in tool of 12000 tokens is on and the base total is 61200
**When** the developer presses space on it
**Then** its row shows `[ ]` and an unsaved marker
**And** the footer shows 61200 now and 49200 after the change.

### AC-08: Saving writes only the changed key, with a backup
**Given** a user settings file with five keys in a known order and one pending toggle
**When** the developer presses enter and confirms
**Then** a dated backup of the original file exists next to it
**And** the new file differs from the original only in the key the adapter's plan named
**And** the other keys keep their values and order.

### AC-09: A file changed since it was read is not overwritten
**Given** the screen read the settings file, and another process then changed it
**When** the developer saves
**Then** the save is refused with a line naming the file
**And** the screen reloads the file's current state
**And** the other process's change is still in the file.

### AC-10: A change a higher scope overrides is refused
**Given** a project-scope file turns an item on and a local-scope file turns it off
**When** the developer, in project scope, toggles that item
**Then** the save is refused with the local-scope file named as the one that decides.

### AC-11: After saving, verify reports each change and the totals
**Given** a save that turned one tool off
**When** the write finishes
**Then** discovery runs again
**And** the screen shows, for that tool, "now off" and the base total before and after
**And** a note that the change applies to sessions started from now on.

### AC-12: A not-switchable item cannot be toggled and says why
**Given** an item with `switchable: no` and reason `no verified switch`
**When** the cursor is on it and the developer presses space
**Then** its state does not change
**And** the line under the list shows the reason.

### AC-13: A setting checked on an older engine version says so
**Given** a setting entry checked on engine version `2.1.330` and a running engine `2.1.400`
**Then** its row shows `checked on 2.1.330`
**And** it is still switchable.

### AC-14: A setting with no reference page is rejected by the test suite
**Given** a setting entry whose `docs` path does not exist
**When** `npm test` runs
**Then** the test for the settings list fails and names the entry.

### AC-15: No tool, skill, plugin or MCP name is hard-coded
**Given** the source of the command and its adapters
**Then** no list of tool, skill, plugin or MCP server names exists outside test fixtures and the settings list.

### AC-16: The save screen warns that warm bases rebuild
**Given** a pending change
**When** the save diff is shown
**Then** it says the next session writes its base to cache once and warm bases built before the change rebuild.

### AC-17: Invalid settings JSON is shown read-only
**Given** the project settings file is not valid JSON
**When** the screen opens in project scope
**Then** the header shows the parse error and the file path
**And** no save to that file is offered.

### AC-18: Without a terminal the command behaves as `--list`
**Given** stdout is a pipe
**When** `faber-cache context` runs
**Then** the output equals the `--list` output.
