---
id: feature.first-run-init.prd
type: prd
feature: first-run-init
status: verified
last_updated: 2026-12-20
---

# First-Run Setup, Candidate Discovery & Packet Readiness — Product Requirements Document (PRD)

> **Purpose:** Make the first run of `faber-cache init` and subsequent `faber-cache status` checks clear and actionable: show what is assumed loaded by the desktop app versus what will be added to the desktop base, discover eligible local documentation candidates without silently adding them, provide a concrete way to select and save shared documents, and keep `init`, `status`, and desktop base refusal guidance consistent. Verification scenarios live in [acceptance_criteria.md](acceptance_criteria.md).
>
> **Scope relationship:** Scoped against [feature 05](../05-claude-usage/prd.md) (`FR-01`, `FR-06`), [feature 06](../06-claude-desktop-base/prd.md) (`FR-02.4`, `FR-02.9`), and [feature 10](../10-packet-files/prd.md) (`Draft`). Feature 10's unrelated items (git worktree config migration `FR-04`, auto-load rule changes `FR-05`, desktop base untracked-content note `FR-06`, and `packet list`/`remove`/`reset`) remain out of scope here.

---

## 1. Capability Scope Matrix

| Capability | Target Release | Priority | Primary User / Caller | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Project-first `faber-cache init` output and desktop/terminal readiness** | `v0.14` | `P0 (Must Have)` | Developer (terminal) | `Draft` |
| **Bounded, deterministic local documentation candidate discovery** | `v0.14` | `P0 (Must Have)` | Developer (terminal) | `Draft` |
| **Guided selection in `init` and direct `faber-cache packet add <file>`** | `v0.14` | `P0 (Must Have)` | Developer (terminal, scripts) | `Draft` |
| **Repeat-run preservation and recovery from saved empty or memory-only config** | `v0.14` | `P0 (Must Have)` | Developer (terminal) | `Draft` |
| **Consistent readiness and recovery across `init`, `status`, and desktop base refusal** | `v0.14` | `P0 (Must Have)` | Developer (terminal, desktop app) | `Draft` |
| **Launch documentation alignment (README, guide, trust-privacy-cost)** | `v0.14` | `P1 (Should Have)` | Developer | `Draft` |

---

## 2. Problem Statement & Value

### 2.1 Problem
In `v0.13.0`, running `faber-cache init` in a project that does not use the fixed default document paths (`docs/master-prd.md`, `docs/architecture.md`) — for example, a project where only the global FaberSEP Memory index or `CLAUDE.md` is found — prints engine status lines, lists the memory index as the packet, and writes that frozen list into `config.json`. It gives no indication that the desktop base has zero extra shared documents and will refuse to start, does not look for other local documentation files the developer already has, and offers no guided way to choose a shared document. Because `init` pins the discovered list into `config.json`, newly added default documents are ignored on later runs, and `status` reports the full terminal packet without showing whether the desktop subset is ready.

### 2.2 Expected Outcome
- `faber-cache init` leads with the project context: the resolved project folder (config key), what is assumed loaded by the desktop app, which shared documents are selected (with origin and estimated token count), which other eligible project documents are available to include, total shared desktop tokens, desktop base readiness, and the exact next action.
- `faber-cache init` leaves the project's `packet` list unset unless the user explicitly selects files, so built-in defaults stay live as documentation is added later.
- Engine diagnostics are shown after the project context and do not imply that unsupported engines save tokens.
- A developer whose project uses nonstandard documentation filenames sees eligible candidates immediately, can select them interactively in `init` or add them directly with `faber-cache packet add <file>`, and can verify readiness with `faber-cache status`.
- `init`, `status`, and the desktop base refusal share one eligibility classification and one recovery command.

---

## 3. Explicit Non-Goals

