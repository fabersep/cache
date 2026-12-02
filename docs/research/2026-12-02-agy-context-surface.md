---
id: project.faber-cache.research.agy-context-surface
type: research
status: draft
last_updated: 2026-12-02
---

# Antigravity (`agy`): what is known about its per-session base (2026-12-02)

> **Purpose:** the facts [feature 04](../features/04-agy-context-adapter/prd.md) rests on: zero-cost discovery, configuration files shared across surfaces, surface differences, and settings. Checked on macOS with `agy 1.5.22` and official Antigravity documentation, with zero model calls (cost 0).

---

## 1. Live discovery at zero cost (`R-01`)

Every command below was run on `agy 1.5.22` with zero model requests and zero token cost:

| Command | Cost | What it returns |
| :--- | :--- | :--- |
| `agy --input-format stream-json --output-format stream-json < /dev/null` | 0 | Exits `0` immediately after emitting one `init` NDJSON event: `conversation_id`, `cwd`, `tools` (all 60 built-in CLI tool names), `permission_mode`. No turn runs because stdin closes at EOF before any `user` event. **Side effects (`R-05b`):** see §1.1 below. |
| `agy mcp list` | 0 | Global MCP servers from `~/.gemini/config/mcp_config.json` (`NAME`, `TYPE`, `STATUS` enabled/disabled, `COMMAND/URL`). Does **not** include workspace `<workspace>/.agents/mcp_config.json` entries. |
| `agy plugin list --json` | 0 | Installed user plugins as a JSON array: `name`, `enabled`, `version`, `source`, `path`, plus `skills`, `rules`, and `mcpServers` lists. |
| `agy agents` | 0 | Custom agents if configured (empty output when none are defined). |

Additional zero-cost discovery from readable local files:
- **Global instruction file:** `~/.gemini/GEMINI.md` (size estimated from characters / 4).
- **Cached MCP tool schemas:** Per official Antigravity MCP docs (`https://antigravity.google/docs/mcp.md`, checked on `agy 1.5.22`), when an MCP server connects, Antigravity writes each tool's JSON schema (`name`, `description`, `parameters`) under `<app-data-dir>/mcp/<serverName>/<toolName>.json` (and optional `instructions.md`), where `<app-data-dir>` is `~/.gemini/antigravity-cli` for CLI and `~/.gemini/antigravity` for the App/IDE. By default MCP tools are **lazy-loaded** (only server path and tool names are injected in the system prompt; full schemas are loaded on demand unless `tools.<toolName>.eager: true` is set).
- **Built-in skills and plugins:** Readable folders under `~/.gemini/antigravity-cli/builtin/skills/` and `~/.gemini/antigravity-cli/builtin/plugins/` (and the matching `~/.gemini/antigravity/builtin/` folders for the App/IDE).
- **Interactive `/context`:** Exists inside the `agy` TUI as an interactive panel, but there is no headless zero-cost `/context` JSON dump comparable to Claude Code's `claude -p /context`.

### 1.1 Side effects of the `stream-json` probe (`R-05b`)

Verified on `agy 1.5.22`:
- **Authenticated run:** writes a ~425 KB empty conversation database (`~/.gemini/antigravity-cli/conversations/<id>.db`), creates an empty `~/.gemini/antigravity-cli/brain/<id>/` directory, and starts enabled MCP servers (updating their cached schema timestamps). Because it writes to Antigravity's local state and spawns MCP servers, it must **not** run during default discovery (`--list`, `--json`, interactive open) or `verify`.
- **Unauthenticated run:** prints `Authentication required. Please visit the URL to log in:` and waits up to 60 seconds for an OAuth callback instead of exiting immediately. Any opt-in caller must run the probe in its own process group, fail fast on timeout (killing the process group so child MCP servers are never orphaned), and treat `Authentication required` as an early-abort hint.

---

## 2. Configuration files and switches (`R-02`)

Verified with isolated `HOME` runs on `agy 1.5.22` and official Antigravity docs (`docs/mcp.md`, `docs/plugins.md`):

