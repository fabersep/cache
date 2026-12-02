---
id: feature.context-control.prd
type: prd
feature: context-control
status: draft
last_updated: 2026-12-02
---

# Context Control — Product Requirements Document (PRD)

> **Purpose:** an engine-neutral command, `faber-cache context`, that shows everything an engine loads into every session before the first message (settings, built-in tools, MCP servers and tools, plugins, skills, agents, memory files) with its size, and turns each switchable item on or off in the engine's own settings files. Each engine has an adapter; the Claude Code adapter is [feature 03](../03-claude-context-adapter/prd.md). Verification: [acceptance_criteria.md](acceptance_criteria.md) (`AC-XX`). Facts: [../../research/2026-12-02-claude-context-discovery.md](../../research/2026-12-02-claude-context-discovery.md).
>
> **Draft, 2026-12-02.** Not approved; nothing is built before approval.

---

## 1. Capability Scope Matrix

| Capability | Target Release | Priority | Primary User / Caller | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Item model and adapter contract** | `v0.3` | `P0` | Adapters | `Draft` |
| **Interactive screen** (`faber-cache context`) | `v0.3` | `P0` | Developer in a terminal | `Draft` |
| **List and JSON output** (`--list`, `--json`) | `v0.3` | `P0` | Developer, scripts | `Draft` |
| **Safe two-way writes** (read, diff, backup, write, verify) | `v0.3` | `P0` | Every adapter | `Draft` |
| **Settings section and reference pages** | `v0.3` | `P0` | Developer | `Draft` |
| **Claude Code adapter** | `v0.3` | `P0` | All of the above | `Draft` ([feature 03](../03-claude-context-adapter/prd.md)) |
| **Antigravity adapter** | later | `P1` | Developer | `Planned`, own spec |
| **Codex adapter** | later | `P2` | Developer | `Planned`, own spec, after Codex is installed |

---

## 2. Problem Statement & Value

### 2.1 Problem
Every session starts with a fixed base: the system prompt, every tool's description, MCP server instructions, the skill listing and the memory files. It is paid on every session's first request and kept in the prompt cache after that. Much of it is never used by a given developer: one built-in tool alone was measured at about 12K tokens of a 61K base. The developer cannot see the base item by item, and the switches that look like they remove an item (app-side toggles) may not reach the engine at all (research §3). Each engine keeps its switches in different files with different syntax.

### 2.2 Expected Outcome
One command shows the whole base of the chosen engine, sized and sorted, read live from the engine so it is never out of date. Space turns an item off or on, enter saves it to the right settings file, and the command confirms the change by reading the engine again. Settings that decide whether the base stays cacheable are listed apart, each with a plain explanation and a page that explains it in depth.

---

## 3. Explicit Non-Goals

