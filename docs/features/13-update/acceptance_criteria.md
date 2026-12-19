---
id: feature.update.acceptance_criteria
type: acceptance_criteria
feature: update
status: verified
last_updated: 2026-12-19
---

# Update Command and Update Notice — Acceptance Criteria (BDD)

> **Purpose:** Defines the testable behavioral contract for the update command and the update notice using atomic **GIVEN / WHEN / THEN** scenarios. Discussions and approvals of these scenarios are recorded in the PRD's **Review & Approval Record** ([prd.md](prd.md)), not here.

Unless a scenario says otherwise: the running `faber-cache` is 0.12.0, installed with npm into a writable global folder; the registry's newest version is 0.13.0; the check is on; standard error is a terminal; `CI` is not set; the process was not started by FaberSEP Cache.

---

## 1. Scenario Coverage & Traceability Matrix

| Scenario ID | Requirement | Group | Summary | Status |
| :--- | :--- | :--- | :--- | :--- |
| `AC-01` | `FR-01.1` | Happy Path | Newer version installed, `0.12.0 → 0.13.0` | `Verified` |
| `AC-02` | `FR-01.2` | Happy Path | Already newest: nothing installed | `Verified` |
| `AC-03` | `FR-01.2` | Edge Case | Running newer than registry: nothing installed | `Verified` |
| `AC-04` | `FR-01.3` | Edge Case | pnpm install: pnpm command printed, exit 1 | `Verified` |
| `AC-05` | `FR-01.3` | Edge Case | `npx` run: says nothing to install | `Verified` |
| `AC-06` | `FR-01.3` | Edge Case | Global folder not writable: npm command, no `sudo` | `Verified` |
| `AC-07` | `FR-01.4` | Error Handling | Install fails: error, npm command, exit 1 | `Verified` |
| `AC-08` | `FR-01.4` | Error Handling | Install fails: no plugin command runs | `Verified` |
| `AC-09` | `FR-01.5` | Error Handling | Registry unreachable: one line, exit 2, nothing run | `Verified` |
| `AC-10` | `FR-02.1` | Happy Path | Older plugin updated, `plugin 0.12.0 → 0.13.0` | `Verified` |
| `AC-11` | `FR-02.5` | Happy Path | Plugin updated: new-session line printed | `Verified` |
| `AC-12` | `FR-02.2`, `FR-02.5` | Edge Case | Plugin already newest: no plugin command, no new-session line | `Verified` |
| `AC-13` | `FR-02.3` | Edge Case | Plugin not installed: skipped, exit 0 | `Verified` |
| `AC-14` | `FR-02.3` | Edge Case | `claude` not found: skipped, exit 0 | `Verified` |
| `AC-15` | `FR-02.4` | Error Handling | Plugin step fails: error and plugin commands, exit 1 | `Verified` |
| `AC-16` | `FR-02.4` | Error Handling | Plugin step fails: new package stays installed | `Verified` |
| `AC-17` | `FR-03.1`, `FR-03.2` | Happy Path | `--check`, package older: versions shown, exit 1, nothing installed | `Verified` |
| `AC-18` | `FR-03.2` | Happy Path | `--check`, all newest: exit 0 | `Verified` |
| `AC-19` | `FR-03.2` | Edge Case | `--check`, only plugin older: exit 1 | `Verified` |
| `AC-20` | `FR-03.3` | Error Handling | `--check`, registry unreachable: exit 2 | `Verified` |
| `AC-21` | `FR-03.4` | Happy Path | `--check --json`: one object with the named fields | `Verified` |
| `AC-22` | `FR-03.4` | Edge Case | `--check --json`, plugin not found: `plugin` is null | `Verified` |
| `AC-23` | `FR-03.4` | Error Handling | `--check --json`, registry unreachable: one object with `error`, exit 2 | `Verified` |
| `AC-24` | `FR-04.1` | Happy Path | One check in 24 hours | `Verified` |
| `AC-25` | `FR-04.1` | Edge Case | Failed check not retried within 24 hours | `Verified` |
| `AC-26` | `FR-04.2` | Edge Case | Slow registry: command does not wait | `Verified` |
| `AC-27` | `FR-04.2` | Edge Case | Check error: command output and status unchanged | `Verified` |
| `AC-28` | `FR-04.3` | Happy Path | `desktop-base` starts the check | `Verified` |
| `AC-29` | `FR-04.3` | Edge Case | MCP server: no check | `Verified` |
| `AC-30` | `FR-04.3` | Edge Case | Plugin hook: no check | `Verified` |
| `AC-31` | `FR-04.3` | Edge Case | Status line: no check | `Verified` |
| `AC-32` | `FR-04.3` | Edge Case | Keep-warm watcher: no check | `Verified` |
| `AC-33` | `FR-04.3` | Edge Case | Started by FaberSEP Cache: no check | `Verified` |
| `AC-34` | `FR-04.3` | Edge Case | `CI` set: no check | `Verified` |
| `AC-63` | `FR-04.3` | Edge Case | `--json` run: no check | `Verified` |
| `AC-35` | `FR-04.4` | Error Handling | Broken result file: treated as never checked, replaced | `Verified` |
| `AC-36` | `FR-05.2` | Happy Path | Notice line on standard error, standard output unchanged | `Verified` |
| `AC-37` | `FR-05.1` | Edge Case | `open`: no notice | `Verified` |
| `AC-38` | `FR-05.1` | Edge Case | MCP server: output only protocol messages | `Verified` |
| `AC-39` | `FR-05.1` | Edge Case | `desktop-base`: no terminal notice line | `Verified` |
| `AC-40` | `FR-05.1` | Edge Case | `--version`: no notice | `Verified` |
| `AC-41` | `FR-05.1` | Edge Case | `update` and `update --check`: no extra notice | `Verified` |
| `AC-42` | `FR-05.3` | Edge Case | At most once a day | `Verified` |
| `AC-43` | `FR-05.3` | Edge Case | Standard error not a terminal: no notice | `Verified` |
| `AC-44` | `FR-05.3` | Edge Case | `--json`: no notice | `Verified` |
| `AC-45` | `FR-05.3` | Edge Case | `CI` set: no notice | `Verified` |
| `AC-46` | `FR-05.2` | Edge Case | Running newer than stored newest: no notice | `Verified` |
| `AC-47` | `FR-06.1` | Happy Path | Environment opt-out: no check | `Verified` |
| `AC-48` | `FR-06.1` | Happy Path | Environment opt-out: no notice | `Verified` |
| `AC-49` | `FR-06.2` | Happy Path | Config opt-out: no check | `Verified` |
| `AC-50` | `FR-06.3` | Happy Path | Opt-out: `update --check` still reads the registry | `Verified` |
| `AC-51` | `FR-06.3` | Happy Path | Opt-out: `update` still reads the registry | `Verified` |
| `AC-52` | `FR-07.1` | Happy Path | `desktop-base` writes the `update:` note to standard error | `Verified` |
| `AC-53` | `FR-07.1` | Happy Path | Base skill report repeats the update text | `Verified` |
| `AC-54` | `FR-07.2`, `FR-07.3` | Happy Path | Band shows the package update line | `Verified` |
| `AC-55` | `FR-07.2` | Edge Case | Band makes no network request | `Verified` |
| `AC-56` | `FR-07.3` | Happy Path | Plugin older than command: band shows plugin line | `Verified` |
| `AC-57` | `FR-07.3` | Edge Case | Both apply: only the package update line | `Verified` |
| `AC-58` | `FR-07.3` | Happy Path | Plugin older: `desktop-base` note names the plugin | `Verified` |
| `AC-59` | `FR-07.4` | Happy Path | Status line shows `update 0.13.0` | `Verified` |
| `AC-60` | `FR-07.5` | Edge Case | Opt-out hides the band line | `Verified` |
| `AC-61` | `FR-07.5` | Edge Case | Opt-out: no `update:` note from `desktop-base` | `Verified` |
| `AC-62` | `FR-07.5` | Edge Case | Opt-out hides the status line segment | `Verified` |

