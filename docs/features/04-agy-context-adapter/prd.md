---
id: feature.agy-context-adapter.prd
type: prd
feature: agy-context-adapter
status: draft
last_updated: 2026-12-02
---

# Antigravity Context Adapter — Product Requirements Document (PRD)

> **Purpose:** the Antigravity (`agy`) adapter of [feature 02, Context Control](../02-context-control/prd.md): what it shows of an `agy` session's base, what it switches, and how it verifies changes. Verification: [acceptance_criteria.md](acceptance_criteria.md) (`AC-XX`). Facts: [../../research/2026-12-02-agy-context-surface.md](../../research/2026-12-02-agy-context-surface.md).
>
> **Draft, 2026-12-02.** Research gates `R-01`–`R-04` completed on `agy 1.5.22` at zero cost; updated to reflect verified findings. Awaiting owner approval by name before building.

---

## 1. Capability Scope Matrix

| Capability | Target Release | Priority | Status |
| :--- | :--- | :--- | :--- |
| **Research spike** (`R-01`–`R-04`) | `v0.4` | `P0` | `Done` (`agy 1.5.22`, cost 0) |
| **MCP servers**: list and switch (`user` and `project` scope) | `v0.4` | `P0` | `Draft` |
| **Plugins**: list and switch (`user` scope) | `v0.4` | `P0` | `Draft` |
| **Built-in tools**: live zero-cost list via `stream-json` `init` (read-only) | `v0.4` | `P1` | `Draft` |
| **Global instruction file, built-in skills and cached MCP tool schemas**: shown with estimated sizes, read-only | `v0.4` | `P1` | `Draft` |
| **Catalog** of known `agy` items, CLI and App/IDE | `v0.4` | `P1` | `Draft` |
| **Per-tool MCP switches** (`disabledTools`, `tools.<name>.eager`) | later | `P2` | Deferred (phase 2) |
| **Settings section** | later | `P2` | Empty until an upstream setting is verified (`R-04`) |

---

## 2. Problem Statement & Value

### 2.1 Problem
Every Antigravity session starts with a fixed base: the system prompt, built-in tools, MCP servers and their tool schemas, installed and built-in plugins and skills, and `~/.gemini/GEMINI.md`. Independent `agy` sessions do not share their first-request prompt cache, so every item in the base is paid in full by every session: turning off unused MCP servers and plugins saves tokens on every run across CLI, App, and IDE.

### 2.2 Expected Outcome
`faber-cache context --engine agy` discovers the live CLI tool list, MCP servers (user and project scope), plugins, built-in skills, and `~/.gemini/GEMINI.md` at zero model cost; shows estimated sizes where readable files exist; switches MCP servers and plugins by safely editing Antigravity's shared JSON configuration files; and verifies the new state after saving.

---

## 3. Explicit Non-Goals

- **NG-01:** no paid model runs to measure sizes; discovery uses zero-cost CLI commands and readable local files only.
- **NG-02:** no reading of Antigravity's binary or protobuf state files (`*.pb`, `*.pbtxt`, `*.db`).
- **NG-03:** no editing of `~/.gemini/GEMINI.md`; it is shown with its estimated size only.
- **NG-04:** no cache-saving claims: `agy` sessions do not share a first-request cache.

---

## 4. Functional Requirements

### FR-01: Research spike (completed)
All four research gates were verified at zero cost on `agy 1.5.22` and recorded in [../../research/2026-12-02-agy-context-surface.md](../../research/2026-12-02-agy-context-surface.md):
1. `R-01`: `agy --input-format stream-json --output-format stream-json < /dev/null` exits `0` with zero model call and emits an `init` event containing `tools` (all 60 CLI tools) and `permission_mode`. `agy mcp list` and `agy plugin list --json` also run at zero cost.
2. `R-02`: `agy mcp disable <name>` sets `mcpServers.<name>.disabled: true` in `~/.gemini/config/mcp_config.json`; `agy plugin disable <name>` sets `plugins.<dir>.enabled: false` in `~/.gemini/config/config.json`. All surfaces (CLI, App, IDE) share `~/.gemini/config/mcp_config.json` (user scope), `<workspace>/.agents/mcp_config.json` (project scope), and `~/.gemini/config/config.json` (plugins). `agy mcp list` reads user scope only.
3. `R-03`: Built-in skills (16) and built-in plugins (`swarm`) match between CLI (`~/.gemini/antigravity-cli/builtin/`) and App/IDE (`~/.gemini/antigravity/builtin/`). Built-in tool sets differ by surface, and MCP Apps (`ui://`) are App-only.
4. `R-04`: No `agy` setting removes built-in tools or skills from the prompt (`permissions.deny` blocks at runtime only) and none makes the system prompt cache-stable across folders.

