---
id: research.engine-cache-facts.2026-11-28
type: research
status: draft
last_updated: 2026-11-29
---

# Engine cache and fork facts (2026-11-28)

What the specs in this repo rest on: measured on a developer's Mac or read from engine help and docs. Anything not checked is marked `UNKNOWN`.

## 1. Measured: Claude Code with its default system prompt (2026-11-28)

Setup: Claude Code `2.1.330`, `claude -p --model haiku --output-format json`, a real project repository as the working folder, a full personal setup (all tools, MCP servers, hooks, `excludeDynamicSystemPromptSections: true`). A base session got one short message; forks used `--resume <id> --fork-session`.

| Request | Cache write | Cache read | Read share of the prefix |
| :--- | ---: | ---: | ---: |
| Base, first request | 22,082 (1-hour entry) | 18,681 | — (18.7K came from earlier sessions: system prompt and tools) |
| Fork 1 and fork 2 of the base, started in parallel | 12,654 / 12,577 | 28,543 | 70% |
| Fork 3 of the base, later | 12,578 | 28,543 | 70% |
| Fork 4 of the base, from another project's folder | 12,795 | 28,543 | 70% |
| Plain resume of the base (no fork) | 12,266 | 28,543 | 70% |
| **Fork 5 and fork 6 of fork 3** | **700 / 704** | **40,782** | **98%** |

Findings:

1. **A base's own first request is never fully reused.** Every resume or fork of the base read 28.5K and rewrote about 12.3K. The logged system prompt, tools and message blocks were identical between base and forks (same request shape hash, same message blobs), so the difference sits in how the first request is sent compared with a resumed one; the exact cause is `UNKNOWN`.
2. **A fork of a resumed session is fully reused.** Forks of fork 3 read 40,782 tokens and wrote only their own message. So the working chain is **base → one warm-up fork → every task forks the warm-up**, paying the 12K gap once instead of once per task.
3. **Parallel forks started before the warm-up each pay the gap** (forks 1 and 2 both wrote 12.6K). Warm first, then fan out.
4. **The working folder does not break the cache** (fork 4 ran from another project and read the same 28.5K), with `excludeDynamicSystemPromptSections` on.
5. **The default system prompt and the full tool set fork fine.** An earlier prototype measurement (2026-11-24) used a fixed `--system-prompt`, no tools and an empty folder: forks read 97.6% at 1, 10 and 70 minutes, and the cache lived 1 hour. Both setups work; the default one needs the warm-up fork.
6. Things added at fork time come after the base and cost only their own tokens: a `SessionStart` hook's output (`SessionStart:fork`), the new session's scratchpad path, the new user message.

## 1b. Measured: Claude Code fixed-prompt mode with read-only tools (2026-11-28)

Setup: `claude -p --model haiku --output-format json --setting-sources "" --system-prompt "<fixed>" --tools "Read,Glob,Grep"`, run in this repo's folder, packet = this repo's master PRD + feature 01 PRD on standard input (about 13.5K tokens).

| Request | Cache write | Cache read | Read share |
| :--- | ---: | ---: | ---: |
| Base | 13,519 | 0 | — |
| Fork 1 and fork 2 of the base | 983 / 985 | 12,870 | 95.2% |
| Fork of fork 1 | 658 | 13,533 | 100% |

The same pattern as the default-prompt mode, with a much smaller gap: about 650 tokens of the base's tail are rewritten by each direct fork, against about 12K in default-prompt mode. Fixed-prompt mode passes the 90% bar without a warm-up.

## 1c. First runs of the v0.1 CLI (2026-11-29)

Claude Code `2.1.330`, haiku, this repo as the project, packet = entry file, master PRD and feature 01 PRD. One run each, not the `FR-11` measurement:

| Run | First request: cache read / write | Read share |
| :--- | ---: | ---: |
| Fixed-prompt, read-only, two forks of the base | 16,019 / 999 | 96.1% |
| Default-prompt, read-only profile, fork of the warm-up | 28,290 / 333 | 100% |
| Default-prompt, all tools: warm-up fork of the base | 48,878 / 339 | — |

The last line differs from §1: this time the warm-up read the base's own first request almost whole (339 tokens rewritten, against about 12K on 2026-11-28). The cause of the earlier gap stays `UNKNOWN` (`OQ-07`); the warm-up is kept until `FR-11` measures it again.

## 1d. Measured: interactive open and fresh sessions (2026-11-29)

