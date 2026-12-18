---
id: feature.terminal-base-route.prd
type: prd
feature: terminal-base-route
status: in_review
last_updated: 2026-12-18
---

# Terminal Base Route and Keep-Warm — Product Requirements Document (PRD)

> **Purpose:** `faber-cache open` in the terminal starts every interactive session as a fork of one managed base session per cache key, instead of a fresh session with the packet in its system prompt, and a single background watcher per key keeps that base warm through idle gaps with a short headless resume request. Verification: [acceptance_criteria.md](acceptance_criteria.md) (`AC-XX`). Facts: [research/2026-12-14-cli-keep-warm-and-fork-gates.md](../../research/2026-12-14-cli-keep-warm-and-fork-gates.md). Changes the `open` row of [feature 05](../05-claude-usage/prd.md) `FR-10`; follows the keep-warm rules of [feature 06](../06-claude-desktop-base/prd.md) `FR-03` where the terminal allows. Replaces an earlier unmerged draft of a terminal keep-warm built on fresh headless pings, which the 2026-12-14 measurement showed cannot warm an interactive session.

---

## 1. Capability Scope Matrix

| Capability | Target Release | Priority | Primary User / Caller | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Terminal base route** for `faber-cache open`: one managed base per key, every session a fork of it | `v0.8` | `P0 (Must Have)` | Developer in the terminal | `Built` |
| **Terminal keep-warm**: one watcher per key, headless resume ping after 50 idle minutes, until an end time | `v0.8` | `P0 (Must Have)` | Developer in the terminal | `Built` |
| **Rebuild notice and optional confirmation** (cold, expired, packet changed) | `v0.8` | `P0 (Must Have)` | Developer in the terminal | `Built` |
| **Terminal base and keep-warm in `status` and the terminal status band** | `v0.8` | `P1 (Should Have)` | Developer in the terminal | `Built` |
| **Per-fork arguments (`--effort`, `-- <engine-args...>`)** | `v0.9` | `P1 (Should Have)` | Developer in the terminal | `Built` |
| **Fork-centric terminal status band and live fork tracking** | `v0.9` | `P1 (Should Have)` | Developer in the terminal | `Built` |
| **Fresh-session route for `open`** (feature 05) | `v0.8` | `P0 (Must Have)` | Developer in the terminal | Removed (owner, 2026-12-14) |
| **`faber-cache run`, `warm` and MCP tools** stay on the system-prompt route (feature 05), except the MCP open-command tool (`FR-01.10`) | — | — | Orchestrating tool | Unchanged |

---

## 2. Problem Statement & Value

### 2.1 Problem
Since feature 05, `faber-cache open` starts a fresh interactive session with the packet added to the system prompt. Measured on 2026-12-14 (Claude Code 2.1.346, about 37K packet tokens):
- Every fresh interactive session reads the packet but writes Claude Code's own per-session tail again: about 12.3K tokens (skills, MCP tools, user memory), about $0.108 per open on Opus 5.5 list prices. This tail is Claude Code's, not this tool's; it remains even with all user settings off (6.7K).
- Nothing keeps the packet warm through an idle gap of more than an hour (a meeting, lunch), so the next open writes the whole packet again (about $0.40).
- A fresh headless `claude -p` request, even with the same flags, builds a prefix about 520 tokens shorter than an interactive session and reads none of its packet, in either direction. A headless ping therefore cannot keep a fresh-session route warm, and an interactive ping rewrites the 12.3K tail each time (break-even only after 2 to 3 idle hours).

The same measurement showed a cheaper path: an interactive fork of a base session (`--resume <base> --fork-session`) reads 93% of it and writes only 4.5K to 5.0K (about $0.050 per open), and a headless resume of the base (`claude -p --resume <base>`) reads it at 94% and writes 4.3K (about $0.047 per ping), because a resumed session replays the base's own system prompt.

### 2.2 Expected Outcome
- The developer keeps typing `faber-cache open`. The first open of a key builds the base and forks it; every later open forks it directly, at less than half the write of a fresh session.
- One watcher per key keeps the base warm for 4 hours by default (or until a chosen time), sending a ping only after 50 minutes with no session reading the base, so active work costs no ping.
- Every open says in one line whether it forks a warm base or builds one, and why; a developer who wants to decide can ask to be asked first.
- Headless work (`run`, fan-outs, the MCP tools) keeps the system-prompt route, which reads the whole packet with a small write and needs no base.

---

## 3. Explicit Non-Goals

