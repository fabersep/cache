---
id: feature.agy-context-adapter.prd
type: prd
feature: agy-context-adapter
status: approved
last_updated: 2026-12-02
---

# Antigravity Context Adapter — Product Requirements Document (PRD)

> **Purpose:** the Antigravity (`agy`) adapter of [feature 02, Context Control](../02-context-control/prd.md): what it shows of an `agy` session's base, what it switches, and how it verifies changes. Verification: [acceptance_criteria.md](acceptance_criteria.md) (`AC-XX`). Facts: [../../research/2026-12-02-agy-context-surface.md](../../research/2026-12-02-agy-context-surface.md). Angle brackets in paths (such as `<workspace>`, `<serverName>`) denote path variables.
>
> **Approved by the owner, 2026-12-02.** Research gates `R-01`–`R-04` and `R-05b` completed on `agy 1.5.22` at zero cost; cross-model design and spec review completed (`F-1`–`F-25` closed); `OQ-1`–`OQ-6` decided. Ready for `v0.4` implementation.

---

## 1. Capability Scope Matrix

| Capability | Target Release | Priority | Status |
| :--- | :--- | :--- | :--- |
| **Research spike** (`R-01`–`R-04`, `R-05b`) | `v0.4` | `P0` | `Done` (`agy 1.5.22`, cost 0) |
| **MCP servers**: discover both user and project files; switch in `user` or `project` scope | `v0.4` | `P0` | `Draft` |
| **Plugins**: discover via `agy plugin list --json`; switch user plugins via `config.json` | `v0.4` | `P0` | `Draft` |
| **Built-in tools**: shipped in `src/catalog/agy.json` (`alwaysLoaded`, read-only); optional `--live-tools` probe | `v0.4` | `P1` | `Draft` |
| **Global instruction file, built-in/user/plugin skills, and cached MCP tool schemas**: shown with estimated/deferred sizes, read-only | `v0.4` | `P1` | `Draft` |
| **Catalog** of known `agy` items, CLI and App/IDE | `v0.4` | `P1` | `Draft` |
| **Per-tool MCP switches** (`disabledTools`, `tools.<name>.eager`) | later | `P2` | Deferred (phase 2) |
| **Settings section** | later | `P2` | Empty until an upstream setting is verified (`R-04`) |

---

## 2. Problem Statement & Value

### 2.1 Problem
Every Antigravity session starts with a fixed base: the system prompt, built-in tools, MCP servers and their tool schemas, installed and built-in plugins and skills, and `~/.gemini/GEMINI.md`. Independent `agy` sessions do not share their first-request prompt cache, so every item in the base is paid in full by every session: turning off unused MCP servers and plugins saves tokens on every run across CLI, App, and IDE.

### 2.2 Expected Outcome
`faber-cache context --engine agy` discovers MCP servers (both user and project files), installed and built-in plugins, built-in skills, cached MCP tool schemas, `~/.gemini/GEMINI.md`, and the catalog's verified built-in tools without writing to Antigravity's state or making any model call; switches MCP servers and user plugins by safely editing Antigravity's shared JSON configuration files; and verifies changes by re-running discovery and reporting before/after totals.

---

## 3. Explicit Non-Goals

- **NG-01:** no paid model runs to measure sizes; discovery uses zero-cost CLI commands and readable local files only.
- **NG-02:** no reading or deleting of Antigravity's binary, protobuf, or existing conversation files (`*.pb`, `*.pbtxt`, `*.db`), with one narrow exception approved by the owner (`OQ-6`): deleting only the exact empty conversation record (`conversations/<id>.db` and `brain/<id>/`) created by an opt-in `--live-tools` probe run.
- **NG-03:** no editing of `~/.gemini/GEMINI.md`; it is shown with its estimated size only.
- **NG-04:** no cache-saving claims: `agy` sessions do not share a first-request cache.

---

## 4. Functional Requirements

