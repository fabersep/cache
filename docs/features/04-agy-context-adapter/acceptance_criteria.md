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
| `AC-01` | `FR-01` | Happy Path | Research gates `R-01`–`R-04` are recorded with the `agy` version and zero cost (manual measurement) | `Verified` (`agy 1.5.22`) |
| `AC-02` | `FR-02` | Happy Path | MCP servers are listed with their enabled state from user config | `Draft` |
| `AC-03` | `FR-02` | Happy Path | The global instruction file is shown with an estimated size | `Draft` |
| `AC-04` | `FR-02` | Happy Path | Built-in skills are shown read-only with estimated or unknown sizes | `Draft` |
| `AC-05` | `FR-02` | Edge Case | The base total says it is an estimate and what it leaves out | `Draft` |
| `AC-06` | `FR-03` | Happy Path | Turning an MCP server off plans and writes `disabled: true` to `mcp_config.json` with a backup | `Draft` |
| `AC-07` | `FR-03` | Edge Case | A built-in skill cannot be switched and says why | `Draft` |
| `AC-08` | `FR-05` | Happy Path | Verify re-reads the MCP list and reports the new shared state | `Draft` |
| `AC-09` | `FR-02` | Happy Path | Built-in CLI tools are discovered at zero cost from `stream-json` `init` and shown read-only | `Draft` |
| `AC-10` | Edge cases | Error Handling | Invalid JSON in `mcp_config.json` or `config.json` blocks saving without corrupting the file | `Draft` |
| `AC-11` | Edge cases | Error Handling | A missing `agy` exits without writing | `Draft` |
| `AC-12` | `FR-03` | Edge Case | The global instruction file cannot be switched and says why | `Draft` |
| `AC-13` | `FR-02` | Happy Path | Built-in plugins are shown read-only | `Draft` |
| `AC-14` | `FR-02` | Happy Path | An IDE-only catalog item is shown with its badge | `Draft` |
| `AC-15` | `FR-03` | Error Handling | An unsupported scope (`local`) is refused | `Draft` |
| `AC-16` | `FR-04` | Happy Path | The plan makes no cache statement | `Draft` |
| `AC-17` | `FR-02`, `FR-03`, `FR-05` | Happy Path | An installed user plugin is toggled via `config.json` and verified with `agy plugin list --json` | `Draft` |
| `AC-18` | `FR-02`, `FR-03`, `FR-05` | Happy Path | A project-scope MCP server is read, toggled and verified in `<workspace>/.agents/mcp_config.json` | `Draft` |

---

## 2. Scenarios

### AC-01: Research gates `R-01`–`R-04` are recorded with the `agy` version and zero cost (manual measurement)
**Given** a real `agy` installation (`agy 1.5.22`) and open research gates `R-01`–`R-04`
**When** each gate's question is checked without a paid model run
**Then** its answer, the commands run and their zero cost are recorded under `docs/research/2026-12-02-agy-context-surface.md` with the version
**And** `prd.md` reflects those answers before any adapter code is merged.

### AC-02: MCP servers are listed with their enabled state from user config
**Given** `~/.gemini/config/mcp_config.json` with one enabled server and one server with `"disabled": true`
**When** the adapter discovers in `user` scope
**Then** both servers are items of kind `mcp-server` with `surface: both`
**And** one is `on` and the other is `off`, with `~/.gemini/config/mcp_config.json` as their state source.

### AC-03: The global instruction file is shown with an estimated size
**Given** a `~/.gemini/GEMINI.md` file of 4000 characters
**When** the adapter discovers
**Then** it is a `memory-file` item of about 1000 tokens, with `tokensSource: estimated`
**And** it is not switchable.

### AC-04: Built-in skills are shown read-only with estimated or unknown sizes
**Given** two built-in skill folders, one with a readable `SKILL.md` description of 400 characters and one with none
**When** the adapter discovers
**Then** the first skill shows about 100 tokens, `estimated`
**And** the second shows an unknown size
**And** neither can be switched.

