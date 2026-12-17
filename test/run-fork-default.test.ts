import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { BUILTIN_PROFILES, READ_ONLY } from '../src/config.js';
import { FORK_ROUTE_NOTE, runTask, runTasks, warm } from '../src/core.js';
import { McpServer } from '../src/mcp.js';
import { Registry } from '../src/registry.js';
import { engineCalls, Env, setup } from './helpers.js';

// Feature 05 Group L: fork route as the default of `run` (FR-11).

function tasksFile(e: Env, tasks: string[]): string {
  const f = path.join(e.root, `tasks-${tasks.length}-${Date.now()}.json`);
  fs.writeFileSync(f, JSON.stringify(tasks));
  return f;
}

function kinds(e: Env): string[] {
  return e.records().map((r) => r.kind);
}

test('05 AC-66: a run with no route forks a fresh base in default-prompt mode', async () => {
  const e = setup();
  const built = await warm(e.ctx(), { project: e.project, route: 'fork', mode: 'default' });
  const r = await runTask(e.ctx(), { project: e.project }, 'task');
  assert.equal(r.record.route, 'fork');
  assert.equal(r.record.mode, 'default');
  assert.equal(r.record.base, 'with-base');
  assert.equal(r.record.key, built.key);
  assert.equal(r.record.fromSession, built.warmSession);
});

test('05 AC-67: the system-prompt option keeps the system-prompt route', () => {
  const e = setup();
  const r = e.cli(['run', '--project', e.project, '--route', 'system-prompt', 'task']);
  assert.equal(r.code, 0, r.stderr);
  const run = e.records().find((x) => x.kind === 'run');
  assert.equal(run?.route, 'system-prompt');
  assert.ok(e.calls()[0].args.includes('--append-system-prompt-file'));
  assert.deepEqual(Object.keys(new Registry(e.home).load().bases), []);
});

test('05 AC-68: the first single run of the hour builds a base and forks its warm-up', () => {
  const e = setup();
  const r = e.cli(['run', '--project', e.project, 'only task']);
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(kinds(e), ['build', 'warmup', 'run']);
  const [, warmup, run] = e.records();
  assert.equal(run.route, 'fork');
  assert.equal(run.mode, 'default');
  assert.equal(run.base, 'with-base');
  assert.equal(run.fromSession, warmup.session);
});

test('05 AC-69: a fan-out with no route builds one base, warms it once and forks every task', () => {
  const e = setup();
  const r = e.cli(['run', '--project', e.project, '--tasks', tasksFile(e, ['a', 'b', 'c'])]);
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(kinds(e), ['build', 'warmup', 'run', 'run', 'run']);
  const warmup = e.records()[1];
  for (const run of e.records().filter((x) => x.kind === 'run')) {
    assert.equal(run.mode, 'default');
    assert.equal(run.fromSession, warmup.session);
  }
});

test('05 AC-70: without the per-machine-sections setting, a run with no route falls back to the system-prompt route', async () => {
  const e = setup({ excludeDynamic: false });
  const lines: string[] = [];
  const r = await runTask(e.ctx({ log: (m: string) => lines.push(m) }), { project: e.project }, 'task');
  assert.equal(r.ok, true);
  assert.equal(r.record.route, 'system-prompt');
  assert.equal(r.record.note, FORK_ROUTE_NOTE);
  assert.equal(lines.filter((l) => l.includes('excludeDynamicSystemPromptSections')).length, 1);
  assert.deepEqual(Object.keys(new Registry(e.home).load().bases), []);
});

test('05 AC-71: without the per-machine-sections setting, default-prompt mode named by the caller is still refused', () => {
  const e = setup({ excludeDynamic: false });
  for (const args of [['--mode', 'default'], ['--route', 'fork', '--mode', 'default']]) {
    const r = e.cli(['run', '--project', e.project, ...args, 'task']);
    assert.notEqual(r.code, 0);
    assert.match(r.stderr, /excludeDynamicSystemPromptSections/);
  }
  assert.equal(e.calls().length, 0);
});

