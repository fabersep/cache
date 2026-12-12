# FaberSEP Cache Desktop Plugin (`faber-cache-desktop`)

Separate Claude plugin for the Claude desktop app (Code tab). Provides the `/faber-cache-base` skill to start a morning base session that holds a project's desktop packet in prompt cache, a `UserPromptSubmit` hook to track base and fork activity, and an optional `AbovePrompt` status band mod.

## Requirements

- `@fabersep/cache` (`faber-cache` CLI on `PATH`): `npm install -g @fabersep/cache`

## Install

```
/plugin install faber-cache-desktop --marketplace fabersep/cache
```

## Behavior

- `/faber-cache-base` calls `faber-cache desktop-base` to render the desktop packet (Feature 05 packet minus files the app already auto-loads) into `Read`-sized files, records the base in `~/.faber/cache/desktop-bases.json`, reads each file into the session, turns keep-warm on (default span `keepWarmHours`, 4 hours; `/faber-cache-base 18:00` for an end time, `/faber-cache-base no` for off), and reports once with the one-line usage note.
- `hooks/status-band.mjs` is an optional display-only mod (`AbovePrompt`) that draws only in a recorded base or a known fork, reading `~/.faber/cache/desktop-bases.json` through `$.fs.read`. The base line shows the likely-warm end time (local clock time, marked `~`), keep-warm with its ping count, and the number of forks; a fork line shows what its first request read from cache, the session's read, write and uncached totals, and its likely-warm end time. Past that time the line starts with a warning mark in the warning color. It never uses `statusLine` and never modifies prompts, tools, or context.
- A `Stop` hook (`faber-cache desktop-hook-stop`) sums a base's or fork's own requests from its transcript at the end of each turn and keeps them in the records, so the band's numbers survive an app restart. Other sessions are ignored.
- Removing this plugin removes the `/faber-cache-base` skill, hooks, and status band; all records under `~/.faber/cache` stay intact and remain visible in `faber-cache status`.