---

## 2. BDD Authoring Rules

1. **Behavior Over Implementation:** Describe observable user, CLI, API, or agent outcomes — never internal variable names, private functions, or class internals.
2. **Atomic Scenarios:** Each scenario verifies **one** concrete outcome. Split multi-step workflows into separate scenarios.
3. **Observable Assertions:** Replace vague assertions (*"works properly"*) with concrete results (*"exits with status 0 and outputs a valid JSON report containing..."*).

---

## 3. Detailed BDD Scenarios

### Group A: `faber-cache update` — package

#### Scenario AC-01: Newer version installed
- **GIVEN:** the default setup
- **WHEN:** the developer runs `faber-cache update`
- **THEN:** the npm global install of `@fabersep/cache@latest` runs and the package step ends with `faber-cache 0.12.0 → 0.13.0`

#### Scenario AC-02: Already newest
- **GIVEN:** the running version and the registry's newest are both 0.13.0
- **WHEN:** the developer runs `faber-cache update`
- **THEN:** no install runs and the output says `faber-cache 0.13.0 is up to date`

#### Scenario AC-03: Running newer than the registry
- **GIVEN:** the running version is 0.14.0-dev and the registry's newest is 0.13.0
- **WHEN:** the developer runs `faber-cache update`
- **THEN:** no install runs and the output says `faber-cache 0.14.0-dev is up to date`

