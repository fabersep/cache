import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  DesktopBaseRegistry,
  DesktopSessionUsage,
  recordSessionUsage,
  startDesktopBase,
} from '../src/desktop-base.js';
import { DesktopKeepWarmWatcher } from '../src/desktop-watcher.js';
import { parseSessionRequests, SessionUsageCache } from '../src/desktop-usage.js';
import { doctor } from '../src/doctor.js';
import { appendDesktopRecord, appendRecord, readDesktopRecords, RunRecord } from '../src/records.js';
import { computeStats, formatStatsRow } from '../src/stats.js';
import { CARD_SENT_NOTE, computeSummary, resolvePeriod } from '../src/summary.js';
import { Env, setup } from './helpers.js';

const MIN = 60_000;
const DAY = 24 * 60 * MIN;

// The fixtures place events up to a few hours before now and read them back with `--today`. Run in a
// time zone where it is about noon, so local midnight is never inside a fixture's span; the CLI
// children inherit `process.env`, so they use the same zone. `Etc/GMT-N` is UTC+N.
{
  const shift = ((12 - new Date().getUTCHours() + 12) % 24) - 12;
  process.env.TZ = shift === 0 ? 'Etc/UTC' : `Etc/GMT${shift > 0 ? '-' : '+'}${Math.abs(shift)}`;
}
const FALLBACK_MODEL = 'test-model-x';
const OPUS = 'claude-opus-5-5';

function usage(first: { read: number; input?: number; write?: number } | null, extra: Partial<DesktopSessionUsage> = {}): DesktopSessionUsage {
  return {
    firstRead: first?.read ?? null,
    firstInput: first ? (first.input ?? 0) : null,
    firstWrite: first ? (first.write ?? 0) : null,
    read: first?.read ?? 0,
    write: first?.write ?? 0,
    input: first?.input ?? 0,
    output: 0,
    requests: first ? 1 : 0,
    lastRequestAt: null,
    updatedAt: new Date().toISOString(),
    ...extra,
  };
}

/** A recorded base with its Stop-hook head and skill-turn size. */
function base(
  e: Env,
  o: {
    session: string;
    at: number;
    model?: string;
    head?: { read: number; input?: number; write?: number } | null;
    skillTurnSize?: number | null;
    skillTurnFirst?: boolean | null;
    packetBytes?: number;
    transcriptPath?: string;
  },
): string {
  const res = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: o.model ?? FALLBACK_MODEL,
    sessionId: o.session,
    hostSessionId: `local_${o.session}`,
    now: o.at,
  });
  new DesktopBaseRegistry(e.home).update(res.base.id, (b) => {
    if (o.packetBytes !== undefined) b.packetBytes = o.packetBytes;
    if (o.head !== null) {
      b.sessionUsage = {
        [o.session]: usage(o.head ?? { read: 15_000, write: 34_000 }, {
          skillTurnSize: o.skillTurnSize === undefined ? 69_000 : o.skillTurnSize,
          skillTurnFirst: o.skillTurnFirst === undefined ? true : o.skillTurnFirst,
          transcriptPath: o.transcriptPath ?? null,
        }),
      };
    }
  });
  return res.base.id;
}

/** A fork's first prompt, and (when given) the Stop hook's record of its first request. */
function fork(e: Env, baseSession: string, session: string, at: number, first: { read: number; input?: number; write?: number } | null): void {
  const reg = new DesktopBaseRegistry(e.home);
  const r = reg.recordPromptActivity({ sessionId: session, prompt: `The user forked this session from local_${baseSession}`, now: at });
  assert.equal(r.kind, 'fork');
  if (first) {
    reg.update(r.baseId!, (b) => {
      b.sessionUsage = { ...(b.sessionUsage ?? {}), [session]: usage(first) };
    });
  }
}

function desktopEvent(e: Env, baseId: string, session: string, event: 'ping' | 'base-turn-end', at: number, model = FALLBACK_MODEL): void {
  appendDesktopRecord(e.home, { at: new Date(at).toISOString(), event, project: e.project, model, baseId, session });
}

function run(e: Env, at: number, o: { project?: string; model?: string; read?: number } = {}): void {
  const read = o.read ?? 40_000;
  const rec: RunRecord = {
    at: new Date(at).toISOString(),
    kind: 'run',
    project: o.project ?? e.project,
    profile: 'read-only',
    mode: 'fixed',
    engine: 'claude',
    engineVersion: '2.1.332',
    model: o.model ?? FALLBACK_MODEL,
    tools: 'Read',
    key: 'k1',
    fromSession: 'warm-1',
    session: `run-${at}-${Math.random()}`,
    base: 'with-base',
    first: { input: 10, cacheWrite: 700, cacheRead: read, output: 0 },
    total: { input: 10, cacheWrite: 700, cacheRead: read, output: 50 },
    refPrefix: read,
    readShare: 0.98,
    ownTokens: 710,
    cacheMiss: false,
    outcome: 'ok',
  };
  appendRecord(e.home, rec);
}

