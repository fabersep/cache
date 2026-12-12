import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { runTask, runTasks, status, warm, planOpen } from '../src/core.js';
import { Registry } from '../src/registry.js';
import { resetVersionCache } from '../src/engines/claude.js';
import { CLI, engineCalls, measuredFile, setup, withConfig } from './helpers.js';

// Group A: key, profiles and packet

test('AC-01: same inputs give the same key', () => {
  const e = setup();
  const a = e.cli(['status', '--project', e.project, '--json']);
  const b = e.cli(['status', '--project', e.project, '--json']);
  assert.equal(a.code, 0, a.stderr);
  assert.equal(JSON.parse(a.stdout).currentKey, JSON.parse(b.stdout).currentKey);
});

test('AC-02: a changed packet file gives a new key and a new base', async () => {
  const e = setup();
  const first = await runTask(e.ctx(), { project: e.project, route: 'fork', uses: 3 }, 'task A');
  fs.appendFileSync(path.join(e.project, 'docs', 'master-prd.md'), 'One changed line.\n');
  const second = await runTask(e.ctx(), { project: e.project, route: 'fork', uses: 3 }, 'task B');
  assert.notEqual(first.record.key, second.record.key);
  assert.notEqual(first.record.fromSession, second.record.fromSession);
  assert.equal(e.records().filter((r) => r.kind === 'build').length, 2);
});

test('AC-03: a new engine version gives a new key', async () => {
  const e = setup();
  const a = await runTask(e.ctx(), { project: e.project, route: 'fork', uses: 3 }, 'task');
  process.env.FAKE_VERSION = '2.2.0';
  resetVersionCache();
  const b = await runTask(e.ctx(), { project: e.project, route: 'fork', uses: 3 }, 'task');
  assert.notEqual(a.record.key, b.record.key);
  assert.equal(b.record.engineVersion, '2.2.0');
});

test('AC-04: a packet with a secret is refused before sending', () => {
  const e = setup();
  fs.appendFileSync(path.join(e.project, 'AGENTS.md'), 'api_key = "abcdefghijklmnop1234"\n');
  const r = e.cli(['warm', '--project', e.project]);
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /secret\/credential-assignment/);
  assert.match(r.stderr, /\[REDACTED\]/);
  assert.doesNotMatch(r.stderr, /abcdefghijklmnop1234/);
  assert.equal(engineCalls(e), 0);
});

test('AC-05: an oversized packet is refused with sizes per file', () => {
  const e = setup();
  e.writeConfig({ limits: { maxPacketBytes: 1000 } as never, projects: { [e.project]: { packet: ['AGENTS.md', 'docs/master-prd.md'] } } });
  const r = e.cli(['warm', '--project', e.project]);
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /AGENTS\.md: \d+ bytes/);
  assert.match(r.stderr, /docs\/master-prd\.md: \d+ bytes/);
  assert.equal(engineCalls(e), 0);
});

test('AC-06: two tool profiles of one project are two bases', async () => {
  const e = setup();
  const ro = await runTask(e.ctx(), { project: e.project, route: 'fork', uses: 3 }, 'task');
  const card = await runTask(e.ctx(), { project: e.project, route: 'fork', uses: 3, profile: 'card' }, 'task');
  assert.notEqual(ro.record.key, card.record.key);
  const reg = new Registry(e.home);
  assert.ok(reg.get(ro.record.key));
  assert.equal(reg.get(ro.record.key)?.baseSession, ro.record.fromSession);
});

test('AC-07: default-prompt mode is refused without the per-machine-sections setting', () => {
  const e = setup({ excludeDynamic: false });
  const r = e.cli(['open', '--project', e.project, '--route', 'fork']);
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /excludeDynamicSystemPromptSections/);
  assert.equal(e.calls().length, 0);
});

test('AC-45: a packet with a machine-specific path is refused', () => {
  const e = setup();
  fs.appendFileSync(path.join(e.project, 'AGENTS.md'), 'See /Users/someone/notes.md\n');
  const r = e.cli(['warm', '--project', e.project]);
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /machine-path/);
  assert.doesNotMatch(r.stderr, /someone/);
  assert.equal(engineCalls(e), 0);
});

// Group B: build and warm-up

test('AC-08: a default-prompt build has a warm session', async () => {
  const e = setup();
  const entry = await warm(e.ctx(), { project: e.project, route: 'fork', mode: 'default' });
  assert.ok(entry.warmSession);
  assert.notEqual(entry.warmSession, entry.baseSession);
});