- **NG-01 (No worktree config migration):** Storing one packet list under the main git checkout across worktrees stays in [feature 10](../10-packet-files/prd.md) (`FR-04`). Until then, config remains keyed by the project folder path; `init`, `status`, refusal hints, and the guide make that folder scope explicit.
- **NG-02 (No auto-load rule changes):** Shipped "assumed loaded by the app" detection — files named `CLAUDE.md`, `AGENTS.md`, `CLAUDE.local.md`, or `MEMORY.md` (at any depth), plus files `@import`ed from entry files — is unchanged; changing that rule stays in [feature 10](../10-packet-files/prd.md) (`FR-05`).
- **NG-03 (No full packet-editing suite):** `faber-cache packet list`, `packet remove`, and `packet reset` stay in [feature 10](../10-packet-files/prd.md) (`FR-01`, `FR-03`). Only `faber-cache packet add <file> [<file> ...]` is shipped here.
- **NG-04 (No model calls or content printing during discovery):** Candidate discovery is strictly local, bounded, and deterministic. It never prints file contents and never sends documents to any model.
- **NG-05 (No project file edits):** This feature never creates, modifies, or deletes files inside the user's project folder; configuration stays in the cache home (`~/.faber/cache/config.json`).
- **NG-06 (No new paid benchmarks or projected savings tables):** Estimated token counts in CLI output are included, but no new benchmark runs, projected savings tables by packet size, or new percentage claims are added.

---

## 4. Functional Requirements

### FR-01: Project-first `faber-cache init` output and readiness
1. **Lead with project context:** `faber-cache init` displays the project context first: project name and resolved project folder (config key), files assumed loaded by the desktop app, selected shared documents, suggested candidate documents (if any), shared desktop token total, desktop base readiness, and the actionable next step.
2. **Engine diagnostics are secondary:** Engine checks (`claude`, etc.) appear after the project context in a compact secondary section. Engines without a verified cache-saving route (such as `agy` in prefix mode) must not be presented in a way that implies token savings.
3. **Separate terminal packet from desktop subset:**
   - **Assumed loaded by the desktop app:** Lists files treated as auto-loaded under the shipped rule (`MEMORY.md`, `CLAUDE.md`, `AGENTS.md`, `CLAUDE.local.md`, and files `@import`ed from entry files), noting origin where helpful (for example `FaberSEP Memory index`, `imported`, and `check instruction settings` on `AGENTS.md` per feature 06 `FR-02.9`). Never claim that loading by the app was verified.
   - **Shared documents selected:** Lists eligible non-auto-loaded packet files, each with its origin (`default` when matching a built-in default path, `configured` when added by the user — derived against the built-in default list with no config schema change) and approximate token count (`~N tokens`, estimated as `ceil(bytes / 4)`). When none are selected, prints `Shared documents selected: none`.
   - **Skipped, missing, and excluded files:** Files configured or checked that are missing, outside the project boundary, not regular files, or excluded by developer `claudeMdExcludes` are shown distinctly from suggestions and never counted in totals.
   - **Totals and honest expectations:** Shows the total estimated tokens for shared desktop documents (and terminal packet total when terminal includes auto-loaded files). Never imply a warm cache or guaranteed savings. Note neutrally that a small shared packet may save little (without inventing an unmeasured token cutoff).
4. **Readiness states and next action:**
   - **Desktop ready** (at least one eligible non-auto-loaded document and packet passes validation): prints `Desktop base: Ready` and `Next: Start /faber-cache-base in a new desktop Code session.` (alongside terminal usage such as `faber-cache open` or `faber-cache status`). If extra eligible candidates exist, they are listed with an interactive picker in a TTY (`FR-03.1`) or a `faber-cache packet add <file>` hint when non-interactive.
   - **Desktop needs a shared document** (zero eligible non-auto-loaded documents, such as empty, memory-only, or entry-files-only): prints `Desktop base: Needs a shared document`, explains why (for example, `Only the memory index was found. No project document will be added to the desktop base.`), notes that a terminal packet with at least one eligible file (including memory-only or `CLAUDE.md`-only) can still be used on the terminal route, and gives a concrete next step (`FR-03`).
   - **Validation failed** (existing packet exceeds size limit, secret or machine-path scan finds an issue, or `config.json` is unreadable/invalid JSON): clearly distinguishes failed checks from missing content and from config write success; prints findings without secret values, writes no config, and exits with a non-zero code.
5. **CLI flags and JSON output:**
   - `faber-cache init` accepts `--no-input` (disables interactive prompting) and `--json`.
   - `faber-cache init --json` outputs a single JSON object containing the resolved project path, readiness, terminal and desktop file lists (with origin and estimated tokens), assumed app-loaded files, skipped/excluded lists, eligible candidates, omitted-candidate count, engine diagnostics, `configWritten` (`true` only when a user selection is saved; `false` otherwise), and `error` (`null` on success), without prompting for input. On a validation or config error, `init --json` prints one JSON object with `error` set and `configWritten: false`, and exits non-zero.