- **NG-01:** no hard-coded lists of tools, skills, plugins or MCP servers. What an engine loads is discovered from the engine at run time. The only curated list is the settings section (`FR-05`), and each entry names its source and the engine version it was checked on.
- **NG-02:** no changes to app-side or account-side switches (desktop app preferences, claude.ai capabilities); only the engine's own settings files.
- **NG-03:** no per-folder or per-run trimming of a session (a session that keeps only named tools for one job). This command changes persistent settings.
- **NG-04:** no network calls of its own and no model calls. An adapter may run the engine's CLI only in a way the adapter's spec shows to cost nothing.
- **NG-05:** no new runtime dependencies (the screen uses Node's own TTY and readline).
- **NG-06:** no overriding of managed (organization) policy; items it fixes are shown read-only.

---

## 4. Functional Requirements

### FR-01: Command surface
1. `faber-cache context [--engine claude|agy|codex] [--scope user|project|local] [--project <dir>]` opens the interactive screen when stdout is a terminal.
2. `--list` prints the same content as a table and exits; `--json` prints the item list (`FR-02`) as JSON and exits. Both write nothing.
3. `--engine` defaults to `claude`. An engine with no adapter yet exits with a non-zero code and one line: which engine, that it is planned, and where its spec will be.
4. `--scope` picks the settings file writes go to; the default is `user` (`OQ-04`). The screen shows the chosen scope in its header.

### FR-02: Item model
Every adapter returns a list of items. Each item has:
1. `engine`, `kind` (`setting`, `builtin-tool`, `mcp-server`, `mcp-tool`, `plugin`, `skill`, `agent`, `memory-file`), `id` and display `name`.
2. `state`: `on`, `off` or `unknown`, and `stateSource`: the settings file and key that decide it, or `default`, or `managed`.
3. `tokens`: a number with `tokensSource` (`measured-live`, `measured-diff` with engine version, or `unknown`). A deferred item (loaded only on demand) is marked so and not counted in the base total.
4. `switchable`: `yes`, or `no` with a reason (`managed policy`, `built into the engine`, `no verified switch`, `app-side only`).
5. `group` for display (the MCP server of an MCP tool, the plugin of a skill).
6. For `setting` items only: `summary` (one or two plain sentences), `effect` (what changes in the base and in caching) and `docs` (a reference page path, `FR-05`).

### FR-03: Adapter contract
An adapter implements four steps:
1. **discover(project, scope):** the item list, the engine version, the base total and the time of discovery, read live from the engine and its settings files.
2. **plan(changes, scope):** the exact file edits for a set of toggles, as a diff, without writing.
3. **apply(plan):** the writes of `FR-06`.
4. **verify(changes):** discover again and report, per change, whether the item now has the expected state, and the base total before and after.
An adapter that cannot do a step for a kind marks those items `switchable: no` with the reason; it never guesses.

### FR-04: Interactive screen
1. Two sections, in this order, with a rule between them: **Settings** (`FR-05`), then **Context** (every other item).
2. Context items are grouped by kind (built-in tools, MCP servers with their tools folded under them, plugins with their skills, skills, agents, memory files), each group sorted by tokens, largest first, with a group total.
3. Each row: a checkbox (`[x]` on, `[ ]` off, `[-]` not switchable, dimmed), the name, the tokens (with `~` when estimated, `?` when unknown) and, when changed and not saved, a marker.
4. The line under the list explains the row under the cursor: for a setting its `summary`, `effect` and reference page; for a not-switchable item the reason.
5. Keys: up/down move, space toggles, enter shows the diff (`FR-03.2`) and asks to save, `/` filters by name, `?` shows the keys, `q` quits (asking when there are unsaved changes).
6. The footer shows the base total now and the estimated total after the pending changes.

### FR-05: Settings section and reference pages
1. A **setting** is an engine option that changes how the base is built rather than adding or removing an item (on Claude Code: moving per-machine sections out of the system prompt). Settings are listed apart from the context items, never mixed with them.
2. Settings are the one curated list. Each entry has: the key and the files it may live in, its type and default, `summary`, `effect`, the engine version it was checked on, and a reference page.
3. Each setting has a reference page under `docs/reference/<engine>/<setting>.md`: what it does, what moves where, why it matters for caching, how to set it and check it, trade-offs, and sources with the version they were checked on.
4. An entry is added only with its reference page and a check on a named engine version. When the running engine is newer than the checked version, the row shows `checked on <version>`.

### FR-06: Safe two-way writes
1. The screen shows the state read from the files at open; nothing is assumed.
2. Saving writes only the keys that changed, keeps every other key and its order, and keeps the file's JSON valid.
3. Before writing, the file is copied to a dated backup next to it. When the file changed since it was read, the save is refused and the screen reloads.
4. A change in a lower-precedence scope that a higher scope overrides is refused with the overriding file named.
5. After saving, `verify` runs (`FR-03.4`) and its result is shown, with a note that the change applies to sessions started from now on.
6. A save never writes personal data into a project-scope file beyond the toggle itself.

### FR-07: Effect on warm bases
1. Every change alters the base prefix, so the next session's first request writes it to cache once. The save screen says so.
2. Warm bases of [feature 01](../01-shared-base-sessions/prd.md) built under the old settings are no longer valid. Whether the command marks them stale itself is `OQ-03`.

---

## 5. Primary User / Execution Flow

1. The developer runs `faber-cache context` in a project folder.
2. The adapter discovers the live base (a few seconds, no model call) and the screen opens: settings first, then the context items, largest first, with a base total.
3. The developer moves to a tool they never use, reads its size, presses space; the footer shows the new estimated total.
4. Enter shows the diff for the user settings file; the developer confirms.
5. The file is backed up and written; the command discovers again and shows "removed, base 61.2K → 48.8K (estimated)".
6. The next session starts with the smaller base.

---

## 6. Edge Cases & Failure Modes

| Case | Behavior |
| :--- | :--- |
| Engine CLI missing or not logged in | Exit with the engine's own error line; nothing written. |
| Discovery times out | Exit with the time-out and the command that was run; nothing written. |
| Discovery reports a non-zero cost | The adapter is wrong for this engine version; exit and report it, do not continue. |
| Settings file is not valid JSON | Show it read-only with the parse error; no save to that file. |
| File changed between read and save | Refuse the save, reload (`FR-06.3`). |
| Item fixed by managed policy | Row shows `[-]` and `managed policy`. |
| Engine version newer than an entry's checked version | Row shows `checked on <version>`; still switchable. |
| Not a terminal | Behave as `--list`. |

---

## 7. Open Questions & Dependencies

| ID | Question | Affects | Status |
| :--- | :--- | :--- | :--- |
| **OQ-01** | App-added items (tools a desktop app adds to its sessions) are not visible to headless discovery. Options: read a pasted `/context` output from such a session; or list them as "app only, not discovered". Recommended: accept a `/context` output file (`--from <file>`) as a second, read-only source | `FR-02`, feature 03 | `Open` |
| **OQ-02** | No verified engine switch removes one skill from the listing. Recommended: show skills with sizes, `switchable: no`, until a switch is verified | `FR-02.4`, feature 03 | `Open`, research |
| **OQ-03** | After a save, mark feature 01 bases of the same engine stale, or only warn? Recommended: warn only in v0.3; feature 01's key gets the tool list hash later | `FR-07` | `Open` |
| **OQ-04** | Default write scope. Recommended: `user`, since the base is per developer and a project file is shared with the team | `FR-01.4` | `Open` |
| **OQ-05** | Command name: `context` or `trim`. Recommended: `context`, since it also shows and turns on | `FR-01` | `Open` |
