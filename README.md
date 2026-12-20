# FaberSEP Cache

[![npm](https://img.shields.io/npm/v/@fabersep/cache.svg)](https://www.npmjs.com/package/@fabersep/cache)
[![tests](https://github.com/fabersep/cache/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/fabersep/cache/actions/workflows/test.yml)
[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](LICENSE)

**Start each Claude Code task with the project context you already loaded.** Build one base session, then fork it for each task. In a one-day benchmark, warm forks cut median first-request input cost by **88% in the terminal and 90% on desktop** compared with a modeled fresh start with the same context.

<p align="center">
  <img src="docs/assets/how-a-fork-starts.svg" alt="Animation: a base made of the app's head, CLAUDE.md, AGENTS.md, memory and the project packet is copied into three forks; each fork reads the base from cache and writes only its own task." width="820">
</p>

## Why it exists

If many tasks need the same design notes, loading them after a different opening message each time can make Claude Code write them to cache repeatedly. Keeping one conversation open instead makes every request carry a growing history.

FaberSEP Cache loads those documents before the tasks diverge. Each fork starts with the same prefix, so Claude Code can read it from cache while it is warm. [How it works](docs/how-it-works.md)

## Is this for your project?

Do you ask Claude Code to read the same architecture, requirements, engineering guidelines or domain guide across several tasks? Load those documents once and fork the base for each task.

If your project only has a short `CLAUDE.md` and little repeated reading, there may be little to save from a base — though `faber-cache context` ([below](#load-less-into-every-session)) can still trim what loads into every session. FaberSEP Spec, FaberSEP Memory and a prescribed folder layout are completely optional: any plain Markdown or text documentation you already keep in your repository works.

## What it saves

<p align="center">
  <img src="docs/assets/savings-one-developer.svg" alt="One developer's day of session starts with a base, against fresh sessions: 2 sessions -16%, 3 sessions 15%, 5 sessions 54%, 10 sessions 77%, 20 sessions 83%, 30 sessions 85%; limit 89%." width="820">
</p>

On 17 December 2026, we forked one project's base five times in the terminal and five times in the desktop app. Every fork read nearly the entire base from cache. The bases held roughly 40K to 68K tokens with a one-hour cache. We priced the recorded usage at Claude Opus 5.5 list prices and modeled fresh sessions with the same context.

| Per session start (median) | Terminal | Desktop |
| :--- | ---: | ---: |
| Fresh session → fork of the base, setup excluded | $0.38 → **$0.04** | $0.35 → **$0.04** |
| Base pays for itself | 2nd fork | 2nd fork |

Only the start gets cheaper; the work inside a session costs the same either way. The chart above models a single desktop base across eight hours. With only two starts, keep-warm can cost more than it saves.

[Method and comparisons](docs/benchmark.md#working-day-2026-12-17) · [Team projections](docs/savings.md#team-projections)

[Every benchmark and how it was run](docs/benchmark.md) · [Where the saving comes from](docs/savings.md)

## Get started

You need Node.js 20+ and Claude Code, logged in. This workflow targets a **one-hour prompt cache**. Check the cache lifetime (TTL) under `/usage` → **Session** → **Prompt cache (main)** after the first response. API billing and usage credits can default to five minutes. In that case disable keep-warm with `faber-cache open --keep-warm off` or `/faber-cache-base no`. A ping after 50 minutes would arrive too late. [Cache lifetimes](docs/guide.md#cache-lifetime)

```bash
npm install -g @fabersep/cache
claude plugin marketplace add fabersep/cache
claude plugin install faber-cache-desktop@fabersep-cache
```

Restart the Claude desktop app after installing the plugin. Cache needs no separate account, API key or server. Claude Code sends the selected documents to your configured provider. [Trust, privacy and cost](docs/trust-privacy-cost.md) lists what each part sends, changes and costs.

## What goes into the cache?

A **packet** is simply the ordered list of shared project documents loaded into your base session. By default, FaberSEP Cache checks for these optional files — none of them are required:

```text
your-project/
├── CLAUDE.md              # assumed loaded by the desktop app
├── AGENTS.md              # assumed loaded by the desktop app (depends on your settings or @import)
└── docs/
    ├── master-prd.md      # default shared document
    └── architecture.md    # default shared document
```

If you use FaberSEP Memory, its global memory index (`~/.config/faber-memory/state/MEMORY.md`) and any project files `@import`ed from `CLAUDE.md` or `AGENTS.md` are also included automatically. Default docs (`docs/master-prd.md`, `docs/architecture.md`) need **no** link or `@import` in `CLAUDE.md`. An ordinary Markdown link like `[Design](docs/system-design.md)` is **not** an `@import` — it is discovered as an optional candidate instead.

- **Desktop vs. terminal:** The desktop app already loads entry files, their `@import`s and the memory index on its own, so the desktop base omits them and needs **at least one extra shared document** (otherwise it refuses to start). In the terminal, `faber-cache open` sends the full packet in the system prompt and excludes auto-loaded files for that session, so even a memory-only or `CLAUDE.md`-only packet can run there.

**Check your project first**

Run `faber-cache init` from your project folder. It shows what is assumed loaded by the desktop app, which shared documents are selected (with approximate token counts), and any other local Markdown/text docs it found:

```bash
cd your-project
faber-cache init
```

- If your project has `docs/architecture.md` or `docs/master-prd.md`, `init` prints `Desktop base: Ready`.
- If `init` finds only `MEMORY.md` or `CLAUDE.md`, it prints `Desktop base: Needs a shared document` and lists any other project docs it discovered. In an interactive terminal you can toggle candidates with **Space** and confirm with **Enter**; in any shell you can add existing differently named files directly:

```bash
faber-cache packet add docs/system-design.md docs/business-rules.md
faber-cache status
```

You can also edit the project's `packet` entry directly in `~/.faber/cache/config.json` (preserving any other files you need for that folder):

```json
{ "packet": ["CLAUDE.md", "docs/system-design.md", "docs/business-rules.md"] }
```

Keep task-specific files in one fork rather than the shared packet. [Choose what goes into the packet](docs/guide.md#choose-what-goes-into-the-packet) · [Desktop guide](docs/guide.md#claude-desktop-app-code-tab)

## How to use it

<p align="center">
  <img src="docs/assets/usage-steps.svg" alt="Desktop app: 1, once in the morning, /faber-cache-base 18:00; 2, every task, Fork the base; 3, any time, faber-cache stats --today. Terminal: 1, every task, faber-cache open; 2, keep-warm targets a one-hour cache; 3, faber-cache stats --today." width="820">
</p>

**Desktop app**

1. Open a new session in your project and run `/faber-cache-base 18:00`.
2. For every task, use the app's **Fork** action on that base session. Keep forks on the base's model.
3. When a long task needs a fresh session, hand it off to a new fork instead of compacting ([below](#long-tasks-hand-off-dont-compact)).

**Terminal**

1. Run `faber-cache open` in your project for every task.

With a one-hour cache, keep-warm helps the base survive breaks (4 hours by default, or until the time you give). [Desktop guide](docs/guide.md#claude-desktop-app-code-tab) · [Terminal guide](docs/guide.md#terminal)

| You want to | Run |
| :--- | :--- |
| Check selected shared docs and desktop readiness | `faber-cache init` or `faber-cache status` |
| Add existing project docs to the packet | `faber-cache packet add <file>` |
| Count terminal opens and see estimated desktop and headless savings | `faber-cache stats --today`, `--week` |
| Find out why a session read less than expected | `faber-cache doctor` |
| Report a problem (redacted, asks first) | `faber-cache report` |

## Load less into every session

Even if your project has no shared docs for a base, `faber-cache context` helps every Claude Code session start smaller. Before your first message, Claude Code loads its settings, built-in tools, MCP servers and tools, plugins, skills, agents and memory files. For example, the desktop-only `Artifact` tool alone is about 12K tokens in every session.

```bash
faber-cache context --list   # inspect sizes only (read-only, no model call)
faber-cache context          # interactive: toggle items, review the exact diff, confirm to save
```

- **Inspect and toggle (saved only after you confirm, with a backup):** settings (`excludeDynamicSystemPromptSections`, fork mode), built-in tools (including desktop-only `Artifact`), MCP servers and individual MCP tools, and plugins.
- **Inspect for size only:** skills, agents and memory files are listed with their token sizes and are not modified.

A smaller start is cheaper in every session, and it makes your base smaller too. [More on `context`](docs/guide.md#5-see-and-trim-what-loads-into-every-session)

## Long tasks: hand off, don't compact

<p align="center">
  <img src="docs/assets/handoff-vs-compact.svg" alt="A fork at about 180K tokens. After /compact the session keeps only the app's head and a summary written to cache again; the project files are lost. After /faber-handoff, a new fork of the base and /faber-continue, the session reads the app's head and the project files from cache and writes only about 3K." width="820">
</p>

A long task fills its fork, and sooner or later you want a fresh session for it. Claude Code's `/compact` summarizes the whole history, and in a desktop fork that history holds the project files the base loaded: after `/compact` the model can no longer quote your master PRD or architecture (measured). A hand-off keeps them whole:

1. When you want a fresh session for the same task, run `/faber-handoff`. It writes a short summary of where the task stands (goal, decisions, state, open steps) and leaves the project files out.
2. Fork the base again (in the terminal: `/clear`) and run `/faber-continue` as the first message.

The new session starts from the base, so it holds the project files whole, and goes on from the summary. When to move on is your call: the status band shows the context size and gives no deadline. A task that depends on many small details (every line of a long document, many files read in full) should stay in its session: no summary, hand-off or `/compact`, knows which detail matters. In the terminal the project files survive `/compact`, because they sit in the system prompt. [How long to keep one session](docs/guide.md#how-long-to-keep-one-session)

## Updating

```bash
faber-cache update --check   # inspect only: show running vs. latest CLI and plugin versions
faber-cache update           # update the npm package and the installed desktop plugin together
```

`faber-cache update` updates `@fabersep/cache` globally (when installed via npm into a writable global prefix) and then updates the `faber-cache-desktop` plugin if Claude Code has it installed. After a plugin update, open a fresh desktop session and start a new base with `/faber-cache-base` (an already-running base keeps the older plugin until you start a new one).

Your records and stats stay. [Manual steps and troubleshooting](docs/guide.md#updating)

## Antigravity and Codex

Not supported today. Both can fork a session, but the fork does not read the project context from cache, so there is nothing to save. [Measurements](docs/other-engines.md)

## Learn more

- **[Questions and answers](docs/faq.md):** what it saves on your project, daily use, teams, privacy.
- **[How it works](docs/how-it-works.md):** the base, forks, keep-warm and `open`, simply and then in detail.
- **[What it saves](docs/savings.md)** and **[benchmarks](docs/benchmark.md):** the cost model, the measured days, when it does not pay.
- **[User guide](docs/guide.md):** every command, long tasks and hand-off, stats, files.
- **[Why not just do it by hand?](docs/why-not-by-hand.md)** · **[Trust, privacy and cost](docs/trust-privacy-cost.md)** · **[Changelog](CHANGELOG.md)**
- For contributors: **[architecture](docs/architecture.md)**, **[product and specs](docs/master-prd.md)**, **[measurements](docs/research/README.md)**.

Free and open source, runs on your computer. Part of [FaberSEP](https://github.com/fabersep).

## License

[Apache-2.0](LICENSE)
