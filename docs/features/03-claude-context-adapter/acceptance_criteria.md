---
id: feature.claude-context-adapter.acceptance_criteria
type: acceptance_criteria
feature: claude-context-adapter
status: draft
last_updated: 2026-12-02
---

# Claude Code Context Adapter — Acceptance Criteria (BDD)

> **Purpose:** the testable contract for [prd.md](prd.md). Tests run against recorded `stream-json` output from Claude Code unless a scenario says "manual measurement" (a real `claude` run on a named version, recorded under `docs/research/`).

---

## 1. Scenario Coverage & Traceability Matrix

| Scenario ID | Requirement | Group | Summary | Status |
| :--- | :--- | :--- | :--- | :--- |
| `AC-01` | `FR-01` | Happy Path | A recorded `/context` run gives every live item with its size | `Draft` |
| `AC-02` | `FR-01` | Error Handling | A discovery run that cost anything stops the command | `Draft` |
| `AC-03` | `FR-01`, `FR-04` | Happy Path | A denied tool is listed as off with the deciding file | `Draft` |
| `AC-04` | `FR-02` | Happy Path | A built-in tool is sized by difference and kept per version | `Draft` |
| `AC-05` | `FR-02` | Edge Case | A new Claude Code version drops stored sizes | `Draft` |
| `AC-06` | `FR-03` | Happy Path | Turning a built-in tool off adds one deny entry | `Draft` |
| `AC-07` | `FR-03` | Happy Path | Turning it on removes the entry and adds no allow rule | `Draft` |
| `AC-08` | `FR-03` | Edge Case | Built-in plugins and skills are not switchable | `Draft` |
| `AC-09` | `FR-04` | Error Handling | A deny in the local file blocks a project-scope toggle | `Draft` |
| `AC-10` | `FR-05` | Happy Path | `excludeDynamicSystemPromptSections` is in the settings section with its page | `Draft` |
| `AC-11` | `FR-06` | Happy Path | Verify sees a denied tool leave the live list | `Draft` |
| `AC-12` | `FR-03` | Happy Path | Each switch kind is verified on a real run before it is switchable (manual measurement) | `Draft` |
| `AC-13` | Edge cases | Edge Case | A connecting MCP server is marked and the total flagged | `Draft` |
| `AC-14` | Edge cases | Edge Case | A deny rule for an unknown tool is shown as stale | `Draft` |

---

## 2. Scenarios

### AC-01: A recorded `/context` run gives every live item with its size
**Given** a recorded `stream-json` output with an `init` message and a `context_usage` object
**When** the adapter parses it
**Then** every name in `init.tools`, `init.mcp_servers`, `init.plugins`, `init.skills` and `init.agents` is an item
**And** every MCP tool, skill and memory file has the tokens from `context_usage` with `tokensSource: measured-live`
**And** the base total equals the sum of the `used` categories, deferred ones excluded.

### AC-02: A discovery run that cost anything stops the command
**Given** a recorded output whose `result` has `total_cost_usd` above 0
**When** the adapter parses it
**Then** it stops with an error naming the cost and the Claude Code version
**And** nothing is written.

### AC-03: A denied tool is listed as off with the deciding file
**Given** the user settings file has `permissions.deny: ["ToolA"]` and `ToolA` is not in `init.tools`
**When** the adapter discovers
**Then** `ToolA` is an item with `state: off` and `stateSource` naming the user settings file and `permissions.deny`.

### AC-04: A built-in tool is sized by difference and kept per version
**Given** a base run with `System tools` 13300 and a run with `--disallowedTools ToolB` with `System tools` 12500, both on version `2.1.332`
**When** `--measure` runs
**Then** `ToolB` has 800 tokens with `tokensSource: measured-diff` and version `2.1.332`
**And** a second discovery on `2.1.332` reuses the 800 without running again.

### AC-05: A new Claude Code version drops stored sizes
**Given** stored sizes for `2.1.332`
**When** discovery reports version `2.1.340`
**Then** the built-in tool sizes show as unknown until measured again.

### AC-06: Turning a built-in tool off adds one deny entry
**Given** a user settings file with `permissions.deny: ["ToolA"]`
**When** the developer turns `ToolB` off and saves in user scope
**Then** the file's `permissions.deny` is `["ToolA", "ToolB"]`
**And** no other key changed.

### AC-07: Turning it on removes the entry and adds no allow rule
**Given** `permissions.deny: ["ToolA", "ToolB"]`
**When** the developer turns `ToolB` on and saves
**Then** `permissions.deny` is `["ToolA"]`
**And** `permissions.allow` is unchanged.

### AC-08: Built-in plugins and skills are not switchable
**Given** an `init.plugins` entry with path `builtin` and any skill
**Then** both have `switchable: no`, with reasons `built into the engine` and `no verified switch`.

### AC-09: A deny in the local file blocks a project-scope toggle
**Given** `ToolB` is denied in the local settings file
**When** the developer, in project scope, turns `ToolB` on
**Then** the save is refused and names the local settings file.

### AC-10: `excludeDynamicSystemPromptSections` is in the settings section with its page
**Given** any discovery
**Then** the settings section has `excludeDynamicSystemPromptSections` with its state from the files (or `default` off)
**And** its `docs` path is `docs/reference/claude-code/exclude-dynamic-system-prompt-sections.md` and the file exists.

### AC-11: Verify sees a denied tool leave the live list
**Given** a save that turned `ToolB` off
**When** verify runs a new discovery (recorded) where `ToolB` is absent and `System tools` dropped by 800
**Then** the result says `ToolB` is now off and the base total fell by 800.

### AC-12: Each switch kind is verified on a real run before it is switchable (manual measurement)
**Given** a real Claude Code installation of a named version
**When** one item of a kind is switched off through its mapping (`FR-03`) and discovery runs again
**Then** the item is gone from the live lists and its category total dropped
**And** the run is recorded under `docs/research/` with the version
**And** only then is that kind marked switchable.

### AC-13: A connecting MCP server is marked and the total flagged
**Given** `init.mcp_servers` has a server with status `pending`
**Then** its row says `connecting`
**And** the base total is marked as possibly low.

### AC-14: A deny rule for an unknown tool is shown as stale
**Given** `permissions.deny` has `OldTool`, which no discovery run has seen
**Then** `OldTool` is listed as `off` with the note `unknown tool`.
