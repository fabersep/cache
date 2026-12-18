---
id: feature.claude-desktop-base.acceptance_criteria
type: acceptance_criteria
feature: claude-desktop-base
status: in_review
last_updated: 2026-12-18
---

# Claude Desktop Base Plugin — Acceptance Criteria (BDD)

> **Purpose:** the testable contract for [prd.md](prd.md). Tests run against a fake Claude Code unless a scenario says "manual measurement" (a real desktop app run on a named version, cheapest model, recorded under `docs/research/` and in the findings ledger) or "manual check" (a person looks at the desktop app). Scenarios `AC-03` to `AC-18` came from feature 05 on 2026-12-10 (its `AC-23` and `AC-26` to `AC-62` desktop scenarios); `AC-01` and `AC-02` replace its `init` skill scenarios.

---

## 1. Scenario Coverage & Traceability Matrix

| Scenario ID | Requirement | Group | Summary | Status |
| :--- | :--- | :--- | :--- | :--- |
| `AC-01` | `FR-01` | Happy Path | Installing the plugin gives the `faber-cache-base` skill | `Draft` |
| `AC-02` | `FR-01` | Error Handling | The skill without `faber-cache` names the install command and records nothing | `Draft` |
| `AC-03` | `FR-02` | Happy Path | The skill records a base for the project | `Draft` |
| `AC-04` | `FR-03` | Happy Path | The skill run with `no` schedules nothing | `Draft` |
| `AC-05` | `FR-03` | Error Handling | A keep-warm end time in the past is refused | `Draft` |
| `AC-06` | `FR-03` | Happy Path | The watcher exits with ping after 50 idle minutes and records a ping | `Draft` |
| `AC-07` | `FR-03` | Happy Path | The watcher exits with stop at the end time and is not restarted | `Draft` |
| `AC-08` | `FR-03` | Happy Path | A ping and a stop wake are counted and nothing follows the stop (manual measurement) | `Draft` |
| `AC-09` | `FR-03` | Edge Case | A fork does not inherit the base's watcher (manual measurement) | `Draft` |
| `AC-10` | `FR-02` | Happy Path | Forks of a skill base read the whole base (manual measurement) | `Draft` |
| `AC-11` | `FR-04` | Happy Path | Status shows a desktop base with ping attempts and an unconfirmed likely-warm time | `Draft` |
| `AC-12` | `FR-04` | Happy Path | Status shows keep-warm cost against one rewrite, estimates marked | `Draft` |
| `AC-13` | `FR-04` | Edge Case | A desktop base past its likely-warm time is unknown, not expired | `Draft` |
| `AC-14` | `FR-02`, `FR-04` | Error Handling | An interrupted base load stays an unconfirmed start | `Draft` |
| `AC-15` | `FR-04` | Edge Case | A base older than its packet is shown as stale | `Draft` |
| `AC-16` | `FR-05` | Happy Path | The status band shows the base line and a fork line (manual check) | `Draft` |
| `AC-17` | `FR-05` | Edge Case | The band shows likely warm after a ping with no later request | `Draft` |
| `AC-18` | `FR-05` | Edge Case | The band in a fork past the likely-warm time warns and shows no pings | `Draft` |
| `AC-19` | `FR-03` | Happy Path | Turning keep-warm on shows the estimated cost first | `Draft` |
| `AC-20` | `FR-02` | Edge Case | A new session without Fork does not read the base (manual measurement) | `Draft` |
| `AC-21` | `FR-02` | Edge Case | The desktop packet leaves out the files the app already loads | `Draft` |
| `AC-22` | `FR-03`, `FR-04` | Happy Path | A fork's first prompt holds the ping back and shows in status | `Draft` |
| `AC-23` | `FR-03` | Edge Case | A session without the fork note is not counted as fork activity | `Draft` |
| `AC-24` | `FR-03` | Edge Case | A watcher started outside the base exits with stop at once | `Draft` |
| `AC-25` | `FR-03` | Happy Path | A prompt in the base holds the ping back | `Draft` |
| `AC-26` | `FR-03` | Edge Case | After a short sleep the watcher pings at once | `Draft` |
| `AC-27` | `FR-03` | Edge Case | After a sleep longer than the lifetime the watcher does not wake the base | `Draft` |
| `AC-28` | `FR-03` | Happy Path | Keep-warm keeps an idle Mac awake until the end time by default | `Draft` |
| `AC-29` | `FR-03` | Edge Case | With keep-awake off, no sleep hold is taken | `Draft` |
| `AC-30` | `FR-02` | Happy Path | The base command prints only a list of packet files, each readable in one call | `Draft` |
| `AC-31` | `FR-01` | Happy Path | Removing the plugin keeps the records | `Draft` |
| `AC-32` | `FR-02` | Happy Path | The skill gives the one-line usage of the base | `Draft` |
| `AC-33` | `FR-02`, `FR-03` | Edge Case | The skill run again in the same session refreshes the base and idles the old watcher | `Draft` |
| `AC-34` | `FR-02`, `FR-04` | Edge Case | Bases on two models are listed apart | `Draft` |
| `AC-35` | `FR-03` | Edge Case | After a lapse, a fork prompt resumes keep-warm | `Draft` |
| `AC-36` | `FR-03` | Edge Case | A lapse releases the sleep hold | `Draft` |
| `AC-37` | `FR-03` | Edge Case | On Windows keep-awake is shown as not available | `Draft` |
| `AC-38` | `FR-03` | Error Handling | A watcher that exits with an unexpected code is not restarted | `Draft` |
| `AC-39` | `FR-03`, `FR-04` | Error Handling | Status shows keep-warm stopped when the watcher is gone | `Draft` |
| `AC-40` | `FR-03` | Edge Case | A sleep that ends after the end time stops keep-warm | `Draft` |
| `AC-41` | `FR-03` | Edge Case | A sleep longer than the lifetime that ends after the end time wakes nothing | `Draft` |
| `AC-42` | `FR-05` | Error Handling | The band without readable records draws nothing | `Draft` |
| `AC-43` | `FR-03` | Edge Case | Later prompts in an existing fork do not hold the ping back | `Draft` |
| `AC-44` | `FR-03` | Happy Path | A new end time reaches a running watcher | `Draft` |
| `AC-45` | `FR-05` | Happy Path | The band redraws once a minute | `Draft` |
| `AC-46` | `FR-05` | Edge Case | The band stays empty in a session that is neither the base nor a known fork | `Draft` |
| `AC-47` | `FR-05` | Happy Path | The `Stop` hook keeps a fork's own totals and its first read | `Draft` |
| `AC-48` | `FR-03` | Happy Path | Keep-warm with no end time runs for the default span | `Draft` |
| `AC-49` | `FR-02` | Happy Path | Two sessions can each hold a current base of the same project and model | `Draft` |
| `AC-50` | `FR-02` | Edge Case | The hook stops a second base prompt while a base of the project is active (manual measurement, `R-09`) | `Draft` |
| `AC-51` | `FR-02` | Edge Case | A second base whose request is already made is kept, with a warning | `Draft` |
| `AC-52` | `FR-02` | Edge Case | A base on another model gets no warning | `Draft` |
| `AC-53` | `FR-02`, `FR-03` | Happy Path | The skill in a fork starts a sub-base with no packet read and keep-warm on | `Draft` |
| `AC-54` | `FR-02` | Edge Case | A fork of a fork that is not a base is joined to the nearest base | `Draft` |
| `AC-55` | `FR-06` | Happy Path | `faber-cache-keep-warm` keeps a session with no packet warm | `Draft` |
| `AC-56` | `FR-03` | Happy Path | The keep-warm estimate uses the session's recorded size | `Draft` |
| `AC-57` | `FR-05` | Happy Path | The band warns when a fork's context reaches the hand-off threshold | `Draft` |
| `AC-58` | `FR-05` | Edge Case | No warning below the threshold, without usage, or in the base | `Draft` |
| `AC-59` | `FR-05` | Edge Case | The hand-off threshold follows the plugin setting | `Draft` |
| `AC-60` | `FR-07` | Happy Path | The base names itself after the model, day, start time and project | `Draft` |
| `AC-61` | `FR-07` | Happy Path | A fork's first prompt gets the title instruction | `Passed` (automated, `test/desktop-v06.test.ts`) |
| `AC-62` | `FR-07` | Edge Case | Later fork prompts, the base and other sessions get no title instruction | `Passed` (automated, `test/desktop-v06.test.ts`) |
| `AC-63` | `FR-07` | Edge Case | Without the app's title tool the base keeps its title and says so | `Draft` |
| `AC-64` | `FR-07` | Happy Path | Named forks read the whole base (manual measurement) | `Draft` |
| `AC-65` | `FR-05`, `FR-06` | Edge Case | A base with no packet shows the warning | `Draft` |
| `AC-66` | `FR-05` | Edge Case | The warning uses the last request, not the session's totals | `Draft` |
| `AC-67` | `FR-05` | Happy Path | The `Stop` hook keeps the size fields, and older records count as unknown | `Draft` |
| `AC-68` | `FR-05.7` | Edge Case | The band draws red for an expired or broken cache and yellow for advice | `Passed` (automated, `test/desktop-status-band.test.ts`) |
| `AC-69` | `FR-03.1` | Edge Case | Keep-warm turned off stops a running watcher at its next check, with no ping | `Passed` (automated, `test/desktop-keep-warm.test.ts`) |
| `AC-70` | `FR-03.5` | Edge Case | Keep-warm commands find the base from a shell with no session ID | `Passed` (automated, `test/desktop-keep-warm.test.ts`) |
| `AC-71` | `FR-05.8` | Happy Path | The band draws one short line and shows the details on request | `Draft` |
| `AC-72` | `FR-05.8` | Edge Case | The short line keeps every warning and the band's color | `Draft` |
| `AC-73` | `FR-02.9` | Edge Case | Desktop setup explains the missing document | `Passed` (automated, `test/desktop-base.test.ts`) |
| `AC-74` | `FR-03.12` | Edge Case | A five-minute setting disables desktop pings | `Passed` (automated, `test/desktop-base.test.ts`) |