test('05 AC-72: a mode without a route runs on the fork route', () => {
  const e = setup();
  const r = e.cli(['run', '--project', e.project, '--mode', 'fixed', '--uses', '2', 'task']);
  assert.equal(r.code, 0, r.stderr);
  const run = e.records().find((x) => x.kind === 'run');
  assert.equal(run?.route, 'fork');
  assert.equal(run?.mode, 'fixed');
});

test('05 AC-73: a warm with no route builds the base that the next run forks', () => {
  const e = setup();
  const w = e.cli(['warm', '--project', e.project]);
  assert.equal(w.code, 0, w.stderr);
  const r = e.cli(['run', '--project', e.project, 'task']);
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(kinds(e), ['build', 'warmup', 'run']);
  const [build, warmup, run] = e.records();
  assert.equal(build.mode, 'default');
  assert.equal(run.key, build.key);
  assert.equal(run.fromSession, warmup.session);
});

test('05 AC-74: an MCP run with no route forks with the read-only profile', async () => {
  const e = setup();
  e.writeConfig({ projects: { [e.project]: { packet: ['AGENTS.md', 'docs/master-prd.md'], profile: 'card' } } });
  const server = new McpServer(e.ctx());
  const res = await server.callTool('cache_run', { project: e.project, tasks: ['m1', 'm2'] });
  assert.notEqual(res.isError, true);
  const body = JSON.parse(res.content[0].text) as { results: Array<{ record: { route: string; mode: string; profile: string; fromSession: string } }> };
  assert.equal(body.results.length, 2);
  const warmup = e.records().find((x) => x.kind === 'warmup');
  for (const { record } of body.results) {
    assert.equal(record.route, 'fork');
    assert.equal(record.mode, 'default');
    assert.equal(record.profile, 'read-only');
    assert.equal(record.fromSession, warmup?.session);
  }
  assert.equal(e.records().filter((x) => x.kind === 'build').length, 1);
  const forkArgs = e.calls().at(-1)!.args as string[];
  assert.equal(forkArgs[forkArgs.indexOf('--permission-mode') + 1], BUILTIN_PROFILES[READ_ONLY].permissionMode);
  assert.ok(!forkArgs.includes('Edit'));
});

test('05 AC-76: a run with one expected use builds no base', () => {
  const e = setup();
  const r = e.cli(['run', '--project', e.project, '--uses', '1', 'task']);
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(kinds(e), ['run']);
  assert.equal(e.records()[0].base, 'no-base');
  assert.equal(e.records()[0].route, 'fork');
  assert.deepEqual(Object.keys(new Registry(e.home).load().bases), []);
});

test('05 AC-77: the fallback line goes to standard error, not to the JSON output', () => {
  const e = setup({ excludeDynamic: false });
  const r = e.cli(['run', '--project', e.project, '--json', 'task']);
  assert.equal(r.code, 0, r.stderr);
  const [out] = JSON.parse(r.stdout) as Array<{ record: { route: string; note: string } }>;
  assert.equal(out.record.route, 'system-prompt');
  assert.equal(out.record.note, FORK_ROUTE_NOTE);
  assert.match(r.stderr, /excludeDynamicSystemPromptSections/);
  assert.doesNotMatch(r.stdout, /running on the system-prompt route/);
});

test('05 AC-78: without the per-machine-sections setting, a warm with no route sends the system-prompt warm-up', () => {
  const e = setup({ excludeDynamic: false });
  const r = e.cli(['warm', '--project', e.project]);
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(kinds(e), ['warmup']);
  assert.equal(e.records()[0].route, 'system-prompt');
  assert.equal(e.records()[0].note, FORK_ROUTE_NOTE);
  assert.deepEqual(Object.keys(new Registry(e.home).load().bases), []);
});