### FR-02: Discovery
1. **Built-in tools:** run `agy --input-format stream-json --output-format stream-json` with closed stdin (EOF) and parse the `init.tools` array as `builtin-tool` items (`state: on`, `tokens: unknown`, `switchable: no`, reason `built into the engine`). If `agy` exits non-zero or emits no `init` event, report the error and write nothing.
2. **MCP servers:**
   - In `user` scope: read `~/.gemini/config/mcp_config.json` (cross-checked with `agy mcp list` when available) for each server's `on`/`off` state (`disabled: true` → `off`, else `on`), `surface: both`.
   - In `project` scope: read `<workspace>/.agents/mcp_config.json` directly for project-configured servers, `surface: both`.
   - When cached schemas exist under `~/.gemini/antigravity-cli/mcp/<serverName>/` (or `~/.gemini/antigravity/mcp/<serverName>/`), list each `<toolName>.json` as a read-only `mcp-tool` item under its server with `tokens` estimated from file characters divided by 4 (`tokensSource: estimated`), noting whether the server loads it lazily (default) or eagerly (`tools.<toolName>.eager: true`).
3. **Plugins:** run `agy plugin list --json` (cross-checked with `~/.gemini/config/config.json`) to list installed user plugins (`kind: plugin`, `surface: both`, `state: on|off`, `switchable: yes` in `user` scope). Built-in plugins from `~/.gemini/antigravity-cli/builtin/plugins/` are listed as `switchable: no`, reason `no verified switch`.
4. **Global instruction file:** `~/.gemini/GEMINI.md` as a `memory-file` item, `tokensSource: estimated` from characters divided by 4, `switchable: no`, reason `shown for its size only` (`NG-03`).
5. **Built-in skills:** scan `~/.gemini/antigravity-cli/builtin/skills/` as read-only `skill` items (`switchable: no`, reason `no verified switch`), `tokensSource: estimated` from the readable `SKILL.md` frontmatter description when present, else `unknown`.
6. **Catalog:** merge `src/catalog/agy.json` (feature 02 `FR-03`) for summaries and surface badges (`(IDE only)` for `desktop`, `(CLI only)` for `cli`).
7. **Base total:** shown as an estimate and explicitly states which kinds it leaves out (system prompt, built-in tool schemas).

### FR-03: Switches
1. **MCP server (`user` or `project` scope):** direct JSON file edit (feature 02 `FR-04.2`) to `~/.gemini/config/mcp_config.json` (`user`) or `<workspace>/.agents/mcp_config.json` (`project`), setting `"disabled": true` to turn off and removing `"disabled"` (or setting `false`) to turn on, with backup before writing (feature 02 `FR-07`).
2. **Plugin (`user` scope):** direct JSON file edit to `~/.gemini/config/config.json`, setting `plugins.<dirName>.enabled: false` to turn off and `true` to turn on, with backup before writing. In `project` scope, user-installed plugins are marked `switchable: no` or refused if targeted.
3. **Built-in tools:** `switchable: no`, reason `built into the engine` (`R-04`).
4. **Built-in skills and built-in plugins:** `switchable: no`, reason `no verified switch`.
5. **Global instruction file:** `switchable: no`, reason `shown for its size only` (`NG-03`).
6. **Supported scopes:** `user` and `project` (for `.agents/mcp_config.json`). `local` scope is not supported and is refused with a non-zero exit (feature 02 `FR-04`).

### FR-04: Capabilities
The adapter reports (feature 02 `FR-04.6`): `sharedCache: false` (so the save screen makes no cache or warm-base statement, feature 02 `FR-08`); no warm bases; supported scopes `user` and `project`; surface labels `(IDE only)` and `(CLI only)`; no `--measure` step.

### FR-05: Verify
1. After an MCP server change in `user` scope, the adapter runs `agy mcp list` and re-reads `~/.gemini/config/mcp_config.json` to confirm the server's new state. Because CLI, App, and IDE share `~/.gemini/config/mcp_config.json` (`R-02`), the result reports the shared change applies to all surfaces on the next session.
2. After an MCP server change in `project` scope, the adapter re-reads `<workspace>/.agents/mcp_config.json` to confirm the new state.
3. After a plugin change, the adapter runs `agy plugin list --json` to confirm the plugin's new `enabled` state.

---

## 5. Edge Cases & Failure Modes

| Case | Behavior |
| :--- | :--- |
| `agy` not on the path | Exit with "Antigravity CLI not found"; nothing written. |
| `agy` stream-json `init` fails or times out | Exit with the error or timeout; nothing written. |
| `agy mcp list` or `agy plugin list --json` output format changes | Parsing fails with the `agy` version and the unreadable line/payload; nothing written. |
| Config file (`mcp_config.json` or `config.json`) is invalid JSON | Show it read-only with the parse error; refuse save (feature 02 §6). |
| Config file changed between read and save | Refuse save and reload (feature 02 `FR-07.3`). |
| `~/.gemini/GEMINI.md` or `.agents/mcp_config.json` is missing | No items from that file; nothing else changes. |
| `local` scope requested | Exit non-zero stating `local` scope is not supported for Antigravity; nothing written. |

---

## 6. Open Questions & Dependencies

| ID | Question | Affects | Status |
| :--- | :--- | :--- | :--- |
| **R-01**–**R-04** | Research gates of `FR-01` | Whole feature | `Done` (2026-12-02, `agy 1.5.22`, cost 0) |
| **OQ-01** | Ship `v0.4` with zero-cost `stream-json` tool list, MCP switching (`user` + `project`), plugin switching (`user`), and file-based size estimates | Scope | `Decided` (2026-12-02): yes |
