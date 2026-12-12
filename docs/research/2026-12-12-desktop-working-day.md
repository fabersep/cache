---
id: project.faber-cache.research.desktop-working-day
type: research
status: draft
last_updated: 2026-12-12
---

# One working day on a desktop base: what the starts cost, and what short forks saved (2026-12-12)

> **Question:** on a real working day with one desktop base and its forks, what did the sessions' starts cost against fresh sessions, and what did working in short forks save against one long session?
> **Answer (calculated from the day's session files, Opus 5.5 list prices):** 15 forks of one base started for **$1.81** in total (the base, its pings and stop, and every fork's first request), against **$6.54** for 15 fresh sessions loading the same context: **72% less**, in line with the cost model's 66% at 10 and 77% at 20 sessions. The same 15 tasks done in one long session that compacts would have cost **18 to 35% more for the whole day** ($57 to $72 against $46.93).

This is a calculation on real requests, not a controlled benchmark: the fresh-session and long-session figures are counterfactuals built from the day's own request sizes.

## 1. The day

- One desktop base on Claude Opus 5.5, opened in the morning with the `faber-base` skill (plugin 0.1.0), keep-warm until 18:00.
- 15 forks of that base, opened with the app's Fork action between the morning and the evening, each for one task (building features, reviews, merges). Some ran at the same time.
- 740 model requests in total over the 16 sessions; every request on Opus 5.5.
- Token counts were read from Claude Code's own session files: per session only the requests carrying its own session ID, each request once (the same rules as feature 07 `FR-03`). No message text was read.

Prices per million tokens (Opus 5.5 list): input $4, cache read $0.20 (0.05x), one-hour cache write $8 (2x), output $20.

## 2. The base

| Part | Requests | Cost |
| :--- | ---: | ---: |
| Open: first request (49,375 tokens, all written), packet read (about 11K tokens), keep-warm set-up | 9 | $0.661 |
| 4 pings (2 requests each, each reading the whole base, about 65K to 68K) | 8 | $0.145 |
| Stop at the end time | 1 | $0.018 |
| **Total** | **18** | **$0.824** |

The base was about 65K tokens once ready (the app's head with the auto-loaded files, the packet, and the skill's turns).

**Did the pings matter?** Two of the four pings kept the base from expiring: one in a 95-minute gap between forks, one in a 62-minute gap. The other two fired a few minutes before, or at the same minute as, a new fork. Each rewrite they prevented would have cost about $0.37 (the base past the app's shared head, written again at 2x); the pings and the stop cost $0.16.

## 3. Starts: 15 forks against 15 fresh sessions

Every fork's first request read the whole base from cache (65,139 to 68,883 tokens read; 90.8 to 96.0% of the request) and wrote only its own part (2,784 to 6,926 tokens). No fork missed the cache, including one opened 48 minutes after the keep-warm stop.

A fresh session that loads the same context reads only the app's shared head from cache and writes the rest (the cost model's assumption: head warm, about 20K).

| | Cost of 15 starts |
| :--- | ---: |
| 15 fresh sessions with the same context | $6.54 ($0.436 each) |
| Base (open, pings, stop) + 15 forks' first requests | $1.81 ($0.824 + $0.98; a fork's first request $0.066 on average) |
| **Saving** | **$4.73 (72%)** |

With the larger measured head (29,444 tokens instead of 20K), the fresh sessions cost $5.43 and the saving is 67%.

The cost model ([cost-model-base-and-forks](2026-12-11-cost-model-base-and-forks.md)) gives 66% at 10 and 77% at 20 sessions a day with all-day keep-warm; this day's 15 forks land between them.

## 4. The whole day, and why the total moves less

The day cost **$46.93**: $21.62 in cache reads, $11.89 in cache writes, $12.58 in output. The starts are about 4% of that. The rest is the work itself, which a base does not change: every request sends the session's whole conversation again, read from cache at 0.05x.

So the starts' saving as a share of the whole bill (about 9%) understates what the tool does. The base changes two things: what a start costs (section 3), and the working style it makes cheap, many short sessions instead of one long one (section 5).

## 5. Short forks against one long session

**Context size per session.** Peaks ranged from 83K to 298K; 8 of the 15 forks went past 150K. The two longest (268K and 298K) cost $6.74 and $10.08, 36% of the day. Moving on to a new fork with a short summary at 150K ([session-length](2026-12-12-session-length.md)) would have saved about $3.5 over those 8 sessions, most of it ($2.3) in the two longest.

**One long session.** The same 15 tasks done one after another in one session, with every task's context staying in front of the next (each request reads the previous tasks' growth as well; writes and output unchanged):

| Way of working | Day's cost | Against the day |
| :--- | ---: | ---: |
| **Base + 15 forks (what happened)** | **$46.93** | |
| One session, compacted at 200K to a 50K summary | $57.18 | +22% (the day saved 18%) |
| One session, compacted at 400K to a 50K summary | $71.76 | +53% (the day saved 35%) |
| One session, never compacted | $149.08 | not realistic: it reaches 1.5M tokens |

There was no idle hour in the day, so no idle-hour rewrite is in these figures; a long session left for an hour writes its whole context again at 2x (about $2.4 for 300K). Compaction also loses detail, and one session cannot run tasks in parallel; neither is priced here.

## 6. What this changes

- **What to claim:** a fork's start costs about a sixth of a fresh session's with the same context, and the day's starts cost 72% less with a base; short forks cost 18 to 35% less over the day than one long, compacting session.
- **Feature 07:** its conservative saving counts only the packet read from cache at the plain input price, net of the packet load and pings. On this day that is about $0.37, which hides the 72%. The headline saving becomes the start comparison of section 3, with the packet-only figure kept as a floor ([feature 07](../features/07-usage-stats-card/prd.md) `FR-04`).
- **Hand-off at 150K** pays on real work: the sessions that went past it are the most expensive of the day.
