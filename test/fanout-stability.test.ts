import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { runTask, runTasks, status } from '../src/core.js';
import { doctor } from '../src/doctor.js';
import { WARMUP_MESSAGE } from '../src/engines/claude.js';
import { McpServer } from '../src/mcp.js';
import { readPacketRecords, recordPacketRender } from '../src/records.js';
import { computeStats } from '../src/stats.js';
import { CLI, engineCalls, setup } from './helpers.js';

function spawnCli(
  e: ReturnType<typeof setup>,
  args: string[],
  extraEnv: Record<string, string> = {},
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [CLI, ...args], {
      env: { ...process.env, ...e.env, ...extraEnv },
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
    });
    child.on('close', (code) => resolve({ code: code ?? 1, stdout, stderr }));
  });
}

// Group C: Runner fan-out (FR-03)

test('05 AC-15: a fan-out sends one warm-up before the tasks', async () => {
  const e = setup();
  const tasksFile = path.join(e.root, 'tasks.txt');
  fs.writeFileSync(tasksFile, ['task-1', 'task-2', 'task-3', 'task-4', 'task-5'].join('\n') + '\n');

  const r = e.cli(['run', '--project', e.project, '--route', 'system-prompt', '--tasks', tasksFile], { FAKE_DELAY_MS: '120' });
  assert.equal(r.code, 0, r.stderr);

  const calls = e.calls().filter((c) => c.args[0] === '-p');
  assert.equal(calls.length, 6, 'expected 1 warm-up + 5 tasks');
  const warmups = calls.filter((c) => c.stdin.trim() === WARMUP_MESSAGE);
  const taskCalls = calls.filter((c) => c.stdin.trim().startsWith('task-'));
  assert.equal(warmups.length, 1);
  assert.equal(taskCalls.length, 5);
  // Warm-up finished (after FAKE_DELAY_MS) before any task started.
  for (const tc of taskCalls) {
    assert.ok(tc.at >= warmups[0].at + 80, `task started before warm-up finished (${tc.at} vs ${warmups[0].at})`);
  }

  const recs = e.records();
  const warmupRecs = recs.filter((x) => x.kind === 'warmup');
  const runRecs = recs.filter((x) => x.kind === 'run');
  assert.equal(warmupRecs.length, 1);
  assert.equal(warmupRecs[0].route, 'system-prompt');
  assert.equal(warmupRecs[0].outcome, 'ok');
  assert.equal(runRecs.length, 5);
  assert.ok(runRecs.every((x) => x.note === undefined && x.base === 'system-prompt'));

  // Warm-up cost is included in stats totals (FR-03.5).
  const rows = computeStats(e.home, { project: e.project });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].warmups, 1);
  assert.equal(rows[0].runs, 5);
  assert.ok(rows[0].paidEquivalents > 0);

  // MCP cache_run with several tasks also sends one warm-up first.
  const e2 = setup();
  const server = new McpServer(e2.ctx());
  const mcpRes = await server.callTool('cache_run', { project: e2.project, route: 'system-prompt', tasks: ['m1', 'm2', 'm3'] });
  assert.notEqual(mcpRes.isError, true);
  assert.equal(engineCalls(e2), 4, 'expected 1 warm-up + 3 MCP tasks');
  assert.equal(e2.records().filter((x) => x.kind === 'warmup').length, 1);
});

test('05 AC-16: a single task sends no warm-up', async () => {
  const e = setup();
  const r = e.cli(['run', '--project', e.project, '--route', 'system-prompt', 'single task']);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(engineCalls(e), 1);
  assert.equal(e.records().filter((x) => x.kind === 'warmup').length, 0);

  // Also a --tasks file with 1 task sends no warm-up.
  const oneTaskFile = path.join(e.root, 'one.txt');
  fs.writeFileSync(oneTaskFile, 'only one task\n');
  const r2 = e.cli(['run', '--project', e.project, '--route', 'system-prompt', '--tasks', oneTaskFile]);
  assert.equal(r2.code, 0, r2.stderr);
  assert.equal(engineCalls(e), 2);
  assert.equal(e.records().filter((x) => x.kind === 'warmup').length, 0);

  // Also MCP cache_run with 1 task sends no warm-up.
  const server = new McpServer(e.ctx());
  const mcpRes = await server.callTool('cache_run', { project: e.project, route: 'system-prompt', tasks: ['solo mcp'] });
  assert.notEqual(mcpRes.isError, true);
  assert.equal(engineCalls(e), 3);
  assert.equal(e.records().filter((x) => x.kind === 'warmup').length, 0);
});

