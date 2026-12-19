---
name: faber-cache-base
argument-hint: "[new] [HH:MM|no]"
description: Start a Claude desktop morning base session that loads the project packet and keeps it warm (on by default; give an end time or `no`) for FaberSEP Cache.
---

# faber-cache-base — Claude Desktop Morning Base

Usage: `/faber-cache-base` (keep-warm for the default span), `/faber-cache-base 18:00`, or `/faber-cache-base no`. A leading `new` (`/faber-cache-base new 18:00`) starts a base even when another base of this project is active; it is dropped before the end time is read.

Load the project's desktop packet into this session so every fork made from it reads the whole prefix from cache.

## Step 1: Check `faber-cache`

Run:

```bash
faber-cache --version
```

(This works in every shell the app uses, on macOS and Windows; a "command not found" or "not recognized" error means it is not installed.)

If `faber-cache` is not installed, or if its version is older than `0.5.0`:
- Print:
  `faber-cache is not installed or is too old for this plugin. Install or update it with: npm install -g @fabersep/cache`
- **Stop immediately.** Do not record a base or read any packet files.

## Step 2: Render the desktop packet and record the base

Run one command in the project folder, passing the model ID you are running on (the desktop `SessionStart` hook does not report the model, so this session reports it):

```bash
faber-cache desktop-base --project . --model <your-model-id>
```

If this command fails, show its guidance and stop before planning keep-warm.

`faber-cache` reads `CLAUDE_CODE_SESSION_ID` and `CLAUDE_CODE_HOST_SESSION_ID` from the command environment and records the base. A base is known by this session: running the skill again here refreshes this session's base, and bases of other sessions are never replaced. Standard output is **only** the list of rendered packet file paths, one per line. Notes come as separate lines that do not start with `/`:
- `sub-base of base <id> (started HH:MM): ...` — this session is a fork of a base, so the packet is already in its context. No file is listed: **read no file** and go on to Step 4.
- `warning: a base of this project on <model> was already active (...)` — keep the line for the reply in Step 6. The base is recorded anyway.
- `title: <title>` — the title for Step 5.
- `update: <text>` — an available update note (optional); repeat `<text>` once in the reply in Step 6.

## Step 3: Read every listed packet file

Call `Read` on **every** file path printed by `faber-cache desktop-base` (each line that starts with `/`), in order, so the packet content becomes part of this session. If no path was printed (a sub-base), read nothing.

The first file's header lists:
- `Packet files:` — the files loaded from the desktop packet
- `Loaded by the app (assumed, check your instruction settings):` — the entry files (`CLAUDE.md`, `AGENTS.md`, imports, memory index) that the packet assumes the app loaded

## Step 4: Turn keep-warm on (on by default)

Keep-warm is **on by default**. The end time comes from the skill's argument (the text after the command: `$ARGUMENTS`, with a leading `new` removed):

- **No argument:** use `default` (the `keepWarmHours` setting in `~/.faber/cache/desktop-plugin.json`, 4 hours from now unless changed).
- **A time** such as `18:00`: use that time (local, 24-hour).
- **`no`** (or `off`): keep-warm stays off.

The keep-warm commands find this session's base by themselves (through `CLAUDE_CODE_SESSION_ID`), so no base ID is needed, and the watcher uses the end time the plan recorded.

1. Run `faber-cache desktop-keep-warm-plan --until <default|HH:MM|no>`.
2. If the answer is `no` or the plan reports `keep-warm off`, relay any reason in the final reply, start no watcher and go to Step 5.
3. If the command refuses the time (it has already passed or is not a time), tell the developer, start no watcher, and say they can run the skill again with a future time.
4. Otherwise start the watcher as a background command (`run_in_background: true`):
   ```bash
   faber-cache desktop-watch
   ```
5. **Handling watcher exits (answer is in the exit code — do NOT read the watcher's output file):**
   - **Exit code `0` (ping):** Start the same `faber-cache desktop-watch` command in the background again, then reply briefly (`ping`).
   - **Exit code `3` (stop):** Start nothing and reply briefly (`keep-warm stopped`).
   - **Any other exit code (failure):** Do **not** restart the watcher. Run `faber-cache desktop-watcher-error --code <exit-code>` and reply that keep-warm stopped with an error.

## Step 5: Name the session

Set this session's title to the `title:` line from Step 2 (for example `Base · Opus 5.5 · 12.12 09:14 · cache`) with the app's own session title tool. It may be a deferred tool: load it first (tool search for "session title"). If no such tool is available, keep the app's title and add one line to the reply: `The session title could not be set (no title tool in this session).` The base works the same either way.

## Step 6: Report once

Reply concisely in **one** message, and ask nothing:
1. Which files the app is assumed to load and which files came from the desktop packet. If both entry files are listed, explain that loading `AGENTS.md` alongside `CLAUDE.md` depends on instruction settings or an `@AGENTS.md` import. For a sub-base, say instead that it is a sub-base of the named base and that no file was read.
2. If Step 2 printed a `warning:` line: say that a base of this project and model was already active (its start time), that this session is a base anyway, and that forking that base gives the same start.
3. Keep-warm: the end time, the estimated cost of one ping and of a fully idle span until the end time next to the cost of writing the base again (marked as estimated), and the keep-awake note from the plan (on macOS by default the computer stays awake until the end time; `keepAwake: false` in `~/.faber/cache/desktop-plugin.json` turns it off). Add: to stop or change it, run `faber-cache desktop-keep-warm-plan --until no` (or a new time) here. If keep-warm is off, say so in one line.
4. For a five-minute cache, say that a fork after five idle minutes can write the context again. Otherwise give this exact one-line usage note for the assumed one-hour cache:
   `Fork this base for each task (keep forks on this base's model and effort); a new fork inside the hour keeps it warm; a new session without Fork does not use it.`
5. If Step 2 printed an `update: <text>` line, include `<text>` once in the reply.
