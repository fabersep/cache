---
id: feature.shared-base-sessions.acceptance_criteria
type: acceptance_criteria
feature: shared-base-sessions
status: in_review
last_updated: 2026-12-17
---

# Shared Base Sessions — Acceptance Criteria (BDD)

> **Purpose:** the testable contract for [prd.md](prd.md). **Read share** is the cache read of a run's first request divided by a reference prefix (input plus cache write plus cache read of one first request): the warm session's when the mode needs a warm-up, else the base session's, and in prefix mode the run's own (`FR-09.2`). Cache figures come from the engine's own usage for that first request.

---

## 1. Scenario Coverage & Traceability Matrix

| Scenario ID | Requirement | Group | Summary | Status |
| :--- | :--- | :--- | :--- | :--- |
| `AC-01` | `FR-01`, `FR-12` | Happy Path | Same inputs give the same key | `Passing` (test) |
| `AC-02` | `FR-01` | Edge Case | A changed packet file gives a new key | `Passing` (test) |
| `AC-03` | `FR-01` | Edge Case | A new engine version gives a new key | `Passing` (test) |
| `AC-04` | `FR-01`, `FR-10` | Error Handling | A packet with a secret is refused before sending | `Passing` (test) |
| `AC-05` | `FR-01` | Error Handling | An oversized packet is refused with sizes per file | `Passing` (test) |
| `AC-06` | `FR-01` | Edge Case | Two tool profiles of one project are two bases | `Passing` (test) |
| `AC-07` | `FR-01` | Error Handling | Default-prompt mode is refused without the per-machine-sections setting | `Passing` (test) |
| `AC-08` | `FR-02` | Happy Path | A default-prompt build has a warm session | `Passing` (test) |
| `AC-09` | `FR-02` | Happy Path | A headless run uses fixed-prompt mode with no warm session | `Passing` (test) |
| `AC-10` | `FR-02`, `FR-05` | Happy Path | A task on a fresh base reads at least 90% | `Passing` (test) |
| `AC-11` | `FR-02`, `FR-09` | Happy Path | A build records base and warm-up costs | `Passing` (test) |
| `AC-12` | `FR-03` | Edge Case | Two callers on a missing base build it once | `Passing` (test) |
| `AC-13` | `FR-03` | Error Handling | A failed warm-up is retried on the same base | `Passing` (test) |
| `AC-14` | `FR-03`, `FR-05` | Happy Path | A fan-out warms first, then every fork reads at least 90% | `Passing` (test) |
| `AC-15` | `FR-03` | Edge Case | A lock left by a dead process is taken over | `Passing` (test) |
| `AC-16` | `FR-03` | Edge Case | A session the engine cannot resume means a rebuild | `Passing` (test) |
| `AC-17` | `FR-04` | Happy Path | A fork within the lifetime reuses the base | `Passing` (test) |
| `AC-18` | `FR-04` | Edge Case | A base inside the safety margin is rebuilt once | `Passing` (test) |
| `AC-19` | `FR-04` | Edge Case | Fewer uses than break-even run without a base | `Passing` (test) |
| `AC-20` | `FR-04` | Happy Path | `warm` builds ahead of a batch and leaves no timer | `Passing` (test) |
| `AC-21` | `FR-05` | Happy Path | A headless fork runs read-only by default | `Passing` (test) |
| `AC-22` | `FR-05` | Error Handling | An engine error is reported and the base stays good | `Passing` (test) |
| `AC-23` | `FR-05`, `FR-09` | Edge Case | A low read share is a cache miss, not a failure | `Passing` (test) |
| `AC-24` | `FR-06` | Happy Path | `open --print` gives the interactive fork command | `Passing` (test) |
| `AC-25` | `FR-06`, `FR-11` | Happy Path | An interactive fork's first request reads at least 90% (manual measurement) | `Pending` |
| `AC-26` | `FR-07` | Happy Path | agy runs in prefix mode with the packet first and no base | `Passing` (test) |
| `AC-27` | `FR-07` | Edge Case | An unmeasured agy mode promises no saving | `Passing` (test) |
| `AC-28` | `FR-07` | Error Handling | A missing or logged-out engine is named by `doctor` | `Passing` (test) |
| `AC-29` | `FR-07` | Happy Path | Codex forks when its CLI allows it, else prefix mode | `Pending` |
| `AC-30` | `FR-08` | Happy Path | Claude Code lists the four MCP tools | `Pending` |
| `AC-31` | `FR-08` | Happy Path | `cache_run` returns replies and records | `Passing` (test) |
| `AC-32` | `FR-08` | Edge Case | `cache_run` from inside a fork is refused | `Passing` (test) |
| `AC-33` | `FR-08`, `FR-10` | Edge Case | `cache_run` stays read-only whatever the project's config | `Passing` (test) |
| `AC-34` | `FR-08` | Error Handling | A timed-out `cache_run` stops its child processes | `Passing` (test) |
| `AC-35` | `FR-08` | Edge Case | Calling every MCP tool deletes nothing | `Passing` (test) |
| `AC-36` | `FR-09` | Happy Path | Every build, warm-up and run writes one record line | `Passing` (test) |
| `AC-37` | `FR-09` | Edge Case | A multi-turn fork's read share comes from its first request | `Passing` (test) |
| `AC-38` | `FR-09` | Happy Path | `stats` shows read share, base and warm-up costs, and tokens saved | `Passing` (test) |
| `AC-39` | `FR-09` | Edge Case | `doctor` names what differs for a cache miss | `Passing` (test) |
| `AC-40` | `FR-09` | Edge Case | Hook output at fork time is counted as the fork's own tokens | `Passing` (test) |
| `AC-41` | `FR-10` | Edge Case | No permission bypass for a headless fork unless configured | `Passing` (test) |
| `AC-42` | `FR-10` | Edge Case | No file is written inside a git checkout | `Passing` (test) |
| `AC-43` | `FR-11` | Happy Path | An unmeasured mode is listed as unmeasured | `Passing` (test) |
| `AC-44` | `FR-11` | Happy Path | A measurement sets the mode's warm-up flag and break-even count | `Passing` (test) |
| `AC-45` | `FR-01`, `FR-10` | Error Handling | A packet with a machine-specific path is refused | `Passing` (test) |
| `AC-46` | `FR-03` | Error Handling | Two failed warm-ups leave nothing registered and the task runs with no base | `Passing` (test) |
| `AC-47` | `FR-03` | Edge Case | A lock wait that times out runs the task with no base | `Passing` (test) |
| `AC-48` | `FR-04` | Edge Case | With no expected uses and break-even above 1, the second call builds the base | `Passing` (test) |
| `AC-58` | `FR-04` | Happy Path | With no expected uses and break-even of 1, the first call builds the base | `Passing` (test) |
| `AC-59` | `FR-13` | Happy Path | `model <name>` writes the global model and `model` shows the one in effect | `Passing` (test) |
| `AC-60` | `FR-13` | Happy Path | `model <name> --project` writes only that project's model, which wins over the global one | `Passing` (test) |
| `AC-61` | `FR-13` | Happy Path | `model --unset --project` removes the project's model | `Passing` (test) |
| `AC-62` | `FR-13` | Error Handling | A name with illegal characters, or `--unset` without `--project`, is refused and nothing is written | `Passing` (test) |
| `AC-49` | `FR-06` | Happy Path | Launching `open` updates the last read time and writes an open record | `Passing` (test) |
| `AC-50` | `FR-06` | Error Handling | `open` with an engine that cannot fork is refused | `Passing` (test) |
| `AC-51` | `FR-08` | Error Handling | A `cache_run` over the task limit is refused whole | `Passing` (test) |
| `AC-52` | `FR-09` | Edge Case | A run with no base is never flagged as a cache miss | `Passing` (test) |
| `AC-53` | `FR-09` | Edge Case | A fixed-prompt fork's read share uses the base's first request | `Passing` (test) |
| `AC-54` | `FR-08` | Happy Path | Antigravity lists the four MCP tools | `Pending` |
| `AC-55` | `FR-08` | Happy Path | Codex lists the four MCP tools (v0.2) | `Pending` |
| `AC-56` | `FR-11` | Edge Case | A new engine version whose forks miss the bar marks the mode "re-check" | `Passing` (test) |
| `AC-57` | `FR-11` | Happy Path | The agy measurement runs three times and records the later two | `Passing` (test + measured 2026-11-29) |

