import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { spawn } from 'node:child_process';
import { McpServer, MCP_TOOLS } from '../src/mcp.js';
import { runTask, warm } from '../src/core.js';
import { doctor } from '../src/doctor.js';
import { breakEven, loadMeasured } from '../src/measured.js';
import { computeStats, formatStatsRow } from '../src/stats.js';
import { appendRecord, RunRecord } from '../src/records.js';
import { Registry } from '../src/registry.js';
import { resetVersionCache } from '../src/engines/claude.js';
import { CLI, engineCalls, measuredFile, setup, withConfig } from './helpers.js';

function payload(r: { content: Array<{ text: string }> }): any {
  return JSON.parse(r.content[0].text);
}

// Group H: MCP server

test('AC-30: the MCP server lists the four tools over stdio', async () => {
  const e = setup();
  const child = spawn(process.execPath, [CLI, 'mcp'], { env: { ...process.env, ...e.env } });
  const lines: string[] = [];
  let buf = '';
  child.stdout.setEncoding('utf8');
  const got = new Promise<void>((resolve) => {
    child.stdout.on('data', (c: string) => {
      buf += c;
      const parts = buf.split('\n');
      buf = parts.pop() ?? '';
      lines.push(...parts.filter(Boolean));
      if (lines.length >= 2) resolve();
    });
  });
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }) + '\n');
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }) + '\n');
  await got;
  child.stdin.end();
  const list = JSON.parse(lines[1]);
  assert.deepEqual(list.result.tools.map((t: { name: string }) => t.name), ['cache_status', 'cache_warm', 'cache_run', 'cache_open_command']);
  assert.equal(MCP_TOOLS.length, 4);
});

test('AC-31: cache_run returns replies and records', async () => {
  const e = setup();
  const server = new McpServer(e.ctx());
  const r = await server.callTool('cache_run', { project: e.project, route: 'fork', tasks: ['one', 'two'] });
  const body = payload(r);
  assert.equal(body.results.length, 2);
  for (const x of body.results) {
    assert.equal(x.reply, 'ok');
    assert.ok(x.record.readShare >= 0.9);
  }
});

test('AC-32: cache_run from inside a fork is refused', async () => {
  const e = setup();
  process.env.FABER_CACHE_DEPTH = '1';
  try {
    const r = await new McpServer(e.ctx()).callTool('cache_run', { project: e.project, tasks: ['x'] });
    assert.equal(r.isError, true);
    assert.match(r.content[0].text, /nested/);
    assert.equal(e.calls().length, 0);
  } finally {
    delete process.env.FABER_CACHE_DEPTH;
  }
});

test('forks are started with a depth marker', async () => {
  const e = setup();
  await runTask(e.ctx(), { project: e.project, route: 'fork', uses: 3 }, 'task');
  for (const c of e.calls().filter((x) => x.args[0] === '-p')) assert.equal(c.depth, '1');
});

test('AC-33: cache_run stays read-only whatever the project config says', async () => {
  const e = setup();
  e.writeConfig({ projects: { [e.project]: { packet: ['AGENTS.md', 'docs/master-prd.md'], profile: 'card' } } });
  fs.writeFileSync(path.join(e.project, 'target.txt'), 'original\n');
  const r = await new McpServer(e.ctx()).callTool('cache_run', { project: e.project, tasks: ['EDIT target.txt'] });
  const body = payload(r);
  assert.equal(fs.readFileSync(path.join(e.project, 'target.txt'), 'utf8'), 'original\n');
  assert.equal(body.results[0].record.profile, 'read-only');
});

test('AC-34: a timed-out cache_run stops its child processes', async () => {
  const e = setup();
  await warm(e.ctx(), { project: e.project, route: 'fork', forceReadOnly: true });
  process.env.FAKE_DELAY_MS = '20000';
  const ctx = withConfig(e, { limits: { mcpTimeoutSec: 0.5 } as never });
  const server = new McpServer(ctx);
  const t0 = Date.now();
  const r = await server.callTool('cache_run', { project: e.project, route: 'fork', tasks: ['slow one', 'slow two'] });
  assert.ok(Date.now() - t0 < 10_000);
  const body = payload(r);
  assert.deepEqual(body.stopped.sort(), ['slow one', 'slow two']);
  await new Promise((res) => setTimeout(res, 300));
  for (const c of e.calls().filter((x) => x.stdin.startsWith('slow'))) assert.throws(() => process.kill(c.pid, 0));
});

test('AC-35: calling every MCP tool deletes nothing', async () => {
  const e = setup();
  const entry = await warm(e.ctx(), { project: e.project, route: 'fork', forceReadOnly: true });
  for (const t of ['a', 'b', 'c', 'd']) await runTask(e.ctx(), { project: e.project, route: 'fork' }, t);
  const before = e.records().length;
  const server = new McpServer(e.ctx());
  await server.callTool('cache_status', { project: e.project, route: 'fork' });
  await server.callTool('cache_warm', { project: e.project, route: 'fork' });
  await server.callTool('cache_run', { project: e.project, route: 'fork', tasks: ['x'] });
  await server.callTool('cache_open_command', { project: e.project, route: 'fork' });
  assert.ok(new Registry(e.home).get(entry.key));
  assert.ok(entry.baseSession && fs.existsSync(path.join(e.fakeDir, 'sessions', `${entry.baseSession}.json`)));
  assert.ok(e.records().length >= before);
});

