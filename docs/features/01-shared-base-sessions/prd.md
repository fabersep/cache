---
id: feature.shared-base-sessions.prd
type: prd
feature: shared-base-sessions
status: in_review
last_updated: 2026-12-18
---

# Shared Base Sessions — Product Requirements Document (PRD)

> **Purpose:** the behavior of FaberSEP Cache's first feature: one base session per project and tool profile on each engine, and every task, test, review round or interactive session started as a fork of it. Verification: [acceptance_criteria.md](acceptance_criteria.md) (`AC-XX`). Facts: [../../research/2026-11-28-engine-cache-facts.md](../../research/2026-11-28-engine-cache-facts.md). Design review with a second model, 2026-11-28: [../../design-review.md](../../design-review.md) (`F-1`–`F-19`).
>
> **Approved on 2026-11-29**, with the recommended defaults for `OQ-01`, `OQ-02`, `OQ-05` and `OQ-08`. `FR-04.4` was narrowed the same day, since a one-off task cannot be known in advance: it applies only to modes whose break-even count is above 1.
>
> **Origin (2026-11-28):** memory, rules and project documents are the same for many sessions, so one cache made in the last hour should serve many chats, tests, discussion rounds and board tasks without forking by hand, on Claude, Antigravity and Codex alike; the basic logic is always saving. It carries over an earlier private prototype (key, registry, per-key lock, lifetime, no pings, a base only when it pays), its headless call and terminal session, and the rule that anything scheduled has its own on/off switch.

---

## 1. Capability Scope Matrix

| Capability | Target Release | Priority | Primary User / Caller | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Base key, modes, build and warm-up** | `v0.1` | `P0` | Every caller | `Built`, measurements pending (`FR-11`) |
| **Registry, locks and lifetime** | `v0.1` | `P0` | Every caller | `Built`, measurements pending (`FR-11`) |
| **Headless runs and parallel fan-out** (`faber-cache run`) | `v0.1` | `P0` | Runners, skills, test harnesses | `Built`, measurements pending (`FR-11`) |
| **Claude Code adapter** (fixed-prompt and default-prompt modes) | `v0.1` | `P0` | All of the above | `Built`, measurements pending (`FR-11`) |
| **Run records and stats** (`faber-cache stats`, `doctor`) | `v0.1` | `P0` | Developer | `Built`, measurements pending (`FR-11`) |
| **MCP server** (`faber-cache mcp`) | `v0.1` | `P1` | Agents in sessions | `Built`, measurements pending (`FR-11`) |
| **Interactive open** (`faber-cache open`) | `v0.1` | `P1` | Developer in a terminal | `Built`, first request measured at 100% (`OQ-04`) |
| **Antigravity adapter (prefix mode)** | `v0.2` | `P1` | Runners, discussion skills | `Built`, measured 2026-11-29 (`no cache guarantee`, `OQ-02`) |
| **Codex adapter** | `v0.2` | `P2` | Developer, runners | `Planned`, after Codex is installed and measured |

---

## 2. Problem Statement & Value

### 2.1 Problem
Every agent start pays again for the same 13–40K tokens of memory, rules and project documents. The engines read them from cache when the prefix is identical and recent, but each tool that starts agents would have to build the same fork chain, lock and registry, and learn the same traps: on Claude Code with its default system prompt, a base's own first request is not fully reused (forks of a base read 70%, forks of a fork 98%); with a fixed system prompt the gap is small (95.2% vs 100%); parallel forks started before a warm-up each pay the gap again. Antigravity has no fork; Codex has one but nothing around it.

### 2.2 Expected Outcome
Any caller asks for "a task on project P with engine E and tool profile T" and gets the answer, with the stable part read from a warm cache: at least 90% of it on every fork within the lifetime. Ten tasks in an hour pay for the stable part about once. Every run says what it read and wrote, so a broken prefix shows at once.

---

## 3. Explicit Non-Goals

