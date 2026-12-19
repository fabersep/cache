---
id: architecture
type: architecture
status: draft
last_updated: 2026-12-19
---

# FaberSEP Cache — Architecture

> **Purpose:** how FaberSEP Cache is built: modules, data on disk, the run flow, and how each engine is driven. What it does and why: [master-prd.md](master-prd.md) and [feature 01](features/01-shared-base-sessions/prd.md).

## 1. Shape

A Node package (`@fabersep/cache`, TypeScript, ESM, Node 20+, **zero runtime dependencies**) with three entry points over one core:

```mermaid
flowchart LR
    CLI["faber-cache CLI (src/cli.ts)"] --> Core
    MCP["faber-cache mcp (src/mcp.ts, stdio JSON-RPC)"] --> Core
    Lib["Library (src/index.ts)"] --> Core
    Core["Core (src/core.ts): decide, lock, build, warm, fork, record"] --> Packet["Packet (src/packet.ts + hygiene.ts)"]
    Core --> Reg["Registry and locks (src/registry.ts, lock.ts)"]
    Core --> Rec["Records (src/records.ts)"]
    Core --> Ad["Engine adapters (src/engines/*)"]
    Ad --> Claude["claude -p, stream-json"]
    Ad --> Agy["agy stream-json (prefix mode)"]
```

It drives the engines' own CLIs under the developer's existing logins; it never calls a model API itself (`NG-05`).

## 2. Modules

| Module | Role | Requirements |
| :--- | :--- | :--- |
| `src/config.ts` | Cache home (`$FABER_CACHE_HOME`, default `~/.faber/cache`), the config file, built-in tool profiles, defaults (lifetime 60 min, margin 5 min, bar 90%, limits) | `FR-10.3`, `FR-12.1` |
| `src/packet.ts`, `src/hygiene.ts` | Resolve the project's packet files in order, size check, secret and machine-path scan (the same rules as `@fabersep/memory`), content hashes, the rendered first message | `FR-01.1`, `FR-01.5`, `FR-10.1` |
| `src/key.ts` | The base key: engine, engine version, model, mode, profile, settings sources, per-machine-sections setting, packet hashes | `FR-01.4` |
| `src/lock.ts` | Exclusive lock files holding the owner's PID; a lock whose process is gone is taken over; waiting has a timeout | `FR-03.2`, `FR-03.5` |
| `src/registry.ts` | `registry.json`: per key the base and warm session IDs, times, uses, reference prefix and settings; "seen" marks for the second-call rule; written atomically under its own lock | `FR-03.1`, `FR-04.4` |
| `src/records.ts` | Append-only JSON lines per month (`records/YYYY-MM.jsonl`): run records and desktop events (base recorded, ping, fork first prompt, keep-warm stop, base replaced, base turn end); a failed desktop append only warns | `FR-09.1`; feature 07 `FR-02` |
| `src/measured.ts`, `data/measured-modes.json` | Measured modes shipped as package data: needs warm-up, break-even inputs, engine version and date; the break-even formula | `FR-02.2`, `FR-04.3`, `FR-11.3` |
| `src/engines/claude.ts` | Claude Code adapter: arguments per mode and profile, spawn with the packet or task on standard input, parse `stream-json`, first-request usage, resume errors | `FR-07.2` |
| `src/engines/agy.ts` | Antigravity (`agy`) adapter: prefix mode (packet first on `stream-json` stdin, no base session), profile-to-mode mapping, turn-1 usage parsing, `no cache guarantee` marking | `FR-07.3` |
| `src/core.ts` | `runTask`, `runTasks` (fan-out), `warm`, `status` (`open` moved to the terminal base route, feature 11) | `FR-02`–`FR-06` |
| `src/stats.ts`, `src/doctor.ts` | Read the records; engines installed and logged in, measured modes, what differs for a flagged miss; whether desktop session files could be read | `FR-09.3`, `FR-09.4`, `FR-12.5`; feature 07 `FR-03.9` |
| `src/prices.ts`, `data/list-prices.json` | Dated list-price table per model family: display label, dollars per million input tokens, the family's price ratios and an optional price step (`priceStepAbove`, a list-price fact; stats use the base price); feature 01 weights as the fallback | feature 07 `FR-04.6`, `FR-05` |
| `src/desktop-usage.ts` | Backfill of listed bases, token counts read from Claude Code session files (own session ID only, a request once, cached by session and file size), head and packet size per base, fork saving, ping cost, desktop route per project | feature 07 `FR-02.4`, `FR-03`, `FR-04` |
| `src/summary.ts` | `stats --today`, `--week`, `--since`: period, total block, per-project blocks, list-price dollars; the anonymous share card and its hygiene check | feature 07 `FR-01`, `FR-05`, `FR-06` |
| `src/mcp.ts` | Four tools over stdio; depth marker, read-only profile, task, turn and time limits, children stopped on timeout or disconnect | `FR-08` |
| `src/cli.ts` | `init`, `status`, `warm`, `run`, `open`, `keep-warm`, `terminal-watch`, `desktop-base` (and the desktop plugin's `desktop-*` commands and hooks), `handoff`, `statusline`, `stats`, `doctor`, `report`, `update`, `mcp`; an unexpected error prints one line and goes to the error log, and a hook never fails the prompt | `FR-12`; feature 09 `FR-05.4`; feature 13 `FR-01`–`FR-07` |
| `src/handoff.ts`, `src/statusline.ts` | Hand-off files under `handoffs/<project>/` (a git worktree counts as its main checkout, so a desktop fork in another worktree finds the hand-off): new path and leave-out list, newest or named, remove, 7-day clean-up inside `handoff`, `desktop-base` and `open` (also of `statusline/` session files left by earlier versions); the terminal status line's context size | feature 08 `FR-01`, `FR-05` |
| `src/health.ts` | Health states (`ok`, `likely dropped`, `broken`, `unknown`) of terminal keys and fork-route bases in `health.json`, the terminal packet-read check against the key's reference read, the warning and report lines, the error log | feature 09 `FR-01`, `FR-02`, `FR-05` |
| `src/report.ts` | `faber-cache report`: versions, platform, states, allowlisted error fields and the last day's records; redaction (project paths and names to a short hash, home to `~`, e-mail, user and machine names, the secret scan); a `gh` issue or a prefilled link only after a yes | feature 09 `FR-06` |
| `src/bin.ts` | Starts an engine binary; a `.js` path runs through Node, so the same settings work on Windows | feature 09 `FR-07` |
| `src/terminal-base.ts`, `src/terminal-open.ts`, `src/terminal-watcher.ts`, `src/terminal-status.ts` | Terminal base route of `open` (feature 11): the key (system-prompt key parts plus a stem without the packet hash), `terminal-bases.json`, the four open cases and their one line, the optional confirmation, the headless build (retried once), the interactive fork under the key's lock, the missing-base recovery, the fork's first request from telemetry (last read and health), one detached watcher per key (heartbeat, single owner, 50-minute headless resume ping, lapse, end time, packet and login checks, `caffeinate -i` on macOS), and the `status` section and status band | feature 11 `FR-01` to `FR-07` |
| `src/update.ts` | `faber-cache update` and `update --check` (`--json`): anonymous npm registry read, installer and global-folder writability detection, npm global install, `claude plugin list --json` and marketplace/plugin update, detached 2 s daily background check (`_update-check-bg`), atomic `update-check.json`, 24-hour throttled terminal stderr notice, `desktop-base` update note, `statusline` segment, and `FABER_CACHE_NO_UPDATE_CHECK=1` / `config.updateCheck` opt-outs | feature 13 `FR-01` to `FR-07` |
| `plugin/` | Separate Claude desktop plugin (`faber-cache-base`, `faber-cache-keep-warm` and `faber-cache-report` skills, hooks, status band mod); calls `faber-cache` commands and keeps no packet logic of its own. The hooks keep each desktop base's health on its record (fork's first request, app version, packet change), so the band shows it without reading anything else; the `UserPromptSubmit` hook stops a second `faber-cache-base` prompt while a base of the project is active (feature 06 `FR-02.6`) | feature 06 `FR-01`, `FR-02`, `FR-06`; feature 09 `FR-04` |