#### Scenario AC-04: pnpm install
- **GIVEN:** the running copy was installed with pnpm
- **WHEN:** the developer runs `faber-cache update`
- **THEN:** no install runs, the output names `pnpm add -g @fabersep/cache@latest`, and the exit status is 1

#### Scenario AC-05: `npx` run
- **GIVEN:** the running copy was started through `npx`
- **WHEN:** the developer runs `faber-cache update`
- **THEN:** no install runs and the output says that `npx @fabersep/cache@latest` always runs the newest version

#### Scenario AC-06: Global folder not writable
- **GIVEN:** the running copy was installed with npm into a global folder the developer cannot write to
- **WHEN:** the developer runs `faber-cache update`
- **THEN:** no install and no `sudo` run, the output names the npm command and says the folder needs write access, and the exit status is 1

#### Scenario AC-07: Install fails
- **GIVEN:** the npm install exits with an error
- **WHEN:** the developer runs `faber-cache update`
- **THEN:** the install's error and the npm command are shown and the exit status is 1

#### Scenario AC-08: No plugin step after a failed install
- **GIVEN:** the plugin is installed and the npm install exits with an error
- **WHEN:** the developer runs `faber-cache update`
- **THEN:** no plugin command runs

#### Scenario AC-09: Registry unreachable
- **GIVEN:** the registry cannot be reached
- **WHEN:** the developer runs `faber-cache update`
- **THEN:** one line says the registry could not be reached, no install or plugin command runs, and the exit status is 2

### Group B: `faber-cache update` — desktop plugin

#### Scenario AC-10: Older plugin updated
- **GIVEN:** `claude` is on the path and the plugin 0.12.0 is installed
- **WHEN:** the developer runs `faber-cache update`
- **THEN:** the marketplace update and then the plugin update run, and the output shows `plugin 0.12.0 → 0.13.0`

#### Scenario AC-11: New-session line after a plugin update
- **GIVEN:** `claude` is on the path and the plugin 0.12.0 is installed
- **WHEN:** the developer runs `faber-cache update`
- **THEN:** the output holds the line about opening a new desktop session

#### Scenario AC-12: Plugin already newest
- **GIVEN:** `claude` is on the path and the plugin 0.13.0 is installed
- **WHEN:** the developer runs `faber-cache update`
- **THEN:** no plugin command runs, the output says `plugin 0.13.0 is up to date`, and the new-session line is not printed

#### Scenario AC-13: Plugin not installed
- **GIVEN:** `claude` is on the path and the plugin is not installed
- **WHEN:** the developer runs `faber-cache update`
- **THEN:** no plugin command runs, one line says the plugin is not installed, and the exit status is 0

