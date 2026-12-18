---
id: feature.usage-stats-card.acceptance_criteria
type: acceptance_criteria
feature: usage-stats-card
status: in_review
last_updated: 2026-12-18
---

# Usage Stats and Share Card — Acceptance Criteria (BDD)

> **Purpose:** Defines the testable behavioral contract for Usage Stats and Share Card using atomic **GIVEN / WHEN / THEN** scenarios. Discussions and approvals of these scenarios are recorded in the PRD's **Review & Approval Record** ([prd.md](prd.md)), not here.

---

## 1. Scenario Coverage & Traceability Matrix

| Scenario ID | Requirement | Group | Summary | Status |
| :--- | :--- | :--- | :--- | :--- |
| `AC-01` | `FR-01.1`, `FR-01.2` | Happy Path | Today's summary shows a total block | `Passing` |
| `AC-02` | `FR-01.1` | Happy Path | Week covers the last seven local days | `Passing` |
| `AC-03` | `FR-01.3` | Happy Path | Per-project blocks under the total, desktop as its own route | `Passing` |
| `AC-04` | `FR-01.4` | Edge Case | No activity in the period | `Passing` |
| `AC-05` | `FR-01.5` | Happy Path | JSON summary | `Passing` |
| `AC-06` | `FR-01.1` | Error Handling | Conflicting period flags | `Passing` |
| `AC-07` | `FR-01.6` | Happy Path | Plain stats keeps working and adds the desktop route | `Passing` |
| `AC-08` | `FR-02.1`, `FR-02.2` | Happy Path | Desktop base start is recorded | `Passing` |
| `AC-09` | `FR-02.1`, `FR-02.2` | Happy Path | Fork's first prompt is recorded with its base | `Passing` |
| `AC-10` | `FR-02.1` | Happy Path | Ping attempt and stop are recorded | `Passing` |
| `AC-11` | `FR-02.3` | Error Handling | Failed record append does not fail the desktop command | `Passing` |
| `AC-12` | `FR-02.4` | Edge Case | Listed bases are backfilled once | `Passing` |
| `AC-13` | `FR-03.1`, `FR-03.3` | Happy Path | Fork usage is its first own request | `Passing` |
| `AC-14` | `FR-03.2` | Edge Case | A repeated request counts once | `Passing` |
| `AC-15` | `FR-03.4` | Happy Path | Ping usage is matched | `Passing` |
| `AC-16` | `FR-03.5` | Happy Path | Packet size measured from the base | `Passing` |
| `AC-17` | `FR-03.6` | Edge Case | Unchanged session files are not read again | `Passing` |
| `AC-18` | `FR-03.7` | Error Handling | Missing session file counts as unknown | `Passing` |
| `AC-19` | `FR-03.8` | Edge Case | Packet size estimated from bytes | `Passing` |
| `AC-20` | `FR-03.9` | Error Handling | Doctor reports unreadable desktop usage | `Passing` |
| `AC-21` | `FR-03.1` | Happy Path | No message content is read or stored | `Passing` |
| `AC-22` | `FR-04.2`, `FR-04.3` | Happy Path | Desktop saving is net of base and pings | `Passing` |
| `AC-23` | `FR-04.4` | Edge Case | Fork that read less than the packet | `Passing` |
| `AC-24` | `FR-04.5` | Edge Case | Not paid back yet | `Passing` |
| `AC-25` | `FR-04.1` | Happy Path | Terminal saving unchanged | `Passing` |
| `AC-26` | `FR-05.1`, `FR-05.2` | Happy Path | Dollars at list price with the table date | `Passing` |
| `AC-27` | `FR-05.3` | Edge Case | Unknown model gets no dollars | `Passing` |
| `AC-28` | `FR-06.1`, `FR-06.2` | Happy Path | Card prints text and one JSON line | `Passing` |
| `AC-29` | `FR-06.3` | Happy Path | Card holds no identifying data | `Passing` |
| `AC-30` | `FR-06.4` | Error Handling | Card refused on a hygiene finding | `Passing` |
| `AC-31` | `FR-06.5`, `NG-01` | Happy Path | Card sends nothing and says so | `Passing` |
| `AC-32` | `FR-06.1` | Edge Case | Card with no activity | `Passing` |
| `AC-33` | `FR-07.1` | Happy Path | README explains stats and the card | `Passing` |
| `AC-34` | `FR-07.2` | Happy Path | Card JSON stable within a format version | `Passing` |
| `AC-35` | `FR-03.5`, `FR-03.8` | Edge Case | A base refreshed in a session with earlier work uses the byte estimate | `Passing` |
| `AC-36` | `FR-04.7` | Happy Path | Desktop start saving against fresh sessions | `Passing` |
| `AC-37` | `FR-04.8` | Edge Case | Unknown fork or base opening cost in the start saving | `Passing` |
| `AC-38` | `FR-04.9`, `FR-04.5` | Happy Path | The floor shown under the start saving | `Passing` |
| `AC-39` | `FR-06.2`, `FR-07.2` | Happy Path | Card format 2 carries the start fields | `Passing` |
| `AC-40` | `FR-01.2`, `FR-01.3`, `FR-01.5`, `FR-01.6` | Happy Path | Active terminal `open` forks appear in `stats` (plain, period, and `--json`) immediately and respect period filters | `Passing` |
| `AC-41` | `FR-01.2` | Edge Case | A fork with both a live entry and a final record is counted once, and dead or PID-reused live entries with no record are dropped (drop clause depends on `OQ-06`) | `Passing` |
| `AC-42` | `FR-01.2`, `FR-06.2` | Edge Case | Legacy `system-prompt` `open` records count in opens and first-request totals, and are excluded from paid cost | `Passing` |
| `AC-43` | `FR-06.1` | Edge Case | `stats --card` excludes still-running `open` sessions (depends on `OQ-05`) | `Passing` |
| `AC-44` | `FR-01.7` | Edge Case | Interactive opens without measured savings | `Passing` |
| `AC-45` | `FR-01.7` | Edge Case | Mixed activity identifies its scope | `Passing` |
| `AC-46` | `FR-06.6` | Edge Case | The share card labels completed opens | `Passing` |

