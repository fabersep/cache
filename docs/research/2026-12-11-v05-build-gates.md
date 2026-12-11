---
id: project.faber-cache.research.v05-build-gates
type: research
status: draft
last_updated: 2026-12-11
---

# Claude Code: the research gates before the v0.5 build (2026-12-11)

> **Purpose:** answers to feature 05 `R-04` and `R-08` (the rest) and feature 06 `R-08` and `R-03`. Each gate was measured until one result answered it.

## 0. Setup

- Claude Code `2.1.345` (terminal), macOS, model `haiku` (`claude-haiku-5-5`), effort `low`, claude.ai subscription login.
- The desktop app checks (sections 3 and 4): one Code tab session, Claude Code `2.1.345`, `claude-haiku-5-5`, in a scratch folder with a logging `SessionStart` hook, a `statusLine` command and a probe mod under `.claude/skills/`.
- Fresh scratch folders outside the repository. Terminal runs started from a clean environment (`HOME`, `USER`, `PATH` only). The measuring setup's user settings and plugins were loaded; no setting of fork mode and no deny rule for forks was among them.
- Documentation read the same day from `code.claude.com/docs/en/`: `sub-agents`, `env-vars`, `hooks`, `cli-reference`, `monitoring-usage`, `desktop`, `plugins/mods/*`, `plugins/loading`, `agent-sdk/typescript`; and `platform.claude.com/docs/en/api/overview`.

## 1. Feature 05 `R-04`: fork mode in headless runs

**Answer: on by default.**

One `claude -p --output-format stream-json` run, `--allowedTools Agent`, without `CLAUDE_CODE_FORK_SUBAGENT`, asked to call the Agent tool with `subagent_type: "fork"`. The stream showed `task_started` with `subagent_type: "fork"`, and the fork replied and completed.

1. The documentation says the same: fork mode is on by default from `2.1.302`, and `CLAUDE_CODE_FORK_SUBAGENT=0` turns it off. `Agent(fork)` in `permissions.deny` stops forks only.
2. The earlier run on `2.1.332` that started no fork was not repeated; `2.1.345` is the measured version.

## 2. Feature 05 `R-08` (rest): API key and OAuth token logins

**Answer: no documented Claude Code output identifies the account.** The tool can identify claude.ai logins only (`orgId` from `claude auth status`, undocumented; measured in [feature05-cli-gates §4](2026-12-11-feature05-cli-gates.md)). No new run.

1. `claude auth status` documents `authMethod`, `configDirectory` and `loginExpiresAt`. None names an account; with a dummy API key or OAuth token it showed no account field (earlier measurement).
2. `monitoring-usage`: with a direct API key (or a third-party provider) there is no Claude account in the session; only `user.id` (a random per-installation identifier) and `session.id` are set. `organization.id` is listed for Claude account logins. A real `CLAUDE_CODE_OAUTH_TOKEN` was not measured.
3. The Agent SDK's `accountInfo()` has `tokenSource` and `apiKeySource` (where the credential came from), plus `email` and `organization` fields. It names no account ID, and it is an SDK call, not a CLI output.
4. Outside Claude Code: the Claude API documents the response header `anthropic-organization-id` for the organization of the request's credential. Using it would mean this tool sending its own request with the developer's key. Not measured and not proposed here.

## 3. Feature 06 `R-08`: the model in `SessionStart` input

**Answer: no. The desktop app's input did not name the model.**

1. The hooks documentation lists `model` as an **optional** `SessionStart` field: it "can be omitted, for example after `/clear` or when a session is restored through conversation recovery".
2. A headless `claude -p --model haiku` run on `2.1.345` omitted it: the input held `session_id`, `transcript_path`, `cwd`, `hook_event_name` and `source` only.
3. The desktop app session's input omitted it too (`source: "startup"`); it held the same fields plus `scratchpad_dir`.
4. So the build uses the spec's fallback: the skill passes the model it runs on, and `status` marks it as reported by the session.

## 4. Feature 06 `R-03`: where a plugin can draw, and what it can read

**Answer: through a mod, above the prompt and in the footer places; yes, it can read files under the cache home. The `statusLine` setting did not run.**

1. A plugin draws through a **mod** (a hooks module in the plugin). Mods work in the terminal and in the desktop app's Code tab (local sessions from `2.1.286`; not in WSL, and not over SSH for a locally installed mod).
2. Places listed for the desktop app: the band above the prompt (`AbovePrompt`), a cell right of the prompt (`BesidePrompt`, from `2.1.331`), the footer mode labels and the hint line (`SessionMode`, `PromptHint`), panes, and rows in the transcript. The documentation puts a mod's toasts and status line (`$.ui.status`) in one stack directly above the prompt in the VS Code panel and under the prompt in the terminal; their place in the desktop app is not stated.
3. The plugin documentation read lists no way for a plugin to set the `statusLine` setting, and the desktop documentation does not say whether the app runs it.
4. A mod reads files with `$.fs.read`, "with the same permissions as the user running Claude Code". In the desktop app session the probe mod read a marker file under the cache home (`~/.faber/cache`) at session start.
5. In the desktop app the mod was asked to draw `AbovePrompt`, `SessionMode` and `PromptHint`, each with surface `desktop`, once the session was on screen. `BesidePrompt` was not asked for in this window (a narrow split pane; not examined further). No drawing hook had been called before the session was opened on screen. The owner saw the `AbovePrompt` text, with the marker read from the cache home, drawn on screen; the other places were not looked at.
6. The `statusLine` command of the folder's settings did not run in the desktop app, although the `SessionStart` hook of the same file did.
7. An organization's managed settings, or another mod earlier in the chain, can stop mods or refuse their file reads.
