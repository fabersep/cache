import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { runTask, status } from '../src/core.js';
import { DesktopBaseRegistry, FORK_TITLE_INSTRUCTION, markDesktopBaseStale, recordSessionUsage, startDesktopBase } from '../src/desktop-base.js';
import { doctor } from '../src/doctor.js';
import { EngineRun, RunOptions, scanForkActivity, sessionFolder } from '../src/engines/claude.js';
import { HealthStore, logError, REPORT_LINE, forkEntry, systemPromptEntry } from '../src/health.js';
import { buildReport, loadReportFile, prefilledIssueLink, projectHash, sendReport, SENDING_DISABLED, stackFrames } from '../src/report.js';
import { Registry } from '../src/registry.js';
import { appendRecord } from '../src/records.js';
import { pathToFileURL } from 'node:url';
import { Env, setup, withConfig } from './helpers.js';

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const band = (await import(pathToFileURL(path.join(REPO_ROOT, 'plugin', 'hooks', 'status-band.mjs')).href)) as { formatStatusBand: (o: any) => string };
const formatStatusBand = band.formatStatusBand;
const MIN = 60_000;
const T0 = Date.parse('2026-12-12T09:00:00.000Z');

/** A runner whose first request reads `read` and writes `write`; the reply is "done". */
function runnerWith(reads: Array<{ read: number; write?: number }>): (o: RunOptions) => Promise<EngineRun> {
  let i = 0;
  return async () => {
    const r = reads[Math.min(i++, reads.length - 1)];
    const first = { input: 5, cacheWrite: r.write ?? 1000, cacheRead: r.read, output: 10 };
    return { reply: 'done', session: `s-${i}`, first, total: first, turns: 1, ok: true, resumeError: false, stopped: false };
  };
}

/** Run the system-prompt route at the given times with the given first-request reads. */
async function runAt(e: Env, steps: Array<{ at: number; read: number }>) {
  let now = 0;
  const ctx = e.ctx({ now: () => now, runner: runnerWith(steps.map((s) => ({ read: s.read }))) });
  const results = [];
  for (const s of steps) {
    now = s.at;
    results.push(await runTask(ctx, { project: e.project, route: 'system-prompt' }, 'task'));
  }
  return { ctx, results, setNow: (t: number) => (now = t) };
}

/** A packet of about `tokens` tokens (bytes / 4) for the system-prompt key. */
function packetOf(e: Env, tokens: number): void {
  fs.writeFileSync(path.join(e.project, 'AGENTS.md'), 'x'.repeat(tokens * 4));
  e.writeConfig({ projects: { [e.project]: { packet: ['AGENTS.md'] } } });
}

// Group A: health states

test('09 AC-01: a healthy entry shows "likely warm until"', async () => {
  const e = setup();
  const { ctx, setNow } = await runAt(e, [{ at: T0, read: 20000 }]);
  setNow(T0 + 10 * MIN);
  const k = status(ctx, { project: e.project }).systemPromptKeys[0];
  assert.equal(k.health, null);
  assert.equal(k.likelyWarmUntil, new Date(T0 + 60 * MIN).toISOString());
});

test('09 AC-04: a run that lost the packet marks the key broken, with both reads as evidence', async () => {
  const e = setup();
  packetOf(e, 30000);
  const { ctx, results } = await runAt(e, [
    { at: T0, read: 75000 },
    { at: T0 + 20 * MIN, read: 45000 },
  ]);
  const h = new HealthStore(ctx.home).get(systemPromptEntry(results[1].record.key));
  assert.equal(h?.state, 'broken');
  assert.equal(h?.evidence.cacheRead, 45000);
  assert.equal(h?.evidence.referenceRead, 75000);
  assert.equal(results[1].health?.state, 'broken');
  assert.equal(results[1].record.health?.state, 'broken');
});

test('09 AC-02: an entry not ok shows its state instead of "likely warm until"', async () => {
  const e = setup();
  packetOf(e, 30000);
  const { ctx } = await runAt(e, [
    { at: T0, read: 75000 },
    { at: T0 + 20 * MIN, read: 45000 },
  ]);
  const k = status(ctx, { project: e.project }).systemPromptKeys[0];
  assert.equal(k.health?.state, 'broken');
  assert.equal(k.likelyWarmUntil, null);
});

test('09 AC-05: the first run of a stretch is never flagged', async () => {
  const e = setup();
  packetOf(e, 30000);
  const { ctx, results } = await runAt(e, [{ at: T0, read: 20000 }]);
  assert.equal(new HealthStore(ctx.home).get(systemPromptEntry(results[0].record.key)), null);
});

