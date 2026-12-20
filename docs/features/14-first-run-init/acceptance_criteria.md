---
id: feature.first-run-init.acceptance_criteria
type: acceptance_criteria
feature: first-run-init
status: verified
last_updated: 2026-12-20
---

# First-Run Setup, Candidate Discovery & Packet Readiness — Acceptance Criteria (BDD)

> **Purpose:** Testable behavioral contract for [prd.md](prd.md). Tests run against isolated temporary `HOME`, `FABER_CACHE_HOME`, and project folders. Discussions and approvals are recorded in the PRD's **Review & Approval Record** ([prd.md](prd.md)), not here.

---

## 1. Scenario Coverage & Traceability Matrix

| Scenario ID | Requirement | Group | Summary | Status |
| :--- | :--- | :--- | :--- | :--- |
| `AC-01` | `FR-01` | Happy Path | Ready project shows project config key, assumed app-loaded files, shared documents with token estimates, readiness, and next step before engine checks | `Verified` |
| `AC-02` | `FR-01`, `FR-04` | Edge Case | Memory-only project reports `Needs a shared document`, notes terminal packet validity, and does not create or modify `config.json` | `Verified` |
| `AC-03` | `FR-01` | Edge Case | `CLAUDE.md`-only project reports `Needs a shared document` without implying verified loading or guaranteed savings | `Verified` |
| `AC-04` | `FR-01`, `FR-04` | Edge Case | Empty project with no files exits cleanly without creating or modifying `config.json` and shows recovery/skip guidance | `Verified` |
| `AC-05` | `FR-01` | Happy Path | Default `docs/architecture.md` without any link in `CLAUDE.md` is selected as a `default` shared document | `Verified` |
| `AC-06` | `FR-01`, `FR-02` | Edge Case | File `@import`ed from `CLAUDE.md` is shown as assumed app-loaded with no duplicate and leaves desktop unready when no other doc exists | `Verified` |
| `AC-07` | `FR-02` | Edge Case | Ordinary Markdown link in `CLAUDE.md` is not treated as `@import` | `Verified` |
| `AC-08` | `FR-02` | Happy Path | Nonstandard project docs are discovered deterministically, deduplicated, and shown unselected | `Verified` |
| `AC-09` | `FR-02` | Error Handling | Table-driven filtering of unsafe, binary, excluded, oversized, nested entry-named, dependency-tree, and outside-project symlink files, with exact omitted count | `Verified` |
| `AC-10` | `FR-03` | Happy Path | Interactive `init` selection starts from present defaults, appends chosen candidates, validates all-or-nothing, saves exact list, and reports `Ready` | `Verified` |
| `AC-11` | `FR-03` | Edge Case | Non-interactive `init` (`--no-input`, piped stdin, `CI`) does not hang and prints exact `packet add` recovery command without writing config | `Verified` |
| `AC-12` | `FR-03` | Happy Path | `faber-cache packet add` validates, resolves relative paths inside `--project`, saves relative POSIX path, preserves config, and reports updated readiness (text and `--json`) | `Verified` |
| `AC-13` | `FR-03` | Error Handling | Table-driven refusal of invalid, excluded, nested entry-named, secret-bearing, or oversized files in `packet add` without modifying config | `Verified` |
| `AC-14` | `FR-03` | Edge Case | `faber-cache packet add` reports already-included files in `skipped` with exit `0` and refuses assumed app-loaded files with exit `1` | `Verified` |
| `AC-15` | `FR-04` | Happy Path | Repeat `init` preserves custom packet selections and unrelated config entries, and keeps defaults live when unset | `Verified` |
| `AC-16` | `FR-04` | Edge Case | Repeat `init` on a legacy saved memory-only config surfaces newly added docs (including default paths) without silent overwrite | `Verified` |
| `AC-16b` | `FR-03`, `FR-04` | Edge Case | Interactive `init` selection on a legacy saved memory-only config preserves the memory index and appends the chosen doc | `Verified` |
| `AC-17` | `FR-01`, `FR-04` | Error Handling | Unreadable `config.json` or an existing packet failing validation fails non-zero without overwriting config (text and `--json`) | `Verified` |
| `AC-18` | `FR-05` | Happy Path | `init`, `status`, and `desktop-base` report the exact same app-loaded and shared file lists, `status` prints the folder path, and `status --json` / MCP `cache_status` preserve all existing fields | `Verified` |
| `AC-19` | `FR-05` | Happy Path | Empty-terminal and `faber-cache desktop-base` refusals name `faber-cache packet add` in this folder, and desktop refusal includes the `AGENTS.md` note | `Verified` |
| `AC-20` | `FR-01` | Happy Path | `faber-cache init --json` outputs structured readiness, candidates, omitted count, and `configWritten: false` without prompting | `Verified` |
| `AC-21a` | `FR-03` | Edge Case | Interactive `init` skips cleanly when `Enter` (none checked) or `Esc` is pressed without modifying config | `Verified` |
| `AC-21b` | `FR-03` | Error Handling | Interactive `init` exits with code `130` on Ctrl-C (SIGINT) without writing config | `Verified` |
| `AC-21c` | `FR-03` | Happy Path | Interactive `init` on an already-`Ready` project offers the Space/Enter picker for extra candidates and saves only toggled files | `Verified` |
| `AC-22` | `FR-03` | Error Handling | `faber-cache packet` with missing or unsupported subcommand exits `2` and lists only `add` | `Verified` |
| `AC-23` | `FR-06` | Manual check | README, guide, and `docs/trust-privacy-cost.md` match shipped commands, section order, folder/worktree scope, and update-check network disclosure | `Verified` |
| `AC-24` | `FR-03` | Error Handling | `faber-cache packet add` with one valid file and one refused file is all-or-nothing (exits `1`, writes nothing) | `Verified` |
| `AC-25` | `FR-02` | Edge Case | Candidate discovery caps displayed suggestions at 10 in deterministic order | `Verified` |
| `AC-26` | `FR-02` | Edge Case | Candidate discovery skips hidden directories, build trees, and files deeper than depth 3 | `Verified` |
| `AC-27` | `FR-01` | Edge Case | Secondary engine diagnostics do not imply token savings for unsupported engines (`agy` prefix mode) | `Verified` |
| `AC-28` | `FR-01` | Edge Case | Configured packet file that is missing on disk is shown as skipped and excluded from totals | `Verified` |

