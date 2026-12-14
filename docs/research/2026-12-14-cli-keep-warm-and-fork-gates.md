---
id: project.faber-cache.research.cli-keep-warm-and-fork-gates
type: research
status: draft
last_updated: 2026-12-14
---

# Claude Code CLI: keep-warm ping routes, fresh-session tail isolation, and interactive forks (2026-12-14)

> **Question:** Can a headless `claude -p` ping (with identical interactive-profile flags) keep an interactive `faber-cache open` packet warm? If not, what does a PTY interactive ping cost, why does every fresh interactive session rewrite ~12K tokens, and how does the terminal fork route (`--resume <base> --fork-session` + `claude -p --resume <base>`) compare?
> **Answer:**
> 1. **Fresh headless `-p` (interactive profile) vs interactive `open`: FAIL (0% packet hit in both directions).** Even with identical flags, `-p` builds a prefix ~511-551 tokens shorter than interactive mode.
> 2. **Fresh PTY interactive ping: PASSES hit (~100% packet read), but costs ~12.3K write per ping** (Opus 5.5 ~$0.108/ping vs ~$0.398 cold rewrite for a ~37K packet; break-even only 2-3 idle hours).
> 3. **Fresh-session tail isolation (no `faber-cache`, empty folder):** Normal user setup rewrites 14,872 tokens per fresh interactive session (skills ~6.6K + MCP ~5.8K + user memory ~3.2K); `faber-cache` already reduces this to 12,331 by excluding `MEMORY.md`; stripping all user settings and MCP (`--setting-sources "" --strict-mcp-config`) still leaves 6,698 rewritten.
> 4. **Terminal fork route (`--resume <base> --fork-session`) + headless resume ping (`claude -p --resume <base>`): PASSES and is >2x cheaper on both opens and pings.** Interactive forks read 93% (63,503 read, 4,474-4,970 write, ~$0.050/open on Opus 5.5) and headless `claude -p --resume <base>` reads 94% (62,686 read, 4,283 write, ~$0.047/ping, no PTY required).

---

## 1. Setup

- Claude Code `2.1.346`, `faber-cache 0.7.1`, model `claude-haiku-5-5`, macOS, claude.ai subscription login, `excludeDynamicSystemPromptSections: true` in user settings.
- Clean environment (`env -i HOME=<home> PATH=<path> USER=<user> TERM=xterm-256color`) for every `claude` invocation so no host environment variables leaked into the runs.
- Three isolated scratch projects (`projA`, `projB`, `projC`) under the system temp folder, each with a short `AGENTS.md`, `CLAUDE.md` containing `@AGENTS.md`, and a generated ~48 KB `docs/master-prd.md` of unique word salad (~37K packet tokens, distinct vocabulary per project so projects cannot collide in cache).
- Each project used its own `FABER_CACHE_HOME` under the scratch directory. Packet files and `--settings` JSON (`claudeMdExcludes` + `statusLine`) were taken directly from `faber-cache open --print`.
- Interactive runs were driven via `expect` (accepting the folder-trust prompt on first run, waiting for the assistant reply, then sending `/exit`). Usage was read from the assistant entry of `~/.claude/projects/<slug>/<session>.jsonl`.
- Headless runs used `claude -p --output-format stream-json --verbose ...`; usage was read from the first `assistant` event.
- Total = `input_tokens + cache_creation_input_tokens + cache_read_input_tokens`. All writes were 1-hour entries (`ephemeral_1h_input_tokens`).

---

## 2. System-prompt route: cross-mode (`-p` vs interactive) and PTY ping

### 2.1 `projC` (Interactive #1 -> PTY Interactive #2 -> Headless `-p` -> Interactive #3 -> Interactive #4)

All runs used the exact same `--model claude-haiku-5-5`, `--append-system-prompt-file <packet>`, and `--settings` JSON (no `--tools`, no `--permission-mode`).

| Run | Mode | Input | Cache write (1h) | Cache read | Total | Result |
| :--- | :--- | ---: | ---: | ---: | ---: | :--- |
| C1 | Interactive `open` #1 (cold) | 2 | 49,516 | 10,897 | 60,415 | Wrote packet |
| C2 | **PTY Interactive #2** | 2 | **12,331** | **48,082** | 60,415 | **PASS** (+37,185 packet read) |
| C3 | **Headless `-p` (same flags)** | 2 | **48,377** | **11,525** | 59,904 | **FAIL** (-511 tokens, 0% packet read) |
| C4 | Interactive `open` #3 (right after C3) | 2 | 49,422 | 10,897 | 60,321 | Transient -94 token miss* |
| C5 | **Interactive `open` #4** | 2 | **12,331** | **48,082** | 60,415 | **PASS** (exact match to C1/C2) |

### 2.2 `projB` (Reverse direction: cold Headless `-p` -> Interactive `open`)

