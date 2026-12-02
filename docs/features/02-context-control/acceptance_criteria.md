---
id: feature.context-control.acceptance_criteria
type: acceptance_criteria
feature: context-control
status: approved
last_updated: 2026-12-02
---

# Context Control — Acceptance Criteria (BDD)

> **Purpose:** the testable contract for [prd.md](prd.md). Engine behavior is replaced by a fake adapter and a fixture catalog in tests unless a scenario says "manual measurement".

---

## 1. Scenario Coverage & Traceability Matrix

| Scenario ID | Requirement | Group | Summary | Status |
| :--- | :--- | :--- | :--- | :--- |
| `AC-01` | `FR-01` | Happy Path | `--list` prints settings, then context items, and writes nothing | `Draft` |
| `AC-02` | `FR-01`, `FR-02` | Happy Path | `--json` prints every item with the model's fields | `Draft` |
| `AC-03` | `FR-01` | Error Handling | An engine with no adapter exits with a plain line | `Draft` |
| `AC-04` | `FR-01`, `FR-02` | Happy Path | Both surfaces are shown by default, one-surface items badged | `Draft` |
| `AC-05` | `FR-01` | Happy Path | A surface filter changes the view, not the writes | `Draft` |
| `AC-06` | `FR-01`, `FR-04` | Happy Path | `--measure` sizes an unknown item through the adapter | `Draft` |
| `AC-07` | `FR-01`, `FR-04` | Error Handling | `--measure` on an engine that cannot measure exits with a plain line | `Draft` |
| `AC-08` | `FR-04` | Error Handling | A scope the adapter does not support is refused | `Draft` |
| `AC-09` | `FR-03` | Happy Path | An item in discovery and catalog gets live size and catalog summary | `Draft` |
| `AC-10` | `FR-03` | Edge Case | A desktop-only catalog item discovery cannot see is unknown and switchable | `Draft` |
| `AC-11` | `FR-03` | Edge Case | A switched-off catalog item is off, not stale | `Draft` |
| `AC-12` | `FR-03` | Edge Case | A cli item in the catalog but not loaded is inactive | `Draft` |
| `AC-13` | `FR-03` | Edge Case | A discovered item not in the catalog is shown without a summary | `Draft` |
| `AC-14` | `FR-03` | Edge Case | A catalog older than the engine says so and keeps desktop sizes versioned | `Draft` |
| `AC-15` | `FR-03` | Error Handling | A catalog entry with a home-folder path fails the tests | `Draft` |
| `AC-16` | `FR-03` | Error Handling | A catalog entry without a surface fails the tests | `Draft` |
| `AC-17` | `FR-05`, `FR-06` | Happy Path | Settings are a separate section above the context items | `Draft` |
| `AC-18` | `FR-02`, `FR-05` | Happy Path | Built-in tools are sorted by size under the engine's category total | `Draft` |
| `AC-19` | `FR-02`, `FR-05` | Happy Path | MCP tools fold under their server with a summed live total | `Draft` |
| `AC-20` | `FR-02` | Edge Case | A deferred size is shown apart and not counted | `Draft` |
| `AC-21` | `FR-05`, `FR-06` | Happy Path | The cursor on a setting shows its explanation and page | `Draft` |
| `AC-22` | `FR-05` | Happy Path | Space turns a live item off and the footer shows the new total | `Draft` |
| `AC-23` | `FR-05` | Happy Path | Space on an inactive item makes it a pending off | `Draft` |
| `AC-24` | `FR-05` | Happy Path | Space on a pending row returns it to its read state | `Draft` |
| `AC-25` | `FR-05` | Happy Path | A desktop-only saving is shown apart from the live total | `Draft` |
| `AC-26` | `FR-04`, `FR-07` | Happy Path | Saving a file edit writes only the changed key, backed up outside the project | `Draft` |
| `AC-27` | `FR-07` | Happy Path | A project-scope save adds only the switch entry | `Draft` |
| `AC-28` | `FR-04`, `FR-07` | Happy Path | An engine command step shows the command and backs up its target | `Draft` |
| `AC-29` | `FR-07` | Error Handling | A failed engine command restores the backup | `Draft` |
| `AC-30` | `FR-07` | Error Handling | A file changed since it was read is not overwritten | `Draft` |
| `AC-31` | `FR-07` | Error Handling | Turning an item on is refused while another scope switches it off | `Draft` |
| `AC-32` | `FR-07` | Error Handling | Turning an item off is refused when a higher scope turns it on | `Draft` |
| `AC-33` | `FR-04`, `FR-07` | Happy Path | After saving, verify reports each change and the totals | `Draft` |
| `AC-34` | `FR-04` | Edge Case | A desktop-only change is reported as not verifiable from the CLI | `Draft` |
| `AC-35` | `FR-02`, `FR-05` | Edge Case | A not-switchable item cannot be toggled and says why | `Draft` |
| `AC-36` | `FR-06` | Error Handling | A setting with no reference page fails the tests | `Draft` |
| `AC-37` | `FR-08` | Happy Path | On a shared-cache engine the plan warns about cache and warm bases | `Draft` |
| `AC-38` | `FR-08` | Edge Case | On an engine without a shared cache the plan makes no cache statement | `Draft` |
| `AC-39` | Edge cases | Error Handling | An invalid configuration file is shown read-only | `Draft` |
| `AC-40` | Edge cases | Error Handling | A discovery time-out exits without writing | `Draft` |
| `AC-41` | Edge cases | Edge Case | A switched-off name known to nothing is shown as unknown | `Draft` |
| `AC-42` | Edge cases | Edge Case | Without a terminal the command behaves as `--list` | `Draft` |
| `AC-43` | `FR-03` | Edge Case | A catalog-only always-loaded item shows `on`, never `inactive` (proposed `v0.4` amendment) | `Draft` |
| `AC-44` | `FR-01`, `FR-04` | Error Handling | `--live-tools` on an engine without a live probe exits with a plain line (proposed `v0.4` amendment) | `Draft` |
| `AC-45` | `FR-01` | Happy Path | `--timeout` applies to a fake adapter's engine CLI call (proposed `v0.4` amendment) | `Draft` |

