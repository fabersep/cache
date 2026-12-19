---
id: project.faber-cache.master-prd
type: master_prd
status: draft
last_updated: 2026-12-18
---

# FaberSEP Cache (`@fabersep/cache`) — Master Product Requirements Document (PRD)

> **Purpose:** the vision, users, capabilities, workflows, boundaries and success measures of FaberSEP Cache. **What** and **why**; how it is built goes in [architecture.md](architecture.md). Facts this rests on: [research/2026-11-28-engine-cache-facts.md](research/2026-11-28-engine-cache-facts.md). Design review with a second model: [design-review.md](design-review.md).

---

## 1. Executive Summary & Vision

### 1.1 What is FaberSEP Cache?
A local CLI (`faber-cache`), a small library and a stdio MCP server that keep the **stable start of an agent's context** warm in each AI engine's prompt cache and start every new task from it. The stable start is what is the same for many sessions while its files do not change: the memory index, the rules, and the project's documents (master PRD, architecture). FaberSEP Cache renders it into a byte-stable **packet** and puts it where the engine can reuse it, so each later session, task, test or review round reads the stable part from cache instead of paying for it again. On Claude Code that place depends on the surface (measured 2026-12-09, [research/README.md](research/README.md)):
- **Terminal:** `faber-cache open` forks one managed **base session** per key (`--resume <base> --fork-session`), so each interactive session reads the base from cache; a background watcher keeps the base warm with a short headless resume until an end time (feature 11).
- **Runners:** `faber-cache run` forks one base per key in default-prompt mode (the fork route below), so every headless task reads the packet and Claude Code's own session start from cache (feature 05 `FR-11`). With `--route system-prompt`, or when the per-machine-sections setting is off, the packet is added to the system prompt of each headless session instead, and parallel tasks get one small warm-up request first.
- **Desktop app:** the app accepts no addition to its system prompt, so a morning **base session** loads the packet through a skill and each task is started with the app's own Fork action, which reads the whole base from cache. The base can keep itself warm until a time the developer chooses.
- **Fork route (feature 01):** a base session forked headlessly; the default of `run` since feature 05 `FR-11`.

It is the warm-start layer of the FaberSEP context stack: `@fabersep/memory` (what the agent remembers) → `@fabersep/spec` (what is being built) → `@fabersep/atlas` (where it is in the code) → **`@fabersep/cache` (paying for all of that once an hour, not once a session)**.

Archetype: CLI + library + MCP server, Node, local only, driving the engines' own CLIs (Claude Code, Codex CLI, Antigravity `agy`) under the developer's existing logins.

### 1.2 Core Value Proposition
- **For developers who run many agents:** ten board cards, five parallel tests or six discussion rounds in one hour pay for the 20–40K-token start about once, not ten times. The more tasks share a base, the larger the saving.
- **For tools that start agents (runners, skills, test harnesses):** one call (`faber-cache run`, or the MCP tool) instead of each tool rebuilding its own fork chain, lock and registry.
- **Key differentiator:** engines cache by exact prefix, not by session. Making many sessions share one prefix by hand is fragile: a changed folder, tool list, date or hook breaks it silently. FaberSEP Cache owns the key, the warm-up where needed, the lock and the measurement, per engine, and shows the cache read of every run so a broken prefix is seen at once.

---

## 2. Problem Statement & Value Pillars

### 2.1 The Core Problem
Every new agent session pays again for the same start. In a typical setup with memory, rules and MCP servers, a Claude Code session's first request is about 53K tokens, and much of it (memory, rules, project docs) is the same in every session of a project. The engines do cache identical prefixes, but only when the prefix is byte-identical and was written within the cache's lifetime. Today:
- Each session builds its own start, so the shared part is written again whenever anything before it differs.
- An earlier private prototype proved the fork chain works (forks read 94.9–97.6% of a base from cache), but only for headless Claude calls with a fixed system prompt, only inside one repository, and nothing called it by default.
- A measurement on 2026-11-28 showed a trap: a base's own first request is never fully reused; only forks of a warmed fork are (70% vs 98% read). Each tool would have to learn this alone.
- Antigravity has no fork at all, and Codex has a fork command but no shared tooling around it.

