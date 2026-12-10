---
id: feature.claude-desktop-base.prd
type: prd
feature: claude-desktop-base
status: draft
last_updated: 2026-12-10
---

# Claude Desktop Base Plugin — Product Requirements Document (PRD)

> **Purpose:** how a developer gets FaberSEP Cache's saving in the Claude desktop app: a separate Claude plugin with the `faber-base` skill (a morning base session that holds the packet), an optional keep-warm until a chosen time, and a status line. The plugin calls the same `faber-cache` commands as the terminal; packet, records and `status` are [feature 05](../05-claude-usage/prd.md)'s. Verification: [acceptance_criteria.md](acceptance_criteria.md) (`AC-XX`). Facts: [../../research/README.md](../../research/README.md) (findings ledger), especially the desktop morning base tests and the desktop fork check of 2026-12-09.
>
> **Origin (2026-12-10):** split out of feature 05, whose `FR-05`, `FR-07`, desktop parts of `FR-04` and `FR-06`, research gates `R-01` to `R-03` and their scenarios moved here. The owner removed master PRD `NG-01` and `NG-02` the same day.

---

## 1. Capability Scope Matrix

| Capability | Target Release | Priority | Primary User / Caller | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Desktop plugin** (separate Claude plugin, calls `faber-cache`) | `v0.5` | `P0` | Developer in the desktop app | `Draft` |
| **`faber-base` skill**: morning base that loads the packet | `v0.5` | `P0` | Developer in the desktop app | `Draft`; `R-01` answered 2026-12-10 |
| **Keep-warm** until a time the developer chooses | `v0.5` | `P0` | Developer in the desktop app | `Draft`; `R-02` answered 2026-12-10 |
| **Base in `faber-cache status`** (pings, likely warm until, cost) | `v0.5` | `P0` | Developer | `Draft` |
| **Status line** above the prompt | `v0.5` | `P1` | Developer in the desktop app | `Draft`; research gate `R-03` |
| **Fork activity** in status and the status line (plugin hook) | `v0.5` | `P1` | Developer in the desktop app | `Draft`; `R-04` answered 2026-12-10; skipping pings dropped (`FR-03.6`) |

---

## 2. Problem Statement & Value

### 2.1 Problem
Measured on 2026-12-09 (findings ledger):
- The desktop app takes no addition to its system prompt, and a base built in the CLI does not carry over: the first app message on an adopted CLI session read 0 and wrote 89K tokens.
- A **new** desktop session (not a fork) reads only the app's shared head (about 20K tokens of system prompt and tools) that another session wrote. It does not start from a base and does not read the packet a base loaded, even in the same project. A packet added by a hook in each new session is a message, and is written again in every session like `CLAUDE.md`.
- The app's own **Fork** action reads the parent's whole prefix from cache (78K read, under 700 written per fork), and a fork inside the hour refreshes the parent: a fork 106 minutes after the base, 51 minutes after an earlier fork, still read the whole base with no ping. A lone fork 122 minutes after the base wrote it again (58K).
- A skill can start a recurring job (`CronCreate`) with a clock stop; each ping was two requests that read the whole prefix and wrote about 190 tokens. Forks inherit the job.

So in the desktop app the saving comes only through a base that the developer forks by hand.

### 2.2 Expected Outcome
- In the morning the developer runs `faber-base` once in a new session in the project folder. That session is the project's base.
- Each task starts with the app's Fork action on the base. Forks read the base from cache, and keep it warm while the developer works.
- When the developer expects gaps of over an hour (lunch, meetings), keep-warm pings the base until a stop time they chose, and then stops by itself.
- `faber-cache status` and the status line show the base, pings, "likely warm until" (not confirmed) and what keep-warm cost against one rewrite.

### 2.3 Rough cost of keep-warm (for the owner's decision, `OQ-01`)
For a base of about 85K tokens (desktop head about 47K plus a 37K packet), one ping is two requests that each read the base and write about 100 tokens (measured: 2 requests per ping, 3 per stop). On Claude Opus 5.5 prices (input $4, 1-hour cache write $8, cache read $0.20, output $20 per million tokens):