---

## 2. BDD Authoring Rules

1. **Behavior Over Implementation:** observable command, session and file outcomes only.
2. **Atomic Scenarios:** each scenario checks one outcome.
3. **Observable Assertions:** token counts, file contents, printed lines and exit codes.

---

## 3. Detailed BDD Scenarios

### Group A: Plugin

#### Scenario AC-01: Installing the plugin gives the `faber-cache-base` skill
- **GIVEN:** the desktop app without the plugin
- **WHEN:** the developer installs the plugin
- **THEN:** `faber-cache-base` is available as a skill in every project

#### Scenario AC-02: The skill without `faber-cache` names the install command and records nothing
- **GIVEN:** the plugin is installed and `faber-cache` is not on the path
- **WHEN:** the developer runs `faber-cache-base`
- **THEN:** the skill shows the install command for `@fabersep/cache`, and no base is recorded

### Group B: Morning base

#### Scenario AC-03: The skill records a base for the project
- **GIVEN:** the plugin is installed and a new desktop session is open in a project folder
- **WHEN:** the developer runs the skill
- **THEN:** a base is recorded for that project with its model, start time, packet hash and base ID, and `faber-cache status` shows it

#### Scenario AC-10: Forks of a skill base read the whole base (manual measurement)
- **GIVEN:** a base started by the skill
- **WHEN:** two forks are made within the hour and each sends one message
- **THEN:** each fork's first request reads the base's whole prefix and writes under 1K tokens