### FR-02: Bounded, deterministic local candidate discovery
1. **Scope and bounds:** Beyond the fixed default paths, discovery scans the project root (`depth 0`) and common documentation directories (`docs`, `doc`, `documentation`, `spec`, `specs`, `design`, `architecture`, `adr`, `guides`, `wiki`, up to depth 3) for regular `.md`, `.mdx`, and `.txt` files. Scanning stops after a bounded budget of at most 200 inspected candidate-extension regular files (with an additional directory-entry traversal safety cap) so it remains fast on large repositories.
2. **Boundary, deduplication, and exclusion rules:**
   - Resolves the project root and every candidate's real path; never follows or suggests symlinks pointing outside the project root, directories, or special files.
   - Deduplicates visited files by resolved real path (handling symlinks and case-insensitive filesystems such as macOS `Docs/` vs `docs/`).
   - Skips hidden directories (starting with `.`), dependency trees (`node_modules`, `vendor`, `.venv`, `venv`, `__pycache__`), and build/generated trees (`dist`, `build`, `out`, `target`, `coverage`, `.next`, `.nuxt`).
   - Skips files already present in the packet (including `@import`ed files — no duplicates), files matched by developer `claudeMdExcludes`, common non-context files (`CHANGELOG.md`, `LICENSE`, `LICENSE.md`, `CODE_OF_CONDUCT.md`, `.env*`), and any file whose basename is `CLAUDE.md`, `AGENTS.md`, `CLAUDE.local.md`, or `MEMORY.md` at any depth (per shipped rule `NG-02`).
   - Never treats ordinary Markdown links (`[text](path)`) as `@import`s; an ordinary linked doc that is not `@import`ed remains eligible for discovery.
3. **Eligibility validation and omitted count:**
   - Skips empty files and binary files (containing a NUL byte or invalid UTF-8 replacement characters when decoded).
   - Checks that each candidate fits within the configured packet size limit and passes the existing secret and machine-path scan.
   - Files that fail size or secret/machine-path checks are omitted from selectable suggestions (and never have their contents or secret values printed). When one or more candidates are omitted by those checks, `init` prints one neutral count line (for example, `2 documents not suggested (size or secret/machine-path check); run faber-cache packet add <file> to see findings`).
4. **Deterministic ordering and cap:** Eligible candidates are sorted deterministically — documentation directory files before root-level docs (`README.md` last among root docs), tie-broken lexicographically by POSIX relative path — and capped at 10 displayed suggestions.
5. **Unselected by default:** Discovered candidates are displayed under `Other documents you may want to include` (with `○` marker and `~N tokens`) and are never silently added to the packet or written to `config.json` without explicit user action.

### FR-03: Guided selection, direct `packet add`, and recovery
1. **Interactive guided selection in `init`:** When `faber-cache init` runs in an interactive terminal (TTY stdin and stdout, not `CI`, not `--no-input`, not `--json`) and at least one eligible candidate is discovered — whether desktop readiness is `Needs a shared document` or already `Ready` — `init` displays the current selected files and offers an interactive checkbox picker using arrow keys (`↑`/`↓`) to move, `Space` to toggle a candidate, and `Enter` to confirm (with nothing checked, `Enter` skips cleanly).
   - If the user selects one or more candidates, guided selection uses the exact same save and validation rules as `packet add` (`FR-03.3`): when no saved `packet` list exists, it starts from the built-in default files currently present in the project and appends the chosen candidates in display order; when a saved `packet` list already exists (including a legacy saved list), it preserves existing entries and appends the chosen candidates. The whole resulting packet is validated all-or-nothing against the size limit and secret/machine-path scan before saving; on success, `config.json` is written atomically and the updated `Ready` summary is printed.
   - Pressing `Enter` with no candidates checked, pressing `Esc`, or closing input (EOF) skips selection cleanly (exit `0`) without adding suggested files or modifying `config.json`; interrupting with Ctrl-C (SIGINT) exits with code `130` without writing config.