- **NG-01:** no change to `faber-cache run`, `warm`, the MCP tools other than the open-command tool (`FR-01.10`), or the library's run and warm functions: they stay on feature 05's system-prompt route. A terminal base is never used by a headless task. The library's fresh-session open functions (`planOpen`, `launchOpen`, `OpenPlan`) are removed with that route (`FR-01.1`), a breaking change of the library (owner, 2026-12-14).
- **NG-02:** no use of a terminal base from the desktop app, and no use of a desktop base (feature 06) from the terminal. The two keep separate records, watchers and commands; stopping one never touches the other.
- **NG-03:** no always-on service. A watcher is started only by `open` or `keep-warm`, has a finite end time, and exits at that time or when stopped; nothing is installed as a login item or system service.
- **NG-04:** no engine other than Claude Code. `agy` keeps its prefix route (feature 04); Codex is out of scope.
- **NG-05:** no reading of Claude Code's session files or message content to detect activity; base activity comes from this tool's own records and the documented telemetry event of feature 05 `R-07`, and the documented status-line input is used for display only (`FR-07.2`).
- **NG-06:** no override of a sleep the developer asks for or a closed lid; after such a sleep the lapse rules (`FR-05.4`) apply.

---

## 4. Functional Requirements

### FR-01: Terminal base route for `open`
1. `faber-cache open` on Claude Code always uses the terminal base route. Feature 05's fresh-session route and feature 01's fork route are removed from `open` (owner, 2026-12-14, `OQ-02`): `open --route system-prompt` and `open --route fork` are refused with a message that names this feature. `run` and `warm` keep their routes (`NG-01`).
2. A terminal base belongs to one cache key: project, model, Claude Code version, packet hash, the fingerprint of the tool list and of the settings that shape the system prompt, and the active login where Claude Code reports it (feature 05 `FR-09.1`). Every key has at most one current terminal base. Effort is not part of the key on the measured API-key and subscription Claude 5.x models (feature 05 `R-05`); on setups where effort may split the cache (other models, Amazon Bedrock, Google Cloud, a gateway, disabled experimental betas, HIPAA, or undetermined setups), an explicit `--effort` on a fork is handled under `FR-01.4`, `FR-02.1` and `FR-07.3`.
3. When the key has no current base, or its base is past its lifetime (`FR-02.1`), `open` builds one: a headless Claude Code session in the project folder, with the packet added to the system prompt and the packet's own files excluded from automatic loading exactly as feature 05 `FR-02.2` does, with the developer's own settings, MCP servers, plugins and skills, and with one fixed short first message. Its session ID, key, packet hash and build time are recorded. Right after the build, under the same lock, `open` sends one warm-up resume of the new base (`claude -p --resume <base>` with the build's flags and one fixed short message), recorded with its token counts as a warm-up: Claude Code sends the build request's trailing context message in another form than every later request, so the first resume writes that part (about 11K tokens, once per base) and the warm-up pays it before any fork, so every fork reads the whole base ([note](../../research/2026-12-16-terminal-base-first-resume.md)). A failed warm-up is recorded and keeps the base; the first fork or ping then writes that part. `open --print` prints the warm-up command between the build and the fork (`R-01`).
4. `open` then starts the developer's interactive session as a fork of the base (`--resume <base> --fork-session`) in the project folder, with the developer's own permissions and any per-fork arguments passed via `--effort <level>` or after `--` (`faber-cache open [--effort <level>] [-- <engine-args...>]`). Per-fork arguments go only to the fork session, never to the base build or keep-warm pings. Flags after `--` that change the model or collide with the managed launch (`-m`, `--model`, `-r`, `--resume`, `-c`, `--continue`, `--fork-session`, `--session-id`, `-p`, `--print`, `--output-format`, `--input-format`, `--settings`, `--setting-sources`, `--system-prompt`, `--system-prompt-file`, `--append-system-prompt`, `--append-system-prompt-file`), in either `--flag value` or `--flag=value` form, are refused before anything starts (for model changes, telling the developer to use `faber-cache open --model <name>`). Flags after `--` that may change the cached prefix (`--tools`, `--allowedTools`, `--disallowedTools`, `--mcp-config`, `--strict-mcp-config`, `--permission-mode`, `--add-dir`, `--agent`, `--agents`, `--plugin-dir`), in either form, print a warning before launch and are passed through. Any other flag after `--` is passed through unchanged. On setups where effort may split the cache (`FR-01.2`), launching a fork with an explicit `--effort` prints a warning before launch (subject to `OQ-05`). A key with a current base is forked directly, with no build.
5. The build and the start of the fork happen under the key's lock (feature 01 `FR-03.2`); the lock is released as soon as the fork's process has started, not when the session ends. A second `open` of the same key that arrives during a build waits for it and forks the new base; it never builds a second one. An `open` while another fork of the key is running and has not sent its first prompt goes ahead at once.
6. A failed build (the engine exits with an error or gives no session ID) is retried once; after a second failure `open` says so and starts nothing.
7. A fork that cannot resume the base (the engine reports no such session) is recorded as a failed fork launch and the base is marked gone. Under the key's lock, `open` then compares the failed base with the key's current base: when another `open` has already rebuilt it, it forks that base with no build. Otherwise it prints the `expired: rebuilding base` line naming the missing session, builds one new base (asking first under `FR-03.3`; a cancel builds nothing and starts no second fork) and forks it; a second failure stops with a clear message.
8. Each build, fork launch and ping is recorded with the key; a headless build and a ping record their first request's input, cache write and cache read (feature 01 `FR-09`). A fork's first request is recorded from the telemetry event of feature 05 `R-07` when it is available, otherwise as unknown. Every launched fork carries a unique fork identifier and is recorded as an open when the session ends regardless of its interactive exit status (for example Ctrl-C); an error outcome is reserved for a fork that failed to launch or resume. While a fork is running, a live fork entry (holding the fork identifier, parent process identity, launch time, base session, effort-split flag, and reported usage) is maintained on disk, removed only after the final record is written; dead live entries from crashed sessions are swept on later `open` and `stats` runs. A fork whose process died without writing its open record (its terminal was closed, or the process was killed) gets that record from its live entry before the entry is removed, dated at its launch, with its session and first-request usage when known and no session total, marked as recovered; the live entry keeps the record's fields for this, and a fork that already has a record for its identifier gets no second one.
9. `faber-cache open --print` prints the commands a launch would run (the build and its warm-up resume when one is needed, then the fork, with `--effort` and any allowed `--` arguments on the fork command only) and builds, forks, starts and changes nothing. It notes that printed commands run without the live fork tracker, so the status band falls back to base-only before the first message.
10. The MCP tool that returns an open command (`cache_open_command`) returns the build, warm-up resume and fork commands that `open --print` would print, with the MCP read-only profile's tools and permission mode on every command (feature 01 `FR-08`), so a command an agent receives never has wider permissions than before this feature. It accepts an optional `effort` parameter only (applied to the fork command) and never accepts free pass-through arguments. The profile's tool list is part of the key (`FR-01.2`), so these commands use their own base, never the developer's. The tool builds, forks and starts nothing.

### FR-02: Base lifetime and when it is rebuilt
1. A terminal base counts as current while the last request that read it (its build, a ping, or the first request of a fork of **that** base session) is less than one cache lifetime old (60 minutes), less a safety margin (feature 01 `FR-10.3`, 5 minutes). Reads are counted per base session: a late first request of a fork of an older base of the same key never moves the current base's last read, ping time or health. On setups where effort may split the cache (`FR-01.2`), a fork launched with an explicit `--effort` records its own usage but never moves the base's last read or watcher ping timer (subject to `OQ-05`).
2. A base is rebuilt, never forked, when: it has expired (`FR-02.1`); the current packet hash differs from the base's; or any other key part changed (the key differs, so it is simply a new key).
3. Later prompts inside a fork do not count as reads of the base: they read the fork's own, longer cache entry (measured for the desktop app, feature 06 `FR-03.6`). Only a fork's **first** request refreshes the base.
4. Old base sessions are not deleted; they stay under Claude Code's own clean-up (feature 01 `FR-08.6`).
5. A known five-minute lifetime limits the terminal base warm estimate to five minutes, including when the configured safety margin is as long as that lifetime. The one-hour estimate is an assumption when the lifetime is unknown.

### FR-03: Rebuild notice and optional confirmation
1. Before it starts Claude Code, every `open` prints exactly one status line with its case and an estimated cost: `warm: forking base` (with the base's start time), `cold: building base` (no base for this key yet), `expired: rebuilding base` (with when it was last read), or `packet changed: rebuilding base` (with the changed files). When the key has recorded token counts, costs come from them with the model's list prices (feature 07 `FR-04`), marked as estimated. With no recorded counts for the key, the line shows the packet's token count to be written and says the cost is unknown until the first build is recorded; with counts, a `cold` or rebuild line covers the build and the first fork's write together.
2. By default `open` proceeds without asking.
3. With `--confirm`, or `confirmRebuild: true` in the config, `open` asks before any build (cold, expired or packet changed): proceed or cancel. A cancel starts nothing and changes nothing. A warm fork never asks.
4. When the packet changed and a base whose key differs from the current key only in the packet hash is still current, the most recently built such base is the previous base, and the changed files are listed against it. In that case the confirmation offers three answers: **rebuild** (build a base on the new packet and fork it), **keep** (fork the previous base this time and record the fork on that base; its packet copy is older, and its snapshot note tells the model to read files for current content), or **cancel**. When confirmation is not on (neither `--confirm` nor `confirmRebuild: true`), the default is rebuild with no question.
5. When standard input is not a terminal, confirmation (from `--confirm` or `confirmRebuild: true` alike) takes the default answer (rebuild) and says so; `open` never waits on input that cannot come.

### FR-04: Terminal keep-warm watcher (one per key)
1. Keep-warm is on by default. `open` and `keep-warm` take `--keep-warm <value>`: a duration (`90m`, `4h`), a local time (`HH:MM`, 24-hour, today), or `off`. With no value the span is 4 hours from now (`keepWarmHours` in the config). The settings `keepWarmHours`, `keepAwake` and `confirmRebuild` are global in the config, and a project's own entry overrides them (owner, 2026-12-14, `OQ-03`). A time that has passed, or a value that is not a duration or time, is refused before anything is built or started.
2. At most one terminal watcher runs per key. `open` starts one when none runs for the key. When one runs, `open` without `--keep-warm` leaves it as it is; with a time or duration it sets the running watcher's end time (taken at its next check); with `off` it stops it.
3. The watcher is a detached `faber-cache` process that outlives the terminal that started it and waits without sending any request. It holds a heartbeat in its state; a watcher whose heartbeat is stale counts as not running (crash, kill, sleep, restart) and may be replaced. The key's state names one owning watcher: a watcher that wakes and finds another owner exits at once, without a ping, a state write or a sleep hold, so there is never more than one ping or sleep hold per key.
4. `faber-cache keep-warm [--project <dir>] [--model <m>] [--keep-warm <value>]` starts or updates the watcher of the key `open` would use, without opening a session; it builds the base first when the key has none (with the `FR-03.1` line), except with `--keep-warm off`, which builds nothing and sends no request to the engine. `faber-cache keep-warm stop [--project <dir>] [--model <m>]` stops that key's watcher, and `--all` stops every terminal watcher; with none running it says so and exits with status 0. Neither command ever stops or changes a desktop watcher (`NG-02`).
5. When `open` or `keep-warm` starts or updates a watcher it prints one line: the end time, the estimated cost of one ping and of a fully idle span against one rebuild, whether the computer is kept awake, and how to stop it.
6. The 50-minute schedule applies to one-hour caches. When Claude Code explicitly selects five minutes in its environment or settings, or the base build reports only five-minute writes, leave the watcher off and explain why. An interactive fork can still start. A known short setting prevents a keep-warm-only request from building a base. Never change provider settings.

### FR-05: Pings, lapse and stop
1. The watcher counts idle time from the base's last read (`FR-02.1`): the base's build, its last ping, or the first request of a fork of that base session. It sends a ping when that read is 50 minutes old (the lifetime less 10 minutes, as feature 06), so a watcher started or restarted late pings at once when the read is already 50 minutes old or more and less than one lifetime old.
2. A ping is one headless resume of the base (`claude -p --resume <base>`) with one fixed short message and the same model, effort and per-run settings as the base. It is recorded with its token counts. It adds one short exchange to the base, so later forks carry it (`R-03`).
3. Before a ping the watcher checks the packet: if the project's current packet hash differs from the base's, it sends no ping, records `stopped (packet changed)` and exits; the next `open` follows `FR-03.4`.
4. **Lapse:** if the watcher finds the base's last read one lifetime old or more (after a sleep, or a fork whose first request was not reported), the cache is gone and a ping would only write it again: it records `lapsed`, sends no ping, releases keep-awake, and waits without pinging until a new build or a fork's first request refreshes the key (then it resumes) or the end time comes.
5. **End time:** at or after the end time it records `ended`, releases keep-awake and exits.
6. **Failure:** a failed ping is retried once; after a second failure it records `error` with the engine's message, releases keep-awake and exits. A ping whose resume reports no such session records `error (base gone)` and exits; the next `open` rebuilds.
7. A ping and an `open` of the same key never run at the same moment: both take the key's lock, so a fork never starts while a ping appends to the base. A watcher that waited for the lock checks again before it sends: the current base, its last read and the end time; if a read moved the 50 minutes on, it sends nothing and waits.
8. Unknown fork activity: when the telemetry event is not available, forks' first requests are not seen; the watcher then pings after 50 minutes from its last known read, as if no fork had run (feature 06 `FR-03.6`).
9. **Login change:** where the active login can be identified (feature 05 `R-08`), the watcher checks it before every ping; a login other than the base's records `stopped (login changed)`, sends no ping, releases keep-awake and exits. Where the login cannot be identified, no check is made and `doctor` lists the limit.

### FR-06: Keep-awake
1. While a terminal watcher is running and not lapsed, it keeps the computer from idle sleep until its end time or until it exits. On macOS it starts `caffeinate -i` tied to its own process, so the hold ends with the watcher.
2. `--no-keep-awake` on `open` or `keep-warm`, or `keepAwake: false` in the config, turns it off.
3. Where no keep-awake mechanism exists, keep-warm runs without it, `status` shows keep-awake as `not available on this system`, and `FR-05.4` covers a sleep.
4. A terminal watcher and a desktop watcher hold their sleep assertions independently.

### FR-07: Status and the terminal status band
1. `faber-cache status --project <p>` shows each terminal base of the project in its own section, apart from desktop bases: key, base start, packet (current or stale), last read and what read it (build, ping, a fork's first request), forks launched, "likely warm until" one lifetime after the last read (not confirmed), and the watcher: state (`running`, `lapsed`, `ended`, `stopped (packet changed)`, `stopped (no watcher)`, `error`), end time, ping count, keep-awake, and the cost of pings against one rebuild.
2. The terminal status band of an `open` session is fork-centric (desktop forks already track their own cache in feature 06 `FR-05`):
   - **Before the fork's first message:** shows that the session is a fork of the exact base session it forked from (looked up via the live fork entry, falling back to the key's newest base only when no live entry exists), that it is waiting for the first message, and that base's likely-warm clock time (plus remaining minutes only if `R-04` confirms idle timer redraws, so the line never goes stale while idle; or likely expired).
   - **After the fork's first message:** shows the fork's first-request cache outcome — tokens read, read share percentage defined as `read / (input + write + read)` of the first request, and tokens written; or `cold` when read is 0; or `unknown` when neither telemetry nor first-request status-line input captured it — the **fork's own** cache expiry clock time (taken from the engine's reported cache expiry or lifetime when present, otherwise one lifetime after the fork's own last request; plus remaining minutes only if `R-04` confirms idle timer redraws; or likely expired once past), and the fork's current context size with the hand-off warning of feature 08 `FR-05.4` when at or above threshold. It does not show the base's likely-warm time or keep-warm schedule after the first message; if the base is marked broken or the watcher is in `error`, it shows a short alarm tag (`base broken` / `keep-warm error`) with no base times (subject to `OQ-04`).
   - **Live linkage and fallback:** `open` passes the fork's live identifier to the child process via an environment variable (always overwritten on launch so nested `open` sessions never inherit a parent's identifier), keeping per-run settings identical across builds, pings and forks. On the first status-line call with that identifier set, the session ID from the status-line input is stored in the live entry. When telemetry is unavailable (developer exports their own telemetry), first-request usage is backfilled from the status-line input only when the engine reports exactly one cache request (a redraw is never treated as a new request). That backfill is **display-only**: it updates the live entry and the final record, and never refreshes the base's last read (`FR-02.1`), the watcher (`FR-05.1`, `FR-05.8`), the reference read or the base health check (`FR-07.3`). If `R-04` shows the environment variable does not reach the status-line command, no guessing across live files is done: the band falls back to base-only before the first message, and after the first message uses the status-line input's own cache and context fields with the first-request outcome shown as unknown when telemetry is absent.
3. The cache health of feature 09 applies to terminal bases. The base's reference read is the reported first-request cache read of the first fork of that base whose first request came after another fork's first request had finished (the first fork itself writes the interactive part, `FR-01.3`). That read qualifies as a reference only when it is at least the packet's token count; a lower read marks the base broken at once. A later fork whose reported first-request cache read is below the reference by half the packet's tokens or more marks the base broken, and the next `open` rebuilds it with the `expired` line naming the cause. Without reported first requests there is no reference and no health check. On setups where effort may split the cache (`FR-01.2`), a fork launched with an explicit `--effort` never qualifies as a reference read and never runs the base health check (subject to `OQ-05`).

---

## 5. Primary User / Execution Flow

```mermaid
flowchart TD
    A["faber-cache open"] --> B{"Current base for this key?"}
    B -->|"Yes, packet unchanged"| F["Line: warm: forking base"]
    B -->|"No base"| C["Line: cold: building base"]
    B -->|"Expired"| D["Line: expired: rebuilding base"]
    B -->|"Packet changed"| E["Line: packet changed: rebuilding base"]
    C --> G{"--confirm?"}
    D --> G
    E --> G
    G -->|"No"| H["Build headless base (under key lock)"]
    G -->|"Yes: rebuild"| H
    G -->|"Yes: keep (packet changed, old base current)"| F
    G -->|"Yes: cancel"| X["Start nothing"]
    H --> F
    F --> I["Interactive fork: --resume base --fork-session"]
    I --> J{"Watcher for this key?"}
    J -->|"No, keep-warm not off"| K["Start detached watcher until end time"]
    J -->|"Yes"| L["Leave it, or set its end time / stop it per --keep-warm"]
    K --> M["Watcher: 50 idle min -> claude -p --resume base"]
```

---

## 6. Edge Cases & Failure Modes

| Condition | Expected System Response |
| :--- | :--- |
| **Five `open` terminals of one project within a minute, no base yet** | One base is built; all five fork it; one watcher runs |
| **Two `open` terminals on different models** | Two keys: two bases, two watchers |
| **A packet file is edited while forks run** | Running forks keep their copy; the watcher stops at its next check (`stopped (packet changed)`); the next `open` rebuilds, or with `--confirm` offers rebuild, keep or cancel |
| **Lid closed for 90 minutes** | The watcher finds the base past its lifetime, records `lapsed`, sends no ping; the next `open` shows `expired: rebuilding base` |
| **Only one long fork is used all afternoon** | Its later prompts do not refresh the base; the watcher pings after 50 minutes, so the next new fork still reads the base |
| **Watcher killed** | Heartbeat goes stale; `status` shows `stopped (no watcher)`; the next `open` starts a new one |
| **Replaced watcher wakes from sleep** | It finds another owner and exits without a ping, a state write or a sleep hold (`FR-04.3`) |
| **Developer keeps a fork idle at its prompt while opening another** | The lock was released when the first fork started; the second `open` forks at once |
| **Claude Code updated during the day** | New key: the next `open` builds a new base; the old key's watcher stops at its end time or by `keep-warm stop` |
| **Login changed** | With the login in the key, a new key, and a running watcher of the old login stops before its next ping (`FR-05.9`); without it (API key or token logins, feature 05 `R-08`), `status` may show a base likely warm for the wrong account and the fork writes it again; `doctor` lists this limit |
| **Base session deleted by Claude Code's clean-up** | The fork reports no such session; `open` prints the rebuild line and rebuilds once, asking first with `--confirm` (`FR-01.7`) |
| **`--confirm` with no terminal on standard input** | Takes the default (rebuild) and says so |
| **Invalid or past `--keep-warm`** | Refused before any build or start |
| **`keep-warm stop` with no watcher** | Says none was running; exit status 0 |
| **Terminal and desktop keep-warm on the same project** | Independent; each stop command touches only its own watcher; `status` lists them in separate sections |
| **`--model` or another refused flag passed after `--` to `open`** | Refused before any build or launch; `--model` directs the developer to `faber-cache open --model <name>` (`FR-01.4`) |
| **Prefix-affecting flag passed after `--` to `open`** (e.g. `--permission-mode`, `--add-dir`) | Prints a warning that it may change the cached prefix and passes it to the fork only (`FR-01.4`) |
| **`--effort` passed on a setup where effort may split the cache** | Prints a warning before launch; fork records its own usage but does not move the base's last read, ping timer, reference read or health (`FR-01.4`, `FR-02.1`, `FR-07.3`) |
| **Nested `faber-cache open` run inside an existing fork** | Overwrites the fork-identifier environment variable for the child so the inner fork never collides with the parent's live entry (`FR-07.2`) |
| **Interactive fork exits with non-zero status (e.g. Ctrl-C)** | Still recorded as a launched open in records and `stats`; error outcome is reserved for failed launch/resume (`FR-01.8`) |
| **Crash between writing the final record and deleting the live fork entry** | `stats` deduplicates by fork identifier so the open is counted once; the next `open` sweeps the stale live entry (`FR-01.8`) |
| **Terminal closed or `open` process killed while the fork runs** | No record is written on exit; the next `open` or `stats` writes the open record from the live entry, marked as recovered, then removes the entry (`FR-01.8`) |

---

## 7. Open Questions & Dependencies

| ID | Question / Dependency | Impact | Status |
| :--- | :--- | :--- | :--- |
| **R-01** | Does an interactive fork of a **headless-built** base read it at the release-gate bar? | `FR-01.3` | `Answered` 2026-12-14: yes from the second fork (100% read, 2.6K write); the first fork reads 80% and writes the interactive part once (13.7K). [note](../../research/2026-12-14-cli-keep-warm-and-fork-gates.md) §7 |
| **R-02** | Does a headless resume ping 50 minutes after the last read keep an interactive fork's read at the bar, and does a fork 65 minutes after the last read write the base again? Also: does a headless ping keep the interactive part of the prefix warm, or does the first fork after a ping-only gap write it again (about 11K)? | `FR-05.1`, `FR-02.1` | Cache-lifetime half `Answered` (2026-12-17, feature 12 gap check, [report](../../benchmark.md#gap-check-fr-04)): with no ping, a headless fork 55 minutes after the last read read 100% of the base and one 65 minutes after it read 22% and wrote the base again; with a headless ping 50 minutes after the last read, the fork 65 minutes after the previous fork read 100%. Interactive half: measured from real use through records and `stats`, not a release gate (owner, 2026-12-14) |
| **R-03** | Write size of consecutive headless resume pings with no fork between them (an earlier headless-to-headless warm-up wrote 411 tokens), and whether a ping with `--fork-session` (so the base never grows) refreshes the base the same way | `FR-05.2`, cost line of `FR-04.5` | `Open`: measured from real use through records and `stats`, not a release gate (owner, 2026-12-14). First look 2026-12-14: consecutive pings write 48 to 158 tokens; the first request after a cold build writes about 11K once ([note](../../research/2026-12-14-cli-keep-warm-and-fork-gates.md) §8) |
| **R-04** | Status-line mechanics on a `--fork-session` launch: (1) does the engine's `prompt_cache` counter reset to 0 on fork, (2) is `current_usage` absent before the fork's first message or does it echo the base's last usage, (3) do side/title requests increment `prompt_cache.requests`, (4) does the status-line child process inherit the fork-identifier environment variable, and (5) does the status line redraw on a timer while idle (controlling whether remaining minutes can be shown)? | `FR-07.2` | `Answered` 2026-12-14 (one-run haiku/low gate): (1) `prompt_cache` is `null` before 1st msg and starts at `requests: 1` with `expires_at` (Unix seconds) and `ttl: "1h"` after 1st msg; (2) `current_usage` echoes the base's last usage before 1st msg, so pre-1st-msg detection must use `prompt_cache == null` (not `current_usage == null`); (3) side/title requests did not increment `prompt_cache.requests`; (4) `FABER_CACHE_FORK_ID` is inherited by the status-line child process; (5) no idle timer redraws occur, so the band shows expiry clock time only (no remaining minutes) |
| **OQ-04** | After a fork's first message, should the status band still show a short alarm tag when its base is marked broken or its watcher is in `error` (no base times)? Proposed default: yes | `FR-07.2`, `AC-80` | `Closed` (owner, 2026-12-14): yes, show a short alarm tag with no base times |
| **OQ-05** | On setups where effort may split the cache (`FR-01.2`), should a fork launched with an explicit `--effort` warn and skip base refresh/health check (proposed default), refuse, or get its own base key? | `FR-01.4`, `FR-02.1`, `FR-07.3`, `AC-77` | `Closed` (owner, 2026-12-14): warn and skip base refresh, ping timer, reference read and health check |
| **OQ-01** | Master PRD §2.2 ("no daemon of its own; the only keep-warm is a job inside a desktop base") and `NG-02` ("no daemon or timer of this tool's own"): a terminal watcher is a detached process of this tool with a finite end time. Recommended: amend both to allow a detached watcher started only by `open` or `keep-warm`, with an end time the developer chose or the default span | Master PRD | `Closed` (owner, 2026-12-14): as recommended; master PRD §2.2 and `NG-02` amended |
| **OQ-02** | Should the terminal base become the default route for `open` at once, or ship behind `--route base` until `R-01` and `R-02` pass? Recommended: default once the release gate passes; until then behind `--route base` | `FR-01.1` | `Closed` (owner, 2026-12-14): the terminal base is the only route for `open`; the fresh-session route for `open` is removed (`FR-01.1`) |
| **OQ-03** | Config shape: one global `keepWarmHours`, `keepAwake` and `confirmRebuild`, with per-project overrides? Recommended: global with per-project override, the same names as the desktop plugin's settings | `FR-03.3`, `FR-04.1`, `FR-06.2` | `Closed` (owner, 2026-12-14): as recommended |

---

## 8. What is measured to prove it

Release gate (as feature 01 `FR-11`), on the released Claude Code version with the cheapest model and the measurer's real setup:
1. A base built the way `FR-01.3` builds it: its first interactive fork's write is recorded (the interactive part, written once), and every later fork whose first request comes after an earlier fork's first request has finished reads at least 90% of the base's tokens from cache (`R-01`).
2. Five `open` launches in parallel on a cold key: exactly one build and five forks; the first-request write of each fork is recorded, and forks started after the first fork's first request has finished meet point 1.
3. One-run status-line gate (`R-04`): on a `--fork-session` interactive launch, confirm `prompt_cache` reset, pre-first-message `current_usage`, side-request counting, environment-variable delivery to the status-line command, and whether the status line redraws on a timer while idle before marking the fork-centric status band done.

Measured from real use, through records and `stats`, not as a release gate (owner, 2026-12-14):
1. Pings that kept the base warm: a fork after a ping reads at the bar; a fork more than an hour after the last read with no ping writes the base again (`R-02`).
2. The write of consecutive pings with no fork between them, used for the cost line (`R-03`).

---

## 9. Review & Approval Record

> One row per event, appended at the end, never rewritten. **Kind:** `discussion`, `waiver` or `approval`. **Scope:** the requirement and scenario IDs covered, an ID-less item by section and first words, or `whole spec`. **Outcome** of a discussion: `done`, `cap`, `budget`, `stalemate`, `stopped` or `error` (only `done` qualifies); a waiver holds the owner's reason, an approval the approver. **Ledger:** a publishable reference, or `private`. Rules: `rules/documentation-rules.md` §6.

| Date | Kind | Scope | Author model | Reviewer model | Outcome | Ledger |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 2026-12-14 | discussion | whole spec | claude-opus-5-5 | gpt-6.2-astra (high) | done | private |
| 2026-12-14 | approval | whole spec | — | — | approved by the owner | private |
| 2026-12-14 | waiver | NG-01 (library open functions removed) | — | — | owner: few users yet, the breaking removal ships as `feat!:` | private |
| 2026-12-14 | discussion | NG-05, FR-01.2, FR-01.4, FR-01.8 to FR-01.10, FR-02.1, FR-07.2, FR-07.3, §1, §6, §7 (R-04, OQ-04, OQ-05), §8, AC-45, AC-72 to AC-87 | gemini-4-neon-medium | claude-opus (medium) | done | private |
| 2026-12-14 | approval | NG-05, FR-01.2, FR-01.4, FR-01.8 to FR-01.10, FR-02.1, FR-07.2, FR-07.3, §1, §6, §7 (R-04, OQ-04, OQ-05), §8, AC-45, AC-72 to AC-87 | — | — | approved by the owner with all proposed defaults | private |
| 2026-12-16 | waiver | FR-01.3 (warm-up resume after the build), AC-88 | — | — | owner: approved the measured fix directly, no discussion round | private |
| 2026-12-16 | approval | FR-01.3 (warm-up resume after the build), AC-88 | — | — | approved by the owner | private |
| 2026-12-16 | waiver | FR-01.8 (recover missing open record from dead live entry), §6, AC-89 | — | — | owner: approved the fix directly, no discussion round | private |
| 2026-12-16 | approval | FR-01.8 (recover missing open record from dead live entry), §6, AC-89 | — | — | approved by the owner | private |
| 2026-12-18 | waiver | FR-02.5, FR-04.6, AC-90 to AC-92 | — | — | The owner accepted the two-round design discussion as sufficient and waived a separate text review for this scope. | private |
| 2026-12-18 | approval | FR-02.5, FR-04.6, AC-90 to AC-92 | — | — | The owner approved the scoped requirements and acceptance criteria for implementation. | private |
