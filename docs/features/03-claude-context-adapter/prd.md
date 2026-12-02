---
id: feature.claude-context-adapter.prd
type: prd
feature: claude-context-adapter
status: draft
last_updated: 2026-12-02
---

# Claude Code Context Adapter — Product Requirements Document (PRD)

> **Purpose:** the Claude Code adapter of [feature 02, Context Control](../02-context-control/prd.md): how it discovers a Claude Code session's base live, how each item kind is switched in Claude Code's settings files, and which settings it lists. Verification: [acceptance_criteria.md](acceptance_criteria.md) (`AC-XX`). Facts: [../../research/2026-12-02-claude-context-discovery.md](../../research/2026-12-02-claude-context-discovery.md).
>
> **Draft, 2026-12-02.** Not approved; nothing is built before approval.

---

## 1. Capability Scope Matrix

| Capability | Target Release | Priority | Status |
| :--- | :--- | :--- | :--- |
| **Live discovery** through a zero-cost `/context` run | `v0.3` | `P0` | `Draft` |
| **Built-in tool sizes** measured by difference, kept per engine version | `v0.3` | `P0` | `Draft` |
| **Switches**: built-in tools, MCP servers and tools, plugins | `v0.3` | `P0` | `Draft` |
| **Settings list** (`excludeDynamicSystemPromptSections` first) | `v0.3` | `P0` | `Draft` |
| **Skills** shown with sizes, read-only | `v0.3` | `P1` | `Draft`; switch pending `OQ-02` of feature 02 |
| **App-added items** from a pasted `/context` output | `v0.3` | `P2` | `Draft`; pending `OQ-01` of feature 02 |

---

## 2. Problem Statement & Value

### 2.1 Problem
Claude Code's base on one measured setup was 61K tokens, and one unused built-in tool was 12K of it. Claude Code already knows its whole base and can report it without a model call, but only inside a session's `/context` screen, as text, and with no way to act on it. The switches live in several JSON files with a precedence order, and app-side switches do not reach them.

### 2.2 Expected Outcome
The adapter reads the live base in one zero-cost run, sizes every item, maps each switchable item to the exact settings key that removes it, and checks after a save that the item really left the base.

---

## 3. Explicit Non-Goals

- **NG-01:** no reading of Claude Code's internal files to find tools; discovery uses only the CLI's documented output and the settings files.
- **NG-02:** no changes to claude.ai account skills, connectors or desktop app preferences.
- **NG-03:** no changes to managed settings.

---

## 4. Functional Requirements

### FR-01: Live discovery
1. The adapter runs `claude -p "/context" --output-format stream-json --verbose` in the project folder, with a time-out (default 60 s).
2. From the `system`/`init` message it reads `claude_code_version`, `model`, `tools`, `mcp_servers` (name, status, source), `plugins` (name, path, source, version), `skills` and `agents`.
3. From the `context_usage` object it reads `total_tokens`, `categories`, `mcp_tools`, `skills`, `memory_files` and `agents`, with their tokens (`tokensSource: measured-live`).
4. It checks the `result` message: when `total_cost_usd` is not 0 or any token count is not 0, it stops with an error (feature 02 edge cases), because discovery must never cost.
5. Items that are off (denied tools, disabled servers or plugins) are not in the live lists; the adapter adds them from the settings files with `state: off` and the deciding file as `stateSource`.

### FR-02: Built-in tool sizes
1. The live output gives only the `System tools` total. A built-in tool's size is measured by running discovery again with `--disallowedTools <name>` and subtracting the new `System tools` total (`tokensSource: measured-diff`).
2. Results are stored per Claude Code version under the tool's cache folder and reused until the version changes.
3. Sizes not yet measured show as unknown; `faber-cache context --measure` measures all built-in tools (one zero-cost run each) and the screen offers it when unknowns exist.
4. A tool that is off is measured with the same run, after its deny rule is removed from the command-line settings for that run only; if the engine cannot do that, its size stays unknown (`OQ-01`).

### FR-03: Switches
Each kind maps to one settings key. A mapping counts as switchable only after its scenario passes by a manual measurement on a named Claude Code version (`AC-12`); until then the kind is shown with `switchable: no` and reason `no verified switch`.

| Kind | Off means | Verified |
| :--- | :--- | :--- |
| Built-in tool | `permissions.deny` has the tool's name | Yes, `2.1.332` (research §2) |
| MCP server | `permissions.deny` has `mcp__<server>` (all its tools); for a project `.mcp.json` server, `disabledMcpjsonServers` has its name | To verify |
| MCP tool | `permissions.deny` has `mcp__<server>__<tool>` | To verify |
| Plugin | `enabledPlugins["<name>@<marketplace>"]` is `false` | To verify |
| Built-in plugin (path `builtin`) | not switchable: `built into the engine` | — |
| Skill | not switchable: `no verified switch` (feature 02 `OQ-02`) | — |
| Agent, memory file | not switchable in v0.3: shown for their size | — |

Turning an item on removes its key from the chosen scope's file; it never adds an "allow" rule.

### FR-04: Scopes and precedence
1. Files: user `~/.claude/settings.json`, project `.claude/settings.json`, local `.claude/settings.local.json`, and managed settings (read-only).
2. An item's `stateSource` is the highest-precedence file that decides it; `permissions.deny` entries from every scope apply together, so an item denied in any scope shows that scope.
3. A toggle whose deciding file is above the chosen scope is refused as in feature 02 `FR-06.4`.

### FR-05: Settings list
1. The settings section of feature 02 starts with one entry, `excludeDynamicSystemPromptSections`: key in any settings file, boolean, default off; reference page [docs/reference/claude-code/exclude-dynamic-system-prompt-sections.md](../../reference/claude-code/exclude-dynamic-system-prompt-sections.md); checked on `2.1.330`.
2. Summary shown on the screen: "Moves the per-machine parts of the system prompt (folder, date, git status) into the first message, so the system prompt is the same in every folder and on every day and stays in cache."
3. Effect shown on the screen: "On: the system prompt can be cached across projects and days, and feature 01's default-prompt mode can run. Off: every folder and every day starts a new cache."
4. More settings are added one at a time, each with a reference page and a check (feature 02 `FR-05.4`).

### FR-06: Verify
1. After a save the adapter runs discovery again and reports, per change, whether the item is now absent from (or present in) the live lists, and the base total before and after.
2. A change that discovery cannot see (an app-added item, `OQ-01` of feature 02) is reported as "written, not verifiable headless".

---

## 5. Edge Cases & Failure Modes

| Case | Behavior |
| :--- | :--- |
| `claude` not on the path | Exit with "Claude Code CLI not found"; nothing written. |
| An MCP server is still connecting at discovery | Its tools have no sizes; the row says `connecting`, and the base total says it may be low. |
| A deny rule names a tool the engine no longer has | Shown as `off`, `unknown tool`, so the developer can remove the stale rule. |
| The output format changes in a new version | Parsing fails with the version and the missing field; nothing written. |

---

## 6. Open Questions & Dependencies

| ID | Question | Affects | Status |
| :--- | :--- | :--- | :--- |
| **OQ-01** | Can one discovery run ignore a deny rule from the settings files (to size a tool that is off)? Check `--settings` merging and `--setting-sources` | `FR-02.4` | `Open`, measure |
| **OQ-02** | Does `permissions.deny` with `mcp__<server>` remove all the server's tools from the base, as it does for a built-in tool? | `FR-03` | `Open`, measure |
| **OQ-03** | Does `enabledPlugins: false` remove a plugin's skills, agents and MCP servers from the base? | `FR-03` | `Open`, measure |