Claude Code `2.1.330`, haiku, default-prompt mode with the `interactive` profile (all tools, the user's own settings, hooks and skills). Interactive open (`OQ-04`): a base and a warm-up built by `faber-cache open --print`, then the printed command run in a real terminal with a first message, `claude --resume <warm> --fork-session "<message>"`. Usage from the fork's session file:

| Request | Input | Cache write | Cache read |
| :--- | ---: | ---: | ---: |
| Base | 2 | 34,074 | 18,681 |
| Warm-up (headless fork of the base) | 2 | 411 | 52,755 |
| Interactive fork, first request | 2 | 5,234 | 53,166 |

The interactive fork read 53,166 of the warm session's 53,168-token prefix (100%). It wrote 5,234 tokens of its own: what an interactive session adds after the history (the skill list, session-start hook output), which a fresh interactive session writes too. So `OQ-04` holds: an interactive fork reads the base from cache as a headless fork does. A folder Claude Code does not trust yet shows its trust prompt first; the measurement ran in a trusted folder.

Fresh sessions with the packet in front (`bench/`): every fresh `claude -p` session read from cache only the fixed head before the first message (2,644 tokens in fixed-prompt mode, 10,680 in default-prompt mode) and wrote the packet again, about 17.7K tokens per task. The cache hit of a fresh session stops at the first message, because Claude Code marks the cache at the end of that message, which holds the task.

## 1e. Measured: the packet as a message or in the system prompt (2026-11-29)

Claude Code 2.1.332, Haiku, default prompt, no tools, a 47 KB packet (about 30K tokens), one base and forks of it with `claude -p --resume <id> --fork-session`.

| Where the packet sits | Base first request | First fork | Later forks |
| :--- | :--- | :--- | :--- |
| First user message (today) | wrote 30,258 | read 30,258, wrote 84 | not run |
| `--append-system-prompt-file` (flag repeated on the fork) | wrote 30,226 | read 28,833 (95%), wrote 1,430 | read 30,263, wrote 0 (twice) |

A packet in the system prompt is cached like one in the first message, and a resumed session does not draw it on screen, so the interactive `open` would not print the context files. The first fork writes about 1.4K tokens more (the warm-up gap of `OQ-07`); later forks read everything. One run per row, so treat the 1.4K as indicative.

## 2. Claude Code, from `claude --help` (2.1.330)

- `-r, --resume [value]` resumes by session ID or name, `-c, --continue` the most recent; `--fork-session` gives the resumed conversation a new session ID ("use with --resume or --continue"). Both work interactively, not only with `-p`.
- `--system-prompt-snapshot on|off` (default on): the system prompt is rendered on the first request and "every later request and resume sends the record as-is, even when a later launch passes different text, until the conversation is compacted." This is why a fork keeps the base's system prompt.
- `--exclude-dynamic-system-prompt-sections` moves cwd, env info, memory paths and git status into the first user message (only with the default system prompt). The settings key `excludeDynamicSystemPromptSections` does the same machine-wide.
- `--session-id <uuid>`, `--setting-sources`, `--tools`, `--system-prompt`, `--agents <json-or-file>` exist.
- Anthropic prompt cache: keyed by the exact prefix (tools, system, messages) per model and account, not per session; 5-minute or 1-hour entries (the `-p` runs above wrote 1-hour entries); a read restarts the timer.
- Subagents (the Agent tool): a `fork` subagent inherits the parent's whole context; a named subagent starts its own conversation from its definition. Whether two spawns of the same named subagent share a cached prefix, and with which lifetime, is `UNKNOWN` (to measure, `OQ-03` in feature 01).

## 3. Antigravity (`agy` 1.5.19), from `agy --help`

- `--conversation <id>` (aliases `-r`, `--resume`) resumes a conversation; `-c, --continue` the most recent; `agy conversations list|clean`. **No fork flag.** Resuming a shared base conversation would append to it, so it cannot serve many tasks.
- `-p` print mode, `--input-format stream-json` (one NDJSON message per line on stdin), `--output-format json|stream-json`, `--settings <json>`, `acp` (Agent Client Protocol stdio server).
- Gemini implicit caching: on by default for Gemini 2.5 and newer, automatic, keyed by an identical prefix; minimum prefix about 2,048 tokens on 2.5 models and 4,096 on 3.x and later (docs disagree across versions; `UNKNOWN` for the exact current value). Explicit context caching (`cachedContents`, default TTL 1 hour, billed for storage) is beta and, per the docs, not supported from Gemini 4 Argon on.
- Earlier unattended agy run records already show large cache reads (0.5–2.8M cache reads on three tasks), so prefix caching does happen through agy. The lifetime seen in a multi-round discussion run: alive after a 7-minute gap, gone after 15 minutes (Gemini 3.8 Flash, 2026-11-24).

## 3b. Measured: Antigravity (`agy`) prefix mode (2026-11-29)

Setup (`FR-11.5`): `agy 1.5.20`, `--input-format stream-json --output-format stream-json --disable-slash-commands --model gemini-4-hydrogen-medium --mode plan --settings '{"permissions":{"allow":["read_file(*)"]}}'`, run in this repo's folder, packet = master PRD, architecture, feature 01 PRD and acceptance criteria (~32.5K tokens total prompt, well above Gemini's 4,096-token minimum). Three independent single-turn runs at 0, 1 and 10 minutes:

