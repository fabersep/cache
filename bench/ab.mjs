// Headless task check (feature 12 FR-05): `faber-cache run` against plain `claude -p` sessions that
// load the project themselves.
//
//   npm run build && node bench/ab.mjs [--model haiku] [--tasks 10] [--order cache-first|plain-first]
//     [--set simple|context] [--route system-prompt|fork] [--mode default|fixed] [--out bench/results/x.json]
//
// `--set simple`: each task reads one source file. `--set context`: each task needs the PRD or the
// architecture document, which the packet holds and a plain session reads with its tools.
// `--route fork`: the cache arm forks one base per key (with `--mode default`, Claude Code's own
// system prompt, as the plain arm has); `--route system-prompt` runs it on the system-prompt route; with
// no `--route` it takes the library's default route (the fork route since feature 05 FR-11).
//
// Both arms run the same tasks, one after another, in one throwaway copy of this repository whose
// entry file starts with a random run marker, so no cache left by an earlier run helps either arm and
// the real project is never changed (AC-19). Run it twice, once with each order (`--order`).
// - plain: a fresh `claude -p` in the copy, with the same model, tools and permission mode as the cache
//   arm; the project context reaches the model only through Claude Code's own loading of the entry
//   file and the task's tool calls (AC-17).
// - cache: `faber-cache run` (the library's `runTasks`, default route) for each task, as a runner
//   calls it once per task.
// Every request is priced from its own tokens at Claude Opus 5.5 list prices (NG-05); the run itself
// is on the model above. Cumulative figures after 1, 3 and 10 tasks give the break-even (AC-18).
// The output holds token counts, times and versions only: no paths, session IDs or message text.
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { parseArgs } from 'node:util';
import { defaultContext, runTasks, prepare } from '../dist/src/core.js';
import { runClaude, claudeVersion } from '../dist/src/engines/claude.js';
import { DEFAULTS } from '../dist/src/config.js';
import { HAIKU_TIER_TOKENS, OPUS_LIST, privateLeaks, requestCost, requestSize, toUsd } from '../dist/src/benchmark.js';
import { SessionReader } from '../dist/src/benchmark-day.js';
import { getPackageVersion } from '../dist/src/version.js';

const { values } = parseArgs({
  options: {
    model: { type: 'string', default: 'haiku' },
    tasks: { type: 'string', default: '10' },
    order: { type: 'string', default: 'cache-first' },
    set: { type: 'string', default: 'simple' },
    route: { type: 'string' },
    mode: { type: 'string', default: 'default' },
    out: { type: 'string' },
  },
});

const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
// Each task needs the project context and at least one tool call; each stays well below 100K.
const simpleTasks = [
  'Read src/lock.ts. In one sentence: how does the lock decide that a holder is gone?',
  'Read src/cost.ts. In one sentence: which weights does it give a cache read and a one-hour cache write?',
  'Read src/registry.ts. In one sentence: what does the registry hold per key?',
  'Read src/key.ts. In one sentence: which parts go into a system-prompt key?',
  'Read src/hygiene.ts. In one sentence: what does it check?',
  'Read src/statusline.ts. In one sentence: what does the status line show?',
  'Read src/measured.ts. In one sentence: how is the break-even number computed?',
  'Read src/prices.ts and data/list-prices.json. In one sentence: what is the Opus 5.5 cache read ratio?',
  'Read src/version.ts. In one sentence: where does the version come from?',
  'Read src/summary.ts (only its first 80 lines). In one sentence: what is the summary for?',
].map((t) => `${t} Answer in the light of the project's own rules in AGENTS.md.`);
// Tasks that need the project's PRD and architecture, which the packet holds and a plain session has
// to read with its tools.
const contextTasks = [
  'Using the project architecture document (docs/architecture.md), name the modules that write run records and the folder the records go to.',
  'Using the master PRD (docs/master-prd.md), list the product non-goals in one line each.',
  'Using the architecture document, explain in two sentences how a terminal base differs from the system-prompt route.',
  'Using the master PRD, which personas does the product serve? One line each.',
  'Using the architecture document, what does the desktop plugin record per session, and where?',
  'Using the master PRD and the architecture document, which engines are supported and which are planned?',
  'Using the architecture document, how is a cache key built? List its parts.',
  'Using the master PRD, what are the KPIs? One line each.',
  'Using the architecture document, what happens when the packet changes while a base is warm?',
  'Using the master PRD and the architecture document, in three sentences: what does keep-warm do, on which surfaces, and what does it cost?',
].map((t) => `${t} Read the files you need; answer briefly.`);
const sets = { simple: simpleTasks, context: contextTasks };
if (!sets[values.set]) throw new Error(`unknown --set ${values.set}; use simple or context`);
const tasks = sets[values.set].slice(0, Number(values.tasks));
const checkpoints = [1, 3, 10].filter((n) => n <= tasks.length);
const packetFiles = ['AGENTS.md', 'CLAUDE.md', 'docs/master-prd.md', 'docs/architecture.md'];

/** A throwaway copy of the repository's tracked sources and docs, the entry file headed by a run marker. */
function throwawayCopy(root, marker) {
  const dir = path.join(root, 'project');
  const skip = new Set(['.git', 'node_modules', 'dist', '.claude', '.faber-atlas', 'bench']);
  fs.cpSync(repo, dir, { recursive: true, filter: (src) => !skip.has(path.basename(src)) });
  const entry = path.join(dir, 'AGENTS.md');
  fs.writeFileSync(entry, `Benchmark run ${marker}.\n\n${fs.readFileSync(entry, 'utf8')}`);
  return dir;
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'faber-cache-ab-'));
const marker = crypto.randomUUID();
const project = throwawayCopy(root, marker);
const home = path.join(root, 'home');
fs.mkdirSync(home, { recursive: true });
const config = { ...DEFAULTS, model: values.model, limits: { ...DEFAULTS.limits, parallel: 1 }, projects: { [project]: { packet: packetFiles } } };
fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify(config, null, 2));
const ctx = defaultContext({ home });
// No `--route`: the library's default route (the fork route since feature 05 FR-11); a named route is passed on.
const req =
  values.route === 'fork'
    ? { project, model: values.model, route: 'fork', mode: values.mode }
    : values.route
      ? { project, model: values.model, route: values.route }
      : { project, model: values.model };
