import * as fs from 'node:fs';
import * as path from 'node:path';
import { withLockSync } from './lock.js';
import { RunRecord } from './records.js';

/** Feature 09 FR-01.1: the health of a cache entry this tool tracks. */
export type HealthState = 'ok' | 'likely-dropped' | 'broken' | 'unknown';

/** A state other than ok, with its cause, time and evidence (FR-01.2). */
export interface Health {
  state: Exclude<HealthState, 'ok'>;
  /** The cause in plain words. */
  cause: string;
  /** What the developer should do. */
  advice: string;
  /** When the state was found (ISO). */
  at: string;
  /** The numbers behind it (for example the request's cache read and the expected minimum). */
  evidence: Record<string, number | string | null>;
}

/** The line every warning ends with (FR-05). */
export const REPORT_LINE = 'Report it: faber-cache report';

/** Display label of a state. */
export function healthLabel(state: HealthState): string {
  return state === 'likely-dropped' ? 'likely dropped' : state;
}

/** One warning line: the subject, the state, the cause, what to do, and the report line (FR-05.1). */
export function healthWarningLine(subject: string, h: Health): string {
  return `warning: ${subject} ${healthLabel(h.state)}: ${h.cause}; ${h.advice}. ${REPORT_LINE}`;
}

/** Entry IDs in `health.json`: one per system-prompt key and per fork-route base key. */
export function systemPromptEntry(key: string): string {
  return `system-prompt:${key}`;
}

export function forkEntry(key: string): string {
  return `fork:${key}`;
}

interface HealthFile {
  entries: Record<string, Health & { project?: string }>;
}

/** States of terminal keys and fork-route bases, kept in the cache home (FR-01.3). Desktop bases keep theirs on their own record. */
export class HealthStore {
  readonly file: string;
  readonly lockFile: string;

  constructor(readonly home: string) {
    this.file = path.join(home, 'health.json');
    this.lockFile = path.join(home, 'locks', 'health.lock');
  }

  load(): HealthFile {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8')) as Partial<HealthFile>;
      return { entries: raw.entries && typeof raw.entries === 'object' ? raw.entries : {} };
    } catch {
      return { entries: {} };
    }
  }

  get(id: string): Health | null {
    return this.load().entries[id] ?? null;
  }

  set(id: string, h: Health, project?: string): void {
    this.mutate((d) => {
      d.entries[id] = project ? { ...h, project } : h;
    });
  }

  clear(id: string): void {
    if (!this.get(id)) return;
    this.mutate((d) => {
      delete d.entries[id];
    });
  }

  private mutate(fn: (d: HealthFile) => void): void {
    withLockSync(this.lockFile, () => {
      const data = this.load();
      fn(data);
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n');
      fs.renameSync(tmp, this.file);
    });
  }
}

function recTime(r: RunRecord): number {
  const t = Date.parse(r.at);
  return Number.isNaN(t) ? 0 : t;
}

export type SystemPromptVerdict =
  | { kind: 'none' }
  | { kind: 'broken'; health: Health }
  | { kind: 'clear'; reason: 'reference' | 'new-stretch' };

/**
 * FR-02.1, FR-02.3: judge a system-prompt request against the key's earlier requests.
 * - The previous request with usage is more than a lifetime ago, or there is none: a new stretch; it
 *   writes the packet by design (nothing is flagged, and an old state is cleared: the packet was written again).
 * - Otherwise the reference read is the highest first-request cache read in the current stretch; a read
 *   that falls below it by at least half the packet's tokens marks the key broken, and a read back at
 *   the reference clears a broken state.
 */