2. **No-input safety:** When stdin or stdout is not a TTY, `CI` is set, or `--no-input` / `--json` is passed, `init` never waits for input or hangs. It prints the exact non-interactive recovery command (`faber-cache packet add <path>`) and finishes cleanly.
3. **Direct add command (`faber-cache packet add <file> [<file> ...] [--project <dir>] [--json]`):**
   - Adds one or more files to the project's `packet` list in `~/.faber/cache/config.json` in the order given.
   - Relative file paths are resolved from the current working directory, must resolve (after symlinks) to a regular file inside the target `--project` folder, and are stored as POSIX paths relative to the project folder.
   - When the project has no saved `packet` list yet, starts from the built-in default files currently present in the project, then appends the added file(s). When the project already has a saved list (including an empty or memory-only list), preserves existing entries and appends the new file(s).
   - **All-or-nothing validation:** Adding multiple files in one command is all-or-nothing. If any given file is refused — missing, not a regular file, resolving outside the project folder, an assumed app-loaded file (basename `CLAUDE.md`, `AGENTS.md`, `CLAUDE.local.md`, or `MEMORY.md`, or an `@import`ed file), matched by developer `claudeMdExcludes` (`OQ-02`), or causing the resulting packet to fail the size limit or secret/machine-path scan — the command writes nothing, lists every reason (file and line for hygiene findings, never secret values), leaves `config.json` unchanged, and exits with code `1`.
   - **Already included:** A file already in the packet (including via `@import`) is a notice, not an error: it is not duplicated, is reported in `skipped` with its reason, and exits `0`. If every given file is already included, nothing is written (`configWritten: false`) and the command exits `0`.
   - On success (at least one new file added), writes `config.json` atomically and prints the updated shared desktop documents, total estimated tokens, desktop readiness, and next step (`faber-cache status` / `/faber-cache-base`).
   - With `--json`, prints one JSON object containing `project`, `added`, `skipped` (array of `{ file, reason }`), `packet`, `desktopReady`, `desktopEstimatedTokens`, `configWritten`, and `error` (`null` on success), with exit `0` on success (including all-already-included) and exit `1` on refusal.