| Run | Mode | Input | Cache write (1h) | Cache read | Total | Result |
| :--- | :--- | ---: | ---: | ---: | ---: | :--- |
| A2-1 | Headless `-p` (cold, same flags) | 2 | 48,114 | 11,525 | 59,641 | Wrote headless packet |
| A2-2 | **Interactive `open` (10 s later)** | 2 | **49,293** | **10,897** | 60,192 | **FAIL** (+551 tokens, 0% packet read) |

### 2.3 `projA` (Initial check: Interactive -> Headless `-p` -> PTY Interactive)

| Run | Mode | Input | Cache write (1h) | Cache read | Total | Result |
| :--- | :--- | ---: | ---: | ---: | ---: | :--- |
| A1-1 | Interactive `open` #1 (cold) | 2 | 49,156 | 10,897 | 60,055 | Wrote packet |
| A1-2 | **Headless `-p` (same flags)** | 2 | **59,539** | **0** | 59,541 | **FAIL** (-514 tokens, 0% read) |
| B1 | PTY Interactive #2 (right after A1-2) | 2 | 49,059 | 10,897 | 59,958 | Transient -97 token miss* |
| B2 | **PTY Interactive #3** | 2 | **12,332** | **47,710** | 60,044 | **PASS** (+36,813 packet read) |

*\*Note: On both `projA` (B1) and `projC` (C4), an interactive session started immediately after a headless `-p` run showed a ~94-97 token shorter total and missed once; the next interactive run (`B2`, `C5`) hit in full. With no intervening `-p` run (`C1 -> C2`), the second interactive run hit on the first try.*

---

## 3. Fresh-session tail isolation (empty folder, no `faber-cache`)

To isolate why every fresh interactive session rewrote ~12.3K tokens even on a cache hit, two back-to-back interactive `claude --model claude-haiku-5-5` sessions were run in an empty folder with no `faber-cache`, no packet, and no project files:

| Variant | Session | Input | Cache write (1h) | Cache read | Total |
| :--- | :--- | ---: | ---: | ---: | ---: |
| Normal user setup (`claude`) | 1 | 2 | 17,766 | 10,897 | 28,665 |
| Normal user setup (`claude`) | **2** | 2 | **14,872** | **13,787** | 28,661 |
| Stripped (`--setting-sources "" --strict-mcp-config`) | 1 | 2 | 9,589 | 23,903 | 33,494 |
| Stripped (`--setting-sources "" --strict-mcp-config`) | **2** | 2 | **6,698** | **26,793** | 33,493 |

1. The 12.3K rewrite in `faber-cache open` is **not** caused by `faber-cache`; `faber-cache` actually reduced the baseline 14,872 write to 12,331 by excluding `MEMORY.md` (~2.5K) and moving it into the cached system-prompt packet.
2. `claude -p "/context"` (cost 0) in the same empty folder accounted for the user-setup tail injected after the system prompt: skills ~6.6K (built-in + synced + plugin skills), MCP tools and instructions ~5.8K, user memory files ~3.2K.
3. Even with all user settings, plugins, and MCP servers disabled (`--setting-sources "" --strict-mcp-config`), Claude Code still rewrites 6,698 tokens on every fresh interactive session.

---

## 4. Terminal fork route (`--resume BASE --fork-session`) + headless resume ping

One fresh scratch project (~37K packet, `faber-cache open --print` packet and excludes), Claude Code `2.1.346`, `claude-haiku-5-5`:

| Step | Command | Input | Cache write (1h) | Cache read | Total | Read share |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: |
| F1 | Interactive base (`--append-system-prompt-file ...`) | 2 | 49,051 | 10,897 | 59,950 | — |
| F5 | **Headless resume ping** (`claude -p --resume BASE`) | 2 | **4,283** | **62,686** | 66,971 | **94%** |
| F2 | **Interactive fork #1** (`claude --resume BASE --fork-session`) | 2 | **4,474** | **63,503** | 67,979 | **93%** |
| F3 | **Interactive fork #2** (`claude --resume BASE --fork-session`) | 2 | **4,970** | **63,503** | 68,475 | **93%** |
| F4 | Interactive resume ping (`claude --resume BASE`) | 2 | **4,970** | **63,503** | 68,475 | **93%** |

1. **Headless `-p --resume BASE` hits the interactive base at 94% (no PTY required):** unlike a fresh `-p` run (which missed completely in §2), `--resume` inherits the base session's `--system-prompt-snapshot`, so headless pings keep the interactive base warm cleanly.
2. **Interactive forks cut per-open writes by >2x:** 4,474-4,970 tokens written vs 12,331 for fresh `system-prompt` opens. Consistent with the earlier 2026-11-29 measurement ([engine-cache-facts §1d](2026-11-28-engine-cache-facts.md): 5,234 write, 53,166 read).

---

## 5. Cost comparison (Opus 5.5 list prices)

