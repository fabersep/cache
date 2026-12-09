---
id: project.faber-cache.research.desktop-warm-base-path
type: research
status: draft
last_updated: 2026-12-09
---

# Claude desktop app (Code tab): can a new session start from a warm base? (2026-12-09)

> **Purpose:** find a path for desktop users, who start sessions with the **+** button (always fresh), to get the saving that `faber-cache open` gives in the terminal. Sources: the public desktop documentation, `claude --help` (Claude Code `2.1.332`, macOS), the app's `Info.plist` and the app's local session files. **No paid model run was made**; checks marked *open* need a click-through or one cheap run (section 6).

---

## 1. What the documentation states

1. **No fork action for local sessions.** The desktop documentation names no `/fork`, `/branch`, duplicate or rewind action for a local Code-tab session. Nearby features are not forks: a side chat (`Cmd+;` or `/btw`) whose answers are not added to the main conversation; **Continue in cloud** (conversation carried over *as a summary*, so not a cache fork); **Start session** on a suggested task (a separate session under the current one). A **Fork session** button is mentioned only in an SSH troubleshooting row, and "fork only at its first message" for Windows SSH hosts; those are remote-machine features.
2. **CLI sessions can be brought into the app, as the same session, not a copy.**
   - In the terminal: `/desktop`, or `claude --desktop --resume <session-id>` (needs a session ID; a name or a transcript path does not work). The app opens that session.
   - In the app: typing `/resume` in the prompt box "lists the sessions you started from the CLI on this computer" (local sessions only).
   - The documentation says the app "continues the same session rather than a copy", so `claude --resume` still finds it afterwards.
3. **The two session lists are separate.** "Each keeps its own session list." So a base session made by the CLI is not shown in the sidebar by default; it is reached through `/resume` or `--desktop --resume`.
4. **One URL scheme, no fork.** The app registers `claude://` (confirmed in its `Info.plist`). The only documented link is `claude://code/new` with SSH parameters (`ssh_host`, `ssh_port`, `ssh_folder`) and a prefilled prompt `q`; it never sends the prompt. No session-ID or fork link is documented.
5. **Engine and prompt.** The documentation says only that the app "runs its own copy of Claude Code" which "can differ from the `claude` command in your terminal". It does not say whether the system prompt is identical. Settings, `CLAUDE.md`, MCP servers, hooks and skills are shared; permission modes, per-session `--allowedTools` and agent teams differ.

## 2. What was checked locally

1. `claude --help` lists `--desktop` ("Open in the Claude Desktop app instead of the terminal, with `--continue` or `--resume <id>` to pick the session") and `--fork-session` ("When resuming, create a new session ID instead of reusing the original"). Nothing in the help says whether the two combine.
2. The app's `Info.plist` declares the `claude` URL scheme. The app bundle was not unpacked, so which paths the scheme accepts beyond the documented one is **unknown**.
3. The app keeps one JSON record per Code-tab session (fields include `cliSessionId`, `cwd`, `branch`, `model`, `title`), so an app session is a normal Claude Code session with an ID in the Claude projects folder. This is why a CLI session can be adopted by the app, and the reverse is plausible but *not verified*.

## 3. Findings against the card's questions

| # | Question | Answer | Basis |
| :--- | :--- | :--- | :--- |
| 1 | Fork or branch a session in the app? | **Not documented** for local sessions | docs §1.1 |
| 1 | Do CLI sessions show in the sidebar? | **No**, separate lists; reachable with `/resume` | docs §1.2–1.3 |
| 2 | Open a given session from outside? | **Yes**: `claude --desktop --resume <id>` (same session). No deep link with a session ID | docs §1.2, §1.4 |
| 2 | Open as a fork? | *Open*: `--desktop --resume <id> --fork-session` is not documented | section 6 |
| 3 | Same system prompt as the CLI? | *Open*: not stated. Tools differ (app-added tools, see `2026-12-02-claude-context-discovery.md` §4), and a different prefix means a different cache key | docs §1.5 |

## 4. Why the third point decides everything

A fork reads the base from the prompt cache only if its request prefix (system prompt, tools, context) matches the base's. A base built by `faber-cache` (headless, CLI engine) and a session opened in the app differ at least in the tools the app adds. So even a working "open as fork in the app" may read **nothing** from the base. This must be measured before any desktop path is promised.

## 5. Ranked proposal

1. **Terminal pane inside the app (works today, no app change).** The app has a terminal panel; run `faber-cache open` there. Session is a normal CLI fork with the measured saving (feature 01 research). Cost: the user works in the CLI interface for that session, not the chat UI. Also: `/desktop` from that session then moves it into the app as the *same* session (cache prefix may then change, *open*).
2. **MCP `cache_run` from any app session.** Heavy tasks (reviews, tests, fan-out) run as headless forks and only the result returns to the chat. Saves on the task, not on the chat itself. Works today.
3. **Adopt a fork in the app (best habit fit, needs the check in section 6).** `faber-cache open --desktop`: build the base, create the fork with `--fork-session`, then `claude --desktop --resume <fork-id>`. Only worth building if (a) the flags combine, and (b) the app's first request reads the base from cache.
4. **A pinned "Base" session the user forks by hand.** Not available: no fork action exists (§1.1). Dropped.

## 6. Open checks (not done; one cheap run and one click-through)

1. **Owner click-through:** in the app, open a session's menu (the caret beside the session title) and a message's context menu, and note whether any **Fork**, **Branch** or **Duplicate** entry exists; then type `/resume` in a new session's prompt box and note whether the list shows the base made by `faber-cache`.
2. **Combination test:** `claude --desktop --resume <base-id> --fork-session`; does the app open a new session ID or the original?
3. **Cache test (cheapest model, fresh small session, stop at the first answer):** send one short message in the adopted session and record Claude Code version, model, exact command, and input, cache-write and cache-read tokens of that request. A cache read near the base size means proposal 3 works; near zero means it does not.
