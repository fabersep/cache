---
name: faber-cache-keep-warm
argument-hint: "[HH:MM|no]"
description: Keep the current Claude desktop session warm in the prompt cache, with no packet, until a chosen time (FaberSEP Cache). Use before a long break in a long session.
---

# faber-cache-keep-warm — Keep Any Desktop Session Warm

Usage: `/faber-cache-keep-warm` (the default span), `/faber-cache-keep-warm 18:00`, or `/faber-cache-keep-warm no` (stop).

Keeps **this** session's cache warm with no packet: nothing is loaded or read. The session is recorded as a base with no packet, so its forks read its whole context from cache, and the same watcher as `faber-cache-base` pings it after 50 idle minutes until the end time.

## Step 1: Check `faber-cache`

Run:

```bash
faber-cache --version
```

(This works in every shell the app uses, on macOS and Windows; a "command not found" or "not recognized" error means it is not installed.)

If `faber-cache` is not installed:
- Print:
  `faber-cache is not installed or is too old for this plugin. Install or update it with: npm install -g @fabersep/cache`
- **Stop immediately.** Record nothing.

## Step 2: Record this session

Run one command in the project folder, passing the model ID you are running on:

```bash
faber-cache desktop-keep-warm-session --project . --model <your-model-id>
```

If it fails with `unknown command`, the installed `faber-cache` is too old: print the install line from Step 1 and stop. Otherwise it prints one line: either that this session was recorded as a base with no packet, or that it is already a base, in which case only its keep-warm end time changes. Read no file.

## Step 3: Plan keep-warm and start the watcher

The end time comes from the skill's argument (`$ARGUMENTS`): none means `default` (the `keepWarmHours` setting in `~/.faber/cache/desktop-plugin.json`, 4 hours unless changed), a time such as `18:00` means that time (local, 24-hour), and `no` (or `off`) turns keep-warm off.

1. Run `faber-cache desktop-keep-warm-plan --until <default|HH:MM|no>`.
2. If the answer is `no` or the plan reports `keep-warm off`, relay any reason in the final reply, start no watcher and go to Step 4.
3. If the command refuses the time (it has already passed or is not a time), tell the developer, start no watcher, and say they can run the skill again with a future time.
4. If a watcher started by this skill or by `faber-cache-base` is already running in this session, do not start a second one: it picks up the new end time by itself. Otherwise start the watcher as a background command (`run_in_background: true`):
   ```bash
   faber-cache desktop-watch
   ```
5. **Handling watcher exits (answer is in the exit code — do NOT read the watcher's output file):**
   - **Exit code `0` (ping):** Start the same `faber-cache desktop-watch` command in the background again, then reply briefly (`ping`).
   - **Exit code `3` (stop):** Start nothing and reply briefly (`keep-warm stopped`).
   - **Any other exit code (failure):** Do **not** restart the watcher. Run `faber-cache desktop-watcher-error --code <exit-code>` and reply that keep-warm stopped with an error.

## Step 4: Report once

Reply concisely in **one** message, and ask nothing:
1. Keep-warm: the end time, the estimated cost of one ping and of a fully idle span until the end time next to the cost of writing this session again (marked as estimated; it is worked out from this session's own size when known), and the keep-awake note from the plan. If keep-warm is off, say so in one line.
2. How to stop or change it: run `/faber-cache-keep-warm no` (or a new time) here.
