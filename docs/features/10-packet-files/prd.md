---
id: feature.packet-files.prd
type: prd
feature: packet-files
status: draft
last_updated: 2026-12-20
---

# Packet Files — Product Requirements Document (PRD)

> **Purpose:** how a developer chooses which project files go into the packet beyond the defaults, sees what is in it, and gets the same packet in every worktree of the project, with no file sent twice. The packet is the same one the terminal route ([feature 05](../05-claude-usage/prd.md)) puts in the system prompt and the desktop base ([feature 06](../06-claude-desktop-base/prd.md)) reads. Verification: [acceptance_criteria.md](acceptance_criteria.md) (`AC-XX`).
>
> **Reconciliation note (2026-12-20):** This feature remains `Draft`. First-run `init`, local candidate discovery, desktop/terminal readiness, repeat-run recovery, and a scoped `faber-cache packet add <file>` command are specified separately in [feature 14](../14-first-run-init/prd.md) without bundling worktree migration (`FR-04`), auto-load rule changes (`FR-05`), the desktop base untracked-content note (`FR-06`), or `packet list`/`remove`/`reset` (`FR-01`, `FR-03`). In shipped behavior (`v0.13.0`), files whose basename is `CLAUDE.md`, `AGENTS.md`, `CLAUDE.local.md`, or `MEMORY.md` — plus files `@import`ed from entry files — are still treated as assumed loaded by the app until `FR-05` is separately discussed and approved.

---

## 1. Capability Scope Matrix

| Capability | Target Release | Priority | Primary User / Caller | Status |
| :--- | :--- | :--- | :--- | :--- |
| **`faber-cache packet`** command: list, add, remove, reset the project's packet files | `v0.7` | `P1` | Developer | `Draft` |
| **One packet list per project**, shared by every git worktree of it | `v0.7` | `P1` | Developer, the desktop app's worktree sessions | `Draft` |
| **"Loaded by the app" decided by where a file is loaded from**, not by its name alone | `v0.7` | `P1` | Every route | `Draft`; `R-01` answered in the terminal |
| **Desktop base note** when the session held other content before the base skill | `v0.7` | `P2` | Developer in the desktop app | `Draft` |
| **Docs**: the three ways to give the base more files, and which to use | `v0.7` | `P1` | Developer | `Draft` |

---

## 2. Problem Statement & Value

### 2.1 Problem
The packet is the memory index, the entry files (`CLAUDE.md`, `AGENTS.md` and what they import) and, for a FaberSEP project, the master PRD and architecture. Developers often want more in it: a feature spec they work on all week, a glossary, an API reference. Today they have three ways, and none is good:

- **Read the files in the session, then run the base skill.** The forks read them from cache, but they are not part of the packet: a change to them does not mark the base as stale, the saving does not count them, the terminal route never sees them, and the next morning has to repeat it by hand.
- **Import them from `CLAUDE.md`.** The app then loads them into every session of the project, including sessions that are not forks and do not need them. The packet already leaves imported files out, so they are not sent twice, but the cost moves to every session.
- **Edit the project's `packet` list in the cache config file by hand.** This is the intended place, but there is no command for it, nothing checks the list until the next run, and the list is keyed by the exact folder: a desktop session in a git worktree of the project gets the default packet, not the edited one.

On top of that, a file counts as "loaded by the app" (and is left out of the desktop packet) when its name is `CLAUDE.md`, `AGENTS.md`, `CLAUDE.local.md` or `MEMORY.md`, wherever it is. Claude Code loads `AGENTS.md` only when an entry file imports it, and a `CLAUDE.md` in a subfolder not at session start (`R-01`). Such a file is then in neither the app's start nor the packet: in a project whose `CLAUDE.md` does not import `AGENTS.md`, the base never sees it.

### 2.2 Expected Outcome
- `faber-cache packet add docs/glossary.md` adds a file to the project's packet, checks the whole packet at once (size, secrets, machine paths) and says what the change costs: the next base or terminal session writes the packet again.
- `faber-cache packet` lists every file with its size, whether it is in the packet or loaded by the app, and whether it is a default or added.
- The same list applies in the main checkout and in every worktree of the project.
- A file is left out of the packet as "loaded by the app" only when the app really loads it at session start.
- A developer who read files into a session before running the base skill is told that they are in this base only, and how to make them permanent.

