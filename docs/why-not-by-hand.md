# Why not just do it by hand?

You can. Open a session, read your project files into it, and fork it for every task: the forks read it from cache. That is the core of FaberSEP Cache. What it adds is everything that goes wrong when you do it by hand, each point measured in [the findings ledger](research/README.md).

## In the desktop app

| By hand | With FaberSEP Cache |
| :--- | :--- |
| You pick and read the files every morning. Read one the app already loads and it is sent twice; paste them through a command and the app keeps only a short preview | One command checks the packet for secrets and size, then reads the extra documents. It assumes the app loads both instruction files. Check your [instruction settings and imports](guide.md#choose-what-goes-into-the-packet) |
| With a [one-hour cache](guide.md#cache-lifetime), after an hour with no new fork (lunch, a meeting) the next fork writes the whole base again at 2x. Working on in an open fork does not keep the base warm, only a new fork does | Keep-warm wakes the base only after a quiet gap, for about a tenth of a rewrite, until the time you chose. On a measured day 2 of its 4 pings each saved a full rewrite |
| Cache counts can show a miss without explaining what changed. Possible causes include a model switch, an app update or an edited file | The status band shows the base as **stale**, **likely dropped** or **broken**, and `faber-cache stats` estimates desktop start savings |
| A long task needs a fresh session, and `/compact` drops the project files | The band shows the context size, and `/faber-handoff` moves the task to a new fork of the base, which holds the project files whole |

## In the terminal

| By hand | With FaberSEP Cache |
| :--- | :--- |
| Every new `claude` session writes `CLAUDE.md`, your docs and about 12K of Claude Code's own session context to cache again: 20K to 35K on its first request | `faber-cache open` forks one terminal base per project and model: each new session reads it and writes about 3K, and a watcher keeps it warm through idle gaps, with no session ID to remember |
| A fork of a base by hand (`claude --resume <id> --fork-session`) must find the ID, and forks of a base's very first request read only about 70% of it | `faber-cache open` and `faber-cache run` warm the base once right after building it, so every fork reads all of it |
| Five tasks started at once each write the whole context | `faber-cache run` builds one base, then all five fork it |
| `CLAUDE.md` loaded by Claude Code and the same file in your context are sent twice | The packet's own files are left out of automatic loading for that session |

[Back to the README](../README.md)
