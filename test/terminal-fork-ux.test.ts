// Feature 11 (AC-72..AC-87) and Feature 07 (AC-40..AC-43): per-fork flags, fork-centric status band, live fork tracking, and active/legacy open stats.
import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { Config } from '../src/config.js';
import { runClaude, RunOptions, EngineRun } from '../src/engines/claude.js';
import { McpServer } from '../src/mcp.js';
import { appendRecord, readRecords } from '../src/records.js';
import { computeStats, formatStatsRow } from '../src/stats.js';
import { buildCard, computeSummary, formatTotals, resolvePeriod } from '../src/summary.js';
import { effortMaySplitCache, prepareTerminal, TerminalStore, validateForkArgs } from '../src/terminal-base.js';
import {
  FORK_ID_ENV,
  listLiveForks,
  readLiveFork,
  sweepDeadLiveForks,
  writeLiveFork,
} from '../src/terminal-live.js';
import { openCommands, openTerminal, OpenTerminalDeps, PRINT_STATUSLINE_NOTE } from '../src/terminal-open.js';
import { renderTerminalBand, terminalBandLine } from '../src/terminal-status.js';
import { Env, setup } from './helpers.js';

const MIN = 60_000;
const T0 = Date.parse('2026-12-14T14:00:00.000Z');

function makeDeps(
  e: Env,
  over: Partial<OpenTerminalDeps> = {},
): {
  deps: OpenTerminalDeps;
  said: string[];
  builds: RunOptions[];
  launches: Array<{ args: string[]; env: NodeJS.ProcessEnv }>;
  setNow: (ms: number) => void;
} {
  let now = T0;
  const said: string[] = [];
  const builds: RunOptions[] = [];
  const launches: Array<{ args: string[]; env: NodeJS.ProcessEnv }> = [];
  const base = e.ctx().config;
  const config: Config = { ...base, limits: { ...base.limits, lockWaitSec: 30 } } as Config;
  const deps: OpenTerminalDeps = {
    home: e.home,
    config,
    now: () => now,
    runner: async (o: RunOptions): Promise<EngineRun> => {
      builds.push(o);
      return runClaude(o);
    },
    say: (l) => said.push(l),
    isTTY: true,
    ask: async () => 'y',
    sessionExists: () => true,
    spawnWatcher: () => 4242,
    launch: async (_bin, args, _cwd, env) => {
      launches.push({ args, env });
      return 0;
    },
    platform: 'darwin',
    env: { ...process.env },
    checkAlive: () => true,
    ...over,
  };
  return { deps, said, builds, launches, setNow: (ms) => (now = ms) };
}

test('11 AC-72: --effort and extra -- args go to the fork only, never the base build', async () => {
  const e = setup();
  const h = makeDeps(e);
  await openTerminal({ project: e.project, effort: 'high', extraArgs: ['--verbose'] }, {}, h.deps);
  assert.equal(h.builds.length, 2, 'build and its warm-up resume');
  for (const b of h.builds) {
    assert.ok(!b.rawArgs?.includes('--effort'), 'base build and warm-up omit --effort');
    assert.ok(!b.rawArgs?.includes('--verbose'), 'base build and warm-up omit extra args');
  }
  assert.equal(h.launches.length, 1);
  const fargs = h.launches[0].args;
  const idx = fargs.indexOf('--effort');
  assert.ok(idx >= 0 && fargs[idx + 1] === 'high', 'fork gets --effort high');
  assert.ok(fargs.includes('--verbose'), 'fork gets --verbose');
});

test('11 AC-73: refused flags after -- (both forms) fail before anything starts', async () => {
  const e = setup();
  const h = makeDeps(e);
  const refused = [
    ['-m', 'sonnet'],
    ['--model', 'sonnet'],
    ['--model=sonnet'],
    ['-r', 'abc'],
    ['--resume', 'abc'],
    ['--resume=abc'],
    ['-c'],
    ['--continue'],
    ['--fork-session'],
    ['--session-id', 'x'],
    ['-p'],
    ['--print'],
    ['--output-format', 'json'],
    ['--input-format', 'text'],
    ['--settings', '{}'],
    ['--setting-sources', ''],
    ['--system-prompt', 'hi'],
    ['--system-prompt-file', 'a.md'],
    ['--append-system-prompt', 'hi'],
    ['--append-system-prompt-file', 'a.md'],
  ];
  for (const extraArgs of refused) {
    await assert.rejects(
      openTerminal({ project: e.project, extraArgs }, {}, h.deps),
      extraArgs[0].startsWith('-m') || extraArgs[0].startsWith('--model')
        ? /faber-cache open --model/
        : /cannot be passed after --/,
    );
  }
  assert.equal(h.builds.length, 0);
  assert.equal(h.launches.length, 0);
});