---

## 3. Explicit Non-Goals

- **NG-01:** no folders or wildcards in `add`; each file is named. A folder is a later step if asked for.
- **NG-02:** no files outside the project folder in `add`; the memory index stays the only default file outside it, and the secret and machine-path scan applies as before.
- **NG-03:** no packet list inside the project folder; the list stays in the cache config file (nothing is written inside the project, master PRD §6).
- **NG-04:** no change to what the app itself loads: this tool does not edit `CLAUDE.md`, its imports or the developer's settings.
- **NG-05:** no MCP tool for editing the packet; agents in a session do not change it.
- **NG-06:** no packet builder from memory, spec and atlas outputs (master PRD §5, "Packet builder", a later feature).

---

## 4. Functional Requirements

### FR-01: List the packet
1. `faber-cache packet` (or `faber-cache packet list`) shows, for the project, every file of the packet in order with: its path, its size in estimated tokens, where it comes from (`default` or `added`), and how it reaches a session: `packet` (sent by this tool) or `loaded by the app` (left out of the desktop packet, excluded and sent by this tool on the terminal route, feature 05 `FR-01`).
2. It also shows files that are missing (listed but not on disk) and files left out by the developer's own exclusions, then the packet's total size against the limit.
3. `--json` gives the same as one JSON object.

### FR-02: Add a file
1. `faber-cache packet add <file> [<file> ...]` adds each file to the end of the project's packet list, in the order given. The first edit of a project with no list starts from the default list (the same files `faber-cache init` would save).
2. Each file must exist, be a file (not a folder) and be inside the project folder after symbolic links are resolved (a link that points outside the project is refused); the path is stored relative to it.
3. A file already in the list is not added again; the command says so.
4. A file the app already loads at session start (`FR-05`) is not added; the command says that it is already in every session and why.
5. The whole new packet passes the same checks as a run before anything is written: size limit, secret scan, machine-path scan. If any check fails, the list is not changed and the command prints the findings.
6. On success it prints the new packet's size and one line: the next base or terminal session writes the packet again once, and a desktop base started before now shows as stale.

### FR-03: Remove a file and reset
1. `faber-cache packet remove <file> [<file> ...]` takes files out of the list, defaults included. A file not in the list is reported, and the others are still removed.
2. The last packet file cannot be removed while nothing else would remain; the command refuses and changes nothing.
3. `faber-cache packet reset` removes the project's list, so the default packet applies again.
4. Remove and reset print the same change line as `FR-02.6`.

### FR-04: One list per project across worktrees
1. The project's packet list is stored under the main checkout of the git repository, so every worktree of it reads and writes the same list (the same rule hand-off files use, feature 08 `FR-01`).
2. A project that is not a git checkout keeps its list under its own folder.
3. A list saved before this feature under a worktree's own folder is still read for that worktree, until the list of the main checkout is edited; `packet` says which list it shows. The first `add` or `remove` in that worktree starts the main checkout's list from that older list, not from the defaults, so no file is lost.
4. Relative paths in the list are read against the folder the command or session runs in, so a worktree gets its own copy of each file, not the main checkout's.

### FR-05: "Loaded by the app" means loaded at session start
1. A file counts as loaded by the app when Claude Code loads it into a session at start: the user's own `CLAUDE.md`, the `CLAUDE.md` and `CLAUDE.local.md` of the project folder and of the folders above it, and every file these import (the same import rules as now). The memory index counts when it is reached that way (`R-01`).
2. A file with an entry-file name in a subfolder of the project is not loaded at start, so it is an ordinary packet file.
3. An `AGENTS.md` counts as loaded by the app only when an entry file imports it: Claude Code does not load it by itself (`R-01`). In a project whose `CLAUDE.md` does not import it, it is an ordinary packet file.
4. The same rule decides what the terminal route excludes from automatic loading (feature 05 `FR-02.2`), so both routes agree on one list.