const p = prepare(ctx, req);
const reader = new SessionReader();
const w = OPUS_LIST.ratios;

const fromUsage = (u) => (u ? { input: u.input, write: u.cacheWrite, write1h: u.cacheWrite1h ?? null, read: u.cacheRead, output: u.output } : null);

/** One session's figures: whole-run tokens priced at Opus, read share, and its largest request. */
function sessionRow(kind, ms, run) {
  const total = fromUsage(run.total);
  const reqs = reader.requests(run.session) ?? [];
  const peak = reqs.length ? Math.max(...reqs.map(requestSize)) : total ? requestSize(fromUsage(run.first) ?? total) : null;
  const size = total ? total.input + total.write + total.read : 0;
  return {
    kind,
    ok: run.ok,
    seconds: Math.round(ms / 100) / 10,
    requests: reqs.length || run.turns || null,
    tokens: total,
    readShare: size ? Math.round((total.read / size) * 1000) / 1000 : null,
    opusEquivalents: total ? Math.round(requestCost(total, w)) : null,
    peakRequest: peak,
    aboveHaikuTier: peak === null ? null : peak > HAIKU_TIER_TOKENS,
  };
}

async function plainArm() {
  const rows = [];
  for (const task of tasks) {
    const t0 = Date.now();
    const run = await runClaude({ mode: 'default', profile: p.profile, model: p.model, cwd: project, stdin: task });
    rows.push(sessionRow('task', Date.now() - t0, run));
  }
  return rows;
}

/** Route and mode the cache arm's records name (the route a run took, not the label `prepare` gives). */
const taken = { route: null, mode: null };

async function cacheArm() {
  const rows = [];
  let seen = 0;
  const newRecords = () => {
    const dir = path.join(home, 'records');
    const all = fs.existsSync(dir)
      ? fs.readdirSync(dir).flatMap((n) => fs.readFileSync(path.join(dir, n), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)))
      : [];
    const fresh = all.slice(seen);
    seen = all.length;
    return fresh;
  };
  for (const task of tasks) {
    const t0 = Date.now();
    await runTasks(ctx, req, [task]);
    const ms = Date.now() - t0;
    for (const r of newRecords()) {
      if (r.route && !taken.route) Object.assign(taken, { route: r.route, mode: r.mode });
      rows.push(sessionRow(r.kind === 'run' ? 'task' : r.kind, ms, { ...r, ok: r.outcome === 'ok', turns: null }));
    }
  }
  return rows;
}

let cache;
let plain;
if (values.order === 'plain-first') {
  plain = await plainArm();
  cache = await cacheArm();
} else {
  cache = await cacheArm();
  plain = await plainArm();
}

/** Cumulative Opus-priced cost after n tasks; a non-task step (a warm-up) counts from the start. */
function cumulative(rows, n) {
  let tasksSeen = 0;
  let eq = 0;
  for (const r of rows) {
    if (r.kind === 'task') {
      if (tasksSeen === n) break;
      tasksSeen += 1;
    }
    eq += r.opusEquivalents ?? 0;
  }
  return eq;
}
const totals = checkpoints.map((n) => {
  const pc = cumulative(plain, n);
  const cc = cumulative(cache, n);
  return { tasks: n, plainOpusUsd: toUsd(pc), cacheOpusUsd: toUsd(cc), saved: pc ? Math.round((1 - cc / pc) * 1000) / 1000 : null };
});
let breakEven = null;
for (let n = 1; n <= tasks.length; n++) {
  if (cumulative(cache, n) <= cumulative(plain, n)) {
    breakEven = n;
    break;
  }
}
const seconds = (rows) => Math.round(rows.reduce((s, r) => s + (r.kind === 'task' ? r.seconds : 0), 0));
const result = {
  kind: 'headless-check',
  at: new Date().toISOString(),
  faberCacheVersion: getPackageVersion(),
  engineVersion: claudeVersion(),
  model: values.model,
  route: taken.route ?? p.route,
  mode: taken.mode ?? p.mode,
  routeRequested: values.route ?? 'default',
  set: values.set,
  order: values.order,
  tasks: tasks.length,
  prices: { family: OPUS_LIST.family, usdPerMTokInput: OPUS_LIST.usdPerMTokInput, note: 'Opus-priced from each session\'s own tokens (NG-05); the run itself was on the model above.' },
  totals,
  breakEvenTasks: breakEven,
  wallSeconds: { plain: seconds(plain), cache: seconds(cache) },
  plain,
  cache,
};
const text = JSON.stringify(result, null, 2);
const leaks = privateLeaks(text, [root, repo, os.homedir(), marker]);
if (leaks.length) throw new Error(`the result holds private strings (${leaks.length}); not written`);
if (values.out) {
  fs.mkdirSync(path.dirname(values.out), { recursive: true });
  fs.writeFileSync(values.out, text + '\n');
}
console.log(text);
console.error(
  `\n${tasks.length} tasks, ${values.model}, ${values.order}: ` +
    totals.map((t) => `${t.tasks} task(s) plain $${t.plainOpusUsd} cache $${t.cacheOpusUsd}`).join('; ') +
    `; break-even at ${breakEven ?? 'never'} task(s)`,
);