test('11 AC-74: prefix-affecting flags after -- warn and pass through to the fork', async () => {
  const e = setup();
  const h = makeDeps(e);
  await openTerminal({ project: e.project, extraArgs: ['--permission-mode', 'plan', '--add-dir=/tmp/x'] }, {}, h.deps);
  assert.ok(h.said.some((s) => s.includes('--permission-mode') && s.includes('cached prefix')));
  assert.ok(h.said.some((s) => s.includes('--add-dir') && s.includes('cached prefix')));
  assert.ok(h.launches[0].args.includes('--permission-mode'));
  assert.ok(h.launches[0].args.includes('--add-dir=/tmp/x'));
  assert.deepEqual(validateForkArgs(['--verbose']).warnings, []);
});

test('11 AC-75: open --print puts per-fork flags on the fork command only and notes status-band fallback', () => {
  const e = setup();
  const out = openCommands(e.home, e.ctx().config, { project: e.project, effort: 'high', extraArgs: ['--debug'] }, T0);
  assert.equal(out.commands.length, 3);
  for (const c of out.commands.slice(0, 2)) {
    assert.ok(!c.includes('--effort'), 'build and warm-up commands omit --effort');
    assert.ok(!c.includes('--debug'), 'build and warm-up commands omit extra args');
  }
  assert.ok(out.commands[2].includes('--effort high'), 'fork command includes --effort high');
  assert.ok(out.commands[2].includes('--debug'), 'fork command includes --debug');
  assert.equal(out.note, PRINT_STATUSLINE_NOTE);
  assert.match(out.note, /base-only before the first message/);
});

test('11 AC-76: MCP cache_open_command accepts effort only and has no free pass-through parameter', async () => {
  const e = setup();
  const srv = new McpServer(e.ctx({ now: () => T0 }));
  const res = await srv.callTool('cache_open_command', { project: e.project, effort: 'high' });
  assert.ok(!res.isError);
  const body = JSON.parse(res.content[0].text) as { commands: string[]; note: string };
  assert.equal(body.commands.length, 3);
  assert.ok(!body.commands[0].includes('--effort'));
  assert.ok(!body.commands[1].includes('--effort'));
  assert.ok(body.commands[2].includes('--effort high'));
  assert.ok(body.note.includes('base-only'));
});

test('11 AC-77: explicit --effort on a split-cache setup warns and leaves base state untouched', async () => {
  assert.equal(effortMaySplitCache('claude-opus-5-5', {}), false);
  assert.equal(effortMaySplitCache('claude-opus-5-5', { CLAUDE_CODE_USE_BEDROCK: '1' }), true);
  assert.equal(effortMaySplitCache('claude-opus-5-5', { ANTHROPIC_BASE_URL: 'https://proxy.example.com' }), true);
  assert.equal(effortMaySplitCache('claude-3-5-sonnet', {}), true);

  const e = setup();
  const h = makeDeps(e, { env: { ...process.env, CLAUDE_CODE_USE_BEDROCK: '1' } });
  const r1 = await openTerminal({ project: e.project }, {}, h.deps);
  const baseBefore = new TerminalStore(e.home).base(r1.base!.session)!;
  h.setNow(T0 + 30 * MIN);
  await openTerminal({ project: e.project, effort: 'high' }, {}, h.deps);
  assert.ok(h.said.some((s) => s.includes('--effort high') && s.includes('split the prompt cache')));
  const baseAfter = new TerminalStore(e.home).base(r1.base!.session)!;
  assert.equal(baseAfter.lastReadAt, baseBefore.lastReadAt, 'base lastReadAt unchanged');
  assert.equal(baseAfter.status, 'current', 'base not marked broken');
});

