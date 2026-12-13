---
id: feature.packet-files.acceptance_criteria
type: acceptance_criteria
feature: packet-files
status: draft
last_updated: 2026-12-12
---

# Packet Files — Acceptance Criteria (BDD)

> **Purpose:** the testable contract for [prd.md](prd.md). Tests run against a temporary cache home and project folders unless a scenario says "manual check" (a person runs it on a named Claude Code version, recorded under `docs/research/`). Discussions and approvals are recorded in the PRD's Review & Approval Record.

---

## 1. Scenario Coverage & Traceability Matrix

| Scenario ID | Requirement | Group | Summary | Status |
| :--- | :--- | :--- | :--- | :--- |
| `AC-01` | `FR-01` | Happy Path | The packet command lists each file with size, origin and route | `Draft` |
| `AC-02` | `FR-01` | Edge Case | Missing and developer-excluded files are listed as such | `Draft` |
| `AC-03` | `FR-01` | Happy Path | The JSON output holds the same list | `Draft` |
| `AC-04` | `FR-02` | Happy Path | Adding a file puts it at the end of the packet and prints the change line | `Draft` |
| `AC-05` | `FR-02` | Happy Path | The first add on a project with no list starts from the default files | `Draft` |
| `AC-06` | `FR-02` | Error Handling | A missing file, a folder or a file outside the project is refused | `Draft` |
| `AC-07` | `FR-02` | Edge Case | A file already listed is not added twice | `Draft` |
| `AC-08` | `FR-02`, `FR-05` | Edge Case | A file the app loads at start is not added | `Draft` |
| `AC-09` | `FR-02` | Error Handling | A file with a secret is refused and the list is unchanged | `Draft` |
| `AC-10` | `FR-02` | Error Handling | An add that takes the packet over the size limit is refused | `Draft` |
| `AC-11` | `FR-02` | Happy Path | After an add, a desktop base started before shows as stale | `Draft` |
| `AC-12` | `FR-03` | Happy Path | Removing a default file takes it out of the packet | `Draft` |
| `AC-13` | `FR-03` | Error Handling | Removing the last packet file is refused | `Draft` |
| `AC-14` | `FR-03` | Happy Path | Reset brings back the default packet | `Draft` |
| `AC-15` | `FR-04` | Happy Path | A file added in one worktree is in the packet of another worktree | `Draft` |
| `AC-16` | `FR-04` | Edge Case | A folder that is not a git checkout keeps its own list | `Draft` |
| `AC-17` | `FR-04` | Edge Case | An older list saved under a worktree's folder is still read there | `Draft` |
| `AC-18` | `FR-05` | Happy Path | A `CLAUDE.md` in a subfolder is a packet file, not loaded by the app | `Draft` |
| `AC-19` | `FR-05` | Happy Path | A file imported from the project's `CLAUDE.md` is left out of the desktop packet | `Draft` |
| `AC-20` | `FR-05` | Happy Path | The terminal route excludes the same files the desktop packet leaves out | `Draft` |
| `AC-21` | `FR-05` | Manual check | Which entry files Claude Code loads at start (`R-01`) | `Passed` in the terminal (2026-12-12); desktop app not checked |
| `AC-26` | `FR-05` | Happy Path | An `AGENTS.md` that `CLAUDE.md` does not import is a packet file | `Draft` |
| `AC-22` | `FR-06` | Happy Path | The base skill reports content read before it as untracked | `Draft` |
| `AC-23` | `FR-06` | Edge Case | A fresh session gets no untracked-content line | `Draft` |
| `AC-24` | `FR-07` | Manual check | The README answers how to add files and why use the base over a plain Fork | `Draft` |
| `AC-25` | `FR-02` | Error Handling | An unreadable config file is not overwritten | `Draft` |

---

## 2. BDD Authoring Rules

1. **Behavior Over Implementation:** observable command output, files and session content only.
2. **Atomic Scenarios:** one outcome per scenario.
3. **Observable Assertions:** exact lines, exit codes and list contents.

---

## 3. Detailed BDD Scenarios

### Group A: Listing

