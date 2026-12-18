import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { status } from '../src/core.js';
import { desktopBaseGuard, DesktopBaseRegistry, startDesktopBase } from '../src/desktop-base.js';
import { setup } from './helpers.js';

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');
const MOD_PATH = path.join(REPO_ROOT, 'plugin', 'hooks', 'status-band.mjs');
const HOOKS_JSON = path.join(REPO_ROOT, 'plugin', 'hooks', 'hooks.json');

interface ModModule {
  register: (
    on: (
      event: string,
      filterOrHandler: unknown,
      maybeHandler?: (host: unknown, e: unknown, next: (ev: unknown) => Promise<unknown>) => Promise<unknown>,
    ) => void,
    options?: Record<string, unknown>,
  ) => void;
  renderStatusBand: (host: unknown, e: unknown, options?: Record<string, unknown>) => Promise<string>;
  mergeLiveUsage: (recorded: Record<string, unknown> | null, live: Record<string, unknown> | null) => Record<string, unknown> | null;
}

async function loadMod(): Promise<ModModule> {
  return (await import(pathToFileURL(MOD_PATH).href)) as ModModule;
}

type HookHandler = (host: unknown, e: unknown, next: (ev: unknown) => Promise<unknown>) => Promise<unknown>;
type StepHandler = (host: unknown, e: unknown, next: (ev: unknown) => AsyncGenerator<unknown, unknown>) => AsyncGenerator<unknown, unknown>;

/** The mod host's JSX factory, as the engine provides it globally. */
(globalThis as Record<string, unknown>).h = (tag: unknown, props: unknown, ...children: unknown[]) => ({ tag, props, children });

/** A fake `$` with the calls the mod makes; `read` stands for `$.fs.read`. */
function fakeHost(read: (p: string) => Promise<string>, session: { id?: string; cwd?: string } = {}): unknown {
  return {
    fs: { read },
    env: { get: async (name: string) => (name === 'HOME' ? '/home/dev' : undefined) },
    session: {
      id: async () => session.id ?? '',
      cwd: async () => session.cwd ?? '',
    },
    ui: { resolve: () => ({ Text: 'Text' }) },
  };
}

/** Records keep UTC; the band shows local HH:MM. */
function localHHMM(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function bandText(tree: unknown): string {
  const t = tree as { tag?: string; children?: unknown[] };
  assert.equal(t.tag, 'Text', 'the band is drawn as a Text element');
  return String(t.children?.[0] ?? '');
}

function makeHarness(
  mod: ModModule,
  options: Record<string, unknown> = {},
): { abovePromptHandler: HookHandler | null; turnStepHandler: StepHandler | null } {
  let abovePromptHandler: HookHandler | null = null;
  let turnStepHandler: StepHandler | null = null;

  mod.register((event, filterOrHandler, maybeHandler) => {
    if (event === 'ui.render' && typeof maybeHandler === 'function') {
      const filter = filterOrHandler as { component?: string };
      if (filter?.component === 'AbovePrompt') abovePromptHandler = maybeHandler;
    } else if (event === 'turn.step' && typeof filterOrHandler === 'function') {
      turnStepHandler = filterOrHandler as StepHandler;
    }
  }, options);

  return {
    abovePromptHandler,
    turnStepHandler,
  };
}

// Group E: Status band mod (FR-05)

test('06 AC-17: the band shows likely warm after a ping with no later request', async () => {
  const mod = await loadMod();
  const hooks = JSON.parse(fs.readFileSync(HOOKS_JSON, 'utf8')) as { modules?: string[] };
  assert.ok(hooks.modules?.includes('./status-band.mjs'), 'hooks.json must register status-band.mjs as a mod module');

  const e = setup();
  const now = Date.parse('2026-12-11T11:30:00.000Z');
  const tenMinAgo = now - 10 * 60_000;
  const res = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-opus-5-5',
    sessionId: 'sess-band-17',
    hostSessionId: 'local_sess-band-17',
    now: Date.parse('2026-12-11T09:00:00.000Z'),
  });
  const reg = new DesktopBaseRegistry(e.home);
  reg.update(res.base.id, (b) => {
    b.keepWarm = {
      ...b.keepWarm!,
      enabled: true,
      until: '2026-12-11T18:00:00.000Z',
      state: 'running',
      pings: 2,
      lastPingAt: new Date(tenMinAgo).toISOString(),
    };
  });

  const recordsFile = reg.file;
  const host = fakeHost(async (p: string) => fs.readFileSync(p, 'utf8'), { id: 'sess-band-17', cwd: e.project });
  const h = makeHarness(mod, { recordsPath: recordsFile, now: () => now });
  assert.ok(h.abovePromptHandler, 'AbovePrompt ui.render hook must be registered');

  const event = { surface: 'desktop', props: { hasSurvey: false } };
  const text = bandText(await h.abovePromptHandler!(host, event, async () => undefined));

  assert.ok(text.startsWith('faber-cache base'), text);
  assert.ok(text.includes(`warm until ~${localHHMM(new Date(tenMinAgo + 60 * 60_000).toISOString())}`), text);
  assert.ok(text.includes(`keep-warm until ${localHHMM('2026-12-11T18:00:00.000Z')} (2 pings)`), text);
  assert.match(text, /0 forks/);
  assert.doesNotMatch(text, /this session:/, 'totals are omitted until the Stop hook recorded them');

  // A survey holds the band: the mod yields to it.
  let yielded = false;
  await h.abovePromptHandler!(host, { surface: 'desktop', props: { hasSurvey: true } }, async () => {
    yielded = true;
    return undefined;
  });
  assert.equal(yielded, true);

  // The records path is absolute: `~` is expanded with HOME, since $.fs.read does not expand it.
  const seen: string[] = [];
  await mod.renderStatusBand(fakeHost(async (p) => { seen.push(p); return '{"bases":[]}'; }), {}, {});
  assert.deepEqual(seen, ['/home/dev/.faber/cache/desktop-bases.json']);
});

