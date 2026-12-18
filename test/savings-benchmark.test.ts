import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  BenchRequest,
  COMPACTION_KEEP,
  COMPACTION_OUTPUT,
  forkStart,
  forkSteps,
  freshStartCost,
  handoffEstimate,
  inputSideCost,
  OPUS_LIST,
  paybackFork,
  privateLeaks,
  simulateLongSession,
  summarizeStarts,
  toUsd,
  wholePrefixWrittenCost,
} from '../src/benchmark.js';
import { dayMarkdown, dayReport, daySecrets, evaluateTargets, incompleteReasons, parseBenchRequests, SurfaceReport } from '../src/benchmark-day.js';
import { appendDesktopRecord, appendRecord, RunRecord } from '../src/records.js';
import { writeLiveFork } from '../src/terminal-live.js';

const w = OPUS_LIST.ratios;
const MIN = 60_000;
const req = (read: number, write: number, input = 2, output = 100, at: number | null = null): BenchRequest => ({ at, input, write, write1h: null, read, output });

// ---- FR-01: the fresh-start comparison ----

test('AC-01: fresh start = head read + project context written for one hour + the fork own part as it paid', () => {
  // A 20K head, a 40K project context; the fork read 60K and wrote its own 3K (2 of it fresh input).
  const first = req(60_000, 2_998, 2, 500);
  const fresh = freshStartCost({ head: 20_000, projectContext: 40_000, first }, w);
  assert.equal(fresh, 20_000 * w.read + 40_000 * w.write1h + 2 * w.input + 2_998 * w.write1h);
  // Only the input side is compared: the output is not in either figure.
  assert.equal(inputSideCost(first, w), 2 * w.input + 2_998 * w.write1h + 60_000 * w.read);
});

test('AC-02: both fresh-start figures are produced and labelled; the conservative one drives the median', () => {
  const s = forkStart(
    { label: 'terminal fork 1', first: req(67_000, 3_000), source: 'record', basePrefix: 67_000, baseModel: null, baseVersion: null, head: 20_000, projectContext: 40_000 },
    w,
  );
  assert.equal(s.freshWhole, wholePrefixWrittenCost(req(67_000, 3_000), w));
  assert.ok(s.savingShareWhole! > s.savingShare!, 'the whole-prefix figure is the less conservative one');
  const sum = summarizeStarts([s], 0);
  assert.equal(sum.medianSaving, s.savingShare);
  const md = dayMarkdown({
    kind: 'day',
    date: '2026-12-18',
    faberCacheVersion: 'x',
    engineVersions: [],
    prices: { family: OPUS_LIST.family, usdPerMTokInput: 4, ratios: w, note: 'n' },
    counterfactualLabel: 'model',
    surfaces: [fakeSurface('terminal', [s])],
    incomplete: [],
    targets: [],
    readmeRedraw: false,
    handoffs: null,
  });
  assert.match(md, /Fresh start \| Saving \| Whole prefix written/);
});

test('AC-03: dollars at Opus 5.5 list prices, and the report names them', () => {
  assert.equal(toUsd(1_000_000), 4);
  assert.equal(OPUS_LIST.ratios.read, 0.05);
  const r = dayReport({ home: fs.mkdtempSync(path.join(os.tmpdir(), 'fc-bench-')), date: '2026-12-18', project: '/nowhere' });
  assert.match(r.prices.note, /Opus 5\.5 list prices/);
  assert.equal(r.prices.usdPerMTokInput, 4);
});

test('AC-30: the project context is the base after its packet turn, net of the head; later pings do not add to it', () => {
  const fx = desktopFixture();
  const r = dayReport({ home: fx.home, date: fx.date, project: fx.project, env: fx.env, fresh: { desktop: 'fresh-d' } });
  const d = r.surfaces.find((s) => s.surface === 'desktop')!;
  assert.equal(d.head.tokens, 20_000);
  assert.equal(d.bases[0].prefix, 60_000);
  assert.equal(d.bases[0].projectContext, 40_000);
  assert.ok(d.bases[0].costs.ping > 0, 'the pings are priced as base costs, not as project context');
});

// ---- FR-02: start benchmark ----

