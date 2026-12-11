---
id: project.faber-cache.research.v05-release-gates-desktop
type: research
status: draft
last_updated: 2026-12-11
---

# Feature 06 release gates, desktop base (first run, 2026-12-11)

> **Question:** does the `faber-base` plugin of `faber-cache` 0.5.0 meet the release gates of feature 06 section 8, and the manual scenarios left by the build (`AC-08`, `AC-09`, `AC-10`, `AC-16`, `AC-20`, `R-07`), in the desktop app?
> **Answer:** partly. Forks read the whole base, forks do not inherit the watcher, the stop wake is one request with nothing after it, keep-awake holds and releases, and a watcher pings at once when the Mac wakes past the 50-minute gap. Three things fail or change the design: **(1) only a fork's first request refreshes the base; later requests in an existing fork keep only the fork's own cache warm**, so counting every fork prompt as activity let the base go cold (stop wake wrote 40,574); (2) a fork's first request writes about 2.5K, not under 1K, while the base has a running background command; (3) a changed end time does not reach a running watcher, and the status band does not redraw on its own. Gate 2 (100 idle minutes) and the long-sleep half of gate 4 were not run.

## 1. Setup

- Desktop app (Code tab), Claude Code `2.1.345`, model `claude-haiku-5-5`, macOS, claude.ai subscription login. `faber-cache` 0.5.0 (release candidate, linked globally); plugin `faber-cache-desktop` installed from a local marketplace pointing at the release branch's `plugin/` folder. A new desktop session saw the skill without an app restart.
- Project: this repository. Desktop packet 2 Read-sized files (`docs/` files beyond what the app auto-loads).
- One base, two forks (made with the app's Fork action), one new session without Fork. Keep-warm planned to 21:40, later moved to 22:00 (see section 6). Times are UTC (the machine's local time on the day).
- Numbers are each request's `cache_read_input_tokens` and `cache_creation_input_tokens` from the session files (`~/.claude/projects/<slug>/<session>.jsonl`); the base record from `~/.faber/cache/desktop-bases.json`; sleep and wake times from `pmset -g log`; the sleep hold from `pmset -g assertions`.

## 2. Timeline

| Time | Session | Event | Read | Write |
| :--- | :--- | :--- | ---: | ---: |
| 16:09:47 | base | `/faber-base`, first request (cold) | 0 | 50,009 |
| 16:09:55 | base | after reading the 2 packet files | 53,651 | 10,687 |
| 16:10:43 | base | keep-warm plan to 21:40, watcher started (background command) | 65,483 | 436 |
| 16:10:47 | base | last base request of the morning (base = 66,282 tokens) | 65,919 | 363 |
| 16:25:49 | fork 1 | first request | 66,282 | 2,450 |
| 16:28:29 | fork 2 | first request | 66,282 | 2,562 |
| 16:33:08 | new session (no Fork), same project | first request | 29,444 | 19,260 |
| 16:40:12 | fork 1 | second message | 68,732 | 333 |
| 17:10:04-17:11:44 | Mac | lid closed (clamshell sleep) | | |
| 17:11:46 | fork 1 | its own one-shot wake-up prompt | 69,635 | 110 |
| 18:01:43-18:07:08 | Mac | lid closed; the 50-minute gap ended at 18:01:44, during the sleep | | |
| 18:07:10 | base | **ping** wake on waking (2 requests) | 66,282 / 66,895 | 613 / 372 |
| 18:16:24 | fork 1 | message 65 min after its last request | 66,282 | 3,810 |
| 18:24:17 | base | keep-warm plan moved to 22:00 (2 requests) | 67,267 / 68,748 | 1,481 / 483 |
| 20:13-21:00 | fork 1 | recurring "ok" every 30 min (scheduled in the fork) | 74,577-74,603 | 13-239 |
| 20:52:48-20:56:54 | Mac | lid closed; 9 min after the last fork prompt, so no ping on waking (correct) | | |
| 21:40:02 | base | **stop** wake (1 request), at the old end time | **29,444** | **40,574** |
| after 21:40 | base | no request; sleep hold released | | |

## 3. Results per gate and scenario

