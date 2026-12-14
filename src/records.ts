import * as fs from 'node:fs';
import * as path from 'node:path';
import { withLockSync } from './lock.js';

export type RecordKind = 'build' | 'warmup' | 'run' | 'open';

export interface Usage {
  input: number;
  cacheWrite: number;
  /** The part of cacheWrite written with the one-hour lifetime, when the engine says. */
  cacheWrite1h?: number;
  cacheRead: number;
  output: number;
}

/** One JSON line per build, warm-up, run and open (FR-09.1). */
export interface RunRecord {
  at: string;
  kind: RecordKind;
  project: string;
  profile: string;
  mode: string;
  engine: string;
  engineVersion: string;
  model: string;
  /** The tool set the run had (`all` for the engine's default). */
  tools: string;
  key: string;
  /** Route used for the run (`system-prompt` or `fork`), when applicable. */
  route?: string;
  /** Content hash of the packet used on the system-prompt route. */
  packetHash?: string;
  /** Non-sensitive key parts for diffing consecutive system-prompt keys (FR-02.6, FR-09.1). */
  keyParts?: Record<string, unknown>;
  /** Session forked from (base or warm), when any. */
  fromSession: string | null;
  session: string | null;
  /** with-base | no-base | lock-timeout | warmup-failed (for runs). */
  base: string;
  first: Usage | null;
  total: Usage | null;
  refPrefix: number | null;
  readShare: number | null;
  /**
   * The run's cost as the engine reports it (US dollars). Kept only for runs that resume nothing
   * (builds, runs with no base): Claude Code adds the parent session's cost to a fork's total.
   */
  costUsd?: number | null;
  /** The fork's own tokens: input + cache write of its first request (FR-09.5). */
  ownTokens: number | null;
  cacheMiss: boolean;
  outcome: 'ok' | 'error' | 'stopped';
  error?: string;
  attempt?: number;
  task?: string;
  unverified?: boolean;
  note?: string;
}

export function recordsDir(home: string): string {
  return path.join(home, 'records');
}

