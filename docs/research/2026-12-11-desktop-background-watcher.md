---
id: project.faber-cache.research.desktop-background-watcher
type: research
status: verified
last_updated: 2026-12-11
---

# Desktop app: a background watcher that wakes the base only when a ping is needed (2026-12-11)

> **Purpose:** check whether keep-warm can wait outside the model and wake the base only when no session read it for a while, instead of a recurring job whose every run is a ping ([desktop-base-load-and-ping-cost](2026-12-10-desktop-base-load-and-ping-cost.md)). Setup as before: Claude desktop app (Code tab), `claude-haiku-5-5`, effort low, the same scratch folder and fork-activity hook. The base ran `/base-ready`, then `/keep-warm-bg`: one Bash call started a watcher script in the background (`run_in_background`). The watcher checks every 10 s and exits with `ping` when neither the base (its start) nor a fork of the base (hook record) sent a prompt for 3 minutes (product: about 50), or with `stop` at the end time (15 minutes). The skill tells the model to restart the watcher on `ping` and do nothing on `stop`. One fork was made after the second ping and sent two prompts 3 minutes apart. Numbers from the session files, the hook log and the watcher log (read by the measurer).

---

## 1. Summary

| Question | Answer | Evidence |
| :--- | :--- | :--- |
| Does a finished background command wake an idle desktop session? | **Yes** | Each exit arrived as a `<task-notification>` prompt in the base within 2 s |
| Does the wake read the whole base? | **Yes** | Wake requests read 65,646 to 67,904, the whole base |
| Does fork activity hold the ping back? | **Yes** | Fork prompts at 00:17:43 and 00:20:43; no wake until the end time at 00:23:39 |
| Requests per ping wake | **3** | read the output file, restart the watcher, reply; about 950 written in total |
| Requests per stop wake | **2** | read the output file, reply |
| Does a fork inherit the watcher? | **No** | The fork's `Stop` hook shows `background_tasks: []` |
| Time limit on a background command? | None seen | The last watcher ran 8 min 50 s |

## 2. Timeline

| Time | Event |
| :--- | :--- |
| 00:08:39 | Watcher 1 starts |
| 00:11:39 | Watcher 1 exits `ping` (idle 180 s); base wakes, restarts it |
| 00:14:44 | Watcher 2 exits `ping`; base wakes, restarts it (00:14:49) |
| 00:17:43 | Fork's first prompt (hook records it); fork reads 67,517 |
| 00:20:43 | Fork's second prompt |
| 00:23:39 | Watcher 3 exits `stop` (end time); base wakes once, starts nothing |

## 3. Requests

| Wake | Requests | Write | Read |
| :--- | ---: | ---: | ---: |
| ping 00:11 | 3 | 392 + 224 + 334 | 65,646 / 66,038 / 66,262 |
| ping 00:14 | 3 | 385 + 180 + 356 | 66,596 / 66,981 / 67,161 |
| stop 00:23 | 2 | 387 + 179 | 67,517 / 67,904 |

1. The task notification gives the exit code and the path of the output file, not the output; the model read the file to see `ping` or `stop`. Putting the answer in the exit code (or the command's description) should save that request: 2 requests per ping, 1 to 2 per stop. Not measured.
2. A wake writes more than a cron ping (about 950 against 190) because the notification and the model's short thinking enter the base.

## 4. What this means for feature 06

1. Keep-warm can be a background watcher started by the skill: it costs nothing while it waits and wakes the base only after a gap with no base or fork prompt. On a day with forks at least every 50 minutes there is no ping at all; on an idle stretch it pings like a recurring job.
2. Forks do not inherit it, so no fork stop is needed.
3. The hook should also record the base's own prompts, so a developer working in the base also holds the ping back.
4. Open: whether the watcher survives the Mac's sleep and the app's restart (expected: sleep pauses it, closing the app ends it).
