---
id: feature.session-handoff.prd
type: prd
feature: session-handoff
status: approved
last_updated: 2026-12-18
---

# Session Hand-off — Product Requirements Document (PRD)

> **Purpose:** how a developer moves one task to a fresh session without losing the project's rules and documents, in the terminal (`faber-cache open`, [feature 05](../05-claude-usage/prd.md)) and in the desktop app (a fork of the morning base, [feature 06](../06-claude-desktop-base/prd.md)): a `faber-handoff` skill that writes a short summary of where the task stands, leaving the project's cached files out, and a `faber-continue` skill that reads it in a new session, which holds those files whole from the base. The context size stays visible; when to move on is the developer's call. Verification: [acceptance_criteria.md](acceptance_criteria.md) (`AC-XX`). Facts: [desktop `/compact` research](../../research/2026-12-18-desktop-guard-and-compact-gates.md).

---

## 1. Capability Scope Matrix

| Capability | Target Release | Priority | Primary User / Caller | Status |
| :--- | :--- | :--- | :--- | :--- |
| **`faber-cache handoff`** command: hand-off file path and leave-out list, newest hand-off | `v0.6` | `P1` | The skills | `Draft` |
| **`faber-handoff` and `faber-continue` skills** in the Claude plugin (terminal and desktop app) | `v0.6` | `P1` | Developer | `Draft` |
| **Context size, desktop**: the status band shows a session's context (feature 06 `FR-05.6`) | `v0.6` | `P1` | Developer in the desktop app | `Draft`; the hand-off warning removed (2026-12-18) |
| **Context size, terminal**: a status line for `faber-cache open` sessions | `v0.6` | `P2` | Developer in the terminal | `Draft`; research gate `R-01`; the hand-off warning removed (2026-12-18) |
| **Docs**: when a hand-off fits, and what `/compact` does on each surface | `v0.6` | `P1` | Developer | `Draft` |
| ~~**Hand-off point per session**~~: a warning point computed from a cost model | `v0.11` | — | — | `Removed` (owner, 2026-12-18, `OQ-04`): the saving it promised depends on the task and could not be shown, and the point came too early to follow |

---

## 2. Problem Statement & Value

### 2.1 Problem
A long task fills its session. Sooner or later the developer wants a fresh session for it: the session is near Claude Code's automatic compaction, the work moved to a new stage, or a break makes a clean start easier. The usual tool, `/compact`, summarizes the whole history. In a desktop fork that history holds the project's own files that the base loaded (master PRD, architecture and the rest of the packet), so the compacted session keeps none of their text and can no longer quote them (`R-03`): the project's rules are lost exactly where they matter. Developers also write long summaries by hand that copy files the new session already has.

### 2.2 Expected Outcome
- A new, unrelated task always starts in a new session from the cached context (a fork of the base in the app, `/clear` or a new `faber-cache open` in the terminal).
- When the same task goes on and the developer wants a fresh session, they run `faber-handoff`, start the new session from the base, and run `faber-continue`. The new session holds the project's files whole (it starts from the base), plus a short summary of where the task stands: the goal, the decisions, the state and the open steps, the way a developer moves a task on by updating its card and saying "continue from where we left off".
- The summary never copies the cached project files (master PRD, architecture, `CLAUDE.md`, `AGENTS.md`, the memory index); it only names them.
- **When to move on is the developer's call.** The tool shows the session's context size and gives no warning point and no promise of a saving. A task whose result depends on many small details (for example every line of a long document or many files read in full) should stay in its session: no summary, hand-off or `/compact`, can tell which detail matters (`NG-06`).
- The developer always knows where the summary is and when it goes away: `faber-continue` removes it once read, and an unused one is removed after 7 days.

### 2.3 How each surface moves on

