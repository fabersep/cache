# FaberSEP Cache: questions and answers

> Short answers, each with a link to the details. Prices are Claude Opus 5.5 list prices; on a subscription the same tokens count against your usage limits instead.

## What it does

**What exactly does it save?**
The start of each new Claude Code session: the project context it loads (`CLAUDE.md`, `AGENTS.md`, your PRD and architecture notes, the memory index). Measured on a real working day, a session's start cost $0.35 fresh and $0.04 as a fork of the base. What the session then does costs the same either way. [What it saves](savings.md)

**Then why does the whole day cost less too?**
Because a cheap start changes how you work. Without a base, people keep one session open all day; it grows to hundreds of thousands of tokens and every request pays for all of it again. With a base, each task goes in a short new fork. On the measured day that came out 28 to 33% below one long session that compacts at 500K (a model built from that day's request sizes). [Benchmark](benchmark.md)

**Doesn't Claude Code cache this already?**
Only the app's own start (system prompt and tools) is shared between sessions. Your project files come after your first message, which is different in every session, so each session writes them to cache again at twice the input price. Measured with `excludeDynamicSystemPromptSections` on and off: the setting moves about 1K between read and write, and the project files are written again either way. [How it works](how-it-works.md#the-idea-in-one-minute)

**Should I turn on `excludeDynamicSystemPromptSections`?**
Yes. It keeps the folder, date and git status out of Claude Code's system prompt, so that part reads from cache across folders and days. It does not make your project files shared between sessions; the base does that. `faber-cache context` shows and sets it. [Reference](reference/claude-code/exclude-dynamic-system-prompt-sections.md)

**How much do I save on my project?**
It grows with your project context. Each 10K tokens of project files costs about $0.08 to write in a fresh session and about $0.002 to read in a fork. A project with 40K of context saves about 90% per start; one with 5K about 55%, because the fork's own part and the app's start stay the same. `faber-cache status` shows your packet's size; `faber-cache stats --today` shows what your day saved.

**Is my project too small for it?**
With a few hundred tokens of project files there is little to save. The base itself pays back at the second session of the day on a measured 40K to 65K context.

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
Claude's cache keeps an entry for an hour after its last read. Keep-warm wakes the base after 50 quiet minutes, so the next fork still reads it. A desktop ping costs about $0.04, against about $0.35 to write the base again. Keep-warm stops at the end time you chose (4 hours by default). [Trust, privacy and cost](trust-privacy-cost.md#3-what-does-keep-warm-send-and-what-does-it-cost)

**Will my Mac stay awake?**
Yes, until the keep-warm end time, so the base survives. `--no-keep-awake` on `faber-cache open`, or `"keepAwake": false` in `~/.faber/cache/desktop-plugin.json`, turns that off.

**A task keeps going and the session gets long. What then?**
Each session has a hand-off point, computed from where it started, how fast it grows and its model's prices (about 165K on Opus 5.5 for a 50K base). The status band shows it. Run `/faber-handoff`, fork the base again (or `/clear` in the terminal) and start with `/faber-continue`. [How long to keep one session](guide.md#how-long-to-keep-one-session)

**Can I run several tasks at once?**
In the terminal, `faber-cache run` runs headless tasks as forks of one base, four at a time; a Claude Code session can also hand read-only tasks to it through the MCP server. [Terminal guide](guide.md#2-run-headless-tasks-several-at-once)

**How do I know it works?**
The desktop status band shows whether the base is likely warm, its pings and forks, and what each fork read from cache. `faber-cache stats --today` shows the day's cost and saving; `faber-cache doctor` explains a fork that read less than expected.

## Less to load in the first place

**How do I make every session smaller?**
Run `faber-cache context`. It lists everything Claude Code loads before your first message (built-in tools, MCP servers and their tools, plugins, skills, memory files) with its size, largest first, and turns items off or on in your settings after showing the change. For example, the desktop-only `Artifact` tool is about 12K tokens in every session. Fewer tools also means a smaller base. [Guide](guide.md#5-see-and-trim-what-loads-into-every-session)

## Teams and privacy

**What does a team save?**
Each developer saves on their own session starts; the table in the [README](../README.md#what-it-saves) gives monthly figures for one developer and for teams. Caches are per account: teammates do not share one base.

**What do teammates get when I install it?**
Nothing, unless they install it too. It writes nothing into your repository. [Trust, privacy and cost](trust-privacy-cost.md#6-what-do-teammates-get)

**Does anything leave my computer?**
Only what Claude Code itself sends. Records and stats stay in `~/.faber/cache`. `faber-cache report` shows a redacted report and sends it only after you say yes. [Trust, privacy and cost](trust-privacy-cost.md)

**Do I need an API key or an account?**
No. It uses your Claude Code login. There is no server and no background service other than the keep-warm watcher you start.

**How do I remove it?**
Stop keep-warm, uninstall the plugin and the npm package, then delete `~/.faber/cache` if you want. [Removal steps](trust-privacy-cost.md#5-what-remains-after-removal)

## Other tools

**Does it work with Antigravity or Codex?**
Not today: neither reads a forked session's project context from cache. [Other engines](other-engines.md)

**Why not just do it by hand?**
You can, and it works. [What goes wrong by hand](why-not-by-hand.md)
