---
name: faber-handoff
description: Write a short summary of the current task so a fresh session (a new fork of the desktop base, or /clear in a faber-cache open terminal session) can continue it from the cached project context (FaberSEP Cache). Use when the same task goes on and the developer wants a fresh session that keeps the project's files whole (a desktop /compact loses them).
---

# faber-handoff — Hand Off a Long Task

Writes a 2K to 3K token summary of **this** task to a file, so a new session that already reads the project context from cache can go on with it after `/faber-continue`. Works in the terminal and in the desktop app.

## Step 1: Get the file path and the leave-out list

Run in the project folder:

```bash
faber-cache handoff --project .
```

- If `faber-cache` is missing, or the command fails with `unknown command`, print `faber-cache is not installed or is too old for this plugin. Install or update it with: npm install -g @fabersep/cache` and stop.
- If it exits with an error (for example: this session is a desktop base, which needs no hand-off), show the error and stop. **Write nothing.**

On success it prints:
- `path:` the file to write (the folder exists, the file does not)
- `id:` the hand-off's name
- `leave out:` files the new session already holds and reads from cache
- `next step:` the step for this surface, in one line
- `removed:` when the file goes away

## Step 2: Write the summary with `Write`

Write the summary to the printed `path`. Aim at 2K to 3K tokens, at most about 4K. Start with a first line `# <task's short name>` (a few words), then these sections:

1. **Goal**: what the task is for, in one or two sentences.
2. **Decisions**: what was decided and why, including the owner's answers.
3. **State**: what is done, what changed and where (file paths, the branch, the PR), what is committed and pushed.
4. **Open steps**: what is left, in order; the first one is where the new session starts.
5. **Facts found**: things that are in no file: commands that worked, causes ruled out, numbers measured.

**Leave out** the content of every file on the `leave out` list (for a FaberSEP project: master PRD, architecture, `CLAUDE.md`, `AGENTS.md`, the memory index). The new session already holds them. You may name such a file or one of its sections. Name every other file by its path, and do not paste file contents or long command output.

## Step 3: Reply

Reply in a few lines:
1. Where the summary is saved: the `path`.
2. That `/faber-continue` in the new session reads it and then removes it, and that a summary nobody continues is removed after 7 days.
3. The `next step` line exactly as printed.
