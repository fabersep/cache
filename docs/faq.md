# FaberSEP Cache: questions and answers

> Short answers, each with a link to the details. Prices are Claude Opus 5.5 list prices; on a subscription the same tokens count against your usage limits instead.

## What it does

**What exactly does it save?**
A warm fork can cut the cost of reloading shared context. On one day, desktop forks cost a median $0.04 in first-request input against $0.35 for a modeled fresh start with the same context. [What it saves](savings.md)

**Then why does the whole day cost less too?**
Including the work itself, that day cost 3% less in the terminal and 8% less on desktop than a model of fresh sessions for every task. Against one long session the modeled difference was 28% and 33%. Shorter sessions account for much of that difference. [Benchmark](benchmark.md#what-changes-when-setup-is-included)

**Doesn't Claude Code cache this already?**
Claude Code caches matching prefixes. In our tests, fresh sessions shared the app’s start but rewrote documents loaded after different first messages. Forking a warm base lets those documents share a prefix too. [How it works](how-it-works.md#the-idea-in-one-minute)

**Should I turn on `excludeDynamicSystemPromptSections`?**
Yes. It keeps the folder, date and git status out of Claude Code's system prompt, so that part reads from cache across folders and days. It does not make your project files shared between sessions; the base does that. `faber-cache context` shows and sets it. [Reference](reference/claude-code/exclude-dynamic-system-prompt-sections.md)

**How much do I save on my project?**
It grows with your project context. Each 10K tokens of project files costs about $0.08 to write in a fresh session and about $0.002 to read in a fork. A project with 40K of context saves about 90% per start; one with 5K about 55%, because the fork's own part and the app's start stay the same. `faber-cache status` shows your packet's size; `faber-cache stats --today` counts terminal opens and estimates desktop and headless savings.

**Is my project too small for it?**
With only a few hundred tokens of shared files there is little to save. In the [desktop example](savings.md#session-starts-in-a-day), two starts with all-day keep-warm cost more than two fresh sessions.

## Every day

**What do I do every morning?**
Desktop app: run `/faber-cache-base 18:00` in a new session of the project, then use **Fork** for every task. Terminal: run `faber-cache open` for every task. [User guide](guide.md)

**I opened a new session without Fork. Does it use the base?**
No. A session started with the app's new-session button reads only the app's own start. Close it and fork the base instead.

**I edited a project file during the day.**
The base keeps the morning copy and the status band shows it as stale. Forks still read the current file when they open it. For a fresh start, run `/faber-cache-base` in a new session. In the terminal the next `faber-cache open` builds a new base by itself.

**Can a fork use another model or effort?**
Another model writes the whole base again (the cache is per model). Another effort still read the base on Haiku 5.5, but other models may keep one cache per effort. Keep forks on the base's model and effort.

**Can I fork a fork?**
Yes. It reads everything before it from cache. Running `/faber-cache-base` in a fork makes it a sub-base that loads nothing again.

**What happens over lunch or a long meeting?**
With a one-hour cache, keep-warm pings after 50 quiet minutes. On a five-minute cache, disable keep-warm to avoid paying for a rewrite. [Check the lifetime](guide.md#cache-lifetime).

**Will my Mac stay awake?**
Yes, until the keep-warm end time, so the base survives. `--no-keep-awake` on `faber-cache open`, or `"keepAwake": false` in `~/.faber/cache/desktop-plugin.json`, turns that off.

**A task keeps going and the session gets long. What then?**
When you want a fresh session for the same task, run `/faber-handoff`, fork the base again (or `/clear` in the terminal) and start with `/faber-continue`. The new session holds the project files whole; a desktop `/compact` loses them. When to move on is your call (the status band shows the context size), and a task that depends on many small details should stay in its session. [How long to keep one session](guide.md#how-long-to-keep-one-session)

**Can I run several tasks at once?**
In the terminal, `faber-cache run` runs headless tasks as forks of one base, four at a time; a Claude Code session can also hand read-only tasks to it through the MCP server. [Terminal guide](guide.md#2-run-headless-tasks-several-at-once)

**A fork shows a new message "just now" about a background command. Did something run?**
No. While keep-warm is on, the base's watcher runs as a background command, so every fork copies a record of it starting but never of it ending. Claude Code adds a note about it to the fork when you fork ("This conversation is a copy") and again after the app restarts ("stopped", "No completion record was found"). The note makes the fork look newly active, but nothing ran: no model request, no usage, and the fork's cache is not warmed. The status band shows the fork's real cache state. The note comes from Claude Code, not from Cache, and you can ignore it.

**How do I know it works?**
The desktop status band shows whether the base is likely warm, its pings and forks, and what each fork read from cache. `faber-cache stats --today` shows the day's cost and saving; `faber-cache doctor` explains a fork that read less than expected.

## Less to load in the first place

**How do I make every session smaller?**
Run `faber-cache context`. It lists everything Claude Code loads before your first message (built-in tools, MCP servers and their tools, plugins, skills, memory files) with its size, largest first, and turns items off or on in your settings after showing the change. For example, the desktop-only `Artifact` tool is about 12K tokens in every session. Fewer tools also means a smaller base. [Guide](guide.md#5-see-and-trim-what-loads-into-every-session)

## Teams and privacy

**What does a team save?**
The [team projections](savings.md#team-projections) extrapolate one desktop workload. Each developer maintains a separate base.

**What do teammates get when I install it?**
Nothing, unless they install it too. It writes nothing into your repository. [Trust, privacy and cost](trust-privacy-cost.md#6-what-do-teammates-get)

**Does anything leave my computer?**
Claude Code sends the selected files to your configured provider. Cache keeps local copies and usage records. A public report requires confirmation. [Trust, privacy and cost](trust-privacy-cost.md)

**Do I need an API key or an account?**
No. It uses your Claude Code login. There is no server and no background service other than the keep-warm watcher you start.

**How do I remove it?**
Stop keep-warm, uninstall the plugin and the npm package, then delete `~/.faber/cache` if you want. [Removal steps](trust-privacy-cost.md#5-what-remains-after-removal)

## Other tools

**Does it work with Antigravity or Codex?**
Not today: neither reads a forked session's project context from cache. [Other engines](other-engines.md)

**Why not just do it by hand?**
You can, and it works. [What goes wrong by hand](why-not-by-hand.md)