test('09 AC-06: a run after the lifetime is not flagged and the key shows as expired', async () => {
  const e = setup();
  packetOf(e, 30000);
  const { ctx, results, setNow } = await runAt(e, [
    { at: T0, read: 75000 },
    { at: T0 + 70 * MIN, read: 20000 },
  ]);
  assert.equal(new HealthStore(ctx.home).get(systemPromptEntry(results[1].record.key)), null);
  setNow(T0 + 140 * MIN);
  assert.equal(status(ctx, { project: e.project }).systemPromptKeys[0].likelyExpired, true);
});

test('09 AC-07: a Claude Code update marks the key likely dropped', async () => {
  const e = setup();
  const { ctx, setNow } = await runAt(e, [{ at: T0, read: 20000 }]);
  process.env.FAKE_VERSION = '9.9.9';
  const { resetVersionCache } = await import('../src/engines/claude.js');
  resetVersionCache();
  try {
    setNow(T0 + 10 * MIN);
    const s = status(ctx, { project: e.project });
    const old = s.systemPromptKeys.find((k) => k.engineVersion !== '9.9.9');
    assert.equal(old?.health?.state, 'likely-dropped');
    assert.match(old!.health!.cause, /Claude Code changed from .* to 9\.9\.9/);
  } finally {
    delete process.env.FAKE_VERSION;
    resetVersionCache();
  }
});

test('09 AC-08: a run back at the reference read clears broken', async () => {
  const e = setup();
  packetOf(e, 30000);
  const { ctx, results } = await runAt(e, [
    { at: T0, read: 75000 },
    { at: T0 + 20 * MIN, read: 45000 },
    { at: T0 + 30 * MIN, read: 75000 },
  ]);
  assert.equal(new HealthStore(ctx.home).get(systemPromptEntry(results[2].record.key)), null);
  assert.equal(results[2].health, null);
});

test('09 AC-09: an interactive session with no reported usage changes nothing', async () => {
  const e = setup();
  packetOf(e, 30000);
  const { ctx, results } = await runAt(e, [{ at: T0, read: 75000 }]);
  // An open record with no usage (the launched session reported none).
  appendRecord(ctx.home, { ...results[0].record, at: new Date(T0 + 5 * MIN).toISOString(), kind: 'open', first: null, total: null });
  assert.equal(new HealthStore(ctx.home).get(systemPromptEntry(results[0].record.key)), null);
});

// Group C: fork route

test('09 AC-10: a flagged fork marks its base broken with its read share', async () => {
  const e = setup();
  const ctx = withConfig(e, { bar: 0.9 });
  const first = await runTask(ctx, { project: e.project, route: 'fork', uses: 5 }, 'one');
  assert.ok(first.ok);
  process.env.FAKE_FIRST_READ = '10';
  try {
    const r = await runTask(ctx, { project: e.project, route: 'fork' }, 'two');
    assert.equal(r.record.cacheMiss, true);
    const h = new HealthStore(e.home).get(forkEntry(r.record.key));
    assert.equal(h?.state, 'broken');
    assert.equal(h?.evidence.readShare, r.record.readShare);
  } finally {
    delete process.env.FAKE_FIRST_READ;
  }
});

function writeSession(e: Env, name: string, lines: unknown[]): void {
  const dir = sessionFolder(e.project);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
}

test('09 AC-11: unreadable session files mark the fork-route base unknown', async () => {
  const e = setup();
  const ctx = e.ctx();
  await runTask(ctx, { project: e.project, route: 'fork', uses: 5 }, 'one');
  // The fake engine keeps its sessions elsewhere: this folder holds only files of an unknown form.
  writeSession(e, 'a.jsonl', [{ type: 'user', text: 'no parent line' }]);
  const entry = Object.values(new Registry(e.home).load().bases)[0];
  ctx.forkActivity(entry);
  const h = new HealthStore(e.home).get(forkEntry(entry.key));
  assert.equal(h?.state, 'unknown');
  assert.match(h!.cause, /session file format not recognized for Claude Code version/);
});