### 2.2 Core Value Pillars
- **Pay once per lifetime:** the stable part is written once per cache lifetime (1 hour on Claude Code) per project, tool profile and engine, and read by every task after it.
- **One contract, many engines:** the same base definition and the same commands for Claude Code, Codex and Antigravity; each engine gets the best mechanism it has (a real fork, or the same prefix every run).
- **Measured, not assumed:** every run records its cache write and read; a run that reads less than the bar is flagged, and its cause is shown.
- **Thin and local:** no server, no database, no API key, no always-on service. Files in a cache folder and the engines' own CLIs. Keep-warm runs only as a job the developer starts inside a desktop base session (feature 06), or as a terminal watcher started by `faber-cache open` or `keep-warm` (feature 11), each with an end time.

---

## 3. Target Audience & Ecosystem

```mermaid
flowchart LR
    Dev["Developer"] --> CLI["faber-cache CLI"]
    Tools["Runner, skills (discuss), test harness, board"] --> CLI
    Agent["Agent in a session (Claude, agy, Codex)"] --> MCP["faber-cache MCP server"]
    CLI --> Core["Base registry + locks + records"]
    MCP --> Core
    Core --> Claude["claude (resume + fork)"]
    Core --> Codex["codex (fork)"]
    Core --> Agy["agy (same prefix each run)"]
    Packet["Packet: memory, rules, project docs"] --> Core
```

| Persona / Role | Context | Primary Goal | Key Touchpoints |
| :--- | :--- | :--- | :--- |
| **Developer with many agents** | Claude Code Desktop and terminal, Antigravity, a server running tasks | Start sessions and tasks cheaply, see what the cache saved | `faber-cache open`, `status`, `stats`; in the desktop app the `faber-cache-base` skill and status line |
| **Orchestrating tool** | A board runner, a multi-round discussion skill, a test harness that starts several runs at once | Fan out many tasks on one base without managing forks | `faber-cache run`, the library API |
| **AI agent in a session** | An interactive Claude, agy or Codex session | Hand a sub-task to a cheap, warm worker and get the answer back | MCP tools `cache_run`, `cache_status` |
| **Maintainer** | FaberSEP contributor | Add an engine adapter, keep measurements honest | adapter contract, records, tests |

---

## 4. Core User Journeys

