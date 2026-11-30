import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { lastForkActivity } from '../src/engines/claude.js';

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
  });
});