test('05 AC-17: a call that waited on the lock sends its own warm-up after the first', async () => {
  const e = setup();
  const f1 = path.join(e.root, 'batch1.txt');
  const f2 = path.join(e.root, 'batch2.txt');
  fs.writeFileSync(f1, ['b1-t1', 'b1-t2'].join('\n') + '\n');
  fs.writeFileSync(f2, ['b2-t1', 'b2-t2'].join('\n') + '\n');

  const delayMs = 200;
  const [res1, res2] = await Promise.all([
    spawnCli(e, ['run', '--project', e.project, '--route', 'system-prompt', '--tasks', f1], { FAKE_DELAY_MS: String(delayMs) }),
    spawnCli(e, ['run', '--project', e.project, '--route', 'system-prompt', '--tasks', f2], { FAKE_DELAY_MS: String(delayMs) }),
  ]);
  assert.equal(res1.code, 0, res1.stderr);
  assert.equal(res2.code, 0, res2.stderr);

  const calls = e.calls().filter((c) => c.args[0] === '-p');
  const warmups = calls
    .filter((c) => c.stdin.trim() === WARMUP_MESSAGE)
    .sort((a, b) => a.at - b.at);
  assert.equal(warmups.length, 2, 'both fan-out calls must send their own warm-up');
  // The two warm-ups never run at the same time (second starts only after first finished + released lock).
  assert.ok(
    warmups[1].at - warmups[0].at >= delayMs - 30,
    `warm-ups overlapped: first at ${warmups[0].at}, second at ${warmups[1].at}`,
  );
  assert.equal(calls.filter((c) => c.stdin.trim().startsWith('b1-')).length, 2);
  assert.equal(calls.filter((c) => c.stdin.trim().startsWith('b2-')).length, 2);
  assert.equal(e.records().filter((x) => x.kind === 'warmup' && x.outcome === 'ok').length, 2);
});

test('05 AC-18: a warm-up that fails twice lets the tasks run and says so', () => {
  const e = setup();
  const tasksFile = path.join(e.root, 'tasks.txt');
  fs.writeFileSync(tasksFile, ['t1', 't2', 't3', 't4', 't5'].join('\n') + '\n');

  const r = e.cli(['run', '--project', e.project, '--route', 'system-prompt', '--tasks', tasksFile], { FAKE_FAIL_WARMUPS: '2' });
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stderr, /warm-up failed/);

  const recs = e.records();
  const warmups = recs.filter((x) => x.kind === 'warmup');
  const runs = recs.filter((x) => x.kind === 'run');
  assert.equal(warmups.length, 2, 'warm-up must be attempted twice');
  assert.equal(warmups[0].outcome, 'error');
  assert.equal(warmups[0].attempt, 1);
  assert.equal(warmups[1].outcome, 'error');
  assert.equal(warmups[1].attempt, 2);
  assert.equal(runs.length, 5, 'all five tasks must still run');
  for (const run of runs) {
    assert.equal(run.outcome, 'ok');
    assert.equal(run.base, 'warmup-failed');
    assert.equal(run.note, 'warm-up failed');
  }
});

test('05 AC-53: a fan-out with a failed warm-up runs its tasks after one retry', () => {
  const e = setup();
  const tasksFile = path.join(e.root, 'tasks.txt');
  fs.writeFileSync(tasksFile, ['t1', 't2', 't3', 't4', 't5'].join('\n') + '\n');

  const r = e.cli(['run', '--project', e.project, '--route', 'system-prompt', '--tasks', tasksFile], { FAKE_FAIL_WARMUPS: '1' });
  assert.equal(r.code, 0, r.stderr);
  assert.doesNotMatch(r.stderr, /warm-up failed/);

  const recs = e.records();
  const warmups = recs.filter((x) => x.kind === 'warmup');
  const runs = recs.filter((x) => x.kind === 'run');
  assert.equal(warmups.length, 2, 'warm-up must be sent twice (1 failure + 1 retry)');
  assert.equal(warmups[0].outcome, 'error');
  assert.equal(warmups[0].attempt, 1);
  assert.equal(warmups[1].outcome, 'ok');
  assert.equal(warmups[1].attempt, 2);
  assert.equal(runs.length, 5);
  for (const run of runs) {
    assert.equal(run.outcome, 'ok');
    assert.equal(run.base, 'system-prompt');
    assert.equal(run.note, undefined);
  }
});