## 3. Data on disk

Everything lives under the cache home, outside every checkout (`FR-10.3`):

```text
~/.faber/cache/
  config.json            projects (packet files, profiles), limits, model
  registry.json          bases per key, "seen" marks
  locks/<key>.lock       build lock per key (PID inside)
  locks/registry.lock    short lock around registry writes
  records/YYYY-MM.jsonl  one line per build, warm-up, run, open and terminal ping, and per desktop event
  desktop-usage-cache.json  token counts and times per desktop session, by file size (no message text)
  handoffs/<project>/    hand-off summaries (feature 08), removed once continued or after 7 days
  statusline/<session>.json  left by versions before the hand-off warning was removed; cleaned up 7 days after the last write (feature 08 FR-05.7)
  health.json            health states of terminal keys and fork-route bases (feature 09)
  errors.jsonl           unexpected errors with their stack (feature 09 FR-05.4); stays local
  terminal-bases.json    terminal bases of `open` and their keep-warm watchers (feature 11)
  locks/terminal-<key>.lock  build, fork-start and ping lock per terminal key (feature 11 FR-01.5, FR-05.7)
  update-check.json      daily npm registry check result, timestamp and last terminal notice time (feature 13 FR-04.1)
  reports/               reports written by `faber-cache report` (feature 09 FR-06.3)
```

Nothing deletes: an expired entry is replaced on its next build; engine sessions stay under the engine's own clean-up (`FR-08.6`).

## 4. Run flow

`runTask` follows the PRD's flow (`FR-05`):

