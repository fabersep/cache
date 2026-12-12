/**
 * Terminal status line for `faber-cache open` sessions (feature 08 FR-05.4). Reads Claude Code's
 * `statusLine` input: `context_window.current_usage` is the last request's usage, and its read, write and
 * input together are the session's current context (research gate R-01).
 */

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

/** The current context from the status line input, or null when it reports no usage (absent or zero). */
export function statusLineContext(input: unknown): number | null {
  const cw = (input as { context_window?: { current_usage?: Record<string, unknown> | null } } | null)?.context_window;
  const u = cw?.current_usage;
  if (!u || typeof u !== 'object') return null;
  const total = num(u.input_tokens) + num(u.cache_creation_input_tokens) + num(u.cache_read_input_tokens);
  return total > 0 ? total : null;
}

/** One line: the context size, and at or above the threshold the hand-off warning; empty without usage. */
export function formatStatusLine(input: unknown, warnAt: number): string {
  const context = statusLineContext(input);
  if (context === null) return '';
  const size = `context ~${formatTokens(context)}`;
  return context >= warnAt ? `${size} · ${TERMINAL_HANDOFF_WARNING}` : size;
}
