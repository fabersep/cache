import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BYPASS_MODE } from '../src/config.js';
import { measureAgy, runTask, runTasks, warm } from '../src/core.js';
import { openCommands } from '../src/terminal-open.js';
import { doctor } from '../src/doctor.js';
import { resetAgyVersionCache, UNVERIFIED_MESSAGE } from '../src/engines/agy.js';
import { McpServer } from '../src/mcp.js';
import { Registry } from '../src/registry.js';
import { computeStats } from '../src/stats.js';
import { measuredFile, setup, withConfig } from './helpers.js';

test('AC-26: agy runs in prefix mode with the packet first and no base session stored', async () => {
  const e = setup({ agy: true });
  const r1 = await runTask(e.ctx(), { project: e.project, engine: 'agy' }, 'first task');
  const r2 = await runTask(e.ctx(), { project: e.project, engine: 'agy' }, 'second task');

  assert.equal(r1.ok, true);
  assert.equal(r2.ok, true);
  assert.equal(r1.record.engine, 'agy');
  assert.equal(r1.record.mode, 'prefix');
  assert.equal(r1.record.base, 'prefix');
  assert.equal(r1.record.fromSession, null);
  assert.equal(r2.record.fromSession, null);

  // No base session is stored in the registry for prefix mode.
  assert.deepEqual(Object.keys(new Registry(e.home).load().bases), []);

  // Both runs sent the same packet first on stdin.
  const calls = e.agyCalls();
  assert.equal(calls.length, 2);
  assert.ok(calls[0].content.startsWith('===== AGENTS.md ====='));
  assert.ok(calls[1].content.startsWith('===== AGENTS.md ====='));
  assert.equal(calls[0].content.slice(0, 200), calls[1].content.slice(0, 200));

  // Turn-1 cache read reported by agy is recorded on each run.
  assert.equal(r1.record.first?.cacheRead, 0);
  assert.ok((r2.record.first?.cacheRead ?? 0) > 0);
  assert.ok((r2.record.readShare ?? 0) >= 0.9);
});

test('AC-27: unmeasured agy promises no saving in record and output', async () => {
  const e = setup({ agy: true });
  const emptyMeasured = measuredFile(e, {});
  const r = e.cli(['run', '--project', e.project, '--engine', 'agy', 'check'], { FABER_CACHE_MEASURED: emptyMeasured });
  assert.equal(r.code, 0);
  assert.equal(r.stdout.trim(), 'ok');
  assert.match(r.stderr, /unverified: no cache saving promised/);

  const [rec] = e.records();
  assert.equal(rec.unverified, true);
  assert.equal(rec.note, UNVERIFIED_MESSAGE);
  assert.equal(rec.cacheMiss, false);
});

test('OQ-02: agy failing its measurement is marked no cache guarantee by doctor and stays unverified', async () => {
  const e = setup({ agy: true });
  process.env.FABER_CACHE_MEASURED = measuredFile(e, {
    agy: {
      prefix: {
        engineVersion: '1.5.19',
        date: '2026-11-29',
        model: 'gemini-4-hydrogen-medium',
        tools: 'read-only',
        complete: true,
        needsWarmup: false,
        build: { input: 17000, cacheWrite: 0, cacheRead: 0 },
        warmup: null,
        fork: { cacheRead: 0, tailWrite: 0 },
        readShare: 0,
        note: 'no cache guarantee: independent agy runs read 0% from cache',
      },
    },
  });
  const d = doctor(e.home);
  const m = d.modes.find((x) => x.engine === 'agy' && x.mode === 'prefix');
  assert.equal(m?.state, 'no cache guarantee');

  const r = await runTask(e.ctx(), { project: e.project, engine: 'agy' }, 'task');
  assert.equal(r.record.unverified, true);
  assert.equal(r.record.note, UNVERIFIED_MESSAGE);
  assert.equal(r.record.cacheMiss, false);
});

test('verified agy/prefix flags a low read share as a cache miss', async () => {
  const e = setup({ agy: true });
  process.env.FABER_CACHE_MEASURED = measuredFile(e, {
    agy: {
      prefix: {
        engineVersion: '1.5.19',
        date: '2026-11-29',
        model: 'gemini-4-hydrogen-medium',
        tools: 'read-only',
        complete: true,
        needsWarmup: false,
        build: { input: 17000, cacheWrite: 0, cacheRead: 0 },
        warmup: null,
        fork: { cacheRead: 16200, tailWrite: 0 },
        readShare: 0.95,
      },
    },
  });
  process.env.FAKE_AGY_CACHE_RATIO = '0.2';
  const r = await runTask(e.ctx(), { project: e.project, engine: 'agy' }, 'task');
  assert.equal(r.record.unverified, undefined);
  assert.equal(r.record.cacheMiss, true);
  assert.equal(r.record.readShare, 0.2);
});

test('AC-50: open with agy is refused and starts no process', async () => {
  const e = setup({ agy: true });
  assert.throws(() => openCommands(e.home, e.ctx().config, { project: e.project, engine: 'agy' }, Date.now()), /agy has no fork/);
  assert.equal(e.agyCalls().length, 0);
});

