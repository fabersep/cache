# FaberSEP Cache Desktop Plugin (`faber-cache-desktop`)

Separate Claude plugin for the Claude desktop app (Code tab). Provides the `/faber-base` skill to start a morning base session that holds a project's desktop packet in prompt cache.

## Requirements

- `@fabersep/cache` (`faber-cache` CLI on `PATH`): `npm install -g @fabersep/cache`

## Behavior

- `/faber-base` calls `faber-cache desktop-base` to render the desktop packet (Feature 05 packet minus files the app already auto-loads) into `Read`-sized files, records the base in `~/.faber/cache/desktop-bases.json`, reads each file into the session, and prints the one-line usage note.
- Removing this plugin removes the `/faber-base` skill; all records under `~/.faber/cache` stay intact and remain visible in `faber-cache status`.
