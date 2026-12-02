---
id: feature.agy-context-adapter.acceptance_criteria
type: acceptance_criteria
feature: agy-context-adapter
status: approved
last_updated: 2026-12-02
---

# Antigravity Context Adapter — Acceptance Criteria (BDD)

> **Purpose:** the testable contract for [prd.md](prd.md). Tests run against recorded `agy` output and fixture folders unless a scenario says "manual measurement" (a real `agy` run on a named version, recorded under `docs/research/`).
>
> **Fixture hygiene:** recorded fixtures must never contain personal data or real machine values (no real conversation IDs, working-directory paths, home paths, or user emails).

---

## 1. Scenario Coverage & Traceability Matrix

| Scenario ID | Requirement | Group | Summary | Status |
| :--- | :--- | :--- | :--- | :--- |
| `AC-01` | `FR-01` | Happy Path | Research gates `R-01`–`R-04` and `R-05b` are recorded with version and zero cost (manual measurement; measured on `agy 1.5.22`) | `Draft` |
| `AC-02` | `FR-02` | Happy Path | Discovery always reads both user and project MCP files and names each server's source file | `Draft` |
| `AC-03` | `FR-02` | Happy Path | The global instruction file is shown with an estimated size | `Draft` |
| `AC-04` | `FR-02` | Happy Path | Built-in skills are shown read-only with estimated or unknown sizes | `Draft` |
| `AC-05` | `FR-02` | Edge Case | The base total says it is an estimate and names every omitted kind | `Draft` |
| `AC-06` | `FR-03` | Happy Path | Turning an MCP server off backs up the file and adds `"disabled": true` without disturbing other keys | `Draft` |
| `AC-06b` | `FR-03` | Happy Path | Turning a disabled MCP server back on deletes the `"disabled"` key completely | `Draft` |
| `AC-07` | `FR-03` | Edge Case | A built-in skill cannot be switched and says why | `Draft` |
| `AC-08` | `FR-05` | Happy Path | Verify re-runs default discovery without a live probe and reports confirmed state plus before/after totals | `Draft` |
| `AC-08b` | `FR-05` | Edge Case | Verify reports "written, not confirmed" when `agy mcp list` disagrees with `mcp_config.json` | `Draft` |
| `AC-08c` | `FR-05` | Edge Case | Verify reports "written, not confirmed" when `agy plugin list --json` disagrees with `config.json` | `Draft` |
| `AC-09` | `FR-02` | Happy Path | Default `--list` starts no live probe; catalog always-loaded CLI tools show `on`, `[-]`, and `(CLI only)` | `Draft` |
| `AC-10` | Edge cases | Error Handling | Invalid JSON or JSONC in `mcp_config.json` or `config.json` is read-only and blocks saving | `Draft` |
| `AC-11` | Edge cases | Error Handling | A missing `agy` exits without writing | `Draft` |
| `AC-12` | `FR-03` | Edge Case | The global instruction file cannot be switched and says why | `Draft` |
| `AC-13` | `FR-02` | Happy Path | Built-in plugins are shown read-only | `Draft` |
| `AC-14` | `FR-02` | Happy Path | An IDE-only built-in catalog item shows `(IDE only)`, state unknown, and marker `[-]` with reason "built into the engine" | `Draft` |
| `AC-15` | `FR-03` | Error Handling | An unsupported scope (`local`) is refused | `Draft` |
| `AC-16` | `FR-04` | Happy Path | The plan makes no cache statement | `Draft` |
| `AC-17` | `FR-02`, `FR-03`, `FR-05` | Happy Path | User plugin toggles via `config.json` using folder basename when name differs from folder and `plugins` key is missing | `Draft` |
| `AC-18` | `FR-02`, `FR-03`, `FR-05` | Happy Path | Project-scope MCP server is read, toggled, and verified in `.agents/mcp_config.json` | `Draft` |
| `AC-19` | `FR-02` | Edge Case | A lazy MCP tool counts its name-line formula in base tokens and its schema in deferred tokens | `Draft` |
| `AC-19b` | `FR-02` | Edge Case | An eager MCP tool and server `instructions.md` count in base tokens | `Draft` |
| `AC-19c` | `FR-02` | Edge Case | A disabled MCP server keeps its lazy/eager token split on the row with state `off` and contributes 0 to base total | `Draft` |
| `AC-20` | `FR-02` | Edge Case | Orphan MCP schema cache folders are ignored; CLI cache is preferred over App cache | `Draft` |
| `AC-21` | `FR-02`, `FR-03` | Edge Case | An MCP server name present in both user and project files is locked read-only and names both files | `Draft` |
| `AC-21b` | `FR-03` | Edge Case | An MCP server defined only in the other scope's file is locked read-only and names the defining file and scope | `Draft` |
| `AC-22` | `FR-03` | Edge Case | In project scope, user-installed plugins are shown read-only | `Draft` |
| `AC-23` | `FR-02` | Happy Path | Opt-in `--live-tools` marks live CLI tools `on` and any omitted catalog tool `[.]` (`inactive`) | `Draft` |
| `AC-23b` | `FR-02` | Happy Path | Opt-in `--live-tools` deletes only the empty conversation record created by that probe | `Draft` |
| `AC-24` | Edge cases | Error Handling | Opt-in `--live-tools` timeout kills the whole process group leaving no orphan child | `Draft` |
| `AC-24b` | Edge cases | Error Handling | Opt-in `--live-tools` aborts on `Authentication required`, kills the process group, and reports not logged in | `Draft` |
| `AC-25` | Edge cases | Error Handling | A configuration file changed between read and save is not overwritten | `Draft` |
| `AC-26` | `FR-04` | Error Handling | `--measure` on Antigravity exits non-zero with one plain line | `Draft` |
| `AC-27` | `FR-02` | Happy Path | Discovery reads the Antigravity version from `agy --version` and shows it in the output | `Draft` |
| `AC-28` | `FR-02` | Edge Case | When a newer `agy` version runs, catalog rows show `checked on 1.5.22` | `Draft` |
| `AC-29` | `FR-02` | Happy Path | Plugin-bundled skills/MCP servers and user-installed skills appear read-only with estimated sizes | `Draft` |

