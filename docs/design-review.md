# Design review: feature 01 (2026-11-28)

The design and the spec of [01-shared-base-sessions](features/01-shared-base-sessions/prd.md) were reviewed by a second model (Gemini, through Antigravity) in two phases: design (3 rounds) and spec (2 rounds), both ending with no open finding. 19 findings: 4 blocker, 12 major, 3 minor; 18 accepted, 1 partly (containers out of scope). One finding (`F-10`) was settled by a new measurement instead of an argument.

| ID | Severity | Ruling | Decision |
| :--- | :--- | :--- | :--- |
| F-1 | Blocker | Accept | Forks keep the base's exact tool schema; nested forks are blocked at run time by a depth environment variable that the MCP server checks (`cache_run` refused at depth ≥ 1). |
| F-2 | Blocker | Accept | Read share = cache read of the fork's **first request** ÷ the reference session's first-request prefix (input + cache write + cache read). Never cumulative run usage. |
| F-3 | Major | Accept | Build threshold per mode, from measured write, warm-up and read costs; warm-up cost counted in `KPI-02` and `stats`. Headless `run` defaults to the fixed-prompt mode; the default-prompt mode (with warm-up) is for `open` and when asked. |
| F-4 | Major | Accept | Default-prompt mode requires `excludeDynamicSystemPromptSections` and keys on it. Bases are per (project, tool profile). Hook output at fork time is recorded as fork-time tokens. |
| F-5 | Major | Accept | agy caching is unverified until independent single-turn `agy -p` runs show a turn-1 cache read. |
| F-6 | Major | Accept | One lock across build, warm-up and the atomic registry write; a failed warm-up is retried on the same base. Fresh = last read within the lifetime minus 5 minutes. |
| F-7 | Major | Partly | v0.1 runs on the host only (containers are a non-goal); per-host registry and stats are stated non-goals. |
| F-8 | Major | Accept | MCP `cache_run`: max tasks per call, max turns per fork, wall-clock timeout, children killed on cancel or disconnect; read-only in v0.1. |
| F-9 | Minor | Accept | `FR-11` measures at 1, 10 and about 55 minutes after the previous read, plus once past the lifetime; missing sessions are detected by the engine's resume error; subagents deferred past v0.1. |
| F-10 | Major | Accept (measured) | Fixed-prompt mode with `Read,Glob,Grep` in a project folder: direct forks read 95.2%, a fork of a fork 100%, a constant tail of about 650 tokens. "Needs warm-up" is set per mode from `FR-11`'s measurement. |
| F-11 | Major | Accept | With no `--uses`: no base on the first call, a base on the second call for the same key within the lifetime (later narrowed to modes whose break-even count is above 1). |
| F-12 | Major | Accept | The read-share denominator per mode: the warm session when there is a warm-up, else the base; prefix mode uses the run's own first request. Runs without a base are never flagged as misses. |
| F-13 | Major | Accept | A command surface (`FR-12`): `init`, `status`, `warm`, `run`, `open`, `stats`, `doctor`, `mcp`. No clean-up command in v0.1; nothing deletes. |
| F-14 | Minor | Accept | A narrow `doctor` stays in feature 01; only the benchmark card is a later feature. |
| F-15 | Major | Accept | Lock wait timeout → run without a base, recorded; warm-up retried once, then a run without a base with nothing registered; an over-limit `cache_run` is refused whole. |
| F-16 | Major | Accept | `open` updates the last read on launch, writes an open record without usage, and refuses engines without a fork. |
| F-17 | Major | Accept | agy runs at 0, +1 and +10 minutes; any engine version change makes a new key; a full re-measure on a major version or when a new version's forks miss the bar; measured flags ship as package data. |
| F-18 | Minor | Accept | Master PRD aligned with the per-mode break-even and "warm-up when needed". |
| F-19 | Major | Accept | `AC-30` split per engine, a machine-path scenario added, `AC-13` given an external trigger, `AC-35` made observable. |