### FR-01: Research spike (completed)
Research gates `R-01`–`R-04` and `R-05b` were verified at zero cost on `agy 1.5.22` and recorded in [../../research/2026-12-02-agy-context-surface.md](../../research/2026-12-02-agy-context-surface.md):
1. `R-01` & `R-05b`: `agy --input-format stream-json --output-format stream-json` with closed stdin emits an `init` event listing all 60 CLI tools at zero model cost, **but** an authenticated run writes a ~425 KB empty conversation `.db` and `brain/` folder and starts enabled MCP servers, while an unauthenticated run prints `Authentication required` and waits 60 seconds. Therefore it must not run during default discovery or `verify`; it runs only on explicit `--live-tools` opt-in. `agy --version`, `agy mcp list`, and `agy plugin list --json` run at zero cost with no state writes.
2. `R-02`: `agy mcp disable <name>` sets `mcpServers.<name>.disabled: true` in `~/.gemini/config/mcp_config.json`; `agy mcp enable <name>` deletes the `disabled` key. `agy plugin disable <name>` sets `plugins.<dirName>.enabled: false` in `~/.gemini/config/config.json`. All surfaces (CLI, App, IDE) share `~/.gemini/config/mcp_config.json` (user), `<workspace>/.agents/mcp_config.json` (project), and `~/.gemini/config/config.json` (plugins). `agy mcp list` reads user scope only. Precedence when the exact same server name exists in both MCP files is not yet verified (`R-05`).
3. `R-03`: Built-in skills (16) and built-in plugins (`swarm`) match between CLI (`~/.gemini/antigravity-cli/builtin/`) and App/IDE (`~/.gemini/antigravity/builtin/`). Built-in tool sets differ by surface, and MCP Apps (`ui://`) are App-only.
4. `R-04`: No `agy` setting removes built-in tools or skills from the prompt (`permissions.deny` blocks at runtime only) and none makes the system prompt cache-stable across folders.

