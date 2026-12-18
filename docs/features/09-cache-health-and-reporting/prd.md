---
id: feature.cache-health-and-reporting.prd
type: prd
feature: cache-health-and-reporting
status: approved
last_updated: 2026-12-18
---

# Cache Health and Failure Reporting — Product Requirements Document (PRD)

> **Purpose:** how FaberSEP Cache notices that a cache it believes is warm has dropped or broken, tells the developer at once on the surface they are using, and lets them send the details to the maintainers with one command and one consent, without any automatic telemetry. It also adds Windows to the automated tests and gives Windows testers a short checklist. It covers both Claude Code surfaces, whose behavior differs: the **terminal and runners** ([feature 05](../05-claude-usage/prd.md): packet in the system prompt) and the **desktop app** ([feature 06](../06-claude-desktop-base/prd.md): a morning base and its forks), plus the fork route of [feature 01](../01-shared-base-sessions/prd.md). Verification: [acceptance_criteria.md](acceptance_criteria.md).

---

## 1. Capability Scope Matrix

| Capability | Target Release | Priority | Primary User / Caller | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Health signals (terminal and desktop)** | `v0.6` | `P0 (Must Have)` | Developer with many agents | `Built` |
| **Health warning where the developer looks** | `v0.6` | `P0 (Must Have)` | Developer with many agents | `Built` |
| **`faber-cache report`** | `v0.6` | `P0 (Must Have)` | Developer, maintainer | `Built` |
| **Windows in automated tests** | `v0.6` | `P1 (Should Have)` | Maintainer | `Built` (first Windows CI run pending) |
| **Windows tester checklist** | `v0.6` | `P1 (Should Have)` | Tester on Windows | `Built` |

---

## 2. Problem Statement & Value

### 2.1 Problem
- FaberSEP Cache shows "likely warm until" from the time of the last recorded request. When the cache has dropped for a reason it does not see (Claude Code or the desktop app updated itself, a setting or tool list changed, the account changed, an engine-side eviction), it keeps showing the base or packet as warm. The developer pays a full rewrite on the next fork or session and does not notice.
- On the desktop, a fork whose first request reads close to nothing from cache means the base is gone, but nothing records or shows it.
- Some inputs this tool reads are not a documented format: the fork route reads Claude Code's session files to see fork activity, and the desktop plugin recognizes a fork by the wording of the app's fork note. When either changes in a new version, today's code quietly treats it as "no activity" or "not a fork", with no warning.
- Failures of the tool itself (an exception in a command, a hook or the watcher) reach the developer, if at all, as a raw error in a place they may not look; the maintainers never hear of them.
- No test runs on Windows, though the desktop app runs there.

### 2.2 Expected Outcome
- Each surface checks the signals it actually has and marks the cache as **broken**, **likely dropped** or **unknown** with the reason, instead of claiming it is warm.
- The developer sees the warning where they already look (terminal output and `status`; on the desktop the status band and `status`), with one line saying what to do and how to report it.
- `faber-cache report` writes a redacted diagnostic, shows it in full, and only after the developer's yes opens a GitHub issue (through `gh`, or a prefilled link in the browser). Nothing is sent otherwise.
- Every pull request runs the tests on Windows; Windows testers follow a short checklist and report through the same command.

---

## 3. Explicit Non-Goals

- **NG-01:** no automatic telemetry, crash upload or background sending of any kind (master PRD §6, local only). A report leaves the machine only through `faber-cache report` after the developer's explicit yes.
- **NG-02:** no warning text is ever added to a model's context (no hook output that the model reads, no extra message in the base or a fork). Such text would change the very prefix the cache matches on. Warnings go only to the terminal output, the status band and `status`.
- **NG-03:** no automatic repair: the tool does not start a new base, rebuild a packet or restart a session on its own; it says what to do.
- **NG-04:** no change to feature 05 `NG-06` and feature 06 `NG-04`: the system-prompt route reads no session files, and the desktop plugin reads only the token counts, session IDs, request identities, times and model names of recorded sessions that feature 06 `FR-05.4` allows. The fork route of feature 01, which already reads them, gains a format check (`FR-03`).
- **NG-05:** no Codex or Antigravity health checks in this feature (feature 05 `NG-01`); Antigravity already records `unverified`.
- **NG-06:** no hosted service or issue triage bot; the maintainers read issues on GitHub.