| Item | Cost |
| :--- | ---: |
| One ping (2 × 85K read, about 200 written, a short reply) | about $0.04 |
| A working day, 09:00 to 18:00 every 45 minutes (12 to 13 pings) | about $0.50 |
| The same day every 50 minutes (about 11 pings) | about $0.45 |
| One rewrite of an expired base (about 65K beyond the shared head, at the 1-hour write price) | about $0.52 |

A whole day of pings costs about one rewrite. A job run cannot be skipped cheaply: a run that decides not to ping has already read the whole base (measured), so on busy days the pings are spent anyway. Keep-warm pays when the day has at least one gap of over an hour that is followed by a fork; on a day with forks at least hourly it is pure cost. Sonnet 5.5 halves every row. On a subscription plan the same ratios apply to the usage limit. These are estimates; `R-02` measures the real requests per ping.

---

## 3. Explicit Non-Goals

- **NG-01:** the plugin never changes the app's system prompt and never starts or forks a desktop session from outside the app; the developer uses the app's own Fork action.
- **NG-02:** no route for new (non-fork) desktop sessions: they do not start from the base, and nothing this plugin can add to them is read from cache.
- **NG-03:** no daemon or timer outside the session; the only keep-warm is the job inside the base, with a stop time the developer chose.
- **NG-04:** the product never reads the desktop app's or Claude Code's internal files (session files included), as feature 05 `NG-06`.
- **NG-05:** the plugin holds no packet logic of its own; it calls `faber-cache`.

---

## 4. Functional Requirements

### FR-01: Plugin
1. The desktop side ships as a separate Claude plugin, apart from the npm package `@fabersep/cache`. It holds the `faber-base` skill and the optional status line, and calls `faber-cache` commands for everything else.
2. When `faber-cache` is not installed or too old for the plugin, the skill says so with the install command and records nothing.
3. Removing the plugin removes the skill and the line; records in the cache home stay.

### FR-02: Morning base
1. When the developer runs `faber-base` in a new desktop session in a project folder, the session runs one `faber-cache` command that renders the desktop packet into files that each fit one `Read` call, records a base (project, start time, packet hash, a base ID and the session ID) and prints only the list of files; the skill then reads each file with `Read`, so the packet becomes part of the session. A single large command output does not: Claude Code replaces it with a short preview and a file path (`R-01`, measured 2026-12-10). The record says the base was started, not that its prefix was cached.
2. The skill then says, in one line, how to use the base: fork it for each task; a fork inside the hour also keeps it warm; a new session without Fork does not use it.
3. A second `faber-base` the same day starts a new base; `status` shows the newer one as current.
4. The desktop packet is feature 05's packet (`FR-01`) without the files the app already loads into every session by itself (the entry files `CLAUDE.md` and `AGENTS.md` with their imports, and a memory index they import). The app cannot exclude them per session, so they are already in the base's first message; sending them again would only make the base, and every fork's read, larger. For a FaberSEP project the desktop packet is therefore master PRD and architecture. The skill's output lists which files came from the app and which from the packet.
5. A base serves one model at any effort (`R-05`, measured 2026-12-10): a fork with another effort reads the whole base, a fork switched to another model writes the whole base again at that model's price. The base records its model; for forks on two models (for example Opus and Sonnet) the developer starts one base per model, and `status` lists them apart. The skill's usage line says to keep a fork on the base's model; effort may be changed freely.

