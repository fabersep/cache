import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { status } from '../src/core.js';
import {
  DESKTOP_HEAD_TOKENS,
  DesktopBaseRegistry,
  desktopBaseTitle,
  FORK_TITLE_INSTRUCTION,
  displayModelName,
  estimateDesktopKeepWarmCost,
  parseBaseSkillPrompt,
  recordKeepWarmSession,
  recordSessionUsage,
  sameDesktopProject,
  startDesktopBase,
} from '../src/desktop-base.js';
import { planDesktopKeepWarm } from '../src/desktop-watcher.js';
import { setup } from './helpers.js';

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');
const BASE_SKILL = path.join(REPO_ROOT, 'plugin', 'skills', 'faber-cache-base', 'SKILL.md');
const KEEP_WARM_SKILL = path.join(REPO_ROOT, 'plugin', 'skills', 'faber-cache-keep-warm', 'SKILL.md');
const MOD_PATH = path.join(REPO_ROOT, 'plugin', 'hooks', 'status-band.mjs');

const OPUS = 'claude-opus-5-5';
const forkNote = (host: string, task: string): string =>
  `<system-reminder>The user forked this session from ${host}</system-reminder>\n${task}`;

/** One assistant request in a Claude Code transcript line. */
function line(sessionId: string, id: string, at: string, read: number, write: number, input: number): string {
  return JSON.stringify({
    type: 'assistant',
    sessionId,
    timestamp: at,
    message: {
      id,
      model: OPUS,
      usage: { cache_read_input_tokens: read, cache_creation_input_tokens: write, input_tokens: input, output_tokens: 10 },
    },
  });
}

// FR-02.3: several bases

test('06 AC-49: two sessions can each hold a current base of the same project and model', () => {
  const e = setup();
  const t0800 = Date.parse('2026-12-12T08:00:00.000Z');
  const a = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: OPUS,
    sessionId: 'sess-a',
    hostSessionId: 'local_a',
    now: t0800,
  });
  // Session A is inactive: no watcher, last read over an hour ago.
  const t1000 = Date.parse('2026-12-12T10:00:00.000Z');
  const b = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: OPUS,
    sessionId: 'sess-b',
    hostSessionId: 'local_b',
    now: t1000,
  });
  assert.equal(b.replacedBaseId, null);
  assert.equal(b.activeBase, null);

  const st = status(e.ctx({ now: () => t1000 }), { project: e.project });
  assert.deepEqual(
    st.desktopBases.map((x) => [x.id, x.status]).sort(),
    [
      [a.base.id, 'current'],
      [b.base.id, 'current'],
    ].sort(),
  );

  // A base started just now is active, so a base from the CLI in session C warns, but nothing is replaced.
  startDesktopBase(e.home, e.ctx().config, { project: e.project, model: OPUS, sessionId: 'sess-d', hostSessionId: 'local_d' });
  const cli = e.cli(['desktop-base', '--project', e.project, '--model', OPUS], {
    CLAUDE_CODE_SESSION_ID: 'sess-c',
    CLAUDE_CODE_HOST_SESSION_ID: 'local_c',
  });
  assert.equal(cli.code, 0, cli.stderr);
  assert.match(cli.stderr, /^warning: a base of this project/m);
  const current = new DesktopBaseRegistry(e.home).forProject(path.resolve(e.project)).filter((x) => x.status === 'current');
  assert.equal(current.length, 4);
});

// FR-02.6: guard, warning once the request is made

