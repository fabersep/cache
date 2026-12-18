---
id: feature.cache-health-and-reporting.acceptance_criteria
type: acceptance_criteria
feature: cache-health-and-reporting
status: approved
last_updated: 2026-12-18
---

# Cache Health and Failure Reporting — Acceptance Criteria (BDD)

> **Purpose:** Defines the testable behavioral contract for Cache Health and Failure Reporting using atomic **GIVEN / WHEN / THEN** scenarios. Discussions and approvals of these scenarios are recorded in the PRD's **Review & Approval Record** ([prd.md](prd.md)), not here.

---

## 1. Scenario Coverage & Traceability Matrix

| Scenario ID | Requirement | Group | Summary | Status |
| :--- | :--- | :--- | :--- | :--- |
| `AC-01` | `FR-01.4` | Happy Path | A healthy entry shows "likely warm until" | `Passed` (automated, `test/cache-health.test.ts`) |
| `AC-02` | `FR-01.4` | Error Handling | An entry not ok shows its state instead of "likely warm until" | `Passed` (automated, `test/cache-health.test.ts`) |
| `AC-03` | `FR-01.3` | Happy Path | A new base or packet write clears the state | `Passed` (automated, `test/cache-health.test.ts`) |
| `AC-04` | `FR-02.1` | Error Handling | Terminal: a run that lost the packet marks the key broken | `Passed` (automated, `test/cache-health.test.ts`) |
| `AC-05` | `FR-02.1` | Edge Case | Terminal: the first run of a stretch is never flagged | `Passed` (automated, `test/cache-health.test.ts`) |
| `AC-06` | `FR-02.1` | Edge Case | Terminal: a run after the lifetime is not flagged | `Passed` (automated, `test/cache-health.test.ts`) |
| `AC-07` | `FR-02.2` | Error Handling | Terminal: a Claude Code update marks the key likely dropped | `Passed` (automated, `test/cache-health.test.ts`) |
| `AC-08` | `FR-02.3` | Happy Path | Terminal: a run back at the reference read clears broken | `Passed` (automated, `test/cache-health.test.ts`) |
| `AC-09` | `FR-02.4` | Edge Case | Terminal: an interactive session with no reported usage changes nothing | `Passed` (automated, `test/cache-health.test.ts`) |
| `AC-10` | `FR-03.1` | Error Handling | Fork route: a flagged fork marks its base broken | `Passed` (automated, `test/cache-health.test.ts`) |
| `AC-11` | `FR-03.2` | Error Handling | Fork route: unreadable session files mark the base unknown | `Passed` (automated, `test/cache-health.test.ts`) |
| `AC-12` | `FR-03.2` | Edge Case | Fork route: an empty session folder is not a format problem | `Passed` (automated, `test/cache-health.test.ts`) |
| `AC-13` | `FR-03.3` | Happy Path | `doctor` shows the session file format check | `Passed` (automated, `test/cache-health.test.ts`) |
| `AC-14` | `FR-04.1` | Error Handling | Desktop: a fork whose first request rewrote the packet marks the base broken | `Passed` (automated, `test/cache-health.test.ts`) |
| `AC-15` | `FR-04.1` | Edge Case | Desktop: a fork on another model is not flagged | `Passed` (automated, `test/cache-health.test.ts`) |
| `AC-16` | `FR-04.1` | Edge Case | Desktop: no reported usage, no inference | `Passed` (automated, `test/cache-health.test.ts`) |
| `AC-17` | `FR-04.2` | Error Handling | Desktop: an app update marks the base likely dropped | `Passed` (automated, `test/cache-health.test.ts`) |
| `AC-18` | `FR-04.3` | Error Handling | Desktop: a changed packet shows as stale in the band | `Passed` (automated, `test/cache-health.test.ts`) |
| `AC-19` | `FR-04.4` | Error Handling | Desktop: a keep-warm failure shows as a health warning | `Passed` (automated, `test/cache-health.test.ts`) |
| `AC-20` | `FR-04.5` | Edge Case | Desktop: `doctor` shows the day's counted forks | `Passed` (automated, `test/cache-health.test.ts`) |
| `AC-21` | `FR-05.1` | Error Handling | Terminal: the warning goes to standard error with the report line | `Passed` (automated, `test/cache-health.test.ts`) |
| `AC-22` | `FR-05.1` | Edge Case | Terminal: JSON output keeps its shape and gains the state | `Passed` (automated, `test/cache-health.test.ts`) |
| `AC-23` | `FR-05.2` | Error Handling | `status` ends with the report line when an entry is not ok | `Passed` (automated, `test/cache-health.test.ts`) |
| `AC-24` | `FR-05.3` | Error Handling | Desktop band shows the state with the report line | `Passed` (automated, `test/cache-health.test.ts`) |
| `AC-25` | `FR-05.4` | Error Handling | An unexpected error prints one line and is logged | `Passed` (automated, `test/cache-health.test.ts`) |
| `AC-26` | `FR-05.4` | Error Handling | A failing hook does not block the prompt | `Passed` (automated, `test/cache-health.test.ts`) |
| `AC-27` | `FR-05.5` | Edge Case | No warning reaches the model's context | `Passed` (automated, `test/cache-health.test.ts`) |
| `AC-28` | `FR-06.1` | Happy Path | The report holds versions, platform, states, errors and records | `Passed` (automated, `test/cache-health.test.ts`) |
| `AC-29` | `FR-06.2` | Error Handling | The report removes paths, names and e-mail addresses | `Passed` (automated, `test/cache-health.test.ts`) |
| `AC-30` | `FR-06.2` | Error Handling | The report replaces a found secret with a marker | `Passed` (automated, `test/cache-health.test.ts`) |
| `AC-31` | `FR-06.2` | Edge Case | The report holds no packet content or prompt | `Passed` (automated, `test/cache-health.test.ts`) |
| `AC-32` | `FR-06.3` | Happy Path | Without a yes nothing is sent | `Passed` (automated, `test/cache-health.test.ts`) |
| `AC-33` | `FR-06.4` | Happy Path | With a yes and `gh`, an issue is opened | `Passed` (automated, `test/cache-health.test.ts`) |
| `AC-34` | `FR-06.4` | Edge Case | With a yes and no `gh`, a prefilled link is printed | `Passed` (automated, `test/cache-health.test.ts`) |
| `AC-35` | `FR-06.5` | Happy Path | `report --print` asks nothing | `Passed` (automated, `test/cache-health.test.ts`) |
| `AC-36` | `FR-06.1` | Edge Case | A report with nothing wrong still lists versions | `Passed` (automated, `test/cache-health.test.ts`) |
| `AC-37` | `FR-06.5` | Happy Path | The desktop plugin can run the report | `Passed` (automated, `test/cache-health.test.ts`) |
| `AC-38` | `FR-07.1` | Happy Path | Tests run on Windows for every pull request | `Built` (Windows CI run pending) |
| `AC-39` | `FR-07.2` | Happy Path | The skill's installation check works on Windows | `Passed` (automated, macOS); Windows tester run pending |
| `AC-40` | `FR-07.3` | Edge Case | Keep-awake says it is not available on Windows | `Passed` (automated, macOS); Windows tester run pending |
| `AC-41` | `FR-07.4` | Happy Path | The Windows checklist ends with a report | `Passed` (automated, `test/cache-health.test.ts`) |
| `AC-42` | `FR-05.3` | Edge Case | The band shows health, expiry and context warnings once each, in order, and a fork keeps its own time | `Passed` (automated, `test/cache-health.test.ts`) |
| `AC-43` | `FR-06.5` | Error Handling | The desktop report skill sends nothing without a yes to the shown report | `Passed` (automated, `test/cache-health.test.ts`) |
| `AC-44` | `FR-06.2` | Happy Path | The report names the project only by a stable short hash and keeps no error message text | `Passed` (automated, `test/cache-health.test.ts`) |
| `AC-45` | `FR-06.5` | Error Handling | When the secret scan cannot run, nothing is offered for sending on either surface | `Passed` (automated, `test/cache-health.test.ts`) |
| `AC-46` | `FR-04.1` | Edge Case | A fork after the base's likely-warm time that writes the base again is not broken | `Passed` (automated, `test/cache-health.test.ts`) |
| `AC-47` | `FR-04.1` | Error Handling | A fork inside the base's likely-warm time that writes the base again marks it broken | `Passed` (automated, `test/cache-health.test.ts`) |
| `AC-48` | `FR-04.1` | Edge Case | A fork that ran `/compact` before its first request is not judged | `Passed` (automated, `test/cache-health.test.ts`) |