1. Build the packet (refuse on size or hygiene findings before any engine starts) and compute the key.
2. Look up the registry. A fresh entry (last read within lifetime minus margin) is forked directly.
3. Otherwise decide whether to build (`FR-04.3`, `FR-04.4`): expected uses ≥ the mode's break-even count, or break-even 1, or a second call within the lifetime ("seen" mark), or `warm`/fan-out. If not, run once with the packet in front and record a no-base run. On the default route (no route and no mode named, feature 05 `FR-11`: default-prompt mode, or the system-prompt route when `excludeDynamicSystemPromptSections` is off) the call builds unless `--uses` and the task count are both 1.
4. Take the key's lock (wait up to `lockWaitSec`; on timeout run with no base, recorded as "lock timeout"). Re-check freshness under the lock, so a waiter forks what the builder made.
5. Build: send packet + "reply ready"; record the build. If the mode needs a warm-up, fork the base once with a fixed short message (retry once on failure); record each attempt. Write the registry entry only after success; release the lock.
6. Fork the warm session (or the base), send the task, record the run with the first request's usage, the read share against the reference prefix, and a cache-miss flag under the bar. Update the last read time.
7. A resume error on the fork drops the entry and rebuilds once (`FR-03.5`).

A fan-out (`runTasks`) does steps 1–5 once with uses = number of tasks, then runs the forks with a parallel limit.

## 5. Claude Code adapter

- **Fixed-prompt mode:** `claude -p --output-format stream-json --verbose --model <m> --system-prompt <fixed> --setting-sources "" --strict-mcp-config --tools <profile tools> --permission-mode <profile mode>`.
- **Default-prompt mode:** the same without `--system-prompt`, `--setting-sources` and `--strict-mcp-config`, so the developer's own settings, hooks and MCP servers apply; refused unless `excludeDynamicSystemPromptSections` is on in the user's settings (`FR-01.6`).
- **Fork:** `--resume <id> --fork-session`. **Interactive open (feature 11):** a headless base built with `--append-system-prompt-file <packet>` and per-run `--settings` (packet files excluded), then `claude <same flags> --resume <base> --fork-session`; a keep-warm ping is `claude -p <same flags> --resume <base>`.
- **Usage:** the first `assistant` event's `message.usage` is the first request (input, cache write, cache read); the `result` event gives the reply, the session ID and the totals.
- **Resume error:** a result whose errors say "No conversation found".
- Every child gets `FABER_CACHE_DEPTH=<n+1>`; the MCP server refuses `cache_run` at depth ≥ 1 (`FR-08.3`).
- The binary is `claude` on `PATH`, or `$FABER_CACHE_CLAUDE_BIN` (tests use a fake engine).

## 5b. Antigravity (`agy`) adapter

- **Prefix mode (`FR-07.3`):** `agy` has no fork flag, so every run starts a fresh conversation with the packet in front of the task, sent as a `stream-json` user message on standard input (`agy --input-format stream-json --output-format stream-json --disable-slash-commands`). No base session is stored in `registry.json`; `open` and `warm` are refused for `agy`.
- **Profiles (`FR-10.2`):** read-only profiles pass `--mode plan` with `read_file(*)` allowed; `acceptEdits` passes `--mode accept-edits`; `--dangerously-skip-permissions` is passed only when the project's config explicitly sets `bypassPermissions` (never via MCP).
- **Usage:** the first `step_update` (`step_type: "agent_response"`, `state: "DONE"`) gives the first request's usage (`input_tokens` = uncached input, `cache_read_tokens` = cache read); the `result` event gives the reply, conversation ID and totals.
- **Verification (`OQ-02`):** measured 2026-11-29 (`FR-11.5`, 0/1/10 min) at 0% turn-1 cache read across independent runs (cause, and the resume, rules-file and ACP checks: research note §3b); `doctor` reports `no cache guarantee`, and runs record `unverified: true` with `"unverified: no cache saving promised"`.
- The binary is `agy` on `PATH`, or `$FABER_CACHE_AGY_BIN` (tests use `test/fake-agy.ts`).

## 6. Break-even

Costs in input-token units: input 1, cache write (1-hour) 2, cache read 0.1. For a packet of `P` tokens:

- no base, `n` runs: `n · 2P`
- base: `2P` (build) + warm-up cost (if needed) + `n` forks, each `0.1 · read + 2 · tail`

The break-even count is the smallest `n` for which the base path costs at most 10% more than the no-base path; measured inputs per mode are in `data/measured-modes.json`.

`src/cost.ts` holds the same weights (plus five-minute writes at 1.25 and output at 5) for `stats` (`FR-09.6`). Claude Code's reported `total_cost_usd` is a fresh session's own cost but, for a forked session, includes the parent's, so records keep it only for runs that resume nothing, and `stats` prices everything from tokens at the dollar rate those runs give. `bench/ab.mjs` measures the saving against fresh sessions directly (`bench/README.md`).

## 7. Testing

`node:test` with a fake `claude` (`test/fake-claude.mjs`): it keeps sessions in a temp folder and reports cache reads from the shared prefix, with switches for failures, resume errors and delays. Tests cover the AC scenarios that do not need a real engine; the measurements (`FR-11`) run against the real CLI.