test('06 AC-18: the band in a fork past the likely-warm time warns, and shows no pings', async () => {
  const mod = await loadMod();
  const e = setup();
  const now = Date.parse('2026-12-11T14:00:00.000Z');
  const ninetyMinAgo = now - 90 * 60_000;

  const res = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-opus-5-5',
    sessionId: 'sess-base-18',
    hostSessionId: 'local_sess-base-18',
    now: Date.parse('2026-12-11T09:00:00.000Z'),
  });
  const reg = new DesktopBaseRegistry(e.home);
  reg.recordPromptActivity({
    sessionId: 'sess-fork-18',
    prompt: 'The user forked this session from local_sess-base-18',
    now: ninetyMinAgo,
  });
  reg.update(res.base.id, (b) => {
    b.keepWarm = { ...b.keepWarm!, enabled: true, until: '2026-12-11T18:00:00.000Z', state: 'running', pings: 3 };
    b.sessionUsage = {
      'sess-fork-18': {
        firstRead: 65139,
        read: 1828083,
        write: 53750,
        input: 44,
        output: 900,
        requests: 20,
        lastRequestAt: new Date(ninetyMinAgo).toISOString(),
        updatedAt: new Date(ninetyMinAgo).toISOString(),
      },
    };
  });

  const host = fakeHost(async (p: string) => fs.readFileSync(p, 'utf8'), { id: 'sess-fork-18', cwd: e.project });
  const h = makeHarness(mod, { recordsPath: reg.file, now: () => now });
  const tree = (await h.abovePromptHandler!(host, { surface: 'desktop', props: {} }, async () => undefined)) as {
    props?: Record<string, unknown>;
  };
  const text = bandText(tree);

  assert.ok(text.startsWith('\u26a0 faber-cache fork'), text);
  assert.match(text, /start: 65\.1K from cache/);
  assert.doesNotMatch(text, /this session:|uncached/, 'the band shows no session totals');
  assert.ok(text.includes(`cache likely expired at ${localHHMM(new Date(ninetyMinAgo + 60 * 60_000).toISOString())}`), text);
  assert.equal(tree.props?.color, 'red', 'an expired band draws in the alarm color (FR-05.7)');
  assert.doesNotMatch(text, /ping/i, 'a fork shows no pings');
  assert.doesNotMatch(text, /keep-warm/i);

  // A fresh fork: no warning, dim, and the end time is a clock time.
  const fresh = await mod.renderStatusBand(host, {}, { recordsPath: reg.file, now: () => ninetyMinAgo + 5 * 60_000 });
  assert.ok(fresh.startsWith('faber-cache fork'), fresh);
  assert.ok(fresh.includes(`warm until ~${localHHMM(new Date(ninetyMinAgo + 60 * 60_000).toISOString())}`), fresh);
});

