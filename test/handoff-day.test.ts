import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { BenchRequest, COMPACTION_KEEP, COMPACTION_OUTPUT, OPUS_LIST, privateLeaks, requestCost, toUsd } from '../src/benchmark.js';
import { dayMarkdown, dayReport, daySecrets } from '../src/benchmark-day.js';
import { compactComparison, HandoffPair } from '../src/benchmark-handoff.js';
import { handoffProjectKey } from '../src/handoff.js';
import { appendHandoffRecord, HandoffRecord } from '../src/records.js';

// Feature 12 FR-09: the hand-off section of the day report.

const w = OPUS_LIST.ratios;
const MIN = 60_000;

interface Fx {
  home: string;
  project: string;
  date: string;
  env: NodeJS.ProcessEnv;
  sessions: string;
}

function fixture(date = '2026-12-18'): Fx {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-handoff-day-'));
  const config = path.join(root, 'claude');
  const sessions = path.join(config, 'projects', 'p');
  fs.mkdirSync(sessions, { recursive: true });
  return { home: path.join(root, 'home'), project: path.join(root, 'acme-shop'), date, env: { CLAUDE_CONFIG_DIR: config }, sessions };
}

/** One request: its context `ctx` read from cache except `write`, and whether its reply ends the turn. */
interface Q {
  at: number;
  ctx: number;
  write?: number;
  output?: number;
  end?: boolean;
}

const asReq = (q: Q): BenchRequest => {
  const write = q.write ?? 1_000;
  return { at: q.at, input: 0, write, write1h: null, read: q.ctx - write, output: q.output ?? 200 };
};

let msg = 0;
function session(fx: Fx, id: string, qs: Q[]): BenchRequest[] {
  const lines = qs.map((q) => {
    const r = asReq(q);
    return JSON.stringify({
      type: 'assistant',
      sessionId: id,
      timestamp: new Date(q.at).toISOString(),
      version: '2.1.400',
      message: {
        id: `m-${msg++}`,
        model: 'claude-opus-5-5',
        stop_reason: q.end ? 'end_turn' : 'tool_use',
        usage: { input_tokens: r.input, cache_creation_input_tokens: r.write, cache_read_input_tokens: r.read, output_tokens: r.output },
      },
    });
  });
  fs.writeFileSync(path.join(fx.sessions, `${id}.jsonl`), lines.join('\n') + '\n');
  return qs.map(asReq);
}

function record(fx: Fx, r: Omit<HandoffRecord, 'kind' | 'project'>): void {
  appendHandoffRecord(fx.home, { ...r, project: handoffProjectKey(fx.home, fx.project) });
}

const report = (fx: Fx) => dayReport({ home: fx.home, project: fx.project, date: fx.date, env: fx.env });
const cost = (rs: BenchRequest[]) => rs.reduce((n, r) => n + requestCost(r, w), 0);
const t = (h: number, m: number, day = 18) => new Date(2026, 11, day, h, m).getTime();
/** Follow-up requests, one a minute from `from`, the last one ending its turn. */
const follow = (from: number, n: number, ctx: number): Q[] => Array.from({ length: n }, (_, i) => ({ at: from + i * MIN, ctx: ctx + i * 100, end: i === n - 1 }));

function desktopPair(fx: Fx, id: string, oldId: string, newId: string, start: number, followUps = 67): { old: BenchRequest[]; neu: BenchRequest[] } {
  const old = session(fx, oldId, [
    { at: start, ctx: 170_000, end: true },
    { at: start + 5 * MIN, ctx: 181_000 },
    { at: start + 6 * MIN, ctx: 183_000, output: 5_000, end: true },
    { at: start + 7 * MIN, ctx: 184_000, end: true },
  ]);
  record(fx, { at: new Date(start + 5 * MIN + 30_000).toISOString(), event: 'written', handoffId: id, session: oldId, model: null, surface: 'desktop' });
  const neu = session(fx, newId, [
    { at: start + 10 * MIN, ctx: 72_000, write: 2_000 },
    { at: start + 11 * MIN, ctx: 74_000, end: true },
    ...follow(start + 12 * MIN, followUps, 75_000),
  ]);
  record(fx, { at: new Date(start + 10 * MIN + 30_000).toISOString(), event: 'continued', handoffId: id, session: newId, bytes: 9_000 });
  return { old, neu };
}