function reqLine(session: string, id: string, at: number, u: { read?: number; write?: number; input?: number; output?: number }): string {
  return JSON.stringify({
    type: 'assistant',
    sessionId: session,
    timestamp: new Date(at).toISOString(),
    message: {
      id,
      content: [{ type: 'text', text: 'REPLY TEXT SHOULD NOT BE KEPT' }],
      usage: { input_tokens: u.input ?? 0, cache_creation_input_tokens: u.write ?? 0, cache_read_input_tokens: u.read ?? 0, output_tokens: u.output ?? 0 },
    },
  });
}

/** Write a session file where Claude Code keeps it (`$CLAUDE_CONFIG_DIR/projects/<folder>/<id>.jsonl`). */
function sessionFile(e: Env, session: string, lines: string[]): string {
  const dir = path.join(e.env.CLAUDE_CONFIG_DIR, 'projects', 'proj');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${session}.jsonl`);
  fs.writeFileSync(file, lines.join('\n') + '\n');
  return file;
}

function today(now = Date.now()) {
  return resolvePeriod({ today: true }, now);
}

/** Today's base with two forks that read the packet, one ping matched to its wake, and three terminal runs. */
function dayOne(e: Env, model = FALLBACK_MODEL): { baseId: string; now: number } {
  const now = Date.now();
  const t0 = Math.max(today(now).from!, now - 3 * 60 * MIN);
  const baseFile = sessionFile(e, 'base-a', [
    reqLine('base-a', 'p1', t0 + 61 * MIN, { read: 50_000, input: 1_000 }),
    reqLine('base-a', 'p2', t0 + 61 * MIN + 5_000, { read: 0 }),
  ]);
  const baseId = base(e, { session: 'base-a', at: t0, model, transcriptPath: baseFile });
  fork(e, 'base-a', 'fork-a1', t0 + 10 * MIN, { read: 35_000, write: 500 });
  fork(e, 'base-a', 'fork-a2', t0 + 20 * MIN, { read: 36_000, write: 500 });
  desktopEvent(e, baseId, 'base-a', 'ping', t0 + 60 * MIN, model);
  desktopEvent(e, baseId, 'base-a', 'base-turn-end', t0 + 62 * MIN, model);
  for (let i = 0; i < 3; i++) run(e, t0 + (30 + i) * MIN, { model });
  return { baseId, now };
}

// ---- Group A: summary ----

test('07 AC-01: today\'s summary starts with one total block', () => {
  const e = setup();
  dayOne(e);
  const r = e.cli(['stats', '--today']);
  assert.equal(r.code, 0, r.stderr);
  const total = r.stdout.split('\n\n')[0];
  assert.match(total, /^Today, all projects/);
  assert.match(total, /1 base, 2 forks, 1 ping/);
  assert.match(total, /3 terminal runs/);
  assert.match(total, /paid: +\S+ input-token equivalents/);
  assert.match(total, /saved: /);
});

test('07 AC-02: the week covers the last seven local days', () => {
  const e = setup();
  const now = Date.now();
  run(e, now - MIN);
  run(e, resolvePeriod({ week: true }, now).from! + MIN);
  run(e, now - 8 * DAY);
  const s = computeSummary(e.home, resolvePeriod({ week: true }, now));
  assert.equal(s.totals.terminal.runs, 2);
});

test('07 AC-03: one block per project under the total, desktop as its own route', () => {
  const e = setup();
  const now = Date.now();
  base(e, { session: 'base-b', at: now - 10 * MIN });
  run(e, now - 5 * MIN, { project: '/tmp/project-b' });
  const r = e.cli(['stats', '--week']);
  assert.equal(r.code, 0, r.stderr);
  const blocks = r.stdout.trim().split('\n\n');
  assert.match(blocks[0], /^Last 7 days/);
  assert.ok(blocks.some((b) => b.startsWith(`${e.project}  (claude, desktop route)`)), r.stdout);
  assert.ok(blocks.some((b) => b.startsWith('/tmp/project-b  (claude, fixed mode')), r.stdout);
});

test('07 AC-04: no activity in the period', () => {
  const e = setup();
  run(e, Date.now() - 3 * DAY);
  const r = e.cli(['stats', '--today']);
  assert.equal(r.code, 0);
  assert.equal(r.stdout.trim(), 'no activity in this period');
});

test('07 AC-05: JSON summary', () => {
  const e = setup();
  dayOne(e);
  const r = e.cli(['stats', '--week', '--json']);
  assert.equal(r.code, 0, r.stderr);
  const j = JSON.parse(r.stdout) as Record<string, unknown>;
  for (const k of ['period', 'totals', 'projects', 'unknown']) assert.ok(k in j, k);
  assert.equal(typeof (j.unknown as { total: number }).total, 'number');
});

test('07 AC-06: conflicting period flags', () => {
  const e = setup();
  run(e, Date.now());
  const r = e.cli(['stats', '--today', '--week']);
  assert.equal(r.code, 2);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /--today/);
  assert.match(r.stderr, /--week/);
});

test('07 AC-07 and AC-25: plain stats keeps its terminal block and saving, and adds the desktop route', () => {
  const e = setup();
  dayOne(e);
  const rows = computeStats(e.home);
  const r = e.cli(['stats']);
  assert.equal(r.code, 0, r.stderr);
  assert.ok(r.stdout.includes(formatStatsRow(rows[0])), 'the terminal block reads as before');
  assert.match(r.stdout, /\(claude, desktop route\)/);
  // The terminal saving is feature 01's, unchanged by the desktop route.
  assert.equal(rows[0].savedEquivalents, Math.round(3 * 40_000 * 0.9 - 0));
});

// ---- Group B: desktop activity history ----

test('07 AC-08: a desktop base start is recorded', () => {
  const e = setup();
  const at = Date.parse('2026-12-12T09:00:00.000Z');
  const id = base(e, { session: 'sess-8', at });
  const recs = readDesktopRecords(e.home).filter((r) => r.event === 'base-recorded');
  assert.equal(recs.length, 1);
  assert.deepEqual(
    { at: recs[0].at, project: recs[0].project, model: recs[0].model, baseId: recs[0].baseId, session: recs[0].session },
    { at: new Date(at).toISOString(), project: e.project, model: FALLBACK_MODEL, baseId: id, session: 'sess-8' },
  );
});

test('07 AC-09: a fork\'s first prompt is recorded with its base', () => {
  const e = setup();
  const id = base(e, { session: 'sess-9', at: Date.now() });
  fork(e, 'sess-9', 'fork-9', Date.now(), null);
  // A later prompt of the same fork adds no line.
  new DesktopBaseRegistry(e.home).recordPromptActivity({ sessionId: 'fork-9', prompt: 'next' });
  const recs = readDesktopRecords(e.home).filter((r) => r.event === 'fork-first-prompt');
  assert.equal(recs.length, 1);
  assert.equal(recs[0].session, 'fork-9');
  assert.equal(recs[0].fromBase, id);
});

test('07 AC-10: a ping attempt and the stop at the end time are recorded', () => {
  const e = setup();
  let clock = Date.parse('2026-12-11T14:00:00.000Z');
  const id = base(e, { session: 'sess-10', at: clock });
  const watcher = new DesktopKeepWarmWatcher({
    home: e.home,
    baseId: id,
    until: '2026-12-11T15:30:00.000Z',
    sessionId: 'sess-10',
    now: () => clock,
    platform: 'linux',
  });
  assert.deepEqual(watcher.step(), { action: 'wait' });
  clock = Date.parse('2026-12-11T14:50:00.000Z');
  assert.equal((watcher.step() as { reason?: string }).reason, 'ping');
  clock = Date.parse('2026-12-11T15:30:00.000Z');
  assert.equal((watcher.step() as { reason?: string }).reason, 'stop');
  const recs = readDesktopRecords(e.home);
  assert.equal(recs.filter((r) => r.event === 'ping').length, 1);
  const stops = recs.filter((r) => r.event === 'keep-warm-stop');
  assert.equal(stops.length, 1);
  assert.equal(stops[0].reason, 'end-time');
});

test('07 AC-11: a failed record append does not fail the desktop command', () => {
  const e = setup();
  fs.mkdirSync(e.home, { recursive: true });
  fs.writeFileSync(path.join(e.home, 'records'), 'not a folder');
  const r = e.cli(['desktop-base', '--project', e.project, '--model', OPUS], { CLAUDE_CODE_SESSION_ID: 'sess-11' });
  assert.equal(r.code, 0, r.stderr);
  assert.ok(r.stdout.trim().split('\n').length >= 1);
  assert.ok(r.stdout.split('\n').every((l) => !l || l.endsWith('.md')), r.stdout);
  assert.match(r.stderr, /warning: could not write the desktop record/);
});

test('07 AC-12: listed bases are backfilled once', () => {
  const e = setup();
  base(e, { session: 'old-1', at: Date.now() - DAY });
  fork(e, 'old-1', 'old-f1', Date.now() - DAY, null);
  fork(e, 'old-1', 'old-f2', Date.now() - DAY, null);
  // An upgrade from a version that kept no desktop records.
  fs.rmSync(path.join(e.home, 'records'), { recursive: true, force: true });
  assert.equal(e.cli(['stats']).code, 0);
  const after1 = readDesktopRecords(e.home);
  assert.equal(after1.filter((r) => r.event === 'base-recorded' && r.backfilled).length, 1);
  assert.equal(after1.filter((r) => r.event === 'fork-first-prompt' && r.backfilled).length, 2);
  assert.equal(e.cli(['stats']).code, 0);
  assert.equal(readDesktopRecords(e.home).length, after1.length);
});

// ---- Group C: usage from session files ----

test('07 AC-13: a fork\'s usage is its first own request, never a copied one', () => {
  const e = setup();
  const now = Date.now();
  const t0 = now - 60 * MIN;
  base(e, { session: 'base-13', at: t0 });
  fork(e, 'base-13', 'fork-13', t0, null);
  fork(e, 'base-13', 'fork-13b', t0, null);
  sessionFile(e, 'fork-13', [
    reqLine('base-13', 'c1', t0 - MIN, { read: 1 }),
    reqLine('base-13', 'c2', t0 + 5 * MIN, { read: 2, write: 7 }), // copied, later than the fork's recorded time
    reqLine('fork-13', 'o1', t0 + 10 * MIN, { read: 30_000, write: 10_000 }),
    reqLine('fork-13', 'o2', t0 + 11 * MIN, { read: 40_000 }),
  ]);
  sessionFile(e, 'fork-13b', [reqLine('base-13', 'c1', t0 - MIN, { read: 1 })]);
  const s = computeSummary(e.home, today(now));
  assert.equal(s.totals.desktop.forks, 2);
  assert.equal(s.totals.desktop.forksKnown, 1);
  assert.equal(s.totals.desktop.meanForkReadShare, 0.75);
  assert.equal(s.unknown.forks, 1);
});

test('07 AC-14: a repeated request counts once', () => {
  const l = reqLine('s', 'm1', Date.now(), { read: 100, write: 10 });
  const reqs = parseSessionRequests([l, l, l].join('\n'), 's');
  assert.equal(reqs.length, 1);
  assert.equal(reqs[0].read, 100);
});

test('07 AC-15: a ping\'s cost is its wake\'s requests; an unmatched ping is unknown', () => {
  const e = setup();
  const { baseId, now } = dayOne(e);
  const s = computeSummary(e.home, today(now));
  const d = s.projects[0].desktop!;
  // Two requests: 1,000 input + 50,000 read × 0.1, then an empty one.
  assert.equal(d.pingCost, 6_000);
  assert.equal(d.pingsKnown, 1);
  // A second ping with no turn end yet cannot be matched.
  desktopEvent(e, baseId, 'base-a', 'ping', now - 1_000);
  const s2 = computeSummary(e.home, today(now));
  assert.equal(s2.projects[0].desktop!.pingsUnknown, 1);
  const r = e.cli(['stats', '--today']);
  assert.match(r.stdout, /could not be matched to the session file: the net saving leaves them out/);
});

test('07 AC-16: the packet size is measured from the base', () => {
  const e = setup();
  const now = Date.now();
  base(e, { session: 'b16', at: now - MIN, head: { read: 15_000, write: 34_000 }, skillTurnSize: 70_000 });
  const s = computeSummary(e.home, today(now));
  assert.deepEqual(s.packets, [{ tokens: 21_000, estimated: false }]);
});

test('07 AC-17: unchanged session files are not read again', () => {
  const e = setup();
  const now = Date.now();
  base(e, { session: 'b17', at: now - 30 * MIN });
  fork(e, 'b17', 'f17', now - 20 * MIN, null);
  const file = sessionFile(e, 'f17', [reqLine('f17', 'o1', now - 20 * MIN, { read: 40_000, write: 1_000 })]);
  const first = computeSummary(e.home, today(now));
  fs.chmodSync(file, 0o000);
  try {
    const cache = new SessionUsageCache(e.home);
    assert.ok(cache.requests('f17', null));
    assert.equal(cache.filesRead, 0);
    const second = computeSummary(e.home, today(now));
    assert.deepEqual(second.totals, first.totals);
  } finally {
    fs.chmodSync(file, 0o644);
  }
});

test('07 AC-18: a missing session file counts as unknown', () => {
  const e = setup();
  const now = Date.now();
  base(e, { session: 'b18', at: now - 30 * MIN });
  fork(e, 'b18', 'f18', now - 20 * MIN, null);
  const r = e.cli(['stats', '--today', '--json']);
  assert.equal(r.code, 0, r.stderr);
  const s = JSON.parse(r.stdout);
  assert.equal(s.totals.desktop.forks, 1);
  assert.equal(s.unknown.forks, 1);
  assert.equal(s.unknown.total, 1);
  assert.equal(s.totals.desktop.meanForkReadShare, null);
  assert.equal(s.projects[0].desktop.grossSaving, 0);
});

test('07 AC-19: the packet size is estimated from bytes when it cannot be measured', () => {
  const e = setup();
  const now = Date.now();
  base(e, { session: 'b19', at: now - 30 * MIN, skillTurnSize: null, packetBytes: 24_000 });
  fork(e, 'b19', 'f19', now - 20 * MIN, { read: 40_000 });
  const s = computeSummary(e.home, today(now));
  assert.deepEqual(s.packets, [{ tokens: 6_000, estimated: true }]);
  assert.equal(s.totals.estimated, true);
  const out = e.cli(['stats', '--today']).stdout;
  assert.match(out, /6000 tokens \(estimated\)/);
  assert.match(out, /\(estimated\)$/m);
});

test('07 AC-20: doctor says when desktop usage could not be read', () => {
  const e = setup();
  base(e, { session: 'b20', at: Date.now() - DAY, head: null });
  fork(e, 'b20', 'f20', Date.now() - DAY, null);
  const d = doctor(e.home);
  assert.equal(d.desktopUsage.sessions, 2);
  assert.equal(d.desktopUsage.readable, 0);
  assert.match(d.desktopUsage.message ?? '', /desktop usage could not be read/);
  assert.match(d.desktopUsage.message ?? '', /Claude Code \d+\.\d+\.\d+/);
});

test('07 AC-21: no message content is read into or kept under the cache home', () => {
  const e = setup();
  const now = Date.now();
  base(e, { session: 'b21', at: now - 30 * MIN });
  fork(e, 'b21', 'f21', now - 20 * MIN, null);
  sessionFile(e, 'f21', [
    JSON.stringify({ type: 'user', sessionId: 'f21', message: { content: 'SECRET PROMPT TEXT' } }),
    reqLine('f21', 'o1', now - 20 * MIN, { read: 40_000 }),
    JSON.stringify({ type: 'user', sessionId: 'f21', message: { content: [{ type: 'tool_result', content: 'TOOL OUTPUT TEXT' }] } }),
  ]);
  assert.equal(e.cli(['stats', '--today']).code, 0);
  const files: string[] = [];
  const walk = (d: string) => {
    for (const n of fs.readdirSync(d)) {
      const p = path.join(d, n);
      if (fs.statSync(p).isDirectory()) walk(p);
      else files.push(p);
    }
  };
  walk(e.home);
  assert.ok(fs.existsSync(path.join(e.home, 'desktop-usage-cache.json')));
  for (const f of files) {
    const text = fs.readFileSync(f, 'utf8');
    for (const s of ['SECRET PROMPT TEXT', 'TOOL OUTPUT TEXT', 'REPLY TEXT SHOULD NOT BE KEPT']) assert.ok(!text.includes(s), `${f} holds "${s}"`);
  }
});

// ---- Group D: saving and price ----

test('07 AC-22 and AC-24: the desktop saving is net of the base and pings, and shows not paid back yet', () => {
  const e = setup();
  const { now } = dayOne(e);
  const d = computeSummary(e.home, today(now)).projects[0].desktop!;
  assert.equal(d.grossSaving, 2 * 20_000 * 0.9);
  assert.equal(d.packetLoadCost, 20_000 * 2);
  assert.equal(d.pingCost, 6_000);
  assert.equal(d.netSaving, -10_000);
  assert.equal(d.notPaidBack, true);
  const r = e.cli(['stats', '--today']);
  assert.match(r.stdout, /not paid back yet: 2 forks, 1 ping/);
  assert.doesNotMatch(r.stdout, /saved: +-|at least -/);
});

test('07 AC-23: a fork that read less than the packet, a cache miss, and an unknown head', () => {
  const e = setup();
  const now = Date.now();
  base(e, { session: 'b23', at: now - 30 * MIN });
  fork(e, 'b23', 'f23a', now - 20 * MIN, { read: 27_000 });
  fork(e, 'b23', 'f23b', now - 19 * MIN, { read: 15_000 });
  base(e, { session: 'b23x', at: now - 30 * MIN, head: null });
  fork(e, 'b23x', 'f23c', now - 18 * MIN, { read: 40_000 });
  const d = computeSummary(e.home, today(now)).projects[0].desktop!;
  assert.equal(d.grossSaving, (27_000 - 15_000) * 0.9);
  assert.equal(d.forksSavingUnknown, 1);
});

test('07 AC-26: dollars at list price with the table date', () => {
  const e = setup();
  dayOne(e, OPUS);
  const r = e.cli(['stats', '--week']);
  assert.equal(r.code, 0, r.stderr);
  const dollars = r.stdout.split('\n').filter((l) => l.includes('$'));
  assert.ok(dollars.length > 0, r.stdout);
  for (const l of dollars) assert.match(l, /at list price \(2026-12-11\)/);
  assert.match(r.stdout, /list price is a comparison, not a bill/);
});

test('07 AC-27: a model not in the price table gets no dollars', () => {
  const e = setup();
  dayOne(e, FALLBACK_MODEL);
  const r = e.cli(['stats', '--week']);
  assert.doesNotMatch(r.stdout.split('\n\n')[0], /\$/);
  assert.match(r.stdout, /input-token equivalents/);
});

// ---- Group E: card ----

function cardJson(stdout: string): Record<string, unknown> {
  const json = stdout.trim().split('\n').filter((l) => l.startsWith('{'));
  assert.equal(json.length, 1, stdout);
  return JSON.parse(json[0]) as Record<string, unknown>;
}

test('07 AC-28 and AC-31: the card prints text, one JSON line, and says nothing was sent', () => {
  const e = setup();
  dayOne(e, OPUS);
  const r = e.cli(['stats', '--card']);
  assert.equal(r.code, 0, r.stderr);
  const lines = r.stdout.trim().split('\n');
  assert.ok(lines.length >= 4);
  const c = cardJson(r.stdout);
  assert.equal(c.cardVersion, 2);
  assert.equal(c.periodDays, 7);
  assert.equal(c.forks, 2);
  assert.equal(lines[lines.length - 1], CARD_SENT_NOTE);
});

test('07 AC-29: the card holds no identifying data', () => {
  const e = setup();
  const { baseId } = dayOne(e, OPUS);
  const r = e.cli(['stats', '--card']);
  assert.equal(r.code, 0, r.stderr);
  const today = new Date();
  const iso = today.toISOString().slice(0, 10);
  const local = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  // The test project's folder is literally named "project", a word the card uses; no card value may be it.
  const values = JSON.stringify(Object.values(cardJson(r.stdout)));
  assert.ok(!values.includes(`"${path.basename(e.project)}"`));
  for (const s of [e.project, e.root, baseId, 'base-a', 'fork-a1', iso, local, '@']) {
    if (s && s.length > 2) assert.ok(!r.stdout.includes(s), `card holds "${s}"`);
  }
  // Host and user names are matched as whole words: a CI user named "runner" is not the word "runners".
  for (const s of [os.hostname(), os.userInfo().username]) {
    const word = new RegExp(`(^|[^A-Za-z0-9_.-])${s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^A-Za-z0-9_-]|$)`);
    if (s && s.length > 2) assert.doesNotMatch(r.stdout, word, `card holds "${s}"`);
  }
  assert.doesNotMatch(r.stdout, /\d{2}:\d{2}/);
});

test('07 AC-30: the card is refused on a hygiene finding', () => {
  const e = setup();
  run(e, Date.now(), { model: '/Users/someone/models/x' });
  const r = e.cli(['stats', '--card']);
  assert.notEqual(r.code, 0);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /field "models"/);
});

test('07 AC-32: a card with no activity', () => {
  const e = setup();
  const r = e.cli(['stats', '--card']);
  assert.equal(r.code, 0);
  assert.equal(r.stdout.trim(), 'nothing to share yet: no activity in this period');
});

test('07 AC-33: the README explains stats and the card', () => {
  // The README keeps the short version; the details live in the user guide it links to.
  const root = path.resolve(import.meta.dirname, '..', '..');
  const readme = ['README.md', 'docs/guide.md'].map((f) => fs.readFileSync(path.join(root, f), 'utf8')).join('\n');
  assert.match(readme, /faber-cache stats --today/);
  assert.match(readme, /faber-cache stats --week/);
  assert.match(readme, /faber-cache stats --card/);
  assert.match(readme, /only by copying it/i);
});

test('07 AC-34: card JSON is stable within a format version', () => {
  const a = setup();
  dayOne(a, OPUS);
  const ca = cardJson(a.cli(['stats', '--card']).stdout);
  const b = setup();
  run(b, Date.now());
  const cb = cardJson(b.cli(['stats', '--card']).stdout);
  const shape = (c: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(c).map(([k, v]) => [k, v === null ? 'nullable' : Array.isArray(v) ? 'array' : typeof v]));
  assert.deepEqual(Object.keys(ca), Object.keys(cb));
  for (const [k, t] of Object.entries(shape(ca))) {
    const u = shape(cb)[k];
    assert.ok(t === u || t === 'nullable' || u === 'nullable', `${k}: ${t} vs ${u}`);
  }
});

test('07 AC-35: a base refreshed in a session with earlier work uses the byte estimate', () => {
  const e = setup();
  const now = Date.now();
  base(e, {
    session: 'b35',
    at: now - 30 * MIN,
    head: { read: 15_000, write: 65_000 },
    skillTurnSize: 104_000,
    skillTurnFirst: false,
    packetBytes: 24_000,
  });
  const s = computeSummary(e.home, today(now));
  assert.deepEqual(s.packets, [{ tokens: 6_000, estimated: true }]);
});

test('07: the Stop hook of a base records a base turn end', () => {
  const e = setup();
  base(e, { session: 'b-te', at: Date.now() - MIN });
  const file = sessionFile(e, 'b-te', [reqLine('b-te', 'x1', Date.now(), { read: 1 })]);
  recordSessionUsage(e.home, { sessionId: 'b-te', transcriptPath: file });
  assert.equal(readDesktopRecords(e.home).filter((r) => r.event === 'base-turn-end').length, 1);
});

// ---- Group F: start saving against fresh sessions ----

/** A base on Opus opened for 100,000 equivalents (50,000 written for one hour), and two forks. */
function startDay(e: Env): number {
  const now = Date.now();
  const t0 = Math.max(today(now).from!, now - 60 * MIN);
  const file = sessionFile(e, 'b36', [reqLine('b36', 'o1', t0 + 1_000, { write: 50_000 })]);
  const baseId = base(e, { session: 'b36', at: t0, model: OPUS, transcriptPath: file });
  desktopEvent(e, baseId, 'b36', 'base-turn-end', t0 + 2_000, OPUS);
  fork(e, 'b36', 'f36a', t0 + 10 * MIN, { read: 65_000, write: 3_000, input: 2 });
  fork(e, 'b36', 'f36b', t0 + 20 * MIN, { read: 65_000, write: 3_000, input: 2 });
  return now;
}

test('07 AC-36: desktop start saving against fresh sessions', () => {
  const e = setup();
  const now = startDay(e);
  const s = computeSummary(e.home, today(now));
  const st = s.projects[0].desktop!.start;
  assert.equal(st.withBase, 100_000 + 2 * (65_000 * 0.05 + 3_000 * 2 + 2));
  assert.equal(st.fresh, 2 * (20_000 * 0.05 + 48_000 * 2 + 2));
  assert.equal(st.saving, 75_500);
  assert.equal(st.share, 0.389);
  assert.equal(st.notPaidBack, false);
  assert.equal(s.totals.desktop.start.saving, 75_500);
  const r = e.cli(['stats', '--today']);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /118504|119K input-token equivalents with the base instead of 194K as fresh sessions, 39% less/);
});

test('07 AC-37: an unknown fork or base opening cost in the start saving', () => {
  const e = setup();
  const now = Date.now();
  // No session file: the opening is the first request (49,000) plus the packet (20,000) written for one hour.
  base(e, { session: 'b37', at: now - 30 * MIN, model: OPUS });
  fork(e, 'b37', 'f37a', now - 20 * MIN, { read: 65_000, write: 3_000, input: 2 });
  fork(e, 'b37', 'f37b', now - 19 * MIN, null);
  // A base with neither a session file nor a hook record: its fork is left out of both sides.
  base(e, { session: 'b37x', at: now - 30 * MIN, model: OPUS, head: null });
  fork(e, 'b37x', 'f37c', now - 18 * MIN, { read: 65_000, write: 3_000, input: 2 });
  const s = computeSummary(e.home, today(now));
  const d = s.projects[0].desktop!;
  assert.equal(d.start.estimated, true);
  assert.equal(d.start.withBase, (49_000 + 20_000) * 2 + (65_000 * 0.05 + 3_000 * 2 + 2));
  assert.equal(d.start.fresh, 20_000 * 0.05 + 48_000 * 2 + 2);
  assert.equal(d.forksUnknown, 1);
  assert.equal(d.start.forksUnknown, 1);
  assert.equal(d.start.basesUnknown, 1);
  assert.ok(s.unknown.starts >= 2);
  const r = e.cli(['stats', '--today']);
  assert.match(r.stdout, /starts: .*\(estimated\)/);
  assert.match(r.stdout, /1 fork of a base whose opening cost is unknown: left out of the start saving/);
});

test('07 AC-36: a base refreshed in the same session counts only its own opening', () => {
  const e = setup();
  const now = Date.now();
  const t0 = now - 50 * MIN;
  const file = sessionFile(e, 'b36r', [
    reqLine('b36r', 'o1', t0 + 1_000, { write: 50_000 }),
    reqLine('b36r', 'p1', t0 + 30 * MIN + 1_000, { read: 70_000 }),
    reqLine('b36r', 'o2', t0 + 40 * MIN + 1_000, { write: 10_000 }),
  ]);
  const first = base(e, { session: 'b36r', at: t0, model: OPUS, transcriptPath: file });
  desktopEvent(e, first, 'b36r', 'base-turn-end', t0 + 2_000, OPUS);
  desktopEvent(e, first, 'b36r', 'ping', t0 + 30 * MIN, OPUS);
  desktopEvent(e, first, 'b36r', 'base-turn-end', t0 + 30 * MIN + 2_000, OPUS);
  // The skill runs again in the same session: a new base ID on the same session.
  const second = base(e, { session: 'b36r', at: t0 + 40 * MIN, model: OPUS, transcriptPath: file });
  assert.notEqual(second, first);
  desktopEvent(e, second, 'b36r', 'base-turn-end', t0 + 40 * MIN + 2_000, OPUS);
  const s = computeSummary(e.home, resolvePeriod({ week: true }, now));
  const st = s.projects[0].desktop!.start;
  // First opening 100,000, the ping 3,500, the second opening only its own request (20,000).
  assert.equal(st.withBase, 100_000 + 70_000 * 0.05 + 20_000);
  assert.equal(st.basesUnknown, 0);
});

test('07 AC-38: the floor is shown under the start saving', () => {
  const e = setup();
  startDay(e);
  const r = e.cli(['stats', '--week']);
  assert.equal(r.code, 0, r.stderr);
  const lines = r.stdout.split('\n');
  const i = lines.findIndex((l) => /^ {2}starts: {2}cost .* with the base, .* as fresh sessions: 76K saved, 39% less/.test(l));
  assert.ok(i >= 0, r.stdout);
  assert.match(lines[i + 1], /^ {2}floor: {3}at least .* counting only the packet, net of the base and pings/);
  assert.doesNotMatch(r.stdout, /not paid back yet/);
});

test('07 AC-39: card format 2 carries the start fields', () => {
  const e = setup();
  startDay(e);
  const r = e.cli(['stats', '--card']);
  assert.equal(r.code, 0, r.stderr);
  const c = cardJson(r.stdout);
  assert.equal(c.cardVersion, 2);
  assert.equal(c.startWithBaseKEquivalents, 119);
  assert.equal(c.startFreshKEquivalents, 194);
  assert.equal(c.startSavedShare, 0.389);
  assert.match(r.stdout, /desktop starts: ~119K with the base instead of ~194K as fresh sessions, 39% less/);
});

test('07 AC-44 to AC-46: count opens even without usage and distinguish measured savings', () => {
  const e = setup();
  const args = ['open', '--project', e.project, '--keep-warm', 'off'];
  assert.equal(e.cli(args, { FAKE_OPEN_TELEMETRY: '1' }).code, 0);
  assert.equal(e.cli(args).code, 0);
  const summary = e.cli(['stats', '--today']);
  assert.equal(summary.code, 0, summary.stderr);
  assert.match(summary.stdout, /2 opens/);
  assert.match(summary.stdout, /not measured for interactive opens/i);
  assert.doesNotMatch(summary.stdout, /no fork or run/);
  const card = e.cli(['stats', '--card']);
  assert.equal(card.code, 0, card.stderr);
  assert.match(card.stdout, /2 completed interactive opens \(savings not measured\)/);
  assert.doesNotMatch(card.stdout, /nothing saved yet|\$0\.00 saved/);
  const json = cardJson(card.stdout);
  assert.equal(json.cardVersion, 2);
  assert.equal(json.terminalRuns, 0);
  assert.ok(!('opens' in json));
  run(e, Date.now());
  const mixed = e.cli(['stats', '--today']);
  assert.match(mixed.stdout, /saved: +at least/);
  assert.match(mixed.stdout, /Savings exclude interactive opens/);
});
