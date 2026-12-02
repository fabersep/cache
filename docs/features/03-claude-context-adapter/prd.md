---
id: feature.claude-context-adapter.prd
type: prd
feature: claude-context-adapter
status: approved
last_updated: 2026-12-02
---

# Claude Code Context Adapter — Product Requirements Document (PRD)

> **Purpose:** the Claude Code adapter of [feature 02, Context Control](../02-context-control/prd.md): how it discovers a Claude Code session's base, what its catalog holds (including items only the desktop app adds), how each item kind is switched in Claude Code's settings files, and which settings it lists. Verification: [acceptance_criteria.md](acceptance_criteria.md) (`AC-XX`). Facts: [../../research/2026-12-02-claude-context-discovery.md](../../research/2026-12-02-claude-context-discovery.md).
>
> **Approved by the owner, 2026-12-02,** after a design review with a second model. Research gates `R-01` to `R-03` were measured the same day (research §5). Phase 2 (owner, 2026-12-02): the desktop app's own tools beyond `Artifact` (`R-04`) and a switch for single skills.

---

## 1. Capability Scope Matrix

| Capability | Target Release | Priority | Status |
| :--- | :--- | :--- | :--- |
| **Live discovery** through a zero-cost `/context` run | `v0.3` | `P0` | `Approved` |
| **Catalog** of known Claude Code items, CLI and desktop app | `v0.3` | `P0` | `Approved`; desktop tools beyond `Artifact` in phase 2 |
| **Switches**: built-in tools, MCP servers and tools, plugins (all verified) | `v0.3` | `P0` | `Approved` |
| **Settings list** (`excludeDynamicSystemPromptSections` first) | `v0.3` | `P0` | `Approved` |
| **Built-in tool sizes** measured by difference | `v0.3` | `P1` | `Approved`; `R-01` verified |
| **Skills** shown with sizes, read-only | `v0.3` | `P1` | `Approved`; switch in phase 2 |
| **Import of a desktop session's `/context` output** | later | `P2` | feature 02 `OQ-01` |

---

## 2. Problem Statement & Value

### 2.1 Problem
Claude Code's base on one measured setup was 61K tokens, and one unused built-in tool was 12K of it. Claude Code reports its whole base without a model call, but only as text inside a session, with no way to act on it. The desktop app adds tools of its own that a CLI run never shows. The switches live in several JSON files with a precedence order, deny rules from every file apply together, and app-side switches do not reach them.

### 2.2 Expected Outcome
The adapter reads the live base in one zero-cost run, fills in what the CLI cannot see from its catalog (marked "desktop only"), maps each switchable item to the exact settings key that removes it, and checks after a save that the item really left the base where the CLI can see it.

---

## 3. Explicit Non-Goals

- **NG-01:** no reading of Claude Code's or the desktop app's internal files to find items; discovery uses only the CLI's documented output, the settings files and the catalog.
- **NG-02:** no changes to claude.ai account skills, connectors or desktop app preferences.
- **NG-03:** no changes to managed settings.

---

## 4. Functional Requirements

### FR-01: Live discovery
1. The adapter runs `claude -p "/context" --output-format stream-json --verbose` in the project folder, with a time-out (default 60 s).
2. From the `system`/`init` message it reads `claude_code_version`, `model`, `tools`, `mcp_servers` (name, status, source), `plugins` (name, path, source, version), `skills` and `agents`.
3. From the `context_usage` object it reads `total_tokens`, `categories`, `mcp_tools`, `skills`, `memory_files` and `agents`, with their tokens (`measured-live`).
4. It checks the `result` message: when `total_cost_usd` is not 0 or any token count is not 0, it stops with an error, because discovery must never cost.
5. Items switched off in the settings files are not in the live lists; they come from the settings files and the catalog (feature 02 `FR-03.4`).
6. This run is a CLI session: it shows the CLI surface. Desktop-only items come from the catalog only.

### FR-02: Catalog
1. `src/catalog/claude.json` holds the Claude Code items known to the project, each with surface, summary, switch mapping and `verifiedVersion` (feature 02 `FR-03`).
2. The first catalog holds: the settings of `FR-05`; the built-in tools seen in a CLI run on `2.1.332` (surface `both`); and the tools the desktop app adds to its Code sessions (surface `desktop`): artifact publishing (`Artifact`, reference size about 12K measured on `2.1.332`, research §2), its companion tools, session and view control, computer use and inline widgets, each entered only after a desktop session's `/context` output confirms its name.
3. A deny rule naming an item in the catalog is never reported as an unknown item, even when discovery cannot see it.

### FR-03: Switches
Each kind maps to one settings key. A mapping counts as switchable only after its scenario passes by a manual measurement on a named Claude Code version (`AC-12`); until then the kind is shown with `switchable: no` and reason `no verified switch`.

