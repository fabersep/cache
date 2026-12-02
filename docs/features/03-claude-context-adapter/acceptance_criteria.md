---
id: feature.claude-context-adapter.acceptance_criteria
type: acceptance_criteria
feature: claude-context-adapter
status: approved
last_updated: 2026-12-02
---

# Claude Code Context Adapter — Acceptance Criteria (BDD)

> **Purpose:** the testable contract for [prd.md](prd.md). Tests run against recorded `stream-json` output from Claude Code and a fixture catalog unless a scenario says "manual measurement" (a real `claude` run on a named version, recorded under `docs/research/`).

---

## 1. Scenario Coverage & Traceability Matrix

| Scenario ID | Requirement | Group | Summary | Status |
| :--- | :--- | :--- | :--- | :--- |
| `AC-01` | `FR-01` | Happy Path | A recorded `/context` run gives every live item with its size | `Draft` |
| `AC-02` | `FR-01` | Error Handling | A discovery run that cost anything stops the command | `Draft` |
| `AC-03` | `FR-01`, `FR-04` | Happy Path | A denied tool is off and lists every file that denies it | `Draft` |
| `AC-04` | `FR-02` | Happy Path | A desktop-only tool comes from the catalog with its badge and versioned size | `Draft` |
| `AC-05` | `FR-02` | Edge Case | A deny rule for a desktop-only catalog tool is not an unknown item | `Draft` |
| `AC-06` | `FR-03` | Happy Path | Turning a built-in tool off adds one deny entry | `Draft` |
| `AC-07` | `FR-03` | Happy Path | Turning it on removes the entry and adds no allow rule | `Draft` |
| `AC-08` | `FR-03` | Edge Case | Built-in plugins and skills are not switchable | `Draft` |
| `AC-09` | `FR-04` | Error Handling | A deny in the user file blocks turning the tool on in project scope | `Draft` |
| `AC-10` | `FR-05` | Happy Path | `excludeDynamicSystemPromptSections` is in the settings section with its page | `Draft` |
| `AC-11` | `FR-06` | Happy Path | A CLI tool is sized by both category drops and kept per version | `Draft` |
| `AC-12` | `FR-03` | Happy Path | A switch kind is verified on a real run before it is switchable (manual measurement) | `Draft` |
| `AC-13` | `FR-06` | Edge Case | A new Claude Code version drops stored sizes | `Draft` |
| `AC-14` | `FR-06` | Edge Case | A desktop-only tool is never measured by a CLI run | `Draft` |
| `AC-15` | `FR-08` | Happy Path | Verify sees a denied CLI tool leave the live list | `Draft` |
| `AC-16` | Edge cases | Edge Case | A connecting MCP server is marked and the total flagged | `Draft` |
| `AC-17` | Edge cases | Edge Case | A deny rule known to nothing is shown as an unknown item | `Draft` |
| `AC-18` | `FR-06` | Happy Path | The size method is verified on a real run before it is used (manual measurement) | `Draft` |
| `AC-19` | `FR-04` | Error Handling | A plugin switch in a lower scope than the deciding one is refused | `Draft` |
| `AC-20` | `FR-07` | Happy Path | The adapter reports a shared cache, its scopes and its labels | `Draft` |

---

## 2. Scenarios

### AC-01: A recorded `/context` run gives every live item with its size
**Given** a recorded discovery output with an init message and a context usage object
**When** the adapter parses it
**Then** every tool, MCP server, plugin, skill and agent named in the init message is an item
**And** every MCP tool, skill and memory file has the size from the context usage object, with tokens source `measured-live`
**And** the base total equals the sum of the used categories, deferred ones excluded.

### AC-02: A discovery run that cost anything stops the command
**Given** a recorded output whose result reports a cost above 0
**When** the adapter parses it
**Then** it stops with an error naming the cost and the Claude Code version
**And** nothing is written.

### AC-03: A denied tool is off and lists every file that denies it
**Given** the user and the local settings files both deny ToolA, and ToolA is not in the live tool list
**When** the adapter discovers
**Then** ToolA is `off`
**And** its state source names both files.

### AC-04: A desktop-only tool comes from the catalog with its badge and versioned size
**Given** a catalog entry for `Artifact` with surface `desktop` and a reference size of 12400 measured on `2.1.332`, and a running Claude Code `2.1.332`
**When** the adapter discovers and the live list has no `Artifact`
**Then** `Artifact (desktop only)` is listed with about 12400 tokens and tokens source `catalog-measured`
**And** its line under the list says turning it off has no effect on CLI sessions.