test('06 AC-51: a second base while a base is active is kept, with a warning naming its start time', () => {
  const e = setup();
  const t0900 = Date.parse('2026-12-12T09:00:00.000Z');
  const first = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: OPUS,
    sessionId: 'sess-1',
    hostSessionId: 'local_1',
    now: t0900,
  });
  const second = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: OPUS,
    sessionId: 'sess-2',
    hostSessionId: 'local_2',
    now: t0900 + 20 * 60_000,
  });
  assert.deepEqual(second.activeBase, { id: first.base.id, startedAt: first.base.startedAt, model: OPUS });
  assert.equal(second.replacedBaseId, null);
  assert.ok(second.chunkFiles.length > 0, 'the new base still loads the packet');
  const reg = new DesktopBaseRegistry(e.home);
  assert.equal(reg.get(first.base.id)?.status, 'current');
  assert.equal(reg.get(second.base.id)?.status, 'current');

  const skill = fs.readFileSync(BASE_SKILL, 'utf8');
  assert.match(skill, /`warning: a base of this project/);
  assert.match(skill, /already active \(its start time\)/);
  assert.match(skill, /argument-hint: "\[new\] \[HH:MM\|no\]"/);
});

test('06 AC-51: a base with a running watcher is active even when last read over an hour ago', () => {
  const e = setup();
  const t0800 = Date.parse('2026-12-12T08:00:00.000Z');
  const first = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: OPUS,
    sessionId: 'sess-1',
    hostSessionId: 'local_1',
    now: t0800,
  });
  const t1000 = Date.parse('2026-12-12T10:00:00.000Z');
  new DesktopBaseRegistry(e.home).update(first.base.id, (b) => {
    b.keepWarm = { ...b.keepWarm!, enabled: true, state: 'running', heartbeatAt: new Date(t1000 - 10_000).toISOString() };
  });
  const second = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: OPUS,
    sessionId: 'sess-2',
    hostSessionId: 'local_2',
    now: t1000,
  });
  assert.equal(second.activeBase?.id, first.base.id);
});

// FR-02.6: guard before any request (R-09 answered 2026-12-18)

test('06 AC-50: the hook stops a second base prompt while a base of the project is active', () => {
  const e = setup();
  const now = Date.now();
  startDesktopBase(e.home, e.ctx().config, { project: e.project, model: OPUS, sessionId: 'sess-b', hostSessionId: 'local_b', now });
  const hook = (session: string, prompt: string, cwd = e.project): string =>
    e.cli(['desktop-hook-prompt'], { CLAUDE_CODE_SESSION_ID: session }, JSON.stringify({ session_id: session, prompt, cwd })).stdout;

  for (const prompt of ['/faber-cache-base', '/faber-cache-desktop:faber-cache-base 18:00']) {
    const out = JSON.parse(hook('sess-new', prompt)) as { decision: string; reason: string };
    assert.equal(out.decision, 'block', prompt);
    assert.match(out.reason, /a base of this project is already active \(Opus 5\.5, started \d\d:\d\d\)/);
    assert.match(out.reason, /Fork it for this task, or run \/faber-cache-base new/);
  }
  // A stopped prompt records nothing for the session.
  assert.equal(new DesktopBaseRegistry(e.home).load().length, 1);

  assert.equal(hook('sess-new', '/faber-cache-base new 18:00'), '', '`new` goes on');
  assert.equal(hook('sess-new', '/faber-cache-baseline'), '', 'another command');
  assert.equal(hook('sess-new', 'please run /faber-cache-base'), '', 'not a typed skill prompt');
  assert.equal(hook('sess-b', '/faber-cache-base'), '', 'the base refreshes itself');
  const other = path.join(path.dirname(e.project), 'other');
  fs.mkdirSync(other);
  assert.equal(hook('sess-new', '/faber-cache-base', other), '', 'another project');
  // A fork's first prompt carries the fork note; the skill there starts a sub-base.
  const forkOut = hook('sess-f', forkNote('local_b', '/faber-cache-base'));
  assert.doesNotMatch(forkOut, /"decision"/);
  assert.equal(hook('sess-f', '/faber-cache-base'), '', 'a known fork starts a sub-base');
});

test('06 AC-50: no stop once the base is no longer active', () => {
  const e = setup();
  const old = Date.now() - 3 * 60 * 60_000;
  startDesktopBase(e.home, e.ctx().config, { project: e.project, model: OPUS, sessionId: 'sess-b', hostSessionId: 'local_b', now: old });
  const out = e.cli(
    ['desktop-hook-prompt'],
    { CLAUDE_CODE_SESSION_ID: 'sess-new' },
    JSON.stringify({ session_id: 'sess-new', prompt: '/faber-cache-base', cwd: e.project }),
  ).stdout;
  assert.equal(out, '');
});

test('06 FR-02.6: a git worktree of the project counts as the same project', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'faber-cache-wt-'));
  const main = path.join(root, 'repo');
  const wt = path.join(main, '.claude', 'worktrees', 'w1');
  fs.mkdirSync(path.join(main, '.git', 'worktrees', 'w1'), { recursive: true });
  fs.mkdirSync(wt, { recursive: true });
  fs.writeFileSync(path.join(wt, '.git'), `gitdir: ${path.join(main, '.git', 'worktrees', 'w1')}\n`);
  assert.equal(sameDesktopProject(main, wt), true);
  assert.equal(sameDesktopProject(main, root), false);
  assert.deepEqual(parseBaseSkillPrompt('/faber-cache-desktop:faber-cache-base new'), { isNew: true });
  assert.deepEqual(parseBaseSkillPrompt('  /faber-cache-base 18:00'), { isNew: false });
  assert.equal(parseBaseSkillPrompt('/faber-cache-keep-warm'), null);
});

test('06 AC-52: a base on another model gets no warning, and both are listed apart', () => {
  const e = setup();
  const t0900 = Date.parse('2026-12-12T09:00:00.000Z');
  const opus = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: OPUS,
    sessionId: 'sess-o',
    hostSessionId: 'local_o',
    now: t0900,
  });
  const sonnet = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-sonnet-5-5',
    sessionId: 'sess-s',
    hostSessionId: 'local_s',
    now: t0900 + 60_000,
  });
  assert.equal(sonnet.activeBase, null);
  const st = status(e.ctx({ now: () => t0900 + 120_000 }), { project: e.project });
  assert.equal(st.desktopBases.filter((b) => b.status === 'current').length, 2);
  assert.ok(st.desktopBases.some((b) => b.id === opus.base.id && b.model === OPUS));
});

// FR-02.7: sub-base

test('06 AC-53: the skill in a fork starts a sub-base with no packet read, parent kept, listed as a tree', () => {
  const e = setup();
  const t0900 = Date.parse('2026-12-12T09:00:00.000Z');
  const parent = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: OPUS,
    sessionId: 'sess-p',
    hostSessionId: 'local_p',
    now: t0900,
  });
  const reg = new DesktopBaseRegistry(e.home);
  reg.recordPromptActivity({
    sessionId: 'sess-f',
    hostSessionId: 'local_f',
    prompt: forkNote('local_p', 'start a sub-base'),
    now: t0900 + 10 * 60_000,
  });

  const cli = e.cli(['desktop-base', '--project', e.project, '--model', OPUS], {
    CLAUDE_CODE_SESSION_ID: 'sess-f',
    CLAUDE_CODE_HOST_SESSION_ID: 'local_f',
  });
  assert.equal(cli.code, 0, cli.stderr);
  assert.equal(cli.stdout.trim(), '', 'no packet file is listed for a sub-base');
  assert.match(cli.stderr, new RegExp(`^sub-base of base ${parent.base.id} .*read no file`, 'm'));
  assert.doesNotMatch(cli.stderr, /^warning:/m, 'a sub-base gets no second-base warning');

  const bases = reg.forProject(path.resolve(e.project));
  const sub = bases.find((b) => b.sessionId === 'sess-f')!;
  assert.equal(sub.parentId, parent.base.id);
  assert.deepEqual(sub.chunkFiles, []);
  assert.equal(reg.get(parent.base.id)?.status, 'current');

  // Keep-warm runs on the sub-base for the default span, from this session.
  const plan = planDesktopKeepWarm(e.home, { baseId: sub.id, until: 'default', now: t0900 + 11 * 60_000 });
  assert.equal(plan.enabled, true);
  assert.equal(plan.until, new Date(t0900 + 11 * 60_000 + 4 * 3_600_000).toISOString());

  const st = e.cli(['status', '--project', e.project]);
  assert.equal(st.code, 0, st.stderr);
  const lines = st.stdout.split('\n');
  const pIdx = lines.findIndex((l) => l.startsWith(`* ${parent.base.id}`));
  const cIdx = lines.findIndex((l) => l.startsWith(`  * ${sub.id}`));
  assert.ok(pIdx >= 0 && cIdx > pIdx, `sub-base listed under its parent:\n${st.stdout}`);
  assert.match(lines[cIdx], new RegExp(`child of base ${parent.base.id}`));

  const skill = fs.readFileSync(BASE_SKILL, 'utf8');
  assert.match(skill, /read no file/i);
});

test('06 AC-53: the sub-base band names its parent', async () => {
  const e = setup();
  const parent = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: OPUS,
    sessionId: 'sess-p',
    hostSessionId: 'local_p',
    now: Date.parse('2026-12-12T09:12:00.000Z'),
  });
  const reg = new DesktopBaseRegistry(e.home);
  reg.recordPromptActivity({ sessionId: 'sess-f', prompt: forkNote('local_p', 'x'), now: Date.parse('2026-12-12T09:20:00.000Z') });
  startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: OPUS,
    sessionId: 'sess-f',
    hostSessionId: 'local_f',
    now: Date.parse('2026-12-12T09:21:00.000Z'),
  });
  const mod = (await import(pathToFileURL(MOD_PATH).href)) as {
    findMatchingBase: (bases: unknown[], ctx: { sessionId: string }) => { base: unknown; kind: string; parent?: unknown } | null;
    formatStatusBand: (o: Record<string, unknown>) => string;
    localHHMM: (ms: number) => string;
  };
  const bases = reg.load();
  const match = mod.findMatchingBase(bases, { sessionId: 'sess-f' })!;
  assert.equal(match.kind, 'base');
  const band = mod.formatStatusBand({ ...match, sessionId: 'sess-f', nowMs: Date.parse('2026-12-12T09:22:00.000Z') });
  assert.match(band, new RegExp(`base \\(child of base ${mod.localHHMM(Date.parse(parent.base.startedAt))}\\)`));
});

// FR-02.8: fork of a fork

test('06 AC-54: a fork of a fork that is not a base is joined to the nearest base and holds its ping back', () => {
  const e = setup();
  const t0900 = Date.parse('2026-12-12T09:00:00.000Z');
  const base = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: OPUS,
    sessionId: 'sess-b',
    hostSessionId: 'local_b',
    now: t0900,
  });
  const reg = new DesktopBaseRegistry(e.home);
  const f1 = reg.recordPromptActivity({
    sessionId: 'sess-f1',
    hostSessionId: 'local_f1',
    prompt: forkNote('local_b', 'task 1'),
    now: t0900 + 10 * 60_000,
  });
  assert.deepEqual(f1, { kind: 'fork', baseId: base.base.id, firstPrompt: true });
  assert.deepEqual(reg.get(base.base.id)?.forkHostIds, ['local_f1']);

  const t0940 = t0900 + 40 * 60_000;
  const f2 = reg.recordPromptActivity({
    sessionId: 'sess-f2',
    hostSessionId: 'local_f2',
    prompt: forkNote('local_f1', 'task 2'),
    now: t0940,
  });
  assert.deepEqual(f2, { kind: 'fork', baseId: base.base.id, firstPrompt: true });
  const saved = reg.get(base.base.id)!;
  assert.deepEqual(saved.forkSessionIds, ['sess-f1', 'sess-f2']);
  assert.equal(saved.lastForkStartAt, new Date(t0940).toISOString());

  // A third level joins the same base too.
  const f3 = reg.recordPromptActivity({ sessionId: 'sess-f3', prompt: forkNote('local_f2', 'task 3'), now: t0940 + 60_000 });
  assert.equal(f3.baseId, base.base.id);
  // A later prompt of a known fork is not a first prompt.
  assert.equal(reg.recordPromptActivity({ sessionId: 'sess-f2', prompt: 'more', now: t0940 + 120_000 }).firstPrompt, false);
});

test('06 AC-54: a fork of a sub-base joins the sub-base, not its parent', () => {
  const e = setup();
  const t0900 = Date.parse('2026-12-12T09:00:00.000Z');
  const parent = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: OPUS,
    sessionId: 'sess-p',
    hostSessionId: 'local_p',
    now: t0900,
  });
  const reg = new DesktopBaseRegistry(e.home);
  reg.recordPromptActivity({ sessionId: 'sess-s', hostSessionId: 'local_s', prompt: forkNote('local_p', 'x'), now: t0900 + 60_000 });
  const sub = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: OPUS,
    sessionId: 'sess-s',
    hostSessionId: 'local_s',
    now: t0900 + 120_000,
  });
  const res = reg.recordPromptActivity({ sessionId: 'sess-sf', prompt: forkNote('local_s', 'y'), now: t0900 + 180_000 });
  assert.equal(res.baseId, sub.base.id);
  assert.notEqual(res.baseId, parent.base.id);
});

// FR-06: keep-warm for any session

test('06 AC-55: faber-cache-keep-warm records a session with no packet, sized from its transcript', () => {
  const e = setup();
  const t1500 = Date.parse('2026-12-12T15:00:00.000Z');
  const claudeDir = path.join(path.dirname(e.home), 'claude-config');
  const tDir = path.join(claudeDir, 'projects', '-some-project');
  fs.mkdirSync(tDir, { recursive: true });
  fs.writeFileSync(
    path.join(tDir, 'sess-long.jsonl'),
    [
      line('sess-long', 'm1', '2026-12-12T13:00:00.000Z', 20_000, 30_000, 5),
      line('sess-long', 'm2', '2026-12-12T14:50:00.000Z', 148_000, 1_990, 10),
    ].join('\n') + '\n',
  );

  const cli = e.cli(['desktop-keep-warm-session', '--project', e.project, '--model', OPUS], {
    CLAUDE_CODE_SESSION_ID: 'sess-long',
    CLAUDE_CODE_HOST_SESSION_ID: 'local_long',
    CLAUDE_CONFIG_DIR: claudeDir,
  });
  assert.equal(cli.code, 0, cli.stderr);
  assert.match(cli.stdout, /^recorded this session as base \S+ with no packet$/m);
  assert.equal(fs.existsSync(path.join(e.home, 'packets')), false, 'nothing is rendered');

  const reg = new DesktopBaseRegistry(e.home);
  const base = reg.load().find((b) => b.sessionId === 'sess-long')!;
  assert.equal(base.packet, false);
  assert.deepEqual(base.chunkFiles, []);
  assert.equal(base.sessionUsage?.['sess-long']?.lastRequestSize, 150_000);

  const plan = planDesktopKeepWarm(e.home, { baseId: base.id, until: 'default', now: t1500 });
  assert.equal(plan.enabled, true);
  assert.equal(plan.cost?.baseTokens, 150_000);
  assert.equal(plan.cost?.sizeSource, 'session');

  // Not stale in status, and listed with no packet.
  const st = status(e.ctx({ now: () => t1500 }), { project: e.project });
  assert.equal(st.desktopBases.find((b) => b.id === base.id)?.stale, false);

  // Run again in a base: only the end time changes.
  const again = e.cli(['desktop-keep-warm-session', '--project', e.project, '--model', OPUS], {
    CLAUDE_CODE_SESSION_ID: 'sess-long',
    CLAUDE_CONFIG_DIR: claudeDir,
  });
  assert.match(again.stdout, new RegExp(`already base ${base.id}; only its keep-warm end time changes`));
  assert.equal(reg.load().filter((b) => b.sessionId === 'sess-long').length, 1);

  // Its forks join it like any base.
  assert.equal(reg.recordPromptActivity({ sessionId: 'sess-k1', prompt: forkNote('local_long', 'z') }).baseId, base.id);

  const skill = fs.readFileSync(KEEP_WARM_SKILL, 'utf8');
  assert.match(skill, /^---\n[\s\S]*name:\s*faber-cache-keep-warm[\s\S]*---/);
  assert.match(skill, /faber-cache desktop-keep-warm-session --project \. --model/);
  assert.match(skill, /faber-cache desktop-keep-warm-plan --until <default\|HH:MM\|no>/);
  assert.match(skill, /faber-cache desktop-watch/);
  assert.match(skill, /Read no file/);
});

test('06 AC-55: keep-warm in a session that is already a base keeps that base', () => {
  const e = setup();
  const base = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: OPUS,
    sessionId: 'sess-b',
    hostSessionId: 'local_b',
  });
  const res = recordKeepWarmSession(e.home, { project: e.project, model: OPUS, sessionId: 'sess-b' });
  assert.equal(res.existing, true);
  assert.equal(res.base.id, base.base.id);
});

// FR-03.11: estimate from the session's recorded size

test('06 AC-56: the keep-warm estimate uses the session recorded size, marked as estimated', () => {
  const e = setup();
  const t0900 = Date.parse('2026-12-12T09:00:00.000Z');
  const res = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: OPUS,
    sessionId: 'sess-b',
    hostSessionId: 'local_b',
    now: t0900,
  });
  const before = planDesktopKeepWarm(e.home, { baseId: res.base.id, until: '2026-12-12T18:00:00.000Z', now: t0900 });
  assert.equal(before.cost?.sizeSource, 'packet');
  assert.equal(before.cost?.baseTokens, DESKTOP_HEAD_TOKENS + Math.ceil(res.base.packetBytes / 4));

  const transcript = path.join(path.dirname(e.home), 'sess-b.jsonl');
  fs.writeFileSync(transcript, line('sess-b', 'm1', '2026-12-12T09:30:00.000Z', 140_000, 9_000, 1_000) + '\n');
  recordSessionUsage(e.home, { sessionId: 'sess-b', transcriptPath: transcript, now: t0900 + 31 * 60_000 });

  const after = planDesktopKeepWarm(e.home, { baseId: res.base.id, until: '2026-12-12T18:00:00.000Z', now: t0900 + 32 * 60_000 });
  const expected = estimateDesktopKeepWarmCost({ model: OPUS, packetBytes: 0, sessionTokens: 150_000 });
  assert.equal(after.cost?.sizeSource, 'session');
  assert.equal(after.cost?.baseTokens, 150_000);
  assert.equal(after.cost?.onePingEquivalents, expected.onePingEquivalents);
  assert.equal(after.cost?.rewriteEquivalents, 2 * (150_000 - 20_000));
  assert.equal(after.cost?.estimated, true);

  const st = status(e.ctx({ now: () => t0900 + 33 * 60_000 }), { project: e.project });
  assert.equal(st.desktopBases[0].costEstimate.baseTokens, 150_000);
});

// FR-07.2: base title

test('06 AC-60: the base names itself after the model, day, start time and project', () => {
  const e = setup();
  const now = new Date(2026, 11, 12, 9, 0).getTime();
  const res = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: OPUS,
    sessionId: 'sess-t',
    hostSessionId: 'local_t',
    now,
  });
  assert.equal(res.title, `Base · Opus 5.5 · 12.12 09:00 · ${path.basename(path.resolve(e.project))}`);
  assert.equal(desktopBaseTitle('/x/cache', 'claude-haiku-5-5', new Date(2026, 0, 5, 14, 7).getTime()), 'Base · Haiku 5.5 · 05.01 14:07 · cache');

  // A base the app opens in a git worktree is named after the main checkout, not the worktree.
  const repo = path.join(e.root, 'cache');
  const wt = path.join(repo, '.claude', 'worktrees', 'odd-name-1a2b');
  fs.mkdirSync(path.join(repo, '.git', 'worktrees', 'odd-name-1a2b'), { recursive: true });
  fs.mkdirSync(wt, { recursive: true });
  fs.writeFileSync(path.join(wt, '.git'), `gitdir: ${path.join(repo, '.git', 'worktrees', 'odd-name-1a2b')}\n`);
  assert.equal(desktopBaseTitle(wt, OPUS, now), 'Base · Opus 5.5 · 12.12 09:00 · cache');
  assert.equal(displayModelName('claude-sonnet-5-5[1m]'), 'Sonnet 5.5');
  assert.equal(displayModelName('custom-model'), 'custom-model');

  const cli = e.cli(['desktop-base', '--project', e.project, '--model', OPUS], { CLAUDE_CODE_SESSION_ID: 'sess-t2' });
  assert.match(cli.stderr, /^title: Base · Opus 5\.5 · \d\d\.\d\d \d\d:\d\d · .+$/m);
  for (const l of cli.stdout.trim().split('\n')) assert.ok(path.isAbsolute(l), `stdout is only packet files: ${l}`);
});

// FR-07.3: fork title instruction

test('06 AC-61, AC-62: only a fork\'s first prompt gets the title instruction', () => {
  const e = setup();
  startDesktopBase(e.home, e.ctx().config, { project: e.project, model: OPUS, sessionId: 'sess-b', hostSessionId: 'local_b' });
  const hook = (session: string, prompt: string): string =>
    e.cli(['desktop-hook-prompt'], { CLAUDE_CODE_SESSION_ID: session }, JSON.stringify({ session_id: session, prompt })).stdout;

  const first = JSON.parse(hook('sess-f', forkNote('local_b', 'fix the band'))) as {
    hookSpecificOutput: { hookEventName: string; additionalContext: string };
  };
  assert.equal(first.hookSpecificOutput.hookEventName, 'UserPromptSubmit');
  assert.equal(first.hookSpecificOutput.additionalContext, FORK_TITLE_INSTRUCTION);
  assert.match(FORK_TITLE_INSTRUCTION, /title/);
  assert.match(FORK_TITLE_INSTRUCTION, /without "fork" or the project name/);

  assert.equal(hook('sess-f', 'next step'), '', 'a later fork prompt');
  assert.equal(hook('sess-b', 'base prompt'), '', 'a base prompt');
  assert.equal(hook('sess-x', 'a new session with no fork note'), '', 'another session');
});

test('06 AC-63: without the app title tool the skill keeps the title and says so in one line', () => {
  const skill = fs.readFileSync(BASE_SKILL, 'utf8');
  assert.match(skill, /session title tool/);
  assert.match(skill, /The session title could not be set/);
  assert.match(skill, /The base works the same either way/);
});