---

## 2. BDD Authoring Rules

1. **Behavior Over Implementation:** Describe observable user, CLI, API, or agent outcomes — never internal variable names, private functions, or class internals.
2. **Atomic Scenarios:** Each scenario verifies **one** concrete outcome. Split multi-step workflows into separate scenarios.
3. **Observable Assertions:** Replace vague assertions (*"works properly"*) with concrete results (*"exits with status 0 and outputs a valid JSON report containing..."*).

---

## 3. Detailed BDD Scenarios

### Group A: Health states

#### Scenario AC-01: A healthy entry shows "likely warm until"
- **GIVEN:** a terminal cache key with a run 10 minutes ago and no signal against it
- **WHEN:** the developer runs `faber-cache status`
- **THEN:** the key shows "likely warm until" one lifetime after that run, marked not confirmed

#### Scenario AC-02: An entry not ok shows its state instead of "likely warm until"
- **GIVEN:** a desktop base marked likely dropped because the app's version changed
- **WHEN:** the developer runs `faber-cache status`
- **THEN:** the base shows "likely dropped" with the cause and no "likely warm until" time

#### Scenario AC-03: A new base or packet write clears the state
- **GIVEN:** a desktop base marked broken
- **WHEN:** the developer runs `faber-cache-base` again on the same project and model
- **THEN:** the new base shows as ok

