// Feature 11 FR-01.8 / AC-89: a terminal fork that dies without cleanup still gets its open record.
import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { appendRecord, readRecords, RunRecord } from '../src/records.js';
import { computeStats } from '../src/stats.js';
import { LiveTerminalFork, listLiveForks, recoveredOpenRecord, sweepDeadLiveForks, writeLiveFork } from '../src/terminal-live.js';
import { setup } from './helpers.js';

const T0 = Date.parse('2026-12-15T16:05:53.000Z');

function entry(project: string, over: Partial<LiveTerminalFork>): LiveTerminalFork {
  return {
    forkId: 'f1',
    pid: 999_999,
    pidStart: null,
    launchAt: new Date(T0).toISOString(),
    project,
    profile: 'interactive',
    engine: 'claude',
    model: 'opus',
    key: 'k1',
    baseSession: 'base-1',
    baseBuiltAt: new Date(T0 - 3_600_000).toISOString(),
    sessionId: null,
    first: null,
    lastRequestAt: null,
    ...over,
  };
}

const dead = () => false;

test('11 AC-89: a dead fork with a first request gets one open record with that usage', () => {
  const e = setup();
  const first = { input: 2, cacheWrite: 5_131, cacheRead: 40_788, output: 132 };
  writeLiveFork(
    e.home,
    entry(e.project, {
      forkId: 'with-first',
      sessionId: 'sess-1',
      first,
      engineVersion: '2.1.347',
      packetHash: 'p1',
      tools: 'all',
      keyParts: { route: 'terminal-base' },
    }),
  );
  assert.equal(sweepDeadLiveForks(e.home, dead), 1);
  assert.equal(listLiveForks(e.home).length, 0, 'live entry removed');
  const opens = readRecords(e.home).filter((r) => r.kind === 'open');
  assert.equal(opens.length, 1);
  const r = opens[0];
  assert.equal(r.forkId, 'with-first');
  assert.equal(r.recovered, true);
  assert.equal(r.at, new Date(T0).toISOString(), 'dated at the fork launch');
  assert.equal(r.mode, 'terminal-base');
  assert.equal(r.route, 'terminal-base');
  assert.equal(r.fromSession, 'base-1');
  assert.equal(r.session, 'sess-1');
  assert.deepEqual(r.first, first);
  assert.equal(r.total, null);
  assert.equal(r.engineVersion, '2.1.347');
  assert.equal(r.packetHash, 'p1');
  assert.deepEqual(r.keyParts, { route: 'terminal-base' });
  assert.equal(r.outcome, 'ok');

  const row = computeStats(e.home, { project: e.project, checkAlive: dead }).find((x) => x.mode === 'terminal-base');
  assert.ok(row, 'stats show the recovered fork');
  assert.equal(row.opens, 1);
  assert.equal(row.activeOpens, 0);
});

test('11 AC-89: a dead fork that never sent a request gets an open record with no first usage', () => {
  const e = setup();
  // An entry written before live entries kept record fields: the base's own fields fill them in.
  fs.writeFileSync(
    path.join(e.home, 'terminal-bases.json'),
    JSON.stringify({ bases: [{ session: 'base-1', engineVersion: '2.1.340', packetHash: 'from-base' }], watchers: {} }),
  );
  writeLiveFork(e.home, entry(e.project, { forkId: 'no-request' }));
  assert.equal(sweepDeadLiveForks(e.home, dead), 1);
  const [r] = readRecords(e.home).filter((x) => x.kind === 'open');
  assert.equal(r.forkId, 'no-request');
  assert.equal(r.first, null);
  assert.equal(r.session, null);
  assert.equal(r.engineVersion, '2.1.340');
  assert.equal(r.packetHash, 'from-base');
  assert.equal(r.tools, 'all');
});

test('11 AC-89: sweeping twice, or a fork that already wrote its record, writes no duplicate; a live fork is untouched', () => {
  const e = setup();
  writeLiveFork(e.home, entry(e.project, { forkId: 'dead-a' }));
  writeLiveFork(e.home, entry(e.project, { forkId: 'written', pid: 1234 }));
  writeLiveFork(e.home, entry(e.project, { forkId: 'alive', pid: 4242 }));
  const done: RunRecord = { ...recoveredOpenRecord(e.home, entry(e.project, { forkId: 'written' })), recovered: undefined };
  appendRecord(e.home, done);
  const check = (pid: number) => pid === 4242;

  assert.equal(sweepDeadLiveForks(e.home, check), 2);
  assert.equal(sweepDeadLiveForks(e.home, check), 0, 'second sweep finds nothing');
  const opens = readRecords(e.home).filter((r) => r.kind === 'open');
  assert.deepEqual(opens.map((r) => r.forkId).sort(), ['dead-a', 'written'], 'one record per fork');
  assert.deepEqual(listLiveForks(e.home).map((x) => x.forkId), ['alive'], 'the live fork keeps its entry');
});

test('11 AC-89: faber-cache stats sweeps dead live entries and counts the recovered open', () => {
  const e = setup();
  writeLiveFork(
    e.home,
    entry(e.project, {
      forkId: 'cli-dead',
      pid: 999_999,
      engineVersion: '2.1.347',
      packetHash: 'p1',
      tools: 'all',
    }),
  );
  const res = e.cli(['stats', '--project', e.project, '--json']);
  assert.equal(res.code, 0, res.stderr);
  assert.equal(listLiveForks(e.home).length, 0, 'CLI stats swept the dead live entry');
  const opens = readRecords(e.home).filter((r) => r.kind === 'open');
  assert.equal(opens.length, 1);
  assert.equal(opens[0].forkId, 'cli-dead');
  assert.equal(opens[0].recovered, true);
  const rows = JSON.parse(res.stdout) as Array<{ mode: string; opens?: number; activeOpens?: number }>;
  const row = rows.find((x) => x.mode === 'terminal-base');
  assert.ok(row, 'CLI stats output includes the recovered open');
  assert.equal(row.opens, 1);
  assert.equal(row.activeOpens, 0);
});
