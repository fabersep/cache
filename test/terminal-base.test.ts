// Feature 11: terminal base route and keep-warm (docs/features/11-terminal-base-route).
import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Config, DEFAULTS } from '../src/config.js';
import { status } from '../src/core.js';
import { McpServer } from '../src/mcp.js';
import { runClaude, RunOptions, EngineRun } from '../src/engines/claude.js';
import {
  applyKeepWarm,
  parseKeepWarm,
  prepareTerminal,
  recordForkFirstRequest,
  stopTerminalWatchers,
  terminalRecord,
  TerminalStore,
  TERMINAL_PING_MESSAGE,
  TERMINAL_WARMUP_MESSAGE,
} from '../src/terminal-base.js';
import { openCommands, openTerminal, OpenTerminalDeps } from '../src/terminal-open.js';
import { terminalLockFile, TerminalKeepWarmWatcher } from '../src/terminal-watcher.js';
import { terminalBandLine } from '../src/terminal-status.js';
import { acquire, unlock } from '../src/lock.js';
import { startDesktopBase } from '../src/desktop-base.js';
import { DesktopKeepWarmWatcher } from '../src/desktop-watcher.js';
import { buildReport } from '../src/report.js';
import { Env, setup } from './helpers.js';

const MIN = 60_000;
const T0 = new Date(2026, 11, 14, 9, 0, 0, 0).getTime();

interface Harness {
  deps: OpenTerminalDeps;
  said: string[];
  launches: Array<{ args: string[]; cwd: string }>;
  spawned: Array<{ key: string; owner: string }>;
  asked: string[];
  setNow: (ms: number) => void;
}

function harness(e: Env, all: Omit<Partial<OpenTerminalDeps>, 'config'> & { config?: Record<string, unknown>; answer?: string } = {}): Harness {
  const { config: cfgOver, answer, ...over } = all;
  let now = T0;
  const said: string[] = [];
  const launches: Array<{ args: string[]; cwd: string }> = [];
  const spawned: Array<{ key: string; owner: string }> = [];
  const asked: string[] = [];
  const base = e.ctx().config;
  const config: Config = { ...base, ...(cfgOver ?? {}), limits: { ...base.limits, lockWaitSec: 30 } } as Config;
  const deps: OpenTerminalDeps = {
    home: e.home,
    config,
    now: () => now,
    runner: runClaude,
    say: (l) => said.push(l),
    isTTY: false,
    ask: async (q) => {
      asked.push(q);
      return answer ?? '';
    },
    sessionExists: (_p, s) => fs.existsSync(path.join(e.fakeDir, 'sessions', `${s}.json`)),
    spawnWatcher: (key, owner) => {
      spawned.push({ key, owner });
      return null;
    },
    launch: async (_bin, args, cwd) => {
      launches.push({ args, cwd });
      return 0;
    },
    platform: 'darwin',
    ...over,
  };
  return { deps, said, launches, spawned, asked, setNow: (ms) => (now = ms) };
}

const builds = (e: Env) => e.calls().filter((c) => c.args.includes('-p') && !c.args.includes('--resume'));
const pings = (e: Env) => e.calls().filter((c) => c.args.includes('-p') && c.args.includes('--resume') && c.stdin !== TERMINAL_WARMUP_MESSAGE);
const warmups = (e: Env) => e.calls().filter((c) => c.args.includes('-p') && c.stdin === TERMINAL_WARMUP_MESSAGE);
const resumed = (args: string[]) => args[args.indexOf('--resume') + 1];
const store = (e: Env) => new TerminalStore(e.home);

// Group A: terminal base route

test('11 AC-01, AC-09: the first open builds one recorded base and forks it', async () => {
  const e = setup();
  const h = harness(e);
  const r = await openTerminal({ project: e.project }, {}, h.deps);
  assert.equal(r.code, 0);
  assert.equal(builds(e).length, 1);
  assert.equal(h.launches.length, 1);
  const args = h.launches[0].args;
  assert.ok(args.includes('--fork-session'));
  assert.equal(resumed(args), r.base!.session);
  const build = e.records().filter((x) => x.kind === 'build');
  assert.equal(build.length, 1);
  assert.equal(build[0].key, r.prepared.key);
  assert.equal(build[0].route, 'terminal-base');
  assert.equal(typeof build[0].first?.cacheWrite, 'number');
  assert.equal(typeof build[0].first?.cacheRead, 'number');
  assert.equal(typeof build[0].first?.input, 'number');
});

test('11 AC-88: a new base gets one warm-up resume with the build flags before any fork; a failed warm-up keeps the base', async () => {
  const e = setup();
  const h = harness(e);
  const r = await openTerminal({ project: e.project }, {}, h.deps);
  const session = r.base!.session;
  const w = warmups(e);
  assert.equal(w.length, 1);
  assert.equal(resumed(w[0].args), session);
  assert.ok(!w[0].args.includes('--fork-session'), 'the warm-up resumes the base itself');
  // Same flags as the build, plus only the resume of the new base.
  const b = builds(e)[0].args;
  assert.deepEqual(w[0].args.slice(0, w[0].args.indexOf('--resume')), b);
  const calls = e.calls();
  assert.ok(calls.findIndex((c) => c.stdin === TERMINAL_WARMUP_MESSAGE) > calls.findIndex((c) => c.args.includes('-p') && !c.args.includes('--resume')), 'warm-up runs after the build');
  assert.equal(h.launches.length, 1, 'the fork starts after the warm-up');
  const rec = e.records().filter((x) => x.kind === 'warmup');
  assert.equal(rec.length, 1);
  assert.equal(rec[0].fromSession, session);
  assert.equal(rec[0].outcome, 'ok');
  assert.equal(rec[0].costUsd, undefined, 'resumed warm-up omits costUsd');
  assert.equal(typeof store(e).base(session)?.warmup?.cacheWrite, 'number');
  assert.equal(pings(e).length, 0, 'a warm-up is not a keep-warm ping');

  // A failed warm-up keeps the base: it is recorded and the fork still starts.
  const e2 = setup();
  const failWarmup = async (o: RunOptions): Promise<EngineRun> =>
    o.stdin === TERMINAL_WARMUP_MESSAGE
      ? { reply: '', session: null, first: null, total: null, turns: 0, ok: false, error: 'engine down', resumeError: false, stopped: false }
      : runClaude(o);
  const h2 = harness(e2, { runner: failWarmup });
  const r2 = await openTerminal({ project: e2.project }, {}, h2.deps);
  assert.equal(r2.code, 0);
  assert.equal(h2.launches.length, 1);
  assert.equal(store(e2).base(r2.base!.session)?.status, 'current');
  assert.equal(store(e2).base(r2.base!.session)?.warmup, null);
  assert.equal(e2.records().filter((x) => x.kind === 'warmup' && x.outcome === 'error').length, 1);
});