1. **MCP servers (`agy mcp enable|disable`):**
   - Running `agy mcp disable <name>` edits a single file: `~/.gemini/config/mcp_config.json`, setting `"disabled": true` under `mcpServers.<name>`.
   - Running `agy mcp enable <name>` edits the same file and **deletes** the `"disabled"` key completely (it does not write `"disabled": false`).
   - **Shared across all surfaces:** Antigravity CLI, Antigravity App, and Antigravity IDE all read the same two MCP configuration files:
     - **User scope:** `~/.gemini/config/mcp_config.json`
     - **Project scope:** `<workspace>/.agents/mcp_config.json`
   - Because `agy mcp list` only reads `~/.gemini/config/mcp_config.json`, project-scope MCP servers must be read and edited directly in `<workspace>/.agents/mcp_config.json`.
   - Precedence when the exact same server name appears in both `~/.gemini/config/mcp_config.json` and `<workspace>/.agents/mcp_config.json` is not yet verified (`R-05` open).
   - Per-tool MCP controls also exist in `mcp_config.json`: `disabledTools` (`string[]`), `enabledTools` (`string[]`), and `tools.<toolName>.eager` (`boolean`, default `false` / lazy).
2. **Plugins (`agy plugin enable|disable`):**
   - Running `agy plugin disable <name>` edits a single file: `~/.gemini/config/config.json`, setting `plugins.<dirName>.enabled: false`.
   - Shared across CLI, App, and IDE: a disabled plugin still appears in `agy plugin list --json` (`"enabled": false`), and none of its bundled skills, rules, hooks, or MCP servers load.
3. **Direct file edits preferred:** Because both `agy mcp disable` and `agy plugin disable` edit a single well-defined JSON file, the adapter can edit `~/.gemini/config/mcp_config.json`, `<workspace>/.agents/mcp_config.json`, and `~/.gemini/config/config.json` directly with backups and diffs (feature 02 `FR-04.2`).

---

## 3. Surface differences: CLI vs App/IDE (`R-03`)

- **Built-in skills and plugins:** On `agy 1.5.22`, `~/.gemini/antigravity-cli/builtin/skills/` and `~/.gemini/antigravity/builtin/skills/` contain the exact same 16 skill directories, and both `builtin/plugins/` directories contain `swarm`.
- **Built-in tools:** Tool naming and surface exposure differ between surfaces:
  - CLI (`init.tools`) exposes CLI file/search tools (`view_file`, `write_to_file`, `replace_file_content`, `multi_replace_file_content`, `grep_search`, `find_by_name`) and individual `browser_*` tools directly in the tool list.
  - Antigravity App exposes app-specific tools (such as `read_file`, `write_file`, `edit_file`, `update_focus`, `update_steps`, `swarm`, and delegates browser interaction through a `browser` subagent).
  - **MCP Apps (`ui://` interactive HTML views)** render only in the Antigravity App; the CLI runs the same MCP tools using their plain-text `content` results.

---

## 4. Settings affecting the base or cacheability (`R-04`)

Checked against `~/.gemini/antigravity-cli/settings.json` and the official CLI reference (`docs/cli/reference.md`, `docs/permissions.md`):

- **No setting removes a built-in tool from the prompt:** `permissions.deny` in `settings.json` blocks tool execution at runtime (Deny > Ask > Allow), but does not strip tool declarations from the system prompt.
- **No setting disables individual built-in skills:** `--disable-slash-commands` / `disableSlashCommands` only prevents `/` prompts in headless `-p` mode from expanding slash commands or skills; it does not remove skills from the system prompt.
- **No cross-folder cache-stability setting:** There is no Antigravity counterpart to Claude Code's `excludeDynamicSystemPromptSections`. Independent `agy` runs do not share their first-request prompt cache ([2026-11-28 research §3b](2026-11-28-engine-cache-facts.md)), so trimming MCP servers and plugins saves input tokens on every session rather than enabling cross-session cache hits.
- **Conclusion:** The `Settings` section for Antigravity remains empty until an upstream setting with verified base-trimming or cache-stability behavior exists.
