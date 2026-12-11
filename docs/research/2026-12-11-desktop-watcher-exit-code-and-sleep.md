---
id: project.faber-cache.research.desktop-watcher-exit-code-and-sleep
type: research
status: verified
last_updated: 2026-12-11
---

# Desktop app: keep-warm watcher with the answer in its exit code, and the Mac's sleep (2026-12-11)

> **Purpose:** answer feature 06 `R-06`. Setup as in [desktop-background-watcher](2026-12-11-desktop-background-watcher.md), with two changes: the watcher's answer is its exit code (0 ping, 3 stop) and the skill tells the model not to read the output file; the watcher logs a `clock-jump` when its 10-second check finds a much larger gap. Base on `claude-haiku-5-5`, effort low, 3-minute test gap, end time 20 minutes after the start. After the first ping the Mac was put to sleep for about 7 minutes. No fork. Numbers from the session file and the watcher log (read by the measurer).

---

## 1. Summary

| Question | Answer | Evidence |
| :--- | :--- | :--- |
| Requests per ping wake with the exit-code answer | **2** (restart the watcher, reply) | Down from 3; each reads the whole base; about 780 written per ping |
| Requests per stop wake | **1** | Reply only; 390 written |
| Does the notification carry the exit code? | **Yes** | `Background command "…" completed (exit code 0)` |
| Does the watcher survive the Mac's sleep? | **Yes** | Same process before and after; `clock-jump` of 426 s logged at 00:51:01 |
| What happens after the sleep? | The watcher saw the gap at once and pinged | Exit `ping` (idle 536 s) within the first check after waking; the wake read 65,253, the whole base |

## 2. Timeline and requests

| Time | Event | Requests | Write | Read |
| :--- | :--- | ---: | ---: | ---: |
| 00:42:01 | ping | 2 | 401 + 359 | 64,493 / 64,894 |
| about 00:43 to 00:50 | Mac asleep | | | |
| 00:51:01 | ping right after waking (clock jump 426 s) | 2 | 388 + 388 | 65,253 / 65,641 |
| 00:54:06 | ping | 2 | 390 + 389 | 66,029 / 66,419 |
| 00:57:09 | ping | 2 | 389 + 453 | 66,808 / 67,197 |
| 00:59:02 | stop (end time) | 1 | 390 | 67,650 |

## 3. What this means for feature 06

1. With the answer in the exit code, a ping is 2 requests and a stop 1; the model never reads the output file.
2. The watcher survives a short sleep and pings at once on waking, which keeps the base if the sleep was under the cache's lifetime.
3. Not measured: a sleep longer than the lifetime. Then the base's cache is gone, and a wake would only write it again; the watcher should not wake the base in that case (feature 06 `FR-03.7`).