test('11 AC-02, AC-63: a later open forks the current base without a build and records the launch', async () => {
  const e = setup();
  const h = harness(e);
  const first = await openTerminal({ project: e.project }, {}, h.deps);
  h.setNow(T0 + 20 * MIN);
  const second = await openTerminal({ project: e.project }, {}, h.deps);
  assert.equal(builds(e).length, 1);
  assert.equal(second.base!.session, first.base!.session);
  assert.equal(resumed(h.launches[1].args), first.base!.session);
  const opens = e.records().filter((x) => x.kind === 'open');
  assert.equal(opens.length, 2);
  assert.equal(opens[1].key, first.prepared.key);
  assert.equal(opens[1].fromSession, first.base!.session);
});

test('11 AC-03: the base carries the packet and excludes its own files for that run only', async () => {
  const e = setup();
  const settings = path.join(e.env.CLAUDE_CONFIG_DIR, 'settings.json');
  const before = fs.readFileSync(settings, 'utf8');
  await openTerminal({ project: e.project }, {}, harness(e).deps);
  const b = builds(e)[0].args;
  assert.ok(fs.existsSync(b[b.indexOf('--append-system-prompt-file') + 1]));
  const perRun = JSON.parse(b[b.indexOf('--settings') + 1]) as { claudeMdExcludes: string[] };
  assert.ok(perRun.claudeMdExcludes.includes(path.resolve(e.project, 'AGENTS.md')));
  assert.equal(fs.readFileSync(settings, 'utf8'), before);
});

test('11 AC-04, AC-47: open --route system-prompt and --route fork are refused', () => {
  const e = setup();
  const sp = e.cli(['open', '--project', e.project, '--route', 'system-prompt']);
  assert.notEqual(sp.code, 0);
  assert.match(sp.stderr, /fresh-session route for open was replaced by the terminal base route/);
  const fk = e.cli(['open', '--project', e.project, '--route', 'fork']);
  assert.notEqual(fk.code, 0);
  assert.match(fk.stderr, /open has only the terminal base route/);
  assert.equal(e.calls().length, 0);
  assert.ok(!fs.existsSync(path.join(e.home, 'terminal-bases.json')));
});

test('11 AC-05: five parallel opens on a cold key build one base', async () => {
  const e = setup();
  const h = harness(e);
  const all = await Promise.all([1, 2, 3, 4, 5].map(() => openTerminal({ project: e.project }, {}, h.deps)));
  assert.equal(builds(e).length, 1);
  assert.equal(new Set(all.map((r) => r.base!.session)).size, 1);
  assert.equal(h.launches.length, 5);
  assert.equal(h.spawned.length, 1, 'one watcher');
});

test('11 AC-06: another model gets its own base', async () => {
  const e = setup();
  const h = harness(e);
  const a = await openTerminal({ project: e.project, model: 'sonnet' }, {}, h.deps);
  const b = await openTerminal({ project: e.project, model: 'haiku' }, {}, h.deps);
  assert.notEqual(a.prepared.key, b.prepared.key);
  assert.equal(builds(e).length, 2);
  assert.equal(store(e).base(a.base!.session)?.status, 'current');
});

test('11 AC-07: a build that fails twice starts nothing', async () => {
  const e = setup();
  const failing = async (_o: RunOptions): Promise<EngineRun> => ({ reply: '', session: null, first: null, total: null, turns: 0, ok: false, error: 'engine down', resumeError: false, stopped: false });
  const h = harness(e, { runner: failing });
  const r = await openTerminal({ project: e.project }, {}, h.deps);
  assert.equal(r.code, 1);
  assert.equal(h.launches.length, 0);
  assert.equal(e.records().filter((x) => x.kind === 'build').length, 2);
  assert.ok(h.said.some((l) => /failed twice.*engine down/.test(l)));
});

test('11 AC-08, AC-60, AC-66: a missing base is rebuilt once; the old session stays; a second terminal forks the new one', async () => {
  const e = setup();
  const h = harness(e);
  const first = await openTerminal({ project: e.project }, {}, h.deps);
  const old = first.base!.session;
  h.deps.sessionExists = (_p, s) => s !== old && fs.existsSync(path.join(e.fakeDir, 'sessions', `${s}.json`));
  h.setNow(T0 + 10 * MIN);
  const a = await openTerminal({ project: e.project }, {}, h.deps);
  const b = await openTerminal({ project: e.project }, {}, h.deps);
  assert.notEqual(a.base!.session, old);
  assert.equal(b.base!.session, a.base!.session);
  assert.equal(builds(e).length, 2);
  assert.ok(h.said.some((l) => l.startsWith('expired: rebuilding base') && l.includes(old)));
  assert.ok(fs.existsSync(path.join(e.fakeDir, 'sessions', `${old}.json`)), 'old session not deleted');
  assert.equal(store(e).base(old)?.status, 'gone');
});

test('11 AC-48: with --confirm, a cancel during recovery starts nothing', async () => {
  const e = setup();
  const h = harness(e);
  const first = await openTerminal({ project: e.project }, {}, h.deps);
  const old = first.base!.session;
  const h2 = harness(e, { isTTY: true, answer: 'c', sessionExists: () => false });
  h2.setNow(T0 + 10 * MIN);
  const r = await openTerminal({ project: e.project }, { confirm: true }, h2.deps);
  assert.equal(r.code, 0);
  assert.equal(h2.launches.length, 0);
  assert.equal(builds(e).length, 1);
  assert.equal(store(e).base(old)?.status, 'gone');
  assert.ok(e.records().some((x) => x.kind === 'open' && x.outcome === 'error' && x.fromSession === old));
});

test('11 AC-10: open --print prints build and fork and creates nothing', () => {
  const e = setup();
  const r = e.cli(['open', '--project', e.project, '--print']);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.stdout.trim().split('\n').length, 3, 'build, warm-up resume, fork');
  assert.equal(e.calls().length, 0);
  assert.equal(e.records().length, 0);
  assert.ok(!fs.existsSync(path.join(e.home, 'terminal-bases.json')));
});

// Group B: lifetime

test('11 AC-11, AC-16: an expired base is rebuilt without a question', async () => {
  const e = setup();
  const h = harness(e, { isTTY: true });
  const first = await openTerminal({ project: e.project }, { keepWarm: 'off' }, h.deps);
  h.setNow(T0 + 70 * MIN);
  const r = await openTerminal({ project: e.project }, { keepWarm: 'off' }, h.deps);
  assert.notEqual(r.base!.session, first.base!.session);
  assert.equal(resumed(h.launches[1].args), r.base!.session);
  assert.ok(h.said.some((l) => l.startsWith('expired: rebuilding base (last read')));
  assert.equal(h.asked.length, 0);
});

