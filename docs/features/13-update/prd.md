---
id: feature.update.prd
type: prd
feature: update
status: verified
last_updated: 2026-12-19
---

# Update Command and Update Notice — Product Requirements Document (PRD)

> **Purpose:** Defines the intended behavior, user goals, functional requirements (`FR-XX`), boundaries, and edge cases for this feature (**WHAT** and **WHY**). Verification scenarios live in [acceptance_criteria.md](acceptance_criteria.md).

---

## 1. Capability Scope Matrix

| Capability | Target Release | Priority | Primary User / Caller | Status |
| :--- | :--- | :--- | :--- | :--- |
| **`faber-cache update`: the npm package and the desktop plugin in one command** | `v0.13` | `P0 (Must Have)` | Developer (terminal) | `Implemented` |
| **`faber-cache update --check`: report only** | `v0.13` | `P0 (Must Have)` | Developer, script, agent in a session | `Implemented` |
| **Daily version check and terminal notice** | `v0.13` | `P0 (Must Have)` | Developer (terminal) | `Implemented` |
| **Update notice in the desktop app (status band, base report) and the terminal status line** | `v0.13` | `P1 (Should Have)` | Developer (desktop app, Claude Code terminal) | `Implemented` |

---

## 2. Problem Statement & Value

### 2.1 Problem
FaberSEP Cache ships as two parts that are updated separately: the npm package (the `faber-cache` command) and the desktop plugin `faber-cache-desktop` from the `fabersep-cache` marketplace. The plugin's version always equals the package's version of the same release. Updating today takes three commands:

```bash
npm install -g @fabersep/cache@latest
claude plugin marketplace update fabersep-cache
claude plugin update faber-cache-desktop@fabersep-cache
```

Developers forget the plugin steps, so the plugin and the command drift apart, and nothing tells them a new version exists. Releases are frequent (one per `feat:` or `fix:`), so many developers run an old version with known bugs.

### 2.2 Expected Outcome
- One command, `faber-cache update`, brings both parts to the newest version and says what changed.
- A developer who runs `faber-cache` in a terminal, or starts a desktop base with the plugin, learns of a new version within a day of their next use, without any wait and without breaking any output that a program reads.

---

## 3. Explicit Non-Goals

- **NG-01 (No automatic install):** the tool never installs an update by itself; the notice only names the command.
- **NG-02 (No package manager of its own):** installs made with another package manager (pnpm, yarn, Volta), run through `npx`, from a local checkout, or in a global folder the developer cannot write to are not changed; the command prints what to run instead.
- **NG-03 (No data sent):** the version check sends no project, user, machine or usage data; it is one anonymous read of the package's public npm registry entry, the same request `npm` itself makes. It is not telemetry.
- **NG-04 (No downgrade or pinned version):** `update` always moves to the registry's `latest` version; a chosen or older version is out of scope.
- **NG-05 (Running sessions are not changed):** a desktop base or fork that is already open keeps the plugin it started with; keep-warm watchers already running keep the old version until they end.

---

## 4. Functional Requirements

### FR-01: `faber-cache update` updates the package
- **FR-01.1:** `faber-cache update` reads the newest published version from the npm registry. When it is newer than the running version, it runs the npm global install of `@fabersep/cache@latest`, shows the install's output, and ends the package step with one line `faber-cache <old> → <new>`.
- **FR-01.2:** When the running version is the newest or newer (a local or pre-release build), it installs nothing and prints `faber-cache <version> is up to date`.
- **FR-01.3:** Before installing, it checks that the running `faber-cache` was installed by npm into npm's global folder and that the developer can write to that folder. If not, it installs nothing, prints what to run, and exits with status 1:
  - pnpm: `pnpm add -g @fabersep/cache@latest`; yarn: `yarn global add @fabersep/cache@latest`; Volta: `volta install @fabersep/cache@latest`;
  - `npx`: that `npx @fabersep/cache@latest` always runs the newest version and there is nothing to install;
  - a local checkout or an installer it cannot tell: the npm command, with a note that it may not match how this copy was installed;
  - a global folder that is not writable: the npm command, with a note that the global folder needs write access; it never runs `sudo` or an administrator prompt itself.
- **FR-01.4:** If the install fails (including a file that is in use on Windows), it prints the install's error and the npm command to run by hand, runs no plugin step, and exits with status 1.
- **FR-01.5:** If the registry cannot be reached or answers with something that is not a version, it prints one line saying so, runs no install and no plugin step, and exits with status 2.