---

## 2. BDD Authoring Rules

1. **Behavior Over Implementation:** Describe observable user, CLI, API, or agent outcomes — never internal variable names, private functions, or class internals.
2. **Atomic Scenarios:** Each scenario verifies **one** concrete outcome. Split multi-step workflows into separate scenarios.
3. **Observable Assertions:** Replace vague assertions (*"works properly"*) with concrete results (*"exits with status 0 and outputs a valid JSON report containing..."*).

---

## 3. Detailed BDD Scenarios

### Group A: Summary (FR-01)

#### Scenario AC-01: Today's summary shows a total block
- **GIVEN:** today one desktop base was started, two forks were made from it, one ping was sent, and three terminal runs were recorded
- **WHEN:** the developer runs `faber-cache stats --today`
- **THEN:** the output starts with one total block that shows 1 base, 2 forks, 1 ping, 3 terminal runs, the paid cost and the conservative saving

#### Scenario AC-02: Week covers the last seven local days
- **GIVEN:** records from today, from six days ago and from eight days ago
- **WHEN:** the developer runs `faber-cache stats --week`
- **THEN:** the totals include today's and six days ago's records and leave out the record from eight days ago

#### Scenario AC-03: Per-project blocks under the total
- **GIVEN:** desktop activity in project A and terminal runs in project B within the period
- **WHEN:** the developer runs `faber-cache stats --week`
- **THEN:** below the total block there is one block for project A showing a desktop route and one block for project B showing its terminal route

#### Scenario AC-04: No activity in the period
- **GIVEN:** no records fall within today
- **WHEN:** the developer runs `faber-cache stats --today`
- **THEN:** one line says there was no activity in this period and the command exits with status 0

#### Scenario AC-05: JSON summary
- **GIVEN:** activity within the last seven days
- **WHEN:** the developer runs `faber-cache stats --week --json`
- **THEN:** the output is one valid JSON object holding the period, the totals, the per-project rows and the unknown count

#### Scenario AC-06: Conflicting period flags
- **GIVEN:** any records
- **WHEN:** the developer runs `faber-cache stats --today --week`
- **THEN:** the command prints an error naming both flags, prints no summary, and exits with status 2

#### Scenario AC-07: Plain stats keeps working and adds the desktop route
- **GIVEN:** terminal records and desktop activity for one project
- **WHEN:** the developer runs `faber-cache stats` with no period flag
- **THEN:** the project's terminal block reads as before and a desktop route block is shown for the same project