test('11 AC-12: a changed packet rebuilds the base', async () => {
  const e = setup();
  const h = harness(e);
  const first = await openTerminal({ project: e.project }, {}, h.deps);
  fs.appendFileSync(path.join(e.project, 'AGENTS.md'), '\nNew rule.\n');
  h.setNow(T0 + 5 * MIN);
  const r = await openTerminal({ project: e.project }, {}, h.deps);
  assert.notEqual(r.base!.session, first.base!.session);
  assert.ok(h.said.some((l) => l.startsWith('packet changed: rebuilding base (AGENTS.md)')));
});

test('11 AC-13, AC-53: only a fork first request of that base moves its last read', async () => {
  const e = setup();
  const h = harness(e);
  const old = await openTerminal({ project: e.project }, { keepWarm: 'off' }, h.deps);
  h.setNow(T0 + 70 * MIN);
  const fresh = await openTerminal({ project: e.project }, { keepWarm: 'off' }, h.deps);
  const usage = { input: 2, cacheWrite: 100, cacheRead: 5000, output: 1 };
  recordForkFirstRequest(e.home, old.base!.session, usage, T0 + 80 * MIN);
  assert.equal(store(e).base(fresh.base!.session)?.lastReadAt, new Date(T0 + 70 * MIN).toISOString());
  recordForkFirstRequest(e.home, fresh.base!.session, usage, T0 + 75 * MIN);
  const st = status(e.ctx({ now: () => T0 + 90 * MIN }), { project: e.project });
  const tb = st.terminalBases.find((b) => b.session === fresh.base!.session)!;
  assert.equal(tb.lastReadAt, new Date(T0 + 75 * MIN).toISOString());
  assert.equal(tb.lastReadBy, 'fork');
  assert.equal(tb.likelyWarmUntil, new Date(T0 + 135 * MIN).toISOString());
});

// Group C: notice and confirmation

test('11 AC-14, AC-15, AC-57: one line per open; cold with no history shows the packet tokens', async () => {
  const e = setup();
  const h = harness(e);
  const r = await openTerminal({ project: e.project }, { keepWarm: 'off' }, h.deps);
  assert.equal(h.said.length, 1);
  assert.match(h.said[0], new RegExp(`^cold: building base; writes ~${r.prepared.packetTokens} packet tokens.*cost unknown until the first build is recorded`));
  h.said.length = 0;
  h.setNow(T0 + 5 * MIN);
  await openTerminal({ project: e.project }, { keepWarm: 'off' }, h.deps);
  assert.equal(h.said.length, 1);
  assert.match(h.said[0], /^warm: forking base started \d\d:\d\d/);
  // With a recorded build, a later cold or rebuild line carries an estimate.
  h.said.length = 0;
  h.setNow(T0 + 70 * MIN);
  await openTerminal({ project: e.project }, { keepWarm: 'off' }, h.deps);
  assert.match(h.said[0], /^expired: rebuilding base .*\(estimated\)$/);
});

test('11 AC-17: with --confirm a cancel starts nothing and records nothing', async () => {
  const e = setup();
  const h = harness(e, { isTTY: true, answer: 'c' });
  const r = await openTerminal({ project: e.project }, { confirm: true }, h.deps);
  assert.equal(r.code, 0);
  assert.equal(e.calls().length, 0);
  assert.equal(e.records().length, 0);
  assert.equal(h.launches.length, 0);
});

test('11 AC-18: with --confirm a warm fork asks nothing', async () => {
  const e = setup();
  const h = harness(e, { isTTY: true, answer: 'y' });
  await openTerminal({ project: e.project }, { confirm: true }, h.deps);
  h.asked.length = 0;
  h.setNow(T0 + 5 * MIN);
  await openTerminal({ project: e.project }, { confirm: true }, h.deps);
  assert.equal(h.asked.length, 0);
  assert.equal(h.launches.length, 2);
});

test('11 AC-19, AC-52, AC-65: keep forks the most recent previous base and records it there', async () => {
  const e = setup();
  const h = harness(e);
  await openTerminal({ project: e.project }, {}, h.deps); // packet A at 09:00
  fs.appendFileSync(path.join(e.project, 'AGENTS.md'), '\nB\n');
  h.setNow(T0 + 30 * MIN);
  const b = await openTerminal({ project: e.project }, {}, h.deps); // packet B at 09:30
  fs.appendFileSync(path.join(e.project, 'docs', 'master-prd.md'), '\nC\n');
  const k = harness(e, { isTTY: true, answer: 'k' });
  k.setNow(T0 + 35 * MIN);
  const r = await openTerminal({ project: e.project }, { confirm: true }, k.deps);
  assert.equal(r.base!.session, b.base!.session);
  assert.equal(builds(e).length, 2);
  assert.match(k.said[0], /^packet changed: rebuilding base \(docs\/master-prd\.md\)/);
  const open = e.records().filter((x) => x.kind === 'open').at(-1)!;
  assert.equal(open.fromSession, b.base!.session);
  assert.equal(open.key, b.base!.key);
});

test('11 AC-20, AC-69: confirmation with no terminal takes the default', async () => {
  for (const viaConfig of [false, true]) {
    const e = setup();
    const h = harness(e, { isTTY: false, ...(viaConfig ? { config: { confirmRebuild: true } } : {}) });
    await openTerminal({ project: e.project }, { confirm: !viaConfig, keepWarm: 'off' }, h.deps);
    h.setNow(T0 + 70 * MIN);
    await openTerminal({ project: e.project }, { confirm: !viaConfig, keepWarm: 'off' }, h.deps);
    assert.equal(h.asked.length, 0);
    assert.ok(h.said.some((l) => /took the default answer \(rebuild\)/.test(l)));
    assert.equal(builds(e).length, 2);
  }
});

test('11 AC-70: confirmRebuild in a terminal offers rebuild, keep or cancel on a packet change', async () => {
  const e = setup();
  await openTerminal({ project: e.project }, {}, harness(e).deps);
  fs.appendFileSync(path.join(e.project, 'AGENTS.md'), '\nChanged.\n');
  const h = harness(e, { isTTY: true, answer: 'c', config: { confirmRebuild: true } });
  h.setNow(T0 + 5 * MIN);
  const r = await openTerminal({ project: e.project }, {}, h.deps);
  assert.equal(r.code, 0);
  assert.match(h.asked[0], /\[r\]ebuild.*\[k\]eep.*\[c\]ancel/);
  assert.equal(builds(e).length, 1);
  assert.equal(h.launches.length, 0);
});