test('09 AC-12: an empty session folder is not a format problem', async () => {
  const e = setup();
  const ctx = e.ctx();
  await runTask(ctx, { project: e.project, route: 'fork', uses: 5 }, 'one');
  fs.mkdirSync(sessionFolder(e.project), { recursive: true });
  const entry = Object.values(new Registry(e.home).load().bases)[0];
  assert.equal(ctx.forkActivity(entry), null);
  assert.equal(new HealthStore(e.home).get(forkEntry(entry.key)), null);
  assert.equal(scanForkActivity(e.project, ['x']).format, 'empty');
});

test('09 AC-13: doctor shows the session file format check', async () => {
  const e = setup();
  await runTask(e.ctx(), { project: e.project, route: 'fork', uses: 5 }, 'one');
  const entry = Object.values(new Registry(e.home).load().bases)[0];
  writeSession(e, 'fork.jsonl', [{ type: 'derived-from', sessions: [{ id: entry.baseSession }] }]);
  const d = doctor(e.home);
  assert.equal(d.sessionFormat.length, 1);
  assert.match(d.sessionFormat[0].result, /^recognized for Claude Code /);
  const r = e.cli(['doctor']);
  assert.match(r.stdout, /session file format .*: recognized for Claude Code/);
});

// Group D: desktop

const BASE_HOST = 'local_base-1';
const FORK_NOTE = `The user forked this session from ${BASE_HOST}`;

function desktopBase(e: Env, opts: { packetTokens?: number; startedAt?: number; runtimeVersion?: string } = {}) {
  if (opts.packetTokens) {
    fs.writeFileSync(path.join(e.project, 'docs', 'master-prd.md'), 'y'.repeat(opts.packetTokens * 4));
  }
  const env = opts.runtimeVersion ? { CLAUDE_CODE_DESKTOP_APP_VERSION: opts.runtimeVersion } : {};
  const res = startDesktopBase(
    e.home,
    e.ctx().config,
    { project: e.project, model: 'claude-opus-5-5', sessionId: 'base-1', hostSessionId: BASE_HOST, now: opts.startedAt ?? T0 },
    env,
  );
  return res.base;
}

function forkTranscript(e: Env, sessionId: string, at: string, write: number, model = 'claude-opus-5-5'): string {
  const file = path.join(e.root, `${sessionId}.jsonl`);
  const line = {
    type: 'assistant',
    sessionId,
    timestamp: at,
    message: { id: `m-${sessionId}`, model, usage: { input_tokens: 3, cache_creation_input_tokens: write, cache_read_input_tokens: 1000, output_tokens: 5 } },
  };
  fs.writeFileSync(file, JSON.stringify(line) + '\n');
  return file;
}

function forkPrompt(e: Env, sessionId: string, at: number, runtimeVersion?: string) {
  return new DesktopBaseRegistry(e.home).recordPromptActivity({ sessionId, prompt: FORK_NOTE, now: at, runtimeVersion });
}

test('09 AC-14, AC-47: a fork inside the likely-warm time that writes the packet again marks the base broken', () => {
  const e = setup();
  const base = desktopBase(e, { packetTokens: 45000, startedAt: Date.parse('2026-12-12T12:00:00.000Z') });
  forkPrompt(e, 'fork-1', Date.parse('2026-12-12T12:30:00.000Z'));
  recordSessionUsage(e.home, { sessionId: 'fork-1', transcriptPath: forkTranscript(e, 'fork-1', '2026-12-12T12:30:05.000Z', 58000) });
  const b = new DesktopBaseRegistry(e.home).get(base.id)!;
  assert.equal(b.health?.state, 'broken');
  assert.equal(b.health?.evidence.firstWrite, 58000);
  assert.ok(Number(b.health?.evidence.threshold) > 0);
  const band = formatStatusBand({ base: b, kind: 'base', sessionId: 'base-1', nowMs: Date.parse('2026-12-12T12:31:00.000Z') });
  assert.match(band, /broken: /);
  assert.ok(band.includes(REPORT_LINE));
  assert.doesNotMatch(band, /warm until/);
});

test('09 AC-48: a fork that ran /compact before its first request is not judged broken', () => {
  const e = setup();
  const base = desktopBase(e, { packetTokens: 45000, startedAt: Date.parse('2026-12-12T12:00:00.000Z') });
  forkPrompt(e, 'fork-c', Date.parse('2026-12-12T12:30:00.000Z'));
  const file = forkTranscript(e, 'fork-c', '2026-12-12T12:30:20.000Z', 58000);
  const boundary = { type: 'system', subtype: 'compact_boundary', sessionId: 'fork-c', timestamp: '2026-12-12T12:30:15.000Z' };
  fs.writeFileSync(file, JSON.stringify(boundary) + '\n' + fs.readFileSync(file, 'utf8'));
  recordSessionUsage(e.home, { sessionId: 'fork-c', transcriptPath: file });
  const b = new DesktopBaseRegistry(e.home).get(base.id)!;
  assert.equal(b.health?.state ?? null, null);
  assert.equal(b.sessionUsage?.['fork-c']?.firstWrite, 58000);
  assert.equal(b.sessionUsage?.['fork-c']?.firstAfterCompact, true);
});