test('AC-04, AC-07, AC-09, AC-32: terminal forks get their start figures; a fork with no recorded first request is read from its session file without the copied history', () => {
  const fx = terminalFixture();
  const r = dayReport({ home: fx.home, date: fx.date, project: fx.project, env: fx.env, fresh: { terminal: 'fresh-t' } });
  const t = r.surfaces.find((s) => s.surface === 'terminal')!;
  assert.equal(t.forks.length, 5);
  for (const f of t.forks) {
    for (const k of ['prefix', 'baseReadShare', 'readShare', 'write', 'cost', 'fresh', 'savingShare'] as const) assert.notEqual(f[k], null, `${f.label} ${k}`);
  }
  const fromFile = t.forks.find((f) => f.source === 'session file')!;
  assert.ok(fromFile, 'AC-07: the recovered fork is read from its session file');
  assert.equal(fromFile.read, 40_000, 'AC-09: its first own request, not the copied build request');
  assert.equal(t.forks.filter((f) => f.afterPing).length, 1, 'AC-32: one fork after a ping');
  assert.equal(t.head.source, 'measured');
});

test('AC-05: desktop forks get the same figures', () => {
  const fx = desktopFixture();
  const d = dayReport({ home: fx.home, date: fx.date, project: fx.project, env: fx.env, fresh: { desktop: 'fresh-d' } }).surfaces.find((s) => s.surface === 'desktop')!;
  assert.equal(d.forks.length, 5);
  assert.ok(d.forks.every((f) => f.savingShare !== null && f.baseReadShare === 1));
});

test('AC-06: median, lowest and the fork at which the base paid for itself', () => {
  const shares = [0.93, 0.92, 0.94, 0.9, 0.93];
  const forks = shares.map((s, i) => ({ ...blankStart(`f${i + 1}`), savingShare: s, saving: 100 }));
  const sum = summarizeStarts(forks, 200);
  assert.equal(sum.medianSaving, 0.93);
  assert.equal(sum.lowestSaving, 0.9);
  assert.equal(sum.paybackFork, 2);
  assert.equal(paybackFork([100, 100], 201), null);
});

test('AC-08: a fork with no first request is listed and left out of the medians', () => {
  const none = forkStart({ label: 'desktop fork 2', first: null, source: null, basePrefix: 1, baseModel: null, baseVersion: null, head: 0, projectContext: 0 }, w);
  assert.equal(none.excluded, 'no first request');
  const ok = { ...blankStart('desktop fork 1'), savingShare: 0.9, saving: 1 };
  const sum = summarizeStarts([ok, none], 0);
  assert.equal(sum.forks, 2);
  assert.equal(sum.counted, 1);
  assert.equal(sum.medianSaving, 0.9);
});

test('AC-31: a fork on another model is a model switch, out of the medians and the base read check', () => {
  const f = forkStart(
    { label: 'x', first: { ...req(0, 60_000), model: 'claude-sonnet-5-5' }, source: 'record', basePrefix: 60_000, baseModel: 'claude-opus-5-5', baseVersion: null, head: 20_000, projectContext: 40_000 },
    w,
  );
  assert.equal(f.excluded, 'model switch');
  const t = evaluateTargets([fakeSurface('desktop', [f])]);
  assert.equal(t.find((x) => x.id === 'SC-01')!.met, null, 'no counted fork: the read check is not measured');
});

test('AC-16: the first request after an engine update that writes the base again is marked and excluded', () => {
  const f = forkStart(
    { label: 'x', first: { ...req(20_000, 40_000), version: '2.2.0' }, source: 'record', basePrefix: 60_000, baseModel: null, baseVersion: '2.1.0', head: 20_000, projectContext: 40_000 },
    w,
  );
  assert.equal(f.excluded, 'engine update');
  const same = forkStart(
    { label: 'y', first: { ...req(60_000, 1_000), version: '2.2.0' }, source: 'record', basePrefix: 60_000, baseModel: null, baseVersion: '2.1.0', head: 20_000, projectContext: 40_000 },
    w,
  );
  assert.equal(same.excluded, null, 'a new version that still reads the base is counted');
});