test('11 AC-78, AC-79, AC-80, AC-85, AC-86, AC-87: fork-centric status band across lifecycle', async () => {
  const e = setup();
  const h = makeDeps(e);
  const r1 = await openTerminal({ project: e.project }, {}, h.deps);
  const baseA = r1.base!;

  // Simulate another open rebuilding the key as base B at T0 + 10m while an older fork of base A is still pre-1st-msg.
  const store = new TerminalStore(e.home);
  store.updateBase(baseA.session, (b) => {
    b.status = 'replaced';
  });
  store.update((d) => {
    d.bases.push({
      ...baseA,
      session: 'base-B',
      builtAt: new Date(T0 + 10 * MIN).toISOString(),
      lastReadAt: new Date(T0 + 10 * MIN).toISOString(),
      status: 'current',
    });
  });

  // Write live entry for a fork of base A.
  writeLiveFork(e.home, {
    forkId: 'fork-a',
    pid: process.pid,
    pidStart: null,
    launchAt: new Date(T0 + 2 * MIN).toISOString(),
    project: e.project,
    profile: 'interactive',
    engine: 'claude',
    model: baseA.model,
    key: r1.prepared.key,
    baseSession: baseA.session,
    baseBuiltAt: baseA.builtAt,
    sessionId: null,
    first: null,
    firstSource: null,
    lastRequestAt: null,
  });

  // AC-79 & AC-85: before 1st message, echoes base A (not base B), stores session_id, and hasFirstMessage is false even when current_usage echoes base.
  const pre = renderTerminalBand(e.home, h.deps.config, r1.prepared.key, T0 + 12 * MIN, {
    forkId: 'fork-a',
    input: {
      session_id: 'fork-sess-1',
      prompt_cache: null,
      context_window: { current_usage: { input_tokens: 2, cache_creation_input_tokens: 18000, cache_read_input_tokens: 11000 } },
    },
  });
  assert.equal(pre.hasFirstMessage, false);
  assert.ok(pre.line.includes('waiting for 1st msg'));
  assert.equal(readLiveFork(e.home, 'fork-a')?.sessionId, 'fork-sess-1', 'AC-85: session_id stored on 1st statusline call');

  // AC-78: after 1st message with telemetry first request and prompt_cache.expires_at (Unix seconds).
  writeLiveFork(e.home, {
    ...readLiveFork(e.home, 'fork-a')!,
    first: { input: 300, cacheRead: 48_200, cacheWrite: 4_500, output: 10 },
    firstSource: 'telemetry',
    lastRequestAt: new Date(T0 + 12 * MIN).toISOString(),
  });
  const expSec = Math.floor((T0 + 72 * MIN) / 1000);
  const post = renderTerminalBand(e.home, h.deps.config, r1.prepared.key, T0 + 22 * MIN, {
    forkId: 'fork-a',
    input: { prompt_cache: { requests: 1, warm: true, ttl: '1h', expires_at: expSec } },
  });
  assert.equal(post.hasFirstMessage, true);
  assert.ok(post.line.includes('1st req: 48.2K read (91%), 4.5K write'), `got: ${post.line}`);
  assert.match(post.line, /warm until \d\d:\d\d/);
  assert.ok(!post.line.includes('keep-warm'), 'omits watcher schedule after 1st msg');

  // AC-80: broken base & watcher error show short alarm tags with no base times.
  store.updateBase(baseA.session, (b) => {
    b.status = 'broken';
  });
  store.update((d) => {
    if (d.watchers[r1.prepared.key]) d.watchers[r1.prepared.key].state = 'error';
  });
  const alarmed = renderTerminalBand(e.home, h.deps.config, r1.prepared.key, T0 + 22 * MIN, {
    forkId: 'fork-a',
    input: { prompt_cache: { requests: 1, warm: true, expires_at: expSec } },
  });
  assert.ok(alarmed.line.includes('base broken'));
  assert.ok(alarmed.line.includes('keep-warm error'));

  // AC-87: cold 1st request (0 read, 42K write).
  writeLiveFork(e.home, {
    ...readLiveFork(e.home, 'fork-a')!,
    first: { input: 100, cacheRead: 0, cacheWrite: 42_000, output: 5 },
  });
  const cold = renderTerminalBand(e.home, h.deps.config, r1.prepared.key, T0 + 22 * MIN, {
    forkId: 'fork-a',
    input: { prompt_cache: { requests: 1, warm: true, expires_at: expSec } },
  });
  assert.ok(cold.line.includes('1st req: cold (42K write, 0 read)'), `got: ${cold.line}`);

  // AC-86: no forkId env var and no telemetry -> base-only before 1st msg, 1st req: unknown after 2nd msg.
  const noEnvPre = renderTerminalBand(e.home, h.deps.config, r1.prepared.key, T0 + 15 * MIN, {
    forkId: null,
    input: { prompt_cache: null },
  });
  assert.equal(noEnvPre.hasFirstMessage, false);
  assert.ok(noEnvPre.line.includes('waiting for 1st msg'));

  const noEnvPost2 = renderTerminalBand(e.home, h.deps.config, r1.prepared.key, T0 + 25 * MIN, {
    forkId: null,
    input: { prompt_cache: { requests: 2, warm: true, expires_at: expSec } },
  });
  assert.equal(noEnvPost2.hasFirstMessage, true);
  assert.ok(noEnvPost2.line.includes('1st req: unknown'));
});