### Group B: Desktop activity history (FR-02)

#### Scenario AC-08: Desktop base start is recorded
- **GIVEN:** no desktop base for the project and model
- **WHEN:** `faber-cache desktop-base` records a base
- **THEN:** the month's records gain one "base recorded" line with the time, project, model, base ID and session ID

#### Scenario AC-09: Fork's first prompt is recorded with its base
- **GIVEN:** a recorded desktop base
- **WHEN:** a fork of that base sends its first prompt
- **THEN:** the records gain one "fork first prompt" line naming the fork's session and the base it was forked from

#### Scenario AC-10: Ping attempt and stop are recorded
- **GIVEN:** a desktop base with keep-warm on
- **WHEN:** the watcher sends a ping and later stops at the end time
- **THEN:** the records gain one "ping attempt" line and one "keep-warm stop" line naming the end time as the reason

#### Scenario AC-11: Failed record append does not fail the desktop command
- **GIVEN:** the records folder cannot be written
- **WHEN:** `faber-cache desktop-base` records a base
- **THEN:** the command prints the packet file list as usual, exits with status 0, and prints a warning about the records on standard error

#### Scenario AC-12: Listed bases are backfilled once
- **GIVEN:** an upgrade from a version with no desktop records, and a base list holding one base with two fork sessions
- **WHEN:** the developer runs `faber-cache stats` twice
- **THEN:** after the first run the records hold one backfilled "base recorded" line and two backfilled "fork first prompt" lines, and the second run adds none

### Group C: Desktop usage from session files (FR-03)

#### Scenario AC-13: Fork usage is its first own request
- **GIVEN:** a backfilled fork whose session file holds the parent's copied requests, one of them later than the backfilled time, followed by the fork's own requests
- **WHEN:** the developer runs `faber-cache stats`
- **THEN:** the fork's usage is the token counts of the earliest request carrying the fork's session ID, not of any copied request; a fork with no request carrying its ID is counted as unknown

#### Scenario AC-14: A repeated request counts once
- **GIVEN:** a session file that repeats one request's token counts on three lines
- **WHEN:** the developer runs `faber-cache stats`
- **THEN:** that request's tokens are counted once

#### Scenario AC-15: Ping usage is matched
- **GIVEN:** a recorded ping whose wake has two requests in the base's session file (restart the watcher, reply)
- **WHEN:** the developer runs `faber-cache stats`
- **THEN:** the ping's cost is both requests' token counts priced with the stated weights; a ping whose requests cannot be found is counted as unknown and the net saving is marked as leaving it out

#### Scenario AC-16: Packet size measured from the base
- **GIVEN:** a base whose recorded first request was 49,000 tokens and whose recorded last request of the skill's turn was 70,000 tokens
- **WHEN:** the developer runs `faber-cache stats`
- **THEN:** the packet size used for that base is 21,000 tokens, not marked as estimated

#### Scenario AC-17: Unchanged session files are not read again
- **GIVEN:** `faber-cache stats` already ran and no session file grew since
- **WHEN:** the developer runs `faber-cache stats` again
- **THEN:** the same numbers are shown without reading the session files again

#### Scenario AC-18: Missing session file counts as unknown
- **GIVEN:** a recorded fork whose session file no longer exists
- **WHEN:** the developer runs `faber-cache stats --today`
- **THEN:** the command exits with status 0, the fork is counted among forks, the unknown count is 1, and the fork adds nothing to the mean read share or the saving

#### Scenario AC-19: Packet size estimated from bytes
- **GIVEN:** a base whose packet load cannot be measured and whose packet is 24,000 bytes
- **WHEN:** the developer runs `faber-cache stats`
- **THEN:** the packet size used is 6,000 tokens and every figure that uses it is marked as estimated

#### Scenario AC-20: Doctor reports unreadable desktop usage
- **GIVEN:** desktop sessions recorded in the last seven days and none of their session files could be read
- **WHEN:** the developer runs `faber-cache doctor`
- **THEN:** the report says desktop usage could not be read and names the Claude Code version

#### Scenario AC-21: No message content is read or stored
- **GIVEN:** session files that hold prompts, replies and tool output
- **WHEN:** the developer runs `faber-cache stats`
- **THEN:** nothing under the cache home holds any prompt, reply or tool output text from those files, only token counts and times