test('05 AC-60: a fan-out after a login change still sends its warm-up', async () => {
  const e = setup();
  const t0 = Date.now() - 10 * 60_000;
  // Earlier completed run 10 minutes ago on the same key (no login in key).
  await runTask(e.ctx({ now: () => t0 }), { project: e.project, route: 'system-prompt' }, 'earlier login task');
  assert.equal(e.records().filter((x) => x.kind === 'run' && x.outcome === 'ok').length, 1);

  const beforeWarmups = e.records().filter((x) => x.kind === 'warmup').length;
  assert.equal(beforeWarmups, 0);

  const results = await runTasks(e.ctx(), { project: e.project, route: 'system-prompt' }, ['p1', 'p2', 'p3', 'p4', 'p5']);
  assert.equal(results.length, 5);
  assert.ok(results.every((x) => x.ok));
  assert.equal(e.records().filter((x) => x.kind === 'warmup').length, 1, 'fan-out must still send a warm-up');
});

// Group D: Packet stability (FR-04)

test('05 AC-20: a changed packet file is recorded as a packet change', async () => {
  const e = setup();
  const t1 = Date.parse('2026-12-10T09:00:00.000Z');
  await runTask(e.ctx({ now: () => t1 }), { project: e.project, route: 'system-prompt' }, 'first session');

  const firstRecords = readPacketRecords(e.home);
  assert.equal(firstRecords.length, 1);
  assert.equal(firstRecords[0].changed, false);
  assert.deepEqual(firstRecords[0].changedFiles, []);
  const firstHash = firstRecords[0].hash;
  assert.ok(firstRecords[0].files['AGENTS.md']);

  // Edit AGENTS.md and start a new session.
  fs.appendFileSync(path.join(e.project, 'AGENTS.md'), '\nUpdated architecture rule.\n');
  const t2 = Date.parse('2026-12-10T10:00:00.000Z');
  await runTask(e.ctx({ now: () => t2 }), { project: e.project, route: 'system-prompt' }, 'second session');

  const afterRecords = readPacketRecords(e.home);
  assert.equal(afterRecords.length, 2);
  assert.notEqual(afterRecords[1].hash, firstHash);
  assert.equal(afterRecords[1].at, new Date(t2).toISOString());
  assert.equal(afterRecords[1].changed, true);
  assert.deepEqual(afterRecords[1].changedFiles, ['AGENTS.md']);

  // Re-running without edits does not record another change.
  const t3 = Date.parse('2026-12-10T11:00:00.000Z');
  await runTask(e.ctx({ now: () => t3 }), { project: e.project, route: 'system-prompt' }, 'third session');
  const thirdRecords = readPacketRecords(e.home);
  assert.equal(thirdRecords.length, 3);
  assert.equal(thirdRecords[2].changed, false);
  assert.deepEqual(thirdRecords[2].changedFiles, []);
});