### Group B: Terminal and runner signals

#### Scenario AC-04: A run that lost the packet marks the key broken
- **GIVEN:** a terminal key with a 30K-token packet whose earlier run in the stretch read 75K from cache 20 minutes ago
- **WHEN:** a new run on the same key reads 45K from cache on its first request
- **THEN:** the key is marked broken with both read numbers as evidence

#### Scenario AC-05: The first run of a stretch is never flagged
- **GIVEN:** a terminal key with no earlier run in the current stretch
- **WHEN:** a run writes the packet and reads only Claude Code's head
- **THEN:** the key stays ok

#### Scenario AC-06: A run after the lifetime is not flagged
- **GIVEN:** a terminal key whose last run was 70 minutes ago
- **WHEN:** a new run reads none of the packet from cache
- **THEN:** the key is not marked broken and shows the run as after expiry

#### Scenario AC-07: A Claude Code update marks the key likely dropped
- **GIVEN:** a terminal key recorded with Claude Code version A, now version B is installed
- **WHEN:** the developer runs `faber-cache status`
- **THEN:** the key shows "likely dropped" naming the version change

#### Scenario AC-08: A run back at the reference read clears broken
- **GIVEN:** a terminal key marked broken whose reference read is 75K
- **WHEN:** a new run on the key reads 75K from cache on its first request
- **THEN:** the key shows as ok

#### Scenario AC-09: An interactive session with no reported usage changes nothing
- **GIVEN:** an ok terminal key and an interactive session started with `faber-cache open` whose usage is not reported
- **WHEN:** the session ends
- **THEN:** the key's state is still ok

### Group C: Fork-route signals

#### Scenario AC-10: A flagged fork marks its base broken
- **GIVEN:** a fork-route base
- **WHEN:** a fork run is flagged for a read share under the bar
- **THEN:** the base is marked broken with that fork's read share as evidence

#### Scenario AC-11: Unreadable session files mark the base unknown
- **GIVEN:** a fork-route base whose project session folder holds files, none of which has the line that names a parent session
- **WHEN:** the tool checks fork activity
- **THEN:** the base is marked unknown with "session file format not recognized" and the Claude Code version

#### Scenario AC-12: An empty session folder is not a format problem
- **GIVEN:** a fork-route base whose project session folder holds no files
- **WHEN:** the tool checks fork activity
- **THEN:** the base stays ok and shows no fork activity

#### Scenario AC-13: `doctor` shows the session file format check
- **GIVEN:** a machine with Claude Code installed and at least one session file in a project with a fork-route base
- **WHEN:** the developer runs `faber-cache doctor`
- **THEN:** the output shows whether the session file format was recognized for the installed Claude Code version

### Group D: Desktop signals

#### Scenario AC-14: A fork whose first request rewrote the packet marks the base broken
- **GIVEN:** a desktop base with a 37K-token packet and a fork on the base's model whose first prompt came inside the base's likely-warm time
- **WHEN:** the fork's first request writes 66K to cache and the plugin's `Stop` hook records that request
- **THEN:** the base is marked broken in the records and the band shows it as broken

#### Scenario AC-15: A fork on another model is not flagged
- **GIVEN:** a desktop base on one model
- **WHEN:** a fork switched to another model writes the whole base on its first request and the plugin's `Stop` hook records that request with its model
- **THEN:** the base is not marked broken and the band says the fork is on another model

#### Scenario AC-16: No reported usage, no inference
- **GIVEN:** an ok desktop base and a fork whose transcript the plugin's `Stop` hook cannot read, so no first-request counts or model are recorded
- **WHEN:** the fork's first turn ends
- **THEN:** the base stays ok and the band shows no usage for the fork

#### Scenario AC-17: An app update marks the base likely dropped
- **GIVEN:** a desktop base recorded with Claude Code version A
- **WHEN:** a prompt in a fork of it runs under version B
- **THEN:** the base shows "likely dropped" with the advice to start a new base

