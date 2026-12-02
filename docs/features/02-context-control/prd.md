---
id: feature.context-control.prd
type: prd
feature: context-control
status: approved
last_updated: 2026-12-02
---

# Context Control — Product Requirements Document (PRD)

> **Purpose:** an engine-neutral command, `faber-cache context`, that shows everything an engine loads into every session before the first message (settings, built-in tools, MCP servers and tools, plugins, skills, agents, memory files) with its size and the surface it belongs to (CLI, desktop app or both), and turns each switchable item on or off in the engine's own configuration. Each engine has an adapter: Claude Code is [feature 03](../03-claude-context-adapter/prd.md), Antigravity is [feature 04](../04-agy-context-adapter/prd.md). Verification: [acceptance_criteria.md](acceptance_criteria.md) (`AC-XX`). Facts: [../../research/2026-12-02-claude-context-discovery.md](../../research/2026-12-02-claude-context-discovery.md).
>
> **Approved by the owner, 2026-12-02,** after a design review with a second model (11 findings, all accepted). Phase 1 (`v0.3`) builds everything below except two items the owner moved to phase 2: desktop-only items beyond those already verified (`OQ-01`, feature 03 `R-04`) and a switch for single skills (`OQ-04`).

---

## 1. Capability Scope Matrix

| Capability | Target Release | Priority | Primary User / Caller | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Item model, catalog and adapter contract** | `v0.3` | `P0` | Adapters | `Approved` |
| **Interactive screen** (`faber-cache context`) | `v0.3` | `P0` | Developer in a terminal | `Approved` |
| **List and JSON output** (`--list`, `--json`) | `v0.3` | `P0` | Developer, scripts | `Approved` |
| **Safe two-way writes** (read, plan, backup, write, verify) | `v0.3` | `P0` | Every adapter | `Approved` |
| **Settings section and reference pages** | `v0.3` | `P0` | Developer | `Approved` |
| **Claude Code adapter** | `v0.3` | `P0` | All of the above | `Approved` ([feature 03](../03-claude-context-adapter/prd.md)) |
| **Antigravity adapter** | `v0.4` | `P1` | All of the above | `Draft`, research gate first ([feature 04](../04-agy-context-adapter/prd.md)) |
| **Codex adapter** | later | `P2` | All of the above | `Planned`, own spec, after Codex is installed |

---

## 2. Problem Statement & Value

### 2.1 Problem
Every session starts with a fixed base: the system prompt, every tool's description, MCP server instructions, the skill listing and the memory files. It is paid on every session's first request and kept in the prompt cache after that. Much of it is never used by a given developer: one built-in tool was measured at about 12K tokens of a 61K base. The developer cannot see the base item by item, some items exist only in the desktop app and never in the CLI (or the other way round), and switches that look like they remove an item (app-side toggles) may not reach the engine at all. Each engine keeps its switches in different places with different syntax.

### 2.2 Expected Outcome
One command shows the whole base of the chosen engine, sized and sorted, with each item marked for the surface it belongs to, whether the developer works in the CLI, the desktop app or both. Space turns an item off or on, enter saves it the way the engine expects, and the command confirms the change by reading the engine again. Settings that decide whether the base stays cacheable are listed apart, each with a plain explanation and a page that explains it in depth.

---

## 3. Explicit Non-Goals