---

## 2. BDD Authoring Rules

1. Behavior over implementation: commands, MCP tools, records and engine usage, never internal names.
2. One outcome per scenario.
3. "Fresh base" means a base whose last read is within its lifetime minus the safety margin.
4. Unless a scenario says otherwise, every `faber-cache run` passes `--uses 3`, so a missing base is built on the first call (`FR-04.3`).

---

## 3. Detailed BDD Scenarios

### Group A: Key, profiles and packet

#### Scenario AC-01: Same inputs give the same key
- **GIVEN:** a project whose packet files, engine, engine version, model, mode, profile and settings have not changed
- **WHEN:** `faber-cache status --project .` is run twice
- **THEN:** both show the same base key

#### Scenario AC-02: A changed packet file gives a new key
- **GIVEN:** a fresh base for a project
- **WHEN:** one line of the project's master PRD changes and a task is run
- **THEN:** the run's record names a new key and a new base, and the old base is not forked

#### Scenario AC-03: A new engine version gives a new key
- **GIVEN:** a fresh base made with one Claude Code version
- **WHEN:** Claude Code is updated and a task is run
- **THEN:** the record shows a new key with the new engine version

#### Scenario AC-04: A packet with a secret is refused
- **GIVEN:** a packet file that holds an API key
- **WHEN:** a base is built
- **THEN:** the command exits non-zero, shows the finding with the value redacted, and no engine is started

