/**
 * Live terminal fork entries (feature 11 FR-01.8, FR-07.2; feature 07 FR-01.2).
 *
 * Each running `faber-cache open` fork maintains a small JSON file under `<home>/terminal-live/<forkId>.json`
 * so `statusline` can display the fork's own cache and first-request outcome and `stats` can count active
 * opens immediately. Entries are removed only after the final `RunRecord` is written; dead or PID-reused
 * entries are ignored by `stats` and swept on later `open` launches.
 */
import { execFileSync } from 'node:child_process';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Usage } from './records.js';

export const FORK_ID_ENV = 'FABER_CACHE_FORK_ID';

const SAFE_FORK_ID = /^[A-Za-z0-9_-]{1,64}$/;

export interface LiveTerminalFork {
  forkId: string;
  pid: number;
  /** OS process start timestamp token (`ps -o lstart=`) to detect PID reuse; null when unavailable. */
  pidStart: string | null;
  launchAt: string;
  project: string;
  profile: string;
  engine: string;
  model: string;
  key: string;
  baseSession: string;
  baseBuiltAt: string;
  effort?: string;
  effortSplit?: boolean;
  sessionId: string | null;
  first: Usage | null;
  firstSource?: 'telemetry' | 'statusline' | null;
  lastRequestAt: string | null;
}

export function terminalLiveDir(home: string): string {
  return path.join(home, 'terminal-live');
}

export function isValidForkId(forkId: string): boolean {
  return SAFE_FORK_ID.test(forkId);
}

export function liveForkPath(home: string, forkId: string): string | null {
  if (!isValidForkId(forkId)) return null;
  return path.join(terminalLiveDir(home), `${forkId}.json`);
}

export function newForkId(): string {
  return crypto.randomUUID();
}

/** OS process start time string for PID-reuse detection (POSIX); null on Windows or failure. */
export function processStartTime(pid: number): string | null {
  if (!Number.isInteger(pid) || pid <= 0 || process.platform === 'win32') return null;
  try {
    const out = execFileSync('ps', ['-o', 'lstart=', '-p', String(pid)], {
      encoding: 'utf8',
      timeout: 1000,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return out || null;
  } catch {
    return null;
  }
}

function pidExists(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err: unknown) {
    const code = err && typeof err === 'object' ? (err as NodeJS.ErrnoException).code : undefined;
    return code === 'EPERM';
  }
}

export type LiveCheckFn = (pid: number, pidStart: string | null) => boolean;

/** True while the owning `faber-cache open` process is alive and not a reused PID. */
export function isLiveForkAlive(pid: number, pidStart: string | null): boolean {
  if (!pidExists(pid)) return false;
  if (pidStart !== null) {
    const current = processStartTime(pid);
    if (current !== null && current !== pidStart) return false;
  }
  return true;
}

export function writeLiveFork(home: string, entry: LiveTerminalFork): void {
  const file = liveForkPath(home, entry.forkId);
  if (!file) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(entry, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, file);
}

export function readLiveFork(home: string, forkId: string): LiveTerminalFork | null {
  const file = liveForkPath(home, forkId);
  if (!file) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as unknown;
    if (!raw || typeof raw !== 'object') return null;
    const obj = raw as Record<string, unknown>;
    if (typeof obj.forkId !== 'string' || typeof obj.pid !== 'number' || typeof obj.launchAt !== 'string') return null;
    return raw as LiveTerminalFork;
  } catch {
    return null;
  }
}

export function updateLiveFork(home: string, forkId: string, mutate: (entry: LiveTerminalFork) => void): LiveTerminalFork | null {
  const current = readLiveFork(home, forkId);
  if (!current) return null;
  mutate(current);
  writeLiveFork(home, current);
  return current;
}

export function removeLiveFork(home: string, forkId: string): void {
  const file = liveForkPath(home, forkId);
  if (!file) return;
  try {
    fs.unlinkSync(file);
  } catch {
    // Already removed.
  }
}

export function listLiveForks(home: string): LiveTerminalFork[] {
  const dir = terminalLiveDir(home);
  let names: string[];
  try {
    names = fs.readdirSync(dir).filter((n) => n.endsWith('.json')).sort();
  } catch {
    return [];
  }
  const out: LiveTerminalFork[] = [];
  for (const name of names) {
    const forkId = name.slice(0, -5);
    const entry = readLiveFork(home, forkId);
    if (entry) out.push(entry);
  }
  return out;
}

export function listActiveLiveForks(home: string, checkAlive: LiveCheckFn = isLiveForkAlive): LiveTerminalFork[] {
  return listLiveForks(home).filter((e) => checkAlive(e.pid, e.pidStart));
}

/** Remove live entries whose owning process is dead or whose PID was reused (FR-01.8). */
export function sweepDeadLiveForks(home: string, checkAlive: LiveCheckFn = isLiveForkAlive): number {
  let removed = 0;
  for (const entry of listLiveForks(home)) {
    if (!checkAlive(entry.pid, entry.pidStart)) {
      removeLiveFork(home, entry.forkId);
      removed += 1;
    }
  }
  return removed;
}