export function appendRecord(home: string, rec: RunRecord): void {
  const dir = recordsDir(home);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${rec.at.slice(0, 7)}.jsonl`);
  fs.appendFileSync(file, JSON.stringify(rec) + '\n');
}

export function readRecords(home: string): RunRecord[] {
  const dir = recordsDir(home);
  let names: string[] = [];
  try {
    names = fs.readdirSync(dir).filter((n) => n.endsWith('.jsonl')).sort();
  } catch {
    return [];
  }
  const out: RunRecord[] = [];
  for (const n of names) {
    for (const line of fs.readFileSync(path.join(dir, n), 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try {
        out.push(JSON.parse(line) as RunRecord);
      } catch {
        // A torn line is skipped.
      }
    }
  }
  return out;
}

/** One JSON line per rendered packet (feature 05 FR-04.1). */
export interface PacketRecord {
  at: string;
  project: string;
  hash: string;
  /** File label -> content sha256 hex. */
  files: Record<string, string>;
  /** True when the project had a previous rendered packet with a different hash. */
  changed: boolean;
  /** File labels added, removed, or modified compared to the previous rendered packet for this project. */
  changedFiles: string[];
}

export interface ChurnFileCount {
  file: string;
  changes: number;
}

export interface ChurnWarning {
  project: string;
  changes: number;
  windowDays: number;
  topFiles: ChurnFileCount[];
  message: string;
}

export const PACKET_CHURN_WINDOW_DAYS = 7;
export const PACKET_CHURN_THRESHOLD = 5;

export function packetHistoryFile(home: string): string {
  return path.join(home, 'packets', 'history.jsonl');
}

export function readPacketRecords(home: string): PacketRecord[] {
  const file = packetHistoryFile(home);
  let raw: string;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch {
    return [];
  }
  const out: PacketRecord[] = [];
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    try {
      out.push(JSON.parse(line) as PacketRecord);
    } catch {
      // A torn line is skipped.
    }
  }
  return out;
}

/** Record a rendered packet with its hash, per-file hashes and timestamp (FR-04.1). */
export function recordPacketRender(
  home: string,
  project: string,
  hash: string,
  files: Record<string, string>,
  now = Date.now(),
): PacketRecord {
  const lockFile = path.join(home, 'locks', 'packet-history.lock');
  return withLockSync(lockFile, () => {
    const existing = readPacketRecords(home);
    let prev: PacketRecord | undefined;
    for (let i = existing.length - 1; i >= 0; i--) {
      if (existing[i].project === project) {
        prev = existing[i];
        break;
      }
    }
    const changed = prev !== undefined && prev.hash !== hash;
    const changedFiles: string[] = [];
    if (changed && prev) {
      const seen = new Set<string>();
      for (const label of Object.keys(files)) {
        seen.add(label);
        if (prev.files[label] !== files[label]) changedFiles.push(label);
      }
      for (const label of Object.keys(prev.files)) {
        if (!seen.has(label)) changedFiles.push(label);
      }
    }
    const rec: PacketRecord = {
      at: new Date(now).toISOString(),
      project,
      hash,
      files: { ...files },
      changed,
      changedFiles,
    };
    const file = packetHistoryFile(home);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, JSON.stringify(rec) + '\n');
    return rec;
  });
}

function buildChurnWarning(project: string, records: PacketRecord[], now: number): ChurnWarning | null {
  const cutoff = now - PACKET_CHURN_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  const recentChanges = records.filter((r) => {
    if (!r.changed) return false;
    const ts = Date.parse(r.at);
    return !Number.isNaN(ts) && ts >= cutoff;
  });
  if (recentChanges.length <= PACKET_CHURN_THRESHOLD) return null;
  const counts = new Map<string, number>();
  for (const r of recentChanges) {
    for (const file of r.changedFiles) {
      counts.set(file, (counts.get(file) ?? 0) + 1);
    }
  }
  const topFiles: ChurnFileCount[] = [...counts.entries()]
    .map(([file, changes]) => ({ file, changes }))
    .sort((a, b) => b.changes - a.changes || a.file.localeCompare(b.file));
  const topList = topFiles
    .slice(0, 5)
    .map((f) => `${f.file} (${f.changes})`)
    .join(', ');
  const message =
    `packet changed ${recentChanges.length} times in the last ${PACKET_CHURN_WINDOW_DAYS} days` +
    (topList ? ` (most changed: ${topList})` : '') +
    '; keep often-edited files out of the packet';
  return {
    project,
    changes: recentChanges.length,
    windowDays: PACKET_CHURN_WINDOW_DAYS,
    topFiles,
    message,
  };
}

/** Return a churn warning when a project exceeds 5 packet changes in the last 7 days (FR-04.2). */
export function computePacketChurn(home: string, project: string, now = Date.now()): ChurnWarning | null {
  const projectRecords = readPacketRecords(home).filter((r) => r.project === project);
  return buildChurnWarning(project, projectRecords, now);
}

/** Return churn warnings for all projects (or one project) exceeding 5 packet changes in the last 7 days (FR-04.2). */
export function computeAllPacketChurn(home: string, now = Date.now(), project?: string): ChurnWarning[] {
  const all = readPacketRecords(home);
  const byProject = new Map<string, PacketRecord[]>();
  for (const r of all) {
    if (project && r.project !== project) continue;
    const list = byProject.get(r.project) ?? [];
    list.push(r);
    byProject.set(r.project, list);
  }
  const warnings: ChurnWarning[] = [];
  for (const proj of [...byProject.keys()].sort()) {
    const w = buildChurnWarning(proj, byProject.get(proj)!, now);
    if (w) warnings.push(w);
  }
  return warnings;
}

const LIVE_ID_RE = /^[A-Za-z0-9_-]+$/;

/** Live state for an in-progress interactive `faber-cache open` session. */
export interface LiveOpenRecord {
  openId: string;
  pid: number;
  project: string;
  profile: string;
  engine: string;
  engineVersion: string;
  model: string;
  mode: string;
  route: string;
  key: string;
  packetHash: string;
  packetTokens: number;
  packetFiles: number;
  expectedWarm: boolean;
  /** Timestamp of the most recent recorded request for the same key before this session started, if any. */
  priorLastRequestAt: string | null;
  startedAt: string;
  lastRequestAt: string | null;
  session: string | null;
  first: Usage | null;
  last: Usage | null;
  total: Usage | null;
}

export function liveDir(home: string): string {
  return path.join(home, 'live');
}

export function liveOpenFile(home: string, openId: string): string {
  if (!LIVE_ID_RE.test(openId)) throw new Error(`invalid live open id: ${openId}`);
  return path.join(liveDir(home), `${openId}.json`);
}

export function writeLiveOpen(home: string, rec: LiveOpenRecord): void {
  const file = liveOpenFile(home, rec.openId);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(rec, null, 2) + '\n');
  fs.renameSync(tmp, file);
}

export function removeLiveOpen(home: string, openId: string): void {
  try {
    fs.rmSync(liveOpenFile(home, openId), { force: true });
  } catch {
    // Ignore cleanup errors for an already-removed live file.
  }
}

function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err: unknown) {
    const code = err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code) : '';
    return code === 'EPERM';
  }
}

/** Read currently active `faber-cache open` live records, ignoring stale files whose PID has exited. */
export function readLiveOpens(home: string): LiveOpenRecord[] {
  const dir = liveDir(home);
  let names: string[] = [];
  try {
    names = fs.readdirSync(dir).filter((n) => n.endsWith('.json')).sort();
  } catch {
    return [];
  }
  const out: LiveOpenRecord[] = [];
  for (const n of names) {
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8')) as Partial<LiveOpenRecord>;
      if (
        !parsed ||
        typeof parsed !== 'object' ||
        typeof parsed.openId !== 'string' ||
        typeof parsed.pid !== 'number' ||
        typeof parsed.project !== 'string'
      ) {
        continue;
      }
      if (!isPidAlive(parsed.pid)) continue;
      out.push(parsed as LiveOpenRecord);
    } catch {
      // Skip malformed or concurrently removed live files.
    }
  }
  return out;
}
