---
id: feature.claude-usage.prd
type: prd
feature: claude-usage
status: in_review
last_updated: 2026-12-18
---

# Claude Code Usage and Integration — Product Requirements Document (PRD)

> **Purpose:** how a developer gets FaberSEP Cache's saving in daily Claude Code work in the terminal and in runners without changing how they work: which routes ship, how each is installed, what the developer sees, and what is measured to prove it. The desktop app side (morning base skill, keep-warm, status line) is [feature 06](../06-claude-desktop-base/prd.md) since 2026-12-10; both use the packet, records and `status` of this feature. Verification: [acceptance_criteria.md](acceptance_criteria.md) (`AC-XX`). Facts: [../../research/README.md](../../research/README.md) (findings ledger) and the dated notes it links. The later benchmark spec takes its arms and measurements from §8.

---

## 1. Capability Scope Matrix

| Capability | Target Release | Priority | Primary User / Caller | Status |
| :--- | :--- | :--- | :--- | :--- |
| **System-prompt route** for headless runs and interactive terminal sessions | `v0.5` | `P0` | Developer, orchestrating tool | `Draft`; research gate `R-06`; no longer the default of `run` (`FR-11`) |
| **Runner fan-out** with one warm-up request first | `v0.5` | `P0` | Orchestrating tool | `Draft` |
| **Packet stability**: snapshot note, change detection, churn warning | `v0.5` | `P0` | Developer | `Draft` |
| **Desktop morning base** skill with an optional keep-warm ping until a chosen time | `v0.5` | `P0` | Developer in the desktop app | Moved to feature 06 (2026-12-10) |
| **Status** of a project's cache from the terminal | `v0.5` | `P0` | Developer | `Draft` |
| **Desktop status line** above the prompt | `v0.5` | `P1` | Developer in the desktop app | Moved to feature 06 (2026-12-10) |
| **Fork mode** (Claude Code's own fork subagents) shown in `faber-cache context` | `v0.5` | `P1` | Developer | `Draft`; research gate `R-04` |
| **Fork route** of feature 01 (base session plus forks) | `v0.1` | `P1` | Orchestrating tool | `Built`; kept as an option (`FR-10`) |
| **Fork route as the default of `run`** (CLI, MCP, library), default-prompt mode | `v0.11` | `P0` | Orchestrating tool | `Built` (`FR-11`); headless check `AC-75` passed (2026-12-18) |

---

## 2. Problem Statement & Value

### 2.1 Problem
Measured on 2026-12-09 (findings ledger): every fresh Claude Code session writes the project's auto-loaded `CLAUDE.md` and `AGENTS.md` into the cache again; only Claude Code's fixed head is read. Feature 01 saves this by forking a shared base session, but the developer then has to start every session through a base, and the desktop app cannot start a session from a base built in the CLI. Measurements showed simpler routes:
- Project context passed as an addition to the system prompt is read from cache by every later fresh session, headless or interactive, with no base session and no fork.
- In the desktop app, the app's own Fork action reads its parent's whole prefix from cache, and any fork inside the hour keeps the parent warm.
- Inside one session, Claude Code's own fork subagents already read the parent's prefix (98 to 99%), so no cache route is needed there.

### 2.2 Expected Outcome
- In the terminal, the developer opens normal sessions and runs normal tasks; each one reads the project context from cache after the first of the hour. On the system-prompt route there is no base to manage and no warm-up cost, except one small request before a parallel fan-out. Since 2026-12-17 a headless `run` forks one base by default (`FR-11`): a new base costs one build and one warm-up, and a fresh base is forked with neither.
- In the desktop app, the developer starts one base session in the morning with a skill, forks it for each task, and may let it keep itself warm until a time they choose (feature 06).
- The developer can see, from the terminal (and in the desktop app through feature 06), whether the project's context is warm, since when, until when at least, how often it was refreshed and what that cost, with what this tool cannot see stated as such.
- Files that change too often for a cached packet are flagged, as FaberSEP Memory flags a changing memory index.

---

## 3. Explicit Non-Goals

- **NG-01:** no Codex or Antigravity route in this feature; both engines are paused until the Claude Code route is published with its numbers (Codex forks read no packet from cache; `agy` has no non-interactive fork). The existing Antigravity prefix route is unchanged.
- **NG-02:** no steering of the main session's own subagents toward cache runs; Claude Code's fork subagents already read the parent from cache.
- **NG-03:** no persistent change to the developer's settings files for the system-prompt route; the exclusion of auto-loaded files applies to the sessions this tool starts only.
- **NG-04:** no desktop app route in this feature; the desktop base, its keep-warm and the status line are feature 06. This feature never starts or forks a desktop app session.
- **NG-05:** no background timer or daemon of this tool's own; the only keep-warm is feature 06's job inside a desktop base, with a stop time the developer chose.
- **NG-06:** the product never reads the desktop app's or Claude Code's internal files, and never reads message content (prompts, replies, file contents, tool output) from any file. One exception (owner, 2026-12-12, feature 07 `OQ-02`): for sessions this tool recorded (a desktop base or a known fork), it reads only token counts, session IDs, request identities, request times and model names from the session transcript whose path the plugin's `Stop` hook input documents (feature 06 `FR-05.4`, feature 07 `FR-03`); an unreadable file gives `unknown`. Its other numbers come only from Claude Code's documented outputs, this tool's commands and the optional desktop line. Manual measurements for the release gate may read session files; that is the measurer's work, not the product's.

---

## 4. Functional Requirements

### FR-01: Packet
1. The packet is an ordered list of files: the memory index (when the developer uses FaberSEP Memory), the project's entry files (`AGENTS.md`, `CLAUDE.md`) with the files they import, and the files the project configures in addition (for a FaberSEP project, master PRD and architecture). A file that does not exist is skipped and listed as skipped; a file matched by the developer's own exclusions from automatic loading is left out and listed as excluded; at least one file must remain.
2. The packet is rendered into one file in the cache home whose name contains the packet's content hash. It starts with a fixed note: it is a copy of the listed files (names and content hash), and the current content of a file is what the file says when read. The note holds no time stamp.
3. The size limit and the secret and machine-path scan of feature 01 `FR-01.5` apply before anything is started.
4. The same file contents always give the same bytes; a change of a file's time alone changes nothing. Rendered packets are not deleted (feature 01 `FR-08.6`).
5. Before reading a packet file, resolve its destination and the project folder. Only regular files inside the project may be selected by repository entries or their imports, including nested imports and links. Skip outside targets and report the omission locally. The default memory index and individual external files named directly in the local packet list remain eligible, subject to exclusions and the scan. Selecting a project path does not authorize a link to an outside file. These rules apply across CLI, library and MCP routes.

### FR-02: System-prompt route
1. `faber-cache run` and `faber-cache open` start Claude Code with the rendered packet added to the system prompt, in the project folder, with the developer's own settings, MCP servers, plugins and skills. `run` applies the tool profile's tools and permission mode on top (feature 01 `FR-01.2`, read-only by default); `open` is the developer's own interactive session with their own permissions.
2. For those sessions only, the packet's own files (entry files and their imports, the memory index) are excluded from automatic loading through a per-run setting, so the same text is not sent twice. The developer's own exclusions stay in force, and other auto-loaded files are left as they are.
3. The developer's settings files are not changed (`NG-03`); a normal `claude` started by hand behaves as before.
4. `faber-cache open --print` renders the packet and prints the exact command, pointing to that rendered file, instead of starting it. A later packet change does not change a printed command; `status` shows when a printed command's packet is no longer the current one.
5. A headless run records its first request's input, cache write and cache read, as feature 01 `FR-09` does, with the cache key (`FR-09` here). An interactive session started by `open` is recorded as launched; its usage is recorded only from a documented Claude Code output (research gate `R-07`), and is otherwise shown as unknown. A printed command (`--print`) is not recorded.
6. Runs on this route are not classified as hit or miss at run time: the counters cannot tell a packet read from a read of Claude Code's shared head, nor a packet write from other writes. Records and `status` show the raw numbers; the first run of a new key (a model, version, packet, tool or login change) is marked **new key** with the changed part. Whether the route reads the packet is proven by the release gate (§8), not per run. One exception, added by feature 09 `FR-02.1` (approved 2026-12-12): a run whose first-request cache read falls below its key's reference read by at least half the packet's tokens marks the key broken.

### FR-03: Runner fan-out
This section is the system-prompt route's fan-out; on the default fork route a fan-out builds or reuses one base instead (`FR-11.4`).
1. A fan-out is one `faber-cache run --tasks` call (feature 01 `FR-05.3`), or one `cache_run` MCP call with several tasks; concurrent calls for the same key wait on the key's lock (feature 01 `FR-03.2`).
2. Every fan-out of two or more tasks first sends one short warm-up request with the packet and waits for it; the tasks start only after it has finished. When the cache is already warm the warm-up only reads the packet (0.1 × the input price), so no warmth check is needed. A call that waited on the lock behind another call's warm-up sends its own warm-up too (one more cheap read).
3. A single task sends no warm-up.
4. A failed warm-up is retried once; after a second failure the tasks run anyway, and each record says "warm-up failed".
5. The warm-up is recorded as its own run, so its cost is in the totals.

### FR-04: Packet stability
1. Every rendered packet is recorded with its content hash, the hash of each file and the time; a new packet hash for a project is a packet change.
2. When packet changes for one project exceed 5 in the last 7 days (the same threshold as FaberSEP Memory's index), `status`, `stats` and `doctor` show a warning that names the files that changed most and advises keeping often-edited files out of the packet.
3. Moved to feature 06 `FR-04.3` (a desktop base older than its packet is shown as stale).

### FR-05: Desktop morning base skill
Moved to feature 06 (`FR-01` to `FR-03`) on 2026-12-10. The ID is kept so earlier references stay valid.

### FR-06: Status
1. `faber-cache status --project <p>` shows, for each cache key of the project: the packet (files, tokens, hash, last change), the recorded runs of the current stretch (first, last, count, each with its reported cache read and write), and "likely warm until" one lifetime after the last request with reported usage (a headless run's first request, or an interactive request reported under `R-07`), marked not confirmed. A launch without reported usage, and a session that sent no message, do not move this time. Until the login is part of the key (`R-08`), it also says this is not scoped to the login.
2. Desktop bases (feature 06) are shown in the same output, with the fields of feature 06 `FR-04`.
3. Sessions this tool did not start (a plain `claude`, a desktop session without the skill) are not seen; the output says so once.
4. It shows the cost of warm-ups from recorded token counts with the price weights of feature 01 `FR-09.6`, against writing the packet again; feature 06 adds the cost of pings and stops.
5. A key with no run within the lifetime (likely expired), a packet changed since a printed command (`FR-02.4`) and a churn warning (`FR-04.2`) are shown with what to do. With no record at all, it says "no record yet".
6. The existing per-key view of feature 01 `FR-12.2` (fork-route bases, freshness, uses) stays in the same output.

### FR-07: Desktop status line
Moved to feature 06 (`FR-05`) on 2026-12-10.

### FR-08: Fork mode in context control
1. `faber-cache context` lists Claude Code's fork mode as a setting next to `excludeDynamicSystemPromptSections`, with its current state, where it was set, and a one-line explanation: forks inside one session read the parent from cache.
2. The state when nothing sets it is shown as measured for the installed Claude Code version and surface (interactive or headless), or as "unknown" when that pair was not measured (research gate `R-04`).
3. When fork mode is turned off, the developer can turn it on there; the write follows feature 02's safe two-way write rules (`FR-07`), and the screen re-reads the settings after the save to confirm the new state.

### FR-09: Cache keys the developer sees
1. A project's cache key on this route is: model, Claude Code version, packet hash, a fingerprint of the tool list and of the settings that shape the system prompt, and the active login when Claude Code reports it (research gate `R-08`). `status` names which part changed on a new key (`FR-02.6`).
3. Until `R-08` is answered, the key has no login part: after a login change, `status` can show a key as likely warm for an account whose cache is cold. A fan-out is not affected (`FR-03.2`). `doctor` lists this limit.
2. Whether the effort setting is part of the key is recorded as measured (research gate `R-05`); until then `status` does not claim either.

### FR-10: Compatibility with features 01 and 04
| Entry point | Today | With this feature |
| :--- | :--- | :--- |
| `faber-cache run` (Claude Code) | Fork route, `--mode fixed\|default` | System-prompt route by default; `--route fork` keeps today's behavior and `--mode` applies to it only. Changed by `FR-11` (owner, 2026-12-17): fork route in default-prompt mode by default, `--route system-prompt` for this feature's route |
| `faber-cache open` (Claude Code) | Interactive fork of the warm base | New interactive session on the system-prompt route; `--route fork` keeps today's. Replaced by [feature 11](../11-terminal-base-route/prd.md) (owner, 2026-12-14): every `open` forks a terminal base |
| `faber-cache warm` | Builds and warms a base | Sends the warm-up of `FR-03`; `--route fork` keeps today's. Changed by `FR-11.6`: builds and warms the fork base that `run` uses |
| MCP `cache_run`, `cache_warm`, `cache_open_command` | Fork route, read-only profile | Same route rules as the CLI; read-only profile and limits unchanged (feature 01 `FR-08`); defaults per `FR-11` |
| MCP `cache_status` | Bases of a project | Adds the `FR-06` fields |
| Library | Same as the CLI | Same as the CLI (`FR-11`) |
| `agy` | Prefix route | Unchanged |

### FR-11: Fork route as the default of `run` (owner, 2026-12-17)
1. **Route and mode chosen** for Claude Code by `faber-cache run`, `faber-cache warm`, the MCP tools `cache_run` and `cache_warm`, and the library's `runTask`, `runTasks` and `warm`:

   | Caller names | Route and mode |
   | :--- | :--- |
   | neither route nor mode | fork route, default-prompt mode (falls back per `FR-11.5`) |
   | `--route system-prompt` (or the library's `mode: "system-prompt"`) | system-prompt route of `FR-02`, as before |
   | `--route fork` without a mode | fork route, fixed-prompt mode, as before (feature 01 `FR-02.4`) |
   | `--mode default` or `--mode fixed`, with or without `--route fork` | fork route in that mode; without `--route` this was refused before and is now accepted |
   | `--route system-prompt` with `--mode fixed` or `default` | refused, as before |

2. **Why** (feature 12 `FR-05`, [benchmark](../../benchmark.md) "Headless task check", 2026-12-17): over ten tasks against plain `claude -p` sessions, the system-prompt route saved 7 to 11% when the tasks needed the project docs and lost 4 to 8% on simple tasks; the fork route in default-prompt mode saved 64% (context tasks) and 30 to 35% (simple tasks), and its running total first came out ahead at task 2 to 3 (context) and 3 to 5 (simple). In that check every task was sent as its own one-task fan-out, so the first task built the base at once. Every new session writes about 9K tokens of session context (environment, skills list, hook text) again; a fork of one base reads that part from cache too. These pay-back counts compare against plain sessions; the break-even count of feature 01 `FR-04.3` compares a base against tasks run with the packet in front. They are different comparisons, and neither guarantees a saving for a given number of tasks.
3. Default-prompt mode keeps the developer's own settings, hooks, MCP servers, plugins and skills, as `FR-02.1` does; the tool profile's tools and permission mode apply on top (read-only by default, feature 01 `FR-01.2`).
4. **When a base is built** on the default route (no route and no mode named), for one call:

   | Base for the key | Expected uses | Result |
   | :--- | :--- | :--- |
   | fresh | any | forks the warm session; no build, no warm-up |
   | none or expired | not given, or 2 or more | builds the base, sends one warm-up fork, then forks the warm-up for each task |
   | none or expired | 1 | runs the task with the packet in front, recorded as a no-base run; no base is built |

   With `--uses` omitted, the call builds (the "not given" row), whatever the number of tasks. With `--uses` given, expected uses are the larger of its value and the number of tasks, so `--uses 1` with three tasks builds and `--uses 1` with one task, alone or as a one-task list, does not. Every task given is run. This replaces feature 01's second-call rule (`FR-04.4`) on the default route only (`OQ-06`): the first call of the hour builds, as the measurement did. An explicit `--route fork` or `--mode` keeps feature 01's rules unchanged. A one-task call and a one-task list behave the same.
5. **Fallback.** When `excludeDynamicSystemPromptSections` is off, so default-prompt mode would be refused (feature 01 `FR-01.6`), and the caller named neither route nor mode, `run` and `warm` do not fail: they use the system-prompt route of `FR-02` (and its warm-up, `FR-03`), print one line on standard error naming the setting that turns the fork route on, and each record's note includes "fork route needs excludeDynamicSystemPromptSections" (added to any other note, such as "warm-up failed", never replacing it). Machine-readable output (`--json`, MCP results) is unchanged apart from that record note. With an explicit `--route fork --mode default` or `--mode default`, the refusal stays.
6. `warm` with no route builds and warms the fork base of the same key that a later `run` with no route forks: same project, profile, model, engine version, settings and packet. MCP `cache_warm` takes no model, so it warms the project's configured model; a `cache_run` with another model uses another key.
7. MCP callers keep the read-only profile, the limits and the refusal inside a fork of feature 01 `FR-08`; the tool descriptions name the fork route as the default.
8. **Failures** follow feature 01 and today's behavior unchanged: a lock wait that times out runs the task with no base, recorded as "lock timeout" (`FR-03.2`); a build that fails ends the call with its error and runs no task; a build whose warm-up fails twice runs the tasks with no base (`FR-03.3`); a resume error drops the entry and rebuilds (`FR-03.5`). Known limits that this feature does not change: two forks that hit resume errors at once may each rebuild; and the fork key holds no project path, so two checkouts with the same key inputs can select the same stored session; the tool tries to resume it in the requesting checkout, and only a recognized missing-session error triggers a rebuild. How such a cross-checkout resume behaves is not verified (§6). A no-base run is never flagged as a miss (feature 01 `FR-09.4`); a fork under the bar is flagged (`KPI-01`, `KPI-03`). System-prompt runs keep `FR-02.6`.
9. Unchanged: `open` (feature 11's terminal base), `agy` (prefix route), and `status`, which keeps showing both the system-prompt keys and the fork-route bases of a project (`FR-06.6`).
10. Every flag, MCP argument, library field and record field that was valid before stays valid; only the default changes (`OQ-05`). Scenarios of this feature and of feature 01 that relied on the old default now name their route (`AC-16`, `AC-48`, `AC-64`; feature 01 `AC-09`).

---

## 5. Primary User / Execution Flow

```mermaid
flowchart TD
    A["Developer starts work on a project"] --> B{"Where?"}
    B -->|Terminal or runner| C["faber-cache run: fork of one base by default (FR-11); open: terminal base (feature 11)"]
    C --> D{"Several tasks at once?"}
    D -->|No| E["Session writes the packet once an hour; later sessions read it"]
    D -->|Yes| G["One warm-up request, then all tasks read it"]
    B -->|Desktop app| H["Feature 06: faber-cache-base skill, forks, keep-warm"]
    E --> K["faber-cache status: runs, likely warm until, cost"]
    G --> K
    H --> K
```

---

## 6. Edge Cases & Failure Modes

| Condition | Expected System Response |
| :--- | :--- |
| **No packet file exists** | Refuse with the list of files looked for; start nothing |
| **A packet file fails the secret or machine-path scan** | Refuse with the finding; start nothing |
| **A packet file is edited during the day** | Next new session writes the packet once and later sessions read again; running sessions keep their copy, and the snapshot note tells the model to read the file for current content |
| **Packet changes more than 5 times in 7 days** | Churn warning in `status`, `stats`, `doctor` with the files that changed most |
| **The developer logs in to another account** | With `R-08` answered: a new key. Before that: `status` may show likely warm wrongly (`FR-09.3`); fan-outs still send their warm-up |
| **Claude Code is updated, or the model changes** | A new key: the first session writes the packet again; `status` names the changed key part |
| **Warm-up fails twice** | Tasks run anyway; each record says "warm-up failed" |
| **Tasks started in parallel on the system-prompt route** | One warm-up first, always (`FR-03`); without it every task would write a cold packet. On the default fork route: one warm-up only when a new base is built (`FR-11.4`) |
| **`excludeDynamicSystemPromptSections` is off and `run` names no route** | Runs on the system-prompt route with one line naming the setting (`FR-11.5`) |
| **Lock timeout, failed build or resume error on the default fork route** | Feature 01's handling, unchanged (`FR-11.8`) |
| **Two checkouts (for example git worktrees) with the same packet** | Existing limit: one fork key, so both may select the same stored session; a recognized missing-session error rebuilds, other cross-checkout resume behavior is not verified. Not changed by `FR-11`; a project part in the key is a later fix |

---

## 7. Open Questions & Dependencies

| ID | Question / Dependency | Impact | Status |
| :--- | :--- | :--- | :--- |
| **R-01** | Moved to feature 06 `R-01` | — | Moved |
| **R-02** | Moved to feature 06 `R-02` | — | Moved |
| **R-03** | Moved to feature 06 `R-03` | — | Moved |
| **R-04** | Is fork mode on by default in headless runs? The documentation says on by default from 2.1.302; a headless run on 2.1.332 without the switch started no fork | `FR-08.2` | `Answered` 2026-12-11: yes on 2.1.345; a `claude -p` run without the switch started a fork. [note](../../research/2026-12-11-v05-build-gates.md) §1 |
| **R-05** | Does a different effort setting start a new cache entry for the same packet and model? | `FR-09.2` | CLI `Answered` 2026-12-11: no on Haiku 5.5 (a run at another effort read the same entry); per the docs other models and other providers keep one cache per effort, so effort stays in the key there. Desktop: a fork with another effort read the whole base (feature 06 `R-05`). [note](https://github.com/fabersep/cache/pull/25) §1 |
| **R-06** | The per-run exclusion was measured (a per-run settings option with the two project paths). Does it keep the developer's own exclusions in force, and does excluding an entry file also drop the files it imports, so they must be in the packet? | `FR-01.1`, `FR-02.2` | `Answered` 2026-12-11: yes to both; exclusions of all settings layers add up (managed not tested), and an excluded entry file takes its whole import tree with it, so those files must be in the packet. [note](https://github.com/fabersep/cache/pull/25) §2 |
| **R-07** | Which documented Claude Code output (status line input, hook input or other) gives an interactive session's first-request usage to this tool? | `FR-02.5`, `FR-06` | `Answered` 2026-12-11: the telemetry event `claude_code.api_request` (a local receiver, set only on the launched process); hooks give no usage, the status line only while one request was made. A developer who already exports telemetry was not measured. [note](https://github.com/fabersep/cache/pull/25) §3 |
| **R-08** | Which documented Claude Code output identifies the active login, so a key is scoped to the cache's account? | `FR-09.1`, `FR-09.3` | `Answered` 2026-12-11: claude.ai logins only (`orgId` from `claude auth status`, undocumented); no documented Claude Code output identifies an API key or OAuth token login. Telemetry `organization.id` is known only after a request. [note](https://github.com/fabersep/cache/pull/25) §4, [note](../../research/2026-12-11-v05-build-gates.md) §2 |
| **OQ-01** | Master PRD `NG-01` and `NG-02`, and `KPI-01`/`KPI-03` on the system-prompt route | Master PRD | `Closed` (owner, 2026-12-10): `NG-01` and `NG-02` removed; `KPI-01`/`KPI-03` apply to the fork route only, the system-prompt route is proven by §8 |
| **OQ-02** | Desktop status line in this package or as a separate add-on? | `FR-07` | `Closed` (owner, 2026-12-10): a separate Claude plugin, feature 06 |
| **OQ-03** | Keep-warm cost | `FR-05` | Moved to feature 06 `OQ-01` |
| **OQ-04** | The new default route for Claude Code covers `run`, `open`, `warm`, the MCP tools and the library (`FR-10`); `agy` unchanged. Recommended: yes, with `--route fork` for today's behavior | `FR-10` | `Closed` (owner, 2026-12-11): yes, as recommended; `--route fork` keeps today's behavior |
| **OQ-05** | Is the new default of `run` (`FR-11`) a breaking change (`feat!:`)? Recommended: no (`feat:`): every flag, argument and field stays valid, only the route and its cost change, and a setup that cannot fork falls back instead of failing (`FR-11.5`) | `FR-11` | `Closed` (owner, 2026-12-17): `feat:` |
| **OQ-06** | On the default route, does the first call of the hour build a base at once (as measured), or keep feature 01's second-call rule (first call with no base)? Recommended: build at once; `--uses 1` skips the base for a known one-off task | `FR-11.4` | `Closed` (owner, 2026-12-17): build at once |
| **OQ-07** | Is the re-run headless check (`AC-75`) a pass/fail gate, or reported only, as feature 12 measures? Recommended: reported only | `AC-75` | `Closed` (owner, 2026-12-17): reported only |

## 8. What is measured to prove it (release gate and benchmark input)

Release gate (as feature 01 `FR-11`): the system-prompt route counts as done only after, on the released Claude Code version with the cheapest model and the measurer's real setup:
1. Headless and interactive, each with a matched control (same settings, exclusions, prompts and cache preparation; the packet is the only difference, and the packet's token count must come out positive): in a second fresh session within the hour, the first request's cache read exceeds that of a paired session without the packet by at least 90% of the packet's tokens. The packet's token count is the difference in total input (uncached input + cache read + cache write) between the two arms' first requests. Interactive numbers come from the session file, read by the measurer.
2. Expiry: a session more than an hour after the last read writes the packet again; one within the hour after a read 50 minutes earlier reads it.
3. Fan-out: each of five parallel tasks after one warm-up meets the criterion of point 1 against a paired task without the packet.

Benchmark input:
1. Terminal: N fresh sessions on one project in an hour, with and without this route: packet tokens written and read per session, cost, time to first token.
2. Runner: N parallel tasks, with and without the warm-up.
3. Desktop: feature 06 §8.
4. In-session: fork subagents against named subagents for the same parallel work.
5. Packet changes: cost of one change and of a day with frequent changes.
6. Each on Claude Haiku first, then Sonnet; packets of about 5K, 20K and 50K tokens.

---

## 9. Review & Approval Record

> One row per event, appended at the end, never rewritten. **Kind:** `discussion`, `waiver` or `approval`. **Scope:** the requirement and scenario IDs covered, an ID-less item by section and first words, or `whole spec`. **Outcome** of a discussion: `done`, `cap`, `budget`, `stalemate`, `stopped` or `error` (only `done` qualifies); a waiver holds the owner's reason, an approval the approver. **Ledger:** a publishable reference, or `private`. Rules: `rules/documentation-rules.md` §6.

| Date | Kind | Scope | Author model | Reviewer model | Outcome | Ledger |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 2026-12-09 | discussion | whole spec (round 5 fixes to FR-06.1, §8.1, AC-52, AC-60, AC-63, AC-64, AC-65 not reviewed) | claude-opus-5-5 | gpt-6.2-sol (medium) | cap | private |
| 2026-12-10 | waiver | FR-06.1, §8.1, AC-52, AC-60, AC-63, AC-64, AC-65 (round 5 fixes the reviewer did not see) | — | — | owner: no further review round needed for these items | private |
| 2026-12-11 | waiver | whole spec | — | — | owner: the 2026-12-09 review (5 rounds, cap) is enough; no new review round | private |
| 2026-12-11 | approval | whole spec | — | — | approved by the owner, with the recommended answer to `OQ-04` | private |
| 2026-12-12 | discussion | NG-06 (transcript token counts exception) | claude-opus-5-5 | gpt-6.2-sol | budget | private |
| 2026-12-12 | discussion | NG-06 (transcript token counts exception) | claude-opus-5-5 | gemini-4-neon-medium | done | private |
| 2026-12-14 | discussion | FR-10 `faber-cache open` row (replaced by feature 11) | claude-opus-5-5 | gpt-6.2-astra (high) | done | private |
| 2026-12-17 | discussion | FR-11, FR-10 notes, FR-03 note, §2.2, §6 rows, OQ-05 to OQ-07, AC-16, AC-48, AC-60, AC-64, AC-66 to AC-85 | claude-opus-5-5 | gpt-6.3-astra (high) | done | private |
| 2026-12-17 | approval | FR-11, FR-10 notes, FR-03 note, §2.2, §6 rows, OQ-05 to OQ-07, AC-16, AC-48, AC-60, AC-64, AC-66 to AC-85 | — | — | approved by the owner | private |
| 2026-12-18 | waiver | FR-01.5, AC-86 to AC-88 | — | — | The owner accepted the two-round design discussion as sufficient and waived a separate text review for this scope. | private |
| 2026-12-18 | approval | FR-01.5, AC-86 to AC-88 | — | — | The owner approved the scoped requirements and acceptance criteria for implementation. | private |