export function judgeSystemPromptRequest(opts: {
  /** Earlier records of the same key, any order; records without usage are ignored. */
  earlier: RunRecord[];
  current: RunRecord;
  packetTokens: number;
  lifetimeMs: number;
}): SystemPromptVerdict {
  const { current, packetTokens, lifetimeMs } = opts;
  if (!current.first || current.outcome !== 'ok') return { kind: 'none' };
  const now = recTime(current);
  const prior = opts.earlier
    .filter((r) => r.first !== null && r !== current && recTime(r) <= now)
    .sort((a, b) => recTime(a) - recTime(b));
  const last = prior.at(-1);
  if (!last || now - recTime(last) > lifetimeMs) return { kind: 'clear', reason: 'new-stretch' };
  // The current stretch: walk back while the gaps stay within the lifetime.
  let reference = 0;
  let next = now;
  for (let i = prior.length - 1; i >= 0; i--) {
    const t = recTime(prior[i]);
    if (next - t > lifetimeMs) break;
    reference = Math.max(reference, prior[i].first!.cacheRead);
    next = t;
  }
  const read = current.first.cacheRead;
  if (reference > 0 && reference - read >= packetTokens / 2) {
    return {
      kind: 'broken',
      health: {
        state: 'broken',
        cause: `the first request read ${read} tokens from cache, ${reference - read} under the key's reference read of ${reference} (packet ~${packetTokens} tokens), so the packet was not read`,
        advice: 'check what changed (settings, tools, login, Claude Code) with `faber-cache doctor`; the next run writes the packet again',
        at: current.at,
        evidence: { cacheRead: read, referenceRead: reference, packetTokens },
      },
    };
  }
  if (read >= reference) return { kind: 'clear', reason: 'reference' };
  return { kind: 'none' };
}

/** Likely dropped by an engine update (FR-02.2, FR-04.2). */
export function versionChangeHealth(what: string, from: string, to: string, advice: string, at: number): Health {
  return {
    state: 'likely-dropped',
    cause: `${what} changed from ${from} to ${to}`,
    advice,
    at: new Date(at).toISOString(),
    evidence: { recordedVersion: from, currentVersion: to },
  };
}

// ---------------------------------------------------------------------------------------------
// Error log (FR-05.4): the full error with its stack, in the cache home; `report` keeps only
// allowlisted fields of it (FR-06.1).

export interface ErrorLogEntry {
  at: string;
  /** The failing command or hook, by name only. */
  command: string;
  errorClass: string;
  code: string | null;
  message: string;
  stack: string | null;
}

export function errorLogFile(home: string): string {
  return path.join(home, 'errors.jsonl');
}

/** Append an unexpected error; returns false when the log cannot be written (the one-line error is printed anyway). */
export function logError(home: string, command: string, err: unknown, now = Date.now()): boolean {
  const e = err instanceof Error ? err : new Error(String(err));
  const code = (e as { code?: unknown }).code;
  const entry: ErrorLogEntry = {
    at: new Date(now).toISOString(),
    command,
    errorClass: e.name || e.constructor?.name || 'Error',
    code: typeof code === 'string' || typeof code === 'number' ? String(code) : null,
    message: e.message,
    stack: e.stack ?? null,
  };
  try {
    fs.mkdirSync(home, { recursive: true });
    fs.appendFileSync(errorLogFile(home), JSON.stringify(entry) + '\n');
    return true;
  } catch {
    return false;
  }
}

export function readErrorLog(home: string): { entries: ErrorLogEntry[]; available: boolean } {
  let text: string;
  try {
    text = fs.readFileSync(errorLogFile(home), 'utf8');
  } catch (err) {
    return { entries: [], available: (err as NodeJS.ErrnoException).code === 'ENOENT' };
  }
  const entries: ErrorLogEntry[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      entries.push(JSON.parse(line) as ErrorLogEntry);
    } catch {
      // skip a torn line
    }
  }
  return { entries, available: true };
}

/** The one line an unexpected error prints (FR-05.4). */
export function unexpectedErrorLine(command: string, err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  const short = msg.split('\n')[0].slice(0, 200);
  return `faber-cache: ${command} failed unexpectedly: ${short}. ${REPORT_LINE}`;
}

/**
 * The Claude Code runtime version of a desktop session (feature 09 R-02): the desktop app passes
 * `CLAUDE_CODE_DESKTOP_APP_VERSION` to the commands and hooks it runs, and it changes when the app
 * (with its bundled Claude Code) updates. Null outside the desktop app.
 */
export function desktopRuntimeVersion(env: NodeJS.ProcessEnv = process.env): string | null {
  return env.CLAUDE_CODE_DESKTOP_APP_VERSION?.trim() || null;
}