---

## 2. Scenarios

### AC-01: `--list` prints settings, then context items, and writes nothing
**Given** a fake adapter returning two settings and five context items
**When** the command runs with `--list`
**Then** the output has a "Settings" section with the two settings, then a "Context" section with the five items
**And** no configuration file's content or modification time changed.

### AC-02: `--json` prints every item with the model's fields
**Given** a fake adapter returning one setting, one built-in tool and one MCP tool of a server
**When** the command runs with `--json`
**Then** the output parses as JSON
**And** every item has engine, kind, id, name, surface, state, state source, tokens, tokens source, switchable, group and summary
**And** the MCP tool's group is its server
**And** the setting also has effect and docs.

### AC-03: An engine with no adapter exits with a plain line
**Given** no adapter is registered for Codex
**When** the command runs with the Codex engine
**Then** it exits with a non-zero code
**And** prints one line naming the engine and saying it is planned.

### AC-04: Both surfaces are shown by default, one-surface items badged
**Given** a Claude Code fake adapter with items of surface `both`, `cli` and `desktop`
**When** the command runs without a surface filter
**Then** all three are listed
**And** the `desktop` item's name ends with "(desktop only)", the `cli` item's with "(CLI only)", and the `both` item has no badge.

### AC-05: A surface filter changes the view, not the writes
**Given** a pending toggle on a desktop-only item
**When** the developer switches the view to the CLI surface and saves
**Then** the desktop-only item is hidden from the list
**And** the saved plan still contains its toggle.

### AC-06: `--measure` sizes an unknown item through the adapter
**Given** an adapter with a measure step and a built-in tool of unknown size
**When** the command runs with `--measure` and that tool's name
**Then** the adapter's measure step is called for that tool only
**And** the tool then shows the measured size.

### AC-07: `--measure` on an engine that cannot measure exits with a plain line
**Given** an adapter without a measure step
**When** the command runs with `--measure`
**Then** it exits with a non-zero code
**And** prints one line saying the engine's sizes cannot be measured.

### AC-08: A scope the adapter does not support is refused
**Given** an adapter whose capabilities support only the user scope
**When** the command runs with the project scope
**Then** it exits with a non-zero code and one line naming the supported scope
**And** nothing is written.

### AC-09: An item in discovery and catalog gets live size and catalog summary
**Given** discovery reports a tool with 800 tokens and the catalog has it with surface `both` and a summary
**When** the adapter merges them
**Then** the tool shows 800 with tokens source `measured-live`, no badge and the catalog summary.

