---
id: project.faber-cache.research.claude-context-discovery
type: research
status: verified
last_updated: 2026-12-02
---

# Claude Code: discovering and trimming what loads into every session (2026-12-02)

> **Purpose:** the facts features 02 and 03 rest on: what Claude Code reports about its own context without a model call, how a tool is removed from that context, and what app-side switches do not reach. Setup: Claude Code `2.1.332` on macOS, a full personal setup (user MCP servers, plugins, synced account skills), the Code tab of the desktop app and the `claude` CLI.

---

## 1. Live discovery costs nothing

```bash
claude -p "/context" --output-format stream-json --verbose
```

1. `/context` is a local command: the run's `result` message reports `total_cost_usd: 0` and zero input, output, cache-read and cache-write tokens. No model request is made.
2. The first message (`type: system`, `subtype: init`) lists the live session: `tools` (44 names: built-in and MCP), `mcp_servers` (name, status, source), `skills` (40), `slash_commands`, `plugins` (name, path, source, version; built-in plugins have path `builtin`), `agents`, `claude_code_version`, `model`, `permissionMode`, `memory_paths`.
3. The next message (`type: assistant`) carries a structured `context_usage` object: `total_tokens`, `raw_max_tokens`, `categories` (name, tokens, kind: System prompt, System tools, MCP tools, MCP server instructions, Skills, Memory files, Messages, deferred tools, free space, autocompact buffer), `mcp_tools` (name, server, tokens), `skills` (name, source, plugin, tokens), `memory_files` (path, type, tokens), `agents` (type, source, tokens).
4. Built-in tools are **not** sized one by one: only the `System tools` category total is given.
5. With an empty stream-json input (`--input-format stream-json` and no message) the CLI prints nothing, so the `/context` call is the discovery path.

## 2. A denied tool leaves the context

1. A Code-tab session's base measured 61.2K tokens (System tools 25.5K, deferred system tools 27K).
2. `"permissions": { "deny": ["Artifact"] }` was added to the user settings file. A new Code-tab session measured **48.8K** (System tools 13.3K, deferred system tools 20.2K): the denied tool and the tools that only serve it were removed from the tool list, not just blocked at call time.
3. A denied tool does not appear in the `init` tool list, so its on/off state must be read from the settings files, not from discovery.

## 3. What does not reach Claude Code sessions

1. Turning tools off in the desktop app's connector tool toggles, or a capability off in the app's chat settings, did not remove them from Code-tab sessions: two toggled-off connector tools were still loaded there. Claude Code reads its own settings cascade (managed, user, project, local, command line).
2. Account skills synced from claude.ai are written to a local manifest under `~/.claude/skills/synced/` and load into every session. The app also bundles skills of its own. No Claude Code setting was found that removes one skill from the listing; `permissions.deny` on `Skill(...)` is not verified to do it.

## 4. Headless and desktop differ

1. The desktop app adds tools of its own to Code-tab sessions (artifact publishing, session and view control, computer use, inline widgets). They are absent from a headless `claude -p` run, so headless discovery does not see them.
2. A desktop session's `/context` output (Markdown tables) lists the MCP tools, skills and memory files of that session with tokens; it is the only source seen so far for the app-added items.
