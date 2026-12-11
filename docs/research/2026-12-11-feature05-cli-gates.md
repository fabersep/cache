---
id: project.faber-cache.research.feature05-cli-gates
type: research
status: draft
last_updated: 2026-12-11
---

# Claude Code: the CLI research gates of feature 05 (2026-12-11)

> **Purpose:** answers to feature 05 research gates `R-05` (CLI), `R-06`, `R-07` and `R-08` (usage and integration PRD, section 7). Each gate was measured until one result answered it.

## 0. Setup

- Claude Code `2.1.340`, macOS, model `haiku` (`claude-haiku-5-5`), claude.ai subscription login.
- Fresh scratch folders outside the repository and outside the system temp folder. The measuring setup's user-level memory files and plugins were loaded and were the same within each comparison.
- Sections 1, 3 and 4 ran `claude` from a clean environment (only `HOME`, `USER`, `PATH`, plus the variables named), so that nothing from a hosting app leaked into the run. The `/context` runs of section 2 and the first-line check in section 4 used the shell as it was.
- Documentation read on the same day from `code.claude.com/docs/en/`: `prompt-caching`, `model-config`, `memory`, `statusline`, `hooks`, `monitoring-usage`, `cli-reference`.

## 1. R-05 (CLI): effort and the cache entry

**Answer: no new entry on Haiku 5.5.** A session at another effort reads the same packet entry.

Five `claude -p` runs in one folder, back to back, same `--append-system-prompt-file` packet, `--model haiku`, only `--effort` differs. Each prompt differs by one word. The telemetry event `claude_code.api_request` confirmed that the effort named reached the request.

| Run | Effort | Cache write (1 h) | Cache read |
| ---: | :--- | ---: | ---: |
| 1 | low | 41,456 | 0 |
| 2 | low | 29,979 | 11,437 |
| 3 | **high** (first run at high) | 13,185 | **28,231** |
| 4 | high | 13,185 | 28,231 |
| 5 | low | 13,185 | 28,231 |

1. Run 3, the first one at `high`, read exactly what the later same-effort repeats read, so it used an entry written by a `low` run.
2. Run 2 read less than runs 3 to 5 (only 11,437) although its effort matched run 1. The cause was not isolated; it does not change the answer, which rests on run 3.
3. The documentation agrees: with an API key or a subscription, a change of effort keeps the cache on Fable 5.1 and later, Opus 5.5, Sonnet 5.5 and Haiku 5.5. **On other models, and on Amazon Bedrock, Google Cloud's Agent Platform, a Claude apps gateway, with `CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS` or a HIPAA configuration, each effort level has its own cache.** Those cases were not measured.

So effort is part of the key only for the cases in the last sentence. The desktop app result (a fork with another effort read the whole base) is consistent with this.

## 2. R-06: the per-run exclusion and imports

**Answer: the developer's exclusions stay in force, and excluding an entry file drops what it imports.**

Measured with `claude -p "/context" --output-format stream-json --verbose`, which lists `memory_files` and makes no model request (cost 0 in every run). Test folder: `CLAUDE.md` imports `imported.md` and `AGENTS.md`; `AGENTS.md` imports `nested.md`; plus `CLAUDE.local.md`.

| Case | Exclusions set | Project files loaded |
| :--- | :--- | :--- |
| Baseline | none | `CLAUDE.md`, `imported.md`, `AGENTS.md`, `nested.md`, `CLAUDE.local.md` |
| Entry file | `--settings`: `CLAUDE.md` | `CLAUDE.local.md` |
| Local only | local settings: `CLAUDE.local.md` | all but `CLAUDE.local.md` |
| Local + per-run | local: `CLAUDE.local.md`; `--settings`: `imported.md` | `CLAUDE.md`, `AGENTS.md`, `nested.md` |
| Local + per-run | local: `CLAUDE.local.md`; `--settings`: `AGENTS.md` | `CLAUDE.md`, `imported.md` |
| User + per-run | user: `CLAUDE.local.md`; `--settings`: `imported.md` | `CLAUDE.md`, `AGENTS.md`, `nested.md` |
| User + project + per-run | user: `CLAUDE.local.md`; project: `imported.md`; `--settings`: `nested.md` | `CLAUDE.md`, `AGENTS.md` |
| `AGENTS.md` only (no `CLAUDE.md`) | none | `AGENTS.md`, `child.md` |
| `AGENTS.md` only | `--settings`: `AGENTS.md` | none |