#### Scenario AC-14: `claude` not found
- **GIVEN:** no `claude` command can be found
- **WHEN:** the developer runs `faber-cache update`
- **THEN:** no plugin command runs, one line says `claude` was not found, and the exit status is 0

#### Scenario AC-15: Plugin step fails
- **GIVEN:** the plugin 0.12.0 is installed and the plugin update command exits with an error
- **WHEN:** the developer runs `faber-cache update`
- **THEN:** the error and both plugin commands are shown and the exit status is 1

#### Scenario AC-16: Package kept after a plugin failure
- **GIVEN:** the plugin 0.12.0 is installed and the plugin update command exits with an error
- **WHEN:** the developer then runs `faber-cache --version`
- **THEN:** it prints 0.13.0

### Group C: `faber-cache update --check`

#### Scenario AC-17: Package older
- **GIVEN:** the default setup
- **WHEN:** the developer runs `faber-cache update --check`
- **THEN:** the output shows 0.12.0 and 0.13.0, nothing is installed, and the exit status is 1

#### Scenario AC-18: All newest
- **GIVEN:** the running version and the plugin are 0.13.0, the registry's newest is 0.13.0
- **WHEN:** the developer runs `faber-cache update --check`
- **THEN:** the exit status is 0

#### Scenario AC-19: Only the plugin older
- **GIVEN:** the running version is 0.13.0, the plugin 0.12.0 is installed, the registry's newest is 0.13.0
- **WHEN:** the developer runs `faber-cache update --check`
- **THEN:** the exit status is 1

#### Scenario AC-20: Registry unreachable
- **GIVEN:** the registry cannot be reached
- **WHEN:** the developer runs `faber-cache update --check`
- **THEN:** one line says the registry could not be reached and the exit status is 2

#### Scenario AC-21: JSON output
- **GIVEN:** the plugin 0.12.0 is installed
- **WHEN:** the developer runs `faber-cache update --check --json`
- **THEN:** standard output is one JSON object with `running` "0.12.0", `latest` "0.13.0", `updateAvailable` true, `plugin` with `installed` "0.12.0" and `updateAvailable` true, and `error` null

#### Scenario AC-22: JSON without the plugin
- **GIVEN:** the plugin is not installed
- **WHEN:** the developer runs `faber-cache update --check --json`
- **THEN:** the JSON object's `plugin` is null

#### Scenario AC-23: JSON when the registry is unreachable
- **GIVEN:** the registry cannot be reached
- **WHEN:** the developer runs `faber-cache update --check --json`
- **THEN:** standard output is one JSON object with `latest` null and a one-line `error`, and the exit status is 2

### Group D: Daily check

#### Scenario AC-24: One check in 24 hours
- **GIVEN:** no check was made in the last 24 hours
- **WHEN:** the developer runs `faber-cache status` twice within an hour
- **THEN:** the registry is read once and the result is stored with its time

#### Scenario AC-25: Failed check not retried
- **GIVEN:** the last check failed 10 minutes ago
- **WHEN:** the developer runs `faber-cache status`
- **THEN:** the registry is not read

#### Scenario AC-26: Slow registry
- **GIVEN:** no check was made today and the registry takes 30 seconds to answer
- **WHEN:** the developer runs `faber-cache status`
- **THEN:** the command finishes without waiting for the registry, in the same time as with the check turned off

#### Scenario AC-27: Check error does not change the command
- **GIVEN:** no check was made today and the registry answers with an error
- **WHEN:** the developer runs `faber-cache status`
- **THEN:** standard output, standard error and the exit status are the same as with the check turned off

#### Scenario AC-28: Desktop base starts the check
- **GIVEN:** no check was made today
- **WHEN:** the base skill runs `faber-cache desktop-base`
- **THEN:** the registry is read once in the background and the result is stored

#### Scenario AC-29: MCP server makes no check
- **GIVEN:** no check was made today
- **WHEN:** an agent talks to `faber-cache mcp`
- **THEN:** the registry is not read

#### Scenario AC-30: Plugin hook makes no check
- **GIVEN:** no check was made today
- **WHEN:** the app runs a plugin hook command
- **THEN:** the registry is not read