---

## 4. Functional Requirements

### FR-01: Health states and where they are kept
1. A cache entry this tool tracks (a terminal cache key, a desktop base, a fork-route base) has one health state: **ok** (no signal against it), **likely dropped** (a cause outside this tool probably ended it), **broken** (a measured request showed it was not read), or **unknown** (a signal this tool relies on could not be read).
2. Each state other than ok carries its cause in plain words, the time it was found, and the evidence (for example the request's cache read and the expected minimum).
3. The state is kept with the entry in the cache home; it is cleared when a new base or packet write replaces the entry, or when a later request on the same entry proves a read (`FR-02.3`).
4. "Likely warm until" is not shown as warm for an entry in a state other than ok; the state and its cause are shown in its place.

### FR-02: Terminal and runner signals (feature 05 route)
1. **Packet read lost:** a run on the system-prompt route whose key is unchanged and whose previous recorded request is within the lifetime marks the key **broken** when its first request's cache read falls below the key's reference read by at least half the packet's token count. The reference read is the highest first-request cache read recorded on the key in the current stretch. Claude Code's head sits before the packet, so a lost packet shows as a drop of about the packet's size while the head may still be read; comparing with the key's own earlier reads needs no split between the two. Without a reference (the stretch's first run after a write), nothing is flagged. This amends feature 05 `FR-02.6` (no run-time classification) by this one check; feature 05 is updated to say so when this spec is approved. Other runs stay unclassified.
2. **Engine version change:** when the installed Claude Code version differs from the one recorded on the key, the key is shown as **likely dropped** until the next run (which is then a new key, as today).
3. A run whose cache read reaches the reference read again clears a broken state on its key; a new key replaces a likely-dropped one.
4. Interactive `open` sessions are checked only when their usage is reported through a documented output (feature 05 `R-07`); otherwise their state stays as it was and is not inferred.

### FR-03: Fork-route signals (feature 01)
1. Fork runs already flag a read share under the bar (feature 01 `FR-09`); a flagged fork also marks its base **broken** with that evidence.
2. Fork activity read from Claude Code's session files: when the session folder exists but no file can be parsed in the expected form (no file has the line that names its parent), the base is marked **unknown** with the cause "session file format not recognized for Claude Code version X", instead of counting as "no activity". A folder with no files is not a format problem.
3. `doctor` lists the format check result for the installed Claude Code version.

### FR-04: Desktop signals (feature 06 route)
1. **Fork's first request:** from the fork's first-request counts and model that the plugin's `Stop` hook records (feature 06 `FR-05.4`; the band only displays), a fork whose first prompt came before the base's likely-warm end time as kept on the fork's record before that prompt moved it on (feature 06 `FR-03.6`), and whose first request on the base's model writes at least the base's packet token count (for a base with no packet, half the base's last recorded request size) to cache marks the base **broken**: a fork that reads the base writes only its own short part (feature 06 measurements: under about 1K), so a write the size of the packet means the base was written again. The state is set when the hook records the fork's first turn; the band shows it from the records. A fork whose model is unknown is not judged, nor a fork whose first request came after a `/compact` in that fork: the compact replaces the base's history with a summary, so the request writes the summary and the app's context again (measured 37,394 on a ~69K base, [research](../../research/2026-12-18-desktop-guard-and-compact-gates.md) §4) while the base stays warm.
2. **App update:** when the Claude Code version that runs the base or a fork differs from the version recorded at `faber-cache-base` time (research gate `R-02` names where that version is available without reading internal files), the base is shown as **likely dropped**, with the advice to start a new base.
3. **Packet changed:** the existing stale mark (feature 06 `FR-04.3`) is also shown in the status band, not only in `status`.
4. **Keep-warm failure:** a watcher failure (feature 06 `FR-03.3`, already recorded) and a stale heartbeat while keep-warm should be running are shown as health warnings with the same report line.
5. **Fork note not recognized:** a prompt in a session with no fork note that is not the base cannot be told apart from a new session opened without Fork; this is not flagged. Instead, `doctor` shows, for the base, how many forks were counted today, so a day with forks but zero counted is visible (`GAP-01`).

### FR-05: Warning where the developer looks
1. **Terminal:** a `run` or `open` that finds or sets a state other than ok prints one warning line on standard error after its own output: the state, the cause, what to do, and `Report it: faber-cache report`. Standard output and the JSON output of `run` keep their shape; the state is added as a field in the JSON output and the record.
2. **`status`:** each entry shows its health state and cause; when any entry is not ok, the output ends with the report line.
3. **Desktop status band:** a base that is not ok shows the state and cause in place of its "likely warm until", in the alarm color (red) when broken and the warning color (yellow) otherwise (feature 06 `FR-05.7`), with the report line. A fork keeps its own likely-warm time (its own cache) and adds a short mark that its base is not ok. When several warnings apply, the band shows them in this order, each once: health state, likely expired (feature 06 `FR-05.2`), context size (feature 06 `FR-05.6`).
4. **Unhandled errors:** any command, hook or watcher of this tool that fails with an unexpected error prints one line saying what failed, the error's short message, and the report line, and writes the full error with its stack to the cache home's error log. A hook's failure never blocks the developer's prompt.
5. No warning is written into the model's context (`NG-02`).

### FR-06: `faber-cache report`
1. `faber-cache report` gathers: this tool's version; the Claude Code version (and the desktop plugin version when installed); operating system and Node version; the surface (terminal, desktop, fork route); the health states not ok with their evidence; the last 20 entries of the error log, each reduced to allowlisted fields only: time, the failing command or hook by name only (no arguments, which can hold a prompt or path), the error's class and code, and the stack's file and line names (no error message text, which can hold a prompt or file content; the full message stays in the local log); and the records of the last day for the affected entries (token counts, flags, times).
2. It redacts before showing: the home folder path becomes `~`, the project path and the project folder's name become a short hash (the same project gives the same hash), e-mail addresses, user and machine names are removed, and the secret scan of feature 01 `FR-01.5` runs over the text; packet file contents and prompts are never included.
3. It writes the report to a file in the cache home and prints it in full, then asks whether to open a GitHub issue. Without a yes nothing leaves the machine; the developer can attach the file by hand.
4. On yes: when `gh` is installed and logged in, it opens the issue on `fabersep/cache` (desktop plugin failures included) with a label naming the surface (terminal, desktop, fork route) through `gh` and prints its link; otherwise it prints a prefilled new-issue link (title and a short body, with the full report kept in the file to paste, when the body is too long for a link).
5. `faber-cache report --print` only writes and prints the report, with no question (for testers and scripts). The command is also reachable from the desktop through the plugin skill `faber-cache-report`: it runs `--print`, shows the whole report, and opens the issue only after the developer answers yes to that report in the session; with any other answer it sends nothing. When the secret scan cannot run, the report is not offered for sending, only written to the file.

### FR-07: Windows
1. The automated test matrix includes Windows with the current Node line on every pull request.
2. Commands that the plugin skill runs work on Windows: the installation check of the `faber-cache-base` skill does not depend on a shell built-in that only exists on POSIX shells.
3. Features that are not available on Windows (keep-awake) say so once when they apply, as today, and are listed in `doctor`.
4. A Windows tester checklist in the repository lists the steps (install, `faber-cache-base`, a fork, `status`, keep-warm until a time a few minutes ahead) and ends with `faber-cache report --print`; the tester sends that file or runs `faber-cache report`.

---

## 5. Primary User / Execution Flow

```mermaid
flowchart TD
    A["Terminal run/open, desktop prompt, watcher exit, status"] --> B{"Signal against the entry?"}
    B -->|No| C["ok: likely warm until shown"]
    B -->|A measured request lost the packet| D["broken + evidence"]
    B -->|Version changed| E["likely dropped"]
    B -->|Input format not recognized| F["unknown"]
    D --> G["Warning: terminal stderr / status band / status"]
    E --> G
    F --> G
    G --> H["Report it: faber-cache report"]
    H --> I["Redacted file, shown in full"]
    I --> J{"Developer says yes?"}
    J -->|No| K["Nothing sent; file stays local"]
    J -->|Yes| L["gh issue, or prefilled link"]
```

---

## 6. Edge Cases & Failure Modes

| Condition | Expected System Response |
| :--- | :--- |
| **First run of a new key (terminal)** | Not broken: it writes the packet by design and is marked new key (feature 05 `FR-02.6`) |
| **Run more than a lifetime after the last read** | Not broken: shown as expired, as today |
| **Desktop fork switched to another model** | Not broken: a fork on another model writes the base again by design (feature 06 `FR-02.5`); the band says the fork is on another model |
| **Usage not reported (desktop, `open`)** | No inference; the state stays as it was and the band leaves usage out |
| **Session folder missing (fork route)** | No activity, not a format problem |
| **`gh` missing or logged out** | Prefilled link instead; the report file stays |
| **Redaction finds a secret** | The finding is replaced by a marker and the report says how many were removed; the report is still produced |
| **Error log unwritable** | The one-line error is still printed; the report says the log was unavailable |
| **Hook fails during a prompt** | The prompt goes on; the failure is logged and shown in the band and `status` |
| **Report run with nothing wrong** | It still produces a report (versions, platform) with "no health warnings" |

---

## 7. Open Questions & Dependencies

| ID | Question / Dependency | Impact | Status |
| :--- | :--- | :--- | :--- |
| **R-01** | Does the desktop status band's documented input report the last request's usage (cache read, write, input), and can the band or the plugin's hook write a record to the cache home? | `FR-04.1` | `Answered` by feature 06 `FR-05.4` (built 2026-12-12): the `Stop` hook writes each recorded session's counts to the cache home; the band only displays |
| **R-02** | Where can the desktop plugin learn the Claude Code version running a session, without reading internal files (hook input, environment, a command)? | `FR-04.2` | `Partly answered` (2026-12-12): the desktop app passes `CLAUDE_CODE_DESKTOP_APP_VERSION` to the commands a session runs (seen in a session's command environment), and its bundled Claude Code updates with it; `FR-04.2` compares that value. Whether hook commands get it too is checked by the first app update after this build; without it no state is set |
| **R-03** | Can `faber-cache` and the plugin hook run under the desktop app on Windows (command lookup, environment variables naming the session), and does the session file folder name match the rule used on macOS? | `FR-07` | `Open`; answered by the first Windows tester run |
| **GAP-01** | A changed fork note cannot be detected per prompt (`FR-04.5`); only the daily fork count hints at it | `FR-04.5` | Accepted limit |
| **OQ-01** | Which repository receives issues: `fabersep/cache` only, or the desktop plugin's issues there too? Recommended: `fabersep/cache` for both, with a label for the surface | `FR-06.4` | `Closed` (owner, 2026-12-12): accepted as recommended |
| **OQ-02** | Thresholds for "broken": terminal, a drop of half the packet's tokens below the key's reference read; desktop, a fork's first write of at least the packet's tokens. Recommended: accept both; tune after the first measurements | `FR-02.1`, `FR-04.1` | `Closed` (owner, 2026-12-12): accepted as recommended |

---

## 8. Review & Approval Record

> One row per event, appended at the end, never rewritten. **Kind:** `discussion`, `waiver` or `approval`. **Scope:** the requirement and scenario IDs covered, an ID-less item by section and first words, or `whole spec`. **Outcome** of a discussion: `done`, `cap`, `budget`, `stalemate`, `stopped` or `error` (only `done` qualifies); a waiver holds the owner's reason, an approval the approver. **Ledger:** a publishable reference, or `private`. Rules: `rules/documentation-rules.md` §6.

| Date | Kind | Scope | Author model | Reviewer model | Outcome | Ledger |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 2026-12-12 | discussion | whole spec | claude-opus-5-5 | gpt-6.2-sol | budget | private |
| 2026-12-12 | discussion | whole spec | claude-opus-5-5 | gemini-4-neon-medium | done | private |
| 2026-12-12 | approval | whole spec | — | — | approved by the owner, with the recommended answers to `OQ-01` and `OQ-02` | private |
| 2026-12-13 | waiver | FR-05.3 (band color by state, feature 06 `FR-05.7`) | — | — | owner: asked for in a session; no review round needed; approval after the owner's look at the PR | private |
| 2026-12-13 | approval | FR-05.3 (band color by state, feature 06 `FR-05.7`) | — | — | approved by the owner with feature 06 `FR-05.7` | private |
| 2026-12-18 | waiver | FR-04.1 (a fork whose first request follows a `/compact` is not judged), AC-48 | — | — | owner: asked for in a session after a false `broken` mark from a measured compact fork; bug fix, approval at the PR | private |
