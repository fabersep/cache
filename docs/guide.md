# FaberSEP Cache — User guide

> Every command and option, the terminal and the desktop app. The short version is in the [README](../README.md); the numbers are in [What it saves](savings.md).

## Install

Needs Node 20+ and Claude Code, logged in.

```bash
npm install -g @fabersep/cache
```

Run every command from your project's folder (or point at it with `--project <dir>`). Run `faber-cache init` to inspect what is assumed loaded by the desktop app, which [shared documents](#choose-what-goes-into-the-packet) are selected, and any other local Markdown/text docs discovered in the project. `init` does not create or change `~/.faber/cache/config.json` unless you select files (using Space/Enter interactively, or with `faber-cache packet add <file>`). Context files are scanned for secrets and machine paths before anything is saved or sent.

## Cache lifetime

The 50-minute keep-warm schedule targets a **one-hour** cache. After the first response, check [`/usage` → Session → Prompt cache (main)](https://code.claude.com/docs/en/costs#prompt-cache-statistics) in Claude Code. [Claude Code’s lifetime rules](https://code.claude.com/docs/en/prompt-caching#which-ttl-each-request-gets) depend on billing and request type. Included subscription usage normally gets an hour for the main conversation. API keys, cloud providers and usage credits default to five minutes.

Cache leaves keep-warm off when the Claude Code environment or settings explicitly select five minutes. The terminal also checks whether the base build reports only five-minute writes. You can still open a fork. Cache never changes your provider settings.

Cache assumes one hour when it cannot determine the lifetime. It cannot see every billing change. If `/usage` shows `5m`, use `faber-cache open --keep-warm off` or `/faber-cache-base no`. A ping after 50 minutes could write the entire base again.

## Claude desktop app (Code tab)

The desktop app accepts no addition to its system prompt, so a **base session** holds the project context and every task starts as a **fork** of it.

**Install once**

```bash
npm install -g @fabersep/cache
claude plugin marketplace add fabersep/cache
claude plugin install faber-cache-desktop@fabersep-cache
```

Restart the desktop app. The plugin adds the skills below, two hooks that track the base and its forks, and a status band.

**Every morning**

The desktop base needs at least one shared document in addition to the files assumed loaded by the app. Run `faber-cache init` (or `faber-cache status`) in the project folder to verify `Desktop base: Ready`. If you have only `CLAUDE.md` or the memory index, [add an existing shared document](#choose-what-goes-into-the-packet) with `faber-cache packet add <file>` before starting. When using both entry files, import `@AGENTS.md` in `CLAUDE.md` if your app does not load both.

1. Open a new session in the project and run `/faber-cache-base 18:00` (the end time for keep-warm; no time keeps it warm for 4 hours, `no` turns it off). The skill loads the packet (master PRD, architecture and the other packet files the app does not load by itself), names the session `Base · <model> · <day.month> <HH:MM> · <project>` and starts keep-warm.
2. For each task, fork the base with the app's **Fork** action. The fork starts with the whole base read from cache. Keep the fork on the base's model and effort: another model writes the whole base again.
3. Keep-warm pings the base after 50 minutes with no new fork, until the end time. A new fork inside the hour also keeps it warm. On macOS the computer stays awake until the end time (`keepAwake: false` in `~/.faber/cache/desktop-plugin.json` turns that off).

**During the day**

- Optional, for long tasks: when the same task goes on and you want a fresh session, run `/faber-handoff`, fork the base again and start with `/faber-continue` ([why](#how-long-to-keep-one-session)). The new fork holds the project files whole; a desktop `/compact` loses them. A new task always goes in a new fork.
- The status band in the base and in each fork shows whether the base is likely warm, keep-warm, the fork count and, in a fork, the context size.
- A long break in a long session that is not a base: `/faber-cache-keep-warm 18:00` keeps it warm with no packet.
- Something looks wrong: `/faber-cache-report` writes a redacted report and opens an issue only if you say yes.

**At the end of the day**

```bash
faber-cache stats --today
faber-cache stats --card    # an anonymous card to share, if you want
```

A new session opened without **Fork** does not start from the base: it reads only the app's own shared head, not the packet.

## Terminal

Every command runs from the project's folder (or `--project <dir>`).

### 1. Start an interactive session from the warm base

This is the everyday use: you open Claude Code to work on a project several times a day.

```bash
cd my-project
faber-cache open
```

`open` starts a normal interactive Claude Code session in your terminal with your project files added to its system prompt, with your own settings, hooks, skills and MCP servers. The files Claude Code would load by itself are left out for that session, so nothing is sent twice.

- **The first `open` builds a terminal base** (one short headless session holding the project files) **and forks it; every later `open` forks the same base** and reads it from cache. A fork writes about 3K tokens of its own; a fresh session writes 20K to 35K on its first request. One warm-up request right after the build makes even the first fork read the whole base.
- **Every `open` prints one line before Claude Code starts:** `warm: forking base` with the base's start time, or `cold: building base`, `expired: rebuilding base` (with the reason) or `packet changed: rebuilding base` (with the changed files), each with an estimated cost.
- **`--confirm`** (or `"confirmRebuild": true` in `config.json`) asks before any build. On a changed packet while the previous base is still warm it offers **rebuild**, **keep** (fork the previous base this time; its copy of the files is older) or **cancel**. With no terminal on standard input it takes the default (rebuild).
- **Keep-warm** is on by default for 4 hours (`"keepWarmHours"` in `config.json`, global or per project). One background watcher per base sends one short headless request only when nothing has read the base for 50 minutes, so a busy day sends no pings and a lunch break costs one. `--keep-warm 18:00`, `--keep-warm 90m` or `--keep-warm off` sets or stops it; `faber-cache keep-warm` starts it without opening a session, and `faber-cache keep-warm stop` (or `--all`) stops terminal watchers only, never the desktop one. On macOS the watcher keeps the computer from idle sleep until its end time; `--no-keep-awake` or `"keepAwake": false` turns that off.
- **A changed project file** stops the watcher at its next check; the next `open` builds a base on the new files.
- `faber-cache status` lists each terminal base with its last read, its forks and its watcher; `open --print` prints the build and fork commands and changes nothing.
- Open a new session whenever you start something new; for one long task, see [How long to keep one session](#how-long-to-keep-one-session).

#### Choosing the model

`open` starts the session on **Sonnet** unless you say otherwise. The model is picked in this order: the `--model` flag, then the project's `model` in `config.json`, then the global `model` in `config.json` (default `sonnet`).

```bash
faber-cache open --model opus     # this session only
```

> **Warning: every model has its own cache.** The model is part of the base's key, so a base built for Sonnet is never reused by an Opus session. The first `open` with a new model builds a fresh base (the slow, full-price one); only the later ones that hour are cheap. Switching models inside the session with `/model` does the same: that session no longer reads the base from cache. Pick the model you work with most and make it the default.

Set the default with a command (it writes `~/.faber/cache/config.json` for you):

```bash
faber-cache model                     # show the global, project and effective model
faber-cache model opus                # default for every project
faber-cache model haiku --project .   # this project only (wins over the global one)
faber-cache model --unset --project . # back to the global default
```

Two things to know:

- It runs in a terminal. A session started with the **+** button in the Claude desktop app is a fresh session and does not start from the base.
- For more stable prefixes across changes of folder, date or git status, consider `"excludeDynamicSystemPromptSections": true` in `~/.claude/settings.json`. Interactive `open` also works without this setting. `faber-cache doctor` tells you whether it is on.

### 2. Run headless tasks (several at once)

For work you do not need to watch: reviews, checks, questions, test prompts. Each task is a headless Claude Code run that forks one shared base holding your project files, so it reads them and Claude Code's own session start from cache; it works until the task is done and prints the answer. The first call of the hour builds the base and sends one short warm-up; later calls fork it. The base needs `"excludeDynamicSystemPromptSections": true` in `~/.claude/settings.json` (`faber-cache context` turns it on); without it the tasks get the project files in their system prompt instead, and a line on standard error says so. `--route system-prompt` always uses that route, and `--uses 1` runs a single task with no base.

One task:

```bash
faber-cache run "Summarize the open questions in the PRD"
```

Several tasks: put one per line in a file and pass it with `--tasks`.

```text
Check that every acceptance criterion in docs/features/01 has a test
List the TODO comments in src/ with their files
In one sentence, what does the registry hold?
```

```bash
faber-cache run --tasks tasks.txt
```

A task can span several lines if you separate tasks with a line of `---`, and a JSON array of strings also works. All tasks fork the same base, four at a time, and each reply is printed:

```
### In one sentence, what does the registry hold?
The registry (`registry.json`) holds, for each base key, the base and warm session IDs, ...
faber-cache: with-base, default/read-only, first request 34854 read, read share 99%
```

"34854 read" means 34,854 tokens came from cache (0.05x the input price on Opus 5.5 and Sonnet 5.5, 0.1x on other models); the read share is that part of the base.

Each task uses as many turns and tool calls as it needs, then exits.

Tasks are **read-only** by default (`Read`, `Glob`, `Grep`): good for reviews, questions, checks and test prompts. For tasks that change files, use the `card` profile (`--profile card`: adds `Edit`, `Write` and `Bash`). Set `limits.parallel` to `1` in the config so two tasks never edit the same checkout at once.

### 3. Let an agent fork the base (MCP)

Add FaberSEP Cache to Claude Code once:

```bash
claude mcp add faber-cache -- faber-cache mcp
```

Now any Claude Code session can hand work to forks of the base. Ask it in plain words, for example: *"Use faber-cache to check each of these five acceptance criteria against the code, in parallel."* The agent calls `cache_run` with the five tasks. Each one runs as a read-only fork that starts with the project context already loaded, and the replies come back to the session.

It works like a subagent that already knows the project, at cache-read prices. The tools:

| Tool | What it does |
|---|---|
| `cache_status` | Whether a warm base exists for the project |
| `cache_warm` | Build the base now, so the next forks are cheap |
| `cache_run` | Run up to 5 tasks as read-only forks and return the replies (at most 20 turns per task, 10 minutes per call) |
| `cache_open_command` | The build and fork commands that open an interactive fork in a terminal, on a read-only base of its own; starts nothing |

MCP forks are always read-only and cannot start further forks.

### 4. Use it in your own scripts and skills

Anything that starts `claude -p` several times on the same project can start from the base instead. `--json` returns each task's reply and its record, including the fork's session ID:

```bash
faber-cache run --json "Round 1: review the PRD in docs/features/01/prd.md"
# -> [{ "reply": "...", "record": { "session": "<id>", "readShare": 0.97, ... } }]
```

A multi-round loop (a review discussion between two agents, for example) starts its first round as a fork and continues the same session with Claude Code's own resume:

```bash
claude -p --resume <id> "Round 2: here are my answers to your findings ..."
```

Later rounds of one session are already cached by Claude Code, so the saving is in the first round. It grows when you start several discussions or reviewers on the same project in the same hour, because they all fork one base. This only helps a Claude Code reviewer: an Antigravity reviewer cannot fork the base.

### 5. See and trim what loads into every session

```bash
faber-cache context
```

Lists everything Claude Code loads before your first message (settings, built-in tools, MCP servers and their tools, plugins, skills, agents, memory files) with its size, largest first, read from a `/context` run that makes no model call and costs nothing. Settings, built-in tools, MCP servers/tools and plugins can be toggled with Space; Enter shows the exact change to your settings file and saves it only after you confirm (a backup goes to `~/.faber/cache/context/backups/` first, and the command verifies the result by reading Claude Code again).

- `--list` and `--json` print the same content and change nothing; `--scope user|project|local` picks the settings file a save writes (default `user`); `--surface cli|desktop` hides the other surface's items.
- Items only the desktop app adds (for now `Artifact`, about 12K tokens) are marked `(desktop only)`; turning them off is written to your settings but cannot be checked from the CLI.
- `--measure [<tool>]` sizes built-in tools by running discovery once without each one (still no model call); sizes are kept per Claude Code version.
- Skills, agents and memory files are shown with their sizes only and are not toggled.

## See what you saved

```bash
faber-cache stats
```

```
~/my-project  (claude, fixed mode, read-only profile)
  runs:   6, 6 of them started from the warm base; 1 base build, 0 warm-ups
  cache:  on average a run read 97% of its project context from cache
  saved:  at least $0.0071 (51%) against sending the context fresh to every run; paid $0.0067
```

The saving shown is a floor. It prices the cached context as if a fresh session had sent it at the plain input price. With a one-hour cache, a fresh session writing that context pays twice the input price. In the example, these same six runs saved 70% when measured directly.

If a run reads less than expected, `faber-cache doctor` says why (a changed tool set, model or Claude Code version, for example).

### Today, this week, and the desktop base

```bash
faber-cache stats --today
faber-cache stats --week
```

Both start with one total for all projects: desktop bases, forks and pings, terminal and runner runs, what the period paid and what it saved, as input-token equivalents and as dollars at list price (with the price table's date). Then one block per project, with the desktop base as its own route. `--json` prints the same as one JSON object; plain `faber-cache stats` keeps its output and adds the desktop route.

Interactive `open` sessions count separately from headless runs. The terminal base row counts setup and ping costs. Interactive savings are unmeasured, even when the first request has usage data. For a cache hit check the prompt cache line in Claude Code’s `/usage`.

The desktop saving comes first as the **starts**: what opening the base, its keep-warm pings and stop, and every fork's first request cost, against the same starts as fresh sessions with the same context (a fresh session reads only the app's shared start from cache and writes the rest). Under it, the **floor** counts only the project packet a fork read from cache instead of sending it fresh, net of loading the packet into the base and of every ping; the app's own shared start is never counted in it. When a base's session file cannot be read, its opening is estimated and marked so. A fork's tokens are read from Claude Code's own session files (token counts, times and IDs only, never message text); a file that cannot be read is counted as unknown and left out. On a subscription plan, list price is a comparison, not a bill.

### Share card

```bash
faber-cache stats --card
```

prints a short anonymous card for the last seven days (or `--today`, `--since`): a few plain lines and one JSON line, with counts, rounded token totals, the starts with the base and as fresh sessions, the saving and dollars at list price. It holds no path, project name, session ID, host or user name, or date of use, and it is checked with the same secret and path scan as the packet. Nothing is sent: the card is shared only by copying it, if and wherever you choose. The JSON line keeps the same fields within a card format version, so cards can be added up.

## When something looks wrong

FaberSEP Cache watches the signals it has and says so when a cache it believed warm was not read:

- **Terminal:** a run whose first request reads much less than the key's earlier runs (at least half the packet less) marks the key **broken**; a Claude Code update marks it **likely dropped**. `run` prints one warning line on standard error, `--json` gains a `health` field, and `status` shows the state in place of "likely warm until".
- **Desktop app:** a fork whose first request writes the whole packet again inside the base's likely-warm time marks the base **broken**; an app update marks it **likely dropped**; a changed packet shows as **stale**. The status band shows it, with a keep-warm failure too.

Every warning ends with `Report it: faber-cache report`. That command writes a redacted report (no project names or paths, no prompts or file contents, no e-mail or user names, secrets replaced), shows it in full, and opens a GitHub issue only if you answer yes (through `gh`, or a prefilled link). `faber-cache report --print` only writes and prints it. In the desktop app, `/faber-cache-report` does the same. Nothing is ever sent on its own.

## When it does not help

- **One task, once.** Building the base costs about one normal run, so a single task costs a little more (10 to 60% more in our runs). From the second task in the same hour it is cheaper.
- **Tiny context.** With a few hundred tokens of project files there is little to save.
- **Long gaps.** With a one-hour cache, a base idle for more than about 55 minutes is rebuilt. [Check your cache lifetime](#cache-lifetime).

## How long to keep one session

A long task fills its session, and at some point you may want a fresh one for it: Claude Code's automatic compaction is near, the work moved to a new stage, or a clean start is simply easier. When that happens is your call; the tool shows the context size and sets no point.

- **New task: new fork.** Start every unrelated task as a new fork of the base, however small the current session is. It reads the base from cache and carries nothing it does not need.
- **Same task, fresh session: hand it off.** Run `/faber-handoff`, start a new fork of the base (or `/clear` in the terminal), and run `/faber-continue` there. The new session holds the project files whole, because it starts from the base, and goes on from a short summary of where the task stands. This is the same thing as updating the task's card and saying "continue from where we left off" in a new session.
- **Leave the base's files out of the summary.** The new fork already holds everything the base loaded (master PRD, architecture) and everything the app loads by itself (`CLAUDE.md`, `AGENTS.md`, the memory index), and reads them from cache. A summary that repeats them pays for them again. It should hold only the task: the goal, the decisions and why, what is done and where, the open steps, and facts found on the way that are in no file. Name a file by its path; do not paste it.
- **Keep the summary short.** It should say where the task stands, not retell it: 2K to 3K tokens is enough.
- **Detail-heavy work stays in its session.** A task whose result depends on many small details (every line of a long document, many files read in full) loses some of them in any summary: no summary, hand-off or `/compact`, knows which detail matters. Keep such a task in one session.

### Moving on, in the terminal and in the desktop app

| | Terminal (`faber-cache open`) | Desktop app (morning base) |
|---|---|---|
| New session for the same task | `/clear` in the same session, or a new `faber-cache open` | The app's **Fork** on the **base**, not on the long fork |
| What the new session reads from cache | The terminal base, which holds the project files in its system prompt | The whole base |
| `/compact` | Keeps the project files (measured, Claude Code 2.1.345): they are in the system prompt, and the first request after `/compact` or `/clear` reads them from cache like a new session. A `/compact` with your own instructions works, but `/faber-handoff` gives a summary file and keeps the cached files out of it | **Do not use it** (measured, 2026-12-18). It summarizes the whole history, and in a fork the history starts with the base, so the master PRD and architecture the base loaded become a few lines of summary: the model can no longer quote them, and the compacted session no longer starts from the warm base. A hand-off to a new fork of the base keeps both |

Claude Code's automatic compaction starts near the model's context limit; in a desktop fork it drops the project files just like `/compact`, so hand off before it if the task goes on. Both rows are measured ([terminal](research/2026-12-12-feature08-terminal-gates.md), [desktop](research/2026-12-18-desktop-guard-and-compact-gates.md)).

### Hand-off skills

The FaberSEP Cache Claude plugin (`faber-cache-desktop`, which Claude Code loads in the terminal as well as in the desktop app) has two skills for this:

- `/faber-handoff` writes a short summary of the task (2K to 3K tokens) to a new file in `~/.faber/cache/handoffs/` and tells you its path and the next step. The summary holds the goal, the decisions and why, the current state (what changed, where, the branch or PR), the open steps and facts found that are in no file. **It never includes the files every new session already has from cache:** the packet's files (master PRD, architecture) and the files Claude Code loads by itself (`CLAUDE.md`, `AGENTS.md`, the memory index). It names them when it needs to. In a desktop base it is refused: work happens in forks.
- `/faber-continue`, run as the first message of the new session (after `/clear` in the terminal, in a new fork of the base in the app), reads the newest summary of the project (or `/faber-continue <id>`), removes it once read, and names the task and its first open step. In the app it also names the session `<task> (cont.)`.
- A summary nobody continued is removed after 7 days, by the next `faber-cache handoff`, `desktop-base` or `open`. No daemon runs for it.

Both use the `faber-cache handoff` command: `--project .` gives a new file's path and the leave-out list, `--latest` or `--id <name>` gives an existing one, and `--done <name>` removes one.

**The context size.** In the desktop app the status band shows a fork's context (its last request), for example `context ~120K`. In the terminal `faber-cache open` sets `faber-cache statusline` as the status line of its own session, unless you have a status line of your own; then call `faber-cache statusline` from your script with the same JSON input to get the line. Neither shows a hand-off point or a warning, and a `handoffWarnAt` setting from an earlier version has no effect. Keeping the session, handing it off, or keeping it warm over a break with `/faber-cache-keep-warm`, stays your choice.

## How it works

1. **Base.** The context files go into one headless session. Claude Code caches its prompt for one hour.
2. **Fork.** Each task resumes the base as a new session (`claude --resume <base> --fork-session`). Its first request starts with exactly the base's prompt, so the context is read from cache.
3. **Key.** A base is reused only while nothing that changes the prompt has changed: the context files, model, tools, profile, mode or Claude Code version. Change a file and the next task builds a new base.
4. **Warm-up.** In `default` mode the base is forked once with a short message before tasks fork that warm-up. Forks of the base itself would read only about 70% of it.

| Mode | System prompt | Used by |
|---|---|---|
| `fixed` | a short fixed prompt, no user settings | `run` (default), MCP |
| `default` | Claude Code's own prompt and your settings | `run --mode default`, when tasks need your hooks, MCP servers or skills |

`open` has a route of its own: a terminal base per project, model and packet, forked by every `open` and kept warm by a watcher ([Terminal](#terminal), [spec](features/11-terminal-base-route/prd.md)).

Details: [architecture](architecture.md), [spec](features/01-shared-base-sessions/prd.md).

## Choose what goes into the packet

The packet is an ordered snapshot of shared files. By default Cache looks for the optional FaberSEP Memory index (`~/.config/faber-memory/state/MEMORY.md`), `AGENTS.md`, `CLAUDE.md`, their project `@import`s, `docs/master-prd.md` and `docs/architecture.md`. Default docs need no link in `CLAUDE.md`, and ordinary Markdown links (`[Design](docs/system-design.md)`) are not treated as `@import`s. Run `faber-cache init` or `faber-cache status` to review selected, assumed app-loaded, skipped and excluded files before starting a base.

Project files and their imports must resolve to regular files inside the project. This includes links and nested imports. To share a document outside the folder, name the file directly in your local `packet` list in `~/.faber/cache/config.json`, for example `~/shared/domain.md`. The default memory index and explicitly selected documents still go through the same exclusions and secret/machine-path scan.

**Example for a project with differently named docs (such as `docs/system-design.md` and `docs/business-rules.md`)**

1. Run `faber-cache init` in the project folder. In an interactive terminal, toggle discovered documents with **Space** and press **Enter** to save them.
2. Or add them directly from any shell (non-interactive safe):

   ```bash
   faber-cache packet add docs/system-design.md docs/business-rules.md
   faber-cache status
   ```

3. Manual config fallback: open `~/.faber/cache/config.json`, find the entry for the project folder printed by `init`, and set its `packet` list while keeping any other entries you need:

   ```json
   { "packet": ["CLAUDE.md", "docs/system-design.md", "docs/business-rules.md"] }
   ```

4. Run `faber-cache status` to confirm `Desktop base: Ready`, then start a new base.

The desktop builder omits entry files (`CLAUDE.md`, `AGENTS.md`, `CLAUDE.local.md`), their `@import`s and the memory index on the assumption that the app loads them. [Claude Code’s instruction settings](https://code.claude.com/docs/en/memory) determine whether it loads `AGENTS.md` alongside `CLAUDE.md`. Import `@AGENTS.md` from `CLAUDE.md` if needed. In the terminal, `open` excludes the packet’s entry files from automatic loading to avoid duplicates, so a memory-only or `CLAUDE.md`-only packet is still valid for terminal use even when desktop needs a shared document.

Two things to know about saved lists:

- **Per-folder scope (including git worktrees):** `~/.faber/cache/config.json` keys packet lists by the exact folder path shown by `init` and `status`, so a git worktree needs its own `faber-cache packet add` run in that worktree folder.
- **Once saved, defaults are explicit:** `faber-cache init` leaves `packet` unset until you select files, so newly added default docs (`docs/architecture.md`, `docs/master-prd.md`) are picked up live. Once `packet add` (or interactive selection) saves a custom list, future docs are added explicitly with `faber-cache packet add`.

Pick the place for an extra file by who needs it:

- **Every task:** add it to the packet with `faber-cache packet add <file>` in that folder. The next base or `open` writes the packet once; a base started before shows as stale.
- **Every session, forks or not:** import it from `CLAUDE.md` (`@docs/glossary.md`). The app loads it everywhere, and the packet leaves it out.
- **One task:** read it in that fork only.

Files read into a session before `/faber-cache-base` reach its forks for that day, but they are not tracked: no stale mark when they change, not counted in the saving, not in tomorrow's base. Additional `faber-cache packet` subcommands (`list`, `remove`, `reset`) and one shared list across git worktrees are planned in [feature 10](features/10-packet-files/prd.md) (draft).

## Files

Everything lives in `~/.faber/cache` (or `$FABER_CACHE_HOME`): `config.json`, `terminal-bases.json` (terminal bases and watchers), `registry.json` (fork-route bases), `packets/`, `locks/`, `records/`, `health.json`, `errors.jsonl` and `reports/`. Nothing is written inside your project, and engine sessions are never deleted.

## Status

Claude Code, terminal and desktop app: the terminal base route for `open` with its keep-warm watcher, headless `run` tasks, the desktop base with keep-warm, usage stats and the share card, session hand-off that keeps the project files whole, and cache health. `faber-cache doctor` shows what is measured for your Claude Code version. Antigravity runs work without a saving; Codex showed no saving in its measurement and has no adapter.

## Updating

The recommended way to update both the npm package and the installed desktop plugin together:

```bash
faber-cache update --check   # inspect only: prints running vs. latest versions (exit 0 up to date, 1 update available, 2 offline)
faber-cache update           # installs @fabersep/cache@latest (npm global) and updates the installed desktop plugin
```

If you installed `faber-cache` with pnpm, yarn, Volta, `npx`, or in a non-writable global folder, `faber-cache update` changes nothing and prints the exact command to run instead. If Claude Code or the desktop plugin is not installed, the plugin step is skipped cleanly.

After an update, open a fresh desktop session (and restart any open terminal sessions) and start a new base with `/faber-cache-base`. An already-running base keeps the older plugin until you start a new one. Your `~/.faber/cache` configuration, registry and records stay untouched. If you registered the MCP server (`faber-cache mcp`), start a new Claude Code session so it picks up the new version.

A terminal keep-warm watcher keeps running the old version until it ends; `faber-cache keep-warm stop --all` stops it, and the next `faber-cache open` starts a new one.

**Manual update commands**

```bash
npm install -g @fabersep/cache@latest
claude plugin marketplace update fabersep-cache
claude plugin update faber-cache-desktop@fabersep-cache
faber-cache --version
faber-cache doctor
```

If the plugin still behaves like an older release after the update, reinstall it:

```bash
claude plugin uninstall faber-cache-desktop@fabersep-cache
claude plugin install faber-cache-desktop@fabersep-cache
```