---

## 2. Scenarios

### AC-01: Research gates `R-01`–`R-04` and `R-05b` are recorded with version and zero cost (manual measurement)
**Given** a real `agy` installation (`agy 1.5.22`) and research gates `R-01`–`R-04` and `R-05b`
**When** each gate's question is checked without a paid model run
**Then** its answer, the commands run, their zero cost, and any local state side effects are recorded under `docs/research/2026-12-02-agy-context-surface.md` with the version
**And** `prd.md` reflects those answers before any adapter code is merged.

### AC-02: Discovery always reads both user and project MCP files and names each server's source file
**Given** a user MCP config with one enabled server and one disabled server, and a workspace `.agents/mcp_config.json` with one enabled project server
**When** the adapter discovers in project scope
**Then** all three servers are listed as MCP servers with surface `both`
**And** each server's source line names the config file it came from.

### AC-03: The global instruction file is shown with an estimated size
**Given** a global instruction file (`~/.gemini/GEMINI.md`) of 4000 characters
**When** the adapter discovers
**Then** it is a memory-file item of about 1000 tokens marked as estimated
**And** it is not switchable.

### AC-04: Built-in skills are shown read-only with estimated or unknown sizes
**Given** two built-in skill folders, one with a readable `SKILL.md` frontmatter description of 400 characters and one with none
**When** the adapter discovers
**Then** the first skill shows about 100 estimated tokens
**And** the second shows an unknown size
**And** neither can be switched.

### AC-05: The base total says it is an estimate and names every omitted kind
**Given** a fixture user MCP config and a global instruction file
**When** the screen opens
**Then** the footer marks the base total as an estimate
**And** explicitly names the omitted kinds (system prompt, built-in tool schemas, plugin-bundled rules, and workspace rules/instructions).

### AC-06: Turning an MCP server off backs up the file and adds `"disabled": true` without disturbing other keys
**Given** an enabled MCP server in `~/.gemini/config/mcp_config.json` with two other keys in known order
**When** the developer turns it off and confirms
**Then** a backup is written outside the project
**And** `"disabled": true` is added in place while other keys keep their order, values, and formatting.

### AC-06b: Turning a disabled MCP server back on deletes the `"disabled"` key completely
**Given** a disabled MCP server (`"disabled": true`) in `~/.gemini/config/mcp_config.json`
**When** the developer turns it on and confirms
**Then** the `"disabled"` key is removed completely from that server entry rather than set to `false`.

### AC-07: A built-in skill cannot be switched and says why
**Given** a built-in skill
**When** the developer presses space on it
**Then** its state does not change
**And** the line under the list says "no verified switch".

### AC-08: Verify re-runs default discovery without a live probe and reports confirmed state plus before/after totals
**Given** a save that disabled one user-scope MCP server
**When** verify runs
**Then** default discovery runs again without starting a `stream-json` probe
**And** the result reports the server is now `off` for future CLI, App, and IDE sessions along with the estimated base total before and after.

### AC-08b: Verify reports "written, not confirmed" when `agy mcp list` disagrees with `mcp_config.json`
**Given** a save that disabled a user-scope MCP server in `~/.gemini/config/mcp_config.json`, while a fake `agy mcp list` still reports the server as enabled
**When** verify runs
**Then** verify reports that server as "written, not confirmed".

