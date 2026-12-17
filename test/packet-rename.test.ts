import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { renameIntoPlace } from '../src/packet.js';

// Regression: on Windows a parallel call holding packet-<hash>.md open made the rename
// fail with EPERM and the whole call fail (seen as a flaky 05 AC-17 run).

function tmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'faber-cache-rename-'));
}

function busy(code: string): Error {
  return Object.assign(new Error(`${code}: operation not permitted, rename`), { code });
}

test('packet rename: a transient EPERM is retried and the packet is written', () => {
  const dir = tmpDir();
  const tmp = path.join(dir, 'p.md.1.tmp');
  const file = path.join(dir, 'p.md');
  fs.writeFileSync(tmp, 'packet');
  let calls = 0;
  renameIntoPlace(tmp, file, 'packet', (a, b) => {
    calls++;
    if (calls < 3) throw busy('EPERM');
    fs.renameSync(a, b);
  }, [1, 1, 1]);
  assert.equal(calls, 3);
  assert.equal(fs.readFileSync(file, 'utf8'), 'packet');
  assert.equal(fs.existsSync(tmp), false);
});

test('packet rename: a locked target that already holds the same bytes is kept', () => {
  const dir = tmpDir();
  const tmp = path.join(dir, 'p.md.1.tmp');
  const file = path.join(dir, 'p.md');
  fs.writeFileSync(tmp, 'packet');
  fs.writeFileSync(file, 'packet');
  renameIntoPlace(tmp, file, 'packet', () => {
    throw busy('EBUSY');
  }, [1]);
  assert.equal(fs.readFileSync(file, 'utf8'), 'packet');
  assert.equal(fs.existsSync(tmp), false);
});

test('packet rename: a lasting EACCES with different target bytes still fails', () => {
  const dir = tmpDir();
  const tmp = path.join(dir, 'p.md.1.tmp');
  const file = path.join(dir, 'p.md');
  fs.writeFileSync(tmp, 'packet');
  assert.throws(
    () => renameIntoPlace(tmp, file, 'packet', () => {
      throw busy('EACCES');
    }, [1, 1]),
    /EACCES/,
  );
});

test('packet rename: other errors are not retried', () => {
  const dir = tmpDir();
  let calls = 0;
  assert.throws(
    () => renameIntoPlace(path.join(dir, 'a'), path.join(dir, 'b'), 'x', () => {
      calls++;
      throw busy('ENOENT');
    }, [1, 1]),
    /ENOENT/,
  );
  assert.equal(calls, 1);
});