test('warm with agy is refused because prefix mode has no base session', async () => {
  const e = setup({ agy: true });
  await assert.rejects(() => warm(e.ctx(), { project: e.project, engine: 'agy' }), /no base session/);
  assert.equal(e.agyCalls().length, 0);
});

test('AC-57: agy measurement runs three single-turn calls at 0, 1 and 10 min and records turn-1 cache reads', async () => {
  const e = setup({ agy: true });
  const waitedMs: number[] = [];
  let now = Date.parse('2026-11-29T15:00:00Z');
  const ctx = e.ctx({ now: () => now });
  const result = await measureAgy(
    ctx,
    { project: e.project, model: 'gemini-4-hydrogen-medium' },
    {
      sleep: async (ms) => {
        waitedMs.push(ms);
        now += ms;
      },
    },
  );

  assert.equal(result.runs.length, 3);
  assert.deepEqual(waitedMs, [60_000, 9 * 60_000]);
  assert.deepEqual(
    result.runs.map((r) => r.delayMin),
    [0, 1, 10],
  );
  assert.equal(result.runs[0].first?.cacheRead, 0);
  assert.ok((result.runs[1].first?.cacheRead ?? 0) > 0);
  assert.ok((result.runs[2].first?.cacheRead ?? 0) > 0);
  assert.equal(result.passed, true);
  assert.ok((result.meanReadShare ?? 0) >= 0.9);
  assert.equal(e.records().length, 3);
});

test('multi-turn agy run computes readShare from turn 1 only', async () => {
  const e = setup({ agy: true });
  process.env.FAKE_AGY_TURNS = '3';
  process.env.FAKE_AGY_CACHE_RATIO = '0';
  const r = await runTask(e.ctx(), { project: e.project, engine: 'agy' }, 'multi-turn task');
  assert.equal(r.ok, true);
  assert.equal(r.record.first?.cacheRead, 0);
  assert.equal(r.record.readShare, 0);
  assert.ok((r.record.total?.cacheRead ?? 0) > 0);
});

test('agy fan-out runs all tasks in prefix mode and stats aggregate them', async () => {
  const e = setup({ agy: true });
  process.env.FAKE_AGY_CACHE_RATIO = '0.95';
  const results = await runTasks(e.ctx(), { project: e.project, engine: 'agy' }, ['one', 'two', 'three']);
  assert.equal(results.length, 3);
  assert.ok(results.every((r) => r.ok));
  const [row] = computeStats(e.home, { project: e.project });
  assert.equal(row.engine, 'agy');
  assert.equal(row.mode, 'prefix');
  assert.equal(row.runs, 3);
  assert.equal(row.builds, 0);
  assert.ok(row.savedTokens > 0);
});

test('FR-10.2 & MCP: agy never bypasses permissions unless configured and MCP cache_run stays read-only', async () => {
  const e = setup({ agy: true });
  await runTask(e.ctx(), { project: e.project, engine: 'agy' }, 'default read-only');
  assert.ok(!e.agyCalls()[0].args.includes('--dangerously-skip-permissions'));
  assert.ok(e.agyCalls()[0].args.includes('plan'));
  assert.equal(e.agyCalls()[0].depth, '1');

  const server = new McpServer(
    withConfig(e, {
      projects: {
        [e.project]: {
          packet: ['AGENTS.md', 'docs/master-prd.md'],
          profile: 'danger',
          profiles: { danger: { tools: null, permissionMode: BYPASS_MODE } },
        },
      },
    }),
  );
  const res = await server.callTool('cache_run', { project: e.project, engine: 'agy', tasks: ['check'] });
  const body = JSON.parse(res.content[0].text);
  assert.equal(body.results[0].record.profile, 'read-only');
  const mcpCall = e.agyCalls()[1];
  assert.ok(!mcpCall.args.includes('--dangerously-skip-permissions'));
  assert.ok(mcpCall.args.includes('plan'));
});

test('doctor reports installed agy and marks new major version as re-check', () => {
  const e = setup({ agy: true });
  process.env.FAKE_AGY_VERSION = '2.0.0';
  resetAgyVersionCache();
  process.env.FABER_CACHE_MEASURED = measuredFile(e, {
    agy: {
      prefix: {
        engineVersion: '1.5.19',
        date: '2026-11-29',
        model: 'gemini-4-hydrogen-medium',
        tools: 'read-only',
        complete: true,
        needsWarmup: false,
        build: { input: 17000, cacheWrite: 0, cacheRead: 0 },
        warmup: null,
        fork: { cacheRead: 16200, tailWrite: 0 },
        readShare: 0.95,
      },
    },
  });
  const d = doctor(e.home);
  const agy = d.engines.find((x) => x.engine === 'agy');
  assert.equal(agy?.installed, true);
  assert.equal(agy?.version, '2.0.0');
  const m = d.modes.find((x) => x.engine === 'agy' && x.mode === 'prefix');
  assert.equal(m?.state, 're-check');
});
