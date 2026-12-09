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
| **System-prompt route** for headless runs and interactive terminal sessions | `v0.5` | `P0` | Developer, orchestrating tool | `Draft` |
| **Runner fan-out** with one warm-up request | `v0.5` | `P0` | Orchestrating tool | `Draft` |
| **Packet stability**: snapshot note, change detection, churn warning | `v0.5` | `P0` | Developer | `Draft` |
| **Desktop morning base** skill with an optional keep-warm ping until a chosen time | `v0.5` | `P0` | Developer in the desktop app | `Draft`; research gates `R-01`, `R-02` |
| **Status** of a project's cache from the terminal | `v0.5` | `P0` | Developer | `Draft` |
| **Desktop status line** above the prompt | `v0.5` | `P1` | Developer in the desktop app | `Draft`; research gate `R-03` |
| **Fork mode** (Claude Code's own fork subagents) shown in `faber-cache context` | `v0.5` | `P1` | Developer | `Draft` |
| **Fork route** of feature 01 (base session plus forks) | `v0.1` | `P1` | Orchestrating tool | `Built`; kept as an option |

---

## 2. Problem Statement & Value

### 2.1 Problem
Measured on 2026-12-09 (findings ledger): every fresh Claude Code session writes the project's auto-loaded `CLAUDE.md` and `AGENTS.md` into the cache again; only Claude Code's fixed head is read. Feature 01 saves this by forking a shared base session, but the developer then has to start every session through a base, and the desktop app cannot start a session from a base built in the CLI. Measurements showed simpler routes:
- Project context passed as an addition to the system prompt is read from cache by every later fresh session, headless or interactive, with no base session and no fork.
- In the desktop app, the app's own Fork action reads its parent's whole prefix from cache, and any fork inside the hour keeps the parent warm.
- Inside one session, Claude Code's own fork subagents already read the parent's prefix (98 to 99%), so no cache route is needed there.

### 2.2 Expected Outcome
- In the terminal, the developer opens normal sessions and runs normal tasks; each one reads the project context from cache after the first of the hour. There is no base to manage and no extra warm-up cost, except one small request before a parallel fan-out.
- In the desktop app, the developer starts one base session in the morning with a skill, forks it for each task, and may let it keep itself warm until a time they choose.
- The developer can see, from the terminal or the desktop app, whether the project's context is warm, when it expires, how often it was refreshed and what that cost.
- Files that change too often for a cached packet are flagged, as FaberSEP Memory flags a changing memory index.

---

## 3. Explicit Non-Goals

- **NG-01:** no Codex or Antigravity route in this feature; both engines are paused until the Claude Code route is published with its numbers (Codex forks read no packet from cache; `agy` has no non-interactive fork).
- **NG-02:** no steering of the main session's own subagents toward cache runs; Claude Code's fork subagents already read the parent from cache.
- **NG-03:** no persistent change to the developer's settings files for the system-prompt route; the exclusion of auto-loaded files applies to the sessions this tool starts only.
- **NG-04:** no starting or forking of desktop app sessions from outside the app; the developer uses the app's own Fork action.
- **NG-05:** no background timer or daemon of this tool's own; the only keep-warm is a job the developer starts inside a session, with a stop time the developer chose.
- **NG-06:** no reading of the desktop app's internal files; desktop numbers come from what the session itself reports.

---

## 4. Functional Requirements

### FR-01: Packet
1. The packet is an ordered list of files: the memory index (when the developer uses FaberSEP Memory), the project's entry files (`AGENTS.md`, `CLAUDE.md`), and the files the project configures in addition (for a FaberSEP project, master PRD and architecture). A file that does not exist is skipped and listed as skipped; none of them is required except at least one file.
2. The packet is rendered into one file in the cache home, starting with a fixed note: it is a copy of the listed files taken at a stated time, and the current content of a file is what the file says when read.
3. The size limit and the secret and machine-path scan of feature 01 `FR-01.5` apply before anything is started.
4. The rendered file changes only when a packet file's content changes; the same content always gives the same bytes (no time stamp that changes per run), so repeated sessions send an identical prefix. The note's time is the newest packet file's change time.

### FR-02: System-prompt route
1. `faber-cache run` and `faber-cache open` start Claude Code with the rendered packet added to the system prompt, in the project folder, with the developer's own settings, MCP servers, plugins and skills.
2. For those sessions only, the auto-loaded copies of the packet's own files are excluded from loading, so the same text is not sent twice. Other auto-loaded files are left as they are.
3. The developer's settings files are not changed (`NG-03`); a normal `claude` started by hand behaves as before.
4. `faber-cache open --print` prints the exact command instead of starting it, for a terminal panel or an alias.
5. This route is the default for `run` and `open`; the feature 01 fork route stays available with an explicit option.
6. A run records its first request's input, cache write and cache read, as feature 01 `FR-09` does.

### FR-03: Runner fan-out
1. When several tasks of one project start at once, the first sends one short warm-up request with the packet and waits for it; the others start only after it has finished.
2. When the packet's last recorded read is within the cache lifetime, no warm-up is sent.
3. The warm-up is recorded as its own run, so its cost is in the totals.

### FR-04: Packet stability
1. Every rendered packet is recorded with its content hash and time; a new hash for a project is a packet change.
2. When packet changes for one project exceed 5 in the last 7 days (the same threshold as FaberSEP Memory's index), `status`, `stats` and `doctor` show a warning that names the files that changed most and advises keeping often-edited files out of the packet.
3. A desktop base whose packet changed after the base was started is shown as stale, with the advice to start a new base (`FR-05`).

### FR-05: Desktop morning base skill
1. `faber-cache init` offers to install a user-level skill (named `faber-base`). Installing it is the developer's choice; the skill is removed by deleting it.
2. When the developer runs the skill in a new desktop session in a project folder, the session loads the rendered packet into its conversation, says that it is the project's base, and records the base's start, project and packet hash with this tool.
3. The skill asks the developer whether to keep the base warm and until what time; it suggests the end of the working day and accepts "no".
4. With keep-warm on, the session schedules its own recurring job, about every 45 minutes, that sends one short message and deletes itself at the chosen time. Each ping is recorded with this tool.
5. Forks of the base made with the app's Fork action inherit the job. Only the base pings: a fork whose job fires stops its own job without a request beyond the one that fired it (research gate `R-02`).
6. The skill tells the developer, in one line, how to use the base: fork it for each task; a fork inside the hour also keeps it warm.

### FR-06: Status
1. `faber-cache status --project <p>` shows, for the project: the packet (files, tokens, hash, last change), the last recorded read of the packet and when the cache will expire, the desktop base if any (started, keep-warm until, pings so far), and the estimated cost of the warm-ups and pings against writing the packet again.
2. An expired or stale base and a churn warning (`FR-04.2`) are shown with what to do.
3. Costs come from recorded token counts with the price weights of feature 01 `FR-09.6`; a figure that is estimated says so.

### FR-07: Desktop status line
1. An optional desktop app add-on shows one line above the prompt in a base or fork: base warm or expired, minutes to expiry, pings so far, keep-warm end time, and the last request's cache read share.
2. It only displays; it changes no prompt, tool or context. Where it can be drawn (above the prompt, a bottom bar, an icon) is decided by research gate `R-03`.

### FR-08: Fork mode in context control
1. `faber-cache context` lists Claude Code's fork mode as a setting next to `excludeDynamicSystemPromptSections`, with its current state, where it was set, and a one-line explanation: forks inside one session read the parent from cache.
2. When fork mode is off, the developer can turn it on there; the write follows feature 02's safe two-way write rules.
3. Whether fork mode is on by default in headless runs is shown as measured, per Claude Code version (research gate `R-04`).

### FR-09: Cache keys the developer sees
1. A project's packet is cached separately per model, per Claude Code version, and whenever the packet, the tool list or the settings that shape the system prompt change. `status` shows which of these changed when a read share drops under the bar.
2. Whether the effort setting starts a new cache entry is recorded as measured (research gate `R-05`) before `status` claims either.

---

## 5. Primary User / Execution Flow

```mermaid
flowchart TD
    A["Developer starts work on a project"] --> B{"Where?"}
    B -->|Terminal or runner| C["faber-cache open / run: packet in the system prompt, auto-loaded copies excluded"]
    C --> D{"Packet read within the hour?"}
    D -->|Yes| E["Session reads the packet from cache"]
    D -->|No, single session| F["Session writes the packet once; later sessions read it"]
    D -->|No, parallel fan-out| G["One warm-up request, then all tasks read it"]
    B -->|Desktop app| H["New session, run the faber-base skill"]
    H --> I["Base loads the packet; keep-warm until a chosen time, or not"]
    I --> J["Developer forks the base for each task; forks read the base"]
    E --> K["faber-cache status or the status line shows warm, expiry, pings, cost"]
    F --> K
    G --> K
    J --> K
```

---

## 6. Edge Cases & Failure Modes

| Condition | Expected System Response |
| :--- | :--- |
| **No packet file exists** | Refuse with the list of files looked for; start nothing |
| **A packet file is edited during the day** | Next new session writes the packet once and later sessions read again; running sessions keep their copy, and the snapshot note tells the model to read the file for current content |
| **Packet changes more than 5 times in 7 days** | Churn warning in `status`, `stats`, `doctor` with the files that changed most |
| **Claude Code is updated** | The first session after the update writes the packet again; `status` names the version change when a read drops |
| **Desktop base not used or pinged for over an hour** | Shown as expired; the next fork writes the base again (measured: a lone fork at 122 minutes wrote 58K) |
| **Mac asleep or app closed during keep-warm** | No ping is sent; `status` shows the last ping and that the cache expired |
| **Keep-warm stop time already passed when asked** | The skill refuses the time and asks again |
| **Fork of a pinging base** | The fork stops its inherited job (`FR-05.5`) |
| **Tasks started in parallel with a cold packet** | One warm-up first (`FR-03`); without it every task would write the packet |

---

## 7. Open Questions & Dependencies

| ID | Question / Dependency | Impact | Status |
| :--- | :--- | :--- | :--- |
| **R-01** | Does a desktop session started by the skill keep a byte-identical prefix when the packet is loaded through one command output, as it did through file reads (measured with reads and with a skill)? | `FR-05.2` | `Open`; measure before build |
| **R-02** | How can a fork tell it is not the base, so it stops the inherited ping job? | `FR-05.5` | `Open`; measure before build |
| **R-03** | Which places can a desktop add-on draw in (above the prompt is known to work), and can it read the base's record from this tool? | `FR-07` | `Open` |
| **R-04** | Is fork mode on by default in headless runs? The documentation says on by default from 2.1.302, but a headless run on 2.1.332 without the switch started no fork | `FR-08.3` | `Open` |
| **R-05** | Does a different effort setting start a new cache entry for the same packet and model? | `FR-09.2` | `Open` |
| **R-06** | Does excluding the auto-loaded files for one session work through a per-run option, without writing a settings file? (Measured working through the settings key.) | `FR-02.2`, `NG-03` | `Open`; measure before build |
| **OQ-01** | Master PRD `NG-01` (no change to sessions an app starts) and `NG-02` (no keep-alive pings) are narrowed by this feature: the desktop base is started by the developer through a skill, and pings run only inside that session until the developer's stop time | Master PRD | `Open`; owner approval |
| **OQ-02** | Should the desktop status line ship in this package or in a separate add-on? | `FR-07` | `Open` |

## 8. What is measured to prove it (input to the benchmark spec)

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