| | Terminal (`faber-cache open`) | Desktop app (morning base) |
| :--- | :--- | :--- |
| Where the project context sits | In the system prompt (`--append-system-prompt-file`) | In the base's history (loaded with `Read`) |
| New session for the same task | `/clear` in the same session, or a new `faber-cache open` | The app's Fork action on the **base** (not on the long fork) |
| `/compact` | Keeps the project context: compaction keeps the system prompt, which Claude Code renders again from the same launch flags and the same packet file (reasoning from the snapshot documentation; `R-02`). A guided `/compact` is an acceptable alternative; `faber-handoff` gives a summary file and the leave-out rules | Loses it: the packet files are part of the summarized history, and the compacted session no longer starts from the warm base. Use `faber-handoff` |
| Context size shown | Status line (`R-01`) | Status band (feature 06 `FR-05.6`) |

---

## 3. Explicit Non-Goals

- **NG-01:** the tool never forks, clears, compacts or starts a session for the developer; the developer takes that step (feature 06 `NG-01`).
- **NG-02:** no automatic summary: the summary is written only when the developer runs `faber-handoff`.
- **NG-03:** headless runs (`faber-cache run`, MCP) get no hand-off; their tasks are short.
- **NG-04:** the product reads no Claude Code or app internal files to write a summary, and no message content at all (feature 05 `NG-06`, feature 06 `NG-04`); the summary comes from the model in the session. A session's size comes from documented outputs or, in the desktop app, from the last request's size feature 06 `FR-05.4` records.
- **NG-05:** the developer's settings files are not changed (feature 05 `NG-03`).
- **NG-06 (owner, 2026-12-18, `OQ-04`):** no claim that a hand-off saves money, and no warning point that tells the developer when to move on. Whether a hand-off costs less than staying depends on the task and on what the summary keeps; the hand-off is offered for keeping the project's files whole, not for its price.

---

## 4. Functional Requirements