test('09 AC-46: a fork after the base\'s likely-warm time that writes the base again is not broken', () => {
  const e = setup();
  const base = desktopBase(e, { packetTokens: 45000, startedAt: Date.parse('2026-12-12T12:00:00.000Z') });
  forkPrompt(e, 'fork-1', Date.parse('2026-12-12T14:10:00.000Z'));
  recordSessionUsage(e.home, { sessionId: 'fork-1', transcriptPath: forkTranscript(e, 'fork-1', '2026-12-12T14:10:05.000Z', 58000) });
  const b = new DesktopBaseRegistry(e.home).get(base.id)!;
  assert.equal(b.health ?? null, null);
  const band = formatStatusBand({ base: b, kind: 'base', sessionId: 'base-1', nowMs: Date.parse('2026-12-12T14:11:00.000Z') });
  assert.ok(!band.includes(REPORT_LINE));
  assert.match(band, /warm until ~/);
});

test('09 AC-15: a fork on another model is not flagged and the band says so', () => {
  const e = setup();
  const base = desktopBase(e, { packetTokens: 45000 });
  forkPrompt(e, 'fork-1', T0 + 10 * MIN);
  recordSessionUsage(e.home, {
    sessionId: 'fork-1',
    transcriptPath: forkTranscript(e, 'fork-1', new Date(T0 + 10 * MIN).toISOString(), 70000, 'claude-sonnet-5-5'),
  });
  const b = new DesktopBaseRegistry(e.home).get(base.id)!;
  assert.equal(b.health ?? null, null);
  const band = formatStatusBand({ base: b, kind: 'fork', sessionId: 'fork-1', nowMs: T0 + 11 * MIN });
  assert.match(band, /on another model \(claude-sonnet-5-5\)/);
});

test('09 AC-16: no reported usage, no inference', () => {
  const e = setup();
  const base = desktopBase(e, { packetTokens: 45000 });
  forkPrompt(e, 'fork-1', T0 + 10 * MIN);
  recordSessionUsage(e.home, { sessionId: 'fork-1', transcriptPath: path.join(e.root, 'missing.jsonl') });
  const b = new DesktopBaseRegistry(e.home).get(base.id)!;
  assert.equal(b.health ?? null, null);
  const band = formatStatusBand({ base: b, kind: 'fork', sessionId: 'fork-1', nowMs: T0 + 11 * MIN });
  assert.match(band, /start: not recorded yet/);
});

test('09 AC-17, AC-24: an app update marks the base likely dropped; the fork keeps its own time', () => {
  const e = setup();
  const base = desktopBase(e, { runtimeVersion: '1.0.0' });
  forkPrompt(e, 'fork-1', T0 + 10 * MIN, '1.1.0');
  const b = new DesktopBaseRegistry(e.home).get(base.id)!;
  assert.equal(b.health?.state, 'likely-dropped');
  assert.match(b.health!.advice, /start a new base/);
  const s = status(e.ctx({ now: () => T0 + 11 * MIN }), { project: e.project });
  assert.equal(s.desktopBases[0].health?.state, 'likely-dropped');
  assert.equal(s.desktopBases[0].likelyWarmUntil, null);
  const baseBand = formatStatusBand({ base: b, kind: 'base', sessionId: 'base-1', nowMs: T0 + 11 * MIN });
  assert.match(baseBand, /likely dropped: the desktop app changed from 1\.0\.0 to 1\.1\.0/);
  assert.ok(baseBand.includes(REPORT_LINE));
  assert.doesNotMatch(baseBand, /warm until/);
  const forkBand = formatStatusBand({ base: b, kind: 'fork', sessionId: 'fork-1', sessionLastRequestAt: T0 + 10 * MIN, nowMs: T0 + 11 * MIN });
  assert.match(forkBand, /base likely dropped/);
  assert.match(forkBand, /warm until ~/);
  assert.ok(forkBand.includes(REPORT_LINE));
});