test('05 AC-21: six changes in seven days give a churn warning naming the files', async () => {
  const e = setup();
  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;

  // Initial render (not a change), then 6 changes within 7 days: 4 in AGENTS.md, 2 in docs/master-prd.md.
  recordPacketRender(e.home, e.project, 'h0', { 'AGENTS.md': 'a0', 'docs/master-prd.md': 'p0' }, now - 6 * day);
  recordPacketRender(e.home, e.project, 'h1', { 'AGENTS.md': 'a1', 'docs/master-prd.md': 'p0' }, now - 5 * day);
  recordPacketRender(e.home, e.project, 'h2', { 'AGENTS.md': 'a2', 'docs/master-prd.md': 'p0' }, now - 4 * day);
  recordPacketRender(e.home, e.project, 'h3', { 'AGENTS.md': 'a2', 'docs/master-prd.md': 'p1' }, now - 3 * day);
  recordPacketRender(e.home, e.project, 'h4', { 'AGENTS.md': 'a3', 'docs/master-prd.md': 'p1' }, now - 2 * day);
  recordPacketRender(e.home, e.project, 'h5', { 'AGENTS.md': 'a3', 'docs/master-prd.md': 'p2' }, now - 1 * day);
  recordPacketRender(e.home, e.project, 'h6', { 'AGENTS.md': 'a4', 'docs/master-prd.md': 'p2' }, now - 1000);

  // status (library + CLI)
  const st = status(e.ctx({ now: () => now }), { project: e.project });
  assert.ok(st.churnWarning, 'status must include churnWarning');
  assert.equal(st.churnWarning.changes, 6);
  assert.equal(st.churnWarning.topFiles[0].file, 'AGENTS.md');
  assert.equal(st.churnWarning.topFiles[0].changes, 4);

  const stCli = e.cli(['status', '--project', e.project]);
  assert.equal(stCli.code, 0, stCli.stderr);
  assert.match(stCli.stdout, /warning:.*packet changed 6 times in the last 7 days/i);
  assert.match(stCli.stdout, /most changed: AGENTS\.md \(4\)/);
  assert.match(stCli.stdout, /keep often-edited files out of the packet/i);

  // doctor (library + CLI)
  const doc = doctor(e.home, undefined, now);
  assert.equal(doc.churnWarnings.length, 1);
  assert.equal(doc.churnWarnings[0].changes, 6);
  assert.equal(doc.churnWarnings[0].topFiles[0].file, 'AGENTS.md');

  const docCli = e.cli(['doctor']);
  assert.equal(docCli.code, 0, docCli.stderr);
  assert.match(docCli.stdout, /most changed: AGENTS\.md/);
  assert.match(docCli.stdout, /keep often-edited files out of the packet/i);

  // stats (CLI — both with no run records and with a run record)
  const statsEmptyCli = e.cli(['stats', '--project', e.project]);
  assert.equal(statsEmptyCli.code, 0, statsEmptyCli.stderr);
  assert.match(statsEmptyCli.stdout, /most changed: AGENTS\.md/);
  assert.match(statsEmptyCli.stdout, /keep often-edited files out of the packet/i);

  await runTask(e.ctx({ now: () => now }), { project: e.project, route: 'system-prompt' }, 'check stats');
  const statsCli = e.cli(['stats', '--project', e.project]);
  assert.equal(statsCli.code, 0, statsCli.stderr);
  assert.match(statsCli.stdout, /most changed: AGENTS\.md/);
  assert.match(statsCli.stdout, /keep often-edited files out of the packet/i);
});

test('05 AC-22: five changes in seven days give no warning', () => {
  const e = setup();
  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;

  // One old change 8 days ago (outside 7-day window) + initial + 5 changes within 7 days.
  recordPacketRender(e.home, e.project, 'h-old-0', { 'AGENTS.md': 'old0' }, now - 9 * day);
  recordPacketRender(e.home, e.project, 'h-old-1', { 'AGENTS.md': 'old1' }, now - 8 * day);
  recordPacketRender(e.home, e.project, 'h1', { 'AGENTS.md': 'a1' }, now - 5 * day);
  recordPacketRender(e.home, e.project, 'h2', { 'AGENTS.md': 'a2' }, now - 4 * day);
  recordPacketRender(e.home, e.project, 'h3', { 'AGENTS.md': 'a3' }, now - 3 * day);
  recordPacketRender(e.home, e.project, 'h4', { 'AGENTS.md': 'a4' }, now - 2 * day);
  recordPacketRender(e.home, e.project, 'h5', { 'AGENTS.md': 'a5' }, now - 1 * day);

  const doc = doctor(e.home, undefined, now);
  assert.equal(doc.churnWarnings.length, 0);

  const docCli = e.cli(['doctor']);
  assert.equal(docCli.code, 0, docCli.stderr);
  assert.doesNotMatch(docCli.stdout, /keep often-edited files out of the packet/i);

  const st = status(e.ctx({ now: () => now }), { project: e.project });
  assert.equal(st.churnWarning, null);

  const statsCli = e.cli(['stats', '--project', e.project]);
  assert.equal(statsCli.code, 0, statsCli.stderr);
  assert.doesNotMatch(statsCli.stdout, /keep often-edited files out of the packet/i);
});
