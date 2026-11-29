import * as fs from 'node:fs';
import * as path from 'node:path';

const sleeper = new Int32Array(new SharedArrayBuffer(4));

export function sleepSync(ms: number): void {
  Atomics.wait(sleeper, 0, 0, ms);
}

export function pidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** Try once to take a lock file; a lock whose process is gone is taken over (FR-03.5). */
export function tryLock(file: string): boolean {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = fs.openSync(file, 'wx');
      fs.writeSync(fd, JSON.stringify({ pid: process.pid, at: Date.now() }));
      fs.closeSync(fd);
      return true;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
    }
    let holder = 0;
    try {
      holder = Number((JSON.parse(fs.readFileSync(file, 'utf8')) as { pid?: number }).pid);
    } catch {
      // A lock file being written right now, or garbage: treat a garbage file older than 10 s as dead.
      try {
        if (Date.now() - fs.statSync(file).mtimeMs < 10_000) return false;
      } catch {
        continue;
      }
    }
    if (holder && pidAlive(holder)) return false;
    try {
      fs.unlinkSync(file);
    } catch {
      // Someone else took it over first.
    }
  }
  return false;
}

export function unlock(file: string): void {
  try {
    const holder = Number((JSON.parse(fs.readFileSync(file, 'utf8')) as { pid?: number }).pid);
    if (holder === process.pid) fs.unlinkSync(file);
  } catch {
    // Already gone.
  }
}

/** Wait for a lock up to `waitMs`; false on timeout. */
export async function acquire(file: string, waitMs: number, pollMs = 200): Promise<boolean> {
  const until = Date.now() + waitMs;
  for (;;) {
    if (tryLock(file)) return true;
    if (Date.now() >= until) return false;
    await new Promise((r) => setTimeout(r, Math.min(pollMs, Math.max(1, until - Date.now()))));
  }
}

/** A short, synchronous critical section (registry writes). */
export function withLockSync<T>(file: string, fn: () => T, waitMs = 10_000): T {
  const until = Date.now() + waitMs;
  while (!tryLock(file)) {
    if (Date.now() >= until) throw new Error(`timed out waiting for ${path.basename(file)}`);
    sleepSync(20);
  }
  try {
    return fn();
  } finally {
    unlock(file);
  }
}