#### Scenario AC-05: An oversized packet is refused
- **GIVEN:** packet files whose total is over the configured size
- **WHEN:** a base is built
- **THEN:** the command exits non-zero and lists each file's size, and no engine is started

#### Scenario AC-06: Two profiles, two bases
- **GIVEN:** a fresh read-only base for a project
- **WHEN:** a task is run with the "card" profile
- **THEN:** the record names a different key and a new base, and the read-only base is unchanged

#### Scenario AC-07: Default-prompt mode needs its setting
- **GIVEN:** Claude Code with the per-machine-sections setting off
- **WHEN:** `faber-cache open --project .` runs
- **THEN:** it exits non-zero, names the setting, and starts no engine

### Group B: Build and warm-up

#### Scenario AC-08: Default-prompt build has a warm session
- **GIVEN:** the Claude Code adapter in default-prompt mode, whose measurement set "needs warm-up"
- **WHEN:** `faber-cache warm --project . --mode default` builds a base
- **THEN:** the registry entry holds a base session ID and a different warm session ID

#### Scenario AC-09: Headless run uses fixed-prompt mode
- **GIVEN:** no base for a project and no mode given by the caller
- **WHEN:** `faber-cache run --project . --route fork --uses 3 "task"` runs
- **THEN:** the build record names the fixed-prompt mode and the registry entry holds no warm session ID

#### Scenario AC-10: A task reads the stable part from cache
- **GIVEN:** a fresh base
- **WHEN:** `faber-cache run --project . "task"` runs
- **THEN:** the run's record shows a read share of at least 90%

#### Scenario AC-11: Build costs are recorded
- **GIVEN:** no base for a project in default-prompt mode
- **WHEN:** a base is built and warmed
- **THEN:** the records hold one line for the build and one for the warm-up, each with cache write and cache read

### Group C: Registry and locks

#### Scenario AC-12: Two callers build once
- **GIVEN:** no base for a project
- **WHEN:** two `faber-cache run` commands start at the same moment
- **THEN:** the records show exactly one build, and both runs fork the same session

#### Scenario AC-13: A failed warm-up is retried on the same base
- **GIVEN:** no base for a project in default-prompt mode, and an engine that fails the first warm-up
- **WHEN:** `faber-cache warm --project . --mode default` runs
- **THEN:** the records show one build and two warm-up attempts on the same base session ID, and the registry entry is written only after the second succeeds

#### Scenario AC-14: Fan-out warms first
- **GIVEN:** no base for a project and a task file with five tasks
- **WHEN:** `faber-cache run --project . --tasks tasks.txt` runs
- **THEN:** the build (and warm-up) records come before every fork record, and all five forks show a read share of at least 90%

#### Scenario AC-15: A dead process's lock is taken over
- **GIVEN:** a key's lock held by a process that no longer runs
- **WHEN:** a task is run for that key
- **THEN:** the run builds the base and completes instead of waiting until the timeout

