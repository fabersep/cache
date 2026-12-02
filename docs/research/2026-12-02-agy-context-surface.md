---
id: project.faber-cache.research.agy-context-surface
type: research
status: draft
last_updated: 2026-12-02
---

# Antigravity (`agy`): what is known about its per-session base (2026-12-02)

> **Purpose:** the facts [feature 04](../features/04-agy-context-adapter/prd.md) starts from, read from `agy --help` and the folder layout on macOS, `agy 1.5.21`. Nothing here was measured with a model run. What is not known is marked `UNKNOWN` and is a research gate in feature 04.

---

## 1. From `agy --help` and `agy help mcp`

- `agy mcp list|add|remove|enable|disable`: manages MCP servers. `list` prints name, type (`stdio`), status (`enabled`) and the command or URL.
- `agy --settings <json-or-file>`: settings for one session only, never saved.
- `agy -p` print mode with `--output-format text|json|stream-json` and `--input-format stream-json`; `--disable-slash-commands` disables slash commands and skill expansion in print mode.
- `agy agents` lists available agents; `agy models` lists models.

## 2. From the folder layout

- `~/.gemini/config/mcp_config.json`: MCP server configuration.
- `~/.gemini/antigravity-cli/`: CLI state; `settings.json` (only a trusted-workspaces key seen), `builtin/skills/` (folders such as `antigravity_guide`, `automation`, `generative_ui`, `plugin`), `builtin/plugins/`, `plugin_data/` (per-plugin data), `mcp/` (per-server data).
- `~/.gemini/antigravity/`: state of the IDE (desktop) surface.
- `~/.gemini/GEMINI.md`: the global instruction file, loaded into sessions.

## 3. Not known

- `UNKNOWN`: whether any agy command lists the session's tools, skills and their sizes without a model call (a `/context` equivalent, or an `init` message in `stream-json` output).
- `UNKNOWN`: which file `agy mcp enable|disable` changes, and whether the IDE reads the same MCP configuration.
- `UNKNOWN`: which built-in tools agy loads, and whether any setting removes one.
- `UNKNOWN`: whether a built-in skill can be switched off.
- `UNKNOWN`: whether any agy setting keeps the system prompt identical across folders and days (a counterpart of Claude Code's `excludeDynamicSystemPromptSections`). Earlier measurement: independent agy runs do not share their first-request cache, because agy writes a per-conversation block into the prompt ([2026-11-28 research §3b](2026-11-28-engine-cache-facts.md)), so a smaller base saves tokens on every agy session but does not make it cacheable across sessions.