#### Scenario AC-01: The packet command lists each file with size, origin and route
- **GIVEN:** a project with `CLAUDE.md`, `docs/master-prd.md` and `docs/architecture.md`, and no saved list
- **WHEN:** the developer runs `faber-cache packet`
- **THEN:** the output lists the three files in packet order, each with an estimated token count, origin `default`, and route `loaded by the app` for `CLAUDE.md` and `packet` for the other two, followed by the total size and the limit

#### Scenario AC-02: Missing and developer-excluded files are listed as such
- **GIVEN:** a project list naming a file that does not exist, and a developer exclusion matching another listed file
- **WHEN:** the developer runs `faber-cache packet`
- **THEN:** the first file is shown as missing and the second as excluded, and neither counts in the total

#### Scenario AC-03: The JSON output holds the same list
- **GIVEN:** the project of `AC-01`
- **WHEN:** the developer runs `faber-cache packet --json`
- **THEN:** the output is one JSON object with the same files, sizes, origins and routes as the text output

### Group B: Adding

#### Scenario AC-04: Adding a file puts it at the end of the packet and prints the change line
- **GIVEN:** a project with a saved list and a file `docs/glossary.md`
- **WHEN:** the developer runs `faber-cache packet add docs/glossary.md`
- **THEN:** the list ends with `docs/glossary.md`, the output shows the new packet size, and one line says the next base or terminal session writes the packet again once

#### Scenario AC-05: The first add on a project with no list starts from the default files
- **GIVEN:** a project with no saved list and the default files present
- **WHEN:** the developer adds `docs/glossary.md`
- **THEN:** the saved list is the default files found, in their usual order, then `docs/glossary.md`

#### Scenario AC-06: A missing file, a folder or a file outside the project is refused
- **GIVEN:** a project
- **WHEN:** the developer adds a path that does not exist, a folder, a file in a folder above the project, or a symbolic link inside the project that points outside it
- **THEN:** each is refused with its reason, the command exits with a non-zero code, and the saved list is unchanged

#### Scenario AC-07: A file already listed is not added twice
- **GIVEN:** a list that holds `docs/architecture.md`
- **WHEN:** the developer adds `docs/architecture.md` again
- **THEN:** the output says it is already in the packet and the list holds it once

#### Scenario AC-08: A file the app loads at start is not added
- **GIVEN:** a project whose `CLAUDE.md` imports `docs/rules.md`
- **WHEN:** the developer adds `docs/rules.md`
- **THEN:** the output says the app already loads it in every session, and the list is unchanged

#### Scenario AC-09: A file with a secret is refused and the list is unchanged
- **GIVEN:** a file holding an API key
- **WHEN:** the developer adds it
- **THEN:** the output names the file and line of the finding without the key's value, the command exits with a non-zero code, and the list is unchanged

#### Scenario AC-10: An add that takes the packet over the size limit is refused
- **GIVEN:** a packet near the size limit and a file that would take it over
- **WHEN:** the developer adds that file
- **THEN:** the output lists each file's size and the limit, and the list is unchanged

#### Scenario AC-11: After an add, a desktop base started before shows as stale
- **GIVEN:** a current desktop base of the project recorded before the change
- **WHEN:** the developer adds a file and then runs `faber-cache status`
- **THEN:** the base is shown as stale with the note to start a new base

#### Scenario AC-25: An unreadable config file is not overwritten
- **GIVEN:** a cache config file that is not valid JSON
- **WHEN:** the developer adds a file
- **THEN:** the command prints one line naming the config file, exits with a non-zero code, and the config file's content is unchanged

### Group C: Removing and resetting

#### Scenario AC-12: Removing a default file takes it out of the packet
- **GIVEN:** a project with the default packet
- **WHEN:** the developer removes `docs/architecture.md`
- **THEN:** `faber-cache packet` no longer lists it and the change line is printed

#### Scenario AC-13: Removing the last packet file is refused
- **GIVEN:** a list with one file
- **WHEN:** the developer removes it
- **THEN:** the command refuses because the packet would be empty, and the list is unchanged