Using Opus 5.5 list prices from [cost-model-base-and-forks](2026-12-11-cost-model-base-and-forks.md) (1-hour cache write \$8/MTok, cache read \$0.20/MTok) for a ~37K packet:

| Operation | System-prompt route (fresh `open`) | Terminal fork route (`--resume --fork-session`) | Desktop base + fork |
| :--- | :--- | :--- | :--- |
| Cold base / cold `open` | 49.5K write + 10.9K read ≈ **\$0.398** | 49.1K write + 10.9K read ≈ **\$0.395** | 30K write + 20K read ≈ **\$0.244** |
| Warm `open` / fork | 12.3K write + 48.1K read ≈ **\$0.108** | 4.5K-5.0K write + 63.5K read ≈ **\$0.050** | 0.5K-2.5K write + 50K read ≈ **\$0.015-\$0.030** |
| One keep-warm ping | Headless fails; PTY ≈ **\$0.108** | Headless `--resume` ≈ **\$0.047** | Base-internal ping ≈ **\$0.026** |
| Idle break-even (vs 1 cold rewrite) | 2-3 idle hours (1-2h for 18K packet) | ~6-7 idle hours | ~9-10 idle hours |

---

## 6. Caveats

- One run per cell, consistent across three independent projects (`projA`, `projB`, `projC`) and matching earlier v0.5 and v0.1 measurements.
- Expiry timing (50 min / 65 min) for headless `--resume` pings warming interactive forks was not re-measured here; 1-hour refresh-on-read was already verified in [v05-release-gates-cli §3](2026-12-11-v05-release-gates-cli.md) and [desktop-morning-base-tests §3](2026-12-09-desktop-morning-base-tests.md), and should be confirmed as the release gate when the terminal fork route is built.
- Consecutive headless `--resume` pings (without an intervening interactive resume) may write less than 4,283 tokens (earlier headless-to-headless fork warm-up wrote 411 tokens); not isolated here.

---

## 7. Interactive forks of a headless-built base (feature 11 `R-01`)

One fresh scratch project (packet file 60 KB of unique word salad), Claude Code `2.1.346`, `claude-haiku-5-5`, the packet file and per-run settings taken from `faber-cache open --print`. The base was built headless (`claude -p --append-system-prompt-file <packet> --settings <same>` with one short message); each fork was an interactive `claude --resume <base> --fork-session` with the same flags, driven by `expect`, usage read from the fork's session file.

| Step | Command | Input | Cache write (1h) | Cache read | Total | Read share of base |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: |
| H1 | Headless base build | 2 | 55,559 | 0 | 55,561 | — |
| H2 | Interactive fork #1 (2.5 min later) | 2 | **13,679** | **44,510** | 58,191 | **80%** |
| H3 | Interactive fork #2 (2.7 min after H2) | 2 | **2,615** | **55,574** | 58,191 | **100%** |

1. **The first interactive fork of a headless base misses about 11K of it** and writes 13.7K; it then shares that interactive part with later forks. From the second fork on, forks read the whole base and write only 2.6K, less than the 4.5K-5.0K of forks of an interactive base (§4).
2. The miss matches the headless/interactive prefix difference of §2: the shared head before the system prompt differs between the two modes, so the first interactive request writes its own copy, which later interactive forks read.
3. **Not measured:** whether a headless resume ping refreshes that interactive part. A ping reads the base's headless prefix; if the interactive part is not refreshed, the first fork after a gap kept alive only by pings writes about 11K again (still far below a rebuild). One run per cell.

---

## 8. Headless resume pings of a headless-built base (feature 11 `R-03`, first look)

Measured with the built feature 11 code (`buildTerminalBase`, then the watcher's `step()` with a moved clock, so each ping is a real `claude -p <same flags> --resume <base>`), this repository as the project, Claude Code `2.1.346`, `claude-haiku-5-5`, two runs a few minutes apart. Usage is the first request of each call.

| Run | Step | Input | Cache write (1h) | Cache read |
| :--- | :--- | ---: | ---: | ---: |
| 1 | Base build (cold) | 2 | 31,051 | 11,525 |
| 1 | Ping 1 | 2 | 11,355 | 31,268 |
| 2 | Base build (packet already in cache from run 1) | 2 | 11,308 | 31,268 |
| 2 | Ping 1 | 2 | 158 | 42,576 |
| 2 | Ping 2 (no fork between) | 2 | 48 | 42,734 |

1. **Consecutive pings are tiny:** once the base's whole prefix is in cache, a ping writes 48 to 158 tokens and reads the whole base. The cost line uses the last recorded ping write once there is one.
2. **The first request after a cold build writes about 11K once** (run 1 ping 1; run 2's build wrote the same 11K because run 1 had already cached the packet part): the same "a base's own first request is not fully reused" effect as `GAP-01`, about 11K, written once per base.
3. Still open (`R-02`, from real use): whether pings keep an **interactive** fork's prefix warm through a gap. One run per cell.
