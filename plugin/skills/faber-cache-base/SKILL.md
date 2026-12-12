---
name: faber-cache-base
argument-hint: "[HH:MM|no]"
description: Start a Claude desktop morning base session that loads the project packet and keeps it warm (on by default; give an end time or `no`) for FaberSEP Cache.
---

# faber-cache-base — Claude Desktop Morning Base

Usage: `/faber-cache-base` (keep-warm for the default span), `/faber-cache-base 18:00`, or `/faber-cache-base no`.

Load the project's desktop packet into this session so every fork made from it reads the whole prefix from cache.

## Step 1: Check `faber-cache`

Run:

```bash
command -v faber-cache && faber-cache --version
```

If `faber-cache` is not installed, or if its version is older than `0.5.0`:
- Print:
  `faber-cache is not installed or is too old for this plugin. Install or update it with: npm install -g @fabersep/cache`
- **Stop immediately.** Do not record a base or read any packet files.

## Step 2: Render the desktop packet and record the base

Run one command in the project folder, passing the model ID you are running on (the desktop `SessionStart` hook does not report the model, so this session reports it):

```bash
faber-cache desktop-base --project . --model <your-model-id>
```

`faber-cache` reads `CLAUDE_CODE_SESSION_ID` and `CLAUDE_CODE_HOST_SESSION_ID` from the command environment, records the base (replacing any earlier base for this same project and model, while keeping bases on other models separate), and prints **only** the list of rendered packet file paths, one per line.

## Step 3: Read every listed packet file

Call `Read` on **every** file path printed by `faber-cache desktop-base`, in order, so the packet content becomes part of this session.

The first file's header lists:
- `Packet files:` — the files loaded from the desktop packet
- `Loaded by the app (not duplicated here):` — the entry files (`CLAUDE.md`, `AGENTS.md`, imports, memory index) that the desktop app already loaded automatically

## Step 4: Turn keep-warm on (on by default)

Keep-warm is **on by default**. The end time comes from the skill's argument (the text after the command: `$ARGUMENTS`):

- **No argument:** use `default` (the `keepWarmHours` setting in `~/.faber/cache/desktop-plugin.json`, 4 hours from now unless changed).
- **A time** such as `18:00`: use that time (local, 24-hour).
- **`no`** (or `off`): keep-warm stays off.

The keep-warm commands find this session's base by themselves (through `CLAUDE_CODE_SESSION_ID`), so no base ID is needed, and the watcher uses the end time the plan recorded.

1. Run `faber-cache desktop-keep-warm-plan --until <default|HH:MM|no>`.
2. If the answer is `no`, start no watcher and go to Step 5.
3. If the command refuses the time (it has already passed or is not a time), tell the developer, start no watcher, and say they can run the skill again with a future time.
4. Otherwise start the watcher as a background command (`run_in_background: true`):
   ```bash
   faber-cache desktop-watch
   ```
5. **Handling watcher exits (answer is in the exit code — do NOT read the watcher's output file):**
   - **Exit code `0` (ping):** Start the same `faber-cache desktop-watch` command in the background again, then reply briefly (`ping`).
   - **Exit code `3` (stop):** Start nothing and reply briefly (`keep-warm stopped`).
   - **Any other exit code (failure):** Do **not** restart the watcher. Run `faber-cache desktop-watcher-error --code <exit-code>` and reply that keep-warm stopped with an error.

## Step 5: Report once

Reply concisely in **one** message, and ask nothing:
1. Which files were loaded by the app and which files came from the desktop packet (taken from the first file's header).
2. Keep-warm: the end time, the estimated cost of one ping and of a fully idle span until the end time next to the cost of writing the base again (marked as estimated), and the keep-awake note from the plan (on macOS by default the computer stays awake until the end time; `keepAwake: false` in `~/.faber/cache/desktop-plugin.json` turns it off). Add: to stop or change it, run `faber-cache desktop-keep-warm-plan --until no` (or a new time) here. If keep-warm is off, say so in one line.
3. This exact one-line usage note:
   `Fork this base for each task (keep forks on this base's model and effort); a new fork inside the hour keeps it warm; a new session without Fork does not use it.`