test('AC-09: a headless run uses fixed-prompt mode with no warm session', async () => {
  const e = setup();
  const r = await runTask(e.ctx(), { project: e.project, route: 'fork', uses: 3 }, 'task');
  const build = e.records().find((x) => x.kind === 'build');
  assert.equal(build?.mode, 'fixed');
  assert.equal(new Registry(e.home).get(r.record.key)?.warmSession, null);
  const args = e.calls()[0].args;
  assert.ok(args.includes('--system-prompt'));
});

test('AC-10: a task on a fresh base reads at least 90%', async () => {
  const e = setup();
  await warm(e.ctx(), { project: e.project, route: 'fork' });
  const r = await runTask(e.ctx(), { project: e.project, route: 'fork' }, 'task');
  assert.equal(r.record.base, 'with-base');
  assert.ok((r.record.readShare ?? 0) >= 0.9, String(r.record.readShare));
});

test('AC-11: a build records base and warm-up costs', async () => {
  const e = setup();
  await warm(e.ctx(), { project: e.project, route: 'fork', mode: 'default' });
  const recs = e.records();
  assert.equal(recs.filter((r) => r.kind === 'build').length, 1);
  assert.equal(recs.filter((r) => r.kind === 'warmup').length, 1);
  for (const r of recs) {
    assert.equal(typeof r.first?.cacheWrite, 'number');
    assert.equal(typeof r.first?.cacheRead, 'number');
  }
});

// Group C: registry and locks

test('AC-12: two callers on a missing base build it once', async () => {
  const e = setup();
  const env = { ...process.env, ...e.env, FAKE_DELAY_MS: '300' };
  const start = () =>
    new Promise<number>((resolve) => {
      const c = spawn(process.execPath, [CLI, 'run', '--project', e.project, '--route', 'fork', '--uses', '3', 'task'], { env, stdio: 'ignore' });
      c.on('close', (code) => resolve(code ?? -1));
    });
  const codes = await Promise.all([start(), start()]);
  assert.deepEqual(codes, [0, 0]);
  const recs = e.records();
  assert.equal(recs.filter((r) => r.kind === 'build').length, 1);
  const runs = recs.filter((r) => r.kind === 'run');
  assert.equal(runs.length, 2);
  assert.equal(runs[0].fromSession, runs[1].fromSession);
});

test('AC-13: a failed warm-up is retried on the same base', async () => {
  const e = setup();
  process.env.FAKE_FAIL_WARMUPS = '1';
  const entry = await warm(e.ctx(), { project: e.project, route: 'fork', mode: 'default' });
  const recs = e.records();
  const warmups = recs.filter((r) => r.kind === 'warmup');
  assert.equal(recs.filter((r) => r.kind === 'build').length, 1);
  assert.equal(warmups.length, 2);
  assert.equal(warmups[0].outcome, 'error');
  assert.equal(warmups[1].outcome, 'ok');
  assert.equal(warmups[0].fromSession, warmups[1].fromSession);
  assert.equal(entry.warmSession, warmups[1].session);
});

test('AC-14: a fan-out warms first, then every fork reads at least 90%', async () => {
  const e = setup();
  const file = path.join(e.root, 'tasks.txt');
  fs.writeFileSync(file, 'one\ntwo\nthree\nfour\nfive\n');
  const r = e.cli(['run', '--project', e.project, '--route', 'fork', '--tasks', file]);
  assert.equal(r.code, 0, r.stderr);
  const recs = e.records();
  assert.equal(recs[0].kind, 'build');
  const runs = recs.filter((x) => x.kind === 'run');
  assert.equal(runs.length, 5);
  for (const x of runs) assert.ok((x.readShare ?? 0) >= 0.9);
});

test('AC-15: a lock left by a dead process is taken over', async () => {
  const e = setup();
  const ctx = withConfig(e, { limits: { lockWaitSec: 30 } as never });
  const { prepare } = await import('../src/core.js');
  const key = prepare(ctx, { project: e.project, route: 'fork' }).key;
  const dead = spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))'], { encoding: 'utf8' });
  const lock = new Registry(e.home).keyLock(key);
  fs.mkdirSync(path.dirname(lock), { recursive: true });
  fs.writeFileSync(lock, JSON.stringify({ pid: Number(dead.stdout), at: Date.now() }));
  const t0 = Date.now();
  const r = await runTask(ctx, { project: e.project, route: 'fork', uses: 3 }, 'task');
  assert.equal(r.ok, true);
  assert.equal(r.record.base, 'with-base');
  assert.ok(Date.now() - t0 < 10_000);
});

