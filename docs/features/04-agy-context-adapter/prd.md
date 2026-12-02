---
id: feature.agy-context-adapter.prd
type: prd
feature: agy-context-adapter
status: draft
last_updated: 2026-12-02
---

# Antigravity Context Adapter — Product Requirements Document (PRD)

> **Purpose:** the Antigravity (`agy`) adapter of [feature 02, Context Control](../02-context-control/prd.md): what it can show of an agy session's base, what it can switch, and the research that must come first. Verification: [acceptance_criteria.md](acceptance_criteria.md) (`AC-XX`). Facts: [../../research/2026-12-02-agy-context-surface.md](../../research/2026-12-02-agy-context-surface.md).
>
> **Draft, 2026-12-02.** Research gates `R-01`–`R-04` run before anything is built; their results may change this PRD. Not approved.

---

## 1. Capability Scope Matrix

| Capability | Target Release | Priority | Status |
| :--- | :--- | :--- | :--- |
| **Research spike** (`R-01`–`R-04`) | `v0.4` | `P0` | `Draft` |
| **MCP servers**: list and switch | `v0.4` | `P0` | `Draft` |
| **Global instruction file, built-in skills and plugins**: shown with estimated sizes, read-only | `v0.4` | `P1` | `Draft` |
| **Catalog** of known agy items, CLI and IDE | `v0.4` | `P1` | `Draft` |
| **Built-in tools and live sizes** | later | `P2` | Pending `R-01`, `R-03` |
| **Settings section** | later | `P2` | Pending `R-04`; empty until a setting is verified |

---

## 2. Problem Statement & Value

### 2.1 Problem
Every agy session also starts with a fixed base: the system prompt, tools, MCP servers, built-in skills and the global instruction file. agy reports no sizes, keeps its MCP switch in its own command, and has two surfaces (the `agy` CLI and the Antigravity IDE) whose shared configuration is not known. Independent agy sessions do not share their first-request cache, so every item in the base is paid in full by every session: a smaller base saves on every agy run.

### 2.2 Expected Outcome
`faber-cache context --engine agy` shows the agy base as far as it can be known without a paid run, marks each item's surface (CLI, IDE or both), switches MCP servers through agy's own command, and says plainly which sizes are estimates and which parts are not known yet.

---

## 3. Explicit Non-Goals

- **NG-01:** no paid model runs to measure sizes; estimates come from files the adapter can read.
- **NG-02:** no reading of agy's binary or protobuf state files (`*.pb`, `*.pbtxt`, `*.db`).
- **NG-03:** no editing of the global instruction file; it is shown with its size only.
- **NG-04:** no cache-saving claims: agy sessions do not share a first-request cache.

---

## 4. Functional Requirements

### FR-01: Research spike (before building)
1. `R-01`: is there a zero-cost way to list an agy session's tools and skills (a `/context`-like command, an `init` message in `stream-json` output, or `agy agents`)? Each attempt is recorded with its cost.
2. `R-02`: which file `agy mcp enable|disable` changes, and whether the IDE picks up the change.
3. `R-03`: which tools and skills exist only in the IDE or only in the CLI.
4. `R-04`: whether any agy setting removes a built-in tool or skill, or keeps the system prompt identical across folders.
5. Results are written to `docs/research/` with the agy version and change this PRD before building.

### FR-02: Discovery
1. MCP servers from `agy mcp list` (name, type, enabled), surface from `R-02`.
2. The global instruction file (`~/.gemini/GEMINI.md`) as a `memory-file` item, size `estimated` from its characters.
3. Built-in skills and plugins from the CLI's built-in folders, as read-only items, size `estimated` from the text the skill or plugin declares about itself when it is readable, else `unknown`.
4. Items from `src/catalog/agy.json` (feature 02 `FR-03`), including IDE-only items once `R-03` names them. IDE-only items have surface `desktop`, shown as `(IDE only)`; CLI-only items are shown as `(CLI only)`.
5. The base total is shown as an estimate and says which kinds it leaves out.

### FR-03: Switches
1. MCP server: off with `agy mcp disable <name>`, on with `agy mcp enable <name>`, planned as an engine command step (feature 02 `FR-04.2`) with the file from `R-02` backed up first. When `R-02` shows the command only edits one file, the adapter edits that file directly instead.
2. Built-in skills and plugins: `switchable: no`, reason `no verified switch`, until a research result shows a switch. The global instruction file: `switchable: no`, reason `shown for its size only` (`NG-03`).
3. Only the user scope is supported until `R-02` shows project or local MCP configuration; another scope is refused (feature 02 `FR-04`).

### FR-04: Capabilities
The adapter reports (feature 02 `FR-04.6`): sessions do not share a prompt cache (so the save screen makes no cache statement, feature 02 `FR-08`); no warm bases; the user scope only; surface labels `(IDE only)` and `(CLI only)`; no measure step.

### FR-05: Verify
1. After an MCP change the adapter runs `agy mcp list` again and reports the server's new status.
2. Effects on the IDE are reported as "written, not verifiable from the CLI" unless `R-02` shows the IDE reads the same file.

---

## 5. Edge Cases & Failure Modes

| Case | Behavior |
| :--- | :--- |
| `agy` not on the path | Exit with "Antigravity CLI not found"; nothing written. |
| `agy mcp list` output format changes | Parsing fails with the version and the line it could not read; nothing written. |
| `agy mcp disable` exits with an error | The backed-up file is restored; the error is shown (feature 02 `FR-07`). |
| The global instruction file is missing | No item; nothing else changes. |

---

## 6. Open Questions & Dependencies

| ID | Question | Affects | Status |
| :--- | :--- | :--- | :--- |
| **R-01**–**R-04** | Research gates of `FR-01` | Whole feature | `Open` |
| **OQ-01** | Should the agy adapter wait for a zero-cost listing (`R-01`) before shipping, or ship v0.4 with MCP switching and estimates only? Recommended: ship with MCP and estimates | Scope | `Open`, owner |