test('06 AC-46: the band stays empty in a session that is neither the base nor a known fork', async () => {
  const mod = await loadMod();
  const e = setup();
  const now = Date.parse('2026-12-11T10:00:00.000Z');
  startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-opus-5-5',
    sessionId: 'sess-base-46',
    hostSessionId: 'local_sess-base-46',
    now,
  });
  const reg = new DesktopBaseRegistry(e.home);
  // Same project, opened without Fork.
  const host = fakeHost(async (p: string) => fs.readFileSync(p, 'utf8'), { id: 'sess-new-46', cwd: e.project });
  const h = makeHarness(mod, { recordsPath: reg.file, now: () => now });
  let yielded = false;
  await h.abovePromptHandler!(host, { surface: 'desktop', props: {} }, async () => {
    yielded = true;
    return undefined;
  });
  assert.equal(yielded, true, 'the mod draws nothing and yields');
  assert.equal(await mod.renderStatusBand(host, {}, { recordsPath: reg.file, now: () => now }), '');
});

test('06 AC-42: the band without readable records draws nothing', async () => {
  const mod = await loadMod();
  const now = Date.parse('2026-12-11T12:00:00.000Z');

  // Host refuses $.fs.read (e.g. managed settings or another mod blocked file read).
  const host = fakeHost(async () => {
    throw new Error('EACCES: file read refused by policy');
  }, { id: 'sess-42' });

  const h = makeHarness(mod, { recordsPath: '~/.faber/cache/desktop-bases.json', now: () => now });
  assert.ok(h.turnStepHandler);
  assert.ok(h.abovePromptHandler);

  // The session reports its own last-request usage in the turn.step result; the mod forwards the
  // stream's chunks and returns the result unchanged.
  const stepResult = {
    usage: {
      cache_read_input_tokens: 60000,
      cache_creation_input_tokens: 1000,
      input_tokens: 100,
    },
  };
  async function* beneath(): AsyncGenerator<unknown, unknown> {
    yield { chunk: 1 };
    return stepResult;
  }
  const gen = h.turnStepHandler!(host, {}, () => beneath());
  const chunks: unknown[] = [];
  let step = await gen.next();
  while (!step.done) {
    chunks.push(step.value);
    step = await gen.next();
  }
  assert.deepEqual(chunks, [{ chunk: 1 }]);
  assert.equal(step.value, stepResult);

  let yielded = false;
  await h.abovePromptHandler!(host, { surface: 'desktop', props: {} }, async () => {
    yielded = true;
    return undefined;
  });
  assert.equal(yielded, true, 'without records the session cannot be told to be a base or fork, so nothing is drawn');

  // Verify statusLine setting is never configured or used in the plugin (FR-05.4).
  const modSource = fs.readFileSync(MOD_PATH, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const hooksSource = fs.readFileSync(HOOKS_JSON, 'utf8');
  assert.doesNotMatch(modSource, /\bstatusLine\b/);
  assert.doesNotMatch(hooksSource, /\bstatusLine\b/);
  assert.doesNotMatch(modSource, /from ['"]node:/);
});

test('06 AC-45: the band redraws once a minute', async () => {
  const mod = await loadMod();
  const hooks: { sessionStart?: HookHandler } = {};
  mod.register((event, filterOrHandler) => {
    if (event === 'session.start' && typeof filterOrHandler === 'function') hooks.sessionStart = filterOrHandler as HookHandler;
  }, {});
  assert.ok(hooks.sessionStart, 'session.start hook must be registered');
  const timers: Array<{ ms: number; fn: () => void }> = [];
  const invalidated: string[] = [];
  const host = {
    clock: { every: (ms: number, fn: () => void) => { timers.push({ ms, fn }); return () => {}; } },
    ui: { invalidate: (ev: string) => { invalidated.push(ev); } },
  };
  await hooks.sessionStart(host, {}, async () => undefined);
  assert.equal(timers.length, 1);
  assert.equal(timers[0].ms, 60_000);
  timers[0].fn();
  assert.deepEqual(invalidated, ['ui.render']);
});

test('06 FR-05.4: during a fork\'s first turn the band shows its start and context from the observed request', async () => {
  const mod = await loadMod();
  const e = setup();
  const now = Date.parse('2026-12-12T21:00:00.000Z');
  startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-opus-5-5',
    sessionId: 'sess-base-live',
    hostSessionId: 'local_sess-base-live',
    now: now - 30 * 60_000,
  });
  const reg = new DesktopBaseRegistry(e.home);
  reg.recordPromptActivity({ sessionId: 'sess-fork-live', prompt: 'The user forked this session from local_sess-base-live', now });

  const invalidated: string[] = [];
  const host = {
    ...(fakeHost(async (p: string) => fs.readFileSync(p, 'utf8'), { id: 'sess-fork-live', cwd: e.project }) as object),
    ui: { resolve: () => ({ Text: 'Text' }), invalidate: (name: string) => invalidated.push(name) },
  };
  const h = makeHarness(mod, { recordsPath: reg.file, now: () => now });
  const step = async (usage: Record<string, number>, ev: Record<string, unknown> = {}): Promise<void> => {
    async function* beneath(): AsyncGenerator<unknown, unknown> {
      return { usage };
    }
    const gen = h.turnStepHandler!(host, ev, () => beneath());
    while (!(await gen.next()).done);
  };
  const draw = async (): Promise<string> =>
    bandText(await h.abovePromptHandler!(host, { surface: 'desktop', props: {} }, async () => undefined));

  // Before any request ends, the start is not known yet.
  assert.match(await draw(), /start: not recorded yet/);

  // The first request ends: no Stop hook yet, but the band already shows the start.
  await step({ cache_read_input_tokens: 67_800, cache_creation_input_tokens: 3_500, input_tokens: 10 });
  assert.deepEqual(invalidated, ['ui.render'], 'the band is redrawn at once');
  let text = await draw();
  assert.match(text, /start: 67\.8K from cache/);
  assert.match(text, /context ~71\.3K/);

  // Later requests move the context, not the start; a subagent's request is ignored.
  await step({ cache_read_input_tokens: 113_200, cache_creation_input_tokens: 300, input_tokens: 0 });
  await step({ cache_read_input_tokens: 5_000, cache_creation_input_tokens: 9_000, input_tokens: 0 }, { agentId: 'sub-1' });
  text = await draw();
  assert.match(text, /start: 67\.8K from cache/);
  assert.match(text, /context ~114K/);
});

test('06 FR-05.4: observed usage fills only what the records lack, and only a newer request moves the context', async () => {
  const { mergeLiveUsage } = await loadMod();
  const req = (read: number, write: number, input: number) => ({ read, write, input });
  const t0 = Date.parse('2026-12-12T21:00:00.000Z');
  const recorded = { firstRead: 65_000, firstWrite: 2_000, firstInput: 5, lastRequestSize: 90_000, lastRequestAt: new Date(t0).toISOString() };

  // No live usage: the records as they are.
  assert.equal(mergeLiveUsage(recorded, null), recorded);

  // The records already hold the start: the observed first request does not replace it.
  const newer = mergeLiveUsage(recorded, { first: req(1, 2, 3), last: req(100_000, 1_000, 0), lastAt: t0 + 60_000 })!;
  assert.equal(newer.firstRead, 65_000);
  assert.equal(newer.lastRequestSize, 101_000, 'a request newer than the recorded one gives the context');
  assert.equal(newer.lastRequestAt, new Date(t0 + 60_000).toISOString());

  // An observed request older than the recorded one leaves the recorded context.
  const older = mergeLiveUsage(recorded, { first: req(1, 2, 3), last: req(10, 10, 10), lastAt: t0 - 60_000 })!;
  assert.equal(older.lastRequestSize, 90_000);
  assert.equal(older.lastRequestAt, recorded.lastRequestAt);
  assert.equal(recorded.lastRequestSize, 90_000, 'the records are not changed');
});

test('06 FR-05.4: the observed request is kept under the event\'s session id when the host gives none', async () => {
  const mod = await loadMod();
  const e = setup();
  const now = Date.parse('2026-12-12T21:00:00.000Z');
  startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-opus-5-5',
    sessionId: 'sess-base-ev',
    hostSessionId: 'local_sess-base-ev',
    now: now - 30 * 60_000,
  });
  const reg = new DesktopBaseRegistry(e.home);
  reg.recordPromptActivity({ sessionId: 'sess-fork-ev', prompt: 'The user forked this session from local_sess-base-ev', now });

  const host = {
    ...(fakeHost(async (p: string) => fs.readFileSync(p, 'utf8'), { cwd: e.project }) as object),
    ui: { resolve: () => ({ Text: 'Text' }), invalidate: () => undefined },
  };
  const h = makeHarness(mod, { recordsPath: reg.file, now: () => now });
  async function* beneath(): AsyncGenerator<unknown, unknown> {
    return { usage: { cache_read_input_tokens: 67_800, cache_creation_input_tokens: 3_500, input_tokens: 10 } };
  }
  const gen = h.turnStepHandler!(host, { sessionId: 'sess-fork-ev', agentId: null }, () => beneath());
  while (!(await gen.next()).done);

  const text = bandText(await h.abovePromptHandler!(host, { surface: 'desktop', props: {}, sessionId: 'sess-fork-ev' }, async () => undefined));
  assert.match(text, /start: 67\.8K from cache/, 'agentId null is the main conversation');
});

