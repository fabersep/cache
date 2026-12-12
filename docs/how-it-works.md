# How FaberSEP Cache works

> The idea in plain words first, then what each step does on the desktop app and in the terminal, then the technical details. The numbers are in [What it saves](savings.md); every measurement is in the [research ledger](research/README.md).

## The idea in one minute

- **Claude caches the start of every request for an hour.** If the next request starts with exactly the same text, that part is read from cache at 0.05x the input price instead of sent fresh. Writing something into the cache costs 2x. Every read starts the hour again.
- **Only an exact match counts.** A new session starts with the app's own head (system prompt and tools), then your first message, then the files it reads. Your first message is different every time, so the project files read after it never match another session's: **each session writes them again**.
- **FaberSEP Cache puts your project files where they match.** On the desktop app they go into one **base** session, and every task is a **fork** of it: a copy of the base's conversation, so its start matches the base exactly. In the terminal they go into the system prompt, which comes before your first message, so every new session starts the same way.
- **It keeps that start warm.** A fork's first request reads the base and starts its hour again. When nobody forks for a while, a small **ping** does it, until the end time you chose.

```text
Without FaberSEP Cache                         With a base (desktop app)

session 1  [head][your msg][project files]...   base     [head][project files]     <- written once
session 2  [head][your msg][project files]...              ├─ fork 1 [your msg]... <- base read from cache
session 3  [head][your msg][project files]...              ├─ fork 2 [your msg]...
            read   written again each time                 └─ fork 3 [your msg]...
```

## In the Claude desktop app

### 1. `/faber-cache-base 18:00` (once in the morning)

1. The skill runs `faber-cache desktop-base`. It collects the **packet**: the project files the app does not load by itself (the master PRD and architecture by default; `CLAUDE.md`, `AGENTS.md` and imports are already loaded by the app, so they are left out). It scans them for secrets and machine paths, cuts them into files small enough for one `Read` each, and records the base in `~/.faber/cache/desktop-bases.json`.
2. The skill reads every file, so the packet becomes part of this session's conversation. Now the base holds the app's head, the auto-loaded files and the packet.
3. It names the session `Base · <model> · <day.month> <HH:MM> · <project>` and starts **keep-warm** until 18:00 (step 3).

### 2. Fork the base for each task

The app's **Fork** action makes a new session that starts with the base's whole conversation. Its first request is the base plus your message: the base part is read from cache, only your message is written. That read also starts the base's hour again. Later requests in the fork read the fork's own, longer entry, so they keep the fork warm, not the base.

Use the same model and effort as the base: another model has its own cache and writes the whole base again. A session opened without **Fork** starts from the app's head only.

### 3. Keep-warm and pings

- The skill starts a **watcher**: a `faber-cache` command running in the background of the base session. It waits outside the model, so waiting costs nothing.
- When **50 minutes** pass with no prompt in the base and no new fork, the watcher exits. Its exit wakes the base session: that wake is the **ping**. It is two short requests that read the whole base (so the hour starts again); the base then starts the watcher again.
- At the end time the watcher exits with "stop": one last request, then nothing.
- On macOS the computer stays awake until the end time; if it sleeps anyway, the watcher checks on waking and pings at once if needed.
- A ping costs about a tenth of writing the base again. On a busy day, when forks start more often than every 50 minutes, there is no ping at all.

### 4. What the plugin watches

- A **prompt hook** notes every base prompt and every fork's first prompt (it recognizes a fork by the app's note naming the base), so the watcher knows when the base was last read.
- A **stop hook** reads the session file at the end of each turn and keeps only token counts and times (no message text), for the status band and `faber-cache stats`.
- The **status band** above the prompt shows whether the base is likely still warm, keep-warm and its pings, the forks, and in a fork its context size.

### Long tasks (optional)

Every request sends the whole conversation again (read from cache, but on every request), so a fork gets dearer as it grows. When one task keeps going, it is cheaper to write a short summary and continue in a new fork once the fork has grown **about 100K tokens past the base**: about 150K for a 50K base, 200K for a 100K base ([how we calculated it](research/2026-12-12-session-length.md)). `/faber-handoff` writes the summary; `/faber-continue` in a new fork reads it. A new task always goes in a new fork.

## In the terminal

### `faber-cache open`

- Starts a normal interactive Claude Code session with your project files added to its **system prompt** (`--append-system-prompt-file`). The files Claude Code would load by itself are left out for that session, so nothing is sent twice.
- The first session of the hour writes the packet to cache; **every new `open` within the hour reads it** and starts the hour again. There is no base, no fork and no ping in the terminal.
- After an hour with no new session, the next `open` writes the packet once more and the hour starts again.
- Each terminal session is its own conversation, so the long-task rule above applies there too; `/clear` with `/faber-continue` moves on in the same terminal.

### `faber-cache run` (several tasks at once)

- Runs each task as a headless Claude Code session (`claude -p`) with the same system prompt, and prints each answer.
- With several tasks it first sends one short **warm-up** so the packet is in cache, then starts the tasks in parallel (four at a time); each reads the packet instead of writing it.
- `--route fork` uses a headless base and forks instead, for tools that want a fork of a base.

### MCP

`faber-cache mcp` lets any Claude Code session hand read-only tasks to `run`, as if they were subagents that already know the project.

## Technical details

### Cache entries

- An entry is a whole prefix, not a delta. The base is entry `ABC`; a fork's first request (`ABC` + `D`) reads `ABC` and creates `ABCD`; the fork's next request reads `ABCD`.
- A read refreshes only the entry it hits. That is why only a fork's **first** request keeps the base warm, and why the watcher counts only base prompts and forks' first prompts.
- Claude Code uses one-hour entries: a write costs 2x the input price, a read 0.05x on Opus 5.5 and Sonnet 5.5 (0.1x on other models).

### The key

A base or a system-prompt packet is reused only while nothing in front of it changes: the packet files' contents, the model, the tool set and profile, the mode, and the Claude Code version. Change a packet file and the next session writes a new one; `faber-cache status` shows which part changed. A Claude Code update also starts a new cache.

### Keep-warm in detail

| Event | What happens | Requests |
| :--- | :--- | ---: |
| 50 minutes with no base prompt or new fork | Watcher exits with code 0; the base wakes and starts it again | 2 |
| End time | Watcher exits with code 3; the base stops | 1 |
| Any other exit | The base records the failure and does not restart it | 1 |
| Mac asleep past the base's hour | On waking the watcher records keep-warm as lapsed and stays quiet (a ping would only write the base again) | 0 |

The watcher writes a heartbeat while it waits, so `faber-cache status` can tell a running watcher from a closed app.

### Files

Everything lives in `~/.faber/cache` (or `$FABER_CACHE_HOME`): `config.json`, `desktop-bases.json` (desktop bases, their forks and keep-warm), `registry.json` (terminal bases), `packets/` (rendered packets), `records/` (one line per run and desktop event), `desktop-usage-cache.json` (token counts per session), `handoffs/`, `health.json`, `reports/`. Nothing is written inside your project. No data leaves your computer unless you choose to open an issue with `faber-cache report`.

### Where to read more

- [Architecture](architecture.md): modules, data on disk, the run flow.
- [Feature specs](features/README.md): every requirement and acceptance scenario.
- [Research ledger](research/README.md): every measurement, with its setup.