### Group D: Saving and price (FR-04, FR-05)

#### Scenario AC-22: Desktop saving is net of base and pings
- **GIVEN:** a base with a packet of 20,000 tokens written at a one-hour lifetime, a head read of 15,000 tokens, two forks that each read at least 35,000 tokens from cache, and one ping costing 6,000 input-token equivalents
- **WHEN:** the developer runs `faber-cache stats`
- **THEN:** the desktop saving is 2 × 20,000 × 0.9 − 20,000 × 2 − 6,000 = −10,000, shown as not paid back yet

#### Scenario AC-23: Fork that read less than the packet
- **GIVEN:** a packet of 20,000 tokens, a head read of 15,000 tokens and a fork whose first request read 27,000 tokens from cache; a second fork that read 15,000 (head only); a third fork of a base whose head read is unknown
- **WHEN:** the developer runs `faber-cache stats`
- **THEN:** the first fork adds (27,000 − 15,000) × 0.9 = 10,800 input-token equivalents to the gross saving, the second adds nothing, and the third is counted as unknown

#### Scenario AC-24: Not paid back yet
- **GIVEN:** a desktop route whose net saving is at or below zero
- **WHEN:** the developer runs `faber-cache stats`
- **THEN:** the route shows "not paid back yet" with its forks, pings and costs, and no negative saving figure

#### Scenario AC-25: Terminal saving unchanged
- **GIVEN:** the same terminal records as before this feature
- **WHEN:** the developer runs `faber-cache stats` with no period flag
- **THEN:** the terminal route's saving equals what the previous version printed

#### Scenario AC-26: Dollars at list price with the table date
- **GIVEN:** activity on a model family in the shipped price table
- **WHEN:** the developer runs `faber-cache stats --week`
- **THEN:** every dollar figure says "at list price" with the table's date, and one line says list price is a comparison, not a bill

#### Scenario AC-27: Unknown model gets no dollars
- **GIVEN:** activity on a model not in the price table
- **WHEN:** the developer runs `faber-cache stats --week`
- **THEN:** that activity shows input-token equivalents and no dollar figure

### Group E: Share card (FR-06, FR-07)

#### Scenario AC-28: Card prints text and one JSON line
- **GIVEN:** activity within the last seven days
- **WHEN:** the developer runs `faber-cache stats --card`
- **THEN:** the output is a few plain lines followed by exactly one line of valid JSON holding the card format version and the fields of the card

#### Scenario AC-29: Card holds no identifying data
- **GIVEN:** activity in a project whose path contains the user's home folder and a project name
- **WHEN:** the developer runs `faber-cache stats --card`
- **THEN:** the card contains no path, project name, session or base ID, host name, user name, e-mail address, time of day or calendar date

#### Scenario AC-30: Card refused on a hygiene finding
- **GIVEN:** a model name recorded with a machine path in it
- **WHEN:** the developer runs `faber-cache stats --card`
- **THEN:** no card is printed, the error names the field with the finding, and the command exits with a non-zero status

#### Scenario AC-31: Card sends nothing and says so
- **GIVEN:** activity within the last seven days and no network access
- **WHEN:** the developer runs `faber-cache stats --card`
- **THEN:** the card prints in full, its last line says nothing was sent and the user may share it anywhere they choose, and no network connection is attempted

#### Scenario AC-32: Card with no activity
- **GIVEN:** no records within the last seven days
- **WHEN:** the developer runs `faber-cache stats --card`
- **THEN:** one line says there is nothing to share yet and the command exits with status 0

#### Scenario AC-33: README explains stats and the card
- **GIVEN:** the released README
- **WHEN:** a reader opens it
- **THEN:** it explains how to see today's and this week's stats, how to make a card, and that the card is shared only by the user copying it

#### Scenario AC-34: Card JSON stable within a format version
- **GIVEN:** two cards of the same card format version made from different activity
- **WHEN:** someone who received both compares their JSON lines
- **THEN:** both have the same field names and types

#### Scenario AC-35: A base refreshed in a session with earlier work uses the byte estimate
- **GIVEN:** a session that worked on a task for 80,000 tokens, then ran the base skill, with a packet of 24,000 bytes
- **WHEN:** the developer runs `faber-cache stats`
- **THEN:** the packet size used for that base is 6,000 tokens, marked as estimated, not the growth across the session

### Group F: Start saving (FR-04.7 to FR-04.10)