#### Scenario AC-31: Status line makes no check
- **GIVEN:** no check was made today
- **WHEN:** Claude Code runs `faber-cache statusline`
- **THEN:** the registry is not read

#### Scenario AC-32: Keep-warm watcher makes no check
- **GIVEN:** no check was made today
- **WHEN:** a keep-warm watcher sends a ping
- **THEN:** the registry is not read

#### Scenario AC-33: Child process makes no check
- **GIVEN:** no check was made today and FaberSEP Cache started the process
- **WHEN:** `faber-cache status` runs in it
- **THEN:** the registry is not read

#### Scenario AC-34: CI makes no check
- **GIVEN:** no check was made today and `CI` is set
- **WHEN:** the developer runs `faber-cache status`
- **THEN:** the registry is not read

#### Scenario AC-63: `--json` run makes no check
- **GIVEN:** no check was made today
- **WHEN:** the developer runs `faber-cache status --json`
- **THEN:** the registry is not read

#### Scenario AC-35: Broken result file
- **GIVEN:** the stored check result holds invalid content
- **WHEN:** the developer runs `faber-cache status`
- **THEN:** no notice is printed, and a new check result replaces the file whole

### Group E: Terminal notice

#### Scenario AC-36: Notice shown
- **GIVEN:** the stored newest version is 0.13.0 and no notice was shown today
- **WHEN:** the developer runs `faber-cache status`
- **THEN:** after the command's own output, standard error holds exactly one line `faber-cache 0.13.0 is available (you have 0.12.0): run faber-cache update`, and standard output is the same as with the check turned off

#### Scenario AC-37: `open` prints no notice
- **GIVEN:** the stored newest version is 0.13.0
- **WHEN:** the developer runs `faber-cache open`
- **THEN:** no notice is printed

#### Scenario AC-38: MCP server output
- **GIVEN:** the stored newest version is 0.13.0
- **WHEN:** an agent talks to `faber-cache mcp`
- **THEN:** the server's output holds only protocol messages

#### Scenario AC-39: Desktop base prints no stderr notice
- **GIVEN:** the stored newest version is 0.13.0
- **WHEN:** the base skill runs `faber-cache desktop-base`
- **THEN:** standard error holds no line `faber-cache 0.13.0 is available (you have 0.12.0): run faber-cache update`

#### Scenario AC-40: `--version` prints no notice
- **GIVEN:** the stored newest version is 0.13.0
- **WHEN:** the developer runs `faber-cache --version`
- **THEN:** the output is only the version

#### Scenario AC-41: `update` prints no extra notice
- **GIVEN:** the stored newest version is 0.13.0
- **WHEN:** the developer runs `faber-cache update --check`
- **THEN:** the notice line is not printed

#### Scenario AC-42: Once a day
- **GIVEN:** the notice for 0.13.0 was shown an hour ago
- **WHEN:** the developer runs `faber-cache status`
- **THEN:** no notice is printed

#### Scenario AC-43: Not a terminal
- **GIVEN:** the stored newest version is 0.13.0 and standard error is redirected to a file
- **WHEN:** the developer runs `faber-cache status`
- **THEN:** no notice is printed

#### Scenario AC-44: JSON output
- **GIVEN:** the stored newest version is 0.13.0
- **WHEN:** the developer runs `faber-cache stats --json`
- **THEN:** no notice is printed

#### Scenario AC-45: CI
- **GIVEN:** the stored newest version is 0.13.0 and `CI` is set
- **WHEN:** the developer runs `faber-cache status`
- **THEN:** no notice is printed

#### Scenario AC-46: Running newer than the stored newest
- **GIVEN:** the running version is 0.14.0-dev and the stored newest version is 0.13.0
- **WHEN:** the developer runs `faber-cache status`
- **THEN:** no notice is printed

### Group F: Turning it off

#### Scenario AC-47: Environment opt-out stops the check
- **GIVEN:** `FABER_CACHE_NO_UPDATE_CHECK=1` is set and no check was made today
- **WHEN:** the developer runs `faber-cache status`
- **THEN:** the registry is not read