test('11 AC-81: display-only statusline backfill captures only at requests===1 and does not touch base or extend expiry on redraw', async () => {
  const e = setup();
  const h = makeDeps(e);
  const r = await openTerminal({ project: e.project }, {}, h.deps);
  const baseBefore = new TerminalStore(e.home).base(r.base!.session)!;
  writeLiveFork(e.home, {
    forkId: 'fork-no-otel',
    pid: process.pid,
    pidStart: null,
    launchAt: new Date(T0 + 5 * MIN).toISOString(),
    project: e.project,
    profile: 'interactive',
    engine: 'claude',
    model: r.base!.model,
    key: r.prepared.key,
    baseSession: r.base!.session,
    baseBuiltAt: r.base!.builtAt,
    sessionId: null,
    first: null,
    firstSource: null,
    lastRequestAt: null,
  });

  // First draw at T0 + 10m with requests===1 captures first request & lastRequestAt.
  terminalBandLine(e.home, h.deps.config, r.prepared.key, T0 + 10 * MIN, {
    forkId: 'fork-no-otel',
    input: {
      prompt_cache: { requests: 1, warm: true },
      context_window: { current_usage: { input_tokens: 100, cache_read_input_tokens: 40_000, cache_creation_input_tokens: 4_000, output_tokens: 10 } },
    },
  });
  const after1 = readLiveFork(e.home, 'fork-no-otel')!;
  assert.equal(after1.first?.cacheRead, 40_000);
  assert.equal(after1.firstSource, 'statusline');
  assert.equal(after1.lastRequestAt, new Date(T0 + 10 * MIN).toISOString());

  // Redraw 10 minutes later does NOT advance lastRequestAt.
  terminalBandLine(e.home, h.deps.config, r.prepared.key, T0 + 20 * MIN, {
    forkId: 'fork-no-otel',
    input: {
      prompt_cache: { requests: 1, warm: true },
      context_window: { current_usage: { input_tokens: 100, cache_read_input_tokens: 40_000, cache_creation_input_tokens: 4_000, output_tokens: 10 } },
    },
  });
  assert.equal(readLiveFork(e.home, 'fork-no-otel')!.lastRequestAt, new Date(T0 + 10 * MIN).toISOString());

  // Base lastReadAt and health untouched (display-only).
  const baseAfter = new TerminalStore(e.home).base(r.base!.session)!;
  assert.equal(baseAfter.lastReadAt, baseBefore.lastReadAt);
  assert.equal(baseAfter.reported, false);
});

