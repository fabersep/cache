---
id: project.faber-cache.research.desktop-base-load-and-ping-cost
type: research
status: verified
last_updated: 2026-12-10
---

# Desktop app: a base loaded by one command output, and what a keep-warm job run costs (2026-12-10)

> **Purpose:** answer feature 06 `R-01` (does a base loaded through one command output give forks the packet) and the open half of `R-02` (model requests per ping, per stop, per fork stop), and try the fork-activity skip of `FR-03.6`. Setup as in [desktop-fork-signal](2026-12-10-desktop-fork-signal.md): Claude desktop app (Code tab), `claude-haiku-5-5`, effort low. The base ran `/base-cmd`: one Bash call to a script that records the base and prints a 97.9 KB packet. Then `/keep-warm-test`: a recurring `CronCreate` job every 3 minutes for 15 minutes; each run calls a script that answers `ping`, `skip` (a fork of the base sent a prompt in the last 45 minutes, recorded by a `UserPromptSubmit` hook) or `stop` (end time, or not the base). Two forks were made after the second ping. Numbers from the session files and the scripts' logs (read by the measurer).

---

## 1. Summary

| Question | Answer | Key numbers |
| :--- | :--- | :--- |
| Does a 97.9 KB command output enter the base? | **No.** Claude Code saved it to a file and put a 2.2 KB preview into the session | Tool result: `Output too large (97.9KB). Full output saved to …` plus the first and last lines |
| Do forks read the whole base? | **Yes** | Forks read 54,854 (the base's whole prefix), write 489 and 739 |
| Requests per job run that answers `ping` | **2** (the Bash call, then the one-word reply) | Each reads the whole base; writes 74-86 and 117 |
| Requests per job run that answers `skip` | **2, the same as a ping** | Same numbers as a ping run |
| Requests per `stop` run | **3** (Bash, `CronDelete`, reply) | Writes 74, 117, 97 |
| Did the forks inherit the job? | **No, in this run** | Forks' `Stop` hook: `session_crons: []`; no job run in a fork. The 2026-12-09 test (D4) saw a fork run the inherited job |
| Fork-activity skip | Works as logic, saves nothing | Answers: ping, ping, skip, skip, skip, stop; the hook linked both forks to the base |

## 2. The base load

1. The base's first request wrote 17,884 and read 29,453 (shared head). The packet itself never entered the session: the Bash tool replaced the output over its size limit with a preview and a file path, and the skill told the model not to read files.
2. The exact limit was not measured; 97.9 KB is over it. A packet of a real project (about 37K tokens, roughly 150 KB) is far over it.
3. The 2026-12-09 tests (D1, D2) loaded the base by `Read` calls, which did put the content in the session (78K base). So the packet has to enter the base through reads, or through command outputs that each stay under the limit.

## 3. Job runs

| Time | Answer | Requests | Write | Read |
| :--- | :--- | ---: | ---: | ---: |
| 23:26 | ping | 2 | 86 + 117 | 54,460 + 54,546 |
| 23:29 | ping | 2 | 74 + 117 | 54,663 + 54,737 |
| 23:32 | skip | 2 | 74 + 117 | 54,854 + 54,928 |
| 23:35 | skip | 2 | 74 + 117 | 55,045 + 55,119 |
| 23:38 | skip | 2 | 74 + 117 | 55,236 + 55,310 |
| 23:41 | stop | 3 | 74 + 117 + 97 | 55,427 + 55,501 + 55,618 |

1. Every job run is a ping in cost: the job's prompt itself makes the model send a request that reads the whole base. Answering `skip` only changes the word in the reply.
2. Each run adds about 190 tokens to the base.
3. The forks' first requests came at 23:31 and read the base; the hook recorded both as forks of the base (by the parent's host session ID in the fork note).

## 4. What this means for feature 06

1. **`R-01`: no** for one large command output. The skill should load the packet with `Read` calls on rendered packet files that each fit one read, as the measured D1 and D2 bases did.
2. **`R-02`:** a ping run is 2 requests, a stop run 3, each reading the whole base. The cost estimate of feature 06 §2.3 holds.
3. **`FR-03.6` skip:** drop it. A job run cannot be skipped cheaply from inside the job, and a hook cannot reschedule a job. Fork activity is still useful for `status` and the status line ("likely warm" after a fork's prompt).
4. **Fork inheritance:** not seen in this run, seen on 2026-12-09. Keep the "not the base, stop" guard; it costs one stop run per fork when the job is inherited.
