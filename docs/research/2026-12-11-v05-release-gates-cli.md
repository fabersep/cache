---
id: project.faber-cache.research.v05-release-gates-cli
type: research
status: draft
last_updated: 2026-12-11
---

# Feature 05 release gates, CLI route (2026-12-11)

> **Question:** does the system-prompt route of `faber-cache` 0.5.0 meet the three release gates of feature 05 section 8 (matched headless and interactive control, expiry, fan-out) on the released Claude Code?
> **Answer:** all three gates PASS. A second fresh session reads the packet in headless and in interactive mode (100% and 99.7% of the packet's tokens above the control, bar 90%); the packet is read 50 minutes after a write and after a read, and written again 71 minutes after the last read; five parallel tasks after one warm-up each read it (100.3%).

## 1. Setup

- `faber-cache` 0.5.0 (release candidate, linked globally), Claude Code `2.1.345`, model `claude-haiku-5-5`, macOS, claude.ai subscription login. Task prompts were one line ("Reply with the single word: <w>"), each different. The effort was not set in either arm (`faber-cache run` has no effort option; the measured model does not key the cache on effort, see `feature05-cli-gates` section 1).
- Three fresh scratch projects under the system temp folder, outside the repository, each with a short `AGENTS.md`, a `CLAUDE.md` of `@AGENTS.md`, and a generated `docs/master-prd.md` of 40 to 45 KB of word salad (own vocabulary per project, so no project can hit another's cache). `FABER_CACHE_HOME` pointed at a scratch folder per project (`<scratch>/home*`); the owner's cache records were not touched. The measuring machine's user-level memory and plugins loaded in every run, in both arms; the owner's `MEMORY.md` was in `claudeMdExcludes` as `faber-cache open --print` adds it.
- **Treatment arm:** `faber-cache run --project <dir> --model claude-haiku-5-5 --json "<task>"` (headless; first-request usage from the run record) and the command printed by `faber-cache open --print` (interactive).
- **Control arm, headless:** `claude -p --output-format stream-json --verbose --model claude-haiku-5-5 --settings '{"claudeMdExcludes":[<same three paths>]}' --tools Read,Glob,Grep --permission-mode dontAsk "<task>"`, run in the same folder: the treatment's arguments (read from `src/engines/claude.ts`) without `--append-system-prompt-file`. First-request usage is the first `assistant` event.
- **Control arm, interactive:** the `open --print` command without `--append-system-prompt-file`.
- **Interactive driving:** `expect` spawned `claude` with the prompt as the initial argument, in a clean environment (`env -i` with `HOME`, `PATH`, `USER`, `TERM`, as in `cli-route-small-tests` section 5). The folder-trust prompt has "No, exit" preselected: the script sends Down and Enter. It waited 25 s for the reply, sent `/exit`, and the numbers were read from the first `assistant` entry of the session file (`~/.claude/projects/<slug>/<session>.jsonl`). Four sessions in about 4 minutes, no failures.
- Cache preparation was the same in both arms: one first session each, then the second fresh session of each arm within the hour (minutes later). Every figure below is the first request of a session. "Total" is input + cache write + cache read. Packet tokens = total of the treatment's first request minus total of the control's first request.

## 2. Gate 1: second fresh session, headless and interactive (AC-12, AC-64)

| Arm | Session | Input | Cache write | Cache read | Total |
| :--- | :--- | ---: | ---: | ---: | ---: |
| Headless, packet | 1 | 2 | 30,020 | 0 | 30,022 |
| Headless, control | 1 | 2 | 13,297 | 0 | 13,299 |
| Headless, packet | 2 | 2 | 2,840 | 27,179 | 30,021 |
| Headless, control | 2 | 2 | 2,842 | 10,455 | 13,299 |
| Interactive, packet | 1 | 2 | 31,390 | 10,852 | 42,244 |
| Interactive, control | 1 | 2 | 14,620 | 10,852 | 25,474 |
| Interactive, packet | 2 | 2 | 11,747 | 30,492 | 42,241 |
| Interactive, control | 2 | 2 | 11,749 | 13,777 | 25,528 |

| Mode | Packet tokens (first sessions) | 90% bar | Read above control in session 2 | Share | Result |
| :--- | ---: | ---: | ---: | ---: | :--- |
| Headless | 16,723 | 15,051 | 27,179 - 10,455 = 16,724 | 100.0% | **PASS** |
| Interactive | 16,770 | 15,093 | 30,492 - 13,777 = 16,715 | 99.7% | **PASS** |

1. The packet token count is positive in both modes. The second sessions' own totals give 16,722 (headless) and 16,713 (interactive); the verdict is the same with either.
2. The control's second session reads only the shared head (10,455 and 13,777) and writes the rest again; the packet session writes about the same small remainder (2,840) and reads the packet as well.
3. In the interactive treatment, session 2 writes 11,747: the part of the interactive head that is rewritten in every session (about 11.7K, in both arms), not packet.

## 3. Gate 2: expiry (AC-52 / `FR-03` related)

One scratch project of its own, packet of about 22.5K tokens (control first request: total 13,302; packet's first request: total 35,838). Four `faber-cache run` calls from one background shell script, with waits of 50 min, 51 min and 65 min (the shell's `sleep`; the last wait ran 71 min on the clock, the laptop slept in it); nothing else touched the project's key.

| Run | Clock | Since previous request | Input | Cache write | Cache read |
| :--- | :--- | ---: | ---: | ---: | ---: |
| A (first) | 16:08:56 | none | 2 | 28,031 | 7,805 |
| B | 16:59:00 | 50 min after A's write | 2 | 2,781 | 33,055 |
| C | 17:50:42 | 52 min after B's read | 2 | 2,781 | 33,055 |
| D | 19:02:20 | 72 min after C's read | 2 | 35,836 | 0 |

| Criterion | Result |
| :--- | :--- |
| A session within the hour after a read 50 minutes earlier reads the packet (C, 52 min after B's read) | **PASS**: read 33,055, write 2,781, the same as B |
| A session more than an hour after the last read writes the packet again (D, 72 min after C) | **PASS**: write 35,836 and read 0, the whole input written again (A's total 35,838) |

B also read 50 minutes after the write alone. A read refreshes the one-hour lifetime: C, 102 minutes after the write, still read the packet, as in `cli-route-small-tests` section 6, now through `faber-cache run`. D's read of 0 shows that the shared head expired in that hour as well.

## 4. Gate 3: fan-out (AC-19) and the warm-up on a warm cache (AC-52)

A fresh project (packet about 17.8K tokens), `limits.parallel` set to 5 in the scratch `config.json` (the default 4 would start the fifth task after another finished). Treatment: `faber-cache run --tasks <file>` with five tasks (it sent one warm-up, then ran the five, started 3 s later). Control, prepared the same way: one plain `claude -p` warm-up, 5 s later five plain `claude -p` in parallel.

| Arm | Request | Input | Cache write | Cache read | Total |
| :--- | :--- | ---: | ---: | ---: | ---: |
| Packet | warm-up | 2 | 23,331 | 7,805 | 31,138 |
| Control | warm-up | 2 | 5,504 | 7,796 | 13,302 |
| Packet | tasks 1 to 5 (each) | 2 | 2,782 | 28,354 | 31,138 |
| Control | tasks 1 to 5 (each) | 2 | 2,844 | 10,456 | 13,302 |

Packet tokens 17,836, 90% bar 16,052. Each of the five tasks read 28,354 against the control task's 10,456: 17,898 above (100.3%). **PASS.** All five were identical in each arm.

AC-52, same project 10.5 minutes after the packet was written: a control run (total 13,302) read 10,456; a fan-out of two tasks sent its warm-up, which read 29,485 and wrote 1,651 (total 31,138), 19,029 above the control (107%, bar 16,052). **PASS.** Its two tasks read 28,354 each as before.

## 5. Verdicts

| Gate | Criterion | Result |
| :--- | :--- | :--- |
| 1 headless (AC-64) | second session reads at least 90% of the packet more than the control | PASS, 100.0% |
| 1 interactive (AC-12) | the same, from the session file | PASS, 99.7% |
| 2 expiry | a read 52 min before: reads; 72 min after the last read: written again | PASS |
| 3 fan-out (AC-19) | each of five parallel tasks after one warm-up, against a paired task | PASS, 100.3% each |
| AC-52 | warm-up on a warm cache | PASS, 107% |

## 6. Caveats

- One run per cell, as in the earlier notes; the five tasks gave identical figures, and the two modes agree within 0.3% of the packet.
- The interactive packets and the headless ones were measured on different projects (own vocabulary each).
- The "interactive" check drives a real terminal session through `expect`; it does not cover other terminals, other trust states or a session that is resumed.
- Expiry timing used the shell's `sleep` on a laptop that slept once; the last wait ran longer than planned (72 min), which is still past the hour. The wait between B and C was 52 min, not exactly 50.
- A first-run headless session read 0 although the shared head was cached by an earlier project (30,020 written); the head entries are per exact prefix and the scratch projects' first sessions are cold. This does not affect the comparisons, which always pair the same prefix.