---

## 2. BDD Authoring Rules

1. **Behavior Over Implementation:** Describe observable CLI output, exit codes, and persisted config files only — never internal variable or function names.
2. **Atomic Scenarios:** Each scenario verifies one concrete outcome (or uses an explicit per-case table where each row asserts one case).
3. **Observable Assertions:** Verify exact status labels, file classifications, non-zero exit codes, and preserved config contents.

---

## 3. Detailed BDD Scenarios

### Group A: Project-First `init` & Readiness

#### Scenario AC-01: Ready project shows project config key, assumed app-loaded files, shared documents with token estimates, readiness, and next step before engine checks
- **GIVEN:** a project containing `CLAUDE.md`, `AGENTS.md`, `docs/architecture.md`, `docs/master-prd.md`, and an extra unselected doc `docs/api.md`
- **WHEN:** the developer runs `faber-cache init --no-input` in the project
- **THEN:** the output leads with the project context and resolved project folder path (before engine diagnostics), lists `CLAUDE.md` and `AGENTS.md` (with the instruction-settings note) under assumed loaded by the desktop app, lists `docs/architecture.md` and `docs/master-prd.md` as selected shared documents with origin `default` and estimated token counts, lists `docs/api.md` under unselected suggestions with a `faber-cache packet add` hint, prints the shared desktop token total, prints `Desktop base: Ready`, and prints the `/faber-cache-base` next step

#### Scenario AC-02: Memory-only project reports `Needs a shared document`, notes terminal packet validity, and does not create or modify `config.json`
- **GIVEN:** a temporary home with `~/.config/faber-memory/state/MEMORY.md` and a project with no default docs, no other docs, and no `config.json`
- **WHEN:** the developer runs `faber-cache init --no-input`
- **THEN:** the output shows `MEMORY.md` under assumed loaded by the desktop app, prints `Shared documents selected: none`, prints `Desktop base: Needs a shared document`, explains that no project document will be added to the desktop base while the terminal packet remains valid, gives manual recovery and skip guidance, and does NOT create or modify `config.json`