#### Scenario AC-20: A new session without Fork does not read the base (manual measurement)
- **GIVEN:** a base started by the skill 10 minutes ago in a project
- **WHEN:** a new session (not a fork) is opened in the same project and sends one message
- **THEN:** its first request's cache read is no larger than a new session's in a project with no base, and the result is recorded in the findings ledger

#### Scenario AC-21: The desktop packet leaves out the files the app already loads
- **GIVEN:** a FaberSEP project with `CLAUDE.md` (which imports `AGENTS.md` and the memory index), master PRD and architecture
- **WHEN:** the developer runs `faber-cache-base`
- **THEN:** the packet files the skill reads with `Read` hold master PRD and architecture only, and the output lists `CLAUDE.md`, `AGENTS.md` and the memory index as loaded by the app

### Group C: Keep-warm

#### Scenario AC-04: The skill run with `no` schedules nothing
- **GIVEN:** a new session
- **WHEN:** the developer runs `faber-cache-base no`
- **THEN:** no watcher is started, the base is recorded with keep-warm off, and the skill asks no keep-warm question

#### Scenario AC-05: A keep-warm end time in the past is refused
- **GIVEN:** the skill is running at 14:00
- **WHEN:** the developer runs `faber-cache-base 13:00`
- **THEN:** the skill says the time has passed and that it can be run again with a future time, and no watcher is started

#### Scenario AC-06: The watcher exits with ping after 50 idle minutes and records a ping
- **GIVEN:** a base with keep-warm until 18:00 whose watcher started at 14:00, and no prompt from the base or a fork since
- **WHEN:** the clock reaches 14:50
- **THEN:** the watcher exits with the ping exit code, one ping is recorded for the base, and the base starts a new watcher

#### Scenario AC-07: The watcher exits with stop at the end time and is not restarted
- **GIVEN:** a base with keep-warm until 18:00 whose watcher started at 17:40
- **WHEN:** the clock reaches 18:00
- **THEN:** the watcher exits with the stop exit code, a stop is recorded with no ping, and no new watcher is started

#### Scenario AC-08: A ping and a stop wake are counted and nothing follows the stop (manual measurement)
- **GIVEN:** a desktop base with keep-warm, a short test gap and an end time 15 minutes ahead
- **WHEN:** one ping wake and the stop wake happen and an hour passes
- **THEN:** the number of model requests of each wake is recorded, each reads the whole base, and the base makes no request after the stop wake

