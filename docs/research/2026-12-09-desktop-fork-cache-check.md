---
id: project.faber-cache.research.desktop-fork-cache-check
type: research
status: draft
last_updated: 2026-12-09
---

# Claude desktop app: does a fork or an adopted CLI session read the base from cache? (2026-12-09)

> **Purpose:** answer the open checks of `2026-12-09-desktop-warm-base-path.md` §6 with numbers. Sources: the app's own session records and the Claude Code session files (no extra paid run for part 1); one cheap Haiku run for part 2. Token counts come from the `usage` of each assistant request in the session files (`input`, cache write, cache read). Claude Code `2.1.331`/`2.1.334` (part 1), `2.1.332` CLI and `2.1.335` app (part 2).

---

## 1. Fork made with the app's Fork action

The app records a fork in its session record (`forkedFromSessionId`). Seven such pairs exist on this machine; four forks had sent a request of their own. For each, the fork's first own request is compared with the parent's last request before the fork (parent prefix = cache read + cache write of that request).

| Pair | Parent prefix (read + write) | Fork's first own request: read / write | Gap to parent's last request |
| :--- | ---: | ---: | ---: |
| A | 39,816 + 21,360 = 61,176 | 61,176 / 12,943 | 97 s |
| B | 283,809 + 842 = 284,651 | 284,651 / 6,187 | 187 s |
| C (same parent as B) | 283,809 + 842 = 284,651 | 284,651 / 6,084 | 143 s |
| D | 168,239 + 343 = 168,582 | 168,582 / 7,708 | 709 s |

All Opus 5.5. **Result: yes.** The fork read the parent's whole prefix (equal to the token), and wrote only what it added itself. The fork file also repeats the parent's earlier requests with the same message ids, so the app's Fork is a real session fork, and the prefix is unchanged because the app sends the same system prompt and tools in both sessions. The other three forks had not sent a request yet (no data).

## 2. CLI-built base opened in the app

Setup: `claude -p --model haiku --setting-sources "" --tools ""`, a 62 KB random-word packet, then a `--resume <base> --fork-session` fork, which wrote 330 and read 48,419 (warm). That fork was opened with `claude --desktop --resume <fork-id>` and one short message was sent in the app.

| Request | Where | Version | Read | Write |
| :--- | :--- | :--- | ---: | ---: |
| Base, first request | CLI `-p` | 2.1.332 | 649 | 47,755 |
| Warm fork | CLI `-p` | 2.1.332 | 48,419 | 330 |
| First message after adoption | **app** | 2.1.335 | **0** | **89,247** |

1. `claude --desktop --resume <id>` opened the **same** session id (the app's record has `cliSessionId` equal to the fork id, no `forkedFromSessionId`). It cannot run from a non-interactive shell.
2. **Result: miss.** The request read nothing and rewrote 89,247 tokens: the 48.4K history plus about 41K more. That 41K is not only what the app adds (its tools and prompt append, see `2026-12-02-claude-context-discovery.md` §4): the CLI base was built with `--setting-sources "" --tools ""`, so the standard tools, user settings, MCP servers and skills it lacked are part of it too. So a base built by the CLI does not warm a session adopted by the app.
3. The 10-minute gap is inside the 1-hour cache entry, so time does not explain it. Confound: the CLI was 2.1.332 and the app's engine 2.1.335; a different version alone could also change the prefix. A third confound: the base used a stripped profile (no tools, no setting sources) that the app does not use. One run (n = 1). The result does not separate these causes; a CLI base with default settings and full tools on the app's version was not tested, although the app-only tools make a miss likely.
4. Not measured: the `--fork-session` variant (it would make a new id, but the prefix problem is the same: the first message in the app pays the full write).

## 3. Ranked desktop path

1. **Fork in the app (works, measured in §1).** A base session made in the app, forked with the app's Fork action, reads the base in full. Cost: the base is built by hand in the app, and the first request of that base is paid once.
2. **CLI base for CLI work** (`faber-cache open`, feature 01). Unchanged; do not hand a CLI base to the app.
3. **CLI to app handoff: not worth building.** It rewrites the whole prefix (about 89K here) on the first app message; adopting it once makes that session a new app-side base, which is no better than building the base in the app.

What `faber-cache` could add on the app side: a warm check (read the base's last request from the session file and report cache age against the 1-hour entry) and the packet and key logic for building the base. A first step needs no new app behavior: the packet text is pasted or loaded as the base's first message.

## 4. Open

1. The app Fork menu path was not clicked through; the forks in §1 come from existing records only.
2. §1 forks are Opus with large histories; a short Haiku base forked in the app was not measured.
3. Version confound in §2 (2.1.332 CLI vs 2.1.335 app).
