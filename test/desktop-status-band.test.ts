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

function makeHarness(
  mod: ModModule,
  options: Record<string, unknown> = {},
): { abovePromptHandler: HookHandler | null; apiResponseHandler: HookHandler | null } {
  let abovePromptHandler: HookHandler | null = null;
  let apiResponseHandler: HookHandler | null = null;

  mod.register((event, filterOrHandler, maybeHandler) => {
    if (event === 'ui.render' && typeof maybeHandler === 'function') {
      const filter = filterOrHandler as { component?: string };
      if (filter?.component === 'AbovePrompt') abovePromptHandler = maybeHandler;
    } else if (event === 'api.response' && typeof filterOrHandler === 'function') {
      apiResponseHandler = filterOrHandler as HookHandler;
    }
  }, options);

  return {
    abovePromptHandler,
    apiResponseHandler,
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
  const host = {
    fs: {
      read: async (p: string) => fs.readFileSync(p, 'utf8'),
    },
  };
  const h = makeHarness(mod, { recordsPath: recordsFile, now: () => now });
  assert.ok(h.abovePromptHandler, 'AbovePrompt ui.render hook must be registered');

  let nextCalledWith: unknown = null;
  const event = { sessionId: 'sess-band-17', cwd: e.project, surface: 'desktop' };
  const result = (await h.abovePromptHandler!(host, event, async (ev) => {
    nextCalledWith = ev;
    return undefined;
  })) as { text: string };

  assert.equal(nextCalledWith, event, 'display-only mod must pass event unchanged to next');
  assert.match(result.text, /likely warm \(50m left, not confirmed\)/);
  assert.match(result.text, /pings: 2/);
  assert.match(result.text, /keep-warm until 18:00/);
  assert.doesNotMatch(result.text, /read share/i, 'read share must be omitted when no request usage was reported');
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

  const host = {
    fs: {
      read: async (p: string) => fs.readFileSync(p, 'utf8'),
    },
  };
  const text = await mod.renderStatusBand(
    host,
    { sessionId: 'sess-fork-18', cwd: e.project, lastRequestAt: new Date(ninetyMinAgo).toISOString() },
    { recordsPath: reg.file, now: () => now },
  );

  assert.match(text, /faber-cache: unknown \| pings: 3 \| keep-warm until 18:00/);
  assert.doesNotMatch(text, /likely warm/i);
  assert.doesNotMatch(text, /expired/i);
});

test('06 AC-42: the band without readable records shows only the session own numbers', async () => {
  const mod = await loadMod();
  const now = Date.parse('2026-12-11T12:00:00.000Z');

  // Host refuses $.fs.read (e.g. managed settings or another mod blocked file read).
  const host = {
    fs: {
      read: async () => {
        throw new Error('EACCES: file read refused by policy');
      },
    },
  };

  const h = makeHarness(mod, { recordsPath: '~/.faber/cache/desktop-bases.json', now: () => now });
  assert.ok(h.apiResponseHandler);
  assert.ok(h.abovePromptHandler);

  // Session reports its own last-request usage via api.response.
  await h.apiResponseHandler!(
    host,
    {
      usage: {
        cache_read_input_tokens: 60000,
        cache_creation_input_tokens: 1000,
        input_tokens: 100,
      },
    },
    async () => undefined,
  );

  const result = (await h.abovePromptHandler!(
    host,
    { sessionId: 'sess-42', surface: 'desktop' },
    async () => undefined,
  )) as { text: string };

  assert.match(result.text, /records not available/i);
  assert.match(result.text, /60000 read, 1000 written \(98% read share\)/);
  assert.doesNotMatch(result.text, /likely warm/i);
  assert.doesNotMatch(result.text, /pings:/i);
  assert.doesNotMatch(result.text, /keep-warm until/i);

  // Verify statusLine setting is never configured or used in the plugin (FR-05.4).
  const modSource = fs.readFileSync(MOD_PATH, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const hooksSource = fs.readFileSync(HOOKS_JSON, 'utf8');
  assert.doesNotMatch(modSource, /\bstatusLine\b/);
  assert.doesNotMatch(hooksSource, /\bstatusLine\b/);
  assert.doesNotMatch(modSource, /from ['"]node:/);
});
