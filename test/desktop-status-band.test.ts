import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DesktopBaseRegistry, startDesktopBase } from '../src/desktop-base.js';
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

  assert.match(text, /likely warm \(50m left, not confirmed\)/);
  assert.match(text, /pings: 2/);
  assert.ok(text.includes(`keep-warm until ${localHHMM('2026-12-11T18:00:00.000Z')}`), text);
  assert.doesNotMatch(text, /read share/i, 'read share must be omitted when no request usage was reported');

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

test('06 AC-18: the band in a fork past the likely-warm time shows unknown', async () => {
  const mod = await loadMod();
  const e = setup();
  const now = Date.parse('2026-12-11T14:00:00.000Z');
  const eightyMinAgo = now - 80 * 60_000;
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
    b.keepWarm = {
      ...b.keepWarm!,
      enabled: true,
      until: '2026-12-11T18:00:00.000Z',
      state: 'running',
      pings: 3,
      lastPingAt: new Date(eightyMinAgo).toISOString(),
    };
  });

  const host = fakeHost(async (p: string) => fs.readFileSync(p, 'utf8'), { id: 'sess-fork-18', cwd: e.project });
  const text = await mod.renderStatusBand(
    host,
    { lastRequestAt: new Date(ninetyMinAgo).toISOString() },
    { recordsPath: reg.file, now: () => now },
  );

  assert.ok(text.includes(`faber-cache: unknown | pings: 3 | keep-warm until ${localHHMM('2026-12-11T18:00:00.000Z')}`), text);
  assert.doesNotMatch(text, /likely warm/i);
  assert.doesNotMatch(text, /expired/i);
});

test('06 AC-42: the band without readable records shows only the session own numbers', async () => {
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

  const text = bandText(await h.abovePromptHandler!(host, { surface: 'desktop', props: {} }, async () => undefined));

  assert.match(text, /records not available/i);
  assert.match(text, /60000 read, 1000 written \(98% read share\)/);
  assert.doesNotMatch(text, /likely warm/i);
  assert.doesNotMatch(text, /pings:/i);
  assert.doesNotMatch(text, /keep-warm until/i);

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

test('CLI open band shows ctx prefix, FaberSEP Cache packet state, and expiry time', async () => {
  const mod = await loadMod();
  const now = Date.parse('2026-12-14T10:30:00.000Z');
  const tenMinAgo = new Date(now - 10 * 60_000).toISOString();
  const makeCliHost = (liveObj: Record<string, unknown>) => ({
    fs: { read: async () => JSON.stringify(liveObj) },
    env: {
      get: async (name: string) => {
        if (name === 'HOME') return '/home/dev';
        if (name === 'FABER_CACHE_OPEN_ID') return 'open-abc123';
        return undefined;
      },
    },
    session: { id: async () => '', cwd: async () => '' },
    ui: { resolve: () => ({ Text: 'Text' }) },
  });

  const baseLive = {
    openId: 'open-abc123',
    packetTokens: 16700,
    packetFiles: 3,
    expectedWarm: true,
    priorLastRequestAt: tenMinAgo,
    lastRequestAt: null,
    first: null,
    last: null,
  };

  // Waiting before first request (likely warm with expiry time)
  const waitingWarm = await mod.renderStatusBand(makeCliHost(baseLive), {}, { now: () => now });
  assert.match(waitingWarm, /faber-cache: packet ~16\.7K \(3 files\) · waiting for 1st msg \(likely warm ~\d{2}:\d{2} \(50m\)\)/);

  // Waiting before first request (cold)
  const waitingCold = await mod.renderStatusBand(
    makeCliHost({ ...baseLive, expectedWarm: false, priorLastRequestAt: null }),
    {},
    { now: () => now },
  );
  assert.match(waitingCold, /cold — will write once/);

  // First request read the packet from cache; later turn grew context
  const fromCache = await mod.renderStatusBand(
    makeCliHost({
      ...baseLive,
      lastRequestAt: tenMinAgo,
      first: { input: 2, cacheRead: 30500, cacheWrite: 11700, output: 10 },
      last: { input: 10, cacheRead: 60000, cacheWrite: 2000, output: 50 },
    }),
    {},
    { now: () => now },
  );
  assert.match(fromCache, /^ctx 62\.0K \(read 60\.0K, 97%\) \| faber-cache: packet ~16\.7K · from cache \(1st: 30\.5K read, 11\.7K write\) · warm ~\d{2}:\d{2} \(50m\)$/);

  // First request wrote everything cold (0 read)
  const cold = await mod.renderStatusBand(
    makeCliHost({
      ...baseLive,
      lastRequestAt: tenMinAgo,
      first: { input: 2, cacheRead: 0, cacheWrite: 31400, output: 10 },
      last: { input: 2, cacheRead: 0, cacheWrite: 31400, output: 10 },
    }),
    {},
    { now: () => now },
  );
  assert.match(cold, /^ctx 31\.4K \(read 0, 0%\) \| faber-cache: packet ~16\.7K · cold \(written fresh: 31\.4K write, 0 read\) · warm ~\d{2}:\d{2} \(50m\)$/);

  // First request read shared head but wrote the packet fresh; expired after 65m
  const expiredAt = new Date(now - 65 * 60_000).toISOString();
  const rebuilt = await mod.renderStatusBand(
    makeCliHost({
      ...baseLive,
      lastRequestAt: expiredAt,
      first: { input: 2, cacheRead: 10900, cacheWrite: 31400, output: 10 },
      last: { input: 2, cacheRead: 10900, cacheWrite: 31400, output: 10 },
    }),
    {},
    { now: () => now },
  );
  assert.match(rebuilt, /^ctx 42\.3K \(read 10\.9K, 26%\) \| faber-cache: packet ~16\.7K · written fresh \(cold packet: 31\.4K write, 10\.9K shared read\) · expired \(next msg rewrites\)$/);
});