test('AC-16: a session the engine cannot resume means a rebuild', async () => {
  const e = setup();
  const entry = await warm(e.ctx(), { project: e.project, route: 'fork' });
  fs.rmSync(path.join(e.fakeDir, 'sessions', `${entry.baseSession}.json`));
  const r = await runTask(e.ctx(), { project: e.project, route: 'fork' }, 'task');
  assert.equal(r.ok, true);
  const now = new Registry(e.home).get(entry.key);
  assert.notEqual(now?.baseSession, entry.baseSession);
  assert.equal(e.records().filter((x) => x.kind === 'build').length, 2);
});

test('AC-46: two failed warm-ups leave nothing registered and the task runs with no base', async () => {
  const e = setup();
  process.env.FAKE_FAIL_WARMUPS = '2';
  const r = await runTask(e.ctx(), { project: e.project, route: 'fork', mode: 'default', uses: 3 }, 'task');
  assert.equal(r.ok, true);
  assert.equal(r.record.base, 'warmup-failed');
  assert.equal(new Registry(e.home).get(r.record.key), undefined);
  assert.equal(e.records().filter((x) => x.kind === 'warmup' && x.outcome === 'error').length, 2);
});

test('AC-47: a lock wait that times out runs the task with no base', async () => {
  const e = setup();
  const ctx = withConfig(e, { limits: { lockWaitSec: 0.3 } as never });
  const { prepare } = await import('../src/core.js');
  const key = prepare(ctx, { project: e.project, route: 'fork' }).key;
  const lock = new Registry(e.home).keyLock(key);
  fs.mkdirSync(path.dirname(lock), { recursive: true });
  fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, at: Date.now() })); // a live holder
  const r = await runTask(ctx, { project: e.project, route: 'fork', uses: 3 }, 'task');
  fs.rmSync(lock);
  assert.equal(r.ok, true);
  assert.equal(r.record.base, 'lock-timeout');
});

// Group D: lifetime and break-even

test('AC-17: a fork within the lifetime reuses the base', async () => {
  const e = setup();
  let now = Date.now();
  const ctx = e.ctx({ now: () => now });
  await warm(ctx, { project: e.project, route: 'fork' });
  now += 10 * 60_000;
  const r = await runTask(ctx, { project: e.project, route: 'fork' }, 'task');
  assert.equal(e.records().filter((x) => x.kind === 'build').length, 1);
  assert.equal(r.record.base, 'with-base');
});

test('AC-18: a base inside the safety margin is rebuilt once', async () => {
  const e = setup();
  let now = Date.now();
  const ctx = e.ctx({ now: () => now });
  await warm(ctx, { project: e.project, route: 'fork' });
  now += 57 * 60_000;
  await runTask(ctx, { project: e.project, route: 'fork', uses: 3 }, 'task');
  const recs = e.records();
  assert.equal(recs.filter((x) => x.kind === 'build').length, 2);
  assert.equal(recs.at(-1)?.kind, 'run');
  assert.equal(recs.at(-2)?.kind, 'build');
});

test('AC-19: fewer uses than break-even run without a base', async () => {
  const e = setup();
  process.env.FABER_CACHE_MEASURED = measuredFile(e, {});
  const r = await runTask(e.ctx(), { project: e.project, route: 'fork', uses: 1 }, 'task');
  assert.equal(r.record.base, 'no-base');
  assert.equal(new Registry(e.home).get(r.record.key), undefined);
});

test('AC-20: warm builds ahead of a batch and leaves no process', async () => {
  const e = setup();
  const r = e.cli(['warm', '--project', e.project, '--route', 'fork']);
  assert.equal(r.code, 0, r.stderr);
  for (const c of e.calls()) {
    assert.throws(() => process.kill(c.pid, 0));
  }
});

test('AC-48: with no expected uses and break-even above 1, the second call builds the base', async () => {
  const e = setup();
  process.env.FABER_CACHE_MEASURED = measuredFile(e, {}); // unmeasured: break-even 2
  const a = await runTask(e.ctx(), { project: e.project, route: 'fork' }, 'task A');
  const b = await runTask(e.ctx(), { project: e.project, route: 'fork' }, 'task B');
  assert.equal(a.record.base, 'no-base');
  assert.equal(b.record.base, 'with-base');
  const kinds = e.records().map((r) => r.kind);
  assert.deepEqual(kinds.slice(1), ['build', 'warmup', 'run']);
});