### Journey 1: Setup & First Value
1. **Install:** `npm i -g @fabersep/cache` (or `npx`), next to the engines' CLIs already logged in.
2. **Initialize:** `faber-cache init` finds the installed engines and their versions, and writes a small config naming the packet source per project (by default the project's entry file, master PRD and architecture, plus the memory index).
3. **First value:** `faber-cache warm --project .`, then `faber-cache run --project . "task A"` and `"task B"` within the hour: both runs' records show at least 90% of the stable part read from cache, and `faber-cache stats` shows the tokens saved.

### Journey 2: Many tasks in an hour (Core Loop)
1. **Trigger:** a runner takes five cards of one project, a skill starts its discussion rounds, or a test harness starts several tests at once.
2. **Execution:** the first call builds the base (and warms it when the mode needs it) under a lock; the others wait for the warm base, then fork it in parallel. Each fork adds only its own task.
3. **Outcome:** each task's answer, plus a record per run (engine, model, base, cache write, cache read, read share).

### Journey 3: Interactive sessions in the terminal and the desktop app
1. **Terminal:** `faber-cache open --project .` starts a normal interactive Claude Code session as a fork of the project's terminal base, which carries the packet in its system prompt with the packet's own auto-loaded files left out (an alias can make it the developer's `claude`). The first open builds the base; every later one forks it, and a watcher keeps it warm until an end time. Details: [feature 11](features/11-terminal-base-route/prd.md); the packet: [feature 05](features/05-claude-usage/prd.md).
2. **Desktop app, morning:** in a new session the developer runs the `faber-cache-base` skill of the desktop plugin. The session loads the packet and becomes the project's base; the skill keeps it warm for a default span (4 hours) unless the developer gives an end time (for example `faber-cache-base 18:00`) or `no`.
3. **Desktop app, each task:** the developer forks the base with the app's Fork action. A fork reads the whole base from cache and writes only its own part, and any fork inside the hour also keeps the base warm. A new session opened without Fork does not start from the base: it reads only the app's shared head, not the packet. Details: [feature 06](features/06-claude-desktop-base/prd.md).
4. **Outcome:** `faber-cache status` and the desktop status line show the packet, the recorded runs and pings, "likely warm until" (not confirmed) and the cost. Engines without a fork or a system-prompt addition have no interactive equivalent yet.

### Journey 4: Failure and recovery
1. **Expired or changed base:** a base or packet not read within its lifetime, or one whose files changed, is written again on the next use (one write). The exceptions are a desktop base whose developer turned keep-warm on (feature 06), a terminal base kept warm by its watcher, and a terminal base of the previous packet the developer chooses to keep with `--confirm` (feature 11).
2. **Engine without fork (agy):** the run falls back to "same prefix every run" and says so in its record.
3. **Broken prefix:** a run that reads less than the bar is flagged with its read share, and `faber-cache doctor` names the likely cause (changed settings, tools, folder, engine version).

---

## 5. Capability Overview

| Capability | Status | Feature Spec | Summary |
| :--- | :--- | :--- | :--- |
| **Shared base sessions** | `In progress` (v0.1: Claude Code) | [01-shared-base-sessions](features/01-shared-base-sessions/prd.md) | Base key, modes and profiles, warm-up where needed, registry and locks, headless runs and parallel fan-out, interactive open, per-engine adapters (Claude first, Codex, agy prefix mode), MCP tools, run records, stats and doctor |
| **Claude Code usage and integration** | `Draft` (v0.5) | [05-claude-usage](features/05-claude-usage/prd.md) | Terminal and runner side on Claude Code: packet in the system prompt for `run` and `open`, warm-up before a parallel fan-out, packet stability and churn warning, `status`, fork mode in `context` |
| **Desktop base plugin** | `Draft` (v0.5) | [06-claude-desktop-base](features/06-claude-desktop-base/prd.md) | A separate Claude plugin for the desktop app: `faber-cache-base` skill for a morning base, keep-warm on by default for a set span or until a chosen time, a status band for the base and its forks; calls the same `faber-cache` commands |
| **Terminal base route and keep-warm** | `In review` (v0.8, built) | [11-terminal-base-route](features/11-terminal-base-route/prd.md) | `faber-cache open` forks one managed base per key instead of a fresh session (less than half the write per open), and one terminal watcher per key keeps the base warm with a headless resume until an end time; `run` forks its own headless base (feature 05 `FR-11`) |
| **Packet files** | `Draft` (v0.7) | [10-packet-files](features/10-packet-files/prd.md) | `faber-cache packet` lists, adds and removes the project's packet files with an immediate size and secret check, one list per project across git worktrees, and a file counts as loaded by the app only when the app loads it at session start |
| **Packet builder** | `Planned` (later feature) | — | Build the stable part from memory, spec and atlas outputs in a fixed order; until then the packet is a list of files from config |
| **Usage stats and share card** | `In review` (v0.6, built) | [07-usage-stats-card](features/07-usage-stats-card/prd.md) | Desktop activity history and fork usage, daily and weekly summaries (`stats --today`, `--week`), conservative saving with list-price dollars, and an anonymous share card (`stats --card`) a user may copy and send anywhere; nothing is sent |
| **Session hand-off** | `Draft` (v0.6; reframed and built 2026-12-18) | [08-session-handoff](features/08-session-handoff/prd.md) | `faber-handoff` / `faber-continue` skills that move one task to a new session with the project's files whole: the summary leaves the cached files out and the new session holds them from the base, where the desktop `/compact` loses them; the context size is shown, and when to move on is the developer's call (no hand-off point, no saving claimed); terminal and desktop app |
| **Cache health and failure reporting** | `Draft` (v0.6) | [09-cache-health-and-reporting](features/09-cache-health-and-reporting/prd.md) | Notices a cache believed warm that has dropped or broken, warns on the terminal and in the desktop band, and sends details to the maintainers only with one command and the developer's consent; Windows in the automated tests |
| **Update command and notice** | `Approved` (v0.13, not built) | [13-update](features/13-update/prd.md) | `faber-cache update` updates the npm package and the desktop plugin in one command (`--check` only reports); a once-a-day read of the npm registry shows a one-line notice on the terminal and in the desktop band, with an opt-out |

---

## 6. Constraints & Operating Boundaries

- **Runtime:** Node (same line as the other FaberSEP packages), macOS and Linux. Drives the engine CLIs as child processes; needs no engine SDK. The desktop plugin (feature 06) follows the Claude desktop app, which runs on macOS and Windows: macOS first, Windows open.
- **Accounts and money:** uses the developer's existing CLI logins and plans; needs no API key and starts no paid service. A cache write costs more than a normal input token (2x for a 1-hour Claude entry), so a base is built only when the expected uses reach the mode's break-even count.
- **Privacy:** local only, no telemetry. The one network request of its own is the update check (feature 13): at most once a day an anonymous read of the package's public npm registry entry, sending no project, user or usage data, turned off with `FABER_CACHE_NO_UPDATE_CHECK=1` or `updateCheck: false`. Base sessions are normal engine sessions on the developer's machine. The packet must hold no secrets; the hygiene scan of `@fabersep/memory` is reused on packet files.
- **Per host, per account:** the engines' caches are per account, but sessions to fork live on the host that made them; the registry is host-local.
- **Packaging:** npm package `@fabersep/cache`, CLI `faber-cache`, stdio MCP server `faber-cache mcp`; GitHub `fabersep/cache`.

---

## 7. Explicit Non-Goals

- **NG-01 (removed 2026-12-10):** was "no change to sessions an app starts by itself". The owner removed it: the desktop app is covered through a base the developer starts with a skill and forks by hand (feature 06). It still holds that this tool never changes a host's system prompt and never starts or forks a desktop session from outside the app.
- **NG-02 (removed 2026-12-10):** was "no keep-alive pings". The owner removed it: a desktop base may ping itself until a stop time the developer chose (feature 06). A terminal base may be kept warm by a detached watcher that `faber-cache open` or `keep-warm` starts, with an end time (feature 11, owner 2026-12-14). There is still no always-on service, login item or system service, and the fork route of feature 01 still sends no pings.
- **NG-03 (No cross-engine cache):** one engine's cache is never shared with another. What is shared is the base definition, the packet and the records.
- **NG-04 (No packet content of its own):** memory, rules and project documents come from their owners (`@fabersep/memory`, the project's docs, `@fabersep/spec`, `@fabersep/atlas`); this tool orders and sends them.
- **NG-05 (No database or server):** JSON files and file locks in a cache folder.
- **NG-06 (Host only, per host):** v0.1 runs on the host, not inside containers; registry, records and stats are per host (a laptop and a server each keep their own).

---

## 8. Success Metrics & Quality Signals

| Metric ID | Objective | Target / Signal | Measurement Method |
| :--- | :--- | :--- | :--- |
| **KPI-01** | Forks read the stable part from cache | Fork route (feature 01) only: at least 90% of the base's tokens read from cache on every fork within the lifetime. The system-prompt route and the desktop base are proven by their release gates (feature 05 §8, feature 06), not per run, since their counters cannot tell the packet from the engine's shared head | Per-run record (engine usage); release-gate measurements |
| **KPI-02** | Saving grows with the number of tasks | For N tasks on one base in one hour, the stable part costs `base write + warm-up (when the mode needs one) + N × fork read` instead of `N ×` sending it fresh; `stats` reports both, and no base is built below the mode's break-even count | Records + engine price table |
| **KPI-03** | No silent breakage | Fork route: 100% of runs under the bar are flagged in their record and in `stats`. System-prompt route: every run shows its raw numbers, and the first run of a new key is marked with the changed key part | Records |
| **KPI-04** | Small overhead | A fork adds at most about 1K tokens of its own beyond the task (measured 700 on Claude Code) | Records |

---

## 9. Context Gaps, Assumptions & Open Questions

- **GAP-01:** why a Claude Code base's own first request is not fully reused is unknown: forks of a base read 70% in default-prompt mode (98% from a warmed fork) and 95.2% in fixed-prompt mode (100% from a fork). The warm-up fork works around it where it pays; recheck on each Claude Code version.
- **GAP-02:** interactive `claude --resume <id> --fork-session` was not measured yet (only `-p`); assumed to behave the same because the system prompt snapshot is replayed on resume.
- **GAP-03:** Codex CLI was not installed on the test machine; its fork flags for non-interactive runs and its cache read in usage output are unverified.
- **GAP-04:** agy has no fork; its saving rests on Gemini's implicit prefix cache, whose minimum size and lifetime differ by model and are not documented the same way everywhere.
- **GAP-05:** whether Claude Code subagents of one definition share a cached prefix is unmeasured; it decides whether parallel subagents can use a base without the CLI.
- **ASSUMPTION-01:** existing in-house fork scripts keep running until this package can replace them; their callers are specified in their own repositories, not here.