test('05 AC-79: the fork option without a mode keeps fixed-prompt mode', () => {
  const e = setup();
  const r = e.cli(['run', '--project', e.project, '--route', 'fork', '--uses', '2', 'task']);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(e.records().find((x) => x.kind === 'build')?.mode, 'fixed');
});

test('05 AC-80: the fallback note is kept next to a failed warm-up note', async () => {
  const e = setup({ excludeDynamic: false });
  process.env.FAKE_FAIL_WARMUPS = '99';
  try {
    const results = await runTasks(e.ctx(), { project: e.project }, ['t1', 't2']);
    assert.equal(results.length, 2);
    for (const r of results) {
      assert.match(r.record.note ?? '', /warm-up failed/);
      assert.match(r.record.note ?? '', new RegExp(FORK_ROUTE_NOTE));
    }
  } finally {
    delete process.env.FAKE_FAIL_WARMUPS;
  }
});

test('05 AC-81: a default-route run keeps the developer own MCP servers and hooks', () => {
  const e = setup();
  fs.writeFileSync(
    path.join(e.env.CLAUDE_CONFIG_DIR, 'settings.json'),
    JSON.stringify({
      excludeDynamicSystemPromptSections: true,
      hooks: { Stop: [{ hooks: [{ type: 'command', command: 'true' }] }] },
    }),
  );
  fs.writeFileSync(path.join(e.project, '.mcp.json'), JSON.stringify({ mcpServers: { mine: { command: 'true' } } }));
  const r = e.cli(['run', '--project', e.project, 'task']);
  assert.equal(r.code, 0, r.stderr);
  assert.ok(e.calls().length > 0);
  for (const c of e.calls()) {
    const args = c.args as string[];
    assert.ok(!args.includes('--setting-sources'), args.join(' '));
    assert.ok(!args.includes('--strict-mcp-config'), args.join(' '));
    assert.ok(!args.includes('--system-prompt'), args.join(' '));
  }
});

test('05 AC-82: a fresh base is forked with no new warm-up', async () => {
  const e = setup();
  const t0 = Date.now() - 10 * 60_000;
  await warm(e.ctx({ now: () => t0 }), { project: e.project });
  const before = e.records().length;
  const results = await runTasks(e.ctx(), { project: e.project }, ['a', 'b']);
  const after = e.records().slice(before);
  assert.deepEqual(after.map((r) => r.kind), ['run', 'run']);
  const warmup = e.records().find((x) => x.kind === 'warmup');
  for (const r of results) assert.equal(r.record.fromSession, warmup?.session);
});

test('05 AC-83: one expected use with three tasks still builds and runs every task', () => {
  const e = setup();
  const r = e.cli(['run', '--project', e.project, '--uses', '1', '--tasks', tasksFile(e, ['a', 'b', 'c'])]);
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(kinds(e), ['build', 'warmup', 'run', 'run', 'run']);
});

test('05 AC-84: a one-task list builds as a single task does', () => {
  const e = setup();
  const r = e.cli(['run', '--project', e.project, '--tasks', tasksFile(e, ['only'])]);
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(kinds(e), ['build', 'warmup', 'run']);
  const [, warmup, run] = e.records();
  assert.equal(run.fromSession, warmup.session);
});

test('05 AC-85: a one-task list with one expected use builds no base', () => {
  const e = setup();
  const r = e.cli(['run', '--project', e.project, '--uses', '1', '--tasks', tasksFile(e, ['only'])]);
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(kinds(e), ['run']);
  assert.equal(e.records()[0].base, 'no-base');
  assert.equal(engineCalls(e), 1);
});

test('open --help prints the usage and starts nothing', () => {
  const e = setup();
  for (const flag of ['--help', '-h']) {
    const r = e.cli(['open', '--project', e.project, flag]);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /faber-cache open/);
  }
  assert.equal(e.calls().length, 0);
  assert.deepEqual(e.records(), []);
});