// Group D: watcher

test('11 AC-21, AC-22, AC-23, AC-24: one watcher with the default span, moved by a time, stopped by off', async () => {
  const e = setup();
  const h = harness(e);
  const r = await openTerminal({ project: e.project }, {}, h.deps);
  assert.equal(h.spawned.length, 1);
  let w = store(e).watcher(r.prepared.key)!;
  assert.equal(w.until, new Date(T0 + 240 * MIN).toISOString());
  h.setNow(T0 + 5 * MIN);
  // The stub watcher does not beat by itself.
  store(e).update((d) => (d.watchers[r.prepared.key].heartbeatAt = new Date(T0 + 5 * MIN).toISOString()));
  await openTerminal({ project: e.project }, {}, h.deps);
  assert.equal(h.spawned.length, 1);
  assert.equal(store(e).watcher(r.prepared.key)!.until, w.until);
  await openTerminal({ project: e.project }, { keepWarm: '18:00' }, h.deps);
  w = store(e).watcher(r.prepared.key)!;
  assert.equal(h.spawned.length, 1);
  const d = new Date(T0 + 5 * MIN);
  d.setHours(18, 0, 0, 0);
  assert.equal(w.until, d.toISOString());
  await openTerminal({ project: e.project }, { keepWarm: 'off' }, h.deps);
  assert.equal(store(e).watcher(r.prepared.key)!.state, 'stopped');
  assert.equal(h.launches.length, 4, 'the session still starts');
});

test('11 AC-25: a past or unreadable keep-warm value is refused before anything starts', async () => {
  const e = setup();
  const h = harness(e);
  const at14 = new Date(T0);
  at14.setHours(14, 0, 0, 0);
  h.setNow(at14.getTime());
  await assert.rejects(() => openTerminal({ project: e.project }, { keepWarm: '09:00' }, h.deps), /has already passed/);
  await assert.rejects(() => openTerminal({ project: e.project }, { keepWarm: 'soon' }, h.deps), /duration/);
  assert.equal(e.calls().length, 0);
  assert.equal(h.launches.length, 0);
  assert.equal(parseKeepWarm('90m', 0).kind, 'until');
});

test('11 AC-26: a watcher with a stale heartbeat is replaced', async () => {
  const e = setup();
  const h = harness(e);
  await openTerminal({ project: e.project }, {}, h.deps);
  h.setNow(T0 + 10 * MIN); // the stub watcher never beat
  await openTerminal({ project: e.project }, {}, h.deps);
  assert.equal(h.spawned.length, 2);
  assert.notEqual(h.spawned[0].owner, h.spawned[1].owner);
});

test('11 AC-27, AC-30: keep-warm starts a watcher without a session and prints one line', () => {
  const e = setup();
  const r = e.cli(['keep-warm', '--project', e.project, '--keep-warm', '2h']);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^keep-warm: until \d\d:\d\d; one ping .* idle span .* vs rebuild .*\(estimated\); .*; stop: faber-cache keep-warm stop/);
  assert.equal(e.calls().filter((c) => !c.args.includes('-p')).length, 0, 'no interactive session');
  const t = prepareTerminal(e.ctx().config, { project: e.project });
  const w = store(e).watcher(t.key)!;
  assert.equal(w.state, 'running');
  assert.ok(Math.abs(Date.parse(w.until) - Date.now() - 120 * MIN) < MIN);
});

test('11 AC-28, AC-68: stop with no watcher exits 0; off on a cold key sends nothing', () => {
  const e = setup();
  const s = e.cli(['keep-warm', 'stop', '--project', e.project]);
  assert.equal(s.code, 0, s.stderr);
  assert.match(s.stdout, /no terminal keep-warm watcher was running/);
  const off = e.cli(['keep-warm', '--project', e.project, '--keep-warm', 'off']);
  assert.equal(off.code, 0, off.stderr);
  assert.equal(e.calls().filter((c) => c.args.includes('-p')).length, 0);
});

test('11 AC-29: keep-warm stop --all leaves the desktop watcher alone', async () => {
  const e = setup();
  await openTerminal({ project: e.project }, {}, harness(e, { now: () => Date.now() }).deps);
  const desktop = path.join(e.home, 'desktop-bases.json');
  fs.writeFileSync(desktop, JSON.stringify({ bases: [{ id: 'd1', keepWarm: { state: 'running' } }] }));
  const before = fs.readFileSync(desktop, 'utf8');
  assert.equal(stopTerminalWatchers(e.home, { all: true, nowMs: Date.now() }), 1);
  assert.equal(fs.readFileSync(desktop, 'utf8'), before);
});

// Group E: pings, lapse, stop

interface WatchHarness {
  w: TerminalKeepWarmWatcher;
  key: string;
  setNow: (ms: number) => void;
  holds: { active: boolean }[];
}

async function watchFor(e: Env, opts: { runner?: (o: RunOptions) => Promise<EngineRun>; keepAwake?: boolean; login?: string | null; platform?: NodeJS.Platform } = {}): Promise<WatchHarness & { h: Harness }> {
  const h = harness(e);
  const r = await openTerminal({ project: e.project }, { noKeepAwake: opts.keepAwake === false }, h.deps);
  const key = r.prepared.key;
  let now = T0;
  const holds: { active: boolean }[] = [];
  const w = new TerminalKeepWarmWatcher({
    home: e.home,
    config: h.deps.config,
    key,
    owner: store(e).watcher(key)!.owner,
    runner: opts.runner ?? runClaude,
    now: () => now,
    platform: opts.platform ?? 'darwin',
    createSleepHold: () => {
      const hold = { active: true, release: () => (hold.active = false) };
      holds.push(hold);
      return hold;
    },
    login: () => opts.login ?? null,
    lockWaitMs: 2000,
  });
  return { w, key, h, holds, setNow: (ms) => { now = ms; h.setNow(ms); } };
}

test('11 AC-31, AC-64: 50 idle minutes send one recorded headless resume ping', async () => {
  const e = setup();
  const x = await watchFor(e);
  x.setNow(T0 + 49 * MIN);
  assert.deepEqual(await x.w.step(), { action: 'wait' });
  assert.equal(pings(e).length, 0);
  x.setNow(T0 + 50 * MIN);
  await x.w.step();
  assert.equal(pings(e).length, 1);
  const p = pings(e)[0];
  assert.ok(!p.args.includes('--fork-session'));
  assert.equal(p.stdin, TERMINAL_PING_MESSAGE);
  const rec = e.records().filter((r) => r.kind === 'ping');
  assert.equal(rec.length, 1);
  assert.equal(rec[0].key, x.key);
  assert.equal(typeof rec[0].first?.cacheRead, 'number');
  x.setNow(T0 + 51 * MIN);
  await x.w.step();
  assert.equal(pings(e).length, 1, 'no second ping right after');
});

