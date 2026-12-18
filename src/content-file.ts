import * as fs from 'node:fs';

/** File operations used by `writeContentFileSync`; tests pass a failing `renameSync`. */
export interface ContentFileOps {
  renameSync: (from: string, to: string) => void;
}

const RENAME_TRIES = 5;
const RENAME_WAIT_MS = 20;

function readOrNull(file: string): string | null {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * Write a file whose name holds a hash of its content (a rendered packet or packet part), through a
 * temp file and a rename. Identical bytes already there are not rewritten. Several processes may
 * write the same file at once (a fan-out): on Windows a rename onto a file another process is
 * renaming fails with `EPERM`. As the name fixes the content, a failed rename is retried a few
 * times and counts as done once the file holds the same bytes; the temp file is always removed.
 */
export function writeContentFileSync(file: string, content: string, ops: ContentFileOps = fs): void {
  if (readOrNull(file) === content) return;
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, content, 'utf8');
  let lastError: unknown = null;
  for (let i = 0; i < RENAME_TRIES; i++) {
    try {
      ops.renameSync(tmp, file);
      return;
    } catch (err) {
      lastError = err;
      if (readOrNull(file) === content) break;
      if (i < RENAME_TRIES - 1) sleepSync(RENAME_WAIT_MS);
    }
  }
  try {
    fs.unlinkSync(tmp);
  } catch {
    // Already gone.
  }
  if (readOrNull(file) !== content) throw lastError;
}
