# FaberSEP Cache Desktop Plugin (`faber-cache-desktop`)

Claude plugin for FaberSEP Cache. Claude Code loads it in the terminal as well as in the desktop app (Code tab). Provides the `/faber-handoff` and `/faber-continue` skills (both surfaces) and, for the desktop app, the `/faber-cache-base` skill to start a morning base session that holds a project's desktop packet in prompt cache, a `UserPromptSubmit` hook to track base and fork activity, and an optional `AbovePrompt` status band mod.

## Requirements

- `@fabersep/cache` (`faber-cache` CLI on `PATH`): `npm install -g @fabersep/cache`

## Install

```bash
claude plugin marketplace add fabersep/cache
claude plugin install faber-cache-desktop@fabersep-cache
```

Restart the Claude desktop app after installing.

## Behavior

The desktop base needs a [shared document](../docs/guide.md#choose-what-goes-into-the-packet) beyond the instruction files. The 50-minute keep-warm schedule assumes a one-hour prompt cache. For a five-minute cache, use `/faber-cache-base no` and leave the standalone keep-warm skill off.

- `/faber-cache-base` calls `faber-cache desktop-base` to render the desktop packet (Feature 05 packet minus files the app already auto-loads) into `Read`-sized files, records the base in `~/.faber/cache/desktop-bases.json`, reads each file into the session, turns keep-warm on (default span `keepWarmHours`, 4 hours; `/faber-cache-base 18:00` for an end time, `/faber-cache-base no` for off), and reports once with the one-line usage note.
- Several bases: a base is known by its session, so bases of other sessions are never replaced; the skill run again in the same session refreshes its base. A base started while another base of the same project and model is active is kept, with a warning. Run in a fork of a base, `/faber-cache-base` starts a sub-base that reads no file (the packet is already there); `faber-cache status` lists bases as a tree. A fork of a fork that is not a base counts as a fork of the nearest base. The base names its session `Base · <model> · <day.month> <HH:MM> · <project>` through the app's title tool, and the hook asks each fork, on its first prompt only, to name itself after its task.
- `/faber-cache-keep-warm` keeps any session warm with no packet (`/faber-cache-keep-warm 18:00`, or `no` to stop): it records the session as a base with no packet and runs the same watcher. Keep-warm estimates use the session's own size once the `Stop` hook has recorded it.
- `hooks/status-band.mjs` is an optional display-only mod (`AbovePrompt`) that draws only in a recorded base or a known fork, reading `~/.faber/cache/desktop-bases.json` through `$.fs.read`. The base line shows the likely-warm end time (local clock time, marked `~`), keep-warm with its ping count, and the number of forks; a fork line shows what its first request read from cache and its likely-warm end time. During a turn it uses each main request's usage as it ends, so the start and the context show before the `Stop` hook records them. Past that time the line starts with a warning mark in the warning color. In a fork, or a base with no packet, it also shows the context (the last request's size) with the session's hand-off point (computed by the `Stop` hook for each session, feature 08 FR-05.5; `handoffWarnAt` in `~/.faber/cache/desktop-plugin.json` replaces it), and at or above the point the hand-off step in the warning color (feature 06 FR-05.6); a base with a packet shows neither. It never uses `statusLine` and never modifies prompts, tools, or context.
- A `Stop` hook (`faber-cache desktop-hook-stop`) sums a base's or fork's own requests from its transcript at the end of each turn and keeps them in the records, so the band's numbers survive an app restart. Other sessions are ignored.
- `/faber-cache-report` runs `faber-cache report --print`, shows the whole redacted report, and opens a GitHub issue with it only after you answer yes to that report (feature 09). When the secret scan cannot run, it offers nothing for sending.
- The hooks also keep each base's health on its record (feature 09): a fork whose first request wrote the packet again inside the base's likely-warm time marks the base broken, a desktop app update marks it likely dropped, and a changed packet marks it stale. The band shows the state (a fork shows a short mark and keeps its own time), then the expiry warning, then the context-size warning, and ends with `Report it: faber-cache report`. A hook that fails logs the error and never blocks the prompt.
- `/faber-handoff` runs `faber-cache handoff --project .`, writes a 2K to 3K summary of the task to the printed file under `~/.faber/cache/handoffs/` (leaving out the packet's files and the files Claude Code loads by itself), and gives the next step: in the app, fork the base; in the terminal, `/clear`. `/faber-continue` reads the newest summary as the first message of the new session, removes it once read, and in the app names the session `<task> (cont.)`. Unused summaries are removed after 7 days by the next `faber-cache handoff`, `desktop-base` or `open` (feature 08).
- Removing this plugin removes the `/faber-cache-base` skill, hooks, and status band; all records under `~/.faber/cache` stay intact and remain visible in `faber-cache status`.