#### Scenario AC-03: `CLAUDE.md`-only project reports `Needs a shared document` without implying verified loading or guaranteed savings
- **GIVEN:** a project containing only `CLAUDE.md` (and no other docs or memory index)
- **WHEN:** the developer runs `faber-cache init --no-input`
- **THEN:** `CLAUDE.md` is listed under assumed loaded by the desktop app, `Shared documents selected: none`, `Desktop base: Needs a shared document`, and the output does not claim that loading was verified, that the cache is warm, or that caching will save tokens

#### Scenario AC-04: Empty project with no files exits cleanly without creating or modifying `config.json` and shows recovery/skip guidance
- **GIVEN:** an empty project folder with no memory index, no docs, and no `config.json`
- **WHEN:** the developer runs `faber-cache init --no-input`
- **THEN:** the command exits `0`, does not create `config.json`, reports zero selected files and `Desktop base: Needs a shared document`, and explains how to add a document later or when to skip setup

#### Scenario AC-05: Default `docs/architecture.md` without any link in `CLAUDE.md` is selected as a `default` shared document
- **GIVEN:** a project with `CLAUDE.md` (no `@import` or link) and `docs/architecture.md`
- **WHEN:** the developer runs `faber-cache init --no-input`
- **THEN:** `docs/architecture.md` is selected as a `default` shared document and desktop readiness is `Desktop base: Ready`

#### Scenario AC-06: File `@import`ed from `CLAUDE.md` is shown as assumed app-loaded with no duplicate
- **GIVEN:** a project with `CLAUDE.md` containing `@docs/architecture.md` and no other project documents
- **WHEN:** the developer runs `faber-cache init --no-input`
- **THEN:** `docs/architecture.md` appears once under assumed loaded by the desktop app (marked as imported), is not duplicated under shared documents or suggestions, and desktop readiness is `Desktop base: Needs a shared document`

#### Scenario AC-20: `faber-cache init --json` outputs structured readiness, candidates, omitted count, and `configWritten: false` without prompting
- **GIVEN:** a project with `CLAUDE.md`, an eligible nonstandard doc `docs/system-design.md`, and a secret-bearing doc `docs/secret.md`
- **WHEN:** the developer runs `faber-cache init --json`
- **THEN:** standard output is one valid JSON object containing the resolved project path, assumed app-loaded files, selected shared documents, discovered candidates (`docs/system-design.md`), omitted-candidate count (`1`), desktop readiness (`false`), `configWritten: false`, `error: null`, and engine diagnostics, and the command does not wait for input

#### Scenario AC-27: Secondary engine diagnostics do not imply token savings for unsupported engines
- **GIVEN:** an environment where `agy` is installed alongside `claude`
- **WHEN:** the developer runs `faber-cache init --no-input`
- **THEN:** engine diagnostics appear after the project context and `agy` is not presented as saving tokens (e.g. notes prefix mode / no cache guarantee)

#### Scenario AC-28: Configured packet file that is missing on disk is shown as skipped and excluded from totals
- **GIVEN:** a project whose `config.json` packet list names `docs/architecture.md` (present) and `docs/deleted.md` (missing on disk)
- **WHEN:** the developer runs `faber-cache init --no-input`
- **THEN:** `docs/deleted.md` is listed under skipped/missing files (separate from suggestions) and is not counted in the shared desktop token total

### Group B: Candidate Discovery

#### Scenario AC-07: Ordinary Markdown link in `CLAUDE.md` is not treated as `@import`
- **GIVEN:** a project with `CLAUDE.md` containing `[Design](docs/system-design.md)` (an ordinary Markdown link, not `@docs/system-design.md`) and `docs/system-design.md` on disk
- **WHEN:** the developer runs `faber-cache init --no-input`
- **THEN:** `docs/system-design.md` is NOT listed as assumed loaded by the app and IS suggested as an unselected candidate

#### Scenario AC-08: Nonstandard project docs are discovered deterministically, deduplicated, and shown unselected
- **GIVEN:** a project with `CLAUDE.md`, `docs/system-design.md`, `docs/business-rules.md`, and `README.md`
- **WHEN:** the developer runs `faber-cache init --no-input` twice
- **THEN:** both runs list the same candidates in the same deterministic order (`docs/business-rules.md`, `docs/system-design.md`, then `README.md`), none are added to `config.json`, and none of their file contents are printed

#### Scenario AC-09: Table-driven filtering of ineligible candidates and exact omitted count
- **GIVEN:** a project containing `CLAUDE.md` plus each file below:

| File | Condition | Suggested? | Counted in omitted size/hygiene count? |
| :--- | :--- | :--- | :--- |
| `node_modules/pkg/README.md` | Dependency tree | No | No |
| `docs/secret.md` | Contains an API key | No | Yes |
| `docs/huge.md` | Over the packet byte limit | No | Yes |
| `docs/binary.txt` | Contains NUL bytes | No | No |
| `docs/CLAUDE.md` | Nested entry-file basename | No | No |
| `docs/excluded.md` | Matched by developer `claudeMdExcludes` | No | No |
| `docs/link.md` | Symlink pointing outside the project | No | No |

- **WHEN:** the developer runs `faber-cache init --no-input`
- **THEN:** none of those files appear in the suggested candidates list, no secret value is printed, and the output prints `2 documents not suggested (size or secret/machine-path check)` (counting only `docs/secret.md` and `docs/huge.md`)

#### Scenario AC-25: Candidate discovery caps displayed suggestions at 10 in deterministic order
- **GIVEN:** a project with `CLAUDE.md` and 12 eligible Markdown files `docs/doc-01.md` through `docs/doc-12.md`
- **WHEN:** the developer runs `faber-cache init --no-input`
- **THEN:** exactly 10 candidates (`docs/doc-01.md` through `docs/doc-10.md`) are displayed in lexicographical order

#### Scenario AC-26: Candidate discovery skips hidden directories, build trees, and files deeper than depth 3
- **GIVEN:** a project with `CLAUDE.md`, `.git/notes.md`, `dist/summary.md`, `docs/a/b/ok-depth3.md` (depth 3 from project root), and `docs/a/b/c/too-deep-depth4.md` (depth 4 from project root)
- **WHEN:** the developer runs `faber-cache init --no-input`
- **THEN:** only `docs/a/b/ok-depth3.md` is suggested; the hidden, build-tree, and depth-4 files are omitted

### Group C: Guided Selection & `packet add`

#### Scenario AC-10: Interactive `init` selection starts from present defaults, appends chosen candidates, validates all-or-nothing, saves exact list, and reports `Ready`
- **GIVEN:** a project with `CLAUDE.md`, no saved `packet` list in `config.json`, and eligible candidates `docs/business-rules.md` and `docs/system-design.md`
- **WHEN:** the developer runs `faber-cache init` in interactive mode, toggles `docs/business-rules.md` with `Space`, and confirms with `Enter`
- **THEN:** `config.json` saves the exact project `packet` list `["CLAUDE.md", "docs/business-rules.md"]`, the terminal packet still includes `CLAUDE.md`, `docs/system-design.md` remains unselected, and the output reports `Desktop base: Ready`

#### Scenario AC-11: Non-interactive `init` does not hang and prints exact `packet add` recovery command without writing config
- **GIVEN:** a temporary home with `~/.config/faber-memory/state/MEMORY.md` and a project with no default docs, an eligible candidate `docs/domain.md`, and no saved `packet` list in `config.json`
- **WHEN:** the developer runs `faber-cache init` with closed/piped stdin (or `--no-input` or `CI=1`)
- **THEN:** the command completes immediately without waiting for input, prints `faber-cache packet add docs/domain.md` as the next step, and `config.json` still has no `packet` list for the project

#### Scenario AC-12: `faber-cache packet add` validates, saves relative path, preserves config, and reports updated readiness
- **GIVEN:** a cache config holding another project's settings and a project with `CLAUDE.md` and `docs/system-design.md`
- **WHEN:** the developer runs `faber-cache packet add docs/system-design.md` (and `faber-cache packet add docs/extra.md --json` on a second eligible file)
- **THEN:** `config.json` preserves the other project's settings, saves `docs/system-design.md` as a project-relative POSIX path, and reports the updated shared desktop token total, `Desktop base: Ready`, and next step (and one valid JSON object with `configWritten: true` and `error: null` under `--json`)

#### Scenario AC-13: Table-driven refusal of invalid files in `packet add` without modifying config
- **GIVEN:** a project with a saved config and a developer `claudeMdExcludes` entry matching `docs/excluded.md`
- **WHEN:** the developer runs `faber-cache packet add <path>` for each case below:

