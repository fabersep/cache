# FaberSEP Cache Desktop Plugin (`faber-cache-desktop`)

Separate Claude plugin for the Claude desktop app (Code tab). Provides the `/faber-base` skill to start a morning base session that holds a project's desktop packet in prompt cache, a `UserPromptSubmit` hook to track base and fork activity, and an optional `AbovePrompt` status band mod.

## Requirements

- `@fabersep/cache` (`faber-cache` CLI on `PATH`): `npm install -g @fabersep/cache`

## Install

```
/plugin install faber-cache-desktop --marketplace fabersep/cache
```

## Behavior

- `/faber-base` calls `faber-cache desktop-base` to render the desktop packet (Feature 05 packet minus files the app already auto-loads) into `Read`-sized files, records the base in `~/.faber/cache/desktop-bases.json`, reads each file into the session, prints the one-line usage note, and offers optional keep-warm.
- `hooks/status-band.mjs` is an optional display-only mod (`AbovePrompt`) that reads `~/.faber/cache/desktop-bases.json` through `$.fs.read` to show likely-warm status (marked not confirmed, then `unknown`), pings, keep-warm end time, and session-reported cache read share when available. It never uses `statusLine` and never modifies prompts, tools, or context.
- Removing this plugin removes the `/faber-base` skill, hooks, and status band; all records under `~/.faber/cache` stay intact and remain visible in `faber-cache status`.