const paired = (fx: Fx): HandoffPair[] => report(fx).handoffs!.pairs;

test('12 AC-43: a hand-off pair is priced from its records and session files', () => {
  const fx = fixture();
  const { old, neu } = desktopPair(fx, 'handoff-20261218-100530-aaaa', 'old-desk-1', 'new-desk-1', t(10, 0));
  const r = report(fx);
  const [p] = r.handoffs!.pairs;
  assert.equal(p.status, 'paired');
  assert.equal(p.label, 'hand-off 1');
  assert.equal(p.oldContext, 181_000);
  assert.equal(p.summaryCost, cost(old.slice(1, 3)));
  assert.equal(p.newStart, 72_000);
  assert.equal(p.newStartRead, 70_000);
  assert.equal(p.summaryBytes, 9_000);
  assert.equal(p.continueCost, cost(neu.slice(0, 2)));
  assert.equal(p.switchCost, p.summaryCost! + p.continueCost!);
  assert.equal(p.followUps, 67);
  assert.equal(p.avoided, 67 * 109_000 * w.read);
  assert.equal(p.net, p.avoided! - p.switchCost!);
  assert.equal(p.peakWithout, p.peakWith! + 109_000);
  const perRequest = 109_000 * w.read;
  assert.equal(p.payback, Math.ceil(p.switchCost! / perRequest));
  assert.ok(p.compact);
  const md = dayMarkdown(r);
  assert.match(md, /### Hand-offs/);
  assert.match(md, /avoided cost and the compact comparison are a model/);
  assert.match(md, /\| hand-off 1 \| desktop \| 181\.0K \|/);
});

test('12 AC-44: a terminal hand-off with one session ID starts again at the first smaller request', () => {
  const fx = fixture();
  const reqs = session(fx, 'term-same', [
    { at: t(9, 0), ctx: 160_000, end: true },
    { at: t(9, 5), ctx: 170_000 },
    { at: t(9, 6), ctx: 172_000, output: 5_000, end: true },
    { at: t(9, 10), ctx: 45_000 },
    { at: t(9, 11), ctx: 47_000, end: true },
    ...follow(t(9, 12), 3, 48_000),
  ]);
  record(fx, { at: new Date(t(9, 5) + 30_000).toISOString(), event: 'written', handoffId: 'handoff-20261218-090530-bbbb', session: 'term-same', model: null, surface: 'terminal' });
  record(fx, { at: new Date(t(9, 10) + 30_000).toISOString(), event: 'continued', handoffId: 'handoff-20261218-090530-bbbb', session: 'term-same', bytes: 4_000 });
  const [p] = paired(fx);
  assert.equal(p.status, 'paired');
  assert.equal(p.summaryRequests, 2, 'the summary turn ends before the 45K request');
  assert.equal(p.summaryCost, cost(reqs.slice(1, 3)));
  assert.equal(p.newStart, 45_000);
  assert.equal(p.continueCost, cost(reqs.slice(3, 5)));
  assert.equal(p.followUps, 3);
  // Every request from the hand-off on is counted once: summary turn, continue turn, follow-up.
  assert.equal(p.summaryRequests! + 2 + p.followUps!, reqs.length - 1);
});

test('12 AC-45: unpaired hand-offs are listed and kept out of the totals', () => {
  const fx = fixture();
  desktopPair(fx, 'handoff-20261218-080530-p001', 'old-p1', 'new-p1', t(8, 0), 5);
  session(fx, 'old-nc', [
    { at: t(11, 0), ctx: 150_000 },
    { at: t(11, 1), ctx: 152_000, output: 4_000, end: true },
  ]);
  record(fx, { at: new Date(t(11, 0) + 30_000).toISOString(), event: 'written', handoffId: 'handoff-20261218-110030-nc01', session: 'old-nc', model: null, surface: 'terminal' });
  record(fx, { at: new Date(t(12, 0)).toISOString(), event: 'written', handoffId: 'handoff-20261218-120000-ns01', session: null, model: null, surface: 'terminal' });
  record(fx, { at: new Date(t(13, 0)).toISOString(), event: 'continued', handoffId: 'handoff-20261205-130000-or01', session: 'whoever', bytes: 1 });
  const r = report(fx);
  const [one, two, three, four] = r.handoffs!.pairs;
  assert.equal(one.status, 'paired');
  assert.equal(two.status, 'not continued');
  assert.ok(two.summaryCost! > 0, 'its summary turn is priced');
  assert.equal(three.status, 'no session');
  assert.equal(four.status, 'no written record');
  assert.equal(r.handoffs!.totals.paired, 1);
  assert.equal(r.handoffs!.totals.summaryCost, one.summaryCost);
  assert.equal(r.handoffs!.totals.net, one.net);
  const md = dayMarkdown(r);
  assert.match(md, /not continued \(summary turn \$/);
  assert.match(md, /\| no session \|/);
  assert.match(md, /\| no written record \|/);
});

test('12 AC-46: the hand-off section holds no hand-off or session ID', () => {
  const fx = fixture();
  desktopPair(fx, 'handoff-20261218-090530-c001', 'b1c2d3e4-1111-4222-8333-944455556666', 'b1c2d3e4-1111-4222-8333-944455557777', t(9, 0), 3);
  desktopPair(fx, 'handoff-20261218-140530-c002', 'b1c2d3e4-1111-4222-8333-944455558888', 'b1c2d3e4-1111-4222-8333-944455559999', t(14, 0), 3);
  const r = report(fx);
  assert.deepEqual(r.handoffs!.pairs.map((p) => p.label), ['hand-off 1', 'hand-off 2']);
  const json = JSON.stringify(r);
  const md = dayMarkdown(r);
  const secrets = daySecrets({ home: fx.home, project: fx.project, date: fx.date });
  for (const s of ['handoff-20261218-090530-c001', 'handoff-20261218-140530-c002', 'b1c2d3e4-1111-4222-8333-944455558888']) assert.ok(secrets.includes(s));
  assert.deepEqual(privateLeaks(json, secrets), []);
  assert.deepEqual(privateLeaks(md, secrets), []);
  assert.ok(!json.includes('handoff-2026'));
});

test('12 AC-47: a day before hand-off records has no hand-off section', () => {
  const fx = fixture();
  session(fx, 'slash-only', [{ at: t(9, 0), ctx: 160_000, end: true }]);
  const r = report(fx);
  assert.equal(r.handoffs, null);
  assert.doesNotMatch(dayMarkdown(r), /Hand-offs|hand-off 1/);
});

test('12 AC-48: a hand-off continued the next day belongs to the day it was written', () => {
  const fx = fixture('2026-12-20');
  session(fx, 'late-old', [
    { at: t(23, 0, 20), ctx: 170_000 },
    { at: t(23, 1, 20), ctx: 171_000, end: true },
  ]);
  record(fx, { at: new Date(t(23, 0, 20) + 30_000).toISOString(), event: 'written', handoffId: 'handoff-20261220-230030-d001', session: 'late-old', model: null, surface: 'desktop' });
  session(fx, 'late-new', [{ at: t(8, 0, 21), ctx: 60_000 }, { at: t(8, 1, 21), ctx: 61_000, end: true }, ...follow(t(8, 2, 21), 2, 62_000)]);
  record(fx, { at: new Date(t(8, 0, 21) + 30_000).toISOString(), event: 'continued', handoffId: 'handoff-20261220-230030-d001', session: 'late-new', bytes: 10 });
  const first = report(fx);
  assert.equal(first.handoffs!.pairs.length, 1);
  assert.equal(first.handoffs!.pairs[0].status, 'paired');
  const second = report({ ...fx, date: '2026-12-21' });
  assert.equal(second.handoffs, null, 'not listed as no written record on its own day');
});

test('12 AC-49: a hand-off that never pays back', () => {
  const fx = fixture();
  desktopPair(fx, 'handoff-20261218-100530-e001', 'old-e', 'new-e', t(10, 0), 1);
  const [p] = paired(fx);
  assert.ok(p.avoided! < p.switchCost!);
  assert.equal(p.payback, null);
  assert.equal(p.net, p.avoided! - p.switchCost!);
  assert.ok(p.net! < 0);
  const md = dayMarkdown(report(fx));
  assert.match(md, /\| -\$\d+\.\d\d \| not paid back \|/);
});

test('12 AC-50: the compact comparison follows the surface', () => {
  const desk = compactComparison('desktop', 180_000, 50_000, 60_000, 0, w);
  const term = compactComparison('terminal', 180_000, 50_000, 60_000, 0, w);
  const compaction = 180_000 * w.read + COMPACTION_OUTPUT * w.output;
  // Desktop: the head (20K) and project context (30K), together the 50K prefix, and a 50K summary written again.
  assert.equal(desk.cost, compaction + (50_000 + COMPACTION_KEEP) * w.write1h);
  // Terminal: the 50K base prefix read, only the 50K summary written.
  assert.equal(term.cost, compaction + 50_000 * w.read + COMPACTION_KEEP * w.write1h);
  assert.equal(desk.context, 100_000);
  assert.equal(term.context, 100_000);
});

test('12 AC-52: a terminal hand-off continued in a new session starts at its first request', () => {
  const fx = fixture();
  const old = session(fx, 'term-old', [
    { at: t(9, 0), ctx: 160_000, end: true },
    { at: t(9, 5), ctx: 170_000 },
    { at: t(9, 6), ctx: 171_000, output: 5_000, end: true },
    { at: t(9, 30), ctx: 175_000, end: true },
  ]);
  record(fx, { at: new Date(t(9, 5) + 30_000).toISOString(), event: 'written', handoffId: 'handoff-20261218-090530-f001', session: 'term-old', model: null, surface: 'terminal' });
  const neu = session(fx, 'term-new', [{ at: t(9, 10), ctx: 60_000 }, { at: t(9, 11), ctx: 62_000, end: true }, ...follow(t(9, 12), 4, 63_000)]);
  record(fx, { at: new Date(t(9, 10) + 30_000).toISOString(), event: 'continued', handoffId: 'handoff-20261218-090530-f001', session: 'term-new', bytes: 10 });
  const [p] = paired(fx);
  assert.equal(p.newStart, 60_000);
  assert.equal(p.summaryCost, cost(old.slice(1, 3)), 'the old session after its summary turn is not counted');
  assert.equal(p.continueCost, cost(neu.slice(0, 2)));
  assert.equal(p.followUps, 4);
});

test('12 AC-51: SC-08 is judged on totals with switch cost', async () => {
  const { judgeHandoffCheck } = await import('../src/benchmark-handoff.js');
  // One output-only request priced at exactly `usd` dollars (output ratio 5, $4 per million input).
  const of = (usd: number): BenchRequest => ({ at: null, input: 0, write: 0, write1h: null, read: 0, output: Math.round((usd * 1_000_000) / 4 / w.output) });
  const msgs = (usd: number, n = 4) => Array.from({ length: n }, () => ({ requests: [of(usd / n)] }));
  const r = judgeHandoffCheck(
    [
      { arm: 'stay', switchRequests: [], messages: msgs(1.4), coldStart: false },
      { arm: 'compact', switchRequests: [of(1.1)], messages: msgs(0.4), coldStart: false },
      { arm: 'hand-off', switchRequests: [of(0.3)], messages: msgs(0.9), coldStart: false },
    ],
    w,
  );
  const total = (arm: string) => toUsd(r.arms.find((a) => a.arm === arm)!.total);
  assert.equal(total('hand-off'), 1.2);
  assert.equal(total('stay'), 1.4);
  assert.equal(total('compact'), 1.5);
  assert.equal(r.sc08, true);
  // A cold stay arm judges nothing.
  const cold = judgeHandoffCheck([{ arm: 'stay', switchRequests: [], messages: msgs(1.4), coldStart: true }], w);
  assert.equal(cold.sc08, null);
});