- **NG-01:** no change to sessions an app starts by itself (a new Desktop chat, an IDE chat, an agy window). An MCP tool cannot change its host's system prompt or first message.
- **NG-02:** no keep-alive pings and no timer of its own. An expired base is rebuilt on the next use.
- **NG-03:** no sharing of a cache across engines or accounts.
- **NG-04:** no packet building beyond an ordered list of files (a later feature builds the packet from memory, spec and atlas).
- **NG-05:** no API keys, no paid services, no network server; the MCP server is stdio only.
- **NG-06:** no writes into a base session: a base is only forked, never resumed in place, so it stays the same for every task.
- **NG-07:** v0.1 runs on the host, not inside containers. A containerized runner calls it from its host process.
- **NG-08:** registry, records and stats are per host. A Mac and a home server each build their own bases and show their own stats; a session made on one host is not forked on another.
- **NG-09:** Claude Code subagents as a second path are not in v0.1 (open question `OQ-03`).

---

## 4. Functional Requirements

### FR-01: Base definition, profiles and key
1. A **base** is the stable part of a project's start: an ordered list of packet files (by default the memory index, the project's entry file, master PRD and architecture), most widely shared first, sent as the first message and followed by a fixed "reply ready" line.
2. A **tool profile** names the tools, permission mode and settings sources a run gets (for example "read-only": read and search tools only; "card": also edit and shell tools). Bases are per (project, tool profile): two profiles of one project are two bases.
3. A **mode** says how the engine's system prompt is set. Claude Code has two: **fixed-prompt** (a fixed system prompt, no settings sources, the profile's tools) and **default-prompt** (the engine's own system prompt with the developer's settings, which requires the setting that moves per-machine sections such as folder, date and git status out of the system prompt).
4. The **key** is made of: engine, engine version, model, mode, tool profile, settings sources, the per-machine-sections setting, and a hash of every packet file's content. Any change gives a new key, so a new base.
5. A packet over the configured size is refused with its size per file, and a packet file that fails the secret and machine-path scan is refused with the finding, before anything is sent.
6. Default-prompt mode is refused, with the reason, when the per-machine-sections setting is off.

### FR-02: Build and warm-up
1. Building a base sends the packet once and stores the session's ID.
2. Each mode has a "needs warm-up" flag set from its measurement (`FR-11`). When set, the build is followed by one **warm-up fork** with a fixed short message, and tasks fork the warm-up, not the base. Measured 2026-11-28: default-prompt mode needs it (gap about 12K tokens); fixed-prompt mode passes the bar without it (gap about 650 tokens).
3. A build records the base's and the warm-up's cache write and read, so the real cost of a base is known.
4. Headless `run` uses the fixed-prompt mode unless the caller asks for the default-prompt mode; `open` uses the default-prompt mode. Changed by feature 05 `FR-11` (2026-12-17): a `run` that names neither route nor mode uses the fork route in default-prompt mode; `--route fork` without a mode keeps the fixed-prompt mode.

