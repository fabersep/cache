# FaberSEP Cache

[![npm](https://img.shields.io/npm/v/@fabersep/cache.svg)](https://www.npmjs.com/package/@fabersep/cache)
[![tests](https://github.com/fabersep/cache/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/fabersep/cache/actions/workflows/test.yml)
[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](LICENSE)

**Pay for your project's context once, not once per Claude Code session.** Load your project files into one warm base session in the morning, start every task as a fork of it, and each new session starts for about an eighth of the price.

<p align="center">
  <img src="docs/assets/savings-by-sessions.svg" alt="Saving on a day's session starts with a base: 2 sessions -18%, 3 sessions 17%, 5 sessions 45%, 10 sessions 66%, measured day with 15 sessions 72%, 20 sessions 77%, 50 sessions 83%, limit 88%." width="820">
</p>

---

## Why it exists

- Every new Claude Code session sends your project context again: `CLAUDE.md`, `AGENTS.md`, the PRD, the architecture notes.
- Only the app's own head is shared between sessions. Your project files are **written to cache again in every session**, at twice the input price.
- So people keep one session open all day instead. It grows to hundreds of thousands of tokens, and **every request pays for all of it again**.

FaberSEP Cache keeps the project context in one **base** session. Every task is a **fork** of it: it reads the whole start from cache at 0.05x the input price and writes only its own part.

## What it saves, measured

**The promise: every new session starts about 90% cheaper, and the saving grows with each session you open.** FaberSEP Cache saves on the start of a session (the project context it loads). What the session then does costs the same either way.

Measured on one real working day (2026-12-17, Opus 5.5, terminal and desktop):

| | Without | With FaberSEP Cache | Saving |
| :--- | ---: | ---: | ---: |
| One terminal session's start (`faber-cache open`) | $0.38 | $0.04 | **88%** |
| One desktop session's start (fork of the base) | $0.35 | $0.04 | **90%** |
| The base itself | | | **paid back at the 2nd session** |
| Moving a long task to a new session (`/faber-handoff`) | | about $0.25 once | **paid back after about 12 requests** |
| The day's work, against one long session that compacts at 500K (a model) | | | **28 to 33%** |

- **Every fork read the whole base from cache:** 10 of 10 forks that day, one of them after a keep-warm ping.
- "Without" is the same start with the same project context in a fresh session, the case least favourable to the base. Claude Opus 5.5 list prices. On a subscription the same tokens count against your usage limits instead.
- Against opening every task as a fresh session, the same day cost 3 to 8% less: the start is a small part of a long task. The more and the shorter your sessions, the larger the share.

[Every benchmark and how it was run](docs/benchmark.md) · [Where the saving comes from](docs/savings.md)

## Get started

You need Node.js 20+ and Claude Code, logged in.

It sends your project files only where Claude Code already sends them, keeps copies and token counts in `~/.faber/cache`, and by default keeps a base warm with short requests for 4 hours (on macOS the computer stays awake until then). [Trust, privacy and cost](docs/trust-privacy-cost.md) lists what each mode sends, changes and costs, and what stays after removal.

```bash
npm install -g @fabersep/cache
claude plugin marketplace add fabersep/cache
claude plugin install faber-cache-desktop@fabersep-cache
```

Restart the Claude desktop app after installing the plugin. There is no account, no API key and no background service.

## In the Claude desktop app

1. **Morning:** open a new session in your project and run `/faber-cache-base 18:00`. It loads your project files into this **base** session and keeps it warm until 18:00.
2. **Every task:** use the app's **Fork** action on the base. The fork starts already knowing your project, read from cache.

That is all. Keep forks on the base's model (another model writes the whole base again); a session opened without **Fork** does not use the base. `faber-cache stats --today` shows what the day cost and saved. [Desktop guide](docs/guide.md#claude-desktop-app-code-tab)

### What goes into the base

The base gets your project files that the app does not load by itself: by default `docs/master-prd.md` and `docs/architecture.md`. `CLAUDE.md`, the files it imports (`AGENTS.md` in a FaberSEP project) and the memory index are already in every session, so they are left out of the packet and never sent twice. `faber-cache status` lists the packet.

To give the base more files, pick by who needs them:

| Who needs the file | Do this | What it costs |
| :--- | :--- | :--- |
| Every task, all day | Add it to the project's packet (below) | Written once into the base, read from cache by every fork |
| Every session, forks or not | Import it from `CLAUDE.md` (`@docs/glossary.md`) | Loaded into every session of the project, including ones that are not forks |
| One task | Read it in that fork | Only that fork pays for it |

To add a file to the packet today, run `faber-cache init` in the project folder once, then add the path to that project's `packet` list in `~/.faber/cache/config.json`. The list applies to that exact folder. Start a new base after the change. A `faber-cache packet add` command that checks the file at once and shares one list across worktrees is [specified](docs/features/10-packet-files/prd.md).

Reading files in a session before you run `/faber-cache-base` also works for that day: the forks read them from cache. But they are not part of the packet, so a change to them does not mark the base as stale, the saving does not count them, and tomorrow's base will not have them.

## In the terminal

```bash
cd my-project
faber-cache open
```

- `open` starts a normal Claude Code session with your project files already in it. Open one whenever you start something new.
- The first `open` builds a small **terminal base** with your project files; every later `open` is a fork of it and reads it from cache, writing less than half of what a fresh session writes. Each `open` prints one line: `warm: forking base`, or why it builds (`cold`, `expired`, `packet changed`) with an estimated cost. Add `--confirm` to be asked before a build.
- **Keep-warm** is on by default for 4 hours: a background watcher sends one short request only after 50 minutes with no new `open`, so the base survives lunch. `faber-cache open --keep-warm 18:00` (or `90m`, or `off`) sets the end time; `faber-cache keep-warm stop` stops it. On macOS the computer stays awake until then unless you add `--no-keep-awake`.

[Terminal guide](docs/guide.md#terminal), including `faber-cache run` for several headless tasks at once and the MCP server.

## Why not just do it by hand?

You can. Open a session, read your project files into it, and fork it for every task: the forks read it from cache. That is the core of this tool. What it adds is what goes wrong by hand, measured in [the findings ledger](docs/research/README.md).

**In the desktop app**

| By hand | With FaberSEP Cache |
| :--- | :--- |
| You pick and read the files every morning. Read one the app already loads and it is sent twice; paste them through a command and the app keeps only a short preview | One command loads the packet files the app does not already load, with `Read` calls, after a secret and size check (today an `AGENTS.md` counts as loaded only when `CLAUDE.md` imports it; see the [guide](docs/guide.md)) |
| After an hour with no new fork (lunch, a meeting) the next fork writes the whole base again at 2x. Working on in an open fork does not keep the base warm, only a new fork does | Keep-warm wakes the base only after a quiet gap, for about a tenth of a rewrite, until the time you chose. On a measured day 2 of its 4 pings each saved a full rewrite |
| The app shows no cache numbers. A fork on another model, an app update or an edited file writes the whole base again, and you do not see it | The status band shows the base as **stale**, **likely dropped** or **broken**, and `faber-cache stats` shows what each fork read and saved |
| Long tasks grow until every request is expensive | The band shows the context size and `/faber-handoff` moves the task to a new fork at the session's hand-off point |

**In the terminal**

| By hand | With FaberSEP Cache |
| :--- | :--- |
| Every new `claude` session writes `CLAUDE.md` and your docs to cache again, plus about 12K of Claude Code's own per-session part | `faber-cache open` forks one terminal base per project and model: each new session reads it and writes about 5K, and a watcher keeps it warm through idle gaps, with no session ID to remember |
| A fork of a base by hand (`claude --resume <id> --fork-session`) must find the ID, and forks of a base's very first request read only about 70% of it | `faber-cache run` builds, warms and forks one base for you; each task reads the base, project files and Claude Code's own start included, from cache |
| Five tasks started at once each write the whole context | One small warm-up first, then all five read it |
| `CLAUDE.md` loaded by Claude Code and the same file in your context are sent twice | The packet's own files are left out of automatic loading for that session |

## Long tasks (optional)

Every request sends the whole conversation again, so a session gets dearer as it grows. When **one task** keeps going and its session reaches its **hand-off point**, run `/faber-handoff`, open a new fork (or `/clear` in the terminal) and start with `/faber-continue`. A new task simply goes in a new fork. The point is computed for each session from where it started, how fast it grows and its model's prices: about 115K past its start on Opus 5.5 at 10K a message (about 165K for a 50K base), and below 100K on Haiku 5.5. The status band and the terminal status line show it as `context ~120K of ~165K`. [Why](docs/how-it-works.md#long-tasks-optional)

## Everyday commands

| You want to | Run |
| :--- | :--- |
| See today's or this week's saving | `faber-cache stats --today`, `faber-cache stats --week` |
| Share an anonymous card (nothing is sent) | `faber-cache stats --card` |
| See whether the base is warm | `faber-cache status` |
| Stop the terminal keep-warm | `faber-cache keep-warm stop` (`--all` for every project) |
| Find out why a run read less than expected | `faber-cache doctor` |
| See and trim what loads into every session | `faber-cache context` |
| Report a problem (redacted, asks first) | `faber-cache report` |

## Questions

- **I edited a project file during the day.** The base still holds the morning copy, and the status band shows it as stale. Forks still read the current file when they open it. For a fresh start, run `/faber-cache-base` in a new session.
- **Can a fork use another model or effort?** Another model writes the whole base again instead of reading it (the cache is per model). Another effort still read the base on Haiku 5.5, but other models may keep one cache per effort. Keep forks on the base's model and effort.
- **Can I fork a fork?** Yes, it reads everything before it from cache. Running `/faber-cache-base` in a fork makes it a sub-base: it loads nothing again.
- **Does anything leave my computer?** Only what Claude Code itself sends. Records and stats stay in `~/.faber/cache`; `faber-cache report` shows a redacted report and sends it only after you say yes. [Trust, privacy and cost](docs/trust-privacy-cost.md) has the details.

## When it does not help

- **One or two sessions a day** with keep-warm on all day.
- **A tiny project context:** a few hundred tokens leave little to save.
- **Antigravity (`agy`):** not supported for cache savings — forked sessions start cold ([details](docs/research/2026-12-14-antigravity-fork-cache.md)). Codex is planned.

## Updating

The CLI and the plugin update separately. Update both, so the plugin's skills, hooks and status band match the CLI:

```bash
npm install -g @fabersep/cache@latest
claude plugin marketplace update fabersep-cache
claude plugin update faber-cache-desktop@fabersep-cache
```

Then restart the Claude desktop app (and any open terminal sessions), and start a new base with `/faber-cache-base`. A terminal keep-warm watcher keeps running the old version until it ends; `faber-cache keep-warm stop --all` stops it, and the next `faber-cache open` starts a new one. The plugin carries the same version number as the CLI (`faber-cache --version`). Your records, config and stats in `~/.faber/cache` stay as they are.

If the plugin still behaves like an older release after the update, reinstall it:

```bash
claude plugin uninstall faber-cache-desktop@fabersep-cache
claude plugin install faber-cache-desktop@fabersep-cache
```

---

## Learn more

- **[How it works](docs/how-it-works.md):** what the base, a fork, keep-warm and `open` do, simply and then in detail.
- **[What it saves](docs/savings.md):** the cost model, one real working day, short forks against one long session, and when it does not pay.
- **[Trust, privacy and cost](docs/trust-privacy-cost.md):** who reads your work, which files change, what keep-warm sends and costs, how to remove it.
- **[User guide](docs/guide.md):** the desktop app and the terminal step by step, every command, models, hand-off, stats, files.
- **[How it is built](docs/architecture.md)**, **[product and specs](docs/master-prd.md)**, **[measurements](docs/research/README.md)**, **[changelog](CHANGELOG.md)**.

Free and open source, runs on your computer. Part of [FaberSEP](https://github.com/fabersep).

## Antigravity

FaberSEP Cache does not support Antigravity (CLI or desktop app) for cache savings. Although Antigravity can fork a conversation, a forked session starts cold (`0%` cache read on its first request) and re-processes the entire inherited context from scratch, so branching a warm base into multiple tasks does not save tokens. See [the Antigravity fork cache measurement](docs/research/2026-12-14-antigravity-fork-cache.md) for the test details and numbers.

## License

[Apache-2.0](LICENSE)