#### Scenario AC-09: A fork does not inherit the base's watcher (manual measurement)
- **GIVEN:** a base with keep-warm on and a running watcher
- **WHEN:** the developer forks the base with the app's Fork action and the fork's first request ends
- **THEN:** the fork has no background task of its own, and only the base is woken by the watcher

#### Scenario AC-19: Turning keep-warm on shows the estimated cost
- **GIVEN:** the skill is running at 09:00 with a packet of about 37K tokens
- **WHEN:** the developer runs `faber-cache-base 18:00`
- **THEN:** the skill's one reply shows the end time, the estimated cost of one ping and of a fully idle span up to 18:00 next to the cost of writing the base again, marked as estimated, and how to stop or change keep-warm

#### Scenario AC-22: A fork's first prompt holds the ping back and shows in status
- **GIVEN:** a base with keep-warm until 18:00 whose watcher started at 14:00, and the hook recorded the first prompt of a new fork of that base at 14:30
- **WHEN:** the clock reaches 14:50, and the developer runs `faber-cache status`
- **THEN:** the watcher is still waiting (no ping), and status shows the fork's prompt at 14:30 and "likely warm until 15:30" marked not confirmed

#### Scenario AC-23: A session without the fork note is not counted as fork activity
- **GIVEN:** a base with keep-warm whose watcher started at 14:00, and a new session in the same project whose first prompt, at 14:10, has no fork note
- **WHEN:** that session keeps sending prompts and the clock reaches 14:50
- **THEN:** no fork activity is recorded for the base, and the watcher exits with the ping exit code

#### Scenario AC-24: A watcher started outside the base exits with stop at once
- **GIVEN:** a base recorded with its session ID, and the watcher started for that base from a session with another session ID
- **WHEN:** the watcher runs before the keep-warm end time
- **THEN:** it exits with the stop exit code at once and records a fork stop, with no ping

#### Scenario AC-25: A prompt in the base holds the ping back
- **GIVEN:** a base with keep-warm whose watcher started at 14:00, and the developer sent a prompt in the base at 14:40
- **WHEN:** the clock reaches 14:50
- **THEN:** the watcher is still waiting, and it exits with ping at 15:30 if nothing else happens

#### Scenario AC-26: After a short sleep the watcher pings at once
- **GIVEN:** a base with keep-warm whose watcher started at 14:00, and the Mac asleep from 14:10 to 14:55
- **WHEN:** the Mac wakes at 14:55
- **THEN:** the watcher exits with the ping exit code within its first check, and a ping is recorded

#### Scenario AC-27: After a sleep longer than the lifetime the watcher does not wake the base
- **GIVEN:** a base with keep-warm until 18:00 whose watcher started at 12:00, and the Mac asleep from 12:10 to 13:30
- **WHEN:** the Mac wakes at 13:30
- **THEN:** the watcher records keep-warm as lapsed and does not exit, no request is sent by the base, and `faber-cache status` shows the lapse

#### Scenario AC-28: Keep-warm keeps an idle Mac awake until the end time by default
- **GIVEN:** a base on macOS with keep-warm until 18:00 and default settings
- **WHEN:** the watcher is running at 14:00
- **THEN:** an idle-sleep hold tied to the watcher's process is active, and it is gone after the watcher's stop at 18:00

#### Scenario AC-29: With keep-awake off, no sleep hold is taken
- **GIVEN:** the plugin's settings have `keepAwake: false`
- **WHEN:** keep-warm is turned on
- **THEN:** no sleep hold is taken, and the skill and `status` say the computer may sleep

#### Scenario AC-30: The base command prints only a list of packet files, each readable in one call
- **GIVEN:** a project whose desktop packet is about 37K tokens
- **WHEN:** the skill runs its base command
- **THEN:** the command prints only file paths, each file fits one file read, and the skill then reads every listed file

#### Scenario AC-31: Removing the plugin keeps the records
- **GIVEN:** the plugin installed and one recorded base
- **WHEN:** the developer removes the plugin
- **THEN:** the skill is gone and `faber-cache status` still shows the base

#### Scenario AC-32: The skill gives the one-line usage of the base
- **GIVEN:** the skill has loaded the packet
- **WHEN:** it finishes the load
- **THEN:** it prints one line saying to fork the base for each task, that a new fork inside the hour keeps it warm, and that a new session without Fork does not use it

#### Scenario AC-33: The skill run again in the same session refreshes the base and idles the old watcher
- **GIVEN:** a base with keep-warm until 18:00 whose watcher is waiting
- **WHEN:** the developer runs `faber-cache-base` again in the same base session at 11:00
- **THEN:** `faber-cache status` shows the new record as current and the older one as replaced, and the old watcher stays idle without waking the base. The old watcher state is replaced even when keep-warm had already stopped silently. A base of another session is never replaced