4. **Unsupported `packet` subcommands:** Running `faber-cache packet` with no subcommand or any subcommand other than `add` prints `packet subcommands available: add` and exits with code `2`. Help text lists only `packet add`.
5. **No candidates found:** When no eligible candidates are found and desktop needs a shared document, `init` explains how to add a file later (`faber-cache packet add <path>` or editing the project's `packet` array in `~/.faber/cache/config.json`) and notes when to skip desktop base setup (projects with only a short `CLAUDE.md` and little repeated reading, where `faber-cache context` is still useful).

### FR-04: Live defaults, repeat runs, and recovery from legacy saved config
1. **Keep defaults live on `init`:** When a project has no saved `packet` list and the user does not select candidates during `init`, `init` does not create or modify `config.json` (`configWritten: false`), leaving `packet` unset so built-in defaults continue to be discovered live if the user later adds `docs/architecture.md` or `docs/master-prd.md`.
2. **Preserve custom config:** Re-running `faber-cache init` in a project with an existing saved `packet` list preserves that list and all other project entries and settings in `config.json`.
3. **Escape hatch from a legacy saved empty or memory-only list:** When a project already has a saved `packet` list (for example from an earlier `v0.13.0` run) that yields zero shared desktop documents:
   - `init` never silently overwrites the saved list (`OQ-01`).
   - `init` runs candidate discovery — including built-in default paths (`docs/master-prd.md`, `docs/architecture.md`) if they now exist on disk but are absent from the saved list — and surfaces them clearly with guided selection (in TTY) or `faber-cache packet add <path>` (in non-TTY).
4. **Failure safety:** On any validation error, unreadable `config.json`, or user cancellation (Ctrl-C or skip), existing `config.json` content is left untouched.

### FR-05: Consistency across `init`, `status`, and desktop base refusal
1. **Shared packet classification:** `init`, `status`, and the terminal and desktop packet builders share one non-throwing packet classification step so they always agree on the exact same terminal files, assumed app-loaded files, shared desktop files, skipped entries, excluded entries, and validation findings for a given project.
2. **`faber-cache status` text output:**
   - When the terminal packet builds (including memory-only and `CLAUDE.md`-only packets), `status` shows the resolved project config key, the terminal packet summary, and desktop readiness (`Desktop base: Ready` with shared desktop token count, or `Desktop base: Needs a shared document` with the `faber-cache packet add <file>` hint for this folder), distinguishing assumed app-loaded files from shared desktop documents.
   - When the terminal packet is completely empty (zero files found), `status` keeps its existing non-zero exit code and error structure, updating only the recovery hint text to name `faber-cache packet add <file>` in this folder.
3. **`faber-cache status --json` and MCP `cache_status` backward compatibility:** Preserves every existing top-level and nested field in the JSON status output unchanged whenever the terminal packet builds, adding additive desktop readiness fields under `packet` (`desktopReady`, `desktopFiles`, `appLoadedFiles`, `desktopEstimatedTokens`). The same additive fields and backward-compatibility guarantee apply to the MCP `cache_status` tool, which returns the same status object. On an empty terminal packet, existing non-zero exit behavior is preserved so existing JSON consumers are not broken.
4. **Shared recovery hint and desktop base refusal:** Both the empty-terminal refusal and the empty-desktop refusal use the updated recovery hint naming `faber-cache packet add <file>` in this folder (plus config path). The desktop base refusal also includes the `AGENTS.md` instruction-settings note (feature 06 `FR-02.9`) when `AGENTS.md` is present.

### FR-06: Launch documentation alignment
1. **README structure and fit:** Orders README sections as: opening & animation → Why it exists → Is this for your project? → What it saves → Get started → What goes into the cache? → How to use it → Load less into every session → Long tasks → Updating → remaining references.
2. **Plain-English packet and first-run guide:** Immediately after installation, defines packet in plain English with an optional tree, explains default docs vs `@import` vs Markdown links vs desktop assumed app-loaded files, shows a verified first-run check and recovery using shipped commands (`faber-cache init`, `faber-cache packet add`, `faber-cache status`) plus the `config.json` fallback, notes in `docs/guide.md` that config is per folder (including worktrees) and that once `packet add` saves a custom list later default files are added explicitly, and aligns `docs/guide.md` without duplicating prose.
3. **`context` and `update` accuracy:** Moves "Load less into every session" above hand-off, accurately reflects shipped `faber-cache context` capabilities, leads Updating with `faber-cache update` and `faber-cache update --check`, and corrects `docs/trust-privacy-cost.md` to document the daily anonymous npm registry version check and its opt-outs (`FABER_CACHE_NO_UPDATE_CHECK=1`, `"updateCheck": false`).

---

## 5. Primary User / Execution Flow

```mermaid
flowchart TD
    A["faber-cache init"] --> B["Load config and classify project packet"]
    B --> C{"Existing packet fails size or hygiene check?"}
    C -->|Yes| D["Print findings, write no config, exit non-zero"]
    C -->|No| E["Run bounded deterministic candidate discovery"]
    E --> F["Print project context (config key, assumed app-loaded, shared selected, candidates, totals, readiness) + secondary engine checks"]
    F --> G{"Desktop base ready?"}
    G -->|Yes| H["Preserve config (defaults stay live if unset), print Next: /faber-cache-base"]
    G -->|No| I{"Interactive TTY & candidates found?"}
    I -->|Yes| J["Prompt to pick candidate numbers (re-prompt once on invalid, Enter skips, Ctrl-C exits 130)"]
    J -->|Selected| K["Validate whole packet (size, secrets, machine paths)"]
    K -->|Pass| L["Save config atomically, print Ready + Next step"]
    K -->|Fail| D
    J -->|Skipped| M["Keep config unchanged, print faber-cache packet add hint"]
    I -->|No| M
```

---

## 6. Edge Cases & Failure Modes

| Condition | Expected System Response |
| :--- | :--- |
| **No files at all in project (empty)** | `init` exits `0` without pinning an empty `packet` list, reports zero selected files and `Desktop base: Needs a shared document`, and shows candidates or manual/skip guidance. `status` keeps its non-zero exit with the updated `packet add` hint. |
| **Memory index only (owner case)** | `init` shows `MEMORY.md (FaberSEP Memory index)` under assumed app-loaded, `Shared documents selected: none`, `Desktop base: Needs a shared document`, notes terminal packet validity, leaves `packet` unset if no custom list existed, and offers candidates or `packet add` guidance. |
| **`CLAUDE.md` only** | Same as memory-only: shown under assumed app-loaded; desktop needs a shared document; terminal packet is valid. |
| **Default `docs/architecture.md` with no link in `CLAUDE.md`** | Selected automatically as `default` shared document; `Desktop base: Ready`. |
| **`docs/architecture.md` `@import`ed by `CLAUDE.md` with no other docs** | Treated as assumed loaded by the app (`imported`), no duplicate entry; `Shared documents selected: none`, `Desktop base: Needs a shared document`. |
| **Ordinary Markdown link `[arch](docs/system-design.md)` in `CLAUDE.md`** | Not treated as `@import`; discovered as an eligible candidate (unselected until chosen). |
| **Nested file with entry-file name (e.g. `docs/CLAUDE.md`)** | Skipped by discovery; refused by `packet add` with explanation of shipped basename rule (`NG-02`). |
| **Saved legacy memory-only config, then new docs added later** | Repeat `init` preserves the saved config until the user chooses, surfaces the newly available docs (including default paths), and offers guided selection or `packet add`. |
| **Existing packet fails size or secret/machine-path check during `init`** | Prints findings (file and line, never secret values), writes no config, exits non-zero. |
| **Candidate fails secret, machine-path, binary, symlink-escape, or size check** | Omitted from selectable suggestions; size/hygiene omissions reported as a neutral count line; `packet add` refuses them with findings and leaves `config.json` unchanged. |
| **Developer `claudeMdExcludes` matches a file** | Shown as excluded, omitted from totals and suggestions; `packet add` refuses with explanation (`OQ-02`). |
| **Unreadable or invalid `config.json`** | Refused with one line naming `config.json`, non-zero exit code, file untouched. |
| **Non-interactive stdin/stdout (`CI`, piped, `--no-input`, `--json`)** | Never prompts or hangs; prints exact `faber-cache packet add <path>` command (or JSON). |
| **Invalid interactive selection or Ctrl-C** | Invalid line rejected whole, re-prompted once, then skipped; Ctrl-C exits `130` with `config.json` untouched. |
| **Unsupported `packet` subcommand (e.g. `packet list`, `packet remove`)** | Prints `packet subcommands available: add` and exits `2`. |

---

## 7. Open Questions & Dependencies

| ID | Question / Dependency | Impact | Status |
| :--- | :--- | :--- | :--- |
| **OQ-01** | Legacy saved `packet` lists that contain only default entries (written by `v0.13.0` `init`): should `init` never touch a saved list (default, `FR-04.3`, surfacing new docs for recovery), or automatically drop a legacy default-only key with a notice so defaults become live again? | Repeat-run state | `Answered` (owner, 2026-12-20): no special legacy auto-drop needed; `init` displays existing settings and lets the user interactively pick additional docs with Space/Enter |
| **OQ-02** | When `faber-cache packet add` targets a file matched by developer `claudeMdExcludes`: should it refuse with an explanation (default, `FR-03.3`, since the file cannot reach the desktop base), or add it and list it as excluded (matching Feature 10 draft wording)? | CLI behavior | `Answered` (owner, 2026-12-20): default — refuse with explanation |
| **OQ-03** | Should candidates that fail only the machine-path scan stay hidden behind the neutral count line (default, `FR-02.3`), or be listed individually as needing a fix? | Discovery UX | `Answered` (owner, 2026-12-20): default — neutral count line only |
| **DEP-01** | Reconciles [feature 10](../10-packet-files/prd.md) draft load assumptions with shipped behavior until feature 10 `FR-05` is separately discussed and approved. | Spec consistency | `Done` (reconciliation note added to feature 10) |

---

## 8. Review & Approval Record

> One row per event, appended at the end, never rewritten. **Kind:** `discussion`, `waiver` or `approval`. **Scope:** the requirement and scenario IDs covered, an ID-less item by section and first words, or `whole spec`. **Outcome** of a discussion: `done`, `cap`, `budget`, `stalemate`, `stopped` or `error` (only `done` qualifies); a waiver holds the owner's reason, an approval the approver. **Ledger:** a publishable reference, or `private`. Rules: `rules/documentation-rules.md` §6.

| Date | Kind | Scope | Author model | Reviewer model | Outcome | Ledger |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 2026-12-20 | discussion | whole spec | gemini-4-neon-medium | claude-opus-medium | done | private |
| 2026-12-20 | waiver | FR-01.4, FR-03.1, AC-10, AC-16b, AC-21a, AC-21c | gemini-4-neon-medium | — | owner: Space/arrow interactive picker and prompt when Ready with candidates | private |
| 2026-12-20 | approval | whole spec | gemini-4-neon-medium | — | owner | private |
