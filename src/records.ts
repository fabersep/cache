import * as fs from 'node:fs';
import * as path from 'node:path';
import { withLockSync } from './lock.js';

export type RecordKind = 'build' | 'warmup' | 'run' | 'open' | 'ping';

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
  /** The entry's health after this request, when not ok (feature 09 FR-05.1). */
  health?: { state: string; cause: string };
  /** Unique live fork identifier for terminal `open` records, used to deduplicate active opens in `stats` (feature 11 FR-01.8). */
  forkId?: string;
  /** True on an `open` record written by a later sweep because the fork died before writing it (feature 11 FR-01.8). */
  recovered?: boolean;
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

/** Desktop events kept as records (feature 07 FR-02.1). */
export type DesktopEventKind =
  | 'base-recorded'
  | 'ping'
  | 'fork-first-prompt'
  | 'keep-warm-stop'
  | 'base-replaced'
  | 'base-turn-end';

/** One JSON line per desktop event, in the same monthly files as run records (FR-02.2). */
export interface DesktopRecord {
  at: string;
  kind: 'desktop';
  event: DesktopEventKind;
  project: string;
  model: string;
  /** The desktop base the event concerns. */
  baseId: string;
  /** The session the event concerns: the base's own, or a fork's. */
  session: string | null;
  /** A fork's line: the base it was forked from. */
  fromBase?: string;
  /** A keep-warm stop's reason. */
  reason?: 'end-time' | 'fork-stop' | 'error' | 'off';
  /** A sub-base's parent base (feature 06 FR-02.7). */
  parentBaseId?: string | null;
  /** False for a base with no packet (feature 06 FR-06). */
  packet?: boolean;
  /** The desktop packet's size in bytes, for the byte estimate (FR-03.8). */
  packetBytes?: number;
  /** Written by `stats` for a base listed before this version; its time is the base's start (FR-02.4). */
  backfilled?: boolean;
}

/**
 * Append a desktop event. A failed append never fails the desktop command: it is reported on
 * standard error and the command goes on (FR-02.3).
 */
export function appendDesktopRecord(home: string, rec: Omit<DesktopRecord, 'kind'>): void {
  try {
    const dir = recordsDir(home);
    fs.mkdirSync(dir, { recursive: true });
    const line: DesktopRecord = { ...rec, kind: 'desktop' };
    fs.appendFileSync(path.join(dir, `${rec.at.slice(0, 7)}.jsonl`), JSON.stringify(line) + '\n');
  } catch (e) {
    process.stderr.write(`faber-cache: warning: could not write the desktop record (${(e as Error).message}); usage stats will miss this event\n`);
  }
}

/** Hand-off events kept as records (feature 08 FR-07). */
export type HandoffEventKind = 'written' | 'continued';

/**
 * One JSON line per hand-off event, in the same monthly files (feature 08 FR-07). It holds no summary
 * text, no path and no file names (FR-07.3); only the day report reads it (FR-07.6).
 */
export interface HandoffRecord {
  at: string;
  kind: 'handoff';
  event: HandoffEventKind;
  /** The hand-off folder's name: the main checkout's folder name and a hash of its path, never the path. */
  project: string;
  handoffId: string;
  /** Letters, digits and dashes only; anything else is recorded as null (FR-07.3). */
  session: string | null;
  /** `written` only: the model named by the command environment, else null. */
  model?: string | null;
  /** `written` only: the surface the next step was worked out for. */
  surface?: 'desktop' | 'terminal';
  /** `continued` only: the summary file's size just before it was removed. */
  bytes?: number | null;
}

/** A session ID as recorded: letters, digits and dashes, else null (FR-07.3). */
export function recordableSessionId(id: string | null | undefined): string | null {
  const t = id?.trim();
  return t && /^[A-Za-z0-9-]+$/.test(t) ? t : null;
}

/** Append a hand-off event; a failed append only warns, the hand-off goes on (FR-07.5). */
export function appendHandoffRecord(home: string, rec: Omit<HandoffRecord, 'kind'>): void {
  try {
    const dir = recordsDir(home);
    fs.mkdirSync(dir, { recursive: true });
    const line: HandoffRecord = { ...rec, kind: 'handoff', session: recordableSessionId(rec.session) };
    fs.appendFileSync(path.join(dir, `${rec.at.slice(0, 7)}.jsonl`), JSON.stringify(line) + '\n');
  } catch (e) {
    process.stderr.write(`faber-cache: warning: could not write the hand-off record (${(e as Error).message}); the day report will miss this hand-off\n`);
  }
}

function readAllLines(home: string): Array<Record<string, unknown>> {
  const dir = recordsDir(home);
  let names: string[] = [];
  try {
    names = fs.readdirSync(dir).filter((n) => n.endsWith('.jsonl')).sort();
  } catch {
    return [];
  }
  const out: Array<Record<string, unknown>> = [];
  for (const n of names) {
    let text: string;
    try {
      text = fs.readFileSync(path.join(dir, n), 'utf8');
    } catch {
      continue;
    }
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      try {
        out.push(JSON.parse(line) as Record<string, unknown>);
      } catch {
        // A torn line is skipped.
      }
    }
  }
  return out;
}

/** Desktop event records (FR-02), oldest first. */
export function readDesktopRecords(home: string): DesktopRecord[] {
  return readAllLines(home).filter((r) => r.kind === 'desktop') as unknown as DesktopRecord[];
}

/** Hand-off event records (feature 08 FR-07), oldest first; read only by the day report. */
export function readHandoffRecords(home: string): HandoffRecord[] {
  return readAllLines(home).filter((r) => r.kind === 'handoff') as unknown as HandoffRecord[];
}

/** Build, warm-up, run and open records; desktop and hand-off events are left out (feature 08 FR-07.6). */
export function readRecords(home: string): RunRecord[] {
  return readAllLines(home).filter((r) => r.kind !== 'desktop' && r.kind !== 'handoff') as unknown as RunRecord[];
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
