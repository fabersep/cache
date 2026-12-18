---
id: feature.claude-desktop-base.prd
type: prd
feature: claude-desktop-base
status: in_review
last_updated: 2026-12-18
---

# Claude Desktop Base Plugin — Product Requirements Document (PRD)

> **Purpose:** how a developer gets FaberSEP Cache's saving in the Claude desktop app: a separate Claude plugin with the `faber-cache-base` skill (a morning base session that holds the packet), keep-warm (on by default, for a set span or until a chosen time), and a status band above the prompt (a mod). The plugin calls the same `faber-cache` commands as the terminal; packet, records and `status` are [feature 05](../05-claude-usage/prd.md)'s. Verification: [acceptance_criteria.md](acceptance_criteria.md) (`AC-XX`). Facts: [../../research/README.md](../../research/README.md) (findings ledger), especially the desktop morning base tests and the desktop fork check of 2026-12-09.
>
> **Origin (2026-12-10):** split out of feature 05, whose `FR-05`, `FR-07`, desktop parts of `FR-04` and `FR-06`, research gates `R-01` to `R-03` and their scenarios moved here. The owner removed master PRD `NG-01` and `NG-02` the same day.

---

## 1. Capability Scope Matrix

| Capability | Target Release | Priority | Primary User / Caller | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Desktop plugin** (separate Claude plugin, calls `faber-cache`) | `v0.5` | `P0` | Developer in the desktop app | `Draft` |
| **`faber-cache-base` skill**: morning base that loads the packet | `v0.5` | `P0` | Developer in the desktop app | `Draft`; `R-01` answered 2026-12-10 |
| **Keep-warm** (on by default for a set span, or until a time the developer chooses; background watcher) | `v0.5` | `P0` | Developer in the desktop app | `Draft`; `R-02` answered 2026-12-10, watcher measured 2026-12-11 |
| **Base in `faber-cache status`** (pings, likely warm until, cost) | `v0.5` | `P0` | Developer | `Draft` |
| **Status band** above the prompt (a mod) | `v0.5` | `P1` | Developer in the desktop app | `Approved`; research gate `R-03` answered |
| **Fork activity** recorded by a plugin hook; holds pings back and shows in status | `v0.5` | `P1` | Developer in the desktop app | `Draft`; `R-04` answered 2026-12-10 |
| **Several bases and sub-bases**: bases known by session, a base started in a fork, a guard against a second active base | `v0.6` | `P1` | Developer in the desktop app | `Draft`; built in `v0.6`; the guard's hook stop before any request built after `R-09` was answered (2026-12-18) |
| **`faber-cache-keep-warm` skill**: keep any session warm, with no packet | `v0.6` | `P1` | Developer in the desktop app | `Draft`; built in `v0.6` |
| **Session titles**: the base names itself; each fork is named after its task on its first prompt | `v0.6` | `P1` | Developer in the desktop app | `Draft` (2026-12-12); base title and fork title instruction built in `v0.6`; `R-10` answered in full (2026-12-17) |
| **Context-size warning** in the band, for the hand-off of [feature 08](../08-session-handoff/prd.md) | `v0.6` | `P1` | Developer in the desktop app | `Draft` (2026-12-12) |

---

## 2. Problem Statement & Value

### 2.1 Problem
Measured on 2026-12-09 (findings ledger):
- The desktop app takes no addition to its system prompt, and a base built in the CLI does not carry over: the first app message on an adopted CLI session read 0 and wrote 89K tokens.
- A **new** desktop session (not a fork) reads only the app's shared head (about 20K tokens of system prompt and tools) that another session wrote. It does not start from a base and does not read the packet a base loaded, even in the same project. A packet added by a hook in each new session is a message, and is written again in every session like `CLAUDE.md`.
- The app's own **Fork** action reads the parent's whole prefix from cache (78K read, under 700 written per fork), and a fork inside the hour refreshes the parent: a fork 106 minutes after the base, 51 minutes after an earlier fork, still read the whole base with no ping. A lone fork 122 minutes after the base wrote it again (58K).
- A skill can start a recurring job (`CronCreate`) with a clock stop, but every run of it reads the whole base, so it pings even when forks keep the base warm. A background command started by the skill waits outside the model and wakes the base only when it exits (measured 2026-12-11).

So in the desktop app the saving comes only through a base that the developer forks by hand.

