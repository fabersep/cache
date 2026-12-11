---
id: research.cli-route-small-tests.2026-12-09
type: research
status: draft
last_updated: 2026-12-09
---

# CLI route (`--append-system-prompt-file`): five small yes/no tests (2026-12-09)

> **Question:** the system-prompt route works in the CLI (a later fresh session reads the packet from cache). Before the usage spec, five options were checked with the smallest possible test each: switching off the double load, runner-style fan-out, what a packet change costs, interactive sessions, and whether a cache read refreshes the 1-hour lifetime.
> **Answer:** T1 yes, T2 yes, T3 a change rewrites the whole packet, T4 yes, T5 yes, a read refreshes the 1-hour entry (section 6).

## 1. Setup

- Claude Code `2.1.332` for T1-T3; `2.1.340` for T4 and T5. The CLI auto-updated between T3 and T4: the first request after the update rewrote the whole packet although the packet was unchanged (51,030 written, 0 read in a fresh session of the new version against a packet cached by the old one), so **a Claude Code update invalidates the cache once**. T4 and T5 were therefore re-run on `2.1.340` from a new packet.
- Model `haiku` (`claude-haiku-5-5`), macOS. Non-interactive runs: `claude -p "Reply with the single word: <w>" --model haiku --output-format json --append-system-prompt-file <packet> < /dev/null`; numbers from `usage` (`input_tokens`, `cache_creation_input_tokens`, `cache_read_input_tokens`). Input is 2 tokens in every request and is left out of the tables.
- Packet: one generated file of about 36,000 characters (four sections: index, `AGENTS`-like, PRD-like, architecture-like; about 20.8K tokens, read as the difference between the totals of a packet run and the no-packet run (C against D in §2: 51,824 - 31,071)). Every variant has its own salt, so no variant can hit another's cache. All test folders are fresh and outside the repo and the temp area.
- The measuring machine's user-level memory and plugins load in every run; that is the roughly 14K block that is rewritten in every second request, controls included (see the system-prompt research of the same date).
- Two fresh sessions of a variant run back to back (under a minute apart), so request 2 is the one that shows a cache read.

## 2. T1: can the double load be switched off? Yes

A project `CLAUDE.md` containing `@AGENTS.md` (the `AGENTS.md` is about 11.6K tokens by `/context`) plus the packet, and user-level memory (`CLAUDE.md` plus an imported `MEMORY.md`). Loaded memory files per switch, read from `/context` (free, no model call):

| Switch | Memory files loaded | Total tokens |
| :--- | :--- | ---: |
| none | user `CLAUDE.md`, user `MEMORY.md`, project `CLAUDE.md`, project `AGENTS.md` | 36,939 |
| `claudeMdExcludes` with the two project paths | user `CLAUDE.md`, user `MEMORY.md` | 25,323 |
| `claudeMdExcludes: ["**/CLAUDE.md","**/AGENTS.md","**/MEMORY.md"]` | none | 22,247 |
| `--setting-sources user` | user `CLAUDE.md`, user `MEMORY.md` | 25,323 |
| `--setting-sources project` | `CLAUDE.md`, project `CLAUDE.md`, project `AGENTS.md` (no `MEMORY.md`) | 40,182 |
| `--setting-sources ""` | none | 27,922 |
| `autoMemoryEnabled: false` | no change (the memory files above are not auto memory) | 36,136 |

Cache effect (packet in every variant; request 2 is the later fresh session):

| Variant | Command extra | Req 1 write / read | Req 2 write / read |
| :--- | :--- | ---: | ---: |
| A: double load | none | 49,491 / 11,284 | 25,920 / 34,856 |
| B: project files excluded | `--settings '{"claudeMdExcludes":["<abs>/CLAUDE.md","<abs>/AGENTS.md"]}'` | 37,809 / 11,284 | 14,230 / 34,859 |
| E: all memory files excluded | `--settings '{"claudeMdExcludes":["**/CLAUDE.md","**/AGENTS.md","**/MEMORY.md"]}'` | 34,539 / 11,284 | 11,007 / 34,813 |
| C: no settings sources | `--setting-sources ""` | 29,460 / 22,364 | 5,903 / 45,920 |
| D: no packet, no sources (control) | `--setting-sources ""` | 8,716 / 22,355 | 5,904 / 25,164 |

