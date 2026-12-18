# Savings benchmark

The scripts behind [docs/benchmark.md](../docs/benchmark.md) (feature 12, [spec](../docs/features/12-savings-benchmark/prd.md)). Build first: `npm run build`. Every dollar figure is priced at Claude Opus 5.5 list prices from each request's own token counts, whatever model ran it. Result files hold neutral labels and token counts only: no paths, project names, session IDs or message text; a script refuses to write a file that would.

| Script | What it measures | Spec |
| :--- | :--- | :--- |
| `day-report.mjs` | One real working day: each fork's start against the same start as a fresh session, and the whole day against one long session that compacts at 500K or 200K | `FR-01`, `FR-02`, `FR-03`, `FR-06`, `FR-07` |
| `terminal-start.mjs` | Real interactive `faber-cache open` forks of one terminal base (one after a keep-warm ping) against one real fresh interactive session, run in a pseudo-terminal (`pty_session.py`) | `FR-02.1`, `FR-06` |
| `handoff-check.mjs` | One session grown to the hand-off point, then three forks (stay, `/compact`, `/faber-handoff` + `/faber-continue`) given the same 20 follow-up messages, headless on the cheapest model in a throwaway copy and cache home | `FR-08` |
| `gap-check.mjs` | Forks 10, 55 and 65 minutes after a terminal base's last read, with keep-warm off and on | `FR-04` |
| `ab.mjs` | `faber-cache run` against plain `claude -p` sessions that load the project themselves, after 1, 3 and 10 tasks | `FR-05` |

## A working day (`day-report.mjs`)

On one day, in one project, on one model:

1. Open one plain `claude` session in the project in the terminal and one plain session in the desktop app (not a fork), send each one short message, and close them. These are the fresh-session references (`FR-06`).
2. Work normally with at least 5 terminal forks (`faber-cache open`), at least one of them after the base's keep-warm ping, and one desktop base (`/faber-cache-base`) with at least 5 forks.
3. Write the report:

```bash
node bench/day-report.mjs --date 2026-12-18 --project . --fresh-terminal auto --fresh-desktop auto --out bench/results/2026-12-18-day.json --md bench/results/2026-12-18-day.md
```

`auto` takes the day's latest plain session of that surface in the project; a session ID can be given instead. A day with fewer forks, no fresh reference or no fork after a ping is reported and marked incomplete.

## Terminal starts (`terminal-start.mjs`)

```bash
node bench/terminal-start.mjs --out bench/results/2026-12-17-terminal-start-this-repo.json --md bench/results/2026-12-17-terminal-start-this-repo.md
node bench/terminal-start.mjs --source <another project> --out bench/results/2026-12-17-terminal-start-other-project.json
```

A few minutes on Haiku. Needs `python3`. In a throwaway copy of the project (its own folder, so the helper answers Claude Code's folder-trust question with yes and keeps the default of any other start-up dialog), it opens one plain `claude` session, then 5 `faber-cache open` forks with keep-warm off, one short message each, and sends one keep-warm ping before fork 4. The figures come from the day report on the throwaway cache home.

## Gap check (`gap-check.mjs`)

```bash
node bench/gap-check.mjs --out bench/results/2026-12-17-gap-check.json
```

About two hours on Haiku. Two terminal bases in throwaway projects (one per series), each built and warmed up as `faber-cache open` does, then one headless fork after each gap. With keep-warm on, the script sends the watcher's own ping when the base has been idle for 50 minutes.

## Headless check (`ab.mjs`)

```bash
node bench/ab.mjs --order cache-first --out bench/results/2026-12-17-headless-simple-system-prompt-cache-first.json
node bench/ab.mjs --order plain-first --out bench/results/2026-12-17-headless-simple-system-prompt-plain-first.json
```

Ten tool-using tasks per arm, one after another, in a throwaway copy of this repository whose entry file starts with a new run marker. The plain arm is a fresh `claude -p` with the same model, tools and permission mode; the cache arm calls `faber-cache run` once per task. `--set context` uses tasks that need the PRD or the architecture; `--route fork` runs the cache arm on the fork route (`--mode default`, Claude Code's own system prompt, as the plain arm).

## Earlier results

The four `2026-11-29-*.json` files are the first headless A/B (Claude Code 2.1.330): six one-sentence tasks with the packet glued in front of each plain task. **Superseded** by the headless check above: its plain arm was not what a developer runs (a session that loads `CLAUDE.md` / `AGENTS.md` itself), its tasks used no tools, and the product's routes have changed since. The files stay for the record.

## Hand-off check (`handoff-check.mjs`)

```bash
npm run build
node bench/handoff-check.mjs --out bench/results/2026-12-18-handoff-check.json --md bench/results/2026-12-18-handoff-check.md
```

Needs the desktop plugin installed (its `faber-handoff` and `faber-continue` skills); `faber-cache` on the run's PATH is this build. `--grow` sets the hand-off point (default 150000), `--follow-ups` the messages per arm (default 20).