### FR-02: `faber-cache update` updates the desktop plugin
- **FR-02.1:** After the package step (installed or already up to date), when the `claude` command is available and the `faber-cache-desktop` plugin of the `fabersep-cache` marketplace is installed with a version older than the newest, it runs the marketplace update, then the plugin update, and prints `plugin <old> → <new>`.
- **FR-02.2:** When the installed plugin is already the newest version, it runs no plugin command and prints `plugin <version> is up to date`.
- **FR-02.3:** When `claude` is not found, or the plugin is not installed, it runs no plugin command and prints one line saying why. This is not an error.
- **FR-02.4:** When a plugin step fails, it prints that step's error and the two plugin commands to run by hand, and exits with status 1; a package already installed stays installed.
- **FR-02.5:** Only when the plugin was updated, it prints: `Open a new desktop session for the new plugin; a running base keeps the old one until you start a new base.`

### FR-03: `faber-cache update --check`
- **FR-03.1:** `faber-cache update --check` reads the registry and prints the running version, the newest version and, when installed, the plugin's version; it installs nothing.
- **FR-03.2:** It exits with status 0 when both the package and the installed plugin are the newest version (or newer), and status 1 when either is older, so scripts can test it.
- **FR-03.3:** When the registry cannot be reached, it prints one line saying so and exits with status 2.
- **FR-03.4:** With `--json`, standard output is exactly one JSON object in every case, including status 2: `running` (string), `latest` (string, or `null` when unknown), `updateAvailable` (boolean: the package is older), `plugin` (`null` when the plugin or `claude` is not found, else an object with `installed` (string) and `updateAvailable` (boolean)), and `error` (`null`, or a one-line message when the registry could not be read). The exit status is the same as without `--json`.

### FR-04: Daily version check
- **FR-04.1:** At most once in 24 hours, a command allowed by FR-04.3 starts the check: a separate background process that reads the newest version from the npm registry with a timeout of at most 2 seconds and stores the result and the check time in a small file under the cache home. A failed or timed-out check stores its time too, so a machine without network does not retry on every command.
- **FR-04.2:** The command that started the check never waits for it: it finishes in the same time as with the check turned off, its output and exit status are unchanged, and any error of the check is dropped silently. The background process opens no window (Windows) and prints nothing.
- **FR-04.3:** The check may be started only by: the commands of the FR-05.1 list, `faber-cache open`, and `faber-cache desktop-base`, each only when run without `--json`. It is never started by the MCP server, the plugin's hooks, the status line command, the keep-warm watchers, the other `desktop-*` commands, `--version` or `--help`; nor when FaberSEP Cache itself started the process (its depth marker is set), when the `CI` environment variable is set, or when the check is turned off (FR-06).
- **FR-04.4:** A stored result that is missing, unreadable or not valid is treated as "never checked"; the next allowed command starts a new check that replaces it whole.

### FR-05: Update notice on the terminal
- **FR-05.1:** The notice is printed only by these commands meant for a person: `init`, `status`, `warm`, `run`, `keep-warm` (and `keep-warm stop`), `stats`, `doctor`, `report`, `context` and `model`. Every other command (including `open`, `handoff`, `update`, `--version`, `--help`, the MCP server, hooks, the status line, watchers and every `desktop-*` command) never prints it.
- **FR-05.2:** When the stored newest version is newer than the running version, one of those commands prints one line to standard error after its own output: `faber-cache <new> is available (you have <old>): run faber-cache update`. Standard output and the exit status are unchanged.
- **FR-05.3:** The notice shows only when standard error is a terminal, never with `--json`, never in a process started by FaberSEP Cache itself, never when `CI` is set, and at most once in 24 hours for the same newest version.

### FR-06: Turning the check off
- **FR-06.1:** The environment variable `FABER_CACHE_NO_UPDATE_CHECK=1` turns off the daily check and every notice of the commands it is set for (terminal notice, status line, the `desktop-base` note). The status band runs inside the app and does not see the commands' environment, so it follows only FR-06.2.
- **FR-06.2:** The setting `updateCheck: false` in the cache home's `config.json` does the same.
- **FR-06.3:** `faber-cache update` and `faber-cache update --check` still read the registry when the check is off, because the developer asked for it.

### FR-07: Update notice in the desktop app and the terminal status line
- **FR-07.1:** `faber-cache desktop-base` writes one note line `update: <text>` to standard error, next to its other notes, when an update line is due by FR-07.3; standard output stays only the packet file paths, and with `--json` no note is written; the `faber-cache-base` skill repeats that text once in its report. It adds no line when the check is off.
- **FR-07.2:** The status band in a base or fork session shows the update line of FR-07.3. The band reads only the stored check result and the installed versions; it makes no network request.
- **FR-07.3:** The update line is one line: when the stored newest version is newer than the installed `faber-cache`: `faber-cache <new> available: run faber-cache update`; otherwise, when the installed plugin is older than the installed `faber-cache`: `plugin <old> is older than faber-cache <new>: run faber-cache update`. When neither holds, there is no line.
- **FR-07.4:** The terminal status line (`faber-cache statusline`) adds a short segment `update <new>` when the stored newest version is newer than the running one; it reads only the stored result and starts no check.
- **FR-07.5:** None of these lines show when the check is turned off: the `desktop-base` note and the status line segment follow FR-06.1 and FR-06.2; the status band follows FR-06.2.

