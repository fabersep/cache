import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  DesktopBaseRegistry,
  recordSessionUsage,
  saveDesktopPluginSettings,
  sessionHandoffPoint,
  summarizeTranscriptUsage,
} from '../src/desktop-base.js';
import { computeHandoffPoint, fallbackHandoffPoint, parseHandoffWarnAt } from '../src/handoff-point.js';
import { statuslineDir } from '../src/statusline.js';
import { Env, setup } from './helpers.js';

// Feature 08 FR-05.5 to FR-05.9: the hand-off point per session (AC-22 to AC-47).

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');
const MOD_PATH = path.join(REPO_ROOT, 'plugin', 'hooks', 'status-band.mjs');
const TERMINAL = { CLAUDE_CODE_SESSION_ID: '', CLAUDE_CODE_DESKTOP_APP_VERSION: '', CLAUDE_CODE_ENTRYPOINT: 'cli' };
const OPUS = 'claude-opus-5-5';
const HAIKU = 'claude-haiku-5-5';
const K = 1000;

interface BandMod {
  formatStatusBand: (opts: Record<string, unknown>) => string;
}

async function band(): Promise<BandMod> {
  return (await import(pathToFileURL(MOD_PATH).href)) as BandMod;
}

/** A transcript of one session's own requests: each request's context as cache read, with its model. */
function transcript(sessionId: string, sizes: number[], models: string | string[] = OPUS): string {
  return sizes
    .map((size, i) =>
      JSON.stringify({
        type: 'assistant',
        sessionId,
        timestamp: new Date(Date.UTC(2026, 11, 17, 10, 0, i)).toISOString(),
        message: {
          id: `m-${i}`,
          model: Array.isArray(models) ? models[i] : models,
          usage: { input_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: size, output_tokens: 10 },
        },
      }),
    )
    .join('\n');
}

/** Desktop growth series: first `b`, then `n - 1` steps of `d`. */
function series(b: number, n: number, d: number): number[] {
  return Array.from({ length: n }, (_, i) => b + i * d);
}

/** A fork's band line from its recorded usage, as the `Stop` hook would leave it. */
async function forkBand(sizes: number[], models: string | string[] = OPUS, warnAt: number | null = null): Promise<string> {
  const usage = summarizeTranscriptUsage(transcript('fork-s', sizes, models), 'fork-s');
  usage.handoff = sessionHandoffPoint(usage, warnAt);
  const base = {
    id: 'b1',
    sessionId: 'base-s',
    status: 'current',
    model: OPUS,
    startedAt: new Date().toISOString(),
    forkSessionIds: ['fork-s'],
    keepWarm: { enabled: false, state: 'off', pings: 0 },
    sessionUsage: { 'fork-s': { ...usage, lastRequestAt: new Date().toISOString() } },
  };
  return (await band()).formatStatusBand({ base, kind: 'fork', sessionId: 'fork-s', handoffWarnAt: warnAt });
}

function sl(opts: { sid?: string | null; model?: string; requests?: number | null; context: number; pending?: boolean }) {
  const input: Record<string, unknown> = {
    model: { id: opts.model ?? OPUS },
    context_window: { current_usage: { cache_read_input_tokens: opts.context, cache_creation_input_tokens: 0, input_tokens: 0 } },
  };
  if (opts.sid !== null) input.session_id = opts.sid ?? 'term-1';
  if (opts.pending) input.prompt_cache = null;
  else if (opts.requests !== null && opts.requests !== undefined) input.prompt_cache = { requests: opts.requests };
  return JSON.stringify(input);
}

function statusline(e: Env, input: string): string {
  const r = e.cli(['statusline'], TERMINAL, input);
  assert.equal(r.code, 0, r.stderr);
  return r.stdout.trim();
}

test('08 FR-05.5: worked examples and rounding', () => {
  const p = (start: number, model: string | null, surface: 'desktop' | 'terminal', requests = 2, current = start) =>
    computeHandoffPoint({ start, requests, current, model, surface }).point;
  assert.equal(p(50 * K, OPUS, 'desktop'), 165 * K);
  assert.equal(p(100 * K, OPUS, 'desktop'), 215 * K);
  assert.equal(p(50 * K, 'some-other-model', 'desktop'), 130 * K);
  assert.equal(p(50 * K, OPUS, 'terminal'), 155 * K);
  assert.equal(p(52 * K, OPUS, 'desktop', 4, 55 * K), 110 * K);
  assert.equal(parseHandoffWarnAt('abc'), null);
  assert.equal(parseHandoffWarnAt(-5), null);
  assert.equal(parseHandoffWarnAt(1.5), null);
  assert.equal(fallbackHandoffPoint(OPUS).point, 150 * K);
  assert.equal(fallbackHandoffPoint(HAIKU).point, 95 * K);
});

