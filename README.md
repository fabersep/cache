# FaberSEP Cache

**Pay for your project's context once, not once per Claude Code session.**

Every new Claude Code session that starts with your project's context (rules, PRD, architecture notes, memory) pays to cache that context again. FaberSEP Cache sends the context once into a *base session* and starts each task as a fork of it. Every task then reads the context from the prompt cache at a tenth of the input price.

In our benchmark the same six tasks cost **63 to 72% less** than six fresh sessions with the same context ([bench/](bench/README.md)).

Works with **Claude Code**. Antigravity (`agy`) runs are supported but save nothing: agy cannot fork a session, and separate agy conversations do not share a cache ([why](docs/research/2026-11-28-engine-cache-facts.md)). Codex is planned.

## When it helps

- You run **several tasks on the same project within an hour**: a batch of review questions, test prompts, board cards, an agent loop.
- Your project context is **large**: a few thousand tokens or more.
- You start tasks **headless** (`claude -p`) or from another agent (MCP).

It does not help for a single task. Building the base costs about one normal run, so one task alone costs a little more (10 to 60% more in our runs). From the second task on it is cheaper.

## Quick start

Needs Node 20+ and Claude Code, logged in.

```bash
npm install -g @fabersep/cache
faber-cache init --project .
```

`init` checks Claude Code and writes the project's list of context files: `AGENTS.md`, `CLAUDE.md`, `docs/master-prd.md`, `docs/architecture.md` and the FaberSEP Memory index, whichever exist. Edit the list in `~/.faber/cache/config.json` (`projects.<dir>.packet`). Context files are scanned for secrets and machine paths before anything is sent.

Run tasks:

```bash
faber-cache run --project . "In one sentence, what does the registry hold?"
faber-cache run --project . --tasks tasks.txt      # one task per line, all on one warm base
```

Each run prints how much of its context came from cache:

```
### In one sentence, what does the registry hold?
The registry (`registry.json`) holds, for each base key, the base and warm session IDs, ...
faber-cache: with-base, fixed/read-only, first request 11947 read, 998 written, read share 94.8%
```

"11947 read" means 11,947 tokens came from cache at a tenth of the price. "998 written" is the task's own new text.

See what you saved:

```bash
faber-cache stats
```

```
~/my-project  (claude, fixed mode, read-only profile)
  runs:   6, 6 of them started from the warm base; 1 base build, 0 warm-ups
  cache:  on average a run read 97% of its project context from cache
  saved:  at least $0.0071 (51%) against sending the context fresh to every run; paid $0.0067
```

The saving shown is a floor. It prices the cached context as if a fresh session had sent it at the plain input price. A fresh Claude Code session actually writes it to cache at twice that price, so the real saving is larger: these same six runs saved 70% when measured directly.

If a run reads less than expected, `faber-cache doctor` says why (a changed tool set, model or Claude Code version, for example).

## Interactive sessions

```bash
faber-cache open --project .
```

Opens an interactive Claude Code session forked from the warm base. Its saving has not been measured yet.

## From another agent (MCP)

```bash
claude mcp add faber-cache -- faber-cache mcp
```

Tools: `cache_status`, `cache_warm`, `cache_run` (read-only forks, with task, turn and time limits), `cache_open_command`.

## How it works

1. **Base.** The context files go into one headless session (the base). Claude Code caches its prompt for one hour.
2. **Fork.** Each task resumes the base as a new session (`--resume <base> --fork-session`). Its first request starts with exactly the base's prompt, so the context is read from cache.
3. **Key.** A base is reused only while nothing that changes the prompt has changed: the context files, model, tools, profile, mode or Claude Code version. Change a file and the next task builds a new base.
4. **Lifetime.** A base older than about 55 minutes is rebuilt, before its cache would expire.

There are two modes:

| Mode | System prompt | Best for |
|---|---|---|
| `fixed` (the default) | a short fixed prompt, no user settings | headless tasks |
| `default` | Claude Code's own prompt and your settings | tasks that need your hooks, MCP servers and skills. Needs `"excludeDynamicSystemPromptSections": true` in `~/.claude/settings.json` |

Runs are read-only (`Read`, `Glob`, `Grep`) unless the project's config names another profile. Details: [architecture](docs/architecture.md), [spec](docs/features/01-shared-base-sessions/prd.md).

## Files

Everything lives in `~/.faber/cache` (or `$FABER_CACHE_HOME`): `config.json`, `registry.json`, `locks/`, `records/`. Nothing is written inside your project, and engine sessions are never deleted.

## Status

v0.1. Measured so far: forks within a few minutes of the build, on Claude Code 2.1.330. Still to measure: forks 10 and 55 minutes after the build, the cache's expiry, and the interactive `open`. `faber-cache doctor` shows what is measured for your Claude Code version.

## License

Apache-2.0
