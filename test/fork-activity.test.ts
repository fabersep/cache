import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { lastForkActivity } from '../src/engines/claude.js';
import { isFresh, status, warm } from '../src/core.js';
import { BaseEntry } from '../src/registry.js';
import { setup } from './helpers.js';

function withConfigDir(fn: (dir: string) => void): void {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-claude-'));
  const old = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = dir;
  try {
    fn(dir);
  } finally {
    if (old === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = old;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function transcript(dir: string, project: string, name: string, ancestors: string[], mtimeMs: number): void {
  const pdir = path.join(dir, 'projects', project.replace(/[^a-zA-Z0-9]/g, '-'));
  fs.mkdirSync(pdir, { recursive: true });
  const file = path.join(pdir, `${name}.jsonl`);
  const derived = { type: 'derived-from', v: 1, sessionId: name, sessions: ancestors.map((id) => ({ id, via: 'fork' })) };
  fs.writeFileSync(file, `{"type":"mode"}\n${JSON.stringify(derived)}\n{"type":"user"}\n`);
  fs.utimesSync(file, mtimeMs / 1000, mtimeMs / 1000);
}

test('a session forked from the warm session counts as activity on the base', () => {
  withConfigDir((dir) => {
    transcript(dir, '/p/_my.proj', 'fork-a', ['warm-1'], 1_000_000);
    transcript(dir, '/p/_my.proj', 'fork-b', ['other', 'warm-1'], 3_000_000);
    transcript(dir, '/p/_my.proj', 'unrelated', ['someone-else'], 9_000_000);
    assert.equal(lastForkActivity('/p/_my.proj', ['warm-1', 'base-1']), 3_000_000);
  });
});

test('activity older than the last read, or none at all, gives null', () => {
  withConfigDir((dir) => {
    assert.equal(lastForkActivity('/p/none', ['warm-1']), null);
    transcript(dir, '/p/x', 'fork-a', ['warm-1'], 1_000_000);
    assert.equal(lastForkActivity('/p/x', ['warm-1'], 2_000_000), null);
    assert.equal(lastForkActivity('/p/x', []), null);
  });
});

test('non-derived-from records mentioning the literal string do not mask the real record', () => {
  withConfigDir((dir) => {
    const pdir = path.join(dir, 'projects', '-p-y');
    fs.mkdirSync(pdir, { recursive: true });
    const file = path.join(pdir, 'fork-c.jsonl');
    const noise = JSON.stringify({ type: 'user', message: 'mention "derived-from" first' });
    const derived = JSON.stringify({ type: 'derived-from', v: 1, sessionId: 'fork-c', sessions: [{ id: 'warm-1', via: 'fork' }] });
    fs.writeFileSync(file, `${noise}\n${derived}\n`);
    fs.utimesSync(file, 5_000, 5_000);
    assert.equal(lastForkActivity('/p/y', ['warm-1']), 5_000_000);
  });
});

test('isFresh short-circuits on fresh lastRead and uses forkActivity when lastRead is stale', () => {
  const e = setup();
  const baseTime = 1_000_000_000;
  const entry: BaseEntry = {
    key: 'k1',
    project: e.project,
    profile: 'interactive',
    mode: 'default',
    engine: 'claude',
    engineVersion: '2.1.0',
    model: 'sonnet',
    baseSession: 'base-1',
    warmSession: 'warm-1',
    created: baseTime,
    lastRead: baseTime,
    uses: 1,
    refPrefix: 1000,
    parts: {},
  };

  let calls = 0;
  const freshCtx = e.ctx({
    now: () => baseTime + 10 * 60_000,
    forkActivity: () => {
      calls++;
      return null;
    },
  });
  assert.equal(isFresh(freshCtx, entry), true);
  assert.equal(calls, 0);

  const staleWithForkCtx = e.ctx({
    now: () => baseTime + 90 * 60_000,
    forkActivity: () => {
      calls++;
      return baseTime + 85 * 60_000;
    },
  });
  assert.equal(isFresh(staleWithForkCtx, entry), true);
  assert.equal(calls, 1);

  const staleNoForkCtx = e.ctx({
    now: () => baseTime + 90 * 60_000,
    forkActivity: () => null,
  });
  assert.equal(isFresh(staleNoForkCtx, entry), false);
});

test('status reports lastReadMinAgo consistent with forkActivity', async () => {
  const e = setup();
  const t0 = 1_000_000_000;
  const entry = await warm(e.ctx({ now: () => t0 }), { project: e.project, route: 'fork' });
  const st = status(
    e.ctx({
      now: () => t0 + 90 * 60_000,
      forkActivity: () => t0 + 85 * 60_000,
    }),
    { project: e.project, route: 'fork' },
  );
  const row = st.rows.find((r) => r.key === entry.key);
  assert.ok(row);
  assert.equal(row.fresh, true);
  assert.equal(row.lastReadMinAgo, 5);
});
