---
id: project.faber-cache.research.session-length
type: research
status: draft
last_updated: 2026-12-12
---

# How long to keep one fork before moving to a new one (2026-12-12)

> **Question:** with a 50K-token base, up to what context size is it cheaper to keep working in one fork, and when is it cheaper to summarize and continue in a new fork of the base? Does `/compact` do the same job?
> **Answer (model, not a benchmark):** start a **new fork for every new task**, at any size. For one task that keeps going, the cheapest point to summarize and move to a new fork is **around 150K tokens of context** (about 100K above the base); anywhere from 150K to 200K is within a few percent of the best. Without a base the same calculation gives about 250K to 450K, which matches the old habit of letting a session grow to 400K to 500K. `/compact` is not a substitute inside a fork: it would replace the packet the base loaded with a summary and lose the cached base (reasoning, not measured).

This is a calculation from list prices and the request shapes measured in this folder ([cost-model-base-and-forks](2026-12-11-cost-model-base-and-forks.md)), not a measurement of real work.

## 1. Model

Costs in input-token units for Claude Opus 5.5 and Sonnet 5.5: cache read `r` = 0.05, one-hour cache write 2, output 5 (other models: read 0.1).

- **Every request reads the whole context.** A session at context `C` pays `r · C` per request, so each request is a little dearer than the last.
- **Moving on has a fixed cost `R`.** Inside one task it is the summary: written as output (`5 · S`) and written into the new fork (`2 · S`), plus the fork's own notes (about 2.5K written, `5K` units). With `S` = 5K, `R` ≈ 40K units. For a new task there is no summary, so `R` is only the fork's notes: always fork.
- **Idle hours.** A fork left idle for more than an hour writes its own part (`C - B`) again on its next request; the base part stays warm through keep-warm. With a probability `p` per request of such a break, this adds `2p` to the price of each grown token.
- **Writes of new turns** cost the same whichever way the work is split and are left out.

A cycle of `n` requests that starts at the base `B` and grows by `d` per request costs, on average per request:

```text
R / n  +  r · B  +  (r + 2p) · d · (n + 1) / 2
```

The best `n` is `sqrt(2R / ((r + 2p) · d))`, so the best size to move on is

```text
C* = B + sqrt(2 · R · d / (r + 2p))
```

## 2. Results (B = 50K, Opus 5.5 prices)

`C*` (total context at which to move on), by summary size `S`, growth per request `d`, and idle breaks:

| Summary `S` | Idle breaks | d = 5K | d = 10K | d = 20K | d = 40K |
| :--- | :--- | ---: | ---: | ---: | ---: |
| 3K | none | 122K | 151K | 194K | 253K |
| 5K | none | 139K | 176K | 228K | 302K |
| 10K | none | 172K | 223K | 294K | 396K |
| 5K | one per 20 requests | 101K | 123K | 153K | 196K |

**Haiku 5.5 is different: its price is five times higher for a prompt over 100K tokens** ($0.50 instead of $0.10 per million input tokens, $2.50 instead of $0.50 output; list prices checked 2026-12-12; the limit is assumed to count the whole prompt, cache reads included). One request past 100K then costs about as much as moving on, so on Haiku move on before the context reaches 100K, and keep the base well under it. Without that limit the best point would be 139K (read 0.1, 5K summary, `d` = 10K, no breaks); stopping at 95K instead costs about 15% more per request than that, while a request at 110K costs five times as much as one at 95K.

**The curve is flat near the best point.** Average cost per request when moving on at a fixed size, against the best point (`S` = 5K):

| Move on at | d = 10K, no breaks | d = 10K, breaks | d = 40K, no breaks | d = 40K, breaks |
| ---: | ---: | ---: | ---: | ---: |
| 100K | +32% | +6% | +128% | +50% |
| 150K | +2% | +4% | +36% | +6% |
| 200K | +1% | +21% | +11% | 0% |
| 300K | +17% | +66% | 0% | +12% |
| 500K | +64% | +167% | +13% | +56% |

So **150K, and no later than 200K**, is a safe rule across these cases. Sessions with very large tool outputs (40K per request) and no idle breaks are the exception, where 200K to 300K is cheaper.

**Without a base** (the old way), moving on means a fresh session that writes the project context again (30K written at 2x with the app head warm) plus the summary: `R` ≈ 95K. That gives `C*` ≈ 244K at `d` = 10K and 439K at `d` = 40K. The base makes moving on cheaper (40K against 95K), so the best point comes about a third sooner, and with idle breaks about half as soon.

**Shorter summaries move the point earlier:** the cost of moving on is mostly the summary, so a tight hand-off summary (2K to 3K) is worth more than a long one.

## 3. `/compact` inside a fork

`/compact` replaces the session's history with a summary in the same session. In a desktop fork the history begins with the base, which loaded the packet through `Read` calls, so (not measured):

- The packet files are part of the history that gets summarized. Files the app loads by itself (`CLAUDE.md`, `AGENTS.md`, the memory index) come back; the master PRD and architecture would not, unless the agent reads them again (about 30K written at 2x, `60K` units).
- The summary is written as output and written to the cache, the same as a hand-off summary.
- The compacted session no longer starts with the base, so it gains nothing from the warm base.

A hand-off summary pasted into a new fork pays the same summary cost and keeps the packet at the read price. Inside a fork, `/compact` is therefore never cheaper than moving to a new fork, and it drops the project documents. Automatic compaction starts near the model's context limit, far above 150K, so it does not do this job either. To measure: what `/compact` keeps of a base's `Read` results, and what the first request after it writes.

## 3b. In the terminal

A `faber-cache open` session carries the packet in its system prompt, not in its history. The system prompt snapshot is kept until the conversation is compacted and then rendered again from the same launch flags and packet file ([engine facts](2026-11-28-engine-cache-facts.md)), so after `/compact` or `/clear` the prompt is expected to be byte-identical and read from cache. Moving on there costs only the summary (no fork notes), so the best point is a little lower than in the app, still about 150K. To measure: the first request after `/clear` and after `/compact` in an `open` session (feature 08 `R-02`).

## 4. Automatic help (now specified in feature 08)

- **Status band:** the desktop band (feature 06) could show the fork's context size and mark it at 150K with "summarize, then fork the base".
- **Hand-off skill:** a skill that writes a short summary of the task to a file in the cache home and prints one line to paste into a new fork of the base, which reads that file. It cannot fork for the developer: this tool never starts or forks a desktop session from outside the app (master PRD `NG-01`).

Specified on 2026-12-12 in [feature 08](../features/08-session-handoff/prd.md) for both surfaces, with the band warning in feature 06 `FR-05.6`.