1. `claudeMdExcludes` from user, project, local and `--settings` add up; the per-run value replaces nothing. The memory documentation states the same: "Arrays merge across layers."
2. Excluding a file also drops its whole import tree. Excluding only an imported file drops that file and leaves its parent. The documentation read does not state this.
3. For the packet: if `CLAUDE.md` or `AGENTS.md` is excluded, every file it imports (to any depth) must be in the packet, or the session loses it.
4. User settings were tested with a scratch `CLAUDE_CONFIG_DIR`. Managed settings were not tested.

## 3. R-07: a documented source of an interactive session's first-request usage

**Answer: yes.** The telemetry event `claude_code.api_request` gives it exactly; the status line gives it only while the session has made one request; hooks give none.

One interactive session (`--model haiku --effort low`, packet appended, a prompt that forces one tool call, so two main-thread requests), with a status line command and hooks passed through `--settings`, and telemetry sent to a small local receiver.

| Source | First request: write / read | Second request: write / read |
| :--- | ---: | ---: |
| Telemetry `claude_code.api_request` (`query_source` `repl_main_thread`) | 30,858 / 10,852 | 3,413 / 41,710 |
| Status line `context_window.current_usage` | 30,858 / 10,852 | 3,413 / 41,710 |
| Session transcript (measurer's check only) | 30,858 / 10,852 | 3,413 / 41,710 |

1. **Telemetry** (documented, `monitoring-usage`): one event per request with `cache_read_tokens`, `cache_creation_tokens`, `input_tokens`, `session.id`, `query_source`, `effort`, `model`. Turned on for the launched process only with `CLAUDE_CODE_ENABLE_TELEMETRY=1`, `OTEL_LOGS_EXPORTER=otlp`, `OTEL_EXPORTER_OTLP_PROTOCOL=http/json` and `OTEL_EXPORTER_OTLP_ENDPOINT` pointing at a receiver on `127.0.0.1`.
   - A session also makes side requests (here a title request, at another effort), so the first request is the first `repl_main_thread` event.
   - The receiver must live as long as the first request takes.
   - Events carry account attributes, including the e-mail address; a receiver must keep only the fields it needs.
   - Not measured: a developer who already exports telemetry (shell, user or managed settings). Overriding their endpoint would redirect their data, so such a session should be left alone and its usage shown as unknown.
2. **Status line** (documented, `statusline`): `current_usage` is the **last** request, and the `prompt_cache` object gives session totals (`requests`, `cache_write_tokens`, `hit_ratio`, `warm`, `ttl`, `expires_at`). Values are the first request's only while `prompt_cache.requests` is 1. That update was delivered here, but updates are debounced and a running script is cancelled by a newer update, so it is not guaranteed. A per-run status line also replaces the developer's own.
3. **Hooks** (documented, `hooks`): `SessionStart`, `UserPromptSubmit`, `PostToolUse` and `Stop` inputs held no usage fields. They give `transcript_path`, but the transcript entry format is documented as internal and changing between versions, and feature 05 `NG-06` excludes it.

## 4. R-08: the active login

**Answer: `claude auth status` identifies a claude.ai login, but the identifying fields are not documented.**

1. For a claude.ai login the JSON held `orgId`, `orgName`, `email` and `subscriptionType`, besides the documented `authMethod`, `configDirectory` and `loginExpiresAt`. `orgId` equalled the `organization.id` of the same session's telemetry events. It makes no model request.
2. With a dummy `ANTHROPIC_API_KEY` (`authMethod` `api_key`) or a dummy `CLAUDE_CODE_OAUTH_TOKEN` (`oauth_token`) there was **no** `orgId` or `email`, so these logins cannot be told apart this way.
3. The documented identifiers are the telemetry attributes `organization.id` and `user.account_uuid`; they are known only once a session has sent a request.
4. Neither the status line input nor the hook inputs of section 3 held an account field.
5. The prompt-caching documentation says caches are isolated between organizations (on some providers also between workspaces), so the organization is the scope a key needs.
6. A key can therefore use a hash of `authMethod` and `orgId`, read with the same environment the session starts with; without `orgId` it should say the login is not identified. Since `orgId` is undocumented, its absence after a Claude Code update must be handled the same way.

## 5. Seen on the way, not isolated

The first request of the interactive session in section 3 read 10,852 tokens although headless runs had written entries for the same packet content in the same folder minutes earlier (section 1 read 28,231). The two differ in more than one way (interactive or headless, tool permissions, status line and hooks, telemetry), so no cause is claimed. Feature 05 section 2.1 says interactive sessions read the packet too; the release gate should check whether a headless warm-up also warms an interactive session.