test('08 AC-22, AC-36: the Stop hook records a point that grows with the session start, and the band says how', async () => {
  const e = setup();
  fs.writeFileSync(
    path.join(e.home, 'desktop-bases.json'),
    JSON.stringify({
      bases: [
        { id: 'b1', sessionId: 'base-s', project: e.project, model: OPUS, status: 'current', startedAt: new Date().toISOString(), forkSessionIds: ['f50', 'f100'] },
      ],
    }),
  );
  for (const [sid, b] of [['f50', 50 * K], ['f100', 100 * K]] as const) {
    const file = path.join(e.root, `${sid}.jsonl`);
    fs.writeFileSync(file, transcript(sid, series(b, 11, 10 * K)));
    recordSessionUsage(e.home, { sessionId: sid, transcriptPath: file });
  }
  const rec = new DesktopBaseRegistry(e.home).get('b1')!;
  assert.equal(rec.sessionUsage?.f50?.handoff?.point, 165 * K);
  assert.equal(rec.sessionUsage?.f100?.handoff?.point, 215 * K);
  assert.match(await forkBand(series(50 * K, 11, 10 * K)), /context ~150K of ~165K · start 50K, \+10K a request, Opus 5\.5/);
  assert.match(await forkBand(series(100 * K, 11, 10 * K)), /context ~200K of ~215K/);
});

test('08 AC-23: the point follows the measured growth per request', async () => {
  assert.match(await forkBand(series(50 * K, 11, 40 * K)), /context ~450K, hand-off point ~250K: same task: \/faber-handoff/);
});

test('08 AC-24: before four requests the point is an estimate at 10K growth', async () => {
  assert.match(await forkBand([50 * K, 80 * K]), /context ~80K of ~165K \(estimate\)/);
});

test('08 AC-25, AC-29: Haiku 5.5 is capped below its price step', () => {
  const e = setup();
  assert.equal(statusline(e, sl({ sid: 'h1', model: HAIKU, requests: 1, context: 50 * K })), 'context ~50K of ~95K');
  assert.match(
    statusline(e, sl({ sid: 'h1', model: HAIKU, requests: 2, context: 96 * K })),
    /^context ~96K, hand-off point ~95K \(Haiku price rises above 100K\): same task/,
  );
  assert.match(statusline(e, sl({ sid: 'h2', model: HAIKU, requests: 1, context: 98 * K })), /hand-off point ~95K \(Haiku price rises above 100K\)/);
});

test('08 AC-26: a developer handoffWarnAt replaces the computed point', async () => {
  const e = setup();
  saveDesktopPluginSettings(e.home, { keepAwake: true, handoffWarnAt: 120_000 });
  assert.match(statusline(e, sl({ sid: 'h1', model: HAIKU, requests: 1, context: 121 * K })), /hand-off point ~120K: same task/);
  const text = await forkBand([100 * K, 121 * K], OPUS, 120_000);
  assert.match(text, /hand-off point ~120K: same task/);
  assert.match(text, /set in settings/);
});

test('08 AC-27, AC-30, AC-39: the terminal keeps the start between calls, with no message text', () => {
  const e = setup();
  fs.writeFileSync(path.join(e.home, 'desktop-plugin.json'), JSON.stringify({ keepAwake: true, handoffWarnAt: 'abc' }));
  let last = '';
  for (const [i, c] of [50, 60, 70, 80, 90].entries()) {
    const input = JSON.parse(sl({ requests: i + 1, context: c * K })) as Record<string, unknown>;
    input.transcript_path = '/secret/transcript.jsonl';
    last = statusline(e, JSON.stringify(input));
  }
  assert.equal(last, 'context ~90K of ~155K');
  const raw = fs.readFileSync(path.join(statuslineDir(e.home), 'term-1.json'), 'utf8');
  const saved = JSON.parse(raw) as Record<string, unknown>;
  assert.equal(saved.start, 50 * K);
  assert.equal(saved.lastContext, 90 * K);
  assert.equal(saved.model, OPUS);
  assert.doesNotMatch(raw, /transcript/);
});

test('08 AC-28: old terminal session files are cleaned up, nothing else', () => {
  const e = setup();
  const dir = statuslineDir(e.home);
  fs.mkdirSync(dir, { recursive: true });
  const old = path.join(dir, 'old-1.json');
  const fresh = path.join(dir, 'new-1.json');
  const other = path.join(dir, 'notes.txt');
  for (const f of [old, fresh, other]) fs.writeFileSync(f, '{}');
  const eightDays = (Date.now() - 8 * 24 * 3600 * 1000) / 1000;
  fs.utimesSync(old, eightDays, eightDays);
  fs.utimesSync(other, eightDays, eightDays);
  e.cli(['handoff', '--latest', '--project', e.project], TERMINAL);
  assert.equal(fs.existsSync(old), false);
  assert.equal(fs.existsSync(fresh), true);
  assert.equal(fs.existsSync(other), true);
});

test('08 AC-31, AC-42: the terminal counts requests, not redraws, and leaves the estimate at four', () => {
  const e = setup();
  const out = [
    [1, 50],
    [2, 54],
    [2, 54],
    [3, 58],
    [4, 62],
  ].map(([n, c]) => statusline(e, sl({ requests: n, context: c * K })));
  assert.equal(out[3], 'context ~58K of ~155K (estimate)');
  assert.equal(out[4], 'context ~62K of ~115K');
  const unchanged = [
    [1, 50],
    [2, 50],
    [3, 56],
    [4, 62],
  ].map(([n, c]) => statusline(e, sl({ sid: 'same-ctx', requests: n, context: c * K })));
  assert.equal(unchanged[3], 'context ~62K of ~115K');
});

