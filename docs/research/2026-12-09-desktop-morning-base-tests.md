---
id: project.faber-cache.research.desktop-morning-base-tests
type: research
status: verified
last_updated: 2026-12-09
---

# Desktop app: a skill-loaded morning base, forked by hand (2026-12-09)

> **Purpose:** check that the plan "start one base session in the morning that loads the project context, keep it warm, fork every task from it with the app's Fork action" works end to end in the Claude desktop app. Setup: Claude Code `2.1.335` (desktop app Code tab), model `claude-haiku-5-5`, each test in its own empty scratch folder holding a `packet/` of four Markdown files (about 70 KB). Usage was read from the session files (`usage` of each assistant message), not from the UI. Columns: `in` = input tokens, `write` = cache write, `read` = cache read.

---

## 1. Summary

| Test | Question | Answer | Key numbers |
| :--- | :--- | :--- | :--- |
| `D1` | Base built by reading files: do two forks read the whole base? | **Yes** | forks read 78,186 (write 697 and 675) |
| `D2` | Same, base built by a skill? Does the skill break the match? | **Yes, no effect** | forks read 78,335 (write 642 and 618) |
| `D3` | Does a fork refresh the base, so a second fork 100 min after the base still reads it with no pings? | **Yes** | fork at +55 min and fork at +106 min both read 77,505 |
| `D4` | Can the skill start its own recurring ping with a stop time, and does a fork made after pings read the pings too? | **Yes** | forks read the base including the ping turns (81,719) |
| `D5` | What does the fork show? | Only a "Forked from <title>" line | loaded files are not shown |

## 2. D1 and D2: forks read the whole base

1. Base (`D1`): a new app session sent one message: read the four files with the Read tool, one call each, then reply `base ready`. Base prefix after the last request: 78,186 tokens (system and tool definitions about 46.7K, the four files and the replies about 31.5K; the packet was about twice the planned 15K).
2. Base (`D2`): a project-level skill `base-ready` in the scratch folder's `.claude/skills/` with the same instruction (read four files, say `base ready`), started by typing `/base-ready`. Base prefix: 78,335 tokens.
3. Each base was forked twice from the app (`Fork` on the base session in the sidebar), and each fork was sent one short message.

| Request | in | write | read |
| :--- | ---: | ---: | ---: |
| `D1` base, first | 2 | 46,692 | 0 |
| `D1` base, files read | 2 | 30,807 | 46,692 |
| `D1` base, reply | 2 | 687 | 77,499 |
| `D1` fork 1 | 2 | 697 | 78,186 |
| `D1` fork 2 | 2 | 675 | 78,186 |
| `D2` base (skill and four reads, last request) | 2 | 379 | 77,956 |
| `D2` fork 1 | 2 | 642 | 78,335 |
| `D2` fork 2 | 2 | 618 | 78,335 |

4. A fork's first request writes under 700 tokens and reads everything the base held. The skill call (`Skill` tool result) sits in the base's prefix and the fork inherits it unchanged: no mismatch.
5. A new session's first request already reads 20,012 tokens that another session wrote (the shared system prompt and tool block), so the first request of a base writes about 26.7K, not 46.7K, when another session started recently.

## 3. D3: a fork refreshes the base

Base built by reading files at t0 (15:11), then no message to the base. Forks were made by hand from the base each time.

| Fork | Time after t0 | in | write | read |
| :--- | ---: | ---: | ---: | ---: |
| A | 55 min | 2 | 922 | 77,505 |
| B | 106 min | 2 | 1,034 | 77,505 |

1. The base is cached for one hour; fork B came 106 minutes after t0 and 51 minutes after fork A, with no ping, and still read the whole base. Fork A's read refreshed the entry.
2. A first attempt shows the other side: the only fork came 122 minutes after t0 and read just 20,012 tokens (the shared system block), writing 58,038. With no fork or ping inside one hour the base is gone and the fork rebuilds it at write price.
3. Forks that are made in the middle of the day therefore keep the base alive by themselves; pings are only needed for gaps over an hour (lunch, a meeting).

## 4. D4: keep-warm started by the skill

1. A second skill `keep-warm` told the model to schedule a recurring job (every 4 minutes) with the `CronCreate` tool, whose prompt says: if the time is 14:10 or later, delete the job with `CronDelete` and reply `warm stopped`, otherwise reply `ping`. The user typed `/keep-warm`; the model created the job itself ("every 4 minutes, session-only, auto-expires after 30 days", stops by deleting itself). The app asked for no extra confirmation.
2. Pings arrived at 13:56, 14:00, 14:04, 14:08 and 14:12; the 14:12 run stopped the job. Each ping is two requests (about 4 and 117 write tokens) and reads the whole prefix (81.1K to 82.1K).

| Request | in | write | read |
| :--- | ---: | ---: | ---: |
| base ping 14:04 | 4 | 67 | 81,535 |
| base ping 14:04, reply | 2 | 117 | 81,602 |
| fork made at 14:08 (after pings) | 2 | 663 | 81,719 |

3. A fork made after pings includes the ping turns in its prefix and reads all of it. The recurring job also fired in the fork at 14:12 (both sessions show a ping at 14:12:09), so a fork inherits the base's schedule and pings on its own until the stop time. A skill that starts a ping should therefore say so, or name the job so forks can delete it.
4. Pings add about 190 write tokens per cycle to the prefix; a working day of pings every 30 minutes would grow the base by roughly 4K tokens.

## 5. D5: what the fork shows

1. The fork's history shows one line, `Forked from <base title>`; clicking it opens the base session. The base's file contents, Read calls and skill call are not shown in the fork even though the model has them (the fork read them from cache).
2. In the base, forks appear as a collapsed line `Received N messages` that lists each fork's replies. These lines are not in the base's session file and no base request happens when a fork is made, so they cost nothing.

## 6. What this means

1. The plan works: skill-loaded base (or Read-loaded) plus app Fork gives forks that read the whole base at cache price.
2. The skill must keep the first message short and the base idle; the one-hour limit is the only thing that kills the base, and any fork read inside the hour refreshes it.
3. A ping loop is optional for busy days and needed for idle gaps over an hour; it can be started from a skill with `CronCreate` and a clock stop, but forks inherit it.
