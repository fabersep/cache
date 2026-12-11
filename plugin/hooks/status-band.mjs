/**
 * Optional Claude desktop status band mod (feature 06 FR-05, R-03).
 * Draws above the prompt (`AbovePrompt`) in a base or fork session.
 * Display-only: changes no prompt, tool, or context; reads only `~/.faber/cache/desktop-bases.json`
 * via the host `$.fs.read` capability and never uses the `statusLine` setting.
 */

export const DEFAULT_LIFETIME_MS = 60 * 60_000;
export const DEFAULT_RECORDS_PATH = '~/.faber/cache/desktop-bases.json';

function tsOrZero(iso) {
  if (!iso || typeof iso !== 'string') return 0;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? 0 : t;
}

function numOrNull(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

/** Extract reported last-request usage from a documented mod event, or null when absent. */
export function extractSessionUsage(event) {
  const u = event?.lastUsage ?? event?.usage ?? event?.session?.lastUsage ?? null;
  if (!u || typeof u !== 'object') return null;
  const cacheRead = numOrNull(u.cacheRead ?? u.cache_read_input_tokens ?? u.cache_read_tokens);
  const cacheWrite = numOrNull(u.cacheWrite ?? u.cache_creation_input_tokens ?? u.cache_creation_tokens);
  const input = numOrNull(u.input ?? u.input_tokens) ?? 0;
  if (cacheRead === null && cacheWrite === null) return null;
  const read = cacheRead ?? 0;
  const write = cacheWrite ?? 0;
  const total = read + write + input;
  const readSharePct = total > 0 ? Math.round((read / total) * 100) : null;
  return { read, write, input, readSharePct };
}

/** Find the current desktop base matching this session (either the base itself, a known fork, or project). */
export function findMatchingBase(bases, ctx) {
  if (!Array.isArray(bases) || bases.length === 0) return null;
  const sessionId = ctx?.sessionId || null;
  const project = ctx?.project || null;

  if (sessionId) {
    const own = [...bases].reverse().find((b) => b.sessionId === sessionId && b.status === 'current');
    if (own) return own;
    const forkParent = [...bases]
      .reverse()
      .find((b) => Array.isArray(b.forkSessionIds) && b.forkSessionIds.includes(sessionId) && b.status === 'current');
    if (forkParent) return forkParent;
  }
  if (project) {
    const byProject = [...bases].reverse().find((b) => b.project === project && b.status === 'current');
    if (byProject) return byProject;
  }
  return null;
}

/**
 * Pure status band formatter (FR-05.1, FR-05.2, FR-05.3).
 * Never claims a confirmed warm base; omits usage share when not reported;
 * when records are unreadable, shows only session-reported numbers (AC-42).
 */
export function formatStatusBand({
  base,
  recordsUnreadable = false,
  sessionLastRequestAt = null,
  sessionUsage = null,
  nowMs = Date.now(),
  lifetimeMs = DEFAULT_LIFETIME_MS,
}) {
  const usagePart = sessionUsage
    ? `last request: ${sessionUsage.read} read, ${sessionUsage.write} written${
        sessionUsage.readSharePct !== null ? ` (${sessionUsage.readSharePct}% read share)` : ''
      }`
    : null;

  // AC-42 / FR-05.3: records cannot be read -> say so and show only what the session reports.
  if (recordsUnreadable) {
    return usagePart
      ? `faber-cache: records not available | ${usagePart}`
      : 'faber-cache: records not available';
  }

  if (!base) {
    return usagePart ? `faber-cache: no desktop base | ${usagePart}` : '';
  }

  const kw = base.keepWarm || {};
  const lastBaseActivityMs = Math.max(
    tsOrZero(base.startedAt),
    tsOrZero(kw.lastPingAt),
    tsOrZero(kw.stoppedAt),
    tsOrZero(base.lastBasePromptAt),
    tsOrZero(base.lastForkPromptAt),
  );
  const lastSessionReqMs =
    typeof sessionLastRequestAt === 'number' ? sessionLastRequestAt : tsOrZero(sessionLastRequestAt);
  const latestMs = Math.max(lastBaseActivityMs, lastSessionReqMs);
  const warmUntilMs = latestMs > 0 ? latestMs + lifetimeMs : 0;

  const parts = [];
  if (warmUntilMs > 0 && nowMs <= warmUntilMs) {
    const remMin = Math.max(0, Math.ceil((warmUntilMs - nowMs) / 60_000));
    parts.push(`likely warm (${remMin}m left, not confirmed)`);
  } else {
    parts.push('unknown');
  }

  const pings = typeof kw.pings === 'number' ? kw.pings : 0;
  parts.push(`pings: ${pings}`);

  if (kw.enabled && kw.until) {
    const hhmm = typeof kw.until === 'string' && kw.until.length >= 16 ? kw.until.slice(11, 16) : String(kw.until);
    parts.push(`keep-warm until ${hhmm}`);
  }

  if (usagePart) parts.push(usagePart);

  return `faber-cache: ${parts.join(' | ')}`;
}

/** Read desktop-bases.json through the mod host's `$.fs.read` and format the AbovePrompt band. */
export async function renderStatusBand($, e, options = {}) {
  const recordsPath = options.recordsPath || DEFAULT_RECORDS_PATH;
  const nowMs = typeof options.now === 'function' ? options.now() : Date.now();
  const lifetimeMs = options.lifetimeMs || DEFAULT_LIFETIME_MS;

  const sessionUsage = extractSessionUsage(e) || options.lastUsage || null;
  const sessionLastRequestAt = e?.lastRequestAt ?? e?.session?.lastRequestAt ?? options.lastRequestAt ?? null;

  let bases = null;
  let recordsUnreadable = false;
  try {
    const raw = await $.fs.read(recordsPath);
    const parsed = JSON.parse(typeof raw === 'string' ? raw : String(raw ?? ''));
    bases = Array.isArray(parsed?.bases) ? parsed.bases : [];
  } catch {
    recordsUnreadable = true;
  }

  const base = recordsUnreadable
    ? null
    : findMatchingBase(bases, {
        sessionId: e?.sessionId ?? e?.session_id ?? e?.session?.id ?? null,
        project: e?.cwd ?? e?.project ?? null,
      });

  return formatStatusBand({
    base,
    recordsUnreadable,
    sessionLastRequestAt,
    sessionUsage,
    nowMs,
    lifetimeMs,
  });
}

/**
 * Claude Code mod entry point (FR-05).
 * Display-only: observes usage if reported and draws `AbovePrompt` without altering prompts, tools, or context.
 */
export const register = (on, options = {}) => {
  let observedUsage = null;
  let observedRequestAt = null;

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const prev = typeof next === 'function' ? await next(e) : undefined;
    const text = await renderStatusBand($, e, {
      ...options,
      lastUsage: observedUsage,
      lastRequestAt: observedRequestAt,
    });
    if (!text) return prev;
    if (prev && typeof prev === 'object' && Array.isArray(prev.children)) {
      return { ...prev, children: [...prev.children, { type: 'text', text }] };
    }
    return { text };
  });

  // Observe-only hook for session-reported usage when available; never modifies the event.
  on('api.response', async (_$, e, next) => {
    const u = extractSessionUsage(e);
    if (u) {
      observedUsage = u;
      observedRequestAt = typeof options.now === 'function' ? options.now() : Date.now();
    }
    return typeof next === 'function' ? await next(e) : undefined;
  });
};