test('AC-51: a cache_run over the task limit is refused whole', async () => {
  const e = setup();
  const r = await new McpServer(e.ctx()).callTool('cache_run', { project: e.project, tasks: ['1', '2', '3', '4', '5', '6'] });
  assert.equal(r.isError, true);
  assert.match(r.content[0].text, /at most 5/);
  assert.equal(engineCalls(e), 0);
});

// Group I: stats and doctor

test('AC-38: stats show read share, base and warm-up costs, and tokens saved', async () => {
  const e = setup();
  await warm(e.ctx(), { project: e.project, route: 'fork', mode: 'default' });
  for (const t of ['a', 'b', 'c', 'd', 'e']) await runTask(e.ctx(), { project: e.project, route: 'fork', mode: 'default' }, t);
  const r = e.cli(['stats', '--project', e.project, '--json']);
  const [row] = JSON.parse(r.stdout);
  assert.equal(row.runs, 5);
  assert.ok(row.meanReadShare >= 0.9);
  assert.ok(row.buildCacheWrite > 0);
  assert.ok(row.warmupCacheWrite > 0);
  assert.ok(row.savedTokens > 0);
  assert.ok(row.savedEquivalents > 0);
  assert.ok(row.savedShare > 0 && row.savedShare < 1);
  const text = e.cli(['stats', '--project', e.project]);
  assert.match(text.stdout, /runs: +5, 5 of them started from the warm base; 1 base build, 1 warm-up/);
  assert.match(text.stdout, /saved: +at least \d+ input-token equivalents \(\d+%\)/);
});

test('stats price the saving in dollars from the cost of runs that resume nothing', () => {
  const e = setup();
  // One base build of 20K written for one hour, priced by the engine at $0.004; six forks that read it.
  appendRecord(e.home, rec({ kind: 'build', costUsd: 0.004, total: { input: 0, cacheWrite: 20000, cacheWrite1h: 20000, cacheRead: 0, output: 0 } }));
  for (let i = 0; i < 6; i++) {
    const u = { input: 2, cacheWrite: 1000, cacheWrite1h: 1000, cacheRead: 20000, output: 100 };
    appendRecord(e.home, rec({ kind: 'run', readShare: 0.95, first: u, total: u }));
  }
  const [row] = computeStats(e.home);
  // paid: 40,000 + 6 x (2 + 2,000 + 2,000 + 500) = 67,012; saved: 6 x 18,000 - 40,000 = 68,000.
  assert.equal(row.paidEquivalents, 67012);
  assert.equal(row.savedEquivalents, 68000);
  assert.equal(row.savedShare, 0.504);
  assert.equal(row.paidUsd, 0.0067);
  assert.equal(row.savedUsd, 0.0068);
  assert.match(formatStatsRow(row), /saved: +at least \$0\.0068 \(50%\)/);
});

test('stats say when one base has not paid back yet', () => {
  const e = setup();
  appendRecord(e.home, rec({ kind: 'build', total: { input: 0, cacheWrite: 20000, cacheWrite1h: 20000, cacheRead: 0, output: 0 } }));
  const u = { input: 2, cacheWrite: 1000, cacheRead: 20000, output: 10 };
  appendRecord(e.home, rec({ kind: 'run', readShare: 0.95, first: u, total: u }));
  const [row] = computeStats(e.home);
  assert.ok(row.savedEquivalents < 0);
  assert.match(formatStatsRow(row), /too few runs per base so far/);
});

test('doctor judges a measurement against the configured bar', () => {
  const e = setup();
  const agy = (m: string | undefined) => doctor(e.home, Number(m)).modes.find((x) => x.engine === 'agy' && x.mode === 'prefix')?.state;
  process.env.FABER_CACHE_MEASURED = measuredFile(e, {
    agy: {
      prefix: {
        engineVersion: '1.5.20', date: '2026-11-29', model: 'm', tools: 'read-only', complete: true, needsWarmup: false,
        build: { input: 20000, cacheWrite: 0, cacheRead: 0 }, warmup: null, fork: { cacheRead: 17000, tailWrite: 0 }, readShare: 0.85,
      },
    },
  });
  try {
    assert.equal(agy('0.9'), 'no cache guarantee');
    assert.equal(agy('0.8'), 'measured');
  } finally {
    delete process.env.FABER_CACHE_MEASURED;
  }
});

function rec(over: Partial<RunRecord>): RunRecord {
  return {
    at: new Date().toISOString(), kind: 'run', project: '/p', profile: 'read-only', mode: 'fixed', engine: 'claude',
    engineVersion: '2.1.330', model: 'sonnet', tools: 'Read,Glob,Grep', key: 'k1', fromSession: null, session: null,
    base: 'with-base', first: null, total: null, refPrefix: null, readShare: null, ownTokens: null, cacheMiss: false, outcome: 'ok',
    ...over,
  };
}