### FR-02: Discovery
1. **Engine version:** read from `agy --version` (same path as feature 01's `agy` adapter).
2. **Built-in tools (default — write-free):** by default (`--list`, `--json`, interactive open, and `verify`), do **not** run the `stream-json` probe. Built-in CLI and App tools come from `src/catalog/agy.json` with `alwaysLoaded: true` (proposed amendment to feature 02 `FR-03.4`), `switchable: no`, reason `built into the engine`, and `tokensSource: unknown`. CLI tools carry `surface: cli` (`(CLI only)`); App-only tools carry `surface: desktop` (`(IDE only)`).
3. **Built-in tools (opt-in `--live-tools`):** when the developer explicitly passes `--live-tools`, run `agy --input-format stream-json --output-format stream-json` with closed stdin, working directory set to the target project, in its own process group, with a default 15-second timeout (overridable via `--timeout`). Parse `init.tools` as `builtin-tool` items (`surface: cli`, `state: on`, `switchable: no`, reason `built into the engine`). Live discovery wins over catalog `alwaysLoaded` entries (`02 FR-03.4.6`). Treat an `Authentication required` line as an early-abort hint (exit with "Antigravity CLI not logged in") and kill the whole process group on timeout or abort so no child MCP server is left running. If any `usage` or `result` event reports non-zero tokens, abort immediately per feature 02 §6. After reading `init`, delete only the exact empty conversation record created by that probe (`~/.gemini/antigravity-cli/conversations/<conversation_id>.db` and `~/.gemini/antigravity-cli/brain/<conversation_id>/`, matching the returned `conversation_id` only; `OQ-6`).
4. **MCP servers (always discover both files):** always read both `~/.gemini/config/mcp_config.json` (cross-checked with `agy mcp list` when available) and `<workspace>/.agents/mcp_config.json` (if present), regardless of `--scope` (`02 FR-01.4`). Record the config file path as `stateSource` on each server (`disabled: true` → `off`, else `on`; `surface: both`). If the exact same server name exists in both files, mark it `switchable: no`, reason `no verified switch`, naming both files (`R-05` open).
5. **Cached MCP tool schemas (lazy vs eager):** attach cached schemas **only** to servers present in a config file; ignore orphan schema folders on disk. Look in `~/.gemini/antigravity-cli/mcp/<serverName>/` first and fall back to `~/.gemini/antigravity/mcp/<serverName>/`, recording which cache folder was used in `stateSource`.
   - For an enabled server: if `instructions.md` exists, count its characters ÷ 4 toward server `tokens` (`estimated`). For each `<toolName>.json`:
     - **Lazy tool (default, per Antigravity `docs/mcp.md` on `agy 1.5.22`):** count `ceil((serverName.length + toolName.length) / 4)` in `tokens` (`estimated`, representing the injected tool-name line) and put the schema file's characters ÷ 4 in `deferredTokens` (shown apart, not counted in the base total, `02 FR-02.4`).
     - **Eager tool (`tools.<toolName>.eager: true`):** count the schema file's characters ÷ 4 in `tokens` (`estimated`).
   - For a disabled server: compute the same lazy/eager split per tool (name-line tokens in `tokens` plus schema size in `deferredTokens` for lazy tools, full schema in `tokens` for eager tools) with `state: off` (excluded from the current base total, so toggling the server back on predicts the same base increase that verify will report).
6. **Plugins (and plugin-bundled items):** run `agy plugin list --json` and cross-check `~/.gemini/config/config.json` to list installed user plugins (`kind: plugin`, `surface: both`, `state: on|off`). Derive each plugin's config key as the basename of its `path` (`plugins.<dirName>`). If `plugins` or `plugins.<dirName>` is absent from `config.json`, match the `enabled` state reported by `agy plugin list --json`. List each plugin's bundled `skills` and `mcpServers` (from `agy plugin list --json`) as read-only items (`switchable: no`, reason `no verified switch`) grouped under their parent plugin (`OQ-1`). List built-in plugins from `~/.gemini/antigravity-cli/builtin/plugins/` as `switchable: no`, reason `no verified switch`.
7. **Global instruction file:** `~/.gemini/GEMINI.md` as a `memory-file` item, `tokensSource: estimated` from characters ÷ 4, `switchable: no`, reason `shown for its size only` (`NG-03`).
8. **Built-in and user-installed skills:** scan `~/.gemini/antigravity-cli/builtin/skills/`, `~/.gemini/config/skills/`, and `<workspace>/.agents/skills/` as read-only `skill` items (`switchable: no`, reason `no verified switch`, `OQ-1`), `tokensSource: estimated` from the readable `SKILL.md` frontmatter description when present, else `unknown`.
9. **Catalog (`src/catalog/agy.json`):** ships with `verifiedVersion: "1.5.22"`, unique per-kind IDs (e.g., `tool:swarm` vs `plugin:swarm`, validated by `npm test`), and initial entries for:
   - the 60 verified CLI built-in tools (`surface: cli`, `alwaysLoaded: true`, switch mapping `none`, reason `built into the engine`),
   - known App-only built-in tools (`read_file`, `write_file`, `edit_file`, `update_focus`, `update_steps`, `swarm`; `surface: desktop`, no `alwaysLoaded` flag, switch mapping `none`, reason `built into the engine`),
   - known built-in plugins (`swarm`, id `plugin:swarm`; `surface: both`, switch mapping `none`, reason `no verified switch`).
10. **Base total:** shown as an estimate and explicitly names every kind it leaves out: system prompt, built-in tool schemas, plugin-bundled rules, and workspace rules/instructions.

### FR-03: Switches
1. **MCP server (`user` or `project` scope):** direct JSON file edit (`02 FR-04.2`) to the selected scope's file (`~/.gemini/config/mcp_config.json` for `user`, `<workspace>/.agents/mcp_config.json` for `project`). Turning off sets `"disabled": true`; turning on deletes the `"disabled"` key completely (matching `agy mcp enable`, `R-02`). Never create `<workspace>/.agents/mcp_config.json` or a new server entry if absent. Preserve indentation, key order, and trailing newline; back up the file outside the project before writing (`02 FR-07`). Treat files with comments (JSONC) as invalid JSON (read-only).
2. **MCP server defined in both scopes:** `switchable: no`, reason `no verified switch`, naming both files until `R-05` verifies scope precedence.
2a. **MCP server defined only in the other scope's file:** an MCP server is switchable only when `--scope` matches the file that defines it. Otherwise it is `switchable: no`, reason `no verified switch`, and the detail line names the defining file and the `--scope` value that switches it.
3. **Installed user plugin (`user` scope):** direct JSON file edit to `~/.gemini/config/config.json`, setting `plugins.<dirName>.enabled: false` to turn off and `true` to turn on, creating only the minimal `plugins` / `<dirName>` leaf when absent, with backup before writing. In `project` scope, user-installed plugins are shown read-only with `switchable: no`, reason `no verified switch`.
4. **Built-in tools:** `switchable: no`, reason `built into the engine` (`R-04`).
5. **Built-in skills and built-in plugins:** `switchable: no`, reason `no verified switch`.
6. **Global instruction file:** `switchable: no`, reason `shown for its size only` (`NG-03`).
7. **Supported scopes:** `user` and `project`. `local` scope is not supported and is refused with a non-zero exit (`02 FR-04`).

### FR-04: Capabilities
The adapter reports (`02 FR-04.6`): `sharedCache: false` (so the save screen makes no cache or warm-base statement, `02 FR-08`); no warm bases; supported scopes `user` and `project`; surface labels `(IDE only)` and `(CLI only)`; no `--measure` step; `liveProbe: yes` (opt-in `--live-tools`).

### FR-05: Verify
1. After saving, verify runs full default discovery (config files + `agy mcp list` + `agy plugin list --json`, **without** the `stream-json` probe) and reports each changed item's confirmed state and the estimated base total before and after (`02 FR-04.4`).
2. Because CLI, App, and IDE share `~/.gemini/config/mcp_config.json`, `<workspace>/.agents/mcp_config.json`, and `~/.gemini/config/config.json` (`R-02`), confirmed changes note that they apply to future CLI, App, and IDE sessions.
3. If `agy mcp list` and `~/.gemini/config/mcp_config.json` disagree on a server's state after saving, or if `agy plugin list --json` and `~/.gemini/config/config.json` disagree on a plugin's state, report that item as `"written, not confirmed"`.

---

## 5. Edge Cases & Failure Modes

| Case | Behavior |
| :--- | :--- |
| `agy` not on the path | Exit with "Antigravity CLI not found"; nothing written. |
| Opt-in `--live-tools` probe hits unauthenticated CLI | Detect `Authentication required` hint, kill process group, exit with "Antigravity CLI not logged in"; nothing written. |
| Opt-in `--live-tools` probe times out | Kill process group so no child MCP servers remain, exit non-zero with the timeout and command (`02 §6`); nothing written. |
| Opt-in `--live-tools` probe reports non-zero token usage | Abort immediately and report unexpected cost (`02 §6`); nothing written. |
| `agy mcp list` or `agy plugin list --json` format changes | Parsing fails with the `agy` version and unreadable line/payload; nothing written. |
| Config file (`mcp_config.json` or `config.json`) is invalid JSON or JSONC | Show it read-only with the parse error; refuse save (`02 §6`). |
| Config file changed between read and save | Refuse save and reload (`02 FR-07.3`). |
| `~/.gemini/GEMINI.md` or `<workspace>/.agents/mcp_config.json` is missing | No items from that file; never create a missing file. |
| Orphan MCP schema folder on disk with no matching config entry | Ignore it; do not add to items or totals. |
| Same MCP server name in both user and project files | Show as `switchable: no`, reason `no verified switch`, naming both files. |
| `local` scope or `--measure` requested | Exit non-zero with one plain line; nothing written. |

---

## 6. Open Questions & Dependencies

| ID | Question | Affects | Status |
| :--- | :--- | :--- | :--- |
| **R-01**–**R-04**, **R-05b** | Research gates of `FR-01` | Whole feature | `Done` (2026-12-02, `agy 1.5.22`, cost 0) |
| **OQ-1** | List plugin-bundled skills/MCP servers and user-installed skills read-only in `v0.4` | `FR-02` | `Decided` (2026-12-02): yes, list read-only |
| **OQ-2** | In `--scope project`, show user plugins read-only | `FR-03` | `Decided` (2026-12-02): read-only |
| **OQ-3** | Reuse `no verified switch` instead of adding a new Feature 02 switch reason | `02 FR-02.5`, `04 FR-03` | `Decided` (2026-12-02): reuse `no verified switch` |
| **OQ-4** | Ship `v0.4` with duplicate-scope MCP servers locked read-only (no `R-05` before building) | `FR-02`, `FR-03` | `Decided` (2026-12-02): ship locked read-only |
| **OQ-5** | Keep the `stream-json` probe opt-in via `--live-tools` (with proposed Feature 02 amendment for `--live-tools`, `--timeout`, `alwaysLoaded`, `switch: none`) | `02 FR-01/FR-03/FR-04`, `04 FR-02` | `Decided` (2026-12-02): opt-in `--live-tools` |
| **OQ-6** | Delete the empty conversation record created by `--live-tools` (matching exact `conversation_id` only) | `NG-02`, `FR-02` | `Decided` (2026-12-02): delete probe's own empty conversation record |
