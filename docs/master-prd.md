---
id: project.faber-cache.master-prd
type: master_prd
status: draft
last_updated: 2026-11-28
---

# FaberSEP Cache (`@fabersep/cache`) — Master Product Requirements Document (PRD)

> **Purpose:** the vision, users, capabilities, workflows, boundaries and success measures of FaberSEP Cache. **What** and **why**; how it is built goes in `docs/architecture.md` ([architecture.md](architecture.md)). Facts this rests on: [research/2026-11-28-engine-cache-facts.md](research/2026-11-28-engine-cache-facts.md). Design review with a second model: [design-review.md](design-review.md).

---

## 1. Executive Summary & Vision

### 1.1 What is FaberSEP Cache?
A local CLI (`faber-cache`), a small library and a stdio MCP server that keep the **stable start of an agent's context** warm in each AI engine's prompt cache and start every new task from it. The stable start is what is the same for many sessions while its files do not change: the memory index, the rules, and the project's documents (master PRD, architecture). FaberSEP Cache sends it once into a **base session**, warms it when the engine needs that, and starts each task, test, review round or interactive session as a fork of that base, so each one reads the stable part from cache instead of paying for it again.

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
- **Thin and local:** no server, no database, no API key, no timers that keep a cache warm by pinging. Files in a cache folder and the engines' own CLIs.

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
| **Developer with many agents** | Claude Code Desktop and terminal, Antigravity, a server running tasks | Start sessions and tasks cheaply, see what the cache saved | `faber-cache warm`, `open`, `stats` |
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

### Journey 3: An interactive session from a warm base
1. **Trigger:** the developer wants a normal, interactive session that starts from the project's warm base.
2. **Execution:** `faber-cache open --project .` launches (or prints, for a terminal panel) a Claude Code session that resumes the warm base as a new session in the project folder. Engines without a fork have no interactive equivalent in v0.1.
3. **Outcome:** the session's first request reads the stable part from cache. A session the app starts by itself (a new Claude Desktop chat) is not covered: its start is the app's, not this tool's.

### Journey 4: Failure and recovery
1. **Expired or changed base:** a base not read within its lifetime, or one whose files changed, is rebuilt on the next call (one write), never kept alive by pings.
2. **Engine without fork (agy):** the run falls back to "same prefix every run" and says so in its record.
3. **Broken prefix:** a run that reads less than the bar is flagged with its read share, and `faber-cache doctor` names the likely cause (changed settings, tools, folder, engine version).

---

## 5. Capability Overview

| Capability | Status | Feature Spec | Summary |
| :--- | :--- | :--- | :--- |
| **Shared base sessions** | `Planned` | [01-shared-base-sessions](features/01-shared-base-sessions/prd.md) | Base key, modes and profiles, warm-up where needed, registry and locks, headless runs and parallel fan-out, interactive open, per-engine adapters (Claude first, Codex, agy prefix mode), MCP tools, run records, stats and doctor |
| **Packet builder** | `Planned` (later feature) | — | Build the stable part from memory, spec and atlas outputs in a fixed order; until then the packet is a list of files from config |
| **Benchmark card** | `Planned` (later feature) | — | An anonymized savings card, like `@fabersep/memory`'s stats (`doctor` itself is in feature 01) |

---

## 6. Constraints & Operating Boundaries

- **Runtime:** Node (same line as the other FaberSEP packages), macOS and Linux. Drives the engine CLIs as child processes; needs no engine SDK.
- **Accounts and money:** uses the developer's existing CLI logins and plans; needs no API key and starts no paid service. A cache write costs more than a normal input token (2x for a 1-hour Claude entry), so a base is built only when the expected uses reach the mode's break-even count.
- **Privacy:** local only, no telemetry. Base sessions are normal engine sessions on the developer's machine. The packet must hold no secrets; the hygiene scan of `@fabersep/memory` is reused on packet files.
- **Per host, per account:** the engines' caches are per account, but sessions to fork live on the host that made them; the registry is host-local.
- **Packaging:** npm package `@fabersep/cache`, CLI `faber-cache`, stdio MCP server `faber-cache mcp`; GitHub `fabersep/cache`.

---

## 7. Explicit Non-Goals

- **NG-01 (No change to sessions an app starts by itself):** a new Claude Desktop chat, an IDE chat or an Antigravity window builds its own start. An MCP server cannot change a host's system prompt or first message, so FaberSEP Cache does not try; it covers sessions it starts or launches.
- **NG-02 (No keep-alive pings):** no timer re-reads a base to keep it warm. A scheduled warm-up, if ever wanted, is a job of the caller's own automation system with its own on/off switch, not a daemon here.
- **NG-03 (No cross-engine cache):** one engine's cache is never shared with another. What is shared is the base definition, the packet and the records.
- **NG-04 (No packet content of its own):** memory, rules and project documents come from their owners (`@fabersep/memory`, the project's docs, `@fabersep/spec`, `@fabersep/atlas`); this tool orders and sends them.
- **NG-05 (No database or server):** JSON files and file locks in a cache folder.
- **NG-06 (Host only, per host):** v0.1 runs on the host, not inside containers; registry, records and stats are per host (a laptop and a server each keep their own).

---

## 8. Success Metrics & Quality Signals

| Metric ID | Objective | Target / Signal | Measurement Method |
| :--- | :--- | :--- | :--- |
| **KPI-01** | Forks read the stable part from cache | At least 90% of the base's tokens read from cache on every fork within the lifetime | Per-run record (engine usage) |
| **KPI-02** | Saving grows with the number of tasks | For N tasks on one base in one hour, the stable part costs `base write + warm-up (when the mode needs one) + N × fork read` instead of `N ×` sending it fresh; `stats` reports both, and no base is built below the mode's break-even count | Records + engine price table |
| **KPI-03** | No silent breakage | 100% of runs under the bar are flagged in their record and in `stats` | Records |
| **KPI-04** | Small overhead | A fork adds at most about 1K tokens of its own beyond the task (measured 700 on Claude Code) | Records |

---

## 9. Context Gaps, Assumptions & Open Questions

- **GAP-01:** why a Claude Code base's own first request is not fully reused is unknown: forks of a base read 70% in default-prompt mode (98% from a warmed fork) and 95.2% in fixed-prompt mode (100% from a fork). The warm-up fork works around it where it pays; recheck on each Claude Code version.
- **GAP-02:** interactive `claude --resume <id> --fork-session` was not measured yet (only `-p`); assumed to behave the same because the system prompt snapshot is replayed on resume.
- **GAP-03:** Codex CLI was not installed on the test machine; its fork flags for non-interactive runs and its cache read in usage output are unverified.
- **GAP-04:** agy has no fork; its saving rests on Gemini's implicit prefix cache, whose minimum size and lifetime differ by model and are not documented the same way everywhere.
- **GAP-05:** whether Claude Code subagents of one definition share a cached prefix is unmeasured; it decides whether parallel subagents can use a base without the CLI.
- **ASSUMPTION-01:** existing in-house fork scripts keep running until this package can replace them; their callers are specified in their own repositories, not here.