- **NG-01:** no network fetch of the catalog and no catalog edits on the developer's machine. The catalog ships with the package and changes only through the repository (`FR-03`).
- **NG-02:** no changes to app-side or account-side switches (desktop app preferences, claude.ai capabilities); only the engine's own configuration.
- **NG-03:** no per-folder or per-run trimming of a session (a session that keeps only named tools for one job). This command changes persistent configuration.
- **NG-04:** no network calls of its own and no paid model calls. An adapter may run the engine's CLI only in a way its spec shows to cost nothing.
- **NG-05:** no new runtime dependencies (the screen uses Node's own TTY and readline).
- **NG-06:** no overriding of managed (organization) policy; items it fixes are shown read-only.
- **NG-07:** no guessing which surfaces the developer uses (no probing of installed apps). Both surfaces are shown; the developer may filter.

---

## 4. Functional Requirements

### FR-01: Command surface
1. `faber-cache context [--engine claude|agy|codex] [--scope user|project|local] [--surface all|cli|desktop] [--project <dir>]` *(proposed amendment for `v0.4`, pending owner approval: adds `[--timeout <seconds>] [--live-tools]`)* opens the interactive screen when stdout is a terminal.
2. `--list` prints the same content as a table and exits; `--json` prints the item list (`FR-02`) as JSON and exits. Both write nothing.
3. `--engine` defaults to `claude`. An engine with no adapter yet exits with a non-zero code and one line: which engine, that it is planned, and where its spec is.
4. `--scope` picks where writes go; the default is `user`. The screen shows the chosen scope in its header.
5. `--surface` defaults to `all`: every item is shown, with a badge for items that belong to one surface only. `cli` or `desktop` hides the other surface's items; it changes the view only, never what is written.
6. `--measure [<item>]` runs the adapter's zero-cost size measurement (`FR-04.5`) for all unknown sizes or for one item (`FR-02.4`). With an adapter that has no measure step it exits with a non-zero code and one line saying the engine's sizes cannot be measured.
7. *(Proposed amendment for `v0.4`, pending owner approval)* `--live-tools` requests an adapter's optional live built-in tool probe (`FR-04.6`). With an adapter that does not support a separate live probe it exits with a non-zero code and one line saying live tool probing is not supported for that engine. `--timeout <seconds>` overrides the default time-out applied to every engine CLI call the adapter makes.

### FR-02: Item model
Every adapter returns a list of items. Each item has:
1. `engine`, `kind` (`setting`, `builtin-tool`, `mcp-server`, `mcp-tool`, `plugin`, `skill`, `agent`, `memory-file`), `id` and display `name`.
2. `surface`: `cli`, `desktop` or `both`. `desktop` is the engine's graphical app (the Claude desktop app, the Antigravity IDE). Shown after the name with the adapter's label for that surface (Claude Code: `(desktop only)`, `(CLI only)`; Antigravity: `(IDE only)`, `(CLI only)`); `both` has no badge.
3. `state`: `on`, `off`, `inactive` (known to the catalog, not loaded now, not switched off) or `unknown`; and `stateSource`: the file and key, or the command, that decides it, or `default`, or `managed`.
4. `tokens` with `tokensSource`: `measured-live` (the engine reported it now), `measured-diff` (measured by difference, with the engine version), `catalog-measured` (a figure in the catalog, with the version it was measured on), `estimated` (characters divided by 4 of a file the adapter can read, shown with `~`), or `unknown` (shown as `?`). An item that is partly loaded on demand has `deferredTokens` as well, shown apart and not counted in the base total. Sizes measured one by one by difference are not additive: a group total is the engine's own category total when the engine reports one, else the sum of `measured-live` items only.
5. `switchable`: `yes`, or `no` with one reason from this list: `managed policy`, `built into the engine`, `no verified switch`, `shown for its size only`.
6. `group` for display (the MCP server of an MCP tool, the plugin of a skill).
7. `summary`: one plain sentence on what the item is, from the catalog when the item is known, else empty.
8. For `setting` items also: `effect` (what changes in the base and in caching) and `docs` (a reference page path, `FR-06`).

### FR-03: Catalog
1. Each engine has a catalog file in the package (`src/catalog/<engine>.json`) listing the items known to the project: id, name, kind, surface, summary, switch mapping, `verifiedVersion` (the engine version it was checked on) and, optionally, a reference size with the version it was measured on.
2. The catalog is what lets the command show items that discovery cannot see (desktop-only items, switched-off items) and explain every known item in plain words.
3. The catalog changes only through a pull request to the repository, with a note of how each new or changed entry was checked and on which engine version. `npm test` validates its schema and that it holds no personal data (no names, e-mail addresses, home-folder paths, machine or server names).
4. Discovery and catalog are merged per item:
   1. In both: live state and size, catalog surface, summary and switch mapping.
   2. In the catalog only, and switched off in the configuration: `state: off`, from the configuration.
   3. In the catalog only, `surface: desktop`, not switched off: `state: unknown` (a headless run cannot see it), switchable *(proposed amendment for `v0.4`, pending owner approval: switchable when the catalog defines a switch mapping, else `switchable: no` with its catalog reason)*.
   4. In the catalog only, `surface: cli` or `both`, not switched off: `state: inactive` — unless the catalog entry sets optional `alwaysLoaded: true` *(proposed amendment for `v0.4`, pending owner approval)*, in which case `state: on` with `stateSource: catalog (verifiedVersion <version>)` (live discovery still wins whenever live discovery runs).
   5. In discovery only: shown with live data and no summary.
   6. Catalog `verifiedVersion` older than the running engine: the row shows `checked on <version>`; live discovery wins for items it can see; desktop-only items *(proposed amendment for `v0.4`, pending owner approval: with a switch mapping)* stay switchable and their reference size is shown with its version (for example `~12.4K (2.1.332)`).

### FR-04: Adapter contract
An adapter implements four steps:
1. **discover(project, scope):** the item list (`FR-02`), merged with the catalog (`FR-03.4`), the engine version, the base total and the time of discovery.
2. **plan(changes, scope):** the exact steps for a set of toggles, without changing anything. A step is either a **file edit** (shown as a diff of the file) or an **engine command** (shown as the exact command line, with the file it is known to change). A file edit is preferred once research shows which file an engine command edits.
3. **apply(plan):** the writes of `FR-07`.
4. **verify(changes):** discover again and report, per change, whether the item now has the expected state, and the base total before and after. A change discovery cannot see (a desktop-only item) is reported as "written, not verifiable from the CLI".
5. **measure(item?)** (optional): the zero-cost size measurement of `FR-01.6`, for one item or all unknown sizes.
6. **capabilities:** whether the engine's sessions share a prompt cache across sessions (`sharedCache`), whether it has warm bases in [feature 01](../01-shared-base-sessions/prd.md), the scopes it supports, its surface labels, and *(proposed amendment for `v0.4`, pending owner approval)* whether it supports an optional `--live-tools` probe (`liveProbe`).
An adapter that cannot do a step for a kind marks those items `switchable: no` with the reason; it never guesses. A scope the adapter does not support is refused with a non-zero exit and one line.

### FR-05: Interactive screen
1. Two sections, in this order, with a rule between them: **Settings** (`FR-06`), then **Context** (every other item).
2. Context items are grouped by kind (built-in tools, MCP servers with their tools folded under them, plugins with their skills, skills, agents, memory files), each group sorted by size, largest first, with a group total as defined in `FR-02.4`.
3. Each row: a marker (`[x]` on, `[ ]` off, `[?]` unknown, `[.]` inactive, `[-]` not switchable, dimmed), the name with its surface badge, the size (`~` when estimated, `?` when unknown) and, when changed and not saved, a change mark.
4. The line under the list explains the row under the cursor: its `summary`; for a setting also its `effect` and reference page; for a desktop-only item that turning it off has no effect on CLI sessions; for a not-switchable item the reason.
5. Space on a switchable row: `on`, `unknown` and `inactive` become a pending `off`; `off` becomes a pending `on`; space on a pending row returns it to its read state. Space on a not-switchable row changes nothing.
6. Keys: up/down move, space toggles, enter shows the plan (`FR-04.2`) and asks to save, `/` filters by name, `?` shows the keys, `q` quits (asking when there are unsaved changes).
7. The footer shows the live base total now and the estimated total after the pending changes, and, apart from them, the estimated saving of pending desktop-only changes (never subtracted from the live total).

### FR-06: Settings section and reference pages
1. A **setting** is an engine option that changes how the base is built rather than adding or removing an item (on Claude Code: moving per-machine sections out of the system prompt). Settings are listed apart from the context items, never mixed with them.
2. Settings come from the catalog. Each entry has: the key and where it may live, its type and default, surface, `summary`, `effect`, `verifiedVersion` and a reference page.
3. Each setting has a reference page under `docs/reference/<engine-folder>/<setting>.md`, where the folder is `claude-code` for Claude Code and `antigravity` for Antigravity: what it does, what moves where, why it matters for caching, how to set it and check it, trade-offs, and sources with the version they were checked on.
4. An entry is added only with its reference page and a check on a named engine version.

### FR-07: Safe two-way writes
1. The screen shows the state read at open; nothing is assumed.
2. A file edit writes only the keys that changed, keeps every other key and its order, and keeps the file valid.
3. Before any step, the target file is copied to a backup in faber-cache's host-local data folder, named by a hash of the file's path and the time; nothing is written next to the settings file. When the file changed since it was read, the save is refused and the screen reloads.
4. Turning an item on is refused while any other scope still switches it off, naming every such file (on Claude Code, deny rules from all scopes apply together). Turning an item off in a scope that a higher scope turns on is refused, naming that file.
5. After saving, `verify` runs (`FR-04.4`) and its result is shown, with a note that the change applies to sessions started from now on.
6. A project-scope write adds or removes only the switch entry itself (a deny line, a plugin flag). Backups, measured sizes and every other record stay in faber-cache's host-local data folder, never in the project.

### FR-08: Effect on warm bases
This requirement applies only to adapters whose capabilities say the engine's sessions share a prompt cache (`FR-04.6`). For other engines (Antigravity) the save screen makes no cache or warm-base statement.
1. Every change alters the base, so the next session's first request writes it to cache once. The save screen says so.
2. Warm bases of [feature 01](../01-shared-base-sessions/prd.md) in default-prompt mode for the same engine are built with the developer's settings and no longer match after a change; the save screen warns that they rebuild on their next use. Fixed-prompt bases load no settings and are not affected. The command does not change the registry.

---

## 5. Primary User / Execution Flow

1. The developer runs `faber-cache context` in a project folder.
2. The adapter discovers the live base (a few seconds, no paid call), merges the catalog, and the screen opens: settings first, then the context items, largest first, with a base total.
3. The developer moves to `Artifact (desktop only)`, reads that it is the desktop app's page-publishing tool and its reference size, presses space; the footer shows "desktop-only saving ~12.4K".
4. Enter shows the plan: one line added to the user settings file's deny list. The developer confirms.
5. The file is backed up and written; verify reports "written, not verifiable from the CLI" for the desktop-only item.
6. The next desktop session starts without the tool.

---

## 6. Edge Cases & Failure Modes

| Case | Behavior |
| :--- | :--- |
| Engine CLI missing or not logged in | Exit with the engine's own error line; nothing written. |
| Discovery times out | Exit with the time-out and the command that was run; nothing written. |
| Discovery reports a cost | The adapter is wrong for this engine version; exit and report it, do not continue. |
| A configuration file is not valid | Show it read-only with the parse error; no save to that file. |
| File changed between read and save | Refuse the save, reload (`FR-07.3`). |
| Item fixed by managed policy | Row shows `[-]` and `managed policy`. |
| Catalog older than the running engine | Rows show `checked on <version>` (`FR-03.4.6`). |
| A switched-off name is in neither discovery nor catalog | Shown as `off`, `unknown item`, so the developer can remove a stale rule. |
| An engine command step fails | Restore the backup of its target file, report the command's error; later steps are not run. |
| Not a terminal | Behave as `--list`. |

---

## 7. Open Questions & Dependencies

| ID | Question | Affects | Status |
| :--- | :--- | :--- | :--- |
| **OQ-01** | Desktop-only items not in the catalog: import a desktop session's `/context` output (`--from <file>`) as a read-only source | `FR-03` | `Phase 2` (owner, 2026-12-02) |
| **OQ-02** | Sizes stay zero-cost: live reports, catalog figures with their version, estimates from readable files, else unknown; no paid measuring | `FR-02.4` | `Decided` (2026-12-02): no paid measuring |
| **OQ-03** | Command name `context`; default write scope `user`; warn-only for default-prompt warm bases | `FR-01`, `FR-08` | `Decided` (2026-12-02): yes to all three |
| **OQ-04** | No verified engine switch removes one skill from the listing; skills are shown with sizes and `switchable: no` until one is verified | `FR-02.5` | `Phase 2` (owner, 2026-12-02); v0.3 shows skills read-only |