#### Scenario AC-18: A changed packet shows as stale in the band
- **GIVEN:** a desktop base whose architecture file changed after `faber-cache-base`
- **WHEN:** the band draws in a fork of that base
- **THEN:** it shows the base as stale with the advice to start a new base

#### Scenario AC-19: A keep-warm failure shows as a health warning
- **GIVEN:** a desktop base whose keep-warm watcher exited with a failure
- **WHEN:** the band draws in the base
- **THEN:** it shows keep-warm stopped with an error and the report line

#### Scenario AC-20: `doctor` shows the day's counted forks
- **GIVEN:** a desktop base started today with two forks counted
- **WHEN:** the developer runs `faber-cache doctor`
- **THEN:** the output shows two forks counted today for that base

### Group E: Warnings

#### Scenario AC-21: The warning goes to standard error with the report line
- **GIVEN:** a terminal key that a run marks broken
- **WHEN:** `faber-cache run` finishes
- **THEN:** standard error ends with one line naming the state, the cause, what to do and `faber-cache report`

#### Scenario AC-22: JSON output keeps its shape and gains the state
- **GIVEN:** a terminal key that a run marks broken
- **WHEN:** `faber-cache run` finishes with JSON output
- **THEN:** the JSON has the same fields as before plus the health state

#### Scenario AC-23: `status` ends with the report line when an entry is not ok
- **GIVEN:** one entry of the project is broken
- **WHEN:** the developer runs `faber-cache status`
- **THEN:** the output ends with the report line

#### Scenario AC-24: Desktop band shows the state with the report line
- **GIVEN:** a desktop base marked likely dropped and a fork of it whose own likely-warm time has not passed
- **WHEN:** the band draws in the base and in the fork
- **THEN:** the base shows "likely dropped", the cause and the report line instead of "likely warm until"; the fork keeps its own likely-warm time and adds a mark that its base is likely dropped, with the report line

#### Scenario AC-25: An unexpected error prints one line and is logged
- **GIVEN:** a command of this tool that fails with an unexpected error
- **WHEN:** it exits
- **THEN:** it prints one line with what failed, the short message and the report line, and the error log in the cache home holds the full error

#### Scenario AC-26: A failing hook does not block the prompt
- **GIVEN:** the desktop plugin's prompt hook fails with an unexpected error
- **WHEN:** the developer sends a prompt
- **THEN:** the prompt reaches the model and the failure is in the error log

#### Scenario AC-27: No warning reaches the model's context
- **GIVEN:** a desktop base marked broken
- **WHEN:** the developer sends a prompt in a fork
- **THEN:** the prompt hook adds no text to what the model receives

### Group F: Report

#### Scenario AC-28: The report holds versions, platform, states, errors and records
- **GIVEN:** a broken terminal key and two logged errors
- **WHEN:** the developer runs `faber-cache report --print`
- **THEN:** the report lists this tool's and Claude Code's versions, the operating system and Node version, the broken key with its evidence, the two errors and the key's records of the last day

#### Scenario AC-29: The report removes paths, names and e-mail addresses
- **GIVEN:** records holding the home folder path, the full project path and an e-mail address
- **WHEN:** the developer runs `faber-cache report --print`
- **THEN:** the report shows `~`, the project's short hash in place of its path and folder name, and no e-mail address

#### Scenario AC-30: The report replaces a found secret with a marker
- **GIVEN:** a logged error whose stack names a file whose path holds an API key
- **WHEN:** the developer runs `faber-cache report --print`
- **THEN:** the key is replaced by a marker and the report says one item was removed

#### Scenario AC-31: The report holds no packet content or prompt
- **GIVEN:** a project with a packet and recorded runs
- **WHEN:** the developer runs `faber-cache report --print`
- **THEN:** no text from a packet file or a prompt appears in the report

#### Scenario AC-32: Without a yes nothing is sent
- **GIVEN:** `gh` is installed and logged in
- **WHEN:** the developer runs `faber-cache report` and answers no
- **THEN:** no issue is opened and the report file stays in the cache home

#### Scenario AC-33: With a yes and `gh`, an issue is opened
- **GIVEN:** `gh` is installed and logged in
- **WHEN:** the developer runs `faber-cache report` and answers yes
- **THEN:** an issue is opened on `fabersep/cache` with a label naming the surface, and its link is printed

#### Scenario AC-34: With a yes and no `gh`, a prefilled link is printed
- **GIVEN:** `gh` is not installed
- **WHEN:** the developer runs `faber-cache report` and answers yes
- **THEN:** a new-issue link with a filled title and body is printed and the report file path is shown