---

## 5. Primary User / Execution Flow

```mermaid
flowchart TD
    A["faber-cache update"] --> B["Read newest version from npm"]
    B -->|unreachable or invalid| X["One line, exit 2"]
    B --> C{"Package older than newest?"}
    C -->|No| D["'up to date'"]
    C -->|Yes| E{"npm global install, writable?"}
    E -->|No| F["Print what to run, exit 1"]
    E -->|Yes| G["npm install -g @fabersep/cache@latest"]
    G -->|fails| F2["Error + npm command, exit 1"]
    G --> H["'old → new'"]
    D --> I{"claude found and plugin installed?"}
    H --> I
    I -->|No| J["'plugin steps skipped: reason'"]
    I -->|Yes, already newest| J2["'plugin up to date'"]
    I -->|Yes, older| K["marketplace update, plugin update"]
    K -->|fails| L["Error + plugin commands, exit 1"]
    K --> M["'plugin old → new' + 'open a new desktop session'"]
```

---

## 6. Edge Cases & Failure Modes

| Condition | Expected System Response |
| :--- | :--- |
| **No network** | `update` and `--check` exit 2 with one line; other commands run as usual, wait for nothing and show no notice; the next check is a day later |
| **Registry answers with something that is not a version** | Treated as a failed check; nothing is stored as newest; `update` exits 2 |
| **Running version newer than the registry's (local build, pre-release)** | No notice; `update` says up to date and installs nothing |
| **Installed with pnpm, yarn, Volta, `npx` or a local checkout** | `update` installs nothing and prints what to run (FR-01.3) |
| **npm global folder needs administrator rights** | `update` installs nothing and prints the command; it never runs `sudo` itself |
| **A file of the running copy is in use (Windows)** | The install fails; `update` prints the error and the npm command (FR-01.4) |
| **`claude` missing, or plugin not installed** | Plugin steps skipped with one line (FR-02.3) |
| **Check-result file missing, unreadable or broken** | Treated as "never checked"; replaced whole by the next check (FR-04.4) |
| **Two commands start at once** | At most a second check is made; the file is written whole, so a reader never sees half of it |
| **Windows** | `npm` and `claude` are started through the platform's command shell so their `.cmd` launchers work; the background check opens no window |

---

## 7. Open Questions & Dependencies

| ID | Question / Dependency | Impact | Status |
| :--- | :--- | :--- | :--- |
| **OQ-01** | Should the terminal status line also show the notice? | UX | `Answered` (author, 2026-12-18): yes, a short segment from the stored result only (FR-07.4) |
| **OQ-02** | How `faber-cache` finds the installed plugin's version: from `claude plugin list` output or from the plugin's manifest in the Claude plugins folder. | Compatibility | `Answered` (2026-12-19): `claude plugin list --json` for `update` and `update --check`; the Claude plugin cache folder for `desktop-base`; `plugin/.claude-plugin/plugin.json` for the status band |
| **OQ-03** | Default of the check: on (as proposed, with the opt-out of FR-06) or off until the developer turns it on. | Privacy | `Answered` (owner, 2026-12-18): on by default, with the opt-outs of FR-06 |
| **OQ-04** | `--check` exit status when the package is newest but the plugin is older | Scripts | `Answered` (author, 2026-12-18): status 1, since `update` would change something (FR-03.2) |
| **DEP-01** | The master PRD's privacy constraint ("local only, no telemetry") names this registry read and its opt-out. | Docs | `Done` (draft line added to the master PRD §6) |

---

## 8. Review & Approval Record

> One row per event, appended at the end, never rewritten. **Kind:** `discussion`, `waiver` or `approval`. **Scope:** the requirement and scenario IDs covered, an ID-less item by section and first words, or `whole spec`. **Outcome** of a discussion: `done`, `cap`, `budget`, `stalemate`, `stopped` or `error` (only `done` qualifies); a waiver holds the owner's reason, an approval the approver. **Ledger:** a publishable reference, or `private`. Rules: `rules/documentation-rules.md` §6.

| Date | Kind | Scope | Author model | Reviewer model | Outcome | Ledger |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 2026-12-18 | discussion | whole spec | claude-opus-5-5 | gemini-4-neon-medium | done | private |
| 2026-12-18 | approval | whole spec | claude-opus-5-5 | — | owner | private |