### FR-01: Hand-off command
1. `faber-cache handoff --project <p>` prints the path of a new hand-off file under the cache home (`handoffs/<project key>/`, the file name holding the time) and the leave-out list: the files of the project's packet (feature 05 `FR-01`) and the files Claude Code loads into every session by itself (entry files with their imports, the memory index). It creates the folder, not the file.
2. Run in a recorded desktop base session with a packet (its `CLAUDE_CODE_SESSION_ID` is a morning base's, feature 06 `FR-03.5`), it exits with an error that the base needs no hand-off and creates nothing. A base with no packet (feature 06 `FR-06`, a long session kept warm) is a task session: the hand-off works there, and its next step names a fork of the project's newest current morning base on the same model (by start time; with several, the newest, named by its session title or start time); with no such base, it says to start one with `faber-cache-base` first.
3. `faber-cache handoff --latest --project <p>` prints the path of the project's newest hand-off file; `--id <name>` prints a given one. With none, it exits with an error that there is no hand-off for the project and prints no path.
4. **Clean-up of old hand-offs:** there is no daemon or timer (master PRD `NG-05`); the clean-up runs inside commands that already run. Each `faber-cache handoff` call (any option), each `faber-cache desktop-base` and each `faber-cache open` lists the cache home's `handoffs/` folder and removes hand-off files of any project older than 7 days (by the time in the file name). It only lists one folder, so it adds no noticeable time; a failure to remove is ignored and retried on the next call.
5. `--latest` and `--id` never remove the file they print (the 7-day clean-up of `FR-01.4` still runs). `faber-cache handoff --done <id or path> --project <p>` removes that one hand-off file of the project and no other named file (the 7-day clean-up still runs); a name that is not a hand-off of the project is refused.

### FR-02: `faber-handoff` skill
1. The skill runs `faber-cache handoff --project .`, writes the summary to the printed path with `Write`, and replies with where the summary is saved (the path), that `/faber-continue` in the new session reads it and then removes it, that an unused summary is removed after 7 days, and the next step for the surface it runs on, in one line: in the desktop app "fork the base (not this session), then run `/faber-continue` as its first message"; in the terminal "run `/clear`, then `/faber-continue`" (or the same in a new `faber-cache open`).
2. **The summary holds** the task's goal, the decisions made and why, the current state (what is done, what changed and where, the branch or PR), the open steps, and facts found that are in no file (commands that worked, causes ruled out). It aims at 2K to 3K tokens and at most about 4K.
3. **The summary leaves out** the content of every file on the leave-out list (for a FaberSEP project master PRD, architecture, `CLAUDE.md`, `AGENTS.md`, the memory index): the new session already holds them and reads them from cache. It may name such a file or a section of it. Other files are named by path, not pasted.
4. On an error from the command (for example in the base) the skill shows it and writes nothing.

### FR-03: `faber-continue` skill
1. Run as the first message of the new session, it runs `faber-cache handoff --latest --project .` (or `--id` when the developer names one), reads the file with `Read`, and says in one line which task it continues and the first open step.
4. Only after the `Read` succeeded it runs `faber-cache handoff --done <id> --project .`, so the used summary is gone and a later `--latest` cannot pick it again; the content is in the new session. If the read failed, the file stays.
2. With no hand-off for the project it says so and stops.
3. It sets the session's title to the task's short name from the summary followed by "(cont.)", through the app's session title tool in the desktop app (feature 06 `FR-07.4`); in the terminal it sets nothing.

### FR-04: Packaging
1. Both skills ship in the FaberSEP Cache Claude plugin (feature 06 `FR-01`), which Claude Code loads in the terminal as well as in the desktop app; the plugin's description and README say it serves both. The command is `faber-cache handoff` (not desktop-only).

### FR-05: Context size (the hand-off warning removed 2026-12-18)
1. ~~Warning threshold~~ `Removed` (`OQ-04`): no hand-off point and no warning; a `handoffWarnAt` setting has no effect.
2. A session's context is its last request's cache read, cache write and input together, as a documented output reports it.
3. **Desktop app:** the status band shows it (feature 06 `FR-05.6`).
4. **Terminal:** `faber-cache statusline` prints one line for Claude Code's `statusLine` setting: the context size (`context ~151K`). `faber-cache open` sets it for its own session only, through the per-run settings it already passes (feature 05 `FR-02.2`), and only when the developer has no status line of their own; otherwise it sets nothing and the docs show how to call `faber-cache statusline` from the developer's own status line script. When the status line input reports no usage it prints nothing. Built only if `R-01` confirms a documented status line field for the current context.
5. ~~Hand-off point~~ `Removed` (`OQ-04`).
6. ~~Price step cap~~ `Removed` (`OQ-04`). The Haiku 5.5 family stays in the price table for `stats` (feature 07 `FR-05`), at its base price (`OQ-03`).
7. **Where the inputs live:** desktop, the band reads the last request's size that feature 06 `FR-05.4` records; no hand-off point is stored. Terminal, `faber-cache statusline` keeps no file per session. Session files left under `statusline/` by earlier versions are removed by the 7-day clean-up of hand-off files (`FR-01.4`), which removes nothing else from `statusline/`.
8. ~~What the developer sees at the point~~ `Removed` (`OQ-04`): both surfaces show the context alone.
9. **Bad inputs:** a status line input with no session ID, or with an odd one, still prints the context; nothing stops the line or the band from drawing.

### FR-06: Docs
1. The README and the user guide say: a new task always moves on; the same task moves on with a hand-off when the developer wants a fresh session, so the project's files stay whole (the desktop `/compact` loses them, `R-03`); a task that depends on many small details stays in its session; what the summary holds and leaves out; and for each surface what `/compact` does (§2.3). They make no claim that a hand-off saves money and give no hand-off point (`NG-06`).

---

## 5. Primary User / Execution Flow

```mermaid
flowchart TD
    A["Working on one task; context size shown"] --> B{"Developer wants a fresh session?"}
    B -->|"No, or the task needs every detail"| A
    B -->|"Yes, new task"| N["Desktop: fork the base. Terminal: /clear"]
    B -->|"Yes, same task"| C["/faber-handoff: summary file, cached files left out"]
    C --> D{"Surface"}
    D -->|"Desktop"| E["Fork the base"]
    D -->|"Terminal"| F["/clear, or a new faber-cache open"]
    E --> G["/faber-continue reads the summary"]
    F --> G
    G --> A
```

---

## 6. Edge Cases & Failure Modes

| Condition | Expected System Response |
| :--- | :--- |
| **`faber-handoff` run in the desktop base** | Refused; nothing written (`FR-01.2`) |
| **`faber-continue` with no hand-off for the project** | Says so and stops (`FR-03.2`) |
| **Desktop: the developer forks the long fork instead of the base** | The new session still carries the long history; the skill's reply says to fork the base |
| **Terminal: the developer has their own status line** | `open` does not replace it; no warning unless the developer calls `faber-cache statusline` from it (`FR-05.4`) |
| **Terminal: packet file changed during the session** | After `/clear` or `/compact` the new prompt holds the new packet and is written once; the hand-off still applies |
| **Status line or band reports no usage** | No context part (`FR-05.4`, feature 06 `FR-05.6`) |
| **No or odd session ID in the status line input** | The context still prints (`FR-05.9`) |
| **`handoffWarnAt` set from an earlier version** | No effect (`FR-05.1`) |
| **A task that depends on many small details** | The docs say to keep its session: no summary, hand-off or `/compact` knows which detail matters (`NG-06`) |
| **Two tasks of one project hand off on the same day** | Each writes its own file; `faber-continue` takes the newest, `--id` picks another |
| **Hand-off files older than 7 days** | Removed by the next `handoff`, `desktop-base` or `open` call (`FR-01.4`) |
| **A hand-off is continued** | `faber-continue` removes it after reading it (`FR-03.4`); a hand-off never continued stays until the 7-day clean-up |
| **`faber-continue` cannot read the file** | The file stays; nothing is removed (`FR-03.4`) |
| **`/compact` in a desktop fork** | Not this tool's action; the docs explain it drops the packet files and the warm base (`R-03`), and that a hand-off keeps them |

---

## 7. Open Questions & Dependencies

| ID | Question / Dependency | Impact | Status |
| :--- | :--- | :--- | :--- |
| **R-01** | Does Claude Code's documented `statusLine` input report the current context (last request's usage) in an interactive terminal session? | `FR-05.4` | `Answered` (2026-12-12): yes; `context_window.current_usage` is the last request, its sum the context; zeros after `/compact` and absent after `/clear` until the next request ([research](../../research/2026-12-12-feature08-terminal-gates.md) §1) |
| **R-02** | In a `faber-cache open` session, does the first request after `/clear`, and after `/compact`, read the packet from cache? | §2.3, `FR-02.1` | `Answered` (2026-12-12): yes, both; the first request read what a new `open` session reads (matched control), and only the messages part was written again ([research](../../research/2026-12-12-feature08-terminal-gates.md) §2) |
| **R-03** | In a desktop fork, what does `/compact` keep of the base's `Read` results, and what does its first request write? | §2.3, docs | `Answered` (2026-12-18, [research](../../research/2026-12-18-desktop-guard-and-compact-gates.md)): the summary keeps none of the packet files' text and the model can no longer quote them; the first request after the compact reads only the app's head (19,614) and writes 37,394 (about half of a ~69K base), against about 1K for a new fork. A hand-off to a new fork keeps the packet files whole |
| **D-01** | Feature 06 band (`FR-05.6`) and plugin (`FR-01`) | `FR-04`, `FR-05.3` | Feature 06 change in the same PR |
| **OQ-01** | Is the hand-off the default path for a long session, over keeping it warm (feature 06 `FR-06`)? | §2.2, `FR-05` | `Closed` (owner, 2026-12-12): no default; both are the developer's choice (feature 06 `OQ-03`). Since 2026-12-18 there is no warning either (`OQ-04`) |
| **OQ-02** | Are hand-off files removed after 7 days, and who removes them? | `FR-01.4`, `FR-01.5`, `FR-02.1`, `FR-03.4` | `Closed` (owner, 2026-12-12): yes, after 7 days, and the developer is told where the summary is and when it goes. `faber-continue` removes it once read; the 7-day clean-up runs inside `handoff`, `desktop-base` and `open`, with no daemon |
| **OQ-03** | Does `stats` (feature 07) price Haiku 5.5 requests above 100K at the higher step price, or all at the base price? | `FR-05.6`, feature 07 `FR-05` | `Closed` (owner, 2026-12-17): base price; the step belongs to one model, and the stats are a general estimate |
| **OQ-04** | Does the hand-off stay a cost feature (a warning at a computed cheaper point, docs that promise a saving)? | §1, §2, `NG-06`, `FR-05`, `FR-06`, feature 06 `FR-05.6` | `Closed` (owner, 2026-12-18): no. Whether a hand-off costs less depends on the task and on what the summary keeps, so no saving is claimed; the point (about 135K for a 70K start) came too early to follow. The hand-off is kept for moving a task on with the project's files whole; the warning, the point and the cost claims are removed |