| Input `<path>` | Expected exit code | Expected behavior |
| :--- | :--- | :--- |
| `docs/missing.md` | `1` | Refused as missing; `config.json` unchanged |
| `docs` (a directory) | `1` | Refused as not a regular file; `config.json` unchanged |
| `../outside.md` or symlink escaping project | `1` | Refused as outside the project; `config.json` unchanged |
| `docs/excluded.md` | `1` | Refused as excluded by developer settings; `config.json` unchanged |
| `docs/CLAUDE.md` | `1` | Refused as assumed loaded by the app (entry-file basename); `config.json` unchanged |
| `docs/secret.md` | `1` | Refused with file and line finding (no secret value); `config.json` unchanged |
| `docs/huge.md` | `1` | Refused with file sizes and packet limit; `config.json` unchanged |

- **THEN:** each invocation matches its row and leaves `config.json` byte-for-byte unchanged

#### Scenario AC-14: `faber-cache packet add` handles already-included files and assumed app-loaded files distinctly
- **GIVEN:** a project with `CLAUDE.md` (which `@import`s `docs/rules.md`) and `docs/architecture.md` already in the packet
- **WHEN:** (a) the developer runs `faber-cache packet add docs/architecture.md`; and (b) the developer runs `faber-cache packet add docs/rules.md`
- **THEN:** (a) exits `0`, reports `docs/architecture.md` as already included (`skipped` in `--json`), writes nothing (`configWritten: false`), and creates no duplicate; (b) exits `1`, explains `docs/rules.md` is already assumed loaded by the app, and leaves `config.json` unchanged

#### Scenario AC-24: `faber-cache packet add` with one valid file and one refused file is all-or-nothing
- **GIVEN:** a project with `CLAUDE.md`, an eligible file `docs/good.md`, and an assumed app-loaded file `docs/CLAUDE.md`
- **WHEN:** the developer runs `faber-cache packet add docs/good.md docs/CLAUDE.md`
- **THEN:** the command exits `1`, reports the refusal reason for `docs/CLAUDE.md`, writes nothing to `config.json`, and does not add `docs/good.md`

#### Scenario AC-21a: Interactive `init` skips cleanly when `Enter` (none checked) or `Esc` is pressed
- **GIVEN:** a project with `CLAUDE.md` and eligible candidate `docs/domain.md`
- **WHEN:** the developer presses `Enter` without toggling any item (or presses `Esc`) in interactive `init`
- **THEN:** `init` skips cleanly, exits `0`, and leaves `config.json` unchanged

#### Scenario AC-21b: Interactive `init` exits with code `130` on Ctrl-C without writing config
- **GIVEN:** a project with `CLAUDE.md` and eligible candidate `docs/domain.md`
- **WHEN:** the developer sends Ctrl-C (SIGINT) at the interactive `init` selection picker
- **THEN:** `init` exits with code `130` and does not create or modify `config.json`

#### Scenario AC-21c: Interactive `init` on an already-`Ready` project offers the Space/Enter picker for extra candidates
- **GIVEN:** a project with `CLAUDE.md`, `docs/architecture.md`, and extra candidate `docs/api.md`
- **WHEN:** the developer runs `faber-cache init` in interactive mode, toggles `docs/api.md` with `Space`, and confirms with `Enter`
- **THEN:** `config.json` saves `["CLAUDE.md", "docs/architecture.md", "docs/api.md"]` and the output reports `Desktop base: Ready` (and pressing `Enter` without toggling leaves `config.json` unchanged)

#### Scenario AC-22: `faber-cache packet` with missing or unsupported subcommand exits `2` and lists only `add`
- **GIVEN:** any project folder
- **WHEN:** the developer runs `faber-cache packet`, `faber-cache packet list`, or `faber-cache packet remove docs/domain.md`
- **THEN:** each prints `packet subcommands available: add` and exits with code `2`

### Group D: Repeat Runs & Recovery

#### Scenario AC-15: Repeat `init` preserves custom packet selections and unrelated config entries, and keeps defaults live when unset
- **GIVEN:** (a) a project whose `config.json` entry has custom packet `["CLAUDE.md", "docs/system-design.md"]` and custom profile settings; and (b) a second project where `init` ran when only `CLAUDE.md` existed (leaving `packet` unset), and `docs/architecture.md` is created afterwards
- **WHEN:** the developer runs `faber-cache init --no-input` again in each project
- **THEN:** in (a), the custom packet list and profile settings remain unchanged and `docs/system-design.md` is shown as `configured`; in (b), `docs/architecture.md` is picked up live as a `default` shared document and readiness becomes `Desktop base: Ready`