#### Scenario AC-16: Unresumable session
- **GIVEN:** a registry entry whose session the engine answers with a resume error
- **WHEN:** a task is run
- **THEN:** the base is rebuilt, the run completes, and the old entry is replaced

### Group D: Lifetime and break-even

#### Scenario AC-17: Reuse within the lifetime
- **GIVEN:** a base last read 10 minutes ago, with a 60-minute lifetime
- **WHEN:** a task is run
- **THEN:** no build record is written and the run forks the existing session

#### Scenario AC-18: Rebuild inside the safety margin
- **GIVEN:** a base last read 57 minutes ago, with a 60-minute lifetime and a 5-minute margin
- **WHEN:** a task is run
- **THEN:** exactly one build is recorded before the fork

#### Scenario AC-19: Below break-even, no base
- **GIVEN:** no base for a project and a mode whose break-even count is 2
- **WHEN:** `faber-cache run --project . --uses 1 "task"` runs
- **THEN:** the record shows a run with no base and no base is added to the registry

#### Scenario AC-20: Warm leaves no timer
- **GIVEN:** a host with no FaberSEP Cache processes running
- **WHEN:** `faber-cache warm --project .` finishes
- **THEN:** no FaberSEP Cache process or scheduled job remains

### Group E: Runs and failures

#### Scenario AC-21: Read-only by default
- **GIVEN:** a project whose config names no profile for headless runs
- **WHEN:** a task asks the fork to edit a file
- **THEN:** the file is unchanged and the reply says it could not edit it

#### Scenario AC-22: Engine error keeps the base
- **GIVEN:** a fresh base and an engine that returns an error for one fork
- **WHEN:** that fork fails and another task is run
- **THEN:** the first run is reported with the engine's message, and the second forks the same session

#### Scenario AC-23: Cache miss is not a failure
- **GIVEN:** a fork whose read share comes back under 90%
- **WHEN:** the run finishes
- **THEN:** the reply is returned, the command exits zero, and the record is flagged as a cache miss

### Group F: Interactive open

#### Scenario AC-24: Print the open command
- **GIVEN:** a fresh default-prompt base for the Claude Code adapter
- **WHEN:** `faber-cache open --project . --print` runs
- **THEN:** it prints one command that resumes the warm session as a new session in the project folder

#### Scenario AC-25: Interactive first request from cache (manual, `FR-11`)
- **GIVEN:** a fresh default-prompt base
- **WHEN:** the developer runs the printed command and sends one message
- **THEN:** the measurement record for that session shows its first request read at least 90% of the warm session's prefix from cache

### Group G: Other engines

#### Scenario AC-26: agy in prefix mode
- **GIVEN:** the agy adapter
- **WHEN:** two tasks are run for the same project
- **THEN:** both runs sent the same packet first, no base session ID is stored, and each record holds the cache read agy reported for its first turn

#### Scenario AC-27: Unmeasured agy promises nothing
- **GIVEN:** the agy adapter with no passed measurement
- **WHEN:** a task is run with it
- **THEN:** the run's record and output say "unverified: no cache saving promised"

#### Scenario AC-28: Missing engine named
- **GIVEN:** a host where Codex is not installed
- **WHEN:** `faber-cache doctor` runs
- **THEN:** it lists Codex as not installed and starts no Codex process

#### Scenario AC-29: Codex fork or prefix mode
- **GIVEN:** the Codex adapter on a host with Codex installed
- **WHEN:** two tasks are run for the same project
- **THEN:** the records say whether they forked a saved session or ran in prefix mode, and show the cached tokens Codex reported

### Group H: MCP server

#### Scenario AC-30: Tools listed in Claude Code
- **GIVEN:** `faber-cache mcp` added to Claude Code
- **WHEN:** Claude Code lists its MCP tools
- **THEN:** it shows `cache_status`, `cache_warm`, `cache_run` and `cache_open_command`

#### Scenario AC-31: `cache_run` returns replies and records
- **GIVEN:** a fresh base
- **WHEN:** an agent calls `cache_run` with two tasks
- **THEN:** the result holds two replies and two records with their read shares

#### Scenario AC-32: No nested forks
- **GIVEN:** a fork started by `cache_run`
- **WHEN:** that fork calls `cache_run`
- **THEN:** the call is refused with a message and no engine process is started