test('11 AC-82, AC-83, AC-84: nested open isolation, non-zero exit records open, record-before-unlink and PID-reuse sweep', async () => {
  const e = setup();
  // Seed a dead entry and a PID-reused entry.
  writeLiveFork(e.home, {
    forkId: 'dead-1',
    pid: 999_999,
    pidStart: null,
    launchAt: new Date(T0 - 60 * MIN).toISOString(),
    project: e.project,
    profile: 'interactive',
    engine: 'claude',
    model: 'claude-opus-5-5',
    key: 'k1',
    baseSession: 's1',
    baseBuiltAt: new Date(T0 - 60 * MIN).toISOString(),
    sessionId: null,
    first: null,
    lastRequestAt: null,
  });
  writeLiveFork(e.home, {
    forkId: 'reused-1',
    pid: process.pid,
    pidStart: 'Mon Jan  1 00:00:00 1990',
    launchAt: new Date(T0 - 30 * MIN).toISOString(),
    project: e.project,
    profile: 'interactive',
    engine: 'claude',
    model: 'claude-opus-5-5',
    key: 'k1',
    baseSession: 's1',
    baseBuiltAt: new Date(T0 - 30 * MIN).toISOString(),
    sessionId: null,
    first: null,
    lastRequestAt: null,
  });

  // Outer fork env set; launch returns exit code 130 (Ctrl-C).
  let seenForkId: string | undefined;
  let liveDuringRun = false;
  const h = makeDeps(e, {
    env: { ...process.env, [FORK_ID_ENV]: 'outer-fork-id' },
    checkAlive: (pid, pidStart) => pid === process.pid && pidStart !== 'Mon Jan  1 00:00:00 1990',
    launch: async (_bin, _args, _cwd, env) => {
      seenForkId = env[FORK_ID_ENV];
      liveDuringRun = Boolean(seenForkId && readLiveFork(e.home, seenForkId));
      return 130;
    },
  });
  const res = await openTerminal({ project: e.project }, {}, h.deps);
  assert.equal(res.code, 130);
  assert.ok(seenForkId && seenForkId !== 'outer-fork-id', 'AC-82: nested open overwrites FABER_CACHE_FORK_ID');
  assert.equal(liveDuringRun, true, 'live entry exists while fork runs');
  assert.equal(readLiveFork(e.home, seenForkId!), null, 'live entry removed after exit');
  assert.equal(listLiveForks(e.home).length, 0, 'AC-84: dead and PID-reused entries swept');
  const opens = readRecords(e.home).filter((r) => r.kind === 'open');
  const own = opens.filter((r) => !r.recovered);
  assert.equal(own.length, 1);
  assert.equal(own[0].outcome, 'ok', 'AC-83: non-zero interactive exit still records as ok open');
  assert.equal(own[0].forkId, seenForkId, 'final record carries forkId');
  assert.deepEqual(
    opens.filter((r) => r.recovered).map((r) => r.forkId).sort(),
    ['dead-1', 'reused-1'],
    'AC-89: the swept dead and PID-reused forks get their missing open records',
  );
});