#### Scenario AC-14: Reset brings back the default packet
- **GIVEN:** a list with an added file and a removed default
- **WHEN:** the developer runs `faber-cache packet reset`
- **THEN:** `faber-cache packet` shows the default files only, each with origin `default`

### Group D: Worktrees

#### Scenario AC-15: A file added in one worktree is in the packet of another worktree
- **GIVEN:** a git repository with two worktrees
- **WHEN:** the developer adds `docs/glossary.md` in the first worktree and runs `faber-cache packet` in the second
- **THEN:** the second worktree's list holds `docs/glossary.md`, read from the second worktree's own copy of the file

#### Scenario AC-16: A folder that is not a git checkout keeps its own list
- **GIVEN:** a project folder that is not inside a git repository
- **WHEN:** the developer adds a file
- **THEN:** the list is saved for that folder and is shown by `faber-cache packet` there

#### Scenario AC-17: An older list saved under a worktree's folder is still read there
- **GIVEN:** a list saved for a worktree's own folder before this feature, and no list for the main checkout
- **WHEN:** the developer runs `faber-cache packet` in that worktree
- **THEN:** the older list is shown, with a line naming which list it is
- **AND WHEN:** the developer adds a file in that worktree
- **THEN:** the main checkout's list is saved as the older list plus the new file

### Group E: Loaded by the app

#### Scenario AC-18: A `CLAUDE.md` in a subfolder is a packet file, not loaded by the app
- **GIVEN:** a list holding `docs/api/CLAUDE.md`, a file the app does not load at start
- **WHEN:** the desktop base command renders the packet
- **THEN:** `docs/api/CLAUDE.md` is one of the packet files the skill reads

#### Scenario AC-19: A file imported from the project's `CLAUDE.md` is left out of the desktop packet
- **GIVEN:** a project whose `CLAUDE.md` imports `docs/rules.md`
- **WHEN:** the desktop base command renders the packet
- **THEN:** `docs/rules.md` is listed as loaded by the app and is not in the packet files

#### Scenario AC-20: The terminal route excludes the same files the desktop packet leaves out
- **GIVEN:** the project of `AC-18` and `AC-19`
- **WHEN:** `faber-cache open --print` shows the session's start
- **THEN:** the files excluded from automatic loading are exactly the files the desktop packet lists as loaded by the app

#### Scenario AC-21: Which entry files Claude Code loads at start (manual check)
- **GIVEN:** the current Claude Code in the terminal and in the desktop app, a project with an `AGENTS.md` not imported from `CLAUDE.md`, and a `CLAUDE.md` in the folder above the project
- **WHEN:** a person opens a new session and asks it to list what it loaded
- **THEN:** the result is recorded under `docs/research/` and `FR-05.1` and `FR-05.3` follow it

#### Scenario AC-26: An `AGENTS.md` that `CLAUDE.md` does not import is a packet file
- **GIVEN:** a project with `CLAUDE.md` and `AGENTS.md`, where `CLAUDE.md` does not import `AGENTS.md`
- **WHEN:** the desktop base command renders the packet
- **THEN:** `AGENTS.md` is one of the packet files the skill reads, and it is not listed as loaded by the app

### Group F: Desktop base note

#### Scenario AC-22: The base skill reports content read before it as untracked
- **GIVEN:** a new desktop session in which the developer read `docs/glossary.md` before running the base skill
- **WHEN:** the base skill reports
- **THEN:** the report has one line saying that content is in this base and its forks only, is not tracked for changes or counted in the saving, and that `faber-cache packet add` makes a file part of every base

#### Scenario AC-23: A fresh session gets no untracked-content line
- **GIVEN:** a new desktop session whose first message runs the base skill
- **WHEN:** the base skill reports
- **THEN:** the report has no untracked-content line

### Group G: Docs

#### Scenario AC-24: The README answers how to add files and why use the base over a plain Fork (manual check)
- **GIVEN:** the README of the released version
- **WHEN:** a person reads it
- **THEN:** it shows how to add a file to the base, says when to use `packet add`, an import in `CLAUDE.md`, or a read in one fork, and answers why the base is better than forking any session