1. Variant A rewrites the project files in every later session (write 25,920 = the 14K head rewrite plus the 11.6K `AGENTS.md`); the packet is read. B removes exactly that part (14,230 is the same as the control of the system-prompt research). So the packet can carry the project context alone: `claudeMdExcludes` (key name and glob form as in the docs, absolute path or `**` glob) switches the files off and nothing else.
2. `claudeMdExcludes` does not reach the user-level files unless the glob names them (E); with the glob the second request writes 11,007.
3. `--setting-sources ""` leaves almost nothing to rewrite (5,903, the same as the no-packet control D): the second fresh session reads 45,920 and writes only the dynamic residue.
4. What is lost with `--setting-sources ""` (init message, with against without): tools 36 against 35, MCP servers: two user MCP servers gone (only the account connector stays), plugins 7 against 6, skills 40 against 22, `permissionMode` unchanged (`default`). Hooks and permission rules in the user settings are skipped by definition of the flag; they were not measured one by one.
5. `--setting-sources project` still loaded a user-level `CLAUDE.md` (644 tokens) but not `MEMORY.md`; the semantics of mixing sources were not pursued.

## 3. T2: runner fan-out: yes

Warm with one request, then five `claude -p` tasks started in parallel with the same packet; control: five in parallel with a packet nobody warmed. Each task has a different prompt word.

| Variant | Requests | Write | Read |
| :--- | :--- | ---: | ---: |
| warm-up | 1 | 37,801 | 11,284 |
| warmed, 5 in parallel | all 5 | 14,230 to 14,232 | 34,854 (all five) |
| control, 5 in parallel, no warm-up | all 5 | 37,787 to 37,791 | 11,284 (all five) |

All five warmed tasks read the packet; with no warm-up every parallel task writes it (no sharing of a write in flight), so a runner must make one request first and start the fan-out after it has returned.

## 4. T3: what does a packet change cost? The whole packet is rewritten

One packet, two sessions per version; the file was edited between versions.

| Version | Edit | Req 1 write / read | Req 2 write / read |
| :--- | :--- | ---: | ---: |
| P0 | none | 37,412 / 11,284 | 14,231 / 34,466 |
| P1 | one line appended at the end | 37,422 / 11,284 | 14,229 / 34,477 |
| P2 | one line inserted at the very start | 36,867 / 11,284 | 13,658 / 34,488 |

1. After any edit the first session rewrites the whole packet (write about 37K, read stays at the head's 11,284), and the second session reads it again (34.5K read). The cost of a change is one full packet write.
2. A change at the end of the packet saves nothing against a change at the start: the packet is one system block, so the unchanged part is not matched by prefix. Putting the volatile file last in the packet does **not** reduce the rewrite. Keep volatile content out of the packet.

## 5. T4: interactive session: yes

Interactive `claude --model haiku --append-system-prompt-file <packet>` driven through a pseudo-terminal (the folder trust prompt accepted, one prompt sent, then `/exit`), run twice; numbers from the session file (`message.usage` of the assistant message), Claude Code `2.1.340`.

| Session | Write | Read |
| :--- | ---: | ---: |
| 1 | 38,412 | 12,683 |
| 2 | 14,751 | 36,344 |

The second interactive session reads the packet from cache exactly as `-p` does. A session started with `CLAUDE_CODE_CHILD_SESSION` and other host variables inherited writes no session file ("Transcript saving is off"), so the run used a clean environment (`env -i` with `HOME`, `PATH`, `TERM`, `USER`).

## 6. T5: does a read refresh the 1-hour lifetime?

One base request, then a fresh `-p` session with the same packet 50 minutes later, and another 50 minutes after that with nothing in between (100 minutes after the base, so past the 1-hour lifetime of the base write). Claude Code `2.1.340`, Haiku, same command as section 1.

| Request | Time after base | Write | Read |
| :--- | ---: | ---: | ---: |
| base | 0 min | 49,151 | 0 |
| read 1 | 50 min | 14,242 | 34,910 |
| read 2 | 100 min | 14,242 | 34,910 |

**Yes, a read refreshes the lifetime.** The packet was still read at 100 minutes, which the entry written at 0 could not have survived without the refresh at 50. A packet that is used at least once an hour stays warm indefinitely; one idle hour costs a full rewrite (T3 numbers).