### FR-03: Registry and locks
1. A host-local registry holds per key: base session ID, warm session ID (when the mode needs one), created time, last read time, number of uses, the warm session's first-request prefix size, and the settings it was made with.
2. One lock per key is held across build, warm-up and the registry write; the registry entry is written in one step only when the base (and warm-up, if needed) succeeded. A caller that finds the key locked waits (up to a configured time), then forks the warm base; it never builds a second base for the same key. If the wait times out, the caller runs its task with the packet in front and no base, and its record says "lock timeout".
3. A warm-up that fails is retried once on the same base, without building the base again. If the retry fails too, the lock is released, nothing is written to the registry, and the caller's task runs with the packet in front and no base; the records show both warm-up failures.
4. A parallel fan-out (`FR-05.3`) builds and warms first, then starts its forks together.
5. A lock held by a process that no longer runs is taken over. A registry entry whose session the engine can no longer resume (the engine's resume error) is treated as missing and rebuilt; the tool does not look inside the engine's own files.

### FR-04: Lifetime and when to build
1. A base is fresh while its last read is within its lifetime minus a safety margin (default lifetime 60 minutes on Claude Code, margin 5 minutes). Every fork updates the last read time, because every read restarts the engine's cache timer.
2. A call on a base that is not fresh rebuilds it (one write). Nothing reads a base only to keep it warm.
3. A base is built only when it pays: the expected number of uses (given by the caller, or counted by a fan-out) is at least the mode's break-even count, computed from the mode's measured base write, warm-up cost and fork read against running each task with the packet in front. Below it, the task runs with the packet in front and no base.
4. A "use" is one task (one fork), however many turns and tool calls it takes; every turn inside a fork reads the earlier ones from cache by the engine's own caching. When the caller gives no expected uses and the mode's break-even count is 1 (its base costs about the same as one run with the packet in front, as measured for the fixed-prompt mode), the first call builds the base. When the break-even count is above 1 (the default-prompt mode, with its warm-up), the first call for a key runs with no base, and a second call for the same key within the lifetime builds it (the second call shows that more may follow). `warm`, `--uses` or a fan-out always builds on the first call.
5. `faber-cache warm --project <p> [--profile t] [--mode fixed|default]` builds and warms a base ahead of a known batch (a board queue, a discussion); it is one build, not a schedule.

### FR-05: Headless runs
1. `faber-cache run --project <p> [--profile t] [--mode fixed|default] [--engine e] [--model m] [--uses n] "<task>"` (or a task file) forks the fresh base, sends the task, prints the reply, and writes one run record.
2. The fork runs in the project's folder with the profile's tools and permission mode; the default profile is read-only.
3. `faber-cache run --project <p> --tasks <file>` runs several tasks on one base (a fan-out) with a configured maximum in parallel, after the base is warm.
4. The library offers the same as a function for tools written in Node; any other caller uses the CLI with JSON output.
5. A failed fork (engine error, timeout, exhausted quota) is reported with the engine's own message and does not mark the base bad; a fork whose read share is under the bar is reported as a cache miss, not a failure.

### FR-06: Interactive open
1. `faber-cache open --project <p> [--engine e]` starts an interactive session in the current terminal as a fork of the project's warm default-prompt base (on Claude Code, a resume of the warm session as a new session in the project folder), building and warming it first if needed.
2. `--print` prints the command instead, for a terminal panel or an IDE.
3. Launching (not `--print`) updates the base's last read time and writes an "open" record with the session IDs and no token figures, since the interactive session's usage belongs to that session.
4. An engine without a fork (agy, and Codex in prefix mode) is refused with a message; there is no interactive equivalent in v0.1.
5. It counts as done only after its measurement (`FR-11`), checked by hand: the interactive session's first request reads at least 90% of the warm session's prefix.

### FR-07: Engine adapters
1. Each engine is reached through an adapter that states: its modes, whether it can fork, each mode's "needs warm-up" flag and break-even count, its lifetime, how to build, fork and run, and how to read the first request's cache write and read from the engine's output.
2. **Claude Code:** fork by resuming with a new session ID; fixed-prompt and default-prompt modes (`FR-01.3`).
3. **Antigravity (`agy`), prefix mode:** agy has no fork. Every run sends the same packet first (on standard input as the first message) and relies on Gemini's implicit prefix cache; there is no base session, only the key and the records. It is marked **unverified** until its measurement passes (`FR-11.4`); until then its runs promise no saving.
4. **Codex:** fork a saved session into a new thread when the installed CLI does so without a terminal; otherwise prefix mode as for agy. Unverified until measured.
5. An engine that is not installed or not logged in is reported by `faber-cache doctor` and skipped, never guessed.

### FR-08: MCP server
1. `faber-cache mcp` serves over standard input and output, so Claude Code, Antigravity and Codex can all use it.
2. Tools: `cache_status` (bases of a project: fresh or not, uses, last read share), `cache_warm` (build and warm a project's base), `cache_run` (run one task or a short list on forks and return the replies and their records), `cache_open_command` (the command that opens an interactive fork).
3. Forks keep the base's tool set unchanged (so the prefix stays identical). Nested forks are stopped at run time: every fork is started with a depth marker, and `cache_run` called from a fork is refused with a message.
4. `cache_run` is read-only in v0.1: it uses the read-only profile whatever the project's config says.
5. `cache_run` has hard limits: a maximum number of tasks per call, a maximum number of turns per fork, and a wall-clock timeout; a call with more tasks than the maximum is refused whole, with the limit in the message; when the call times out, is cancelled or the client disconnects, its child processes are stopped and the stopped tasks are reported.
6. No tool deletes bases, sessions or records. v0.1 has no clean-up command: an expired entry is replaced on its next build, and engine sessions stay under the engine's own clean-up.

### FR-09: Run records and stats
1. Every build, warm-up and run appends one JSON line in the host-local records: time, project, profile, mode, engine, engine version, model, key, session IDs, the first request's input, cache write and cache read, the whole run's totals, read share, output tokens, outcome.
2. **Read share** = the cache read of the run's first request ÷ a reference prefix (input + cache write + cache read of one first request): the warm session's first request when the mode needs a warm-up, else the base session's first request; in prefix mode, the run's own first request. Later turns of the same run never count toward it.
3. `faber-cache stats [--project p] [--since d]` shows per project, profile and engine: runs, mean read share, runs under the bar, the base and warm-up costs, and the stable-part tokens read from cache instead of sent fresh.
4. A run with a base (or in prefix mode) under the bar (default 90%) is flagged; a run below break-even with no base is never flagged. A flagged run in its record and listed by `stats`; `faber-cache doctor` compares its key and settings with the base's and names what differs.
5. Output added at fork time (a session-start hook's text, a changed scratch folder, the task) is recorded as the fork's own tokens; a hook whose output lands before the base's end is reported by `doctor`.
6. `stats` also shows the saving in plain words: what the group paid and a conservative saving against sending the context fresh to every run (each fork's first-request cache read priced as plain input instead of a cache read, less the builds and warm-ups), as a share and, when known, in dollars. Costs are in input-token equivalents (input 1, cache write 1.25 for five minutes or 2 for one hour, cache read 0.1, output 5); dollars come from the engine's own reported cost of runs that resume nothing, since Claude Code adds a parent session's cost to a fork's reported total. With too few runs per base it says the base has not paid back yet. The measured saving against fresh sessions is in `bench/`.

### FR-10: Safety
1. Packet files are scanned for secrets and machine-specific paths before a build (`FR-01.5`), with the same rules as `@fabersep/memory`.
2. Headless forks never get a permission-bypass mode unless the project's config names it for that profile; MCP forks never get it (`FR-08.4`).
3. All files (registry, locks, records, empty working folders) live under one cache folder in the user's home, outside every git checkout.

### FR-11: Measure before a mode counts as done
1. Each mode of each adapter (Claude fixed-prompt, Claude default-prompt, interactive open, agy prefix mode, Codex) passes one small measurement before it is marked done, with its real tool profile in a real project folder.
2. The measurement: a base (and warm-up if the mode may need one), then forks at about 1 minute, 10 minutes and 55 minutes after the previous read, then one past the lifetime to confirm expiry; each fork's first-request read share recorded. It sets the mode's "needs warm-up" flag and break-even count.
3. A mode is kept only if its forks within the lifetime read at least 90%. The result is written into the research folder (the human record) and into the package's measured-modes data (what `doctor` and the adapters read at run time), with its date and engine version.
4. Any engine version change gives a new key (`FR-01.4`). The full measurement is rerun on a new major version, or when forks on a new version fall under the bar; until then `doctor` marks the mode "re-check".
5. For agy: three independent single-turn `agy -p` runs with the same packet first, at 0, about 1 and about 10 minutes; the second and third record their turn-1 cache read.
6. Measured 2026-12-17 for the Claude Code terminal base (Claude Code 2.1.348, Haiku, feature 12 `FR-04`, [report](../../benchmark.md#gap-check-fr-04)): headless forks 10 and 55 minutes after the base's last read read 100% of it; a fork 65 minutes after the last read, with nothing keeping it warm, read 22% (the engine's shared head) and wrote the base again, so expiry follows the one-hour lifetime from the last read; with a keep-warm ping 50 minutes after the last read, the fork 65 minutes after the previous fork read 100%.

### FR-12: Command surface (v0.1)
1. `faber-cache init`: find the installed engines and their versions and write the config (packet files per project, profiles, limits).
2. `faber-cache status --project <p>`: the project's keys, bases, freshness and uses.
3. `faber-cache warm`, `run`, `open` (`FR-04.5`, `FR-05`, `FR-06`); `--mode fixed|default` on `warm` and `run`.
4. `faber-cache stats` (`FR-09.3`).
5. `faber-cache doctor`: engines installed and logged in, unmeasured or "re-check" modes, and the setting that differs for a flagged cache miss. The benchmark card is a later feature.
6. `faber-cache mcp` (`FR-08`).
7. `faber-cache model [<name>] [--project <p>] [--unset]` (`FR-13`).

### FR-13: Model setting
1. The model of a run is the `--model` flag, else the project's `model` in the config, else the global `model` (default `sonnet`).
2. `faber-cache model` prints the global model, the project's model (if set) and the one in effect.
3. `faber-cache model <name>` writes the global model; with `--project <p>` it writes that project's model; with `--unset` and `--project` it removes the project's model. `--unset` without `--project` is refused.
4. `<name>` is an alias (`opus`, `sonnet`, `haiku`) or a full model ID: letters, digits, `.`, `-`, `_`, `[` and `]` only. Anything else is refused and nothing is written.
5. A successful write says that each model has its own base, so the first `open` or `run` with a new model builds a new base.

---

## 5. Primary User / Execution Flow

```mermaid
flowchart TD
    A["Caller: run / open / MCP cache_run"] --> B{"Packet ok? size, secrets"}
    B -->|No| C["Refuse with the finding"]
    B -->|Yes| D["Key: engine, version, model, mode, profile, settings, packet hashes"]
    D --> E{"Fresh base for key? (lifetime minus margin)"}
    E -->|Yes| H["Fork warm session"]
    E -->|No| F{"Expected uses at least break-even?"}
    F -->|No| G["Run once with packet in front, no base"]
    F -->|Yes| L["Lock key: build, warm-up if needed, write registry"]
    L --> H
    H --> I["Send task, get reply"]
    I --> J["Record first-request read share; flag if under bar"]
    G --> J
```

---

## 6. Edge Cases & Failure Modes

| Condition | Expected System Response |
| :--- | :--- |
| **Two callers start on a missing base at once** | One builds and warms under the lock; the other waits, then forks the warm session |
| **Warm-up fails after a good build** | Warm-up retried once on the same base; if it fails again, nothing is registered and the task runs with no base |
| **Waiting on a lock times out** | The task runs with no base; its record says "lock timeout" |
| **`cache_run` with more tasks than the limit** | Refused whole, with the limit; nothing started |
| **`open` with an engine that cannot fork** | Refused with a message |
| **No expected uses given** | First call for a key runs with no base; a second call within the lifetime builds it |
| **Base at the end of its lifetime** | Treated as not fresh 5 minutes early and rebuilt, so a fan-out does not start on a cache about to expire |
| **A packet file changed** | New key, new base; the old base is left to expire |
| **Engine updated** | New key; full measurement on a major version, or when the new version's forks miss the bar |
| **Engine can no longer resume the session** | Entry treated as missing and rebuilt |
| **Default-prompt mode without the per-machine-sections setting** | Refused with the reason, nothing sent |
| **Fork reads under the bar** | Reply returned, run flagged as a cache miss; `doctor` names the differing setting |
| **A multi-turn fork** | Read share from its first request only; totals recorded separately |
| **`cache_run` called from inside a fork** | Refused with a message; no process started |
| **MCP call times out or the client disconnects** | Child processes stopped; finished tasks keep their replies and records |
| **Engine not installed or logged out** | Clear message naming the engine and the login step; no fallback to another engine unless asked |
| **Engine quota exhausted mid fan-out** | Finished forks keep their replies and records; the rest report the engine's quota message |
| **Packet holds a secret** | Build refused, finding shown redacted, nothing sent |
| **Fewer uses than break-even** | Run without a base; no write is paid for a base nobody else will read |

---

## 7. Open Questions & Dependencies

| ID | Question / Dependency | Impact | Status |
| :--- | :--- | :--- | :--- |
| **OQ-01** | Naming: `@fabersep/cache` and `faber-cache` | Naming, repo | `Decided` (2026-11-29: yes) |
| **OQ-02** | If agy fails its measurement, it stays as a uniform runner and recorder marked "no cache guarantee" | Scope | `Decided` (2026-11-29) |
| **OQ-03** | Do Claude Code subagents of one definition share a cached prefix, and for how long? Deferred past v0.1 | A second, in-session path | `Open`, measure |
| **OQ-04** | Interactive open on Claude Code: does the first request of a resumed-as-new session read from cache as `-p` does? | `FR-06` | `Closed` 2026-11-29: yes, the first request read 100% of the warm prefix; the session adds about 5K of its own (research §1d) |
| **OQ-05** | No write tools for MCP `cache_run` in v0.1; writes only through the CLI with a project's config | Safety, product | `Decided` (2026-11-29) |
| **OQ-06** | Codex: is there a non-interactive fork, and does it report cached tokens? | `FR-07.4` | `Open`, install and check |
| **OQ-07** | Why a Claude Code base's own first request is not fully reused (gap about 12K in default-prompt mode, about 650 in fixed-prompt mode); ask upstream or keep the warm-up | `FR-02.2` | `Open` |
| **OQ-08** | With no expected uses given, build on the second call within the lifetime, for modes whose break-even count is above 1 (`FR-04.4`) | Cost | `Decided` (2026-11-29) |
| **OQ-09** | Interactive `open` prints the packet (the base's first message) when it resumes the session. Move the packet into the system prompt for default-prompt mode (`--append-system-prompt-file`, repeated on every fork) so nothing is drawn. Measured: cached the same, first fork 95% read, later forks 100% (research §1e). Needs `FR-02`, `FR-06` and `FR-11` changes and a re-measure | `FR-02`, `FR-06` | `Proposed`, awaiting approval |
| **DEP-01** | Existing in-house fork scripts keep running until this package replaces them; their callers (runners, discussion skills, tests) are specified in their own repositories | Adoption | `Dependency` |

---

## 8. Review & Approval Record

> One row per event, appended at the end, never rewritten. **Kind:** `discussion`, `waiver` or `approval`. **Scope:** the requirement and scenario IDs covered, an ID-less item by section and first words, or `whole spec`. **Outcome** of a discussion: `done`, `cap`, `budget`, `stalemate`, `stopped` or `error` (only `done` qualifies); a waiver holds the owner's reason, an approval the approver. **Ledger:** a publishable reference, or `private`. Rules: `rules/documentation-rules.md` §6. Earlier approvals are in the note at the top of this file.

| Date | Kind | Scope | Author model | Reviewer model | Outcome | Ledger |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 2026-12-17 | discussion | FR-02.4 note (feature 05 `FR-11`), AC-09, AC-48, AC-58 | claude-opus-5-5 | gpt-6.3-astra (high) | done | private |
| 2026-12-17 | approval | FR-02.4 note (feature 05 `FR-11`), AC-09, AC-48, AC-58 | — | — | approved by the owner | private |