#### Scenario AC-35: `report --print` asks nothing
- **GIVEN:** any state
- **WHEN:** the developer runs `faber-cache report --print`
- **THEN:** the report is written and printed and the command exits without a question

#### Scenario AC-36: A report with nothing wrong still lists versions
- **GIVEN:** every entry is ok and the error log is empty
- **WHEN:** the developer runs `faber-cache report --print`
- **THEN:** the report lists versions and platform and says "no health warnings"

#### Scenario AC-37: The desktop plugin can run the report
- **GIVEN:** the desktop plugin is installed
- **WHEN:** the developer runs the plugin's report skill in a session
- **THEN:** the report is written and shown in the session and the developer is asked before any issue is opened

### Group G: Windows

#### Scenario AC-38: Tests run on Windows for every pull request
- **GIVEN:** a pull request to the repository
- **WHEN:** the test workflow runs
- **THEN:** it includes a Windows job running the full test suite

#### Scenario AC-39: The skill's installation check works on Windows
- **GIVEN:** a Windows machine with this tool installed
- **WHEN:** the developer runs `faber-cache-base` in the desktop app
- **THEN:** the skill finds the installed version and goes on

#### Scenario AC-40: Keep-awake says it is not available on Windows
- **GIVEN:** a Windows machine
- **WHEN:** the developer turns keep-warm on
- **THEN:** the skill says keep-awake is not available on Windows and keep-warm still starts

#### Scenario AC-41: The Windows checklist ends with a report
- **GIVEN:** the Windows tester checklist in the repository
- **WHEN:** a tester follows it to the end
- **THEN:** the last step produces a report file with `faber-cache report --print`

#### Scenario AC-42: The band shows health, expiry and context warnings once each, in order, and a fork keeps its own time
- **GIVEN:** a fork of a base marked broken, whose own likely-warm time has passed and whose last request reports 160,000 tokens of context
- **WHEN:** the status band draws
- **THEN:** it shows its own likely-warm time with the expired warning, a mark that its base is broken, and the context-size warning, each once, in the order health, expiry, context size

#### Scenario AC-43: The desktop report skill sends nothing without a yes to the shown report
- **GIVEN:** a desktop session with a health warning and `gh` logged in
- **WHEN:** the developer runs the plugin's report skill, sees the whole report and answers anything other than yes
- **THEN:** no issue is opened, nothing leaves the machine, and the report file stays in the cache home

#### Scenario AC-44: The report names the project only by a stable short hash and keeps no error message text
- **GIVEN:** a project folder named "acme-billing" and a logged error whose first message line holds a sentence from a prompt and a line of a packet file
- **WHEN:** the developer runs `faber-cache report --print` twice
- **THEN:** "acme-billing", the prompt sentence and the packet line appear nowhere; both reports name the project by the same short hash, and the error shows its time, command, class, code and stack file and line names

#### Scenario AC-45: When the secret scan cannot run, nothing is offered for sending on either surface
- **GIVEN:** a health warning and a secret scan that fails to run
- **WHEN:** the developer runs `faber-cache report` in the terminal, or the plugin's report skill in the desktop app
- **THEN:** the report is written to the file, no question to send is asked, no issue is opened and no link is printed, and the output says sending was disabled because the scan could not run

#### Scenario AC-46: A fork after the base's likely-warm time that writes the base again is not broken
- **GIVEN:** a desktop base whose likely-warm time ended at 13:00 and a packet of 50,000 tokens
- **WHEN:** a fork sends its first prompt at 14:10, the plugin's prompt hook records it (moving the base's likely-warm time on), and its first request writes 58,000 tokens
- **THEN:** the base is not marked broken and no report line is shown; from that prompt the base's likely-warm time runs again as usual

#### Scenario AC-47: A fork inside the base's likely-warm time that writes the base again marks it broken
- **GIVEN:** a desktop base whose likely-warm time ends at 13:00 and a packet of 50,000 tokens
- **WHEN:** a fork sends its first prompt at 12:30 and its first request, on the base's model, writes 58,000 tokens
- **THEN:** the base is marked broken with the fork's write and the packet size as evidence, and the report line is shown

#### Scenario AC-48: A fork that ran /compact before its first request is not judged
- **GIVEN:** a desktop base whose likely-warm time ends at 13:00 and a packet of 45,000 tokens
- **WHEN:** a fork runs `/compact` as its first prompt at 12:30 and its first request after it, on the base's model, writes 58,000 tokens
- **THEN:** the base is not marked broken and no report line is shown; the fork's counts are still recorded