### AC-08c: Verify reports "written, not confirmed" when `agy plugin list --json` disagrees with `config.json`
**Given** a save that disabled a user plugin in `~/.gemini/config/config.json`, while a fake `agy plugin list --json` still reports the plugin as enabled
**When** verify runs
**Then** verify reports that plugin as "written, not confirmed".

### AC-09: Default `--list` starts no live probe; catalog always-loaded CLI tools show `on`, `[-]`, and `(CLI only)`
**Given** the shipped Antigravity catalog with a CLI built-in tool marked as always loaded and without a switch
**When** the command runs with `--engine agy --list` (without `--live-tools`)
**Then** no `agy` `stream-json` process is started
**And** the CLI built-in tool appears with marker `[-]`, state `on`, and name ending with "(CLI only)", never `[.]`.

### AC-10: Invalid JSON or JSONC in `mcp_config.json` or `config.json` is read-only and blocks saving
**Given** a fixture `mcp_config.json` containing comments (JSONC) or broken JSON syntax
**When** the adapter discovers and the developer attempts to save
**Then** the parse error and file path are shown
**And** nothing is written to the file.

### AC-11: A missing `agy` exits without writing
**Given** `agy` is not on the path
**When** the command runs with `--engine agy`
**Then** it exits non-zero with "Antigravity CLI not found"
**And** nothing is written.

### AC-12: The global instruction file cannot be switched and says why
**Given** a global instruction file (`~/.gemini/GEMINI.md`)
**When** the developer presses space on it
**Then** its state does not change
**And** the line under the list says "shown for its size only".

### AC-13: Built-in plugins are shown read-only
**Given** a fixture folder with one built-in plugin under `builtin/plugins/`
**When** the adapter discovers
**Then** the plugin appears as a plugin item
**And** it cannot be switched, with reason "no verified switch".

### AC-14: An IDE-only built-in catalog item shows `(IDE only)`, state unknown, and marker `[-]` with reason "built into the engine"
**Given** a catalog entry for an Antigravity App built-in tool with desktop surface and no switch
**When** the screen opens
**Then** the item's name ends with "(IDE only)", its state is unknown, and it is marked `[-]` with reason "built into the engine".

### AC-15: An unsupported scope (`local`) is refused
**Given** Antigravity supports `user` and `project` scopes only
**When** the command runs with `--engine agy --scope local`
**Then** it exits non-zero with one line saying `local` scope is not supported for Antigravity
**And** nothing is written.

### AC-16: The plan makes no cache statement
**Given** a pending MCP server or plugin toggle for Antigravity
**When** the developer presses enter
**Then** the plan says nothing about cache writes or warm bases.

### AC-17: User plugin toggles via `config.json` using folder basename when name differs from folder and `plugins` key is missing
**Given** `agy plugin list --json` reports an enabled user plugin whose display name differs from its directory basename, and `~/.gemini/config/config.json` has no `plugins` key yet
**When** the developer turns the plugin off in user scope and confirms
**Then** `~/.gemini/config/config.json` is backed up and updated with only the minimal `plugins` entry keyed by the folder basename set to `enabled: false`
**And** verify runs `agy plugin list --json` and reports the plugin is now `off`.

### AC-18: Project-scope MCP server is read, toggled, and verified in `.agents/mcp_config.json`
**Given** a workspace containing `.agents/mcp_config.json` with one enabled MCP server
**When** the developer runs with `--engine agy --scope project`, turns the server off, and confirms
**Then** `.agents/mcp_config.json` is backed up outside the project and updated with `"disabled": true`
**And** verify re-reads `.agents/mcp_config.json` and reports the server is now `off`.

### AC-19: A lazy MCP tool counts its name-line formula in base tokens and its schema in deferred tokens
**Given** an enabled MCP server named `demo` (4 characters) with one lazy tool named `search_docs` (11 characters) whose cached schema file is 2000 characters
**When** the adapter discovers
**Then** the tool shows 4 estimated base tokens (`ceil((4 + 11) / 4)`)
**And** 500 deferred tokens shown apart and excluded from the base total.

### AC-19b: An eager MCP tool and server `instructions.md` count in base tokens
**Given** an enabled MCP server with an `instructions.md` file of 400 characters and one eager tool whose cached schema file is 800 characters
**When** the adapter discovers
**Then** the eager tool adds about 200 estimated tokens and `instructions.md` adds about 100 estimated tokens to the base total.

### AC-19c: A disabled MCP server keeps its lazy/eager token split on the row with state `off` and contributes 0 to base total
**Given** a disabled MCP server named `demo` with one lazy tool named `search_docs` whose cached schema file is 1200 characters
**When** the adapter discovers
**Then** the server row shows state `off` with 4 estimated base tokens and 300 deferred tokens on the row
**And** it contributes 0 to the current base total.