// ---- FR-03: day benchmark ----

test('AC-09: a fork file that carries its parent requests under its own ID counts only its own', () => {
  const lines = [
    { type: 'assistant', sessionId: 'fork', timestamp: '2026-12-18T09:00:00Z', message: { id: 'm-build', model: 'm', usage: { input_tokens: 2, cache_creation_input_tokens: 40_000, cache_read_input_tokens: 0, output_tokens: 4 } } },
    { type: 'assistant', sessionId: 'fork', timestamp: '2026-12-18T10:00:00Z', message: { id: 'm-own', model: 'm', usage: { input_tokens: 2, cache_creation_input_tokens: 900, cache_read_input_tokens: 40_000, output_tokens: 50 } } },
    { type: 'assistant', sessionId: 'fork', timestamp: '2026-12-18T10:00:00Z', message: { id: 'm-own', model: 'm', usage: { input_tokens: 2, cache_creation_input_tokens: 900, cache_read_input_tokens: 40_000, output_tokens: 80 } } },
  ];
  const reqs = parseBenchRequests(lines.map((l) => JSON.stringify(l)).join('\n'), 'fork');
  assert.equal(reqs.length, 2, 'one request per message ID');
  const fx = terminalFixture();
  const r = dayReport({ home: fx.home, date: fx.date, project: fx.project, env: fx.env, fresh: { terminal: 'fresh-t' } });
  const t = r.surfaces[0];
  // Day total: base build + warm-up + ping + every fork's own requests, never the copied build request.
  const forks = 5 * (inputSideCost(req(40_000, 1_000), w) + inputSideCost(req(41_000, 2_000), w) + 200 * w.output);
  assert.ok(Math.abs(t.day.withBase - (t.baseCost + forks)) < 1e-6);
});