#### Scenario AC-48: Environment opt-out stops the notice
- **GIVEN:** `FABER_CACHE_NO_UPDATE_CHECK=1` is set and the stored newest version is 0.13.0
- **WHEN:** the developer runs `faber-cache status`
- **THEN:** no notice is printed

#### Scenario AC-49: Config opt-out
- **GIVEN:** the cache home's config sets `updateCheck` to false and no check was made today
- **WHEN:** the developer runs `faber-cache status`
- **THEN:** the registry is not read

#### Scenario AC-50: Opt-out keeps `update --check`
- **GIVEN:** `FABER_CACHE_NO_UPDATE_CHECK=1` is set
- **WHEN:** the developer runs `faber-cache update --check`
- **THEN:** the registry is read and the versions are shown

#### Scenario AC-51: Opt-out keeps `update`
- **GIVEN:** the cache home's config sets `updateCheck` to false
- **WHEN:** the developer runs `faber-cache update`
- **THEN:** the registry is read and the package is updated to 0.13.0

### Group G: Desktop app and status line

#### Scenario AC-52: Desktop base note
- **GIVEN:** the stored newest version is 0.13.0
- **WHEN:** the base skill runs `faber-cache desktop-base`
- **THEN:** standard error holds one note line `update: faber-cache 0.13.0 available: run faber-cache update`, and standard output holds only packet file paths

#### Scenario AC-53: Base report
- **GIVEN:** `faber-cache desktop-base` printed an `update:` note
- **WHEN:** the `faber-cache-base` skill writes its report
- **THEN:** the report holds that update text once

#### Scenario AC-54: Band package line
- **GIVEN:** the stored newest version is 0.13.0
- **WHEN:** the status band draws in a base or fork session
- **THEN:** it shows `faber-cache 0.13.0 available: run faber-cache update`

#### Scenario AC-55: Band makes no network request
- **GIVEN:** no check was made today
- **WHEN:** the status band draws
- **THEN:** no network request is made and no update line is shown

#### Scenario AC-56: Band plugin line
- **GIVEN:** the installed `faber-cache` is 0.13.0, the stored newest version is 0.13.0, and the plugin 0.12.0 is installed
- **WHEN:** the status band draws
- **THEN:** it shows `plugin 0.12.0 is older than faber-cache 0.13.0: run faber-cache update`

#### Scenario AC-57: Package line wins
- **GIVEN:** the stored newest version is 0.13.0, the installed `faber-cache` is 0.12.0, and the plugin 0.11.0 is installed
- **WHEN:** the status band draws
- **THEN:** it shows only `faber-cache 0.13.0 available: run faber-cache update`

#### Scenario AC-58: Desktop base note for an older plugin
- **GIVEN:** the installed `faber-cache` is 0.13.0, the stored newest version is 0.13.0, and the plugin 0.12.0 is installed
- **WHEN:** the base skill runs `faber-cache desktop-base`
- **THEN:** standard error holds the note line `update: plugin 0.12.0 is older than faber-cache 0.13.0: run faber-cache update`

#### Scenario AC-59: Status line segment
- **GIVEN:** the stored newest version is 0.13.0
- **WHEN:** Claude Code runs `faber-cache statusline`
- **THEN:** the status line holds the segment `update 0.13.0`

#### Scenario AC-60: Opt-out hides the band line
- **GIVEN:** the check is turned off by `updateCheck: false` and an older stored result says 0.13.0 is newest
- **WHEN:** the status band draws
- **THEN:** no update line is shown

#### Scenario AC-61: Opt-out removes the desktop base note
- **GIVEN:** the check is turned off by `updateCheck: false` and an older stored result says 0.13.0 is newest
- **WHEN:** the base skill runs `faber-cache desktop-base`
- **THEN:** standard error holds no `update:` note

#### Scenario AC-62: Opt-out hides the status line segment
- **GIVEN:** the check is turned off by `FABER_CACHE_NO_UPDATE_CHECK=1` and an older stored result says 0.13.0 is newest
- **WHEN:** Claude Code runs `faber-cache statusline`
- **THEN:** the status line holds no update segment