test('06 AC-68: the band draws red for an expired or broken cache, yellow for advice, dim otherwise', async () => {
  const mod = (await loadMod()) as unknown as {
    statusBand: (o: Record<string, unknown>) => { text: string; tone: string | null };
    bandProps: (tone: string | null) => Record<string, unknown>;
  };
  const now = Date.parse('2026-12-12T12:00:00.000Z');
  const min = 60_000;
  const health = (state: string) => ({ state, cause: 'a cause', advice: 'some advice' });
  const fork = (lastAgoMin: number, size: number | null = null) => ({
    model: 'claude-opus-5-5',
    startedAt: new Date(now - 120 * min).toISOString(),
    sessionUsage: {
      f: { lastRequestAt: new Date(now - lastAgoMin * min).toISOString(), lastRequestSize: size, firstRead: 60_000 },
    },
  });
  const base = (extra: Record<string, unknown>) => ({
    model: 'claude-opus-5-5',
    startedAt: new Date(now - 5 * min).toISOString(),
    keepWarm: { enabled: true, state: 'running', until: new Date(now + 60 * min).toISOString(), heartbeatAt: new Date(now).toISOString() },
    ...extra,
  });
  const tone = (b: Record<string, unknown>, kind: string, sessionId: string) =>
    mod.statusBand({ base: b, kind, sessionId, nowMs: now }).tone;

  assert.equal(tone(fork(90), 'fork', 'f'), 'alarm', 'an expired fork');
  assert.equal(tone(base({ health: health('broken') }), 'base', 'b'), 'alarm', 'a broken base');
  assert.equal(tone({ ...fork(5), health: health('broken') }, 'fork', 'f'), 'alarm', 'a fork of a broken base');
  assert.equal(tone(base({ keepWarm: { enabled: true, state: 'error' } }), 'base', 'b'), 'alarm', 'keep-warm failed');
  assert.equal(tone(fork(90, 160_000), 'fork', 'f'), 'alarm', 'expired and at the threshold: alarm wins');
  assert.equal(tone(fork(5, 160_000), 'fork', 'f'), 'warning', 'the hand-off warning');
  assert.equal(tone(base({ health: health('likely-dropped') }), 'base', 'b'), 'warning', 'a likely dropped base');
  assert.equal(tone(fork(5), 'fork', 'f'), null, 'a fresh fork');

  assert.deepEqual(mod.bandProps('alarm'), { color: 'red' });
  assert.deepEqual(mod.bandProps('warning'), { color: 'yellow' });
  assert.deepEqual(mod.bandProps(null), { dimColor: true });
});