#### Scenario AC-16: Repeat `init` on a legacy saved memory-only config surfaces newly added docs without silent overwrite
- **GIVEN:** a project whose `config.json` entry was previously saved with only `~/.config/faber-memory/state/MEMORY.md`, and the developer later creates `docs/architecture.md` and `docs/domain.md`
- **WHEN:** the developer runs `faber-cache init --no-input`
- **THEN:** the saved list is NOT silently overwritten, `Desktop base: Needs a shared document` is reported, both `docs/architecture.md` and `docs/domain.md` are surfaced as eligible candidates, and `faber-cache packet add` is shown as the recovery command

#### Scenario AC-16b: Interactive `init` selection on a legacy saved memory-only config preserves the memory index and appends the chosen doc
- **GIVEN:** the project of `AC-16` (legacy saved list `["~/.config/faber-memory/state/MEMORY.md"]`, with `docs/architecture.md` and `docs/domain.md` on disk)
- **WHEN:** the developer runs `faber-cache init` in interactive mode and selects `docs/architecture.md`
- **THEN:** `config.json` saves the exact project `packet` list `["~/.config/faber-memory/state/MEMORY.md", "docs/architecture.md"]`, the terminal packet retains the memory index, and the output reports `Desktop base: Ready`

#### Scenario AC-17: Unreadable `config.json` or an existing packet failing validation fails non-zero without overwriting config
- **GIVEN:** (a) a `config.json` file containing malformed JSON; or (b) a project with no saved list whose `CLAUDE.md` contains a secret
- **WHEN:** the developer runs `faber-cache init --no-input`, `faber-cache init --json`, or `faber-cache packet add docs/domain.md`
- **THEN:** each command prints the error or findings (without secret values; under `--json`, one JSON object with `error` set and `configWritten: false`), exits with a non-zero code, and leaves `config.json` unchanged

### Group E: Cross-Command Consistency & Docs

#### Scenario AC-18: `init`, `status`, and `desktop-base` report the exact same app-loaded and shared file lists, and `status --json` / MCP `cache_status` preserve all existing fields
- **GIVEN:** a project with only `~/.config/faber-memory/state/MEMORY.md` and a second project with `CLAUDE.md` and `docs/architecture.md`
- **WHEN:** the developer runs `faber-cache init --no-input`, `faber-cache status`, `faber-cache status --json`, MCP `cache_status`, and `faber-cache desktop-base --json` in each project
- **THEN:** for both projects, `init`, `status`, and `desktop-base` classify the exact same assumed app-loaded and shared files; `status` prints the resolved project folder path; the first reports `Desktop base: Needs a shared document` (`packet.desktopReady: false` in JSON) and the second reports `Desktop base: Ready` (`packet.desktopReady: true` and `docs/architecture.md` in `packet.desktopFiles`), while every pre-existing field of `status --json` and MCP `cache_status` remains present with its existing type

#### Scenario AC-19: Empty-terminal and `faber-cache desktop-base` refusals name `faber-cache packet add` in this folder, and desktop refusal includes the `AGENTS.md` note
- **GIVEN:** (a) an empty project with zero files; and (b) a project with only `CLAUDE.md` and `AGENTS.md`
- **WHEN:** `faber-cache status` runs on (a) and `faber-cache desktop-base` runs on (b)
- **THEN:** (a) exits non-zero with the updated recovery hint naming `faber-cache packet add` in this folder; (b) exits non-zero listing the assumed app-loaded files, noting that `AGENTS.md` loading depends on settings or an import, and naming `faber-cache packet add` in this folder

#### Scenario AC-23: README, guide, and `docs/trust-privacy-cost.md` match shipped commands and disclosures (manual check)
- **GIVEN:** the updated `README.md`, `docs/guide.md`, and `docs/trust-privacy-cost.md`
- **WHEN:** a reviewer inspects them against the shipped CLI
- **THEN:** README follows the target section order, every command shown is shipped and verified, internal anchor links resolve, the guide documents per-folder/worktree config scope and saved-list behavior after `packet add`, `faber-cache context` capabilities match code, and `docs/trust-privacy-cost.md` accurately documents the daily npm registry version check and its opt-outs