### AC-05: A deny rule for a desktop-only catalog tool is not an unknown item
**Given** the user settings file denies `Artifact` and the catalog has it with surface `desktop`
**When** the adapter discovers and the live list has no `Artifact`
**Then** `Artifact (desktop only)` is `off` with the user settings file as its state source
**And** it is not marked as an unknown item.

### AC-06: Turning a built-in tool off adds one deny entry
**Given** a user settings file whose deny list holds ToolA
**When** the developer turns ToolB off and saves in user scope
**Then** the deny list holds ToolA and ToolB
**And** no other key changed.

### AC-07: Turning it on removes the entry and adds no allow rule
**Given** a user settings file whose deny list holds ToolA and ToolB
**When** the developer turns ToolB on and saves in user scope
**Then** the deny list holds only ToolA
**And** the allow list is unchanged.

### AC-08: Built-in plugins and skills are not switchable
**Given** a plugin whose path is `builtin`, and any skill
**When** the adapter discovers
**Then** neither can be switched, with reasons "built into the engine" and "no verified switch".

### AC-09: A deny in the user file blocks turning the tool on in project scope
**Given** ToolB is denied in the user settings file
**When** the developer, in project scope, turns ToolB on
**Then** the save is refused
**And** the message names the user settings file.

### AC-10: `excludeDynamicSystemPromptSections` is in the settings section with its page
**Given** a user settings file without `excludeDynamicSystemPromptSections`
**When** the adapter discovers
**Then** the settings section has `excludeDynamicSystemPromptSections` with its state from the settings files, or off by default
**And** its reference page `docs/reference/claude-code/exclude-dynamic-system-prompt-sections.md` exists.

### AC-11: A CLI tool is sized by both category drops and kept per version
**Given** research `R-01` has passed
**And** on `2.1.332` a base discovery reports system tools 13300 and deferred system tools 20200
**And** a discovery without ToolB reports system tools 12500 and deferred system tools 20000
**When** ToolB is measured
**Then** ToolB's size is 800 in the base and 200 deferred, with tokens source `measured-diff` and version `2.1.332`
**And** a second discovery on `2.1.332` reuses these figures without measuring again.

### AC-12: A switch kind is verified on a real run before it is switchable (manual measurement)
**Given** a real Claude Code installation of a named version and a kind marked "no verified switch"
**When** one item of that kind is switched off through its mapping and discovery runs again
**Then** the item is gone from the live lists and its category total dropped
**And** the run is recorded under `docs/research/` with the version
**And** only then is that kind marked switchable.

### AC-13: A new Claude Code version drops stored sizes
**Given** stored sizes measured on `2.1.332`
**When** discovery reports version `2.1.340`
**Then** the measured built-in tool sizes show as unknown until measured again.

### AC-14: A desktop-only tool is never measured by a CLI run
**Given** a catalog tool with surface `desktop`
**When** the developer measures all unknown sizes
**Then** no measuring run is made for that tool
**And** it keeps its catalog size or stays unknown.

### AC-15: Verify sees a denied CLI tool leave the live list
**Given** a save that turned the CLI-visible ToolB off
**When** verify runs a new discovery in which ToolB is absent and system tools dropped by 800
**Then** the result says ToolB is now off and the base total fell by 800.

### AC-16: A connecting MCP server is marked and the total flagged
**Given** an MCP server that is still connecting
**When** the adapter discovers
**Then** its row says "connecting"
**And** the base total is marked as possibly low.

### AC-17: A deny rule known to nothing is shown as an unknown item
**Given** the deny list holds OldTool, which neither discovery nor the catalog knows
**When** the adapter discovers
**Then** OldTool is listed as `off` with the note "unknown item".

### AC-18: The size method is verified on a real run before it is used (manual measurement)
**Given** a real Claude Code installation of a named version and research `R-01` open
**When** one tool is removed once with `--disallowedTools` and once with a deny rule, and discovery runs after each
**Then** both runs show the same drop in system tools and deferred system tools
**And** the runs are recorded under `docs/research/` with the version
**And** only then does `--measure` use the method.

### AC-19: A plugin switch in a lower scope than the deciding one is refused
**Given** a plugin enabled in the project settings file
**When** the developer, in user scope, turns it off and saves
**Then** the save is refused
**And** the message names the project settings file.

### AC-20: The adapter reports a shared cache, its scopes and its labels
**Given** the Claude Code adapter
**When** its capabilities are read
**Then** they say sessions share a prompt cache and warm bases exist
**And** list the user, project and local scopes
**And** give the labels "(desktop only)" and "(CLI only)".