test('06 AC-74: desktop status, the second-base guard and fork history agree on five minutes', async () => {
  const e = setup();
  const mod = await loadMod();
  const start = Date.parse('2026-12-11T11:00:00Z');
  const minute = 60_000;
  const now = start + 10 * minute;
  const config = e.ctx().config;
  const req = { project: e.project, model: 'opus', sessionId: 'short-base', hostSessionId: 'local_short', now: start };
  const { base } = startDesktopBase(e.home, config, req, { CLAUDE_CODE_PROMPT_CACHE_TTL: '5m' });
  const reg = new DesktopBaseRegistry(e.home);
  const snapshot = (at: number) => status(e.ctx({ now: () => at }), { project: e.project }).desktopBases[0];
  const until = new Date(start + 5 * minute).toISOString();
  assert.equal(snapshot(start + minute).likelyWarmUntil, until);
  assert.equal(snapshot(now).likelyWarmUntil, null);
  const guard = { sessionId: 'other', prompt: '/faber-cache-base', cwd: e.project, lifetimeMs: 60 * minute };
  assert.equal(desktopBaseGuard(e.home, { ...guard, now: start + minute })?.[0].id, base.id);
  assert.equal(desktopBaseGuard(e.home, { ...guard, now }), null);
  assert.equal(startDesktopBase(e.home, config, { ...req, sessionId: 'other', hostSessionId: 'local_other', now }).activeBase, null);

  const render = (id: string, at: number, lastRequestAt?: number) => {
    const host = fakeHost(async (p) => fs.readFileSync(p, 'utf8'), { id, cwd: e.project });
    return mod.renderStatusBand(host, {}, { recordsPath: reg.file, now: () => at, lastRequestAt });
  };
  assert.ok((await render(req.sessionId, now)).includes(`cache likely expired at ${localHHMM(until)}`));
  reg.recordPromptActivity({ sessionId: 'short-fork', prompt: 'Forked from local_short', now });
  assert.equal(reg.get(base.id)?.forkStarts?.['short-fork'].baseWarmUntil, until);
  const forkUntil = new Date(now + 5 * minute).toISOString();
  assert.ok((await render('short-fork', now + 10 * minute, now)).includes(`cache likely expired at ${localHHMM(forkUntil)}`));
});