### AC-20: Orphan MCP schema cache folders are ignored; CLI cache is preferred over App cache
**Given** one configured MCP server present in both the CLI cache folder and the App cache folder, plus an unconfigured orphan folder in the CLI cache folder
**When** the adapter discovers
**Then** the configured server reads schemas from the CLI cache folder only and names that folder as its source (not double-counted)
**And** the orphan folder is ignored.

### AC-21: An MCP server name present in both user and project files is locked read-only and names both files
**Given** the same MCP server name is configured in both `~/.gemini/config/mcp_config.json` and `.agents/mcp_config.json`
**When** the adapter discovers
**Then** the server is marked not switchable with reason "no verified switch"
**And** its detail line names both configuration files.

### AC-21b: An MCP server defined only in the other scope's file is locked read-only and names the defining file and scope
**Given** an MCP server defined only in `~/.gemini/config/mcp_config.json`
**When** the command runs with `--engine agy --scope project`
**Then** that server is marked `[-]` with reason "no verified switch"
**And** its detail line names `~/.gemini/config/mcp_config.json` and `--scope user`.

### AC-22: In project scope, user-installed plugins are shown read-only
**Given** an enabled user plugin in `agy plugin list --json`
**When** the command runs with `--engine agy --scope project`
**Then** the plugin is shown as not switchable with reason "no verified switch".

### AC-23: Opt-in `--live-tools` marks live CLI tools `on` and any omitted catalog tool `[.]` (`inactive`)
**Given** a fake `agy` whose live probe reports two built-in CLI tools and omits a third CLI tool that is marked always loaded in the catalog
**When** the command runs with `--engine agy --live-tools --list`
**Then** the two live tools appear as `on` with `(CLI only)`
**And** the omitted catalog tool appears with marker `[.]` and state `inactive`.

### AC-23b: Opt-in `--live-tools` deletes only the empty conversation record created by that probe
**Given** a fixture Antigravity CLI state folder containing one pre-existing conversation database and a fake `agy` probe that creates a new conversation database and brain folder for a synthetic probe ID
**When** the command runs with `--engine agy --live-tools --list`
**Then** the probe's own empty conversation database and brain folder are removed after `init` is read
**And** the pre-existing conversation database remains untouched.

### AC-24: Opt-in `--live-tools` timeout kills the whole process group leaving no orphan child
**Given** a fake `agy` that spawns a long-running child process and hangs past 1 second
**When** the command runs with `--engine agy --live-tools --timeout 1`
**Then** the command exits non-zero naming the timeout and the command that ran
**And** neither the fake `agy` process nor its child process remains running.

### AC-24b: Opt-in `--live-tools` aborts on `Authentication required`, kills the process group, and reports not logged in
**Given** a fake `agy` that spawns a child process, prints `Authentication required`, and waits
**When** the command runs with `--engine agy --live-tools`
**Then** the command exits non-zero with "Antigravity CLI not logged in" before the timeout expires
**And** neither the fake `agy` process nor its child process remains running.

### AC-25: A configuration file changed between read and save is not overwritten
**Given** the screen read `~/.gemini/config/mcp_config.json`, and another process then modified it
**When** the developer saves a pending toggle
**Then** the save is refused with a line naming the file
**And** the external change remains intact.

### AC-26: `--measure` on Antigravity exits non-zero with one plain line
**Given** the Antigravity adapter has no measure step
**When** the command runs with `--engine agy --measure`
**Then** it exits non-zero with one line saying the engine's sizes cannot be measured
**And** nothing is written.

### AC-27: Discovery reads the Antigravity version from `agy --version` and shows it in the output
**Given** a fake `agy` whose `--version` command prints `1.5.22`
**When** the command runs with `--engine agy --list`
**Then** the header reports Antigravity version `1.5.22`.

### AC-28: When a newer `agy` version runs, catalog rows show `checked on 1.5.22`
**Given** a catalog verified on version `1.5.22` and a fake `agy` reporting version `1.6.0`
**When** the command runs with `--engine agy --list`
**Then** catalog rows show `checked on 1.5.22`.

### AC-29: Plugin-bundled skills/MCP servers and user-installed skills appear read-only with estimated sizes
**Given** an enabled user plugin reporting one bundled skill and one bundled MCP server, plus one user skill in `~/.gemini/config/skills/` and one workspace skill in `.agents/skills/` with readable `SKILL.md` descriptions
**When** the adapter discovers
**Then** the bundled skill and bundled MCP server appear read-only grouped under their plugin
**And** the user and workspace skills appear read-only with estimated sizes and reason "no verified switch".
