/**
 * Terminal status line for `faber-cache open` sessions (feature 08 FR-05.4). Reads Claude Code's
 * `statusLine` input: `context_window.current_usage` is the last request's usage, and its read, write and
 * input together are the session's current context (research gate R-01). It shows the context size only:
 * the hand-off point and its warning were removed (feature 08 OQ-04).
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { Usage } from './records.js';

/** Compact token count, as the desktop band prints it: 950, 43.5K, 151K, 1.2M. */
export function formatTokens(n: number): string {
  if (n < 1000) return String(Math.round(n));
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 100_000 ? 1 : 0)}K`.replace('.0K', 'K');
  return `${(n / 1_000_000).toFixed(2)}M`.replace(/\.?0+M$/, 'M');
}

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

/** Session file names left by earlier versions (feature 08 FR-05.7). */
export const SESSION_ID_PATTERN = /^[A-Za-z0-9-]+$/;
/** Terminal session files left by earlier versions are removed once their last write is older than this (FR-05.7). */
export const STATUSLINE_MAX_AGE_MS = 7 * 24 * 60 * 60_000;

export function statuslineDir(home: string): string {
  return path.join(home, 'statusline');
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

/** One line (FR-05.4): the context size, or empty when the input reports no usage. */
export function formatContextLine(context: number | null): string {
  return context === null ? '' : `context ~${formatTokens(context)}`;
}