| Gate / scenario | Criterion | Result |
| :--- | :--- | :--- |
| §8.1, `AC-10` | two forks inside the hour read the whole base and write under 1K | **Read: PASS** (both 66,282 = the whole base). **Write: FAIL** (2,450 and 2,562). Earlier runs with no background command wrote 489 to 739; here the fork also copies the base's running background task (the app adds "This conversation is a copy. This background work belongs to the original") and other app reminders. About 4% of the base. |
| `AC-09` | a fork does not inherit the watcher | **PASS**: both forks got the app's copy note, ran no task of their own, and only the base was woken (18:07). |
| `AC-20` | a new session without Fork does not read the base | **PASS** (not a strict pair): read 29,444, the app's shared head, against the base's 66,282. A paired new session in a project with no base was not run. |
| `AC-16` | the band shows likely-warm time, pings, end time and read share | **Partly**: all fields shown in the base and in forks ("likely warm (60m left, not confirmed) / pings / keep-warm until 21:40 / last request: 65919 read, 363 written (99% read share)"); a new session shows "no desktop base" with its own numbers. **FAIL**: the band does not redraw by itself; it showed "60m left" at 16:12 and at 16:24. |
| `AC-08` | ping and stop wakes counted; nothing follows the stop | **PASS**: ping 2 requests, stop 1 request, no base request after the stop. |
| §8.2 | 100 min with no fork, then a fork reads the whole base; one stop wake and nothing after | **Not run** (the fork kept writing; see §8.3). The stop half passed (`AC-08`). |
| §8.3 | a fork prompt every 30 min: base not woken for two hours; idle: one wake per 50 min reading the whole base | **Literal PASS, intent FAIL**: the base was not woken from 18:24 to 21:40 while fork 1 wrote every 30 min, but the base went cold: the stop wake read only the app's head (29,444) and wrote 40,574. The idle half: the one ping (18:07) read the whole base. |
| §8.4 | after a sleep shorter than the lifetime the watcher pings on waking; after a longer one it does not wake the base and `status` shows the lapse | **Short sleep: PASS** (lid closed at 18:01:43, one second before the 50-minute point; ping at 18:07:09, 1 s after waking, reading the whole base). A sleep ending before the 50-minute point (20:52-20:56) correctly gave no ping. **Long sleep: not run.** |
| `R-07` | `caffeinate -i` tied to the watcher keeps the Mac awake, releases at the end, keeps the base warm | **Partly PASS**: the hold (`PreventUserIdleSystemSleep`, on behalf of the watcher's process) stood from 16:10 to 21:40 and was gone after the stop; every sleep in that window was a lid close or a maintenance sleep, none an idle sleep. A strictly idle hour (no input, lid open) was not isolated. |

## 4. Finding: only a fork's first request refreshes the base

A prompt cache entry covers the whole prefix up to its breakpoint, and a read refreshes the lifetime of the entry it hits, not of shorter prefixes inside it. The base's entry (its conversation up to its last request) is read by:

- the base's own requests, including ping and stop wakes;
- a **new** fork's first request (its prefix up to the fork point is the base's entry; 16:25, 16:28 and, on 2026-12-09, forks at +55 and +106 min).

Later requests in an existing fork read the fork's own, longer entry (here 68.7K to 74.6K) and leave the base's entry to age. On the day: last base read 18:24:20; fork 1 wrote at 20:13, 20:43 and 21:00 (each read 74.5K of its own); the stop wake at 21:40 found the base cold (read 29,444, write 40,574).

Consequence for feature 06 `FR-03.2` and `FR-03.6`: the watcher counts every fork prompt as activity that holds the ping back. It should count only a fork's **first** prompt (the one carrying the app's fork note), and base prompts. Proposed change in section 7; it needs the owner's approval (behavior change).

The cost side of the same fact: a fork's first request pays the base at the read price and writes only its own new part (fork notes and message); the base is not written again. See [cost-model-base-and-forks](2026-12-11-cost-model-base-and-forks.md).

## 5. Other observations

- **Scheduled prompts in a fork count as fork prompts**: the `UserPromptSubmit` hook recorded the fork's one-shot wake-up (17:11:44) and its recurring cron prompts (20:13, 20:43, 21:00). A one-shot wake-up (`ScheduleWakeup`) fires once and is not renewed unless the model schedules another; a recurring cron job is what "every 30 minutes" needs.
- **A wake-up due during sleep fires on waking**: the fork's wake-up due at 17:11:00 ran at 17:11:44, the moment the Mac woke.
- **A fork's own tail expires on its own clock**: fork 1 at 18:16 (65 min after its last request) read the base part (66,282, warm from the 18:07 ping) and wrote its own part again (3,810).

## 6. Defects found

1. **Watcher end time is read once.** The plan moved the end to 22:00 at 18:24, but the watcher started at 18:07 kept 21:40 and stopped then; a watcher started after the change would have used it. Fix: re-read the base record's `until` on every check.
2. **Status band does not redraw.** The text is drawn only when the app redraws the band, so "minutes left" goes stale. Fix: redraw at least once a minute (tracked with the band redesign: base part and the fork's own part shown apart).
3. **Watcher counts every fork prompt** (section 4).

## 7. Proposed spec change (owner decision)

Feature 06 `FR-03.2`/`FR-03.6`: "a fork prompt" becomes "a fork's first prompt"; later prompts in a known fork are recorded (for `status`) but do not hold the ping back. With that, a base whose forks keep working all day is pinged every 50 minutes (about 7.5% of a rewrite per ping, see the cost note) and stays warm for every new fork.

## 8. Not done

Gate 2 (100 idle minutes, then a new fork) and the long sleep of gate 4 (lid closed over an hour, `status` shows the lapse); a paired control for `AC-20`; a strictly idle hour for `R-07`.