| Run | Delay | First request: input / cache read | Read share |
| :--- | ---: | ---: | ---: |
| Run 1 | 0 min | 32,519 / 0 | 0% |
| Run 2 | 1 min | 32,528 / 0 | 0% |
| Run 3 | 10 min | 32,513 / 0 | 0% |

Findings:

1. **Independent `agy` runs do not share turn-1 prompt cache.** Turn 2+ inside a single multi-turn `agy` conversation still reads from cache, but three independent runs with the exact same packet read 0% on turn 1, with small prompt-size drift (32,519 / 32,528 / 32,513 tokens) between conversations.
2. **The cause, checked in the saved conversation:** `agy` writes a per-conversation block (`Conversation ID` and the artifact folder, inside `<user_information>`) into the prompt after the rules and before `<USER_REQUEST>`. A packet sent on standard input therefore comes after a part that differs in every conversation and can never share a prefix with another conversation.
3. **Moving the packet before that block does not help.** With the packet as the workspace's `AGENTS.md` (the rules come before the per-conversation block), two independent single-turn runs 15 seconds apart each sent about 20.8K input tokens and read 0 from cache. So the `agy` backend did not share cache across conversations even with a ~20K-token identical start. Rule files are also cut at about 24 KB (`<truncated … bytes>`), so a full packet does not fit there anyway.
4. **Resuming the same conversation reads from cache.** `agy --conversation <id>` on the conversation from finding 3: 18,747 of about 21K first-request tokens read from cache (89%).
5. **Fork exists only interactively, and a fork does not read the base's cache.** The CLI flags are `--continue` and `--conversation`/`--resume`; `agy acp` (Agent Client Protocol server) advertises `resume`, `load`, `list` and `close`, no fork; a copied conversation file under a new ID is refused by the server (`trajectory not found`). The interactive slash command `/fork` (alias `/branch`, Antigravity CLI docs, "Conversations") copies the history into a new conversation ID and leaves the original as it was, but `-p` and `--input-format stream-json` refuse it (`/fork is not available in print mode`). Checked by hand: the base was resumed (warm), forked with `/fork` in a terminal, and the fork resumed with `-p` at once; the fork's first request sent 21,489 input tokens and read 0 from cache, while resuming the base 20 seconds later still read from cache. The `agy` cache therefore follows the conversation ID, and a fork starts cold.
6. **Consequence:** on `agy`, saving only comes inside one conversation (forks included: they start cold) (for example the rounds of one discussion), which would mean appending to a base, and `NG-06` rules that out.
7. **Per `OQ-02`:** the `agy` adapter stays as a uniform runner and recorder marked `no cache guarantee` (`unverified: no cache saving promised` in run records and CLI output) until `agy` adds a fork flag or stable cross-conversation prefix caching.

## 4. Codex CLI (OpenAI) — not installed on the test machine

- From OpenAI's CLI reference and mirrors: `codex fork` (picker), `codex fork --last`, `codex fork <session-id> "<prompt>"` copy a saved session's history into a new thread and leave the original untouched; `codex resume`, `codex resume --last`; `/fork` inside the TUI. Exact flags for non-interactive forks (`codex exec`) are `UNKNOWN` until checked on an installed CLI.
- OpenAI prompt caching: automatic for prefixes from about 1,024 tokens; `prompt_cache_key` routes requests with the same key to the same cache; retention `in_memory` (minutes, up to an hour) or `24h` on newer models, with a newer `prompt_cache_options` block. Community reports show intermittent misses even with a stable prefix and key.

## Sources

- Claude Code: `claude --help` (2.1.330); measurement transcripts not kept; the earlier prototype's run records (private).
- Antigravity: `agy --help` (1.5.19).
- Gemini: [Context caching](https://ai.google.dev/gemini-api/docs/caching), [Gemini 2.5 implicit caching](https://developers.googleblog.com/en/gemini-2-5-models-now-support-implicit-caching/).
- Codex: [Codex CLI reference](https://developers.openai.com/codex/cli/reference), [Session management in Codex CLI](https://codex.danielvaughan.com/2026/04/13/codex-cli-session-management-resume-fork-transcripts).
- OpenAI: [Prompt caching guide](https://developers.openai.com/api/docs/guides/prompt-caching), [Prompt Caching 201](https://developers.openai.com/cookbook/examples/prompt_caching_201).
