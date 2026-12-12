---
name: faber-continue
argument-hint: "[hand-off id]"
description: Continue a task handed off with /faber-handoff, as the first message of a fresh session (a new fork of the desktop base, or after /clear in a faber-cache open terminal session) (FaberSEP Cache).
---

# faber-continue — Continue a Handed-off Task

Usage: `/faber-continue` (the project's newest hand-off) or `/faber-continue <id>` (a given one).

## Step 1: Find the hand-off

Run in the project folder, with `--id <id>` when the developer gave one (`$ARGUMENTS`), else `--latest`:

```bash
faber-cache handoff --latest --project .
```

- If `faber-cache` is missing, or the command fails with `unknown command`, print `faber-cache is not installed or is too old for this plugin. Install or update it with: npm install -g @fabersep/cache` and stop.
- If it says there is no hand-off for this project, say so in one line and stop.

It prints one line: the path of the hand-off file.

## Step 2: Read it

Call `Read` on that path. If the read fails, report the error and stop: **do not** remove the file.

## Step 3: Remove the used hand-off

Only after the `Read` succeeded, run:

```bash
faber-cache handoff --done <path> --project .
```

The content is now in this session, and a later `--latest` cannot pick the same summary again.

## Step 4: Name the session (desktop app only)

In the desktop app, set this session's title to the task's short name from the summary's first line followed by ` (cont.)` (for example `fix keep-warm lapse (cont.)`) through the app's session title tool; it is a deferred tool, so load it first. If the tool is not available, keep the title and say nothing about it. In the terminal, set nothing.

## Step 5: Reply

Reply in one line: which task this session continues and the first open step. Then wait for the developer, or start on that step if the summary says to go on without asking.