### FR-06: Desktop base note on untracked content
1. The base skill (feature 06 `FR-02`) checks whether the session already held work before the skill was run: files read, or earlier messages beyond opening the session.
2. If it did, the skill's report adds one line: that content is in this base and its forks only; it is not in the packet, a change to it does not mark the base as stale, and the saving does not count it; to make a file part of every base, run `faber-cache packet add <file>`.
3. The base is recorded the same way either way.

### FR-07: Docs
1. The README and the user guide explain how to add files to the base, and the three ways from §2.1 with when each fits: `packet add` for files every task needs, an import in `CLAUDE.md` for files every session needs (including ones that are not forks), reading a file in one fork for one task.
2. The README answers why a developer would use the base instead of forking any session in the app.

---

## 5. Primary User / Execution Flow

```mermaid
flowchart TD
    A["faber-cache packet add file"] --> B{"Exists, a file, inside the project?"}
    B -->|No| C["Refused, list unchanged"]
    B -->|Yes| D{"Already listed or loaded by the app?"}
    D -->|Yes| E["Said so, not added"]
    D -->|No| F{"Whole new packet passes size, secret and path checks?"}
    F -->|No| G["Findings printed, list unchanged"]
    F -->|Yes| H["List saved under the main checkout"]
    H --> I["New size and the change line: next base or session writes the packet once"]
```

---

## 6. Edge Cases & Failure Modes

| Condition | Expected System Response |
| :--- | :--- |
| **`add` with no file** | Usage line, exit code 1, nothing changed |
| **File missing, a folder, or outside the project** | Refused with the reason, list unchanged |
| **The new packet is over the size limit** | Refused with each file's size, list unchanged |
| **A secret or a machine path in the added file** | Refused with the finding (file and line, never the value), list unchanged |
| **Config file unreadable or invalid JSON** | Refused with one line naming the file; the file is not overwritten |
| **Two `packet` commands at once** | The config write is atomic; the second command works on the first one's result or fails with a clear line, never a half-written file |
| **A listed file is deleted later** | `packet` shows it as missing; runs skip it as now (feature 05 `FR-01.1`) |
| **The developer's own exclusions match an added file** | Added, but listed as excluded, and left out of the packet as now |
| **Project is not a git checkout** | The list is kept under the folder itself (`FR-04.2`) |

---

## 7. Open Questions & Dependencies

| ID | Question / Dependency | Impact | Status |
| :--- | :--- | :--- | :--- |
| **R-01** | Does the current Claude Code load `AGENTS.md` at session start without an import from `CLAUDE.md`, and does it load entry files of the folders above the project? | Decides `FR-05.1` and `FR-05.3` | `Answered` 2026-12-12 in the terminal ([research](../../research/2026-12-12-entry-files-loaded-at-start.md)): `AGENTS.md` only when imported; the folders above, yes; a subfolder's `CLAUDE.md`, not at start. The desktop app is not checked (same engine) |
| **OQ-01** | Should `add` accept a file outside the project (for example a shared glossary in the home folder), still under the machine-path scan? Default: no (`NG-02`). | Scope | `Open` |
| **OQ-02** | Should `packet add` also offer to start a new desktop base when one is active? Default: no, the stale mark and the change line are enough. | UX | `Open` |
| **D-01** | Feature 05 `FR-01` (packet contents and exclusions) and feature 06 `FR-01`, `FR-02` (base skill and desktop packet) are touched by `FR-05` and `FR-06`; their text gets a pointer here when this is approved. | Consistency | `Open` |

---

## 8. Review & Approval Record

> One row per event, appended at the end, never rewritten. **Kind:** `discussion`, `waiver` or `approval`. **Scope:** the requirement and scenario IDs covered, an ID-less item by section and first words, or `whole spec`. **Outcome** of a discussion: `done`, `cap`, `budget`, `stalemate`, `stopped` or `error` (only `done` qualifies); a waiver holds the owner's reason, an approval the approver. **Ledger:** a publishable reference, or `private`. Rules: `rules/documentation-rules.md` §6.

| Date | Kind | Scope | Author model | Reviewer model | Outcome | Ledger |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
