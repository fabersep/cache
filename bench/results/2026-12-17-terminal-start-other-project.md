## Terminal start check 2026-12-17 (haiku, scripted)

FaberSEP Cache 0.9.2, Claude Code 2.1.348. Every dollar figure at Claude Opus 5.5 list prices (feature 12 NG-05).

**Incomplete day:** no desktop base or forks on this day. The README is not redrawn from it.

### Success criteria

| ID | Claim | Target | Measured | Result |
| :--- | :--- | :--- | :--- | :--- |
| SC-01 | A fork reads its base | every fork reads at least 95% of its base | 5 of 5 forks; lowest 100% | met |
| SC-02 | A start is much cheaper (desktop) | median first-request saving at least 80% | n/a | not measured |
| SC-03 | A start is much cheaper (terminal) | median first-request saving at least 75% | 89% | met |
| SC-04 | The base pays for itself | by the third fork of the day | terminal: fork 2 | met |
| SC-05 | The day costs less | at least 20% below one session compacting at 500K | -18% | not met |

### Starts: terminal (claude-haiku-5-5)

Head: 10.9K (measured).

| Base | Prefix | Project context | Build | Warm-up | Pings | Stop |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| terminal base 1 | 42.1K | 31.2K | $0.25 | $0.11 | $0.01 (1) | $0.00 |

| Fork | Prefix | Base read | Read share | Write | Start cost | Fresh start | Saving | Whole prefix written | Output | Note |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :--- |
| terminal fork 1 | 45.1K | 100% | 93% | 3.0K | $0.03 | $0.28 | 88% | 91% | 846 |  |
| terminal fork 2 | 45.1K | 100% | 94% | 2.7K | $0.03 | $0.28 | 89% | 92% | 1100 |  |
| terminal fork 3 | 45.1K | 100% | 94% | 2.7K | $0.03 | $0.28 | 89% | 92% | 507 |  |
| terminal fork 4 | 45.4K | 100% | 93% | 3.0K | $0.03 | $0.28 | 88% | 91% | 897 | after a ping |
| terminal fork 5 | 45.4K | 100% | 94% | 2.7K | $0.03 | $0.28 | 89% | 92% | 694 |  |

Median saving 89% (whole prefix written: 92%), lowest 88%, over 5 of 5 forks. Base costs $0.36; paid back at fork 2.

### Day: terminal

A model built from the day's measured request sizes, not a second run (FR-03.5).

| Way of working | Cost | Saving with base and forks |
| :--- | ---: | ---: |
| Base and forks (measured) | $0.60 | |
| One session, compacting at 500K (0 compactions) | $0.51 | -18% |
| One session, compacting at 200K (0 compactions) | $0.51 | -18% |
| Every fork as a fresh session | $1.47 | 59% |