test('07 AC-40, AC-41, AC-42, AC-43: active opens in stats, deduplication/PID-reuse, legacy system-prompt opens, and --card exclusion', () => {
  const e = setup();
  const today = T0;
  const yesterday = T0 - 24 * 60 * MIN;
  const t = prepareTerminal(e.ctx().config, { project: e.project });

  // One completed terminal open today (with forkId 'done-1'), one active today ('live-today'), one active yesterday ('live-yest').
  appendRecord(e.home, {
    at: new Date(today).toISOString(),
    kind: 'open',
    forkId: 'done-1',
    project: e.project,
    profile: 'interactive',
    mode: 'terminal-base',
    route: 'terminal-base',
    engine: 'claude',
    engineVersion: t.engineVersion,
    model: 'claude-opus-5-5',
    tools: 'all',
    key: t.key,
    fromSession: 'b1',
    session: 's-done',
    base: 'with-base',
    first: { input: 2, cacheRead: 40_000, cacheWrite: 4_000, output: 10 },
    total: { input: 100, cacheRead: 200_000, cacheWrite: 50_000, output: 5_000 },
    refPrefix: null,
    readShare: null,
    ownTokens: null,
    cacheMiss: false,
    outcome: 'ok',
  });

  // Duplicate live entry for 'done-1' (simulates crash between record write & unlink) + dead + PID-reused + 2 active.
  for (const entry of [
    { forkId: 'done-1', pid: 100, pidStart: 'ok', launchAt: new Date(today).toISOString() },
    { forkId: 'dead-x', pid: 999, pidStart: 'dead', launchAt: new Date(today).toISOString() },
    { forkId: 'reused-x', pid: 100, pidStart: 'old-start', launchAt: new Date(today).toISOString() },
    { forkId: 'live-today', pid: 100, pidStart: 'ok', launchAt: new Date(today + 5 * MIN).toISOString() },
    { forkId: 'live-yest', pid: 100, pidStart: 'ok', launchAt: new Date(yesterday).toISOString() },
  ]) {
    writeLiveFork(e.home, {
      ...entry,
      project: e.project,
      profile: 'interactive',
      engine: 'claude',
      model: 'claude-opus-5-5',
      key: t.key,
      baseSession: 'b1',
      baseBuiltAt: new Date(today).toISOString(),
      sessionId: null,
      first: null,
      lastRequestAt: null,
    });
  }

  // Legacy system-prompt open record (AC-42).
  appendRecord(e.home, {
    at: new Date(today).toISOString(),
    kind: 'open',
    project: e.project,
    profile: 'interactive',
    mode: 'system-prompt',
    route: 'system-prompt',
    engine: 'claude',
    engineVersion: t.engineVersion,
    model: 'claude-opus-5-5',
    tools: 'all',
    key: 'legacy-sp-key',
    fromSession: null,
    session: 'sp-open-1',
    base: 'with-base',
    first: { input: 2, cacheRead: 30_000, cacheWrite: 5_000, output: 10 },
    total: { input: 500, cacheRead: 150_000, cacheWrite: 49_500, output: 10_000 },
    refPrefix: null,
    readShare: null,
    ownTokens: null,
    cacheMiss: false,
    outcome: 'ok',
  });

  const checkAlive = (pid: number, pidStart: string | null) => pid === 100 && pidStart === 'ok';
  const periodToday = resolvePeriod({ today: true }, today + 10 * MIN);
  const sumToday = computeSummary(e.home, periodToday, { project: e.project, checkAlive });
  const tbToday = sumToday.projects[0].terminal.find((r) => r.mode === 'terminal-base')!;
  assert.equal(tbToday.opens, 2, 'AC-40 & AC-41: 1 closed + 1 active today; deduped done-1; dropped dead/reused/yesterday');
  assert.equal(tbToday.activeOpens, 1);
  assert.match(formatStatsRow(tbToday), /2 forks \(1 active\)/);
  assert.match(formatTotals(sumToday), /1 active/);

  // AC-42: legacy system-prompt open counted in opens & first-request totals, excluded from paid.
  const spRow = sumToday.projects[0].terminal.find((r) => r.mode === 'system-prompt')!;
  assert.equal(spRow.opens, 1);
  assert.equal(spRow.rawCacheRead, 30_000);
  assert.equal(spRow.rawCacheWrite, 5_000);
  assert.equal(spRow.paidEquivalents, 0, 'legacy open total excluded from paid');
  assert.match(formatStatsRow(spRow), /1 open/);

  // AC-43: --card excludes still-running opens.
  const periodWeek = resolvePeriod({ week: true }, today + 10 * MIN);
  const sumCard = computeSummary(e.home, periodWeek, { project: e.project, includeActive: false, checkAlive });
  const tbCard = sumCard.projects[0].terminal.find((r) => r.mode === 'terminal-base')!;
  assert.equal(tbCard.opens, 1, 'AC-43: card summary counts only completed open');
  assert.equal(tbCard.activeOpens, 0);
  const card = buildCard(sumCard, { faberCache: '0.8.0', claudeCode: '2.1.346' });
  assert.equal(card.cardVersion, 2);

  // Also verify sweepDeadLiveForks removes dead + PID-reused and keeps live entries.
  assert.equal(sweepDeadLiveForks(e.home, checkAlive), 2);
  assert.equal(
    computeStats(e.home, { project: e.project, checkAlive }).find((r) => r.mode === 'terminal-base')?.activeOpens,
    2,
    'plain stats without period filter counts both active opens (today + yesterday)',
  );
});