#### Scenario AC-33: MCP runs stay read-only
- **GIVEN:** a project whose config gives headless CLI runs the "card" profile
- **WHEN:** an agent calls `cache_run` with a task that edits a file
- **THEN:** the file is unchanged and the record names the read-only profile

#### Scenario AC-34: Timeout stops children
- **GIVEN:** a `cache_run` call whose tasks run longer than its timeout
- **WHEN:** the timeout passes
- **THEN:** no engine process started by that call is still running, and the result lists the stopped tasks

#### Scenario AC-35: Nothing deleted through MCP
- **GIVEN:** a project with one fresh base and five records
- **WHEN:** an agent calls each of the four MCP tools once
- **THEN:** the registry still holds that base, the engine can still resume its session, and the records file holds at least the same five lines

### Group I: Records, stats and doctor

#### Scenario AC-36: One record per step
- **GIVEN:** an empty records file
- **WHEN:** one build, one warm-up and three runs happen
- **THEN:** the records file has exactly five lines, each with engine, mode, profile, model, key, first-request cache write and read, and outcome

#### Scenario AC-37: First request only
- **GIVEN:** a fork that takes five turns, whose later turns read more from cache than its first
- **WHEN:** its record is written
- **THEN:** its read share equals its first request's cache read divided by the warm session's prefix, and the five-turn totals are recorded separately

#### Scenario AC-38: Stats show the saving
- **GIVEN:** records of one build, one warm-up and five runs on one base
- **WHEN:** `faber-cache stats --project .` runs
- **THEN:** it shows five runs, their mean read share, the base and warm-up costs, and the stable-part tokens read from cache instead of sent fresh
- **AND:** it shows what was paid and an "at least" saving against fresh sessions, as a share, in dollars when a run that resumes nothing reported its cost, or says the base has not paid back yet (`FR-09.6`)

#### Scenario AC-39: Doctor explains a miss
- **GIVEN:** a flagged cache miss whose run used a different tool set from its base
- **WHEN:** `faber-cache doctor` runs
- **THEN:** it names the tool set as the difference

#### Scenario AC-40: Hook output counted as the fork's own
- **GIVEN:** a session-start hook that prints a line when a session is forked
- **WHEN:** a default-prompt fork runs
- **THEN:** its read share is at least 90% and its record counts the hook's text among the fork's own tokens

#### Scenario AC-41: No bypass unless configured
- **GIVEN:** a project whose config names no permission-bypass profile
- **WHEN:** any headless fork runs
- **THEN:** the fork's engine was started without a permission-bypass mode

#### Scenario AC-42: Nothing inside a checkout
- **GIVEN:** a clean git checkout of the project
- **WHEN:** a base is built and three tasks run
- **THEN:** `git status` in that checkout shows no new or changed files

### Group J: Measurement gate

#### Scenario AC-43: Unmeasured mode listed
- **GIVEN:** an adapter mode with no entry in the package's measured-modes data
- **WHEN:** `faber-cache doctor` runs
- **THEN:** it lists that mode as unmeasured

#### Scenario AC-44: Measurement sets the flags
- **GIVEN:** a recorded measurement of a mode whose direct forks read 95% and whose forks of a fork read 100%
- **WHEN:** `faber-cache doctor` runs
- **THEN:** it shows the mode with "needs warm-up: no" and a whole-number break-even count computed from the measured costs (1 for the fixed-prompt mode measured 2026-11-28, as `FR-04.4` and `AC-58` state)

### Group K: Added in spec review

#### Scenario AC-45: A machine-specific path is refused
- **GIVEN:** a packet file that holds an absolute path into a user's home folder
- **WHEN:** a base is built
- **THEN:** the command exits non-zero, shows the finding redacted, and no engine is started

#### Scenario AC-46: Two failed warm-ups
- **GIVEN:** no base for a project in default-prompt mode, and an engine that fails both warm-up attempts
- **WHEN:** `faber-cache run --project . --mode default "task"` runs
- **THEN:** the registry holds no entry for the key, the records show two failed warm-ups, and the task's record shows a run with no base

