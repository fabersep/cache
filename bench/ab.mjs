// A/B benchmark: the same tasks with and without FaberSEP Cache, on Claude Code.
//
//   npm run build && node bench/ab.mjs [--model haiku] [--mode fixed|default] [--out bench/results/x.json]
//
// Arm "cache": `runTasks` builds one base from the packet and forks it for every task.
// Arm "plain": every task is a fresh `claude -p` with the same packet in front of the task and
// the same system prompt, tools and model: what you would do without this tool.
// The cache arm runs first, so any cache it leaves behind can only help the plain arm.
// Costs: Claude Code's `total_cost_usd` is right for a fresh session, but for a forked session it
// also includes the parent's cost, so every step is priced from its own tokens instead
// (src/cost.ts weights) at the dollar rate the fresh sessions' reported costs give. The bench
// writes its records to a temporary FABER_CACHE_HOME, which it leaves in the system temp folder.
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { parseArgs } from 'node:util';
import { defaultContext, runTasks, prepare } from '../dist/src/core.js';
import { runClaude, claudeVersion } from '../dist/src/engines/claude.js';
import { buildPacket, packetInFront } from '../dist/src/packet.js';
import { DEFAULTS } from '../dist/src/config.js';
import { inputEquivalents } from '../dist/src/cost.js';

const { values } = parseArgs({
  options: {
    model: { type: 'string', default: 'haiku' },
    mode: { type: 'string', default: 'fixed' },
    order: { type: 'string', default: 'cache-first' },
    out: { type: 'string' },
  },
});

const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const packetFiles = ['AGENTS.md', 'docs/master-prd.md', 'docs/architecture.md', 'docs/features/01-shared-base-sessions/prd.md'];
const ask = 'From the background only, without tools, in one sentence: ';
const tasks = [
  'what is a warm-up fork and when is it needed?',
  'what does the registry hold?',
  'why are engine sessions never deleted?',
  'what does the read-only profile allow?',
  'what happens when the base lock wait times out?',
  'what is the break-even number of a mode?',
].map((t) => ask + t);

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'faber-cache-bench-'));
// A run id at the head of the packet: no cache left by an earlier bench run can help either arm.
const runId = crypto.randomUUID();
const nonceFile = path.join(home, 'bench-run.md');
fs.writeFileSync(nonceFile, `Benchmark run ${runId}.\n`);
packetFiles.unshift(nonceFile);
const config = {
  ...DEFAULTS,
  model: values.model,
  limits: { ...DEFAULTS.limits, parallel: 1 },
  projects: { [repo]: { packet: packetFiles } },
};
fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify(config, null, 2));
const ctx = defaultContext({ home });
const req = { project: repo, mode: values.mode, model: values.model, uses: tasks.length };

const sum = (list, f) => list.reduce((n, x) => n + (f(x) ?? 0), 0);
const tokens = (list) => ({
  input: sum(list, (r) => r.total?.input),
  cacheWrite: sum(list, (r) => r.total?.cacheWrite),
  cacheRead: sum(list, (r) => r.total?.cacheRead),
  output: sum(list, (r) => r.total?.output),
});
const round = (x, d = 6) => Math.round(x * 10 ** d) / 10 ** d;

async function cacheArm() {
  const t0 = Date.now();
  const results = await runTasks(ctx, req, tasks);
  const records = fs
    .readdirSync(path.join(home, 'records'))
    .flatMap((n) => fs.readFileSync(path.join(home, 'records', n), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)));
  return {
    seconds: Math.round((Date.now() - t0) / 1000),
    ok: results.filter((r) => r.ok).length,
    tokens: tokens(records),
    steps: records.map((r) => ({ kind: r.kind, readShare: r.readShare, first: r.first, total: r.total, reportedUsd: r.costUsd ?? null })),
  };
}

const p = prepare(ctx, req);
const packet = buildPacket(ctx.config, repo);
async function plainArm() {
  const t1 = Date.now();
  const steps = [];
  for (const task of tasks) {
    const out = await runClaude({ mode: p.mode, profile: p.profile, model: p.model, cwd: repo, stdin: packetInFront(packet, task) });
    steps.push({ kind: 'run', ok: out.ok, first: out.first, total: out.total, reportedUsd: out.costUsd ?? null });
  }
  return { seconds: Math.round((Date.now() - t1) / 1000), ok: steps.filter((r) => r.ok).length, tokens: tokens(steps), steps };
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
const plainRuns = plain.steps;

// Dollars per input-token equivalent, from the fresh sessions (plain runs and the base build).
const fresh = [...plainRuns, ...cache.steps.filter((s) => s.kind === 'build')];
const rate = sum(fresh, (s) => s.reportedUsd) / sum(fresh, (s) => inputEquivalents(s.total));
for (const arm of [plain, cache]) {
  for (const s of arm.steps) s.costUsd = round(inputEquivalents(s.total) * rate);
  arm.costUsd = round(sum(arm.steps, (s) => s.costUsd));
}
const check = plainRuns.map((s) => round(s.costUsd - s.reportedUsd));

const result = {
  at: new Date().toISOString(),
  engine: 'claude',
  engineVersion: claudeVersion(),
  model: values.model,
  mode: values.mode,
  order: values.order,
  tasks: tasks.length,
  packetBytes: packet.bytes,
  usdPerMillionInput: round(rate * 1e6, 4),
  plainPricedMinusReported: check,
  plain,
  cache,
  savedUsd: round(plain.costUsd - cache.costUsd),
  savedShare: plain.costUsd ? round(1 - cache.costUsd / plain.costUsd, 3) : null,
};
const text = JSON.stringify(result, null, 2);
if (values.out) {
  fs.mkdirSync(path.dirname(values.out), { recursive: true });
  fs.writeFileSync(values.out, text + '\n');
}
console.log(text);
console.error(
  `\n${tasks.length} tasks, ${values.model}, ${values.mode} mode: plain $${plain.costUsd.toFixed(4)}, ` +
    `with FaberSEP Cache $${cache.costUsd.toFixed(4)}, saved ${Math.round((result.savedShare ?? 0) * 100)}%`,
);