#### Scenario AC-34: Bases on two models are listed apart
- **GIVEN:** a base started on one model and a base started on another model in the same project
- **WHEN:** the developer runs `faber-cache status`
- **THEN:** both bases are shown, each with its model, and neither is marked as replaced

#### Scenario AC-35: After a lapse, a fork prompt resumes keep-warm
- **GIVEN:** a base whose keep-warm until 18:00 was recorded as lapsed at 13:30
- **WHEN:** a new fork of the base sends its first prompt at 14:00 and nothing else happens
- **THEN:** keep-warm is recorded as resumed at 14:00, and the watcher exits with the ping exit code at 14:50

#### Scenario AC-36: A lapse releases the sleep hold
- **GIVEN:** a base on macOS with keep-warm until 18:00, default settings, and the sleep hold active
- **WHEN:** the watcher records keep-warm as lapsed
- **THEN:** the sleep hold is gone, and `faber-cache status` shows the hold as off

#### Scenario AC-37: On Windows keep-awake is shown as not available
- **GIVEN:** the plugin on Windows with default settings
- **WHEN:** keep-warm is turned on
- **THEN:** no sleep hold is taken, and the skill and `faber-cache status` say keep-awake is not available on this system

#### Scenario AC-38: A watcher that exits with an unexpected code is not restarted
- **GIVEN:** a base with keep-warm until 18:00 and a waiting watcher
- **WHEN:** the watcher ends with an exit code other than ping or stop at 14:20
- **THEN:** the base starts no new watcher, records the failure with one command, its reply says keep-warm stopped with an error, and `faber-cache status` shows the failure

#### Scenario AC-39: Status shows keep-warm stopped when the watcher is gone
- **GIVEN:** a base with keep-warm until 18:00, and the app closed at 14:00 so the watcher stopped recording its heartbeat
- **WHEN:** the developer runs `faber-cache status` at 14:30
- **THEN:** keep-warm is shown as "stopped (no watcher)", not as running

#### Scenario AC-41: A sleep longer than the lifetime that ends after the end time wakes nothing
- **GIVEN:** a base last read at 16:00 with keep-warm until 18:00, and the Mac asleep from 16:10 to 18:05
- **WHEN:** the Mac wakes at 18:05
- **THEN:** the watcher records keep-warm as lapsed and ended, does not exit, and the base sends no request

#### Scenario AC-40: A sleep that ends after the end time stops keep-warm
- **GIVEN:** a base with keep-warm until 18:00 whose watcher is waiting, and the Mac asleep from 17:50 to 18:05
- **WHEN:** the Mac wakes at 18:05
- **THEN:** the watcher exits with the stop exit code, a stop is recorded with no ping, and no new watcher is started

### Group D: Status

#### Scenario AC-11: Status shows a desktop base with ping attempts and an unconfirmed likely-warm time
- **GIVEN:** a desktop base started at 09:00 with keep-warm until 18:00 and three recorded ping attempts, the last at 11:15
- **WHEN:** the developer runs `faber-cache status` at 11:30
- **THEN:** the base is shown with start 09:00, keep-warm until 18:00, `3` ping attempts, and "likely warm until 12:15" marked as not confirmed

#### Scenario AC-12: Status shows keep-warm cost against one rewrite, estimates marked
- **GIVEN:** a desktop base with three pings whose token counts were not reported to this tool
- **WHEN:** the developer runs `faber-cache status`
- **THEN:** the cost of the pings is shown as estimated from the base size (packet plus desktop head) and the measured requests per ping, next to the cost of writing the base again

#### Scenario AC-13: A desktop base past its likely-warm time is unknown, not expired
- **GIVEN:** a desktop base whose last recorded attempt was 90 minutes ago
- **WHEN:** the developer runs `faber-cache status`
- **THEN:** the base's state is shown as "unknown", with the note that forks may have kept it warm

#### Scenario AC-14: An interrupted base load stays an unconfirmed start
- **GIVEN:** the skill's command recorded a base, and the session was closed before its first reply
- **WHEN:** the developer runs `faber-cache status`
- **THEN:** the base is shown as started and not confirmed, and no confirmed cache event is shown for it

#### Scenario AC-15: A base older than its packet is shown as stale
- **GIVEN:** a desktop base recorded with one packet hash, and a packet file edited after it
- **WHEN:** the developer runs `faber-cache status`
- **THEN:** the base is shown as stale with the advice to start a new base

### Group E: Status band

#### Scenario AC-16: The status band shows the base line and a fork line (manual check)
- **GIVEN:** the plugin's status band is on, a base with keep-warm is open, and a fork of it has ended its first turn
- **WHEN:** the developer looks at the base and at the fork
- **THEN:** the base shows "base", a likely-warm end time as a clock time marked `~`, the keep-warm end time with its ping count and the number of forks; the fork shows "fork", what its first request read from cache and its own likely-warm end time, with no pings and no session totals