### FR-03: Keep-warm
1. The skill asks whether to keep the base warm and until what time; it suggests the end of the working day, shows the estimated cost of one ping and of the whole span against one rewrite (`FR-04.4`), accepts "no", and refuses a time that has passed.
2. With keep-warm on, the session schedules its own recurring job, every 50 minutes. Each run calls one `faber-cache` command with the base ID, which records the attempt and answers "ping" or "stop". The first run at or after the end time gets "stop", deletes the job and asks for nothing more.
3. Forks may inherit the job (seen on 2026-12-09, not on 2026-12-10). Only the base pings: when an inherited job fires in a fork, the command answers "stop" (the fork is not the base), and the fork deletes its copy.
4. A job run is not free (`R-02`, measured 2026-12-10): a ping run is 2 model requests and a stop run 3, each reading the whole base and writing about 100 tokens; each ping adds about 190 tokens to the base. `status` uses these counts.
5. The command tells the base from a fork by the session ID in its environment (`CLAUDE_CODE_SESSION_ID`), which the skill records for the base (`R-02`, measured 2026-12-10).
6. The plugin's `UserPromptSubmit` hook records fork activity: when a session's first prompt carries the app's fork note naming the base's host session ID, the hook records that session as a fork of the base, and it records each later prompt from a recorded fork. Fork activity is shown in `status` and the status line (a fork's prompt makes the base likely warm for one lifetime). It does not skip pings: a job run that decides not to ping has already read the whole base, and a hook cannot reschedule the job (measured 2026-12-10). A missing or changed fork note means fork activity "unknown".

### FR-04: Base in status
1. `faber-cache status --project <p>` shows each desktop base: started, keep-warm until, ping attempts so far, the stop if it happened, the last recorded fork prompt (`FR-03.6`), and "likely warm until" one lifetime after the later of the last recorded attempt and the last fork prompt, marked as not confirmed (an attempt is recorded before the model's request, which may fail).
2. After that time the base's state is "unknown", not "expired": forks read inside the app without this tool and may have kept it warm.
3. A base whose packet changed after the base was started is shown as stale, with the advice to start a new base.
4. It shows the cost of pings and stops against writing the base again, with the price weights of feature 01 `FR-09.6`. Requests whose token counts are not reported to this tool are estimated from the packet size and the measured requests per cycle (`FR-03.4`), and marked as estimated.

### FR-05: Status line
1. The plugin's optional line shows, in a base or fork: the base's state, minutes to the end of its lifetime, ping attempts so far, keep-warm end time, and the last request's cache read share (read against read, write and input of that request, as the session reports it).
2. The state is "likely warm until" one lifetime after the later of the session's own last request and the base's last recorded attempt, marked not confirmed, then "unknown". The line never claims a confirmed warm base; the read and write numbers are shown as reported.
3. It only displays; it changes no prompt, tool or context. Where it can be drawn (above the prompt is known to work) and whether it can read this tool's records is research gate `R-03`. When the records cannot be read, it shows only the session's own numbers.

---

## 5. Primary User / Execution Flow

```mermaid
flowchart TD
    A["Morning: new desktop session in the project"] --> B["/faber-base: packet loaded, base recorded"]
    B --> C{"Keep warm?"}
    C -->|"Yes, until 18:00"| D["Job inside the base: about every 45 min, faber-cache answers ping or stop"]
    C -->|No| E["No job"]
    D --> F["Each task: Fork the base"]
    E --> F
    F --> G["Fork reads the whole base, writes only its own part, refreshes the base"]
    G --> H["faber-cache status and the status line: pings, likely warm until, cost"]
```

---

## 6. Edge Cases & Failure Modes

| Condition | Expected System Response |
| :--- | :--- |
| **`faber-cache` not installed** | The skill names the install command and records nothing |
| **Base not used or pinged for over an hour** | Shown as "unknown" after the likely-warm time, since unseen forks may have refreshed it; if it did expire, the next fork writes the base again (measured: 58K at 122 minutes) |
| **Base load or a ping interrupted after the command recorded it** | The record stays an unconfirmed attempt; `status` never presents it as a confirmed cache event |
| **Mac asleep or app closed during keep-warm** | No ping is sent; `status` shows the last recorded ping and the expiry it implies |
| **Keep-warm end time already passed when asked** | The skill refuses the time and asks again |
| **Fork of a pinging base** | If the fork inherited the job, its first job run answers "stop" and deletes it (3 requests, `FR-03.3`) |
| **Forks active within the last 45 minutes** | The base still pings on its interval (no cheap skip); `status` shows the fork activity |
| **Fork note missing or worded differently after an app update** | Fork activity is "unknown" in `status`; pings are unaffected (`FR-03.6`) |
| **New session opened without Fork** | Not a base user: it reads only the app's shared head; the skill's usage line says so |
| **Fork switched to another model** | Writes the whole base again at that model's price (`R-05`, measured); one base per model avoids it |
| **Fork with another effort** | Reads the whole base; no extra cost (`R-05`, measured) |
| **Packet file edited during the day** | The base keeps its copy and is shown as stale; a new `faber-base` writes the new packet once |

---

## 7. Open Questions & Dependencies

| ID | Question / Dependency | Impact | Status |
| :--- | :--- | :--- | :--- |
| **R-01** | Does a base loaded through one command output give forks the whole base from cache? | `FR-02.1` | `Answered` 2026-12-10: no for a large output (97.9 KB became a 2.2 KB preview); load by `Read` calls instead. Forks of the base read its whole prefix ([research](../../research/2026-12-10-desktop-base-load-and-ping-cost.md)) |
| **R-02** | Can the job's command tell a fork from the base? How many model requests does a ping, a stop and a fork stop take? | `FR-03.2`-`FR-03.5` | `Answered` 2026-12-10: yes by `CLAUDE_CODE_SESSION_ID`; ping 2 requests, stop 3; forks did not inherit the job in this run ([research](../../research/2026-12-10-desktop-base-load-and-ping-cost.md)) |
| **R-03** | Which places can a plugin's status line draw in (above the prompt is known to work), and can it read this tool's records? | `FR-05` | `Open` (was feature 05 `R-03`) |
| **R-04** | Is there a signal in documented hook input that a fork of the base sent a request, without reading internal files? | `FR-03.6` | `Answered` 2026-12-10 (used for display only, not to skip pings): yes; the fork's first `UserPromptSubmit` prompt carries the app's fork note with the parent's host session ID, and `SessionStart` has `source: "resume"`. The note is app text, rechecked on each app version ([research](../../research/2026-12-10-desktop-fork-signal.md)) |
| **R-05** | Does a desktop fork read the base when its model or effort is changed before its first message? | `FR-02.5` | `Answered` 2026-12-10: effort change reads the whole base (64,018); model change writes it all again (65,078, read 0) ([research](../../research/2026-12-10-desktop-fork-model-effort.md)) |
| **OQ-01** | Keep-warm costs about one base rewrite per working day of pings (§2.3). Recommended: accept, off by default, and show the estimate when the developer turns it on and in `status` | `FR-03`, `FR-04.4` | `Open`; owner |

---

## 8. What is measured to prove it (release gate and benchmark input)

Release gate (as feature 01 `FR-11`), on the released desktop app with the cheapest model:
1. Two forks of a `faber-base` base, each within the hour, read the base's whole prefix and write under 1K tokens (`R-01`).
2. A base with keep-warm and no fork for 100 minutes is read in full by a fork after it; the stop run happens once and no request follows it (`R-02`).
3. A fork of a pinging base stops its inherited job and the base keeps pinging (`R-02`).

Benchmark input: a `faber-base` base forked K times over a working day, with and without keep-warm, against K new sessions; total cost and the share read from cache.

---

## 9. Review & Approval Record

> One row per event, appended at the end, never rewritten. **Kind:** `discussion`, `waiver` or `approval`. Rules: `rules/documentation-rules.md` §6.

| Date | Kind | Scope | Author model | Reviewer model | Outcome | Ledger |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 2026-12-10 | waiver | whole spec (content moved from feature 05, reviewed 2026-12-09) | claude-opus-5-5 | — | owner: no further review round needed | private |