test('AC-58: with no expected uses and break-even of 1, the first call builds the base', async () => {
  const e = setup();
  const r = await runTask(e.ctx(), { project: e.project, route: 'fork' }, 'task A');
  assert.deepEqual(e.records().map((x) => x.kind), ['build', 'run']);
  assert.ok(new Registry(e.home).get(r.record.key));
});

// Group E: runs and failures

test('AC-21: a headless fork runs read-only by default', async () => {
  const e = setup();
  fs.writeFileSync(path.join(e.project, 'target.txt'), 'original\n');
  const r = await runTask(e.ctx(), { project: e.project, route: 'fork' }, 'EDIT target.txt');
  assert.equal(fs.readFileSync(path.join(e.project, 'target.txt'), 'utf8'), 'original\n');
  assert.match(r.reply, /could not edit/);
});

test('AC-22: an engine error is reported and the base stays good', async () => {
  const e = setup();
  const entry = await warm(e.ctx(), { project: e.project, route: 'fork' });
  const bad = await runTask(e.ctx(), { project: e.project, route: 'fork' }, 'FAIL now');
  assert.equal(bad.ok, false);
  assert.match(bad.error ?? '', /simulated engine error/);
  const good = await runTask(e.ctx(), { project: e.project, route: 'fork' }, 'task');
  assert.equal(good.record.fromSession, entry.baseSession);
});

test('AC-23: a low read share is a cache miss, not a failure', () => {
  const e = setup();
  e.cli(['warm', '--project', e.project, '--route', 'fork', '--mode', 'default']);
  // Fork the base itself (not the warm session) with a gap: simulate by dropping the warm session id.
  const reg = new Registry(e.home);
  const data = reg.load();
  const key = Object.keys(data.bases)[0];
  data.bases[key].warmSession = null;
  fs.writeFileSync(reg.file, JSON.stringify(data));
  const r = e.cli(['run', '--project', e.project, '--route', 'fork', '--mode', 'default', 'task'], { FAKE_BASE_GAP: '1500' });
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.stdout.trim(), 'ok');
  const run = e.records().at(-1);
  assert.equal(run?.cacheMiss, true);
  assert.match(r.stderr, /CACHE MISS/);
});

test('AC-41: no permission bypass for a headless fork unless configured', async () => {
  const e = setup();
  await runTask(e.ctx(), { project: e.project, route: 'fork', uses: 3 }, 'a');
  await runTask(e.ctx(), { project: e.project, route: 'fork', uses: 3, profile: 'card' }, 'b');
  for (const c of e.calls()) assert.ok(!c.args.includes('bypassPermissions'));
  e.writeConfig({ projects: { [e.project]: { packet: ['AGENTS.md'], profiles: { yolo: { tools: ['Bash'], permissionMode: 'bypassPermissions' } } } } });
  await runTask(e.ctx(), { project: e.project, route: 'fork', uses: 3, profile: 'yolo' }, 'c');
  assert.ok(e.calls().some((c) => c.args.includes('bypassPermissions')));
});

test('AC-42: no file is written inside a git checkout', async () => {
  const e = setup({ git: true });
  await warm(e.ctx(), { project: e.project, route: 'fork' });
  for (const t of ['a', 'b', 'c']) await runTask(e.ctx(), { project: e.project, route: 'fork' }, t);
  const st = spawnSync('git', ['status', '--porcelain'], { cwd: e.project, encoding: 'utf8' });
  assert.equal(st.stdout.trim(), '');
});

// Group F: interactive open

test('AC-24: open --print gives the interactive fork command', () => {
  const e = setup();
  const r = e.cli(['open', '--project', e.project, '--route', 'fork', '--print']);
  assert.equal(r.code, 0, r.stderr);
  const lines = r.stdout.trim().split('\n');
  assert.equal(lines.length, 1);
  const warmId = new Registry(e.home).load();
  const entry = Object.values(warmId.bases)[0];
  // A path with characters outside the plain set (a Windows path, for example) is single-quoted.
  assert.ok(lines[0].startsWith(`cd ${e.project} && `) || lines[0].startsWith(`cd '${e.project}' && `), lines[0]);
  assert.ok(lines[0].includes(`--resume ${entry.warmSession} --fork-session`));
  assert.ok(!lines[0].includes(' -p '));
});

