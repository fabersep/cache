import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { writeContentFileSync } from '../src/content-file.js';

function tempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'faber-cache-content-file-'));
}

function eperm(): Error {
  return Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' });
}

test('a rename that fails while another writer put the same bytes there counts as written', () => {
  const dir = tempDir();
  const file = path.join(dir, 'packet-abc.md');
  writeContentFileSync(file, 'same', {
    renameSync: () => {
      // Another process won the race: the target now holds the same bytes, and this rename fails (Windows).
      fs.writeFileSync(file, 'same');
      throw eperm();
    },
  });
  assert.equal(fs.readFileSync(file, 'utf8'), 'same');
  assert.deepEqual(fs.readdirSync(dir), ['packet-abc.md']);
});

test('a rename that fails once is retried', () => {
  const dir = tempDir();
  const file = path.join(dir, 'packet-abc.md');
  let calls = 0;
  writeContentFileSync(file, 'text', {
    renameSync: (from, to) => {
      calls += 1;
      if (calls === 1) throw eperm();
      fs.renameSync(from, to);
    },
  });
  assert.equal(calls, 2);
  assert.equal(fs.readFileSync(file, 'utf8'), 'text');
  assert.deepEqual(fs.readdirSync(dir), ['packet-abc.md']);
});

test('a rename that keeps failing throws and leaves no temp file', () => {
  const dir = tempDir();
  const file = path.join(dir, 'packet-abc.md');
  assert.throws(
    () =>
      writeContentFileSync(file, 'text', {
        renameSync: () => {
          throw eperm();
        },
      }),
    /EPERM/,
  );
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('identical bytes already there are not rewritten', () => {
  const dir = tempDir();
  const file = path.join(dir, 'packet-abc.md');
  fs.writeFileSync(file, 'same');
  writeContentFileSync(file, 'same', {
    renameSync: () => {
      throw new Error('should not rename');
    },
  });
  assert.equal(fs.readFileSync(file, 'utf8'), 'same');
});
