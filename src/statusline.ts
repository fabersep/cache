/**
 * Terminal status line for `faber-cache open` sessions (feature 08 FR-05.4). Reads Claude Code's
 * `statusLine` input: `context_window.current_usage` is the last request's usage, and its read, write and
 * input together are the session's current context (research gate R-01).
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { capWords, computeHandoffPoint, type HandoffPoint, settingsHandoffPoint } from './handoff-point.js';
import { Usage } from './records.js';

/** Compact token count, as the desktop band prints it: 950, 43.5K, 151K, 1.2M. */
export function formatTokens(n: number): string {
  if (n < 1000) return String(Math.round(n));
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 100_000 ? 1 : 0)}K`.replace('.0K', 'K');
  return `${(n / 1_000_000).toFixed(2)}M`.replace(/\.?0+M$/, 'M');
}

export const TERMINAL_HANDOFF_WARNING = 'same task: /faber-handoff, then /clear and /faber-continue; new task: /clear';

function num(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

export interface StatusLinePromptCache {
  requests: number;
  warm: boolean | null;
  expiresAtMs: number | null;
  ttlMs: number | null;
}

function parseTtlMs(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v) && v > 0) return v * 1000;
  if (typeof v !== 'string') return null;
  const m = /^(\d+(?:\.\d+)?)\s*([smh])$/i.exec(v.trim());
  if (!m) return null;
  const n = Number(m[1]);
  const unit = m[2].toLowerCase();
  return unit === 'h' ? n * 3_600_000 : unit === 'm' ? n * 60_000 : n * 1000;
}

function parseEpochMs(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
    // Claude Code reports `expires_at` in Unix seconds (verified in R-04); accept ms too.
    return v < 1e12 ? v * 1000 : v;
  }
  if (typeof v === 'string' && v.trim()) {
    const t = Date.parse(v);
    return Number.isNaN(t) ? null : t;
  }
  return null;
}

/** Extract Claude Code's `prompt_cache` object from status line stdin, or null when absent (R-04). */
export function statusLinePromptCache(input: unknown): StatusLinePromptCache | null {
  if (!input || typeof input !== 'object') return null;
  const pc = (input as { prompt_cache?: Record<string, unknown> | null }).prompt_cache;
  if (!pc || typeof pc !== 'object') return null;
  const requests = typeof pc.requests === 'number' && Number.isFinite(pc.requests) && pc.requests >= 0 ? pc.requests : 0;
  return {
    requests,
    warm: typeof pc.warm === 'boolean' ? pc.warm : null,
    expiresAtMs: parseEpochMs(pc.expires_at),
    ttlMs: parseTtlMs(pc.ttl),
  };
}

/** Extract `session_id` from status line stdin, or null when absent. */
export function statusLineSessionId(input: unknown): string | null {
  if (!input || typeof input !== 'object') return null;
  const id = (input as { session_id?: unknown }).session_id;
  return typeof id === 'string' && id.trim() ? id.trim() : null;
}

/** Extract last-request `Usage` from `context_window.current_usage`, or null when absent/zero. */
export function statusLineUsage(input: unknown): Usage | null {
  const cw = (input as { context_window?: { current_usage?: Record<string, unknown> | null } } | null)?.context_window;
  const u = cw?.current_usage;
  if (!u || typeof u !== 'object') return null;
  const inputTokens = num(u.input_tokens);
  const cacheWrite = num(u.cache_creation_input_tokens);
  const cacheRead = num(u.cache_read_input_tokens);
  const output = num(u.output_tokens);
  if (inputTokens + cacheWrite + cacheRead <= 0) return null;
  return { input: inputTokens, cacheWrite, cacheRead, output };
}

/** The current context from the status line input, or null when it reports no usage (absent or zero). */
export function statusLineContext(input: unknown): number | null {
  const u = statusLineUsage(input);
  return u ? u.input + u.cacheWrite + u.cacheRead : null;
}

/** The model ID in the status line input (`model.id`, or a plain string), or null. */
export function statusLineModel(input: unknown): string | null {
  const m = (input as { model?: unknown } | null)?.model;
  if (typeof m === 'string' && m.trim()) return m.trim();
  const id = (m as { id?: unknown } | null | undefined)?.id;
  return typeof id === 'string' && id.trim() ? id.trim() : null;
}

/**
 * The request counter state of the input (feature 08 FR-05.5, feature 11 R-04): `pending` when
 * `prompt_cache` is null (a fork before its first message, whose usage repeats the base's), `absent` when
 * the input has no such field, else the counter.
 */
export function statusLineCounter(input: unknown): { kind: 'pending' } | { kind: 'absent' } | { kind: 'count'; requests: number } {
  if (!input || typeof input !== 'object' || !('prompt_cache' in input)) return { kind: 'absent' };
  const pc = statusLinePromptCache(input);
  return pc ? { kind: 'count', requests: pc.requests } : { kind: 'pending' };
}

/** One terminal session's hand-off inputs, kept between status line calls (FR-05.7). */
export interface TerminalSessionState {
  /** `B`: context at the start or last restart. */
  start: number;
  /** Request counter at the start or last restart (counter mode), or null. */
  startCounter: number | null;
  /** Calls since the start whose context changed, the start's call included (no-counter mode). */
  changes: number;
  lastContext: number;
  lastCounter: number | null;
  model: string | null;
  updatedAt: string;
}

/** Session IDs that may name a file (FR-05.7). */
export const SESSION_ID_PATTERN = /^[A-Za-z0-9-]+$/;
/** Terminal session files whose last write is older than this are removed (FR-05.7). */
export const STATUSLINE_MAX_AGE_MS = 7 * 24 * 60 * 60_000;

export function statuslineDir(home: string): string {
  return path.join(home, 'statusline');
}

function nonNegative(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0;
}

/** A parsed session file, or null when it is missing, garbled or not valid (FR-05.7, FR-05.9). */
export function readTerminalSession(file: string): TerminalSessionState | null {
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
  const s = raw as Partial<TerminalSessionState> | null;
  if (!s || typeof s !== 'object') return null;
  if (!nonNegative(s.start) || !nonNegative(s.changes) || !nonNegative(s.lastContext)) return null;
  if (s.startCounter !== null && !nonNegative(s.startCounter)) return null;
  if (s.lastCounter !== null && !nonNegative(s.lastCounter)) return null;
  if (s.model !== null && typeof s.model !== 'string') return null;
  return {
    start: s.start,
    startCounter: s.startCounter ?? null,
    changes: s.changes,
    lastContext: s.lastContext,
    lastCounter: s.lastCounter ?? null,
    model: s.model ?? null,
    updatedAt: typeof s.updatedAt === 'string' ? s.updatedAt : '',
  };
}

/** The session's next state after one call: a context below the start or a counter going down restarts it (FR-05.5). */
export function advanceTerminalSession(
  prev: TerminalSessionState | null,
  call: { context: number; counter: number | null; model: string | null; nowMs: number },
): TerminalSessionState {
  const at = new Date(call.nowMs).toISOString();
  const restart = (): TerminalSessionState => ({
    start: call.context,
    startCounter: call.counter,
    changes: 1,
    lastContext: call.context,
    lastCounter: call.counter,
    model: call.model,
    updatedAt: at,
  });
  if (!prev || call.context < prev.start) return restart();
  if (call.counter !== null && (prev.startCounter === null || (prev.lastCounter !== null && call.counter < prev.lastCounter))) {
    return restart();
  }
  return {
    ...prev,
    changes: call.context !== prev.lastContext ? prev.changes + 1 : prev.changes,
    lastContext: call.context,
    lastCounter: call.counter,
    model: call.model ?? prev.model,
    updatedAt: at,
  };
}

/** `n` of the state (FR-05.5): from the counter when there is one, else from the calls whose context changed. */
export function terminalSessionRequests(state: TerminalSessionState): number {
  if (state.startCounter !== null && state.lastCounter !== null) return state.lastCounter - state.startCounter + 1;
  return state.changes;
}

function writeTerminalSession(file: string, state: TerminalSessionState): void {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state) + '\n');
    fs.renameSync(tmp, file);
  } catch {
    // FR-05.7 edge case: a file that cannot be written leaves this call's own estimate; the line still prints.
  }
}

/** Remove terminal session files whose last write is more than 7 × 24 hours old (FR-05.7); nothing else in the folder. */
export function cleanupTerminalSessions(home: string, nowMs: number): string[] {
  const removed: string[] = [];
  const dir = statuslineDir(home);
  let names: string[];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return removed;
  }
  for (const name of names) {
    if (!name.endsWith('.json') || !SESSION_ID_PATTERN.test(name.slice(0, -'.json'.length))) continue;
    const file = path.join(dir, name);
    try {
      if (nowMs - fs.statSync(file).mtimeMs <= STATUSLINE_MAX_AGE_MS) continue;
      fs.unlinkSync(file);
      removed.push(file);
    } catch {
      // Retried on the next call.
    }
  }
  return removed;
}

/**
 * The hand-off point of this call's terminal session (FR-05.5 to FR-05.9), updating its file. Null while the
 * input has no usage, or before a fork's first message (`prompt_cache` null).
 */
export function terminalHandoffPoint(
  home: string,
  input: unknown,
  opts: { handoffWarnAt: number | null; nowMs: number },
): { context: number; point: HandoffPoint | null } | null {
  const context = statusLineContext(input);
  if (context === null) return null;
  const counter = statusLineCounter(input);
  if (counter.kind === 'pending') return { context, point: null };
  const call = {
    context,
    counter: counter.kind === 'count' ? counter.requests : null,
    model: statusLineModel(input),
    nowMs: opts.nowMs,
  };
  const sid = statusLineSessionId(input);
  const file = sid && SESSION_ID_PATTERN.test(sid) ? path.join(statuslineDir(home), `${sid}.json`) : null;
  const state = advanceTerminalSession(file ? readTerminalSession(file) : null, call);
  if (file) writeTerminalSession(file, state);
  if (opts.handoffWarnAt !== null) return { context, point: settingsHandoffPoint(opts.handoffWarnAt) };
  const point = computeHandoffPoint({
    start: state.start,
    requests: terminalSessionRequests(state),
    current: context,
    model: state.model,
    surface: 'terminal',
  });
  return { context, point };
}

/**
 * One line (FR-05.4, FR-05.8): below the point the context and the point, at or above it the context, the
 * point and the hand-off warning; the context alone with no point; empty without usage.
 */
export function formatHandoffLine(context: number | null, point: HandoffPoint | null): string {
  if (context === null) return '';
  const size = `context ~${formatTokens(context)}`;
  if (!point) return size;
  if (context < point.point) return `${size} of ~${formatTokens(point.point)}${point.estimate ? ' (estimate)' : ''}`;
  const why = point.cap ? ` (${capWords(point.cap)})` : '';
  return `${size}, hand-off point ~${formatTokens(point.point)}${why}: ${TERMINAL_HANDOFF_WARNING}`;
}