test('11 AC-32, AC-39: a reported fork first request holds the ping back; an unreported one does not', async () => {
  const e = setup();
  const x = await watchFor(e);
  const base = store(e).load().bases[0];
  recordForkFirstRequest(e.home, base.session, { input: 1, cacheWrite: 10, cacheRead: 10, output: 1 }, T0 + 30 * MIN);
  x.setNow(T0 + 50 * MIN);
  await x.w.step();
  assert.equal(pings(e).length, 0);
  x.setNow(T0 + 80 * MIN);
  await x.w.step();
  assert.equal(pings(e).length, 1, 'due 50 minutes after the 09:30 first request');
  // AC-39: a launch with no reported first request does not count.
  const e2 = setup();
  const y = await watchFor(e2);
  y.setNow(T0 + 30 * MIN);
  await y.w.step(); // its heartbeat, so the open leaves it running
  await openTerminal({ project: e2.project }, {}, y.h.deps);
  y.setNow(T0 + 50 * MIN);
  await y.w.step();
  assert.equal(pings(e2).length, 1);
});

test('11 AC-33: a changed packet stops the watcher without a ping', async () => {
  const e = setup();
  const x = await watchFor(e);
  fs.appendFileSync(path.join(e.project, 'AGENTS.md'), '\nEdit.\n');
  x.setNow(T0 + 50 * MIN);
  assert.deepEqual(await x.w.step(), { action: 'exit', reason: 'stopped (packet changed)' });
  assert.equal(pings(e).length, 0);
  assert.equal(store(e).watcher(x.key)!.state, 'stopped (packet changed)');
});

test('11 AC-34, AC-35, AC-41: waking past the lifetime lapses and releases the hold; a new build resumes it', async () => {
  const e = setup();
  const x = await watchFor(e);
  x.setNow(T0 + 5 * MIN);
  await x.w.step();
  assert.equal(x.w.holding, true);
  x.setNow(T0 + 90 * MIN);
  assert.deepEqual(await x.w.step(), { action: 'wait' });
  assert.equal(store(e).watcher(x.key)!.state, 'lapsed');
  assert.equal(x.w.holding, false);
  assert.equal(pings(e).length, 0);
  await openTerminal({ project: e.project }, {}, x.h.deps); // rebuild at 10:30
  x.setNow(T0 + 91 * MIN);
  await x.w.step();
  assert.equal(store(e).watcher(x.key)!.state, 'running');
  x.setNow(T0 + 140 * MIN);
  await x.w.step();
  assert.equal(pings(e).length, 1);
});

test('11 AC-36, AC-40: the end time ends the watcher and releases the hold', async () => {
  const e = setup();
  const x = await watchFor(e);
  x.setNow(T0 + 1 * MIN);
  await x.w.step();
  assert.equal(x.holds.length, 1);
  assert.equal(x.holds[0].active, true);
  x.setNow(T0 + 240 * MIN);
  assert.deepEqual(await x.w.step(), { action: 'exit', reason: 'ended' });
  assert.equal(x.holds[0].active, false);
  assert.equal(store(e).watcher(x.key)!.state, 'ended');
});

test('11 AC-37: two failed pings record an error and end the watcher', async () => {
  const e = setup();
  let n = 0;
  const failing = async (o: RunOptions): Promise<EngineRun> => {
    if (o.stdin === TERMINAL_PING_MESSAGE) {
      n++;
      return { reply: '', session: null, first: null, total: null, turns: 0, ok: false, error: 'overloaded', resumeError: false, stopped: false };
    }
    return runClaude(o);
  };
  const x = await watchFor(e, { runner: failing });
  x.setNow(T0 + 50 * MIN);
  assert.deepEqual(await x.w.step(), { action: 'exit', reason: 'error' });
  assert.equal(n, 2);
  const w = store(e).watcher(x.key)!;
  assert.equal(w.error, 'overloaded');
  assert.equal(x.w.holding, false);
});

test('11 AC-38, AC-51: a ping and an open take the same lock; a ping that waited re-checks', async () => {
  const e = setup();
  const x = await watchFor(e);
  const lock = terminalLockFile(e.home, x.key);
  assert.ok(await acquire(lock, 1000));
  x.setNow(T0 + 50 * MIN);
  const stepping = x.w.step();
  // While the lock is held, a fork's first request arrives at 09:50.
  const base = store(e).load().bases[0];
  recordForkFirstRequest(e.home, base.session, { input: 1, cacheWrite: 10, cacheRead: 10, output: 1 }, T0 + 50 * MIN);
  unlock(lock);
  assert.deepEqual(await stepping, { action: 'wait' });
  assert.equal(pings(e).length, 0);
});

test('11 AC-42, AC-43: no hold with --no-keep-awake; none on a system without one', async () => {
  const e = setup();
  const x = await watchFor(e, { keepAwake: false });
  x.setNow(T0 + 1 * MIN);
  await x.w.step();
  assert.equal(x.holds.length, 0);
  const e2 = setup();
  const h = harness(e2, { platform: 'linux' });
  await openTerminal({ project: e2.project }, {}, h.deps);
  const st = status(e2.ctx({ now: () => T0 + MIN }), { project: e2.project });
  assert.equal(st.terminalBases[0].watcher?.keepAwake, 'not available on this system');
});

test('11 AC-54: a watcher started late pings at once', async () => {
  const e = setup();
  const x = await watchFor(e);
  x.setNow(T0 + 52 * MIN);
  await x.w.step();
  assert.equal(pings(e).length, 1);
});

test('11 AC-55: a replaced watcher exits without a ping or a state write', async () => {
  const e = setup();
  const x = await watchFor(e);
  const base = store(e).load().bases[0];
  x.setNow(T0 + 10 * MIN);
  applyKeepWarm(e.home, x.h.deps.config, base, { kind: 'default' }, { nowMs: T0 + 10 * MIN, spawn: () => null });
  const before = JSON.stringify(store(e).watcher(x.key));
  x.setNow(T0 + 55 * MIN);
  assert.deepEqual(await x.w.step(), { action: 'exit', reason: 'replaced' });
  assert.equal(JSON.stringify(store(e).watcher(x.key)), before);
  assert.equal(pings(e).length, 0);
});