#### Scenario AC-17: The band shows likely warm after a ping with no later request
- **GIVEN:** the plugin's status band is on in a base whose last ping attempt was recorded 10 minutes ago, and the session reported no request after it
- **WHEN:** the band is drawn
- **THEN:** the band shows "base" and a likely-warm end time one lifetime after the ping, as a clock time marked `~`, the keep-warm end time with the ping count, and no session totals

#### Scenario AC-18: The band in a fork past the likely-warm time warns and shows no pings
- **GIVEN:** the plugin's status band is on in a fork whose own last request, recorded by the `Stop` hook, was 90 minutes ago
- **WHEN:** the band is drawn
- **THEN:** it starts with the warning mark, draws in the alarm color (red), says the cache likely expired at the clock time one lifetime after that request and that the next message writes it again, shows the fork's first read with no session totals, and shows no pings or keep-warm

#### Scenario AC-42: The band without readable records draws nothing
- **GIVEN:** the plugin's status band is on in a base, and reading this tool's records is refused
- **WHEN:** the band is drawn
- **THEN:** it draws nothing, since it cannot tell the session to be a base or a fork

#### Scenario AC-43: Later prompts in an existing fork do not hold the ping back
- **GIVEN:** a base with keep-warm until 18:00 whose watcher started at 14:00, and a fork of the base whose first prompt was at 14:05
- **WHEN:** the fork sends more prompts at 14:30 and 14:50 and the clock reaches 14:55
- **THEN:** status shows the fork's last prompt at 14:50, and the watcher exits with the ping exit code at 14:55 (50 minutes after the fork's first prompt)

#### Scenario AC-44: A new end time reaches a running watcher
- **GIVEN:** a base with keep-warm until 18:00 and a watcher waiting since 14:00
- **WHEN:** the keep-warm plan is changed to 18:30 at 15:00 and the base stays busy until then
- **THEN:** the watcher does not stop at 18:00, and exits with the stop exit code at 18:30

#### Scenario AC-45: The band redraws once a minute
- **GIVEN:** the plugin's status band is on in a base with no request for 10 minutes
- **WHEN:** a minute passes with no event in the session
- **THEN:** the band is drawn again, so a likely-warm end time that has passed now shows the warning

#### Scenario AC-46: The band stays empty in a session that is neither the base nor a known fork
- **GIVEN:** a desktop base for a project, and a new session in the same project opened without Fork
- **WHEN:** the band is drawn in the new session
- **THEN:** nothing is drawn

#### Scenario AC-47: The `Stop` hook keeps a fork's own totals and its first read
- **GIVEN:** a known fork whose transcript holds its parent's copied requests and two requests of its own, each written on two lines
- **WHEN:** the fork's turn ends and the plugin's `Stop` hook runs
- **THEN:** the records keep, for the fork, two requests, their summed cache read, write and uncached input, the first own request's cache read and the last request time; the parent's lines are not counted; a session that is neither a base nor a known fork is not recorded

#### Scenario AC-48: Keep-warm with no end time runs for the default span
- **GIVEN:** a new session at 09:00 and no `keepWarmHours` setting
- **WHEN:** the developer runs `faber-cache-base` with no argument
- **THEN:** keep-warm is recorded until 13:00, the watcher is started, and the skill asks no keep-warm question; with `keepWarmHours: 2` set, it is recorded until 11:00

#### Scenario AC-71: The band draws one short line and shows the details on request
- **GIVEN:** a base with keep-warm until 13:00 after 3 pings and 2 known forks, and a fork of it whose first request read 60K from cache, both warm
- **WHEN:** the band draws in each session, then the developer presses the details button, the band redraws, and then presses the hide button
- **THEN:** by default the base shows "base" and its likely-warm end time, and the fork shows "fork" and its likely-warm end time, each with a details button and without keep-warm, pings, fork count or start read; after the press the same session shows the full line with keep-warm, 3 pings and 2 forks (the base) or the 60K start (the fork), and a hide button, and a redraw keeps it; after the hide press it shows the short line again; another session still shows its short line; a host that gives no button shows the full line

#### Scenario AC-72: The short line keeps every warning and the band's color
- **GIVEN:** the band in its default short line
- **WHEN:** it draws for a fork past its likely-warm time, a base marked broken, a base whose keep-warm stopped with an error, and a fork at the hand-off threshold
- **THEN:** each short line starts with the warning mark and names its warning (cache likely expired at the time, the health state, keep-warm stopped, the context size with "hand-off advised"), in the same color as its full line (`AC-68`); the health cause and advice, the full hand-off advice and the report line show only with the details

### Group F: Several bases and keep-warm for any session (`v0.6`)

