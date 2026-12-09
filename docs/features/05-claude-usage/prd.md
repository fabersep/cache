---
id: feature.claude-usage.prd
type: prd
feature: claude-usage
status: draft
last_updated: 2026-12-09
---

# Claude Code Usage and Integration — Product Requirements Document (PRD)

> **Purpose:** how a developer gets FaberSEP Cache's saving in daily Claude Code work (CLI and desktop app) without changing how they work: which routes ship, how each is installed, what the developer sees, and what is measured to prove it. Verification: [acceptance_criteria.md](acceptance_criteria.md) (`AC-XX`). Facts: [../../research/README.md](../../research/README.md) (findings ledger) and the dated notes it links. The later benchmark spec takes its arms and measurements from §8.

---

## 1. Capability Scope Matrix

| Capability | Target Release | Priority | Primary User / Caller | Status |
| :--- | :--- | :--- | :--- | :--- |
| **System-prompt route** for headless runs and interactive terminal sessions | `v0.5` | `P0` | Developer, orchestrating tool | `Draft`; research gate `R-06` |
| **Runner fan-out** with one warm-up request first | `v0.5` | `P0` | Orchestrating tool | `Draft` |
| **Packet stability**: snapshot note, change detection, churn warning | `v0.5` | `P0` | Developer | `Draft` |
| **Desktop morning base** skill with an optional keep-warm ping until a chosen time | `v0.5` | `P0` | Developer in the desktop app | `Draft`; research gates `R-01`, `R-02` |
| **Status** of a project's cache from the terminal | `v0.5` | `P0` | Developer | `Draft` |
| **Desktop status line** above the prompt | `v0.5` | `P1` | Developer in the desktop app | `Draft`; research gate `R-03` |
| **Fork mode** (Claude Code's own fork subagents) shown in `faber-cache context` | `v0.5` | `P1` | Developer | `Draft`; research gate `R-04` |
| **Fork route** of feature 01 (base session plus forks) | `v0.1` | `P1` | Orchestrating tool | `Built`; kept as an option (`FR-10`) |

---

## 2. Problem Statement & Value

### 2.1 Problem
Measured on 2026-12-09 (findings ledger): every fresh Claude Code session writes the project's auto-loaded `CLAUDE.md` and `AGENTS.md` into the cache again; only Claude Code's fixed head is read. Feature 01 saves this by forking a shared base session, but the developer then has to start every session through a base, and the desktop app cannot start a session from a base built in the CLI. Measurements showed simpler routes:
- Project context passed as an addition to the system prompt is read from cache by every later fresh session, headless or interactive, with no base session and no fork.
- In the desktop app, the app's own Fork action reads its parent's whole prefix from cache, and any fork inside the hour keeps the parent warm.
- Inside one session, Claude Code's own fork subagents already read the parent's prefix (98 to 99%), so no cache route is needed there.

### 2.2 Expected Outcome
- In the terminal, the developer opens normal sessions and runs normal tasks; each one reads the project context from cache after the first of the hour. There is no base to manage and no warm-up cost, except one small request before a parallel fan-out.
- In the desktop app, the developer starts one base session in the morning with a skill, forks it for each task, and may let it keep itself warm until a time they choose.
- The developer can see, from the terminal or the desktop app, whether the project's context is warm, since when, until when at least, how often it was refreshed and what that cost, with what this tool cannot see stated as such.
- Files that change too often for a cached packet are flagged, as FaberSEP Memory flags a changing memory index.

---

## 3. Explicit Non-Goals

- **NG-01:** no Codex or Antigravity route in this feature; both engines are paused until the Claude Code route is published with its numbers (Codex forks read no packet from cache; `agy` has no non-interactive fork). The existing Antigravity prefix route is unchanged.
- **NG-02:** no steering of the main session's own subagents toward cache runs; Claude Code's fork subagents already read the parent from cache.
- **NG-03:** no persistent change to the developer's settings files for the system-prompt route; the exclusion of auto-loaded files applies to the sessions this tool starts only.
- **NG-04:** no starting or forking of desktop app sessions from outside the app; the developer uses the app's own Fork action.
- **NG-05:** no background timer or daemon of this tool's own; the only keep-warm is a job the developer starts inside a session, with a stop time the developer chose.
- **NG-06:** the product never reads the desktop app's or Claude Code's internal files (session files included); its numbers come only from Claude Code's documented outputs, this tool's commands and the optional desktop line. Manual measurements for the release gate may read session files; that is the measurer's work, not the product's.

---

## 4. Functional Requirements

### FR-01: Packet
1. The packet is an ordered list of files: the memory index (when the developer uses FaberSEP Memory), the project's entry files (`AGENTS.md`, `CLAUDE.md`) with the files they import, and the files the project configures in addition (for a FaberSEP project, master PRD and architecture). A file that does not exist is skipped and listed as skipped; a file matched by the developer's own exclusions from automatic loading is left out and listed as excluded; at least one file must remain.
2. The packet is rendered into one file in the cache home whose name contains the packet's content hash. It starts with a fixed note: it is a copy of the listed files (names and content hash), and the current content of a file is what the file says when read. The note holds no time stamp.
3. The size limit and the secret and machine-path scan of feature 01 `FR-01.5` apply before anything is started.
4. The same file contents always give the same bytes; a change of a file's time alone changes nothing. Rendered packets are not deleted (feature 01 `FR-08.6`).

### FR-02: System-prompt route
1. `faber-cache run` and `faber-cache open` start Claude Code with the rendered packet added to the system prompt, in the project folder, with the developer's own settings, MCP servers, plugins and skills. `run` applies the tool profile's tools and permission mode on top (feature 01 `FR-01.2`, read-only by default); `open` is the developer's own interactive session with their own permissions.
2. For those sessions only, the packet's own files (entry files and their imports, the memory index) are excluded from automatic loading through a per-run setting, so the same text is not sent twice. The developer's own exclusions stay in force, and other auto-loaded files are left as they are.
3. The developer's settings files are not changed (`NG-03`); a normal `claude` started by hand behaves as before.
4. `faber-cache open --print` renders the packet and prints the exact command, pointing to that rendered file, instead of starting it. A later packet change does not change a printed command; `status` shows when a printed command's packet is no longer the current one.
5. A headless run records its first request's input, cache write and cache read, as feature 01 `FR-09` does, with the cache key (`FR-09` here). An interactive session started by `open` is recorded as launched; its usage is recorded only from a documented Claude Code output (research gate `R-07`), and is otherwise shown as unknown. A printed command (`--print`) is not recorded.
6. Runs on this route are not classified as hit or miss at run time: the counters cannot tell a packet read from a read of Claude Code's shared head, nor a packet write from other writes. Records and `status` show the raw numbers; the first run of a new key (a model, version, packet, tool or login change) is marked **new key** with the changed part. Whether the route reads the packet is proven by the release gate (§8), not per run.

### FR-03: Runner fan-out
1. A fan-out is one `faber-cache run --tasks` call (feature 01 `FR-05.3`), or one `cache_run` MCP call with several tasks; concurrent calls for the same key wait on the key's lock (feature 01 `FR-03.2`).
2. Every fan-out of two or more tasks first sends one short warm-up request with the packet and waits for it; the tasks start only after it has finished. When the cache is already warm the warm-up only reads the packet (0.1 × the input price), so no warmth check is needed. A call that waited on the lock behind another call's warm-up sends its own warm-up too (one more cheap read).
3. A single task sends no warm-up.
4. A failed warm-up is retried once; after a second failure the tasks run anyway, and each record says "warm-up failed".
5. The warm-up is recorded as its own run, so its cost is in the totals.

### FR-04: Packet stability
1. Every rendered packet is recorded with its content hash, the hash of each file and the time; a new packet hash for a project is a packet change.
2. When packet changes for one project exceed 5 in the last 7 days (the same threshold as FaberSEP Memory's index), `status`, `stats` and `doctor` show a warning that names the files that changed most and advises keeping often-edited files out of the packet.
3. A desktop base whose packet changed after the base was started is shown as stale, with the advice to start a new base (`FR-05`).

### FR-05: Desktop morning base skill
1. `faber-cache init` asks whether to install a user-level skill (named `faber-base`); it is written only on "yes". The skill is removed by deleting it.
2. When the developer runs the skill in a new desktop session in a project folder, the session runs one `faber-cache` command that renders the packet, records a base (project, start time, packet hash, a base ID) and prints the packet; that output becomes part of the session. The skill then says the session is the project's base. The record says the base was started, not that its prefix was cached.
3. The skill asks the developer whether to keep the base warm and until what time; it suggests the end of the working day, accepts "no", and refuses a time that has passed.
4. With keep-warm on, the session schedules its own recurring job, about every 45 minutes. Each run of the job calls one `faber-cache` command with the base ID, which records the attempt and answers "ping" or "stop". The first run at or after the end time gets "stop", deletes the job and asks for nothing more.
5. Forks made with the app's Fork action inherit the job. Only the base pings: when the inherited job first fires in a fork, the command answers "stop" (the fork is not the base), and the fork deletes its copy (research gate `R-02`).
6. A job run is not free: each run is one or more model requests (the measured ping loop used two per ping). The number of requests per ping, per stop and per fork stop, from the job's trigger to its end, is measured under `R-02` before release and shown in `status` (`FR-06.4`).
7. The skill tells the developer, in one line, how to use the base: fork it for each task; a fork inside the hour also keeps it warm.

### FR-06: Status
1. `faber-cache status --project <p>` shows, for each cache key of the project: the packet (files, tokens, hash, last change), the recorded runs of the current stretch (first, last, count, each with its reported cache read and write), and "likely warm until" one lifetime after the last request with reported usage (a headless run's first request, or an interactive request reported under `R-07`), marked not confirmed. A launch without reported usage, and a session that sent no message, do not move this time. Until the login is part of the key (`R-08`), it also says this is not scoped to the login.
2. For a desktop base it shows: started, keep-warm until, ping attempts so far, the stop if it happened, and "likely warm until" one lifetime after the last recorded attempt, marked as not confirmed (an attempt is recorded before the model's request, which may fail). After that time the base's state is "unknown", not "expired": forks read inside the app without this tool and may have kept it warm.
3. Sessions this tool did not start (a plain `claude`, a desktop session without the skill) are not seen; the output says so once.
4. It shows the cost of warm-ups, pings and stops, from recorded token counts with the price weights of feature 01 `FR-09.6`, against writing the packet again. Ping and stop requests whose token counts are not reported to this tool are estimated from the packet size and the measured requests per cycle (`FR-05.6`), and marked as estimated.
5. A key with no run within the lifetime (likely expired), a stale base, a packet changed since a printed command (`FR-02.4`) and a churn warning (`FR-04.2`) are shown with what to do. With no record at all, it says "no record yet".
6. The existing per-key view of feature 01 `FR-12.2` (fork-route bases, freshness, uses) stays in the same output.

### FR-07: Desktop status line
1. An optional desktop app add-on shows one line in a base or fork: the base's state, minutes to the end of its lifetime, ping attempts so far, keep-warm end time, and the last request's cache read share (read against read, write and input of that request, as the session reports it).
2. The state follows `FR-06.2`: "likely warm until" one lifetime after the later of the session's own last request and the base's last recorded attempt, marked not confirmed, then "unknown". The line never claims a confirmed warm base; the read and write numbers are shown as reported.
3. It only displays; it changes no prompt, tool or context. Where it can be drawn (above the prompt is known to work; a bottom bar or icon unknown) and whether it can read this tool's records is research gate `R-03`. When the records cannot be read, it shows only the session's own numbers.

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
| `faber-cache run` (Claude Code) | Fork route, `--mode fixed\|default` | System-prompt route by default; `--route fork` keeps today's behavior and `--mode` applies to it only |
| `faber-cache open` (Claude Code) | Interactive fork of the warm base | New interactive session on the system-prompt route; `--route fork` keeps today's |
| `faber-cache warm` | Builds and warms a base | Sends the warm-up of `FR-03`; `--route fork` keeps today's |
| MCP `cache_run`, `cache_warm`, `cache_open_command` | Fork route, read-only profile | Same route rules as the CLI; read-only profile and limits unchanged (feature 01 `FR-08`) |
| MCP `cache_status` | Bases of a project | Adds the `FR-06` fields |
| Library | Same as the CLI | Same as the CLI |
| `agy` | Prefix route | Unchanged |

---

## 5. Primary User / Execution Flow

```mermaid
flowchart TD
    A["Developer starts work on a project"] --> B{"Where?"}
    B -->|Terminal or runner| C["faber-cache open / run: packet in the system prompt, auto-loaded copies excluded"]
    C --> D{"Several tasks at once?"}
    D -->|No| E["Session writes the packet once an hour; later sessions read it"]
    D -->|Yes| G["One warm-up request, then all tasks read it"]
    B -->|Desktop app| H["New session, run the faber-base skill"]
    H --> I["Base loads the packet and is recorded; keep-warm until a chosen time, or not"]
    I --> J["Developer forks the base for each task; forks read the base"]
    E --> K["faber-cache status or the status line: runs, likely warm until, cost"]
    G --> K
    J --> K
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
| **Desktop base not used or pinged for over an hour** | Shown as "unknown" after the likely-warm time, since unseen forks may have refreshed it; if it did expire, the next fork writes the base again (measured: a lone fork at 122 minutes wrote 58K) |
| **Skill's base load or a ping is interrupted after the command recorded it** | The record stays an unconfirmed attempt; `status` never presents it as a confirmed cache event |
| **Mac asleep or app closed during keep-warm** | No ping is sent; `status` shows the last recorded ping and the expiry it implies |
| **Keep-warm end time already passed when asked** | The skill refuses the time and asks again |
| **Fork of a pinging base** | The fork's first job run stops its copy (`FR-05.5`); its requests are counted under `R-02` |
| **Tasks started in parallel** | One warm-up first, always (`FR-03`); without it every task would write a cold packet |

---

## 7. Open Questions & Dependencies

| ID | Question / Dependency | Impact | Status |
| :--- | :--- | :--- | :--- |
| **R-01** | Does a desktop base loaded through one command output give forks the whole base from cache, as bases loaded by file reads and by a skill did (78K read)? | `FR-05.2` | `Open`; measure before build |
| **R-02** | Can the job's command tell a fork from the base (for example by a session identifier the job can pass)? How many model requests does a ping, a stop and a fork stop take, from the job's trigger to its end? | `FR-05.4`-`FR-05.6` | `Open`; measure before build |
| **R-03** | Which places can a desktop add-on draw in (above the prompt is known to work), and can it read this tool's records? | `FR-07` | `Open` |
| **R-04** | Is fork mode on by default in headless runs? The documentation says on by default from 2.1.302; a headless run on 2.1.332 without the switch started no fork | `FR-08.2` | `Open` |
| **R-05** | Does a different effort setting start a new cache entry for the same packet and model? | `FR-09.2` | `Open` |
| **R-06** | The per-run exclusion was measured (a per-run settings option with the two project paths). Open: does it keep the developer's own exclusions in force, and does excluding an entry file also drop the files it imports, so they must be in the packet? | `FR-01.1`, `FR-02.2` | `Open`; measure before build |
| **R-07** | Which documented Claude Code output (status line input, hook input or other) gives an interactive session's first-request usage to this tool? | `FR-02.5`, `FR-06` | `Open`; until answered, interactive usage is unknown |
| **R-08** | Which documented Claude Code output identifies the active login, so a key is scoped to the cache's account? | `FR-09.1`, `FR-09.3` | `Open` |
| **OQ-01** | Master PRD `NG-01` (no change to sessions an app starts) and `NG-02` (no keep-alive pings) are narrowed by this feature: the desktop base is started by the developer through a skill, and pings run only inside that session until the developer's stop time. Master PRD `KPI-01`/`KPI-03` (per-run read bar and flags) then apply to the fork route only; the system-prompt route is proven by the release gate (`FR-02.6`, §8) | Master PRD | `Open`; owner |
| **OQ-02** | Should the desktop status line ship in this package or as a separate add-on? | `FR-07` | `Open`; owner |
| **OQ-03** | Keep-warm costs the measured requests per ping, per stop after the end time, and per fork whose inherited job fires (`R-02`). Recommended: accept, and show these in `status` against one packet rewrite | `FR-05`, `FR-06.4` | `Open`; owner |
| **OQ-04** | The new default route for Claude Code covers `run`, `open`, `warm`, the MCP tools and the library (`FR-10`); `agy` unchanged. Recommended: yes, with `--route fork` for today's behavior | `FR-10` | `Open`; owner |

## 8. What is measured to prove it (release gate and benchmark input)

Release gate (as feature 01 `FR-11`): the system-prompt route counts as done only after, on the released Claude Code version with the cheapest model and the measurer's real setup:
1. Headless and interactive, each with a matched control (same settings, exclusions, prompts and cache preparation; the packet is the only difference, and the packet's token count must come out positive): in a second fresh session within the hour, the first request's cache read exceeds that of a paired session without the packet by at least 90% of the packet's tokens. The packet's token count is the difference in total input (uncached input + cache read + cache write) between the two arms' first requests. Interactive numbers come from the session file, read by the measurer.
2. Expiry: a session more than an hour after the last read writes the packet again; one within the hour after a read 50 minutes earlier reads it.
3. Fan-out: each of five parallel tasks after one warm-up meets the criterion of point 1 against a paired task without the packet.

Benchmark input:
1. Terminal: N fresh sessions on one project in an hour, with and without this route: packet tokens written and read per session, cost, time to first token.
2. Runner: N parallel tasks, with and without the warm-up.
3. Desktop: a skill base forked K times over a working day, with and without keep-warm; total cost against K fresh sessions.
4. In-session: fork subagents against named subagents for the same parallel work.
5. Packet changes: cost of one change and of a day with frequent changes.
6. Each on Claude Haiku first, then Sonnet; packets of about 5K, 20K and 50K tokens.

---

## 9. Review & Approval Record

> One row per event, appended at the end, never rewritten. **Kind:** `discussion`, `waiver` or `approval`. **Scope:** the requirement and scenario IDs covered, an ID-less item by section and first words, or `whole spec`. **Outcome** of a discussion: `done`, `cap`, `budget`, `stalemate`, `stopped` or `error` (only `done` qualifies); a waiver holds the owner's reason, an approval the approver. **Ledger:** a publishable reference, or `private`. Rules: `rules/documentation-rules.md` §6.

| Date | Kind | Scope | Author model | Reviewer model | Outcome | Ledger |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 2026-12-09 | discussion | whole spec (round 5 fixes to FR-06.1, §8.1, AC-52, AC-60, AC-63, AC-64, AC-65 not reviewed) | claude-opus-5-5 | gpt-6.2-sol (medium) | cap | private |