test('09 AC-03: a new base clears the state', () => {
  const e = setup();
  desktopBase(e, { runtimeVersion: '1.0.0' });
  forkPrompt(e, 'fork-1', T0 + 10 * MIN, '1.1.0');
  const again = desktopBase(e, { startedAt: T0 + 20 * MIN });
  const s = status(e.ctx({ now: () => T0 + 21 * MIN }), { project: e.project });
  const current = s.desktopBases.find((b) => b.id === again.id)!;
  assert.equal(current.health, null);
  assert.ok(current.likelyWarmUntil);
});

test('09 AC-18: a changed packet shows as stale in the band', () => {
  const e = setup();
  const base = desktopBase(e);
  fs.writeFileSync(path.join(e.project, 'docs', 'master-prd.md'), '# PRD\nchanged\n');
  markDesktopBaseStale(e.home, e.ctx().config, base.id);
  const b = new DesktopBaseRegistry(e.home).get(base.id)!;
  forkPrompt(e, 'fork-1', T0 + 5 * MIN);
  const band = formatStatusBand({ base: b, kind: 'fork', sessionId: 'fork-1', nowMs: T0 + 6 * MIN });
  assert.match(band, /base stale: packet changed, start a new base/);
});

test('09 AC-19: a keep-warm failure shows as a health warning with the report line', () => {
  const e = setup();
  const base = desktopBase(e);
  const b = new DesktopBaseRegistry(e.home).update(base.id, (x) => {
    x.keepWarm = { ...x.keepWarm!, state: 'error', errorCode: 1 };
  })!;
  const band = formatStatusBand({ base: b, kind: 'base', sessionId: 'base-1', nowMs: T0 + MIN });
  assert.match(band, /keep-warm stopped with an error/);
  assert.ok(band.includes(REPORT_LINE));
  const s = status(e.ctx({ now: () => T0 + MIN }), { project: e.project });
  assert.match(s.desktopBases[0].warnings[0], /keep-warm stopped with an error/);
  assert.equal(s.notOk, true);
});

test('09 AC-20: doctor shows the day\'s counted forks', () => {
  const e = setup();
  const now = Date.now();
  desktopBase(e, { startedAt: now - 5 * MIN });
  forkPrompt(e, 'fork-1', now - 4 * MIN);
  forkPrompt(e, 'fork-2', now - 3 * MIN);
  const d = doctor(e.home);
  assert.equal(d.desktopBases[0].forksToday, 2);
  assert.match(e.cli(['doctor']).stdout, /2 forks counted today/);
});

// Group E: warnings

function brokenKey(e: Env): void {
  // Two CLI runs on the fake engine: the second reads far less than the first.
  packetOf(e, 30000);
  assert.equal(e.cli(['run', '--project', e.project, '--route', 'system-prompt', 'one'], { FAKE_FIRST_READ: '75000' }).code, 0);
}

test('09 AC-21: the warning goes to standard error with the report line', () => {
  const e = setup();
  brokenKey(e);
  const r = e.cli(['run', '--project', e.project, '--route', 'system-prompt', 'two'], { FAKE_FIRST_READ: '45000' });
  assert.equal(r.code, 0, r.stderr);
  const last = r.stderr.trim().split('\n').at(-1)!;
  assert.match(last, /warning: cache key \S+ broken: .*; .*\. Report it: faber-cache report$/);
  assert.doesNotMatch(r.stdout, /Report it/);
});

test('09 AC-22: JSON output keeps its shape and gains the state', () => {
  const e = setup();
  brokenKey(e);
  const r = e.cli(['run', '--project', e.project, '--route', 'system-prompt', '--json', 'two'], { FAKE_FIRST_READ: '45000' });
  const out = JSON.parse(r.stdout)[0];
  for (const k of ['task', 'ok', 'reply', 'record', 'health']) assert.ok(k in out, k);
  assert.equal(out.health, 'broken');
});

test('09 AC-23: status ends with the report line when an entry is not ok', () => {
  const e = setup();
  brokenKey(e);
  e.cli(['run', '--project', e.project, '--route', 'system-prompt', 'two'], { FAKE_FIRST_READ: '45000' });
  const r = e.cli(['status', '--project', e.project]);
  assert.equal(r.stdout.trim().split('\n').at(-1), REPORT_LINE);
  assert.match(r.stdout, /broken: /);
});