### 2.2 Expected Outcome
- In the morning the developer runs `faber-cache-base` once in a new session in the project folder. That session is the project's base.
- Each task starts with the app's Fork action on the base. Forks read the base from cache, and keep it warm while the developer works.
- When the developer expects gaps of over an hour (lunch, meetings), keep-warm pings the base until a stop time they chose, and then stops by itself.
- A fork that loaded more context for a piece of work (for example a feature's spec) can become a base of its own, and its forks read all of it from cache.
- Keep-warm runs on the base by itself until its end time (`FR-03.1`). A fork's cache lifetime is never changed by the tool, but the developer may keep any session warm, for as long as they choose, with `faber-cache-keep-warm` (`FR-06`); a long session before a break of over an hour then keeps its cache with one ping instead of being summarized and moved on.
- `faber-cache status` and the status band show the base, pings, "likely warm until" (not confirmed) and what keep-warm cost against one rewrite.
- When one task's fork reaches its hand-off point (on Opus 5.5 at 10K growth a request about 115K above where the fork started, so about 165K for a fork of a 50K base; below 100K on Haiku 5.5), the band warns that moving on is cheaper from there (the point comes from the cost model of [feature 08](../08-session-handoff/prd.md)). The warning is advice only: whether to hand the task off to a new fork of the base, keep going, or keep the session warm is the developer's choice, and the tool sets neither path as the default (`OQ-03`).

### 2.3 Rough cost of keep-warm (for the owner's decision, `OQ-01`)
For a base of about 85K tokens (desktop head about 47K plus a 37K packet), one ping is two requests that each read the base, writing about 800 tokens in total (measured 2026-12-11, answer in the exit code). On Claude Opus 5.5 prices (input $4, 1-hour cache write $8, cache read $0.20, output $20 per million tokens):

| Item | Cost |
| :--- | ---: |
| One ping (2 × 85K read, about 800 written, short replies) | about $0.04 |
| A busy day, forks or base work at least every 50 minutes | no ping |
| A fully idle day, 09:00 to 18:00 (about 11 pings) | about $0.45 |
| One rewrite of an expired base (about 65K beyond the shared head, at the 1-hour write price) | about $0.52 |

The watcher pings only after 50 minutes with no prompt in the base or its forks, so a ping is spent only on a real gap, and one ping costs about a tenth of a rewrite. Keep-warm pays when a gap of over an hour is followed by a fork; it costs nothing on a busy day. Sonnet 5.5 halves every row. On a subscription plan the same ratios apply to the usage limit.

---

## 3. Explicit Non-Goals

- **NG-01:** the plugin never changes the app's system prompt and never starts or forks a desktop session from outside the app; the developer uses the app's own Fork action.
- **NG-02:** no route for new (non-fork) desktop sessions: they do not start from the base, and nothing this plugin can add to them is read from cache.
- **NG-03:** no daemon or timer outside the session; the only keep-warm is the watcher the skill starts as a background command of the base, with a stop time the developer chose.
- **NG-04:** the product never reads the desktop app's or Claude Code's internal files, and never reads message content, as feature 05 `NG-06`; its one exception is the token counts, session IDs, request identities, times and model names of recorded bases and known forks in `FR-05.4`.
- **NG-05:** the plugin holds no packet logic of its own; it calls `faber-cache`.

---

## 4. Functional Requirements

### FR-01: Plugin
1. The desktop side ships as a separate Claude plugin, apart from the npm package `@fabersep/cache`. It holds the `faber-cache-base` skill and the optional status band (a mod), and calls `faber-cache` commands for everything else.
2. When `faber-cache` is not installed or too old for the plugin, the skill says so with the install command and records nothing.
3. Removing the plugin removes the skill and the band; records in the cache home stay.

### FR-02: Morning base
1. When the developer runs `faber-cache-base` in a new desktop session in a project folder, the session runs one `faber-cache` command that renders the desktop packet into files that each fit one `Read` call, records a base (project, model, start time, packet hash, a base ID, the session ID and the app's host session ID, both from the command's environment; the model as the session itself passes it to the command, since the `SessionStart` hook does not report it in the desktop app, `R-08`) and prints only the list of files; the skill then reads each file with `Read`, so the packet becomes part of the session. A single large command output does not: Claude Code replaces it with a short preview and a file path (`R-01`, measured 2026-12-10). The record says the base was started, not that its prefix was cached.
2. The skill then says, in one line, how to use the base: fork it for each task; a new fork inside the hour also keeps it warm; a new session without Fork does not use it.
3. **Several bases (`v0.6`, owner 2026-12-12):** until `v0.6`, a new base replaces the current base of the same project and model, whatever session made it, and the replaced base's watcher idles at its next check. From `v0.6`: a base is known by its session ID, not by its project and model, so several bases can be current at once. Running the skill again in the **same** session refreshes that base: the old record is marked "replaced" and its watcher, at its next check, records "replaced", releases its sleep hold and stays idle without exiting, so it is not woken twice. A base never replaces a base of another session. Bases of the same project on different models are separate (`FR-02.5`).
4. The desktop packet is feature 05's packet (`FR-01`) without the files the app already loads into every session by itself (the entry files `CLAUDE.md` and `AGENTS.md` with their imports, and a memory index they import). The app cannot exclude them per session, so they are already in the base's first message; sending them again would only make the base, and every fork's read, larger. For a FaberSEP project the desktop packet is therefore master PRD and architecture. The skill's output lists which files came from the app and which from the packet.
5. A base serves one model (`R-05`, measured 2026-12-10 on Haiku 5.5): a fork with another effort read the whole base, a fork switched to another model writes the whole base again at that model's price. The base records its model; for forks on two models (for example Opus and Sonnet) the developer starts one base per model, and `status` lists them apart. The skill's usage line says to keep a fork on the base's model and its effort; the docs say some models keep one cache per effort, so an effort change is only free where it was measured (Haiku 5.5 so far).
6. **Guard against a second active base (`v0.6`):** a second base for the same project and model, while the first is still active (its watcher's heartbeat is fresh, or it was last read within one lifetime), is usually not needed: forking the first gives the same start.
   - **Before any request:** if the plugin's `UserPromptSubmit` hook can stop a prompt in the desktop app (`R-09`), it stops a `faber-cache-base` prompt sent while a base of the same project is active, so no request is made and nothing is spent. The message names the active base (its start time and model) and says to fork it, or to run `faber-cache-base new` to start a base anyway. The hook input carries no model (`R-08`), so the hook checks the project only (a git worktree of the project counts as the project); a developer who wants a base on another model goes on with `new`. A session that is itself a base or a fork of one is not stopped (a refresh, or a sub-base, `FR-02.7`).
   - **When the request is already made** (the hook cannot stop it, or `new` was given): the cost of the start is already spent, so the session becomes a base anyway rather than wasting it, and the skill's reply warns that a base of the same project and model was already active (its start time). The base command makes this check, where the model is known, so a base on another model gets no warning.
7. **Sub-base (`v0.6`):** when the skill runs in a known fork of a base, the new base records that base as its parent. The packet is already in the fork's context, so the base command prints no files and the skill reads none (no second write of the packet). A sub-base is a base like any other: same commands, same keep-warm default (`FR-03.1`), its own forks, and it does not replace its parent. The band shows its parent (for example "base (child of base 09:12)") and `status` lists bases as a tree.
8. **Fork of a fork (`v0.6`):** the plugin's `UserPromptSubmit` hook records each fork's own host session ID on its first prompt (`CLAUDE_CODE_HOST_SESSION_ID`; it cannot be worked out from the session ID). A fork whose fork note names a fork that is not a base is then joined to the nearest base up the chain, since it reads that base's whole prefix too.
9. If there is no additional document to load, stop before scheduling keep-warm. Explain how to add an existing document to the local packet list. The desktop packet omits instruction files on the assumption that the app loads them. Tell the developer that loading `AGENTS.md` alongside `CLAUDE.md` depends on their settings or an import.

### FR-03: Keep-warm
1. Keep-warm is **on by default** (owner, 2026-12-12; replaces the `OQ-01` answer of 2026-12-11). The skill takes an optional argument: none means a default span from now (`keepWarmHours` in the plugin's settings, 4 hours unless changed), a time (`HH:MM`, local) means until that time, and `no` turns keep-warm off. The skill asks no question: it turns keep-warm on, then reports in one reply the end time, the estimated cost of one ping and of a fully idle span against one rewrite (`FR-04.4`), the keep-awake note, and how to stop or change it. It refuses a time that has passed and starts no watcher then. A new end time set while a watcher runs applies at the watcher's next check; so does `no`: the watcher stops (exit 3) with no ping and releases the keep-awake hold, or, if it is lapsed or one lifetime has passed since the base was last read (an exit would only write it again, `FR-03.7`), stays idle and does not resume; a replaced base's watcher stays idle (`FR-02.3`). After that the watcher writes nothing, so keep-warm turned on again later keeps its new plan. A watcher started on a base whose keep-warm is off stops at once.
2. With keep-warm on, the skill starts a **watcher** as a background command of the base session (`run_in_background`). The watcher is a `faber-cache` command that waits outside the model: it costs no request while it waits. It exits with "ping" when neither the base sent a prompt nor a new fork of it sent its first prompt for 50 minutes, and with "stop" at the end time. Its exit wakes the base (measured 2026-12-11, [research](../../research/2026-12-11-desktop-background-watcher.md)); that wake is the ping. On "ping" the base starts the watcher again; on "stop" it starts nothing.
3. The watcher's answer is its exit code (0 ping, 3 stop); the notification that wakes the base carries it, so the base does not read the watcher's output. Any other exit (a crash, a kill, an error) is a failure: the base does not start the watcher again; it runs one `faber-cache` command that records the failure (the wake's only extra request) and replies that keep-warm stopped with an error. If that record is missed (the app closed first), the stale heartbeat below shows the same state. The watcher records a heartbeat while it waits; `status` shows keep-warm as running only while the heartbeat is fresh, otherwise as "stopped (no watcher)", which also covers a closed app. Measured 2026-12-11: a ping wake is 2 requests (restart the watcher, reply) and a stop wake 1 ([research](../../research/2026-12-11-desktop-watcher-exit-code-and-sleep.md)).
4. A wake is not free: each request reads the whole base, and a ping wake writes about 800 tokens to the base (measured 2026-12-11). `status` uses the measured counts.
5. The watcher and every `faber-cache` command tell the base from a fork by the session ID in their environment (`CLAUDE_CODE_SESSION_ID`), which the skill records for the base. A shell with no session ID (a command the developer runs with the app's `!` prompt) finds the base by the host session ID (`CLAUDE_CODE_HOST_SESSION_ID`), else as the only current base of the project in its working folder; with more than one, `--base <id>` is needed. A shell whose host session ID is a known fork of a base is told that base and asked for `--base`, so it never acts on the parent by the folder match. Forks do not inherit the watcher (measured 2026-12-11); a watcher started in a session that is not the base exits with "stop" at once.
6. The plugin's `UserPromptSubmit` hook records activity (for a fork's first prompt it first keeps, on the fork's record, the base's likely-warm end time as it stood before that prompt, `FR-05.2`, then moves it on): each prompt of the base, and each prompt of a fork of the base (a session whose first prompt carries the app's fork note naming the base's host session ID). Only a fork's **first** prompt reads the base's cache entry; later prompts in that fork read the fork's own, longer entry and leave the base's entry to age (measured 2026-12-11, [research](../../research/2026-12-11-v05-release-gates-desktop.md) §4). So the watcher counts the 50 minutes from the latest of its own start, the base's prompts and forks' first prompts; later fork prompts are recorded for `status` but do not hold the ping back. A missing or changed fork note means fork activity "unknown": forks are not counted, and the base pings after 50 idle minutes as if no fork had run.
7. Closing the app ends the watcher. The Mac's sleep pauses it; on waking it applies the same checks as while waiting, in this order: (a) if the base was last read one lifetime ago or more, the cache is already gone and a wake would only write it again, so it records keep-warm as lapsed and does not wake the base; (b) at or after the end time it exits with "stop"; (c) if there was no base prompt or fork's first prompt for 50 minutes or more, it exits with "ping" at once (measured 2026-12-11 with a 7-minute sleep); (d) otherwise it keeps waiting. After a lapse it waits, without exiting, for the next base prompt or fork's first prompt (which writes the base again anyway) and then resumes. Any exit of a background command wakes the base, so a lapsed watcher never exits: at the end time it records keep-warm as ended and stays idle until the session closes, and the lapse costs no request. `status` shows the lapse.
8. **Keep awake (default on, owner 2026-12-11):** while keep-warm runs, the watcher keeps the computer from sleeping when idle, until the end time or until the watcher ends, because nothing runs during sleep and the cache lapses after one lifetime. On macOS it starts `caffeinate -i` tied to its own process, so the hold ends with the watcher. It releases the hold when it records a lapse (the cache is gone, so staying awake saves nothing) and takes it again when keep-warm resumes; it never holds sleep past the end time. A setting turns it off (`keepAwake: false` in the plugin's settings); the skill says, when keep-warm is turned on, that the computer stays awake until the end time and how to turn that off. It does not stop a sleep the developer asks for or a closed laptop lid; after such a sleep `FR-03.7` applies. `status` shows whether the hold is on.
9. Platforms: the desktop app runs on macOS and Windows and has no Linux version, so this feature targets macOS in `v0.5`. On Windows (`OQ-02`) the watcher would hold sleep through the system's documented "system required" execution state; until that is built and checked, keep-awake on Windows is shown as not available and `FR-03.7` applies.
10. **Each base keeps itself warm:** reading a longer prefix does not refresh a shorter one inside it (measured 2026-12-11, `FR-03.6`), so pinging a sub-base does not keep its parent warm, and each base with keep-warm runs its own watcher.
11. **Estimate from the session's real size (`v0.6`):** the cost of a ping and of a rewrite is estimated from the session's own size where the `Stop` hook recorded it (`FR-05.4`: read, write and uncached input of the last request), and from the packet and the measured desktop head (`FR-04.4`) only before that. A 150K-token session pings at more than twice the cost of a fresh base (about 65K); the ratio of a ping to a rewrite stays about the same.
12. The 50-minute schedule requires a one-hour cache. When the available Claude Code environment or settings explicitly select five minutes, both desktop skills leave keep-warm off, explain why and start no watcher. Leave the provider settings unchanged. An unknown lifetime still uses the one-hour assumption. The same lifetime applies to the second-base check, the expiry saved before a fork, CLI status and the status band for both bases and forks.

### FR-04: Base in status
1. `faber-cache status --project <p>` shows each desktop base: started, keep-warm until, ping attempts so far, the stop if it happened, the last recorded base prompt, fork's first prompt and fork prompt (`FR-03.6`), a lapse if one was recorded (`FR-03.7`), whether the keep-awake hold is on (`FR-03.8`), the watcher state (`FR-03.3`), and "likely warm until" one lifetime after the latest of the last recorded attempt (pings and the stop wake both read the base), the last base prompt and the last fork's first prompt, marked as not confirmed (an attempt is recorded before the model's request, which may fail).
2. After that time the base's state is "unknown", not "expired": forks read inside the app without this tool and may have kept it warm.
3. A base whose packet changed after the base was started is shown as stale, with the advice to start a new base.
4. It shows the cost of pings and stops against writing the base again, with the base model's own price ratios (Claude Opus 5.5: cache read 0.05 of input, as in §2.3); the weights of feature 01 `FR-09.6` (cache read 0.1) are the fallback when the model's prices are unknown. Requests whose token counts are not reported to this tool are estimated from the base size (the packet plus the measured desktop head, about 47K tokens, as in §2.3) and the measured requests per ping and stop (`FR-03.3`, `FR-03.4`), and marked as estimated.

### FR-05: Status band
1. The plugin's optional **status band** is a mod (a hooks module in the plugin) that draws above the prompt only in a recorded base or a known fork of one (`FR-03.6`); in any other session, including a new session in the same project opened without Fork, it draws nothing. The base and a fork get different lines:
   - **Base:** "base", the likely-warm end time, keep-warm (its end time and ping count, or off, ended, lapsed or failed), and the number of known forks.
   - **Fork:** "fork", what its first request read from cache (the part it got from the base), and its likely-warm end time. A fork shows no pings or keep-warm: nothing pings a fork.
2. The likely-warm end time is a clock time (local `HH:MM`, marked `~` as an estimate), not minutes left, so it stays right between redraws. For the base it is one lifetime after the latest of its start, its last recorded attempt, its last prompt, the last fork's first prompt and its own last request; for a fork, one lifetime after its own last request. Past that time the band starts with a warning mark, draws in the alarm color (`FR-05.7`) and says the cache likely expired and the next message writes it again. The band never claims a confirmed warm cache. It redraws at least once a minute where the host allows, so the warning shows once the time passes.
3. It only displays; it changes no prompt, tool or context. It reads this tool's records under the cache home with the mod's file read (`R-03`, measured 2026-12-11); when the records cannot be read (an organization's managed settings or another mod refuse the read), it cannot tell a base or fork from any other session, so it draws nothing.
4. **Totals that survive a restart:** the plugin's `Stop` hook runs one `faber-cache` command at the end of each turn. For a recorded base or known fork it sums the session's own requests from the session's transcript (a request is known by the message identity the transcript gives it, so one written as several lines counts once; a fork's copied history from its parent is skipped by session ID) and keeps in the records the transcript path the hook gave, the totals, the first request's cache read, input, write and model (the model the transcript names for that request), the last request's time and size (its cache read, cache write and input together), and, for a base, the size of its last request in the turn the skill ran (the base with the packet loaded) and whether that turn was the session's first; records made before these fields existed lack them, and what needs them treats them as unknown until the next turn's hook fills them; other sessions are ignored and their transcript is not read. The band reads these, so its numbers stay right after the app restarts. During a turn the band also uses the usage of each main-conversation request it observes (not a subagent's), kept in memory only, and redraws at once: a fork's start shows when its first request ends and the context size follows every request, while the records fill in at the turn's end.
5. The `statusLine` setting is not used: it did not run in the desktop app (`R-03`). When mods are turned off, no band is drawn and `faber-cache status` stays the source.
6. **Context-size warning:** when the last request's context (its size as recorded by `FR-05.4`; not the session's cumulative totals) reaches the session's hand-off point (feature 08 `FR-05.5` to `FR-05.8`: computed for each session from its start, its growth per request and its model, stored by the `Stop` hook with the session's usage; 150,000 before the first `Stop`, capped when the observed request's model, or the base's model when the request names none, has a price step (feature 08 `FR-05.7`); `handoffWarnAt` in the plugin's settings, when set, replaces it), the band adds a warning: the context size, the point, how it was worked out, and "same task: /faber-handoff, then fork the base and run /faber-continue; new task: fork the base" (feature 08). It is advice, not a step: the band never blocks or changes the session, and the developer may keep going. Below the point the band shows the context with the point (`context ~120K of ~165K`); when the session reports no usage, there is no context part and no warning. In a base with a packet (a morning base) the warning is not shown, since tasks do not run there; a base with no packet (`FR-06`) is a long task session and shows it, and its hand-off goes to a fork of the project's morning base on the same model (feature 08 `FR-01.2`).
7. **Band colors (two levels):** the band draws dim when nothing needs attention. It draws in the **alarm color (red)** when the next message pays for the cache again or the cache is known to be broken: the cache likely expired (`FR-05.2`), a health state of `broken` on the base or on a fork's base (feature 09 `FR-01.1`), or keep-warm stopped with an error. It draws in the **warning color (yellow)** for advice and for signals that are not yet a loss: the context-size warning (`FR-05.6`), a health state of `likely dropped` or `unknown`, a changed packet, or keep-warm stopped with no watcher. When signals of both levels apply, the alarm color wins. The color only adds to the text: every warning is also written in the band, so the band reads the same without color.
8. **One short line, details on request:** the band draws one short line by default, with a button to show the details and, once shown, a button to hide them again. The short line keeps the kind ("base" or "fork"), the likely-warm end time or the likely-expired warning (`FR-05.2`), and every active warning in a short form (a health state, keep-warm stopped, the context size with "hand-off advised"), so no warning is hidden and the color (`FR-05.7`) is the same as with the details shown. The details are the rest of the line as `FR-05.1` and `FR-05.6` describe it: keep-warm and its pings, the number of forks, a fork's start read from the base, the health cause and advice, the full hand-off advice and the report line. The choice holds for the session across redraws and app restarts; a new session starts with the short line. Where the host draws no button, the band shows the full line as before.

---

### FR-06: Keep-warm for any session (`v0.6`)
1. A second, small skill, **`faber-cache-keep-warm`**, keeps the session it runs in warm, with no packet. It takes the same argument as `faber-cache-base` (none for the default span, a time, or `no`) and follows `FR-03`: same watcher, same exit codes, same keep-awake, same one reply with the estimate (`FR-03.11`) and how to stop or change it.
2. It records the session as a base with no packet (session ID, host session ID, project, model, start time), so the watcher, the fork hook, `status` and the band treat it like any base, and its forks read the session's whole context from cache. It loads and reads nothing.
3. Run in a session that is already a base, it changes only that base's keep-warm end time.
4. Until now keep-warm was only a step inside the base skill; this skill is the same keep-warm on its own.

### FR-07: Session titles (`v0.6`)
1. **Problem:** the app names a session after its first message, so the base is called after the skill command ("Faber cache desktop base") and every fork gets the same name with "(fork)", which tells the developer nothing about which session is the base and what each fork works on.
2. **Base:** after the base is recorded, `faber-cache-base` sets the session's title, through the app's own session title tool, to `Base · <model> · <day.month> <HH:MM> · <project folder name>` (for example `Base · Opus 5.5 · 12.12 09:14 · cache`), in local time. The start time tells apart several bases of one day; the project folder is the main checkout's, so a base the app opens in a git worktree is named after its repository, not the worktree. When the tool is not available it says so in one line and goes on; the base works the same.
3. **Fork:** on a fork's first prompt (the prompt `FR-03.6` already recognizes by the app's fork note), the plugin's `UserPromptSubmit` hook adds one short instruction to that prompt's context: set this session's title to a short name of the task (at most about six words, in the language of the developer's files), without "fork" or the project name. Only a fork's first prompt gets it; later prompts, the base and sessions that are not forks of a recorded base get nothing. The instruction comes after the base's prefix, so the fork still reads the whole base from cache; it adds a few dozen tokens to the fork's first write.
4. **Hand-off:** a session continued with `faber-continue` is named after the task in the hand-off summary (feature 08 `FR-03.3`).
5. The plugin never renames a session after its first prompt, so a title the developer changed by hand stays. No title holds anything beyond the project folder name, the model, the date and start time, and the task's short name.

---

## 5. Primary User / Execution Flow

```mermaid
flowchart TD
    A["Morning: new desktop session in the project"] --> B["/faber-cache-base: packet loaded, base recorded"]
    B --> C{"Argument"}
    C -->|"none (4 hours) or a time"| D["Watcher in the background of the base: wakes it after 50 min with no base or fork prompt, stops at the end time"]
    C -->|no| E["No watcher"]
    D --> F["Each task: Fork the base"]
    E --> F
    F --> G["Fork reads the whole base, writes only its own part, refreshes the base"]
    G --> H["faber-cache status and the status band: pings, likely warm until, cost"]
    G --> I["Band warns at the fork's hand-off point: hand-off to a new fork of the base (feature 08)"]
```

---

## 6. Edge Cases & Failure Modes

| Condition | Expected System Response |
| :--- | :--- |
| **`faber-cache` not installed** | The skill names the install command and records nothing |
| **Base not used or pinged for over an hour** | Shown as "unknown" after the likely-warm time, since unseen forks may have refreshed it; if it did expire, the next fork writes the base again (measured: 58K at 122 minutes) |
| **Base load or a ping interrupted after the command recorded it** | The record stays an unconfirmed attempt; `status` never presents it as a confirmed cache event |
| **Mac asleep or app closed during keep-warm** | Closing the app ends the watcher; `status` shows "stopped (no watcher)" once its heartbeat is stale. After a sleep the watcher applies its checks at once: ping if 50 idle minutes passed; after a sleep longer than the lifetime it records a lapse, releases the sleep hold, does not wake the base, and resumes at the next base or fork prompt (`FR-03.7`) |
| **Idle computer during keep-warm** | Kept awake by default until the end time (`FR-03.8`); with `keepAwake: false` it may sleep, and `FR-03.7` applies |
| **Laptop lid closed during keep-warm** | The computer sleeps despite the hold; `FR-03.7` applies |
| **Watcher exits with an unexpected code or is killed** | The base does not restart it; the wake reply says keep-warm stopped with an error; `status` shows the failure (`FR-03.3`) |
| **Second base for the same project and model, first still active** | The hook stops the prompt before any request where it can (`R-09`) and names the active base; otherwise, or with `new`, the session becomes a base with a warning (`FR-02.6`) |
| **Skill run again in the same base session** | The base is refreshed; the registry marks the old base and its watcher as replaced together, even if the watcher is already off. The old watcher stays idle (`FR-02.3`) |
| **Skill run in a fork** | A sub-base: no packet read, the parent stays (`FR-02.7`) |
| **Fork of a fork that is not a base** | Joined to the nearest base up the chain by host session ID (`FR-02.8`) |
| **Long session before a long break** | `faber-cache-keep-warm` keeps it warm with no packet; one ping per 50 idle minutes (`FR-06`) |
| **Sleep ends after the end time** | If the base was read within one lifetime, the watcher stops (one stop wake); otherwise it records a lapse and the end, and stays idle without waking the base (`FR-03.7`) |
| **Keep-warm end time already passed when given** | The skill refuses the time, starts no watcher and says so; it asks no question (`FR-03.1`) |
| **Fork of a pinging base** | The fork does not inherit the watcher; its first prompt holds the base's next ping back, later prompts do not (`FR-03.5`, `FR-03.6`) |
| **New forks or base prompts within the last 50 minutes** | The watcher keeps waiting; no ping (`FR-03.6`) |
| **Work goes on in an existing fork** | The fork's own cache stays warm, the base's does not; the watcher pings after 50 minutes without a base prompt or a new fork (`FR-03.6`) |
| **Fork note missing or worded differently after an app update** | Forks are not counted; the base pings after 50 idle minutes (`FR-03.6`) |
| **New session opened without Fork** | Not a base user: it reads only the app's shared head; the skill's usage line says so |
| **Fork switched to another model** | Writes the whole base again at that model's price (`R-05`, measured); one base per model avoids it |
| **Fork with another effort** | Reads the whole base on Haiku 5.5 (`R-05`, measured); other models not measured |
| **Fork context reaches its hand-off point** | The band warns: hand-off and fork the base for the same task, or just fork the base for a new task (`FR-05.6`, feature 08) |
| **App's session title tool not available** | The base says so in one line and keeps the app's title; forks keep theirs (`FR-07.2`, `FR-07.3`) |
| **Fork note missing after an app update** | The fork is not recognized, gets no title instruction and keeps the app's title (`FR-07.3`, as `FR-03.6`) |
| **Packet file edited during the day** | The base keeps its copy and is shown as stale; a new `faber-cache-base` writes the new packet once |

---

## 7. Open Questions & Dependencies

| ID | Question / Dependency | Impact | Status |
| :--- | :--- | :--- | :--- |
| **R-01** | Does a base loaded through one command output give forks the whole base from cache? | `FR-02.1` | `Answered` 2026-12-10: no for a large output (97.9 KB became a 2.2 KB preview); load by `Read` calls instead. Forks of the base read its whole prefix ([research](../../research/2026-12-10-desktop-base-load-and-ping-cost.md)) |
| **R-02** | Can the keep-warm command tell a fork from the base? How many model requests does a ping, a stop and a fork stop take? | `FR-03.2`-`FR-03.5` | `Answered` 2026-12-10: yes by `CLAUDE_CODE_SESSION_ID`; ping 2 requests, stop 3; forks did not inherit the job in this run ([research](../../research/2026-12-10-desktop-base-load-and-ping-cost.md)) |
| **R-03** | Which places can a plugin's status line draw in (above the prompt is known to work), and can it read this tool's records? | `FR-05` | `Answered` 2026-12-11: a plugin draws through a mod (above the prompt and the footer places were asked for in the desktop app), and the mod read a file under the cache home; the `statusLine` setting did not run there. [note](../../research/2026-12-11-v05-build-gates.md) §4 |
| **R-04** | Is there a signal in documented hook input that a fork of the base sent a request, without reading internal files? | `FR-03.6` | `Answered` 2026-12-10: yes; the fork's first `UserPromptSubmit` prompt carries the app's fork note with the parent's host session ID, and `SessionStart` has `source: "resume"`. The note is app text, rechecked on each app version ([research](../../research/2026-12-10-desktop-fork-signal.md)) |
| **R-05** | Does a desktop fork read the base when its model or effort is changed before its first message? | `FR-02.5` | `Answered` 2026-12-10: effort change reads the whole base (64,018); model change writes it all again (65,078, read 0) ([research](../../research/2026-12-10-desktop-fork-model-effort.md)) |
| **R-06** | With the watcher's answer in its exit code, how many requests does a ping wake and a stop wake take? Does a watcher resume correctly after the Mac's sleep? | `FR-03.3`, `FR-03.7` | `Answered` 2026-12-11: ping 2, stop 1; the watcher survived a 7-minute sleep and pinged on waking ([research](../../research/2026-12-11-desktop-watcher-exit-code-and-sleep.md)). A sleep longer than the lifetime is not measured; `FR-03.7` says what the watcher does then |
| **R-07** | Does `caffeinate -i` tied to the watcher keep a Mac awake for over an hour of idle time, release the hold when the watcher ends, and keep the base warm across that hour? | `FR-03.8` | `Partly answered` 2026-12-11: the hold stood from the watcher's start to its stop and was released at the stop; every sleep in that time was a lid close; a strictly idle hour was not isolated. [note](../../research/2026-12-11-v05-release-gates-desktop.md) §3 |
| **R-08** | Does the `SessionStart` hook input in the desktop app name the session's model, so the base records it without reading session files? | `FR-02.1`, `FR-02.5` | `Answered` 2026-12-11: no; `model` is optional and the desktop input omitted it, so the fallback applies (the skill passes the model it runs on, and `status` marks it as reported by the session). [note](../../research/2026-12-11-v05-build-gates.md) §3 |
| **R-09** | In the desktop app, does the plugin's `UserPromptSubmit` hook see a skill prompt (`/faber-cache-base`, with the plugin prefix or without) as text it can match, and does stopping it (exit code 2, or a `block` decision) make no model request? | `FR-02.6` | `Answered` (2026-12-18, [research](../../research/2026-12-18-desktop-guard-and-compact-gates.md)): yes. The hook input holds the prompt as typed (with or without the plugin prefix, before the skill is expanded) and no model; exit code 2 and a `block` decision both stop it with no model request. The app does not keep a stopped prompt, so the developer types `faber-cache-base new` again to go on |
| **R-10** | In a desktop session, can the model set the session's title through the app's own tool, and does context added by a `UserPromptSubmit` hook on a fork's first prompt reach the model without lowering the fork's read of the base? | `FR-07` | `Answered` (2026-12-12 and 2026-12-17): yes, the model sets the title through the app's session title tool (a deferred tool, so the `FR-07.3` instruction names it) ([research](../../research/2026-12-12-desktop-hook-title-compact-gates.md)); and the context the plugin's hook adds on a fork's first prompt reaches the model while the fork's first request still reads the whole base (69,148 read, 2,793 write, Opus 5.5) ([research](../../research/2026-12-17-desktop-fork-hook-context.md)) |
| **OQ-01** | Keep-warm costs one ping (about a tenth of a rewrite) per idle gap of 50 minutes, nothing on a busy day (§2.3). Recommended: accept, off by default, and show the estimate when the developer turns it on and in `status` | `FR-03`, `FR-04.4` | `Closed` (owner, 2026-12-11): accepted as recommended; keep-warm is offered by the skill, not on by default, with the estimate shown first and in `status`. Changed by the owner 2026-12-12: on by default for a set span (`FR-03.1`), the estimate shown in the skill's one reply |
| **OQ-02** | Windows support for the plugin (keep-awake through the Windows execution-state API, background command behavior on Windows). Recommended: after `v0.5` on macOS | `FR-03.9` | `Closed` (owner, 2026-12-11): as recommended, `v0.5` targets macOS; Windows comes later |
| **OQ-03** | A long session: keep it warm with no packet (`FR-06`) or hand it off to a fresh fork of the base (feature 08)? Which is the default? | `FR-05.6`, `FR-06`, feature 08 | `Closed` (owner, 2026-12-12): neither is a default; both stay and both are the developer's choice. Keep-warm runs on the base by itself until its end time; a fork's lifetime is not changed unless the developer runs `faber-cache-keep-warm` there, for as long as they choose. At the threshold the band only warns, with the cheaper point taken from the cost model |

---

## 8. What is measured to prove it (release gate and benchmark input)

Release gate (as feature 01 `FR-11`), on the released desktop app with the cheapest model:
1. Two forks of a `faber-cache-base` base, each within the hour, read the base's whole prefix and write under 1K tokens (`R-01`).
2. A base with keep-warm and no fork for 100 minutes is read in full by a fork after it; the stop wake happens once and no request follows it.
3. With the 50-minute gap: a base whose fork sends a prompt every 30 minutes is not woken for two hours; the same base left idle is woken once per 50 minutes, each wake reading the whole base.
4. After a sleep shorter than the lifetime the watcher pings on waking; after a longer one it does not wake the base and `status` shows the lapse.

Benchmark input: a `faber-cache-base` base forked K times over a working day, with and without keep-warm, against K new sessions; total cost and the share read from cache.

---

## 9. Review & Approval Record

> One row per event, appended at the end, never rewritten. **Kind:** `discussion`, `waiver` or `approval`. Rules: `rules/documentation-rules.md` §6.

| Date | Kind | Scope | Author model | Reviewer model | Outcome | Ledger |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 2026-12-10 | waiver | whole spec (content moved from feature 05, reviewed 2026-12-09) | claude-opus-5-5 | — | owner: no further review round needed | private |
| 2026-12-11 | discussion | whole spec | claude-opus-5-5 | gemini-4-neon-medium | done | private |
| 2026-12-11 | approval | whole spec | — | — | approved by the owner, with the recommended answers to `OQ-01` and `OQ-02` | private |
| 2026-12-11 | waiver | FR-05 (status band as a mod), AC-16 to AC-18, AC-42 | — | — | owner: change made directly after the `R-03` answer; no review round needed | private |
| 2026-12-11 | approval | FR-05, AC-16 to AC-18, AC-42 | — | — | approved by the owner | private |
| 2026-12-11 | waiver | FR-03.1, FR-03.2, FR-03.6, FR-03.7, FR-04.1, FR-05.2, AC-22, AC-35, AC-43 to AC-45 (fork's first prompt, end-time change, band redraw) | — | — | owner: change made directly after the desktop gate run; no review round needed | private |
| 2026-12-11 | approval | FR-03.1, FR-03.2, FR-03.6, FR-03.7, FR-04.1, FR-05.2, AC-22, AC-35, AC-43 to AC-45 | — | — | approved by the owner | private |
| 2026-12-12 | waiver | FR-01 (skill renamed to `faber-cache-base`), FR-03.1 (keep-warm on by default, skill argument), FR-05 (base and fork lines, clock time and warning, totals kept by a `Stop` hook, nothing in other sessions), OQ-01, AC-17, AC-18, AC-42, AC-46 to AC-48 | — | — | owner: change made directly during day-one use; review at the end of the day before merge | private |
| 2026-12-12 | waiver | FR-02.3, FR-02.6 to FR-02.8 (several bases, guard, sub-base, fork of a fork), FR-03.10, FR-03.11, FR-06 (`faber-cache-keep-warm`), R-09, AC-33, AC-49 to AC-56 (spec only, not built) | — | — | owner: solution agreed in the day-one session, written before code; review at the end of the day | private |
| 2026-12-12 | discussion | PR 35 changes: FR-01, FR-02.1, FR-02.3, FR-02.6 to FR-02.8, FR-03.1, FR-03.10, FR-03.11, FR-05, FR-06, FR-07, NG-04, R-09, R-10, AC-17, AC-18, AC-33, AC-42, AC-46 to AC-66 | claude-opus-5-5 | gpt-6.2-sol | budget | private |
| 2026-12-12 | discussion | PR 35 changes and this review's edits: FR-01, FR-02.1, FR-02.3, FR-02.6 to FR-02.8, FR-03.1, FR-03.6, FR-03.10, FR-03.11, FR-05, FR-06, FR-07, NG-04, §6 keep-warm end time row, R-09, R-10, AC-17, AC-18, AC-33, AC-42, AC-46 to AC-67 | claude-opus-5-5 | gemini-4-neon-medium | done | private |
| 2026-12-12 | waiver | FR-05.6, FR-07, R-10, OQ-03, AC-57 to AC-67 (hand-off additions, spec only, not built) | — | — | owner: accepted the recommendation of the PR 35 review; approval after the owner's final look | private |
| 2026-12-12 | waiver | §2.2 (keep-warm and hand-off both the developer's choice), FR-05.6 (warning is advice only), OQ-03: edits made after the two reviews | — | — | owner: written from the owner's own answers; no further review round needed | private |
| 2026-12-12 | approval | FR-02.3, FR-02.6 to FR-02.8, FR-03.10, FR-03.11, FR-06, FR-07, R-09, R-10, AC-33, AC-49 to AC-56, AC-60 to AC-64 (`v0.6` build) | — | — | approved by the owner; until `R-09` and the hook half of `R-10` are answered, the guard is the warning only and forks get no title instruction | private |
| 2026-12-12 | approval | FR-05.6, AC-57 to AC-59, AC-65, AC-66 (`v0.6` build, with feature 08) | — | — | approved by the owner with feature 08 | private |
| 2026-12-12 | waiver | FR-05.1 (band shows no session totals), FR-05.4 (start and context from the observed request during a turn), FR-07.2 (title order and start time, main checkout name), FR-07.3 (fork title instruction built before the hook half of `R-10` is measured), AC-16 to AC-18, AC-60 | — | — | owner: change asked directly after day-one use (the totals told nothing; forks had no useful title) | private |
| 2026-12-13 | waiver | FR-05.2, FR-05.7 (two-level band colors), AC-18, AC-68 | — | — | owner: asked for in a session (an expired cache in red rather than yellow); no review round needed; approval after the owner's look at the PR | private |
| 2026-12-13 | approval | FR-05.2, FR-05.7, AC-18, AC-68 (two-level band colors) | — | — | approved by the owner after the PR review (cross-model, no blocking findings) | private |
| 2026-12-15 | waiver | FR-03.1 (`no` stops a running watcher), FR-03.5 (base found from a shell with no session ID), AC-69, AC-70 | — | — | owner: asked for the fix in a session after keep-warm kept pinging once it was turned off; approval after the owner's look at the PR | private |
| 2026-12-15 | approval | FR-03.1, FR-03.5, AC-69, AC-70 (keep-warm off stops a running watcher; base found from a shell with no session ID) | — | — | approved by the owner after the PR review (cross-model, findings fixed in the PR) | private |
| 2026-12-17 | discussion | §2.2, FR-05.6, §4, §6, AC-57, AC-58, AC-65 (with feature 08 `FR-05.5` to `FR-05.9`) | claude-opus-5-5 | gpt-6.3-astra (high) | stalemate | private |
| 2026-12-17 | approval | §2.2, FR-05.6, §4, §6, AC-57, AC-58, AC-65 (`v0.11` build, with feature 08) | — | — | approved by the owner after answering feature 08 OQ-03 | private |
| 2026-12-18 | waiver | FR-02.9, FR-03.12, AC-73 and AC-74 | — | — | The owner accepted the two-round design discussion as sufficient and waived a separate text review for this scope. | private |
| 2026-12-18 | approval | FR-02.9, FR-03.12, AC-73 and AC-74 | — | — | The owner approved the scoped requirements and acceptance criteria for implementation. | private |
| 2026-12-18 | approval | FR-02.3, FR-02.6, FR-03.12, FR-04.1, FR-05.2, AC-33 and AC-74 | — | — | The owner approved correcting the desktop lifetime estimates and replacement state under the reviewed launch scope. | private |