#### Scenario AC-49: Two sessions can each hold a current base of the same project and model
- **GIVEN:** a base of a project on one model in session A, inactive (its watcher stopped and last read over an hour ago)
- **WHEN:** the developer runs `faber-cache-base` in a new session B of the same project on the same model
- **THEN:** `faber-cache status` shows both bases as current, with no warning and nothing replaced

#### Scenario AC-50: The hook stops a second base prompt while a base of the project is active (manual measurement, `R-09`)
- **GIVEN:** an active base of a project (watcher running), and a new desktop session in the same project
- **WHEN:** the developer sends `/faber-cache-base` as the new session's first prompt
- **THEN:** the prompt is stopped before any model request (the session's usage stays at zero), and the message names the active base's start time and model and says to fork it or run `faber-cache-base new`

#### Scenario AC-51: A second base whose request is already made is kept, with a warning
- **GIVEN:** an active base of a project on one model, and the hook did not stop the prompt (or `new` was given)
- **WHEN:** the base command runs in the new session on the same model
- **THEN:** the new session is recorded as a base, the older base stays current, and the skill's reply warns that a base of the same project and model was already active, naming its start time

#### Scenario AC-52: A base on another model gets no warning
- **GIVEN:** an active base of a project on one model
- **WHEN:** the base command runs in a new session of the same project on another model
- **THEN:** the new base is recorded with no warning, and both are listed apart

#### Scenario AC-53: The skill in a fork starts a sub-base with no packet read and keep-warm on
- **GIVEN:** a known fork of a base
- **WHEN:** the developer runs `faber-cache-base` in the fork
- **THEN:** the base command prints no packet files and the skill reads none, the fork is recorded as a base whose parent is the first base, the parent stays current, keep-warm runs for the default span, and `status` shows the two as parent and child

#### Scenario AC-54: A fork of a fork that is not a base is joined to the nearest base
- **GIVEN:** a base, and a fork of it (not a base) whose first prompt recorded its host session ID
- **WHEN:** a fork of that fork sends its first prompt, with the fork note naming the first fork's host session ID
- **THEN:** the new fork is recorded as a fork of the base, and its first prompt holds the base's next ping back

#### Scenario AC-55: `faber-cache-keep-warm` keeps a session with no packet warm
- **GIVEN:** a desktop session that is not a base, about 150K tokens long
- **WHEN:** the developer runs `faber-cache-keep-warm` with no argument
- **THEN:** the session is recorded as a base with no packet, nothing is read, a watcher starts for the default span, and the reply gives the end time, the estimate and how to stop it; run again in a base, it changes only the end time

#### Scenario AC-56: The keep-warm estimate uses the session's recorded size
- **GIVEN:** a base whose `Stop` hook recorded a last request of 150K tokens (read, write and uncached input)
- **WHEN:** keep-warm is planned for it
- **THEN:** the estimated ping and rewrite costs are worked out from 150K tokens, not from the packet and the desktop head, and are marked as estimated

### Group G: Context-size warning (`v0.6`)

#### Scenario AC-57: The band warns when a fork's context reaches the hand-off threshold
- **GIVEN:** the plugin's status band is on in a fork of a base whose recorded hand-off point is 150K (feature 08 `FR-05.7`)
- **WHEN:** the last request reports 140,000 read, 9,000 written and 1,500 input
- **THEN:** the band shows the context as about 151K, the point, and the warning to run `/faber-handoff` and fork the base for the same task, or fork the base for a new task

#### Scenario AC-58: No warning below the threshold, without usage, or in the base
- **GIVEN:** the plugin's status band is on, with a recorded hand-off point of 150K for each session
- **WHEN:** a fork's last request reports 120,000 tokens in total, or a fork reports no usage, or a base with a packet reports a last request of 160,000
- **THEN:** the band shows no hand-off warning in any of the three

#### Scenario AC-59: The hand-off threshold follows the plugin setting
- **GIVEN:** `handoffWarnAt` is 100000 in the plugin's settings
- **WHEN:** a fork's last request reports 105,000 tokens in total
- **THEN:** the band shows the hand-off warning

### Group H: Session titles

#### Scenario AC-60: The base names itself after the model, day, start time and project
- **GIVEN:** a new desktop session at 09:14 on 12 December on Opus 5.5, in the project `cache` or in a git worktree of it, with the app's session title tool available
- **WHEN:** the developer runs `faber-cache-base` and the base is recorded
- **THEN:** the session's title is `Base · Opus 5.5 · 12.12 09:14 · cache`

#### Scenario AC-61: A fork's first prompt gets the title instruction
- **GIVEN:** a recorded base and a fork of it whose first prompt carries the app's fork note naming the base's host session ID
- **WHEN:** the plugin's `UserPromptSubmit` hook runs for that prompt
- **THEN:** its output adds the instruction to set the session's title to a short name of the task, without "fork" or the project name

#### Scenario AC-62: Later fork prompts, the base and other sessions get no title instruction
- **GIVEN:** a recorded base and a fork of it that already sent its first prompt
- **WHEN:** the hook runs for the fork's second prompt, for a base prompt, and for a session with no fork note
- **THEN:** none of the three outputs adds a title instruction

#### Scenario AC-63: Without the app's title tool the base keeps its title and says so
- **GIVEN:** a desktop session in which the app's session title tool is not available
- **WHEN:** the developer runs `faber-cache-base`
- **THEN:** the base is recorded, the title stays as the app set it, and the reply says in one line that the title could not be set

#### Scenario AC-64: Named forks read the whole base (manual measurement)
- **GIVEN:** a `faber-cache-base` base with its title set
- **WHEN:** two forks are started and each sets its own title on its first prompt
- **THEN:** each fork's first request reads the whole base from cache, each fork has its task's name as its title, and the base keeps its own

#### Scenario AC-65: A base with no packet shows the warning
- **GIVEN:** a session kept warm with `faber-cache-keep-warm` (a base with no packet) whose recorded hand-off point is 150K (feature 08 `FR-05.7`)
- **WHEN:** its last request reports 160,000 tokens
- **THEN:** the band shows the hand-off warning, naming a fork of the project's morning base as the next step

#### Scenario AC-66: The warning uses the last request, not the session's totals
- **GIVEN:** a fork whose requests sum to 400,000 tokens and whose last request is 90,000 tokens
- **WHEN:** the band draws
- **THEN:** it shows the context as about 90K and no hand-off warning

#### Scenario AC-67: The `Stop` hook keeps the size fields, and older records count as unknown
- **GIVEN:** a base recorded in a new session whose skill turn ended at 70,000 tokens, a fork of it, and a base recorded before these fields existed
- **WHEN:** a turn ends in the new base and in the fork and the plugin's `Stop` hook runs
- **THEN:** the records keep the transcript path, the first request's cache read, input, write and model, the last request's time and size, and for the base its skill-turn size of 70,000 and that the skill turn was the first; for the older base these fields are shown as unknown until its next turn

#### Scenario AC-68: The band draws red for an expired or broken cache and yellow for advice
- **GIVEN:** the plugin's status band is on
- **WHEN:** the band draws in each of these sessions
- **THEN:** a fork past its likely-warm time, a base marked broken, a fork whose base is marked broken, a base whose keep-warm stopped with an error, and an expired fork that is also at the hand-off threshold draw in the alarm color (red); a fork at the hand-off threshold and a base marked likely dropped draw in the warning color (yellow); a fresh fork draws dim

#### Scenario AC-69: Keep-warm turned off stops a running watcher at its next check, with no ping
- **GIVEN:** a base with keep-warm until 18:00 and a watcher waiting since 14:00 with the keep-awake hold on
- **WHEN:** keep-warm is turned off (`--until no`) at 14:30 and the watcher's next check comes at 14:55, past the 50-minute gap
- **THEN:** the watcher exits with the stop exit code, not ping, records keep-warm as off with no ping and releases the hold; a watcher started again on that base stops at once instead of failing; a lapsed watcher, or one whose next check comes a lifetime after the last read, stays idle with no stop recorded and a later prompt does not resume it; once off, the watcher writes nothing, so keep-warm turned on again keeps its new end time; a replaced base's watcher stays idle

#### Scenario AC-70: Keep-warm commands find the base from a shell with no session ID
- **GIVEN:** a current desktop base of a project and a shell with no `CLAUDE_CODE_SESSION_ID` (the app's `!` prompt)
- **WHEN:** the developer runs `faber-cache desktop-keep-warm-plan --until no` with no `--base`
- **THEN:** the base is found by the host session ID, else as the project's only current base from the project folder or a folder inside it, and keep-warm is turned off; from another folder, or with two current bases of the project, the command asks for `--base <id>` and names the bases; from a known fork's shell it names the base and asks for `--base`

### Launch checks

#### Scenario AC-73: Desktop setup explains the missing document
- **GIVEN:** a project with only CLAUDE.md and README.md
- **WHEN:** the developer starts a desktop base
- **THEN:** the command stops with directions for adding a document to the local packet list

#### Scenario AC-74: A five-minute setting disables desktop pings
- **GIVEN:** a session explicitly configured for five-minute caching
- **WHEN:** the developer requests keep-warm
- **THEN:** the plan reports that keep-warm is off because the cache would expire before the ping
- **AND:** after ten idle minutes, status no longer reports a warm base, the band shows likely expiry at five minutes and the old base does not block a new one. A fork records the same pre-fork expiry and uses five minutes from its own last request.