### AC-10: A desktop-only catalog item discovery cannot see is unknown and switchable
**Given** a catalog item with surface `desktop` that discovery does not report and that no configuration switches off
**When** the adapter merges discovery and catalog
**Then** its state is `unknown` and its marker is `[?]`
**And** it is switchable.

### AC-11: A switched-off catalog item is off, not stale
**Given** a catalog item that discovery does not report and that the user configuration switches off
**When** the adapter merges discovery and catalog
**Then** its state is `off` with the user configuration as its state source
**And** it is not marked as an unknown item.

### AC-12: A cli item in the catalog but not loaded is inactive
**Given** a catalog item with surface `cli` that discovery does not report and that no configuration switches off
**When** the adapter merges discovery and catalog
**Then** its state is `inactive` and its marker is `[.]`.

### AC-13: A discovered item not in the catalog is shown without a summary
**Given** discovery reports a tool the catalog does not have
**When** the adapter merges discovery and catalog
**Then** the tool is listed with its live size
**And** its summary is empty.

### AC-14: A catalog older than the engine says so and keeps desktop sizes versioned
**Given** a catalog verified on engine version `2.1.332` and a running engine `2.1.400`
**And** a desktop-only catalog item with a reference size of 12400 measured on `2.1.332`
**When** the screen opens
**Then** catalog rows show "checked on 2.1.332"
**And** the desktop-only item shows its size with "(2.1.332)"
**And** it is still switchable.

### AC-15: A catalog entry with a home-folder path fails the tests
**Given** a catalog entry whose summary contains a home-folder path
**When** `npm test` runs
**Then** the catalog test fails and names the entry and the path.

### AC-16: A catalog entry without a surface fails the tests
**Given** a catalog entry with no surface
**When** `npm test` runs
**Then** the catalog test fails and names the entry and the missing field.

### AC-17: Settings are a separate section above the context items
**Given** a fake adapter with two settings and three tools
**When** the interactive screen opens
**Then** both settings are above a separating rule
**And** no setting appears among the context items.

### AC-18: Built-in tools are sorted by size under the engine's category total
**Given** built-in tools measured by difference at 12000, 800 and 600 tokens, and an engine-reported built-in tool category total of 13300
**When** the screen opens
**Then** the tools appear in the order 12000, 800, 600
**And** the group total shows 13300.

### AC-19: MCP tools fold under their server with a summed live total
**Given** an MCP server with two tools reported live at 300 and 200 tokens, and no category total for that server
**When** the screen opens
**Then** the two tools are folded under their server
**And** the server shows 500.

### AC-20: A deferred size is shown apart and not counted
**Given** a tool with 800 tokens in the base and 200 deferred tokens, and a live base total of 48800
**When** the screen opens
**Then** the tool's row shows 800 and, apart, 200 deferred
**And** the base total stays 48800.

### AC-21: The cursor on a setting shows its explanation and page
**Given** the screen is open
**When** the cursor moves onto a setting
**Then** the line under the list shows the setting's summary, its effect and its reference page path.

### AC-22: Space turns a live item off and the footer shows the new total
**Given** a switchable live tool of 800 tokens that is on, and a live base total of 48800
**When** the developer presses space on it
**Then** its row shows `[ ]` and a change mark
**And** the footer shows 48800 now and 48000 after the change.

### AC-23: Space on an inactive item makes it a pending off
**Given** a switchable item in state `inactive`
**When** the developer presses space on it
**Then** its row shows `[ ]` and a change mark.

### AC-24: Space on a pending row returns it to its read state
**Given** a tool that was on and is now a pending off
**When** the developer presses space on it again
**Then** its row shows `[x]` with no change mark.

### AC-25: A desktop-only saving is shown apart from the live total
**Given** a live base total of 48800 and a desktop-only item with a reference size of 12400
**When** the developer presses space on the desktop-only item
**Then** the footer still shows 48800 now and 48800 after the change
**And** shows a separate desktop-only saving of about 12400
**And** the line under the list says the change has no effect on CLI sessions.

### AC-26: Saving a file edit writes only the changed key, backed up outside the project
**Given** a configuration file with five keys in a known order and one pending toggle planned as a file edit
**When** the developer presses enter and confirms
**Then** a backup of the original file exists in faber-cache's host-local data folder, and no new file exists next to the configuration file
**And** the new file differs from the original only in the key the plan named
**And** the other keys keep their values and order.

### AC-27: A project-scope save adds only the switch entry
**Given** a project configuration file and one pending toggle in project scope
**When** the developer saves
**Then** the only difference in the project folder is the switch entry in that file
**And** no backup, size record or other file is created in the project folder.

