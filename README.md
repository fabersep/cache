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

| | Without | With FaberSEP Cache | Saving |
| :--- | ---: | ---: | ---: |
| One session's start | $0.244 | $0.030 | **88%** |
| A real day's 15 session starts | $6.54 | $1.81 | **72%** |
| The same day's work, against one long session that compacts | $57 to $72 | $46.93 | **18 to 35%** |

- **It pays from 3 sessions a day** with keep-warm on all day; with 2 sessions it costs more than it saves. Without keep-warm it pays from 2.
- On the real day every one of the 15 forks read the whole base from cache.
- Claude Opus 5.5 list prices. On a subscription the same tokens count against your usage limits instead.

[How we measured, and every number](docs/savings.md)

## Get started

You need Node.js 20+ and Claude Code, logged in.

```bash
npm install -g @fabersep/cache
claude plugin marketplace add fabersep/cache
claude plugin install faber-cache-desktop@fabersep-cache
```

Restart the Claude desktop app after installing the plugin. There is no account, no API key and no background service.

## In the Claude desktop app

1. **Morning:** open a new session in your project and run `/faber-cache-base 18:00`. It loads your project files and keeps the base warm until 18:00.
2. **Every task:** use the app's **Fork** action on the base. The fork starts knowing your project, read from cache.
3. **A long task:** at about 150K tokens of context run `/faber-handoff`, fork the base again and start with `/faber-continue`.
4. **Evening:** `faber-cache stats --today` shows what the day cost and saved.

Keep forks on the base's model: another model writes the whole base again. A session opened without **Fork** does not use the base. [Desktop guide](docs/guide.md#claude-desktop-app-code-tab)

## In the terminal

```bash
cd my-project
faber-cache open                    # an interactive session that starts from the warm base
faber-cache run --tasks tasks.txt   # one headless fork per task, four at a time
```

- `open` builds the base if there is none from the last hour; every later `open` that hour starts cheap.
- `run` suits reviews, checks and test prompts. Tasks are read-only unless you pass `--profile card`.
- Any Claude Code session can hand work to forks through the MCP server: `claude mcp add faber-cache -- faber-cache mcp`.

[Terminal guide](docs/guide.md#terminal)

## Everyday commands

| You want to | Run |
| :--- | :--- |
| See today's or this week's saving | `faber-cache stats --today`, `faber-cache stats --week` |
| Share an anonymous card (nothing is sent) | `faber-cache stats --card` |
| See whether the base is warm | `faber-cache status` |
| Find out why a run read less than expected | `faber-cache doctor` |
| See and trim what loads into every session | `faber-cache context` |
| Report a problem (redacted, asks first) | `faber-cache report` |

## When it does not help

- **One or two sessions a day** with keep-warm on all day.
- **A tiny project context:** a few hundred tokens leave little to save.
- **Antigravity (`agy`):** runs work but save nothing; it cannot fork a session. Codex is planned.

---

## Learn more

- **[What it saves](docs/savings.md):** the cost model, one real working day, short forks against one long session, and when it does not pay.
- **[User guide](docs/guide.md):** the desktop app and the terminal step by step, every command, models, hand-off, stats, files.
- **[How it is built](docs/architecture.md)**, **[product and specs](docs/master-prd.md)**, **[measurements](docs/research/README.md)**, **[changelog](CHANGELOG.md)**.

Free and open source, runs on your computer. Part of [FaberSEP](https://github.com/fabersep).

## License

[Apache-2.0](LICENSE)