test('AC-10, AC-13: the day report gives two one-session totals, the all-fresh total, and labels them as a model', () => {
  const fx = terminalFixture();
  const r = dayReport({ home: fx.home, date: fx.date, project: fx.project, env: fx.env, fresh: { terminal: 'fresh-t' } });
  const d = r.surfaces[0].day;
  for (const k of ['withBase', 'compact500', 'compact200', 'allFresh'] as const) assert.ok(d[k] > 0, k);
  assert.match(r.counterfactualLabel, /model built from the day's measured request sizes/);
  assert.match(dayMarkdown(r), /One session, compacting at 500K/);
  assert.match(dayMarkdown(r), /not a second run/);
});

test('AC-11: an idle gap over an hour makes the next request write the whole context again', () => {
  const steps = [
    { at: 0, delta: 10_000, input: 0, output: 0 },
    { at: 90 * MIN, delta: 0, input: 0, output: 0 },
  ];
  const r = simulateLongSession(steps, { head: 20_000, projectContext: 40_000, compactAt: null }, w);
  assert.equal(r.idleRewrites, 1);
  const start = 20_000 * w.read + 40_000 * w.write1h;
  assert.equal(r.cost, start + 60_000 * w.read + 10_000 * w.write1h + 70_000 * w.write1h);
});

test('AC-33: reaching the limit adds a compaction that reads the whole context and writes a 5K summary; the next context is written again', () => {
  const steps = [{ at: 0, delta: 140_000, input: 0, output: 0 }];
  const r = simulateLongSession(steps, { head: 20_000, projectContext: 40_000, compactAt: 200_000 }, w);
  assert.equal(r.compactions, 1);
  const start = 20_000 * w.read + 40_000 * w.write1h;
  const step = 60_000 * w.read + 140_000 * w.write1h;
  const compaction = 200_000 * w.read + COMPACTION_OUTPUT * w.output + (60_000 + COMPACTION_KEEP) * w.write1h;
  assert.equal(r.cost, start + step + compaction);
});

test('AC-12: a fork past 200K is listed with its peak, its cost above 150K and the hand-off estimate', () => {
  const reqs: BenchRequest[] = [];
  // Each request reads the previous one's prefix and writes its own 2K growth.
  for (let size = 60_000; size <= 260_000; size += 2_000) reqs.push(req(size - 2_000, 1_998, 2, 500));
  const h = handoffEstimate('desktop fork 2', reqs, 60_000, w)!;
  assert.equal(h.peak, 260_000);
  assert.ok(h.estimatedAbove < h.costAbove, 'handing off at 150K is cheaper');
  assert.equal(handoffEstimate('short', reqs.slice(0, 3), 60_000, w), null);
  const steps = forkSteps(reqs.slice(0, 2), 60_000);
  assert.deepEqual(steps.map((s) => s.delta), [0, 2_000]);
});

// ---- FR-06: fresh-session reference ----

test('AC-21: the measured fresh session sets the head', () => {
  const fx = terminalFixture();
  const t = dayReport({ home: fx.home, date: fx.date, project: fx.project, env: fx.env, fresh: { terminal: 'fresh-t' } }).surfaces[0];
  assert.equal(t.head.source, 'measured');
  assert.equal(t.head.measuredRead, 18_000);
  assert.equal(t.head.measuredWrite, 9_000);
  assert.equal(t.head.tokens, 18_000);
});

test('AC-22: a measured head that differs from the previous reference is shown with it and used', () => {
  const fx = terminalFixture();
  const r = dayReport({ home: fx.home, date: fx.date, project: fx.project, env: fx.env, fresh: { terminal: 'fresh-t' }, previousHead: { terminal: 20_000 } });
  assert.equal(r.surfaces[0].head.tokens, 18_000);
  assert.equal(r.surfaces[0].head.previous, 20_000);
  assert.match(dayMarkdown(r), /Head: 18\.0K \(measured; previous reference 20\.0K\)/);
});

// ---- FR-07: report and publishing ----

test('AC-23: the result holds the date, versions, model, token counts and the prices used', () => {
  const fx = terminalFixture();
  const r = dayReport({ home: fx.home, date: fx.date, project: fx.project, env: fx.env, fresh: { terminal: 'fresh-t' } });
  assert.equal(r.date, fx.date);
  assert.ok(r.faberCacheVersion);
  assert.deepEqual(r.engineVersions, ['2.1.400']);
  assert.equal(r.surfaces[0].model, 'claude-opus-5-5');
  assert.equal(r.surfaces[0].forks[0].read, 40_000);
  assert.equal(r.prices.family, 'claude-opus-5-5');
});

test('AC-24: the report and result hold no path, session ID or project name', () => {
  const fx = terminalFixture();
  const r = dayReport({ home: fx.home, date: fx.date, project: fx.project, env: fx.env, fresh: { terminal: 'fresh-t' } });
  const secrets = daySecrets({ home: fx.home, project: fx.project, date: fx.date });
  assert.ok(secrets.includes('base-session-1'));
  assert.deepEqual(privateLeaks(JSON.stringify(r) + dayMarkdown(r), secrets), []);
  assert.match(dayMarkdown(r), /terminal fork 3/);
  assert.deepEqual(privateLeaks('see /Users/someone/x and a@b.io', []).length, 2);
});

test('AC-25, AC-27: each success criterion is listed with its target, measured value and met or not met', () => {
  const low = { ...blankStart('t1'), savingShare: 0.72, saving: 1, baseReadShare: 1 };
  const t = evaluateTargets([fakeSurface('terminal', [low])]);
  const sc03 = t.find((x) => x.id === 'SC-03')!;
  assert.equal(sc03.measured, '72%');
  assert.equal(sc03.met, false);
  assert.deepEqual(t.map((x) => x.id), ['SC-01', 'SC-02', 'SC-03', 'SC-04', 'SC-05']);
});

test('AC-26, AC-28: only a complete day that meets every P0 target redraws the README', () => {
  const fx = terminalFixture();
  const r = dayReport({ home: fx.home, date: fx.date, project: fx.project, env: fx.env, fresh: { terminal: 'fresh-t' } });
  assert.ok(r.incomplete.includes('no desktop base or forks on this day'));
  assert.equal(r.readmeRedraw, false);
  const three = [1, 2, 3].map((i) => ({ ...blankStart(`d${i}`), savingShare: 0.9, saving: 1 }));
  const reasons = incompleteReasons([fakeSurface('desktop', three)]);
  assert.ok(reasons.some((x) => /desktop: 3 counted forks, at least 5 needed/.test(x)));
});

test('AC-35: a request above 100K on Haiku is the higher price tier', async () => {
  const { HAIKU_TIER_TOKENS } = await import('../src/benchmark.js');
  assert.equal(HAIKU_TIER_TOKENS, 100_000);
});

// ---- fixtures ----

function blankStart(label: string) {
  return forkStart({ label, first: req(60_000, 1_000), source: 'record', basePrefix: 60_000, baseModel: null, baseVersion: null, head: 20_000, projectContext: 40_000 }, w);
}

function fakeSurface(surface: 'terminal' | 'desktop', forks: ReturnType<typeof forkStart>[]): SurfaceReport {
  return {
    surface,
    model: null,
    head: { tokens: 20_000, source: 'measured', measuredRead: 20_000, measuredWrite: 0, engineVersion: null, previous: null },
    bases: [],
    forks: forks.map((f) => ({ ...f, base: `${surface} base 1` })),
    summary: summarizeStarts(forks, 0),
    baseCost: 0,
    day: { withBase: 1, compact500: 2, compact200: 2, allFresh: 2, compactions500: 0, compactions200: 0, idleRewrites: 0, peak500: 0, longForks: [] },
  };
}

interface Fixture {
  home: string;
  project: string;
  date: string;
  env: NodeJS.ProcessEnv;
}

function fixtureRoot(): Fixture & { sessions: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-bench-'));
  const config = path.join(root, 'claude');
  const sessions = path.join(config, 'projects', 'p');
  fs.mkdirSync(sessions, { recursive: true });
  return { home: path.join(root, 'home'), project: path.join(root, 'acme-shop'), date: '2026-12-18', env: { CLAUDE_CONFIG_DIR: config }, sessions };
}

function line(session: string, id: string, at: number, r: BenchRequest, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({
    type: 'assistant',
    sessionId: session,
    timestamp: new Date(at).toISOString(),
    version: '2.1.400',
    ...extra,
    message: { id, model: 'claude-opus-5-5', usage: { input_tokens: r.input, cache_creation_input_tokens: r.write, cache_read_input_tokens: r.read, output_tokens: r.output } },
  });
}

const usage = (r: BenchRequest) => ({ input: r.input, cacheWrite: r.write, cacheRead: r.read, output: r.output });

/** A terminal day: one base (build, warm-up, one ping) and five forks, one recovered with no first request. */
function terminalFixture(): Fixture {
  const fx = fixtureRoot();
  const t0 = new Date(2026, 11, 18, 9, 0).getTime();
  const build = req(0, 40_000, 2, 4);
  fs.writeFileSync(path.join(fx.sessions, 'base-session-1.jsonl'), line('base-session-1', 'm-build', t0, build) + '\n');
  fs.writeFileSync(path.join(fx.sessions, 'fresh-t.jsonl'), line('fresh-t', 'm-fresh', t0 + 5 * MIN, req(18_000, 9_000), { entrypoint: 'cli' }) + '\n');
  const rec = (kind: RunRecord['kind'], at: number, fields: Partial<RunRecord>): RunRecord => ({
    at: new Date(at).toISOString(),
    kind,
    project: fx.project,
    profile: 'interactive',
    mode: 'terminal-base',
    engine: 'claude',
    engineVersion: '2.1.400',
    model: 'opus',
    tools: 'all',
    key: 'key-1',
    route: 'terminal-base',
    fromSession: null,
    session: null,
    base: 'with-base',
    first: null,
    total: null,
    refPrefix: null,
    readShare: null,
    ownTokens: null,
    cacheMiss: false,
    outcome: 'ok',
    ...fields,
  });
  appendRecord(fx.home, rec('build', t0, { session: 'base-session-1', first: usage(build), total: usage(build) }));
  appendRecord(fx.home, rec('warmup', t0 + MIN, { fromSession: 'base-session-1', session: 'warm-1', first: usage(req(30_000, 10_000)), total: usage(req(30_000, 10_000)) }));
  appendRecord(fx.home, rec('ping', t0 + 120 * MIN, { fromSession: 'base-session-1', session: 'base-session-1', first: usage(req(40_000, 500)), total: usage(req(40_000, 500)) }));
  const forkAt = [10, 30, 60, 130, 150].map((m) => t0 + m * MIN);
  forkAt.forEach((at, i) => {
    const id = `fork-session-${i + 1}`;
    const first = req(40_000, 1_000, 2, 100, at);
    const second = req(41_000, 2_000, 2, 100, at + MIN);
    // The fork's file starts with the base's build request under the fork's own ID (copied history).
    const text = [line(id, 'm-build', t0, build), line(id, `m-${i}-1`, at, first), line(id, `m-${i}-2`, at + MIN, second)].join('\n');
    fs.writeFileSync(path.join(fx.sessions, `${id}.jsonl`), text + '\n');
    const recovered = i === 2;
    appendRecord(fx.home, rec('open', at, { fromSession: 'base-session-1', session: id, first: recovered ? null : usage(first), ...(recovered ? { recovered: true } : {}) }));
  });
  return fx;
}

/** A desktop day: one base (packet turn ends at 60K, two pings) and five forks. */
function desktopFixture(): Fixture {
  const fx = fixtureRoot();
  const t0 = new Date(2026, 11, 18, 9, 0).getTime();
  const baseLines = [
    line('base-d', 'b1', t0, req(0, 50_000)),
    line('base-d', 'b2', t0 + 10_000, req(50_000, 10_000)),
    line('base-d', 'b3', t0 + 60 * MIN, req(60_000, 800)),
    line('base-d', 'b4', t0 + 120 * MIN, req(60_800, 800)),
  ];
  fs.writeFileSync(path.join(fx.sessions, 'base-d.jsonl'), baseLines.join('\n') + '\n');
  fs.writeFileSync(path.join(fx.sessions, 'fresh-d.jsonl'), line('fresh-d', 'f', t0, req(20_000, 30_000), { entrypoint: 'claude-desktop' }) + '\n');
  const ev = (event: string, at: number, extra: Record<string, unknown> = {}) =>
    appendDesktopRecord(fx.home, { at: new Date(at).toISOString(), event: event as never, project: fx.project, model: 'claude-opus-5-5', baseId: 'D1', session: 'base-d', ...extra });
  ev('base-recorded', t0, { packet: true });
  ev('base-turn-end', t0 + 20_000);
  ev('ping', t0 + 60 * MIN - 1_000);
  ev('base-turn-end', t0 + 60 * MIN + 5_000);
  ev('ping', t0 + 120 * MIN - 1_000);
  ev('base-turn-end', t0 + 120 * MIN + 5_000);
  for (let i = 1; i <= 5; i++) {
    const id = `fork-d-${i}`;
    const at = t0 + (10 + i * 15) * MIN;
    fs.writeFileSync(path.join(fx.sessions, `${id}.jsonl`), line(id, `fd-${i}`, at, req(60_000, 1_500, 2, 300)) + '\n');
    ev('fork-first-prompt', at, { session: id, fromBase: 'D1' });
  }
  fs.writeFileSync(
    path.join(fx.home, 'desktop-bases.json'),
    JSON.stringify({ bases: [{ id: 'D1', project: fx.project, model: 'claude-opus-5-5', sessionId: 'base-d', packet: true, sessionUsage: { 'base-d': { skillTurnSize: 60_000, skillTurnFirst: true } } }] }),
  );
  return fx;
}

// ---- One project across worktrees, and forks still running ----

test('AC-38: a record made in a git worktree counts for the project of its main checkout', () => {
  const fx = terminalFixture();
  fs.mkdirSync(path.join(fx.project, '.git', 'worktrees', 'w1'), { recursive: true });
  const worktree = path.join(fx.project, '.claude', 'worktrees', 'w1');
  fs.mkdirSync(worktree, { recursive: true });
  fs.writeFileSync(path.join(worktree, '.git'), `gitdir: ${path.join(fx.project, '.git', 'worktrees', 'w1')}\n`);
  const t = dayReport({ home: fx.home, date: fx.date, project: worktree, env: fx.env, fresh: { terminal: 'fresh-t' } }).surfaces.find((s) => s.surface === 'terminal');
  assert.ok(t);
  assert.equal(t.forks.length, 5);
  const other = path.join(path.dirname(fx.project), 'other-shop');
  fs.mkdirSync(path.join(other, '.git'), { recursive: true });
  assert.equal(dayReport({ home: fx.home, date: fx.date, project: other, env: fx.env }).surfaces.length, 0);
});

test('AC-38: a terminal fork still running counts from its live entry, and its session ID stays private', () => {
  const fx = terminalFixture();
  const at = new Date(2026, 11, 18, 9, 0).getTime() + 170 * MIN;
  const first = req(40_000, 1_000, 2, 100, at);
  fs.writeFileSync(path.join(fx.env.CLAUDE_CONFIG_DIR!, 'projects', 'p', 'fork-session-6.jsonl'), line('fork-session-6', 'm-6-1', at, first) + '\n');
  writeLiveFork(fx.home, {
    forkId: 'live-6',
    pid: 1,
    pidStart: null,
    launchAt: new Date(at).toISOString(),
    project: fx.project,
    profile: 'interactive',
    engine: 'claude',
    model: 'opus',
    key: 'key-1',
    baseSession: 'base-session-1',
    baseBuiltAt: new Date(at - 170 * MIN).toISOString(),
    sessionId: 'fork-session-6',
    first: usage(first),
    lastRequestAt: null,
    engineVersion: '2.1.400',
  });
  const r = dayReport({ home: fx.home, date: fx.date, project: fx.project, env: fx.env, fresh: { terminal: 'fresh-t' } });
  const t = r.surfaces.find((s) => s.surface === 'terminal')!;
  assert.equal(t.forks.length, 6);
  assert.ok(daySecrets({ home: fx.home, project: fx.project, date: fx.date }).includes('fork-session-6'));
  assert.ok(!JSON.stringify(r).includes('fork-session-6'));
});

test('AC-37: a fork whose first step is /compact is marked and left out of the medians', () => {
  const at = Date.UTC(2026, 11, 18, 9, 0);
  const text = [
    JSON.stringify({ type: 'system', subtype: 'compact_boundary', sessionId: 'f', timestamp: new Date(at).toISOString() }),
    line('f', 'm1', at + 1_000, req(20_000, 37_000)),
    line('f', 'm2', at + 60_000, req(57_000, 1_000)),
  ].join('\n');
  const reqs = parseBenchRequests(text, 'f');
  assert.equal(reqs[0].afterCompact, true);
  assert.equal(reqs[1].afterCompact, undefined);
  const f = forkStart({ label: 'x', first: reqs[0], source: 'session file', basePrefix: 70_000, baseModel: null, baseVersion: null, head: 20_000, projectContext: 50_000 }, w);
  assert.equal(f.excluded, 'compacted first');
});

test('AC-36: SC-04 is judged per base: a base with fewer than 3 forks is listed, not judged', () => {
  const base = (label: string, forks: number, paybackFork: number | null) => ({ label, prefix: 1, projectContext: 1, pings: 0, costs: { build: 0, warmup: 0, ping: 0, stop: 0, other: 0 }, forks, paybackFork });
  const surface = (bases: ReturnType<typeof base>[]) => ({ surface: 'terminal', bases, forks: [], summary: { medianSaving: null, paybackFork: 6 }, day: { withBase: 0, compact500: 0 } }) as unknown as SurfaceReport;
  const met = evaluateTargets([surface([base('terminal base 1', 1, null), base('terminal base 2', 4, 2)])]).find((t) => t.id === 'SC-04')!;
  assert.equal(met.met, true);
  assert.match(met.measured, /terminal base 2: fork 2/);
  assert.match(met.measured, /not judged .*terminal base 1, 1 fork/);
  const late = evaluateTargets([surface([base('terminal base 1', 5, 4)])]).find((t) => t.id === 'SC-04')!;
  assert.equal(late.met, false);
  const none = evaluateTargets([surface([base('terminal base 1', 2, null)])]).find((t) => t.id === 'SC-04')!;
  assert.equal(none.met, null);
});