test('11 AC-56: a detectable login change stops the watcher before a ping', async () => {
  const e = setup();
  const x = await watchFor(e, { login: 'other-login' });
  store(e).updateBase(store(e).load().bases[0].session, (b) => (b.login = 'first-login'));
  x.setNow(T0 + 50 * MIN);
  assert.deepEqual(await x.w.step(), { action: 'exit', reason: 'stopped (login changed)' });
  assert.equal(pings(e).length, 0);
});

test('11 AC-61: the terminal hold is released apart from a desktop hold', async () => {
  const e = setup();
  const x = await watchFor(e);
  // A real desktop keep-warm watcher with its own hold, running at the same time.
  let clock = T0;
  const desk = startDesktopBase(e.home, e.ctx().config, { project: e.project, model: 'claude-opus-5-5', sessionId: 'sess-desk', hostSessionId: 'local_sess-desk', now: clock });
  const deskHolds: { active: boolean }[] = [];
  const d = new DesktopKeepWarmWatcher({
    home: e.home,
    baseId: desk.base.id,
    until: new Date(T0 + 480 * MIN).toISOString(),
    sessionId: 'sess-desk',
    now: () => clock,
    platform: 'darwin',
    createSleepHold: () => {
      const hold = { active: true, release: () => (hold.active = false) };
      deskHolds.push(hold);
      return hold;
    },
  });
  clock = T0 + 1 * MIN;
  d.step();
  x.setNow(T0 + 1 * MIN);
  await x.w.step();
  assert.equal(x.holds[0].active, true);
  assert.equal(deskHolds.length, 1);
  x.setNow(T0 + 240 * MIN);
  await x.w.step();
  assert.equal(x.holds[0].active, false, 'the terminal hold ends at its end time');
  assert.equal(deskHolds[0].active, true, 'the desktop hold is untouched');
});

test('11 AC-62: a project setting overrides the global span', async () => {
  const e = setup();
  const cfg = { ...DEFAULTS, keepWarmHours: 4, projects: { [e.project]: { packet: ['AGENTS.md', 'docs/master-prd.md'], keepWarmHours: 2 } } } as unknown as Config;
  const h = harness(e, { config: cfg as unknown as Record<string, unknown> });
  const r = await openTerminal({ project: e.project }, {}, h.deps);
  assert.equal(store(e).watcher(r.prepared.key)!.until, new Date(T0 + 120 * MIN).toISOString());
});

// Group G: status, band, health

test('11 AC-44, AC-45: status lists the terminal base apart from desktop bases; the band shows it', async () => {
  const e = setup();
  const h = harness(e);
  const r = await openTerminal({ project: e.project }, {}, h.deps);
  store(e).update((d) => (d.watchers[r.prepared.key].heartbeatAt = new Date(T0 + 5 * MIN).toISOString()));
  const st = status(e.ctx({ now: () => T0 + 5 * MIN }), { project: e.project });
  assert.equal(st.terminalBases.length, 1);
  assert.equal(st.desktopBases.length, 0);
  const tb = st.terminalBases[0];
  assert.equal(tb.lastReadBy, 'build');
  assert.equal(tb.forks, 1);
  assert.equal(tb.watcher?.state, 'running');
  assert.ok(tb.watcher?.pingCost && tb.watcher.rebuildCost);
  const cli = e.cli(['status', '--project', e.project]);
  assert.match(cli.stdout, /terminal base/);
  assert.match(cli.stdout, /keep-warm: watcher/);
  assert.equal(tb.likelyWarmUntil, new Date(T0 + 60 * MIN).toISOString());
  const band = terminalBandLine(e.home, h.deps.config, r.prepared.key, T0 + 5 * MIN);
  assert.match(band, /^fork of base \d\d:\d\d · waiting for 1st msg \(base likely warm until \d\d:\d\d\)$/);
});