| Kind | Off means | Verified |
| :--- | :--- | :--- |
| Built-in tool (CLI or desktop) | `permissions.deny` has the tool's name | Yes, `2.1.332`, desktop session (research §2) |
| MCP server | `permissions.deny` has `mcp__<server>` (all its tools); for a project `.mcp.json` server, `disabledMcpjsonServers` has its name | Yes, `2.1.332`, `mcp__<server>` (research §5); `disabledMcpjsonServers` not yet measured |
| MCP tool | `permissions.deny` has `mcp__<server>__<tool>` | Yes, `2.1.332` (research §5) |
| Plugin | `enabledPlugins["<name>@<marketplace>"]` is `false` | Yes, `2.1.332` (research §5) |
| Built-in plugin (path `builtin`) | not switchable: `built into the engine` | — |
| Skill | not switchable: `no verified switch` (feature 02 `OQ-04`) | — |
| Agent, memory file | not switchable in v0.3: `shown for its size only` | — |

Turning an item on removes its key from the chosen scope's file; it never adds an "allow" rule.

### FR-04: Scopes and precedence
1. Files: user `~/.claude/settings.json`, project `.claude/settings.json`, local `.claude/settings.local.json`, and managed settings (read-only). The user file applies to CLI and desktop sessions alike. Precedence, highest first: managed, command line, local, project, user. The adapter supports the user, project and local scopes.
2. Deny rules from every scope apply together. An item denied in any scope is `off`, and its state source lists every file that denies it.
3. Turning an item on is refused while any scope other than the chosen one still denies it (feature 02 `FR-07.4`), naming those files.
4. `enabledPlugins` and `disabledMcpjsonServers` follow precedence: the value in the highest scope that sets it decides, and a change in a lower scope is refused, naming that file.

### FR-05: Settings list
1. The settings section starts with one entry, `excludeDynamicSystemPromptSections`: key in any settings file, boolean, default off, surface `both`; reference page [docs/reference/claude-code/exclude-dynamic-system-prompt-sections.md](../../reference/claude-code/exclude-dynamic-system-prompt-sections.md); checked on `2.1.330`.
2. Summary shown on the screen: "Moves the per-machine parts of the system prompt (folder, date, git status) into the first message, so the system prompt is the same in every folder and on every day and stays in cache."
3. Effect shown on the screen: "On: the system prompt can be cached across projects and days, and FaberSEP Cache's default-prompt mode can run. Off: every folder and every day starts a new cache."
4. More settings are added one at a time, each with a reference page and a check (feature 02 `FR-06.4`).

### FR-06: Built-in tool sizes
1. The live output gives only category totals. A CLI-visible built-in tool's size is measured by running discovery with `--disallowedTools <name>` and recording the drop in both the `System tools` and the deferred system tools categories (`measured-diff`, with the version). It is used only after research `R-01` shows that `--disallowedTools` removes a tool from the base as a deny rule does.
2. Sizes are stored per Claude Code version in faber-cache's host-local data folder and dropped when the version changes.
3. `--measure` measures every unknown CLI-visible tool, at most 4 runs at a time; `--measure <tool>` measures one.
4. Desktop-only tools are never measured this way (a CLI run does not have them, so the drop would be 0); they use the catalog's reference size with its version, or unknown.

### FR-07: Capabilities
The adapter reports (feature 02 `FR-04.6`): sessions share a prompt cache (yes); warm bases exist (yes, feature 01); scopes user, project and local; surface labels `(desktop only)` and `(CLI only)`; a measure step (`FR-06`).

### FR-08: Verify
1. After a save the adapter runs discovery again and reports, per change, whether the item is now absent from (or present in) the live lists, and the base total before and after.
2. A change to a desktop-only item is reported as "written, not verifiable from the CLI".

---

## 5. Edge Cases & Failure Modes

| Case | Behavior |
| :--- | :--- |
| `claude` not on the path | Exit with "Claude Code CLI not found"; nothing written. |
| An MCP server is still connecting at discovery | Its tools have no sizes; the row says `connecting`, and the base total says it may be low. |
| A deny rule names a tool neither discovery nor the catalog knows | Shown as `off`, `unknown item`, so the developer can remove the stale rule. |
| The output format changes in a new version | Parsing fails with the version and the missing field; nothing written. |

---

## 6. Research gates and open questions

| ID | Question | Affects | Status |
| :--- | :--- | :--- | :--- |
| **R-01** | Does `--disallowedTools <name>` remove a tool from the base exactly as a `permissions.deny` entry does (same drop in System and deferred tools)? | `FR-06` | `Verified` 2.1.332: same drop (research §5) |
| **R-02** | Does `permissions.deny` with `mcp__<server>` (or `mcp__<server>__<tool>`) remove the server's tools from the base? Does `disabledMcpjsonServers` remove a project `.mcp.json` server, and from which scopes? | `FR-03`, `FR-04` | `Verified` 2.1.332 for deny rules (research §5); `disabledMcpjsonServers` stays unswitchable until measured |
| **R-03** | Does `enabledPlugins: false` remove a plugin's skills, agents and MCP servers from the base? | `FR-03` | `Verified` 2.1.332 (research §5) |
| **R-04** | The exact names of the desktop app's own tools, from a desktop session's `/context` output | `FR-02.2` | `Phase 2` (owner, 2026-12-02); v0.3 catalog holds only `Artifact` |
| **OQ-01** | Can one discovery run ignore a deny rule from the settings files, to size a tool that is off? | `FR-06` | `Open`; until then a tool that is off keeps its last measured or catalog size |