#### Scenario AC-47: Lock wait timeout
- **GIVEN:** a key whose lock is held by a running build longer than the configured wait
- **WHEN:** a second `faber-cache run` for the key starts
- **THEN:** it completes with no base and its record says "lock timeout"

#### Scenario AC-48: Second call builds the base
- **GIVEN:** no base for a project, in a mode whose break-even count is 2
- **WHEN:** `faber-cache run --project . --mode default "task A"` and then `faber-cache run --project . --mode default "task B"` run within the lifetime, neither with `--uses`
- **THEN:** the first record shows a run with no base, and the second shows a build followed by a fork

#### Scenario AC-49: Launching `open`
- **GIVEN:** a fresh default-prompt base last read 20 minutes ago
- **WHEN:** `faber-cache open --project .` launches a session
- **THEN:** `faber-cache status --project .` shows the base read less than a minute ago, and the records hold one "open" line with the session IDs and no token figures

#### Scenario AC-50: No interactive open without a fork
- **GIVEN:** the agy adapter
- **WHEN:** `faber-cache open --project . --engine agy` runs
- **THEN:** it exits non-zero with a message that agy has no fork, and starts no process

#### Scenario AC-51: Too many tasks
- **GIVEN:** an MCP task limit of 5
- **WHEN:** an agent calls `cache_run` with 6 tasks
- **THEN:** the call is refused with the limit in its message, and no engine process is started

#### Scenario AC-52: No-base runs are not misses
- **GIVEN:** no base for a project
- **WHEN:** `faber-cache run --project . --uses 1 "task"` runs
- **THEN:** its record is not flagged as a cache miss and `faber-cache stats` lists no runs under the bar

#### Scenario AC-53: Fixed-prompt reference prefix
- **GIVEN:** a fresh fixed-prompt base whose first request had 13,519 tokens in total
- **WHEN:** a fork's first request reads 12,870 tokens from cache
- **THEN:** its record shows a read share of 95.2%

#### Scenario AC-54: Tools listed in Antigravity
- **GIVEN:** `faber-cache mcp` added to Antigravity
- **WHEN:** Antigravity lists its MCP tools
- **THEN:** it shows `cache_status`, `cache_warm`, `cache_run` and `cache_open_command`

#### Scenario AC-55: Tools listed in Codex (v0.2)
- **GIVEN:** `faber-cache mcp` added to Codex
- **WHEN:** Codex lists its MCP tools
- **THEN:** it shows `cache_status`, `cache_warm`, `cache_run` and `cache_open_command`

#### Scenario AC-56: Re-check after a version change
- **GIVEN:** a measured mode, and a new minor engine version whose first fork reads under 90%
- **WHEN:** `faber-cache doctor` runs
- **THEN:** it marks that mode "re-check" with the new engine version

#### Scenario AC-57: agy measurement
- **GIVEN:** the agy adapter and a packet over the engine's minimum cacheable size
- **WHEN:** the agy measurement runs
- **THEN:** its record holds three single-turn runs at about 0, 1 and 10 minutes, and the turn-1 cache read of the second and third

#### Scenario AC-58: First call builds when a base costs no more than a run
- **GIVEN:** no base for a project, in the fixed-prompt mode whose break-even count is 1
- **WHEN:** `faber-cache run --project . --route fork "task A"` runs without `--uses`
- **THEN:** its records show a build followed by a fork, and the registry holds the base

#### Scenario AC-59: Global model
- **GIVEN:** no model set in the config
- **WHEN:** `faber-cache model opus` runs, then `faber-cache model`
- **THEN:** the config holds `"model": "opus"`, the output shows it as the one in effect, and it warns that each model has its own base

#### Scenario AC-60: Project model
- **GIVEN:** a global model `sonnet`
- **WHEN:** `faber-cache model haiku --project <p>` runs
- **THEN:** the config holds `haiku` for that project only, the global model is unchanged, and `model --project <p>` shows `haiku` in effect

#### Scenario AC-61: Unset the project model
- **GIVEN:** a project with its own model
- **WHEN:** `faber-cache model --unset --project <p>` runs
- **THEN:** the project's model is removed and the global one is in effect again

#### Scenario AC-62: Bad input
- **GIVEN:** any config
- **WHEN:** `faber-cache model "opus; rm"` or `faber-cache model --unset` runs
- **THEN:** it exits with an error and the config file is unchanged