test('AC-39: doctor names what differs for a cache miss', () => {
  const e = setup();
  appendRecord(e.home, rec({ kind: 'build', session: 'base-1' }));
  appendRecord(e.home, rec({ kind: 'run', fromSession: 'base-1', session: 'f1', tools: 'Read,Glob,Grep,Bash', readShare: 0.4, cacheMiss: true }));
  const d = doctor(e.home);
  assert.equal(d.misses.length, 1);
  assert.match(d.misses[0].differs.join(' '), /tool set/);
});

test('AC-40: text added at fork time is counted as the fork own tokens', async () => {
  const e = setup();
  await warm(e.ctx(), { project: e.project, route: 'fork' });
  const r = await runTask(e.ctx(), { project: e.project, route: 'fork' }, 'a task with some extra text added at fork time, as a hook would');
  assert.ok((r.record.readShare ?? 0) >= 0.9);
  assert.equal(r.record.ownTokens, (r.record.first?.input ?? 0) + (r.record.first?.cacheWrite ?? 0));
  assert.ok((r.record.ownTokens ?? 0) > 0);
});

test('AC-28: a missing engine is named by doctor', () => {
  const e = setup();
  const r = e.cli(['doctor', '--json']);
  const d = JSON.parse(r.stdout);
  const codex = d.engines.find((x: { engine: string }) => x.engine === 'codex');
  assert.equal(codex.installed, false);
  const claude = d.engines.find((x: { engine: string }) => x.engine === 'claude');
  assert.equal(claude.installed, true);
  assert.equal(claude.loggedIn, true);
});

test('doctor reports a logged-out engine', () => {
  const e = setup();
  const d = JSON.parse(e.cli(['doctor', '--json'], { FAKE_LOGGED_OUT: '1' }).stdout);
  assert.match(d.engines[0].message, /auth login/);
});

test('AC-43: an unmeasured mode is listed as unmeasured', () => {
  const e = setup();
  const d = doctor(e.home);
  assert.equal(d.modes.find((m) => m.engine === 'codex' && m.mode === 'fork')?.state, 'unmeasured');
});

test('AC-44: a measurement sets the warm-up flag and break-even count', () => {
  const e = setup();
  const shipped = loadMeasured();
  const fixed = shipped.claude.fixed;
  process.env.FABER_CACHE_MEASURED = measuredFile(e, { claude: { fixed } });
  const d = doctor(e.home);
  const m = d.modes.find((x) => x.mode === 'fixed');
  assert.equal(m?.needsWarmup, false);
  assert.ok(Number.isInteger(m?.breakEven) && (m?.breakEven ?? 0) >= 1);
  assert.equal(breakEven(fixed), 1);
  assert.equal(breakEven(shipped.claude.default), 2);
  delete process.env.FABER_CACHE_MEASURED;
});

test('AC-56: a new engine version whose forks miss the bar marks the mode re-check', () => {
  const e = setup();
  process.env.FAKE_VERSION = '2.1.400';
  resetVersionCache();
  appendRecord(e.home, rec({ engineVersion: '2.1.400', cacheMiss: true, readShare: 0.5 }));
  const m = doctor(e.home).modes.find((x) => x.engine === 'claude' && x.mode === 'fixed');
  assert.equal(m?.state, 're-check');
  assert.match(m?.note ?? '', /2\.1\.400/);
});

test('a new major engine version marks measured modes re-check', () => {
  const e = setup();
  process.env.FAKE_VERSION = '3.0.0';
  resetVersionCache();
  const m = doctor(e.home).modes.find((x) => x.engine === 'claude' && x.mode === 'default');
  assert.equal(m?.state, 're-check');
});

test('unbuilt engines (codex) are refused with a message', () => {
  const e = setup();
  const r = e.cli(['run', '--project', e.project, '--engine', 'codex', 'task']);
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /codex/i);
});

test('AC-59..AC-62: the model command', () => {
  const e = setup();
  const cfg = () => JSON.parse(fs.readFileSync(path.join(e.home, 'config.json'), 'utf8'));
  let r = e.cli(['model', 'opus'], {}, '', e.project);
  assert.equal(r.code, 0);
  assert.equal(cfg().model, 'opus');
  assert.match(r.stdout, /in effect: opus/);
  assert.match(r.stdout, /own base/);
  r = e.cli(['model', 'haiku', '--project', e.project]);
  assert.equal(cfg().model, 'opus');
  assert.equal(cfg().projects[path.resolve(e.project)].model, 'haiku');
  assert.match(e.cli(['model', '--project', e.project]).stdout, /in effect: haiku/);
  r = e.cli(['model', '--unset', '--project', e.project]);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /in effect: opus/);
  const before = fs.readFileSync(path.join(e.home, 'config.json'), 'utf8');
  assert.notEqual(e.cli(['model', 'opus; rm']).code, 0);
  assert.notEqual(e.cli(['model', '--unset']).code, 0);
  assert.equal(fs.readFileSync(path.join(e.home, 'config.json'), 'utf8'), before);
});
