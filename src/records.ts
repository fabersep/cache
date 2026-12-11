import * as fs from 'node:fs';
import * as path from 'node:path';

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
