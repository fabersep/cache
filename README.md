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

## What it saves

<p align="center">
  <img src="docs/assets/savings-one-developer.svg" alt="One developer's day of session starts with a base, against fresh sessions: 2 sessions -16%, 3 sessions 15%, 5 sessions 54%, 10 sessions 77%, 20 sessions 83%, 30 sessions 85%; limit 89%." width="820">
</p>

On 17 December 2026, we opened six terminal forks and five desktop forks on one project. The first terminal fork sent no request, leaving five measured starts per interface. All ten read nearly the entire base from cache. The bases held roughly 40K to 68K tokens with a one-hour cache. We priced the recorded usage at Claude Opus 5.5 list prices and modeled fresh sessions with the same context.

| Cost compared with fresh sessions | Terminal | Desktop |
| :--- | ---: | ---: |
| Median first-request input saving, before setup | **88%** | **90%** |
| All starts including builds, warm-ups and pings | 17% | 64% |
| Whole day including the work itself | **3%** | **8%** |

The main base on each interface paid for itself by its second fork. Recovering the cost of all three terminal bases took until the sixth terminal launch, the fifth measured start. The chart above models a single desktop base across eight hours. With only two starts, keep-warm can cost more than it saves.

Against one long session with a 500K compaction threshold, the modeled day cost 28% less in the terminal and 33% less on desktop. Starting a fresh session per task already accounts for much of that difference. [Method and comparisons](docs/benchmark.md#working-day-2026-12-17) · [Team projections](docs/savings.md#team-projections)

[Every benchmark and how it was run](docs/benchmark.md) · [Where the saving comes from](docs/savings.md)

## Get started

You need Node.js 20+ and Claude Code, logged in. This workflow targets a **one-hour prompt cache**. Check the cache lifetime (TTL) under `/usage` → **Session** → **Prompt cache (main)** after the first response. API billing and usage credits can default to five minutes. In that case disable keep-warm with `faber-cache open --keep-warm off` or `/faber-cache-base no`. A ping after 50 minutes would arrive too late. [Cache lifetimes](docs/guide.md#cache-lifetime)

```bash
npm install -g @fabersep/cache
claude plugin marketplace add fabersep/cache
claude plugin install faber-cache-desktop@fabersep-cache
```

Restart the Claude desktop app after installing the plugin. Cache needs no separate account, API key or server. Claude Code sends the selected documents to your configured provider. Review the packet with `faber-cache status` before starting. [Trust, privacy and cost](docs/trust-privacy-cost.md) lists what each part sends, changes and costs.

## How to use it

<p align="center">
  <img src="docs/assets/usage-steps.svg" alt="Desktop app: 1, once in the morning, /faber-cache-base 18:00; 2, every task, Fork the base; 3, any time, faber-cache stats --today. Terminal: 1, every task, faber-cache open; 2, keep-warm targets a one-hour cache; 3, faber-cache stats --today." width="820">
</p>

**Desktop app**

The base needs at least one shared document beyond the files the app loads. By default it looks for `docs/master-prd.md` or `docs/architecture.md`. If you only have `CLAUDE.md`, [add an existing document](docs/guide.md#choose-what-goes-into-the-packet) such as `docs/domain.md` first.

1. Open a new session in your project and run `/faber-cache-base 18:00`.
2. For every task, use the app's **Fork** action on that base session. Keep forks on the base's model.
3. When a task gets long, hand it off to a new fork instead of compacting ([below](#long-tasks-hand-off-dont-compact)).

**Terminal**

1. Run `faber-cache open` in your project for every task.

With a one-hour cache, keep-warm helps the base survive breaks (4 hours by default, or until the time you give). [Desktop guide](docs/guide.md#claude-desktop-app-code-tab) · [Terminal guide](docs/guide.md#terminal) · [What goes into the base](docs/guide.md#choose-what-goes-into-the-packet)

| You want to | Run |
| :--- | :--- |
| Count terminal opens and see estimated desktop and headless savings | `faber-cache stats --today`, `--week` |
| See whether the base is warm | `faber-cache status` |
| Find out why a session read less than expected | `faber-cache doctor` |
| Report a problem (redacted, asks first) | `faber-cache report` |

## Long tasks: hand off, don't compact

<p align="center">
  <img src="docs/assets/handoff-vs-compact.svg" alt="A fork at about 180K tokens. After /compact the session keeps only the app's head and a summary written to cache again; the project files are lost. After /faber-handoff, a new fork of the base and /faber-continue, the session reads the app's head and the project files from cache and writes only about 3K." width="820">
</p>

A fork grows as its task goes on, and every request reads the whole context again. Claude Code's `/compact` shrinks it, but in a desktop fork it summarizes away the project files the base loaded (the model can no longer quote them) and writes about half a base again: 37K written, only the app's head read (measured). A hand-off keeps the base instead:

1. When the status band shows the hand-off warning, run `/faber-handoff`. It writes a short summary of the task.
2. Fork the base again (in the terminal: `/clear`) and run `/faber-continue` as the first message.

The new session reads the whole base from cache and adds only the summary. Two real hand-offs (2026-12-17) cost about $0.25 each and paid for themselves after about 12 requests. So hand off each time the warning shows, unless the task is nearly done. In the terminal the project files survive `/compact`, because they sit in the system prompt; a hand-off there still starts from a short summary of the task. [How long to keep one session](docs/guide.md#how-long-to-keep-one-session)

## Load less into every session

Before any saving, Claude Code loads its tools, MCP servers, plugins and skills into every session. `faber-cache context` lists them with their sizes, largest first, and turns off what you do not use. For example, the desktop-only `Artifact` tool alone is about 12K tokens in every session. A smaller start is cheaper in every session, and it makes the base smaller too.

```bash
faber-cache context
```

[More on `context`](docs/guide.md#5-see-and-trim-what-loads-into-every-session)

## Updating

1. Update the CLI and the plugin together:
   ```bash
   npm install -g @fabersep/cache@latest
   claude plugin marketplace update fabersep-cache
   claude plugin update faber-cache-desktop@fabersep-cache
   ```
2. Restart the Claude desktop app and any open terminal sessions.
3. Start a new base with `/faber-cache-base`.

Your records and stats stay. [Details and troubleshooting](docs/guide.md#updating)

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