### AC-28: An engine command step shows the command and backs up its target
**Given** a pending toggle the adapter plans as an engine command known to change one file
**When** the developer presses enter and confirms
**Then** the plan shown before confirming had the exact command line and the file it changes
**And** a backup of that file exists from before the command ran.

### AC-29: A failed engine command restores the backup
**Given** a plan of two engine command steps
**When** the first command exits with an error
**Then** its target file is restored from the backup
**And** the second command is not run
**And** the command's error is shown.

### AC-30: A file changed since it was read is not overwritten
**Given** the screen read the configuration file, and another process then changed it
**When** the developer saves
**Then** the save is refused with a line naming the file
**And** the screen reloads the file's current state
**And** the other process's change is still in the file.

### AC-31: Turning an item on is refused while another scope switches it off
**Given** an item switched off in both the user and the local configuration
**When** the developer, in project scope, turns it on and saves
**Then** the save is refused
**And** the message names both the user and the local configuration files.

### AC-32: Turning an item off is refused when a higher scope turns it on
**Given** a plugin turned on in the project configuration
**When** the developer, in user scope, turns it off and saves
**Then** the save is refused
**And** the message names the project configuration file.

### AC-33: After saving, verify reports each change and the totals
**Given** a pending change that turns one live tool off
**When** the developer saves
**Then** discovery runs again
**And** the screen shows, for that tool, "now off" and the base total before and after
**And** a note that the change applies to sessions started from now on.

### AC-34: A desktop-only change is reported as not verifiable from the CLI
**Given** a pending change that turns a desktop-only item off
**When** the developer saves
**Then** verify reports that item as "written, not verifiable from the CLI".

### AC-35: A not-switchable item cannot be toggled and says why
**Given** an item that is not switchable, with reason "no verified switch"
**When** the developer presses space on it
**Then** its state does not change
**And** the line under the list shows the reason.

### AC-36: A setting with no reference page fails the tests
**Given** a setting entry in the catalog whose reference page does not exist
**When** `npm test` runs
**Then** the catalog test fails and names the entry.

### AC-37: On a shared-cache engine the plan warns about cache and warm bases
**Given** an adapter whose capabilities say sessions share a prompt cache and warm bases exist, and a pending change
**When** the developer presses enter
**Then** the plan says the next session writes its base to cache once
**And** that default-prompt warm bases of the same engine rebuild on their next use.

### AC-38: On an engine without a shared cache the plan makes no cache statement
**Given** an adapter whose capabilities say sessions do not share a prompt cache, and a pending change
**When** the developer presses enter
**Then** the plan says nothing about cache writes or warm bases.

### AC-39: An invalid configuration file is shown read-only
**Given** the project configuration file is not valid
**When** the screen opens in project scope
**Then** the header shows the parse error and the file path
**And** no save to that file is offered.

### AC-40: A discovery time-out exits without writing
**Given** a fake adapter whose discovery does not finish within the time-out
**When** the command runs
**Then** it exits with a non-zero code, the time-out and the command that was run
**And** nothing is written.

### AC-41: A switched-off name known to nothing is shown as unknown
**Given** the configuration switches off a name that neither discovery nor the catalog knows
**When** the adapter merges discovery and catalog
**Then** the name is listed as `off` with the note "unknown item".

### AC-42: Without a terminal the command behaves as `--list`
**Given** stdout is a pipe
**When** the command runs without `--list`
**Then** the output equals the `--list` output.

### AC-43: A catalog-only always-loaded item shows `on`, never `inactive`
**Given** a catalog entry for a CLI tool marked as always loaded and without a switch, which discovery does not report
**When** the adapter merges discovery and catalog
**Then** the tool appears as `on` with its source naming the catalog and verified version, shows marker `[-]`, and is not marked `inactive`.

### AC-44: `--live-tools` on an engine without a live probe exits with a plain line
**Given** an adapter that does not support live tool probing (such as Claude Code)
**When** the command runs with `--live-tools`
**Then** it exits with a non-zero code
**And** prints one line saying live tool probing is not supported for that engine.

### AC-45: `--timeout` applies to a fake adapter's engine CLI call
**Given** a fake adapter whose engine CLI call waits longer than 1 second
**When** the command runs with `--timeout 1`
**Then** the call is aborted after 1 second and exits non-zero naming the timeout and the command that ran.