#### Scenario AC-36: Desktop start saving against fresh sessions
- **GIVEN:** a base on a model whose prices are 1 input, 2 one-hour write and 0.05 cache read, opened for 100,000 input-token equivalents, no pings, and two forks whose first requests each read 65,000 and wrote 3,000 tokens with 2 uncached input
- **WHEN:** the developer runs `faber-cache stats --today`
- **THEN:** the starts cost 100,000 + 2 × (65,000 × 0.05 + 3,000 × 2 + 2) = 118,504 with the base and 2 × (20,000 × 0.05 + 48,000 × 2 + 2) = 194,004 as fresh sessions, and the start saving is 75,500 input-token equivalents (39% less)

#### Scenario AC-37: Unknown fork or base opening cost in the start saving
- **GIVEN:** a base whose session file cannot be read, with one fork of known usage and one fork with no readable session file
- **WHEN:** the developer runs `faber-cache stats --today`
- **THEN:** the base's opening cost is its first request's size plus the packet size written with a one-hour lifetime, marked estimated; the fork with no readable file is on neither side and counted as unknown

#### Scenario AC-38: The floor shown under the start saving
- **GIVEN:** a desktop route whose start saving is above zero
- **WHEN:** the developer runs `faber-cache stats --week`
- **THEN:** the desktop block shows the start saving with both costs and its share first, and on the next line the packet-only floor of `FR-04.2`

#### Scenario AC-39: Card format 2 carries the start fields
- **GIVEN:** desktop activity within the last seven days
- **WHEN:** the developer runs `faber-cache stats --card`
- **THEN:** the JSON line has card format version 2 and holds the starts' cost with the base, as fresh sessions, and the start saving's share

### Group G: Active and legacy terminal `open` sessions (FR-01.2, FR-06.1)

#### Scenario AC-40: Active terminal `open` forks appear in `stats` immediately
- **GIVEN:** one completed terminal `open` fork launched today and one still-running terminal `open` fork launched today (plus one launched yesterday)
- **WHEN:** the developer runs `faber-cache stats --today` (and also `faber-cache stats --today --json` and plain `faber-cache stats`)
- **THEN:** the total block and terminal-base row count both forks launched today with 1 active shown (and the JSON output includes the active-opens count), and `--today` excludes the fork launched yesterday

#### Scenario AC-41: Deduplication on exit, dead live entries and PID reuse *(drop clause depends on `OQ-06`)*
- **GIVEN:** a live fork entry whose fork identifier already appears in the closed records, a dead live entry whose process is gone and has no closed record, and a stale live entry whose PID is now reused by an unrelated process with a different start time
- **WHEN:** the developer runs `faber-cache stats`
- **THEN:** the closed fork is counted once (not twice) and both the dead entry and the PID-reused entry are dropped

#### Scenario AC-42: Legacy `system-prompt` `open` records excluded from paid cost
- **GIVEN:** a closed `system-prompt` `open` record with first-request cache read 30,000, cache write 5,000, and interactive session total 200,000 tokens
- **WHEN:** the developer runs `faber-cache stats`
- **THEN:** the `system-prompt` row counts the open, includes its 30,000 read and 5,000 write in first-request totals, and does not add its 200,000 session total to paid cost

#### Scenario AC-43: Share card excludes still-running `open` sessions *(depends on `OQ-05`)*
- **GIVEN:** one completed terminal `open` fork and one still-running terminal `open` fork in the last seven days
- **WHEN:** the developer runs `faber-cache stats --card`
- **THEN:** the share card counts only the completed session and excludes the still-running fork

### Launch checks

#### Scenario AC-44: Interactive opens without measured savings
- **GIVEN:** two interactive opens, one with missing usage, and no other work
- **WHEN:** the developer requests the daily summary
- **THEN:** the total reports two opens with savings unavailable for those opens

#### Scenario AC-45: Mixed activity identifies its scope
- **GIVEN:** both an interactive open and a measured headless saving
- **WHEN:** the daily summary is printed
- **THEN:** the summary makes clear that the saving excludes interactive opens

#### Scenario AC-46: The share card labels completed opens
- **GIVEN:** two completed terminal opens and no headless runs
- **WHEN:** the developer prints the card
- **THEN:** the text counts two opens and identifies their savings as unmeasured while the exported format remains version 2