### AC-05: The base total says it is an estimate and what it leaves out
**Given** a fixture `mcp_config.json`, a `GEMINI.md` file and a recorded `init` tool list
**When** the screen opens
**Then** the footer marks the base total as an estimate
**And** names the kinds it leaves out (system prompt, built-in tool schemas).

### AC-06: Turning an MCP server off plans and writes `disabled: true` to `mcp_config.json` with a backup
**Given** an enabled MCP server in `~/.gemini/config/mcp_config.json`
**When** the developer turns it off and presses enter
**Then** the plan shows the diff adding `"disabled": true` to `~/.gemini/config/mcp_config.json`
**And** after confirming, the file is backed up, updated in place without disturbing other keys, and the server is `off`.

### AC-07: A built-in skill cannot be switched and says why
**Given** a built-in skill
**When** the developer presses space on it
**Then** its state does not change
**And** the line under the list says "no verified switch".

### AC-08: Verify re-reads the MCP list and reports the new shared state
**Given** a save that disabled one user-scope MCP server
**When** verify runs
**Then** `agy mcp list` and `~/.gemini/config/mcp_config.json` are read again
**And** the result says the server is now `off` for future CLI, App, and IDE sessions.

### AC-09: Built-in CLI tools are discovered at zero cost from `stream-json` `init` and shown read-only
**Given** a recorded `agy --input-format stream-json --output-format stream-json` `init` event listing built-in tools
**When** the adapter discovers
**Then** each tool appears as a `builtin-tool` item with `state: on` and `tokensSource: unknown`
**And** none can be switched, with reason "built into the engine".

### AC-10: Invalid JSON in `mcp_config.json` or `config.json` blocks saving without corrupting the file
**Given** a fixture `mcp_config.json` containing invalid JSON
**When** the adapter discovers and the developer attempts to save
**Then** the parse error is shown
**And** nothing is written to the file.

### AC-11: A missing `agy` exits without writing
**Given** `agy` is not on the path
**When** the command runs with `--engine agy`
**Then** it exits with "Antigravity CLI not found"
**And** nothing is written.

### AC-12: The global instruction file cannot be switched and says why
**Given** a `~/.gemini/GEMINI.md` file
**When** the developer presses space on it
**Then** its state does not change
**And** the line under the list says "shown for its size only".

### AC-13: Built-in plugins are shown read-only
**Given** a fixture folder with one built-in plugin under `builtin/plugins/`
**When** the adapter discovers
**Then** the plugin is an item of kind `plugin`
**And** it cannot be switched, with reason "no verified switch".

### AC-14: An IDE-only catalog item is shown with its badge
**Given** a catalog item with `surface: desktop` for Antigravity
**When** the screen opens
**Then** the item's name ends with "(IDE only)".

### AC-15: An unsupported scope (`local`) is refused
**Given** Antigravity supports `user` and `project` scopes only
**When** the command runs with `--engine agy --scope local`
**Then** it exits with a non-zero code and a line saying `local` scope is not supported for Antigravity
**And** nothing is written.

### AC-16: The plan makes no cache statement
**Given** a pending MCP server or plugin toggle
**When** the developer presses enter
**Then** the plan says nothing about cache writes or warm bases.

### AC-17: An installed user plugin is toggled via `config.json` and verified with `agy plugin list --json`
**Given** an enabled user plugin in `agy plugin list --json` and `~/.gemini/config/config.json`
**When** the developer turns it off in `user` scope and confirms
**Then** `~/.gemini/config/config.json` is backed up and updated with `plugins.<dir>.enabled: false`
**And** verify runs `agy plugin list --json` and reports the plugin is now `off`.

### AC-18: A project-scope MCP server is read, toggled and verified in `<workspace>/.agents/mcp_config.json`
**Given** a workspace containing `.agents/mcp_config.json` with one enabled MCP server
**When** the developer runs with `--engine agy --scope project`, turns the server off, and confirms
**Then** `<workspace>/.agents/mcp_config.json` is backed up and updated with `"disabled": true`
**And** verify re-reads `<workspace>/.agents/mcp_config.json` and reports the server is now `off`.