test('AC-49: launching open updates the last read time and writes an open record', async () => {
  const e = setup();
  const plan = await planOpen(e.ctx(), { project: e.project, route: 'fork' });
  assert.ok(plan.entry);
  const reg = new Registry(e.home);
  const data = reg.load();
  data.bases[plan.entry.key].lastRead -= 20 * 60_000;
  fs.writeFileSync(reg.file, JSON.stringify(data));
  const r = e.cli(['open', '--project', e.project, '--route', 'fork']);
  assert.equal(r.code, 0, r.stderr);
  const st = status(e.ctx(), { project: e.project, route: 'fork', mode: 'default', profile: 'interactive' });
  const row = st.rows.find((x) => x.key === plan.entry!.key);
  assert.ok(row && row.lastReadMinAgo < 1);
  const open = e.records().filter((x) => x.kind === 'open');
  assert.equal(open.length, 1);
  assert.equal(open[0].first, null);
  assert.equal(open[0].fromSession, plan.entry.warmSession);
});

test('AC-50: open with an engine that cannot fork is refused', () => {
  const e = setup();
  const r = e.cli(['open', '--project', e.project, '--engine', 'agy']);
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /agy has no fork/);
  assert.equal(e.calls().length, 0);
});

// Group I: records

test('AC-36: every build, warm-up and run writes one record line', async () => {
  const e = setup();
  await warm(e.ctx(), { project: e.project, route: 'fork', mode: 'default' });
  for (const t of ['a', 'b', 'c']) await runTask(e.ctx(), { project: e.project, route: 'fork', mode: 'default' }, t);
  const recs = e.records();
  assert.equal(recs.length, 5);
  for (const r of recs) {
    for (const f of ['engine', 'mode', 'profile', 'model', 'key', 'outcome'] as const) assert.ok(r[f], f);
    assert.equal(typeof r.first?.cacheWrite, 'number');
  }
});

test('AC-37: a multi-turn fork reads its share from its first request', async () => {
  const e = setup();
  await warm(e.ctx(), { project: e.project, route: 'fork' });
  process.env.FAKE_TURNS = '5';
  const r = await runTask(e.ctx(), { project: e.project, route: 'fork' }, 'task');
  const rec = r.record;
  assert.equal(rec.readShare, Math.round(((rec.first?.cacheRead ?? 0) / (rec.refPrefix ?? 1)) * 1000) / 1000);
  assert.ok((rec.total?.cacheRead ?? 0) > (rec.first?.cacheRead ?? 0));
});

test('AC-52: a run with no base is never flagged as a cache miss', async () => {
  const e = setup();
  process.env.FABER_CACHE_MEASURED = measuredFile(e, {});
  const r = await runTask(e.ctx(), { project: e.project, route: 'fork', uses: 1 }, 'task');
  assert.equal(r.record.cacheMiss, false);
  const s = e.cli(['stats', '--project', e.project, '--json']);
  assert.equal(JSON.parse(s.stdout)[0].underBar, 0);
});

test('AC-53: a fixed-prompt fork read share uses the base first request', async () => {
  const e = setup();
  const usage = (read: number, write: number) => ({ input: 0, cacheWrite: write, cacheRead: read, output: 1 });
  let n = 0;
  const ctx = e.ctx({
    runner: async (o) => {
      n++;
      return o.resume
        ? { reply: 'ok', session: `fork-${n}`, first: usage(12870, 983), total: usage(12870, 983), turns: 1, ok: true, resumeError: false, stopped: false }
        : { reply: 'ready', session: 'base', first: usage(0, 13519), total: usage(0, 13519), turns: 1, ok: true, resumeError: false, stopped: false };
    },
  });
  const r = await runTask(ctx, { project: e.project, route: 'fork', uses: 3 }, 'task');
  assert.equal(r.record.readShare, 0.952);
});

test('fan-out with a single shared base forks the same session for every task', async () => {
  const e = setup();
  const results = await runTasks(e.ctx(), { project: e.project, route: 'fork' }, ['a', 'b', 'c']);
  const from = new Set(results.map((r) => r.record.fromSession));
  assert.equal(from.size, 1);
});

test('the CLI uses the current folder when --project is left out', () => {
  const e = setup();
  const r = e.cli(['run', 'task from the project folder'], {}, '', e.project);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(e.records().find((x) => x.kind === 'run')?.project, fs.realpathSync(e.project));
});