test('08 AC-32, AC-41: a context below the start restarts the session, and later requests count from it', () => {
  const e = setup();
  for (let n = 1; n <= 10; n++) statusline(e, sl({ requests: n, context: (50 + (n - 1) * 10) * K }));
  assert.equal(statusline(e, sl({ requests: 11, context: 30 * K })), 'context ~30K of ~135K (estimate)');
  statusline(e, sl({ requests: 12, context: 34 * K }));
  assert.equal(statusline(e, sl({ requests: 13, context: 38 * K })), 'context ~38K of ~135K (estimate)');
  assert.equal(statusline(e, sl({ requests: 14, context: 42 * K })), 'context ~42K of ~95K');
});

test('08 AC-33: a switch to Haiku 5.5 brings its cap at once', async () => {
  const sizes = [...series(50 * K, 7, 10 * K), 120 * K];
  const models = [...Array(7).fill(OPUS), HAIKU];
  assert.match(await forkBand(sizes, models), /hand-off point ~95K: same task: .* · Haiku price rises above 100K/);
});

test('08 AC-34: the growth floor applies before rounding', async () => {
  assert.match(await forkBand([52 * K, 53 * K, 54 * K, 55 * K]), /context ~55K of ~110K/);
});

test('08 AC-35, AC-44: before the first Stop, the observed or base model gives the cap', async () => {
  const mod = await band();
  const priceSteps = [{ match: ['haiku-5-5'], above: 100_000, name: 'Haiku' }];
  const base = (model: string) => ({
    id: 'b1',
    sessionId: 'base-s',
    status: 'current',
    model,
    startedAt: new Date().toISOString(),
    forkSessionIds: ['fork-s'],
    keepWarm: { enabled: false, state: 'off', pings: 0 },
  });
  const live = (model: string | null) => ({
    first: { read: 96 * K, write: 0, input: 0 },
    last: { read: 96 * K, write: 0, input: 0 },
    lastAt: Date.now(),
    lastModel: model,
  });
  const haikuBase = mod.formatStatusBand({ base: base(HAIKU), kind: 'fork', sessionId: 'fork-s', live: live(null), priceSteps });
  assert.match(haikuBase, /context ~96K, hand-off point ~95K/);
  const observedHaiku = mod.formatStatusBand({ base: base(OPUS), kind: 'fork', sessionId: 'fork-s', live: live(HAIKU), priceSteps });
  assert.match(observedHaiku, /context ~96K, hand-off point ~95K/);
  const opus = mod.formatStatusBand({ base: base(OPUS), kind: 'fork', sessionId: 'fork-s', live: live(null), priceSteps });
  assert.match(opus, /context ~96K of ~150K \(estimate\)/);
});

test('08 AC-37: the warning shows at exactly the point', () => {
  const e = setup();
  saveDesktopPluginSettings(e.home, { keepAwake: true, handoffWarnAt: 150_000 });
  assert.match(statusline(e, sl({ requests: 1, context: 150 * K })), /hand-off point ~150K: same task/);
});

test('08 AC-38, AC-45: a call with no session ID gets a one-call estimate and no file', () => {
  const e = setup();
  assert.equal(statusline(e, sl({ sid: null, requests: 5, context: 80 * K })), 'context ~80K of ~185K (estimate)');
  assert.equal(fs.existsSync(statuslineDir(e.home)), false);
  assert.equal(statusline(e, sl({ sid: '../evil', requests: 5, context: 80 * K })), 'context ~80K of ~185K (estimate)');
  assert.equal(fs.existsSync(statuslineDir(e.home)), false);
});

test('08 AC-40, AC-46: a garbled terminal session file restarts the session', () => {
  const e = setup();
  const dir = statuslineDir(e.home);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'term-1.json');
  fs.writeFileSync(file, '{not json');
  assert.equal(statusline(e, sl({ requests: 10, context: 70 * K })), 'context ~70K of ~175K (estimate)');
  const saved = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
  assert.equal(saved.start, 70 * K);
  assert.equal(saved.startCounter, 10);
  fs.writeFileSync(file, JSON.stringify({ ...saved, start: 'x' }));
  assert.equal(statusline(e, sl({ requests: 11, context: 72 * K })), 'context ~72K of ~180K (estimate)');
});

test('08 AC-43: before a fork first message the line shows the context alone', () => {
  const e = setup();
  assert.equal(statusline(e, sl({ pending: true, context: 60 * K })), 'context ~60K');
  assert.equal(fs.existsSync(statuslineDir(e.home)), false);
});

test('08 AC-47: a desktop fork counts requests from its restart', async () => {
  const sizes = [...series(50 * K, 10, 5 * K), 30 * K, 34 * K, 38 * K, 42 * K];
  assert.match(await forkBand(sizes), /context ~42K of ~105K/);
});
