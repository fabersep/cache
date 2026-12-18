# FaberSEP Cache

[![npm](https://img.shields.io/npm/v/@fabersep/cache.svg)](https://www.npmjs.com/package/@fabersep/cache)
[![tests](https://github.com/fabersep/cache/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/fabersep/cache/actions/workflows/test.yml)
[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](LICENSE)

**Every new Claude Code session starts about 90% cheaper.** Load your project's context into one warm base session in the morning, and start every task as a fork of it: each new session reads your project from cache instead of paying for it again.

<p align="center">
  <img src="docs/assets/how-a-fork-starts.svg" alt="Animation: a base made of the app's head, CLAUDE.md, AGENTS.md, memory and the project packet is copied into three forks; each fork reads the base from cache and writes only its own task." width="820">
</p>

## Why it exists

- Every new Claude Code session sends your project context again: `CLAUDE.md`, `AGENTS.md`, the PRD, the architecture notes.
- Only the app's own start is shared between sessions. Your project files are **written to cache again in every session**, at twice the input price.
- So people keep one session open all day instead. It grows to hundreds of thousands of tokens, and **every request pays for all of it again**.

FaberSEP Cache keeps the project context in one **base** session. Every task is a **fork** of it: it reads the whole start from cache at 0.05x the input price and writes only its own part. [How it works](docs/how-it-works.md)

## What it saves

<p align="center">
  <img src="docs/assets/savings-one-developer.svg" alt="One developer's day of session starts with a base, against fresh sessions: 2 sessions -16%, 3 sessions 15%, 5 sessions 54%, 10 sessions 77%, 20 sessions 83%, 30 sessions 85%; limit 89%." width="820">
</p>

Measured on one real working day (2026-12-17, Opus 5.5, terminal and desktop app):

| | Without | With FaberSEP Cache | Saving |
| :--- | ---: | ---: | ---: |
| One terminal session's start (`faber-cache open`) | $0.38 | $0.04 | **88%** |
| One desktop session's start (fork of the base) | $0.35 | $0.04 | **90%** |
| The base itself | | | **paid back at the 2nd session** |
| The day's work, against one long session that compacts at 500K (a model) | | | **28 to 33%** |

Every fork that day read the whole base from cache: 10 of 10, one of them after a keep-warm ping.

**For a team**, from the same measured starts (desktop, base loaded once a day, keep-warm on, 21 working days a month):

| Team | Sessions a day each | Saved a month | Saved a year |
| :--- | ---: | ---: | ---: |
| 1 developer | 10 | $56 | $678 |
| 1 developer | 20 | $122 | $1,459 |
| 10 developers | 20 | $1,216 | $14.6K |
| 20 developers | 30 | $3,734 | $44.8K |

- These count **session starts only**. The work inside a session costs the same either way; working in short forks instead of one long session saves on that as well (the 28 to 33% above).
- The saving grows with your project context: each 10K tokens of project files costs about $0.08 to write in a fresh session and $0.002 to read in a fork. The figures above are for a 40K to 65K context.
- Claude Opus 5.5 list prices. On a subscription the same tokens count against your usage limits instead.

[Every benchmark and how it was run](docs/benchmark.md) · [Where the saving comes from](docs/savings.md)

## Get started

You need Node.js 20+ and Claude Code, logged in.

```bash
npm install -g @fabersep/cache
claude plugin marketplace add fabersep/cache
claude plugin install faber-cache-desktop@fabersep-cache
```

Restart the Claude desktop app after installing the plugin. There is no account, no API key and no server. Your project files go only where Claude Code already sends them; [Trust, privacy and cost](docs/trust-privacy-cost.md) lists what each part sends, changes and costs.

## How to use it

<p align="center">
  <img src="docs/assets/usage-steps.svg" alt="Desktop app: 1, once in the morning, /faber-cache-base 18:00; 2, every task, Fork the base; 3, any time, faber-cache stats --today. Terminal: 1, every task, faber-cache open; 2, breaks need nothing, keep-warm wakes the base; 3, faber-cache stats --today." width="820">
</p>

**Desktop app**

1. Open a new session in your project and run `/faber-cache-base 18:00`.
2. For every task, use the app's **Fork** action on that base session. Keep forks on the base's model.
3. When a task gets long, hand it off to a new fork instead of compacting ([below](#long-tasks-hand-off-dont-compact)).

**Terminal**

1. Run `faber-cache open` in your project for every task.

That is all. Keep-warm keeps the base alive through breaks (4 hours by default, or until the time you give). [Desktop guide](docs/guide.md#claude-desktop-app-code-tab) · [Terminal guide](docs/guide.md#terminal) · [What goes into the base](docs/guide.md#choose-what-goes-into-the-packet)

| You want to | Run |
| :--- | :--- |
| See today's or this week's saving | `faber-cache stats --today`, `--week` |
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