test('09 AC-25: an unexpected error prints one line and is logged', () => {
  const e = setup();
  // A records folder that is a file makes the run fail outside the tool's known errors.
  fs.mkdirSync(e.home, { recursive: true });
  fs.writeFileSync(path.join(e.home, 'records'), 'not a folder');
  const r = e.cli(['run', '--project', e.project, '--route', 'system-prompt', 'task']);
  assert.equal(r.code, 1);
  const lines = r.stderr.trim().split('\n');
  assert.equal(lines.length, 1, r.stderr);
  assert.match(lines[0], /^faber-cache: run failed unexpectedly: .*Report it: faber-cache report$/);
  const log = fs.readFileSync(path.join(e.home, 'errors.jsonl'), 'utf8');
  assert.match(log, /"command":"run"/);
  assert.match(log, /"stack":"/);
});

test('09 AC-26, AC-27: a failing hook does not block the prompt and adds nothing to the context', () => {
  const e = setup();
  fs.mkdirSync(e.home, { recursive: true });
  // The records file is a folder: the hook fails reading it.
  fs.mkdirSync(path.join(e.home, 'desktop-bases.json'));
  fs.mkdirSync(path.join(e.home, 'locks'), { recursive: true });
  const r = e.cli(['desktop-hook-prompt'], { CLAUDE_CODE_SESSION_ID: 'fork-1' }, JSON.stringify({ session_id: 'fork-1', prompt: FORK_NOTE }));
  assert.equal(r.code, 0, 'exit 0 never blocks the prompt');
  assert.equal(r.stdout, '', 'no text reaches the model');
  assert.match(fs.readFileSync(path.join(e.home, 'errors.jsonl'), 'utf8'), /desktop-hook-prompt/);

  const ok = setup();
  desktopBase(ok, { runtimeVersion: '1.0.0' });
  const r2 = ok.cli(['desktop-hook-prompt'], { CLAUDE_CODE_DESKTOP_APP_VERSION: '2.0.0' }, JSON.stringify({ session_id: 'fork-1', prompt: FORK_NOTE }));
  assert.equal(r2.code, 0);
  const out = JSON.parse(r2.stdout) as { hookSpecificOutput: { additionalContext: string } };
  assert.equal(out.hookSpecificOutput.additionalContext, FORK_TITLE_INSTRUCTION, 'only the fork title instruction, no health text');
  assert.equal(new DesktopBaseRegistry(ok.home).load()[0].health?.state, 'likely-dropped');
});

test('09 AC-42: the band shows health, expiry and context warnings once each, in order', () => {
  const now = T0 + 3 * 60 * MIN;
  const base = {
    id: 'b',
    model: 'claude-opus-5-5',
    startedAt: new Date(T0).toISOString(),
    health: { state: 'broken', cause: 'x', advice: 'y' },
    forkSessionIds: ['f'],
    sessionUsage: { f: { lastRequestAt: new Date(T0 + 60 * MIN).toISOString(), lastRequestSize: 160000, firstRead: 100, read: 1, write: 1, input: 1 } },
  };
  const band = formatStatusBand({ base, kind: 'fork', sessionId: 'f', nowMs: now });
  const iHealth = band.indexOf('base broken');
  const iExpiry = band.indexOf('cache likely expired at');
  const iContext = band.indexOf('context ~160K');
  assert.ok(iHealth > 0 && iExpiry > iHealth && iContext > iExpiry, band);
  for (const s of ['base broken', 'cache likely expired', 'context ~160K', REPORT_LINE]) {
    assert.equal(band.split(s).length - 1, 1, `${s} once`);
  }
});

// Group F: report

function seedReport(e: Env): void {
  new HealthStore(e.home).set(
    systemPromptEntry('k1'),
    { state: 'broken', cause: 'lost the packet', advice: 'a', at: new Date().toISOString(), evidence: { cacheRead: 45000, referenceRead: 75000 } },
    e.project,
  );
  appendRecord(e.home, {
    at: new Date().toISOString(), kind: 'run', project: e.project, profile: 'p', mode: 'system-prompt', engine: 'claude', engineVersion: '2.1.0',
    model: 'm', tools: 'all', key: 'k1', route: 'system-prompt', fromSession: null, session: 's', base: 'system-prompt',
    first: { input: 1, cacheWrite: 2, cacheRead: 45000, output: 3 }, total: null, refPrefix: null, readShare: null, ownTokens: null,
    cacheMiss: false, outcome: 'ok', task: 'SECRET PROMPT SENTENCE',
  });
}

test('09 AC-28, AC-35: the report holds versions, platform, states, errors and records, and --print asks nothing', async () => {
  const e = setup();
  seedReport(e);
  logError(e.home, 'run', new TypeError('first'));
  logError(e.home, 'desktop-hook-stop', new RangeError('second'));
  const r = e.cli(['report', '--print']);
  assert.equal(r.code, 0, r.stderr);
  assert.doesNotMatch(r.stdout, /\[y\/N\]/);
  for (const re of [/faber-cache: \d/, /Claude Code: /, /OS: /, /Node: v/, /terminal key k1.*broken, lost the packet/, /run: TypeError/, /desktop-hook-stop: RangeError/, /run system-prompt key k1 .*read 45000/]) {
    assert.match(r.stdout, re);
  }
  assert.match(r.stdout, /report file: /);
});

test('09 AC-29, AC-31, AC-44: the report removes paths, names, e-mail and message text', async () => {
  const e = setup();
  const named = path.join(e.root, 'acme-billing');
  fs.mkdirSync(named);
  fs.cpSync(e.project, named, { recursive: true });
  e.project = named;
  seedReport(e);
  const err = new Error('a sentence from a prompt and a packet line');
  err.stack = `Error: a sentence from a prompt\n    at run (${named}/src/x.js:3:4)\n    at main (${e.root}/dev@example.com/y.js:9:1)`;
  logError(e.home, 'run', err);
  const a = buildReport(e.home, { env: { ...process.env, HOME: e.root } }).text;
  const b = buildReport(e.home, { env: { ...process.env, HOME: e.root } }).text;
  for (const text of [a, b]) {
    assert.ok(!text.includes('acme-billing'), text);
    assert.ok(!text.includes(e.root));
    assert.ok(!text.includes('a sentence from a prompt'));
    assert.ok(!text.includes('SECRET PROMPT SENTENCE'));
    assert.ok(!text.includes('dev@example.com'));
    assert.ok(text.includes(projectHash(named)));
    assert.match(text, /run: Error at project-[0-9a-f]{8}\/src\/x\.js:3/);
  }
});

test('09 AC-30: the report replaces a found secret with a marker', async () => {
  const e = setup();
  const err = new Error('x');
  err.stack = 'Error: x\n    at f (/srv/ghp_abcdefghijklmnopqrstuvwxyz0123/a.js:1:1)';
  logError(e.home, 'run', err);
  const r = buildReport(e.home);
  assert.ok(!r.text.includes('ghp_abcdefghijklmnopqrstuvwxyz0123'));
  assert.ok(r.text.includes('[REDACTED]'));
  assert.equal(r.removed, 1);
  assert.match(r.text, /secrets removed: 1/);
});

function fakeGh(e: Env, opts: { loggedIn: boolean }): string {
  const script = path.join(e.root, 'gh.mjs');
  fs.writeFileSync(
    script,
    `import fs from 'node:fs';
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(path.join(e.root, 'gh-calls.jsonl'))}, JSON.stringify(args) + '\\n');
if (args[0] === 'auth') process.exit(${opts.loggedIn ? 0 : 1});
if (args[0] === 'issue') { console.log('https://github.com/fabersep/cache/issues/999'); process.exit(0); }
process.exit(1);
`,
  );
  return script;
}

function ghCalls(e: Env): string[][] {
  try {
    return fs.readFileSync(path.join(e.root, 'gh-calls.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  } catch {
    return [];
  }
}

test('09 AC-32: without a yes nothing is sent', () => {
  const e = setup();
  const gh = fakeGh(e, { loggedIn: true });
  const r = e.cli(['report'], { FABER_CACHE_GH_BIN: gh }, 'no\n');
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /nothing was sent/);
  assert.equal(ghCalls(e).filter((c) => c[0] === 'issue').length, 0);
  assert.equal(fs.readdirSync(path.join(e.home, 'reports')).length, 1);
});

test('09 AC-33: with a yes and gh, an issue is opened with the surface label', () => {
  const e = setup();
  const gh = fakeGh(e, { loggedIn: true });
  const r = e.cli(['report'], { FABER_CACHE_GH_BIN: gh }, 'y\n');
  assert.match(r.stdout, /issue opened: https:\/\/github\.com\/fabersep\/cache\/issues\/999/);
  const issue = ghCalls(e).find((c) => c[0] === 'issue')!;
  assert.deepEqual(issue.slice(0, 4), ['issue', 'create', '--repo', 'fabersep/cache']);
  assert.ok(issue.includes('--label') && issue.includes('surface: terminal'));
});

test('09 AC-34: with a yes and no gh, a prefilled link is printed with the report file', () => {
  const e = setup();
  const r = e.cli(['report'], { FABER_CACHE_GH_BIN: path.join(e.root, 'no-gh.mjs') }, 'yes\n');
  assert.match(r.stdout, /https:\/\/github\.com\/fabersep\/cache\/issues\/new\?title=/);
  assert.match(r.stdout, /report file: /);
  const link = prefilledIssueLink({ text: 'x'.repeat(20000), file: '/f', surface: 'desktop', healthCount: 0 });
  assert.equal(link.full, false);
  assert.ok(link.url.length < 8000);
});

test('09 AC-36: a report with nothing wrong still lists versions', () => {
  const e = setup();
  const r = buildReport(e.home);
  assert.match(r.text, /no health warnings/);
  assert.match(r.text, /faber-cache: /);
  assert.match(r.text, /Node: /);
});

test('09 AC-45: when the secret scan cannot run, nothing is offered for sending', () => {
  const e = setup();
  const r = buildReport(e.home, {
    scan: () => {
      throw new Error('scan failed');
    },
  });
  assert.equal(r.sendable, false);
  assert.ok(r.text.includes(SENDING_DISABLED));
  const gh = fakeGh(e, { loggedIn: true });
  const sent = sendReport(r, { ...process.env, FABER_CACHE_GH_BIN: gh });
  assert.equal(sent.via, 'none');
  assert.equal(ghCalls(e).length, 0);
  // The desktop skill sends a shown file with --send: refused too.
  const viaSkill = e.cli(['report', '--send', r.file], { FABER_CACHE_GH_BIN: gh });
  assert.equal(viaSkill.code, 1);
  assert.match(viaSkill.stdout, /sending disabled/);
  assert.equal(loadReportFile(e.home, r.file).sendable, false);
});

test('09 AC-37, AC-43: the desktop report skill shows the report and sends only on yes', () => {
  const skill = fs.readFileSync(path.join(REPO_ROOT, 'plugin', 'skills', 'faber-cache-report', 'SKILL.md'), 'utf8');
  assert.match(skill, /faber-cache report --print/);
  assert.match(skill, /whole\*\* output/);
  assert.match(skill, /On a clear \*\*yes\*\*/);
  assert.match(skill, /On \*\*any other answer\*\*, run nothing more/);
  assert.match(skill, /sending disabled: the secret scan could not run/);
  const e = setup();
  const r = buildReport(e.home);
  const gh = fakeGh(e, { loggedIn: true });
  const sent = e.cli(['report', '--send', r.file], { FABER_CACHE_GH_BIN: gh });
  assert.match(sent.stdout, /issue opened/);
  assert.throws(() => loadReportFile(e.home, path.join(e.root, 'elsewhere.md')), /not a report file/);
});

test('09 stack frames keep file and line names only', () => {
  assert.deepEqual(stackFrames('Error: secret text\n    at f (/a/b.js:1:2)\n    at /c/d.js:3:4'), ['/a/b.js:1', '/c/d.js:3']);
});

// Group G: Windows

test('09 AC-38: the test workflow has a Windows job', () => {
  const wf = fs.readFileSync(path.join(REPO_ROOT, '.github', 'workflows', 'test.yml'), 'utf8');
  assert.match(wf, /os: windows-latest/);
});

test('09 AC-39: the skills\' installation check uses no POSIX-only shell built-in', () => {
  for (const name of ['faber-cache-base', 'faber-cache-keep-warm']) {
    const skill = fs.readFileSync(path.join(REPO_ROOT, 'plugin', 'skills', name, 'SKILL.md'), 'utf8');
    assert.doesNotMatch(skill, /command -v/);
    assert.match(skill, /faber-cache --version/);
  }
});

test('09 AC-40: doctor says keep-awake is not available off macOS', () => {
  const e = setup();
  const notes = doctor(e.home).platformNotes;
  if (process.platform === 'darwin') assert.deepEqual(notes, []);
  else assert.match(notes[0], /keep-awake is not available/);
});

test('09 AC-41: the Windows checklist ends with a report', () => {
  const text = fs.readFileSync(path.join(REPO_ROOT, 'docs', 'windows-tester-checklist.md'), 'utf8');
  const steps = text.split('\n').filter((l) => /^\d+\. /.test(l));
  assert.match(steps.at(-1)!, /faber-cache report --print/);
});