---

## 8. What is measured to prove it

1. `R-02` and `R-03` on the cheapest model, recorded under `docs/research/` and in the findings ledger.
2. One hand-off per surface (manual check): the summary is under about 4K tokens, names but does not copy the leave-out files, and the new session's first request reads the cached context (desktop: the whole base; terminal: the packet, against a control).

---

## 9. Review & Approval Record

> One row per event, appended at the end, never rewritten. **Kind:** `discussion`, `waiver` or `approval`. Rules: `rules/documentation-rules.md` §6.

| Date | Kind | Scope | Author model | Reviewer model | Outcome | Ledger |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 2026-12-12 | discussion | whole spec | claude-opus-5-5 | gpt-6.2-sol | budget | private |
| 2026-12-12 | discussion | whole spec | claude-opus-5-5 | gemini-4-neon-medium | done | private |
| 2026-12-12 | waiver | §2.2, FR-01.4, FR-01.5, FR-02.1, FR-03.4, §6 clean-up rows, OQ-01, OQ-02, AC-05, AC-18 to AC-21: edits made after the two reviews | — | — | owner: written from the owner's own answers; no further review round needed | private |
| 2026-12-12 | approval | whole spec (`v0.6` build), with feature 06 `FR-05.6`, `AC-57` to `AC-59`, `AC-65`, `AC-66` | — | — | approved by the owner; `R-03` stays open and the README marks the desktop `/compact` row as not yet measured | private |
| 2026-12-17 | discussion | FR-01.5, FR-05.1, FR-05.4 to FR-05.9, FR-06.1, §1, §2.2, §2.3, §4, §6, OQ-03, AC-07, AC-08, AC-16, AC-22 to AC-47; feature 06 §2.2, FR-05.6, §4, §6, AC-57, AC-58, AC-65 | claude-opus-5-5 | gpt-6.3-astra (high) | stalemate | private |
| 2026-12-17 | waiver | OQ-03, FR-05.6 (`stats` at base price; price step generic per family): the item left with the owner by the 2026-12-17 discussion | — | — | owner: answered OQ-03 (base price; model-specific, general estimate) | private |
| 2026-12-17 | approval | FR-01.5, FR-05.1, FR-05.4 to FR-05.9, FR-06.1, §1, §2.2, §2.3, §4, §6, OQ-03, AC-07, AC-08, AC-16, AC-22 to AC-47 (`v0.11` build, with feature 06) | — | — | approved by the owner | private |
| 2026-12-18 | waiver | Purpose, §1, §2.1, §2.2, §2.3, NG-06, FR-05.1 to FR-05.9, FR-06.1, §5, §6, R-03, OQ-01, OQ-04, AC-07, AC-08, AC-16, AC-22 to AC-27, AC-29 to AC-48 (hand-off reframed, point and warning removed) | — | — | owner: waived the discussion for this change | private |
| 2026-12-18 | approval | Purpose, §1, §2.1, §2.2, §2.3, NG-06, FR-05.1 to FR-05.9, FR-06.1, §5, §6, R-03, OQ-01, OQ-04, AC-07, AC-08, AC-16, AC-22 to AC-27, AC-29 to AC-48 | — | — | approved by the owner | private |