test('11 AC-46, AC-58, AC-59, AC-67: fork reads give the base its reference or a broken mark', async () => {
  const e = setup();
  const h = harness(e);
  const r = await openTerminal({ project: e.project }, {}, h.deps);
  const s = r.base!.session;
  const P = r.base!.packetTokens;
  assert.equal(status(e.ctx({ now: () => T0 }), { project: e.project }).terminalBases[0].health, 'unknown');
  recordForkFirstRequest(e.home, s, { input: 2, cacheWrite: 11_000, cacheRead: 100, output: 1 }, T0 + MIN);
  assert.equal(store(e).base(s)?.status, 'current', 'the first fork writes the interactive part');
  recordForkFirstRequest(e.home, s, { input: 2, cacheWrite: 50, cacheRead: P + 5000, output: 1 }, T0 + 2 * MIN);
  assert.equal(store(e).base(s)?.refRead, P + 5000);
  recordForkFirstRequest(e.home, s, { input: 2, cacheWrite: 50, cacheRead: P + 5000 - P / 2, output: 1 }, T0 + 3 * MIN);
  assert.equal(store(e).base(s)?.status, 'broken');
  h.setNow(T0 + 4 * MIN);
  await openTerminal({ project: e.project }, {}, h.deps);
  assert.ok(h.said.some((l) => /^expired: rebuilding base \(a fork read/.test(l)));
  // AC-67: a reference fork below the packet marks the base broken at once.
  const e2 = setup();
  const r2 = await openTerminal({ project: e2.project }, {}, harness(e2).deps);
  recordForkFirstRequest(e2.home, r2.base!.session, { input: 2, cacheWrite: 11_000, cacheRead: 0, output: 1 }, T0 + MIN);
  recordForkFirstRequest(e2.home, r2.base!.session, { input: 2, cacheWrite: 11_000, cacheRead: 0, output: 1 }, T0 + 2 * MIN);
  assert.equal(store(e2).base(r2.base!.session)?.status, 'broken');
});

test('11 AC-49, AC-71: the MCP open-command tool returns read-only build and fork commands and starts nothing', async () => {
  const e = setup();
  await openTerminal({ project: e.project }, {}, harness(e).deps);
  const before = e.calls().length;
  const res = await new McpServer(e.ctx()).callTool('cache_open_command', { project: e.project });
  const out = JSON.parse(res.content[0].text) as { commands: string[] };
  assert.equal(out.commands.length, 3, 'the developer base does not serve the read-only profile');
  for (const c of out.commands) {
    assert.match(c, /--tools Read,Glob,Grep/);
    assert.match(c, /--permission-mode dontAsk/);
  }
  assert.equal(e.calls().length, before);
  // AC-49: with a current read-only base, the tool returns only its fork command.
  const ro = await openTerminal({ project: e.project, forceReadOnly: true }, {}, harness(e).deps);
  const before2 = e.calls().length;
  const res2 = await new McpServer(e.ctx({ now: () => T0 + MIN })).callTool('cache_open_command', { project: e.project });
  const out2 = JSON.parse(res2.content[0].text) as { commands: string[] };
  assert.equal(out2.commands.length, 1);
  assert.match(out2.commands[0], new RegExp(`--resume ${ro.base!.session} --fork-session`));
  assert.match(out2.commands[0], /--tools Read,Glob,Grep/);
  assert.equal(e.calls().length, before2);
});

test('11 AC-50: an open while another fork sits at its prompt goes ahead at once', async () => {
  const e = setup();
  let release: (code: number) => void = () => undefined;
  const h = harness(e);
  h.deps.launch = (_b, args, cwd) => {
    h.launches.push({ args, cwd });
    return h.launches.length === 1 ? new Promise<number>((r) => (release = r)) : Promise.resolve(0);
  };
  const first = openTerminal({ project: e.project }, {}, h.deps);
  while (h.launches.length < 1) await new Promise((r) => setTimeout(r, 10));
  h.setNow(T0 + MIN);
  const second = await openTerminal({ project: e.project }, {}, h.deps);
  assert.equal(second.code, 0);
  release(0);
  assert.equal((await first).code, 0);
});

test('11 AC-38: an open during a ping waits for it', async () => {
  const e = setup();
  const h = harness(e);
  const first = await openTerminal({ project: e.project }, {}, h.deps);
  const lock = terminalLockFile(e.home, first.prepared.key);
  assert.ok(await acquire(lock, 1000)); // a ping holds the key's lock
  h.setNow(T0 + MIN);
  const opening = openTerminal({ project: e.project }, {}, h.deps);
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(h.launches.length, 1, 'the fork waits for the ping');
  unlock(lock);
  await opening;
  assert.equal(h.launches.length, 2);
});

// Review fixes (PR 56)

test('11 FR-01.2: two checkouts with the same packet get separate keys and bases', async () => {
  const e = setup();
  const other = path.join(path.dirname(e.project), 'project-worktree');
  fs.cpSync(e.project, other, { recursive: true });
  const h = harness(e);
  const a = await openTerminal({ project: e.project }, {}, h.deps);
  const b = await openTerminal({ project: other }, {}, h.deps);
  assert.notEqual(a.prepared.key, b.prepared.key);
  assert.notEqual(a.prepared.stem, b.prepared.stem);
  assert.equal(builds(e).length, 2);
  assert.notEqual(b.base!.session, a.base!.session);
  assert.equal(b.base!.project, other);
  assert.equal(h.launches[1].cwd, other);
  assert.ok(h.said.some((l) => l.startsWith('cold: building base')), 'the second checkout is cold, not a packet change');
  assert.ok(!h.said.some((l) => l.startsWith('packet changed')));
});

test('11 FR-05.4: a ping that waited past the lifetime lapses instead of pinging', async () => {
  const e = setup();
  const x = await watchFor(e);
  const lock = terminalLockFile(e.home, x.key);
  assert.ok(await acquire(lock, 1000));
  x.setNow(T0 + 55 * MIN);
  const stepping = x.w.step();
  setTimeout(() => {
    x.setNow(T0 + 70 * MIN);
    unlock(lock);
  }, 50);
  assert.deepEqual(await stepping, { action: 'wait' });
  assert.equal(pings(e).length, 0);
  assert.equal(store(e).watcher(x.key)!.state, 'lapsed');
});

test('11 FR-05.3: a packet that can no longer be built stops the watcher cleanly', async () => {
  const e = setup();
  const h = harness(e);
  const r = await openTerminal({ project: e.project }, {}, h.deps);
  const w = new TerminalKeepWarmWatcher({
    home: e.home,
    config: h.deps.config,
    key: r.prepared.key,
    owner: store(e).watcher(r.prepared.key)!.owner,
    runner: runClaude,
    now: () => T0 + 50 * MIN,
    platform: 'linux',
    packetHash: () => {
      throw new Error('packet refused by the secret and machine-path scan');
    },
    login: () => null,
  });
  assert.deepEqual(await w.step(), { action: 'exit', reason: 'stopped (packet changed)' });
  assert.equal(pings(e).length, 0);
  const saved = store(e).watcher(r.prepared.key)!;
  assert.equal(saved.state, 'stopped (packet changed)');
  assert.match(saved.error ?? '', /secret/);
});

test('11 FR-01.7: the rebuild question is asked without holding the key lock', async () => {
  const e = setup();
  const first = await openTerminal({ project: e.project }, {}, harness(e).deps);
  const old = first.base!.session;
  const lock = terminalLockFile(e.home, first.prepared.key);
  const heldWhileAsked: boolean[] = [];
  const h = harness(e, {
    isTTY: true,
    sessionExists: (_p, s) => s !== old && fs.existsSync(path.join(e.fakeDir, 'sessions', `${s}.json`)),
    ask: async () => {
      heldWhileAsked.push(fs.existsSync(lock));
      return 'y';
    },
  });
  h.setNow(T0 + 10 * MIN);
  const r = await openTerminal({ project: e.project }, { confirm: true }, h.deps);
  assert.equal(r.code, 0);
  assert.deepEqual(heldWhileAsked, [false]);
  assert.notEqual(r.base!.session, old);
  assert.equal(builds(e).length, 2);
  assert.equal(fs.existsSync(lock), false, 'the lock is released after the fork starts');
});

test('11 FR-06.1: --no-keep-awake on a running watcher releases its hold at the next check', async () => {
  const e = setup();
  const x = await watchFor(e);
  x.setNow(T0 + 1 * MIN);
  await x.w.step();
  assert.equal(x.holds[0].active, true);
  const base = store(e).load().bases[0];
  const res = applyKeepWarm(e.home, x.h.deps.config, base, { kind: 'default' }, { nowMs: T0 + 2 * MIN, noKeepAwake: true, platform: 'darwin', spawn: () => null });
  assert.equal(res.started, false);
  assert.equal(store(e).watcher(x.key)!.keepAwake, false);
  x.setNow(T0 + 3 * MIN);
  await x.w.step();
  assert.equal(x.holds[0].active, false);
  assert.equal(x.holds.length, 1, 'no new hold is taken');
});

test('11 FR-07.3: health stays unknown until a reference read exists', async () => {
  const e = setup();
  const r = await openTerminal({ project: e.project }, {}, harness(e).deps);
  recordForkFirstRequest(e.home, r.base!.session, { input: 1, cacheWrite: 11_000, cacheRead: 20_000, output: 1 }, T0 + MIN);
  const st = status(e.ctx({ now: () => T0 + 2 * MIN }), { project: e.project });
  // The first fork writes the interactive part and carries no check, so no reference read yet.
  assert.equal(store(e).base(r.base!.session)!.refRead, null);
  assert.equal(st.terminalBases[0].health, 'unknown');
});

test('11 feature 09: a broken terminal base and a failed watcher appear in the report', async () => {
  const e = setup();
  const r = await openTerminal({ project: e.project }, {}, harness(e).deps);
  store(e).updateBase(r.base!.session, (b) => {
    b.status = 'broken';
    b.cause = 'a fork read far less than the base';
  });
  store(e).update((d) => {
    const w = d.watchers[r.prepared.key];
    w.state = 'error';
    w.error = 'ping failed';
  });
  const rep = buildReport(e.home, { now: T0 + 2 * MIN });
  assert.match(rep.text, /terminal base/);
  assert.match(rep.text, /terminal keep-warm watcher/);
  assert.match(rep.text, /ping failed/);
  // Their records are listed too.
  assert.match(rep.text, new RegExp(`build terminal-base key ${r.prepared.key}`));
});

test('11 stats: the terminal block counts builds, warm-ups and pings only as paid', async () => {
  const e = setup();
  const r = await openTerminal({ project: e.project }, {}, harness(e).deps);
  const t = { ...r.prepared, packetHash: r.base!.packetHash };
  // A whole interactive session's total, which must not count as cache overhead, and one ping.
  terminalRecord(e.home, t, { kind: 'open', outcome: 'ok', fromSession: r.base!.session, total: { input: 50_000, cacheWrite: 40_000, cacheRead: 900_000, output: 20_000 } }, T0 + MIN);
  terminalRecord(e.home, t, { kind: 'ping', outcome: 'ok', fromSession: r.base!.session, total: { input: 10, cacheWrite: 300, cacheRead: 30_000, output: 5 } }, T0 + MIN);
  const { computeStats } = await import('../src/stats.js');
  const { inputEquivalents } = await import('../src/cost.js');
  const rows = computeStats(e.home, { now: T0 + 2 * MIN }).filter((x) => x.mode === 'terminal-base');
  assert.equal(rows.length, 1);
  const paidKinds = e.records().filter((x) => x.kind === 'build' || x.kind === 'warmup' || x.kind === 'ping');
  assert.ok(paidKinds.some((x) => x.kind === 'warmup' && inputEquivalents(x.total) > 0), 'warm-up is counted in paid');
  const all = e.records().filter((x) => x.mode === 'terminal-base');
  const expected = Math.round(paidKinds.reduce((n, x) => n + inputEquivalents(x.total), 0));
  assert.equal(rows[0].paidEquivalents, expected);
  assert.ok(Math.round(all.reduce((n, x) => n + inputEquivalents(x.total), 0)) > expected, 'the open total is left out');
});

test('11 FR-04.2: updating a running watcher prints its stored keep-awake state and end time', async () => {
  const e = setup();
  const x = await watchFor(e, { keepAwake: false });
  x.setNow(T0 + 1 * MIN);
  await x.w.step();
  const base = store(e).load().bases[0];
  const res = applyKeepWarm(e.home, x.h.deps.config, base, { kind: 'until', untilMs: T0 + 120 * MIN }, { nowMs: T0 + 2 * MIN, platform: 'darwin', spawn: () => null });
  assert.equal(res.started, false);
  assert.match(res.line ?? '', /computer may sleep \(keep-awake off\)/);
  assert.match(res.line ?? '', /\(2 pings\)/, 'idle cost over the 118 minutes left');
  assert.equal(store(e).watcher(x.key)!.keepAwake, false);
});

test('11 FR-05.3: a packet that changes during the ping lock wait stops the watcher without a ping', async () => {
  const e = setup();
  const h = harness(e);
  const r = await openTerminal({ project: e.project }, {}, h.deps);
  const w = new TerminalKeepWarmWatcher({
    home: e.home,
    config: h.deps.config,
    key: r.prepared.key,
    owner: store(e).watcher(r.prepared.key)!.owner,
    runner: runClaude,
    now: () => T0 + 50 * MIN,
    platform: 'linux',
    // The check before the lock still sees the old packet.
    packetHash: () => r.base!.packetHash,
    login: () => null,
  });
  fs.appendFileSync(path.join(e.project, 'AGENTS.md'), 'A new rule.\n');
  assert.deepEqual(await w.step(), { action: 'exit', reason: 'stopped (packet changed)' });
  assert.equal(pings(e).length, 0);
});

test('11 AC-90, AC-91: short writes allow a fork without a watcher and expire before ten minutes', async () => {
  const e = setup();
  process.env.FAKE_SHORT_WRITE = '1';
  process.env.FAKE_FIRST_WRITE = '1000';
  const h = harness(e);
  const req = { project: e.project };
  const result = await openTerminal(req, {}, h.deps);
  assert.equal(result.code, 0);
  assert.equal(result.base?.build?.cacheWrite1h, 0);
  assert.equal(h.launches.length, 1);
  assert.equal(h.spawned.length, 0);
  assert.match(h.said.join('\n'), /keep-warm off.*five-minute/);
  const preview = (minutes: number) => openCommands(e.home, h.deps.config, req, T0 + minutes * MIN).decision.case;
  assert.equal(preview(1), 'warm');
  assert.equal(preview(10), 'expired');
  const st = status(e.ctx({ now: () => T0 + 10 * MIN }), req);
  assert.equal(st.terminalBases[0].likelyWarmUntil, null);
  assert.match(terminalBandLine(e.home, h.deps.config, result.prepared.key, T0 + 10 * MIN), /expired/);
});

test('11 AC-92: keep-warm alone never builds for a known five-minute setting', () => {
  const e = setup();
  const r = e.cli(['keep-warm', '--project', e.project], { CLAUDE_CODE_PROMPT_CACHE_TTL: '5m' });
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /keep-warm off.*five-minute/);
  assert.equal(e.calls().filter((c) => c.args.includes('-p')).length, 0);
  assert.equal(store(e).load().bases.length, 0);
});

test('11 AC-91: changing the lifetime stops an existing watcher before its next ping', async () => {
  const e = setup();
  const x = await watchFor(e);
  assert.deepEqual(await x.w.step(), { action: 'wait' });
  fs.writeFileSync(path.join(e.env.CLAUDE_CONFIG_DIR, 'settings.json'), JSON.stringify({ promptCacheTtl: '5m' }));
  x.setNow(T0 + 50 * MIN);
  assert.deepEqual(await x.w.step(), { action: 'exit', reason: 'stopped' });
  assert.equal(x.holds[0].active, false);
  assert.equal(pings(e).length, 0);
});
