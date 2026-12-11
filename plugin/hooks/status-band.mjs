/**
 * Optional Claude desktop status band mod (feature 06 FR-05, R-03).
 * Draws above the prompt (`AbovePrompt`) in a base or fork session.
 * Display-only: changes no prompt, tool, or context; reads only `desktop-bases.json` under the cache
 * home (`FABER_CACHE_HOME`, default `~/.faber/cache`) via the host `$.fs.read` capability and never
 * uses the `statusLine` setting.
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
    tsOrZero(base.lastForkStartAt),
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
    // Records keep UTC ISO times; the band shows the developer's local time.
    const d = new Date(kw.until);
    const hhmm = Number.isNaN(d.getTime())
      ? String(kw.until)
      : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    parts.push(`keep-warm until ${hhmm}`);
  }

  if (usagePart) parts.push(usagePart);

  return `faber-cache: ${parts.join(' | ')}`;
}

/**
 * The absolute records path: `$.fs.read` takes a path relative to the working directory or absolute,
 * and does not expand `~`, so the cache home comes from `FABER_CACHE_HOME` or `HOME`.
 */
export async function resolveRecordsPath($, options = {}) {
  let home = null;
  let cacheHome = null;
  try {
    home = (await $.env.get('HOME')) || null;
  } catch {
    home = null;
  }
  const expand = (p) => (p.startsWith('~/') && home ? `${home}/${p.slice(2)}` : p);
  if (options.recordsPath) return expand(options.recordsPath);
  try {
    cacheHome = (await $.env.get('FABER_CACHE_HOME')) || null;
  } catch {
    cacheHome = null;
  }
  if (cacheHome) return `${expand(cacheHome).replace(/\/+$/, '')}/desktop-bases.json`;
  return expand(DEFAULT_RECORDS_PATH);
}

/** This session's ID and folder from the host (`$.session`), else from the event. */
async function sessionContext($, e) {
  let sessionId = null;
  let project = null;
  try {
    sessionId = (await $.session.id()) || null;
  } catch {
    sessionId = null;
  }
  try {
    project = (await $.session.cwd()) || null;
  } catch {
    project = null;
  }
  return {
    sessionId: sessionId ?? e?.sessionId ?? e?.session_id ?? null,
    project: project ?? e?.cwd ?? e?.project ?? null,
  };
}

/** Read desktop-bases.json through the mod host's `$.fs.read` and format the AbovePrompt band. */
export async function renderStatusBand($, e, options = {}) {
  const recordsPath = await resolveRecordsPath($, options);
  const nowMs = typeof options.now === 'function' ? options.now() : Date.now();
  const lifetimeMs = options.lifetimeMs || DEFAULT_LIFETIME_MS;

  const sessionUsage = options.lastUsage || extractSessionUsage(e) || null;
  const sessionLastRequestAt = options.lastRequestAt ?? e?.lastRequestAt ?? e?.session?.lastRequestAt ?? null;

  let bases = null;
  let recordsUnreadable = false;
  try {
    const raw = await $.fs.read(recordsPath);
    const parsed = JSON.parse(typeof raw === 'string' ? raw : String(raw ?? ''));
    bases = Array.isArray(parsed?.bases) ? parsed.bases : [];
  } catch {
    recordsUnreadable = true;
  }

  const base = recordsUnreadable ? null : findMatchingBase(bases, await sessionContext($, e));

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
 * Display-only: observes each model response's usage (`turn.step`) and draws one dim line in the
 * `AbovePrompt` band; it changes no prompt, tool, response or context.
 */
export const register = (on, options = {}) => {
  let observedUsage = null;
  let observedRequestAt = null;

  // FR-05.2 / AC-45: redraw the band once a minute so the minutes left stay current.
  on('session.start', async ($, e, next) => {
    $.clock.every(60_000, () => $.ui.invalidate('ui.render'));
    return next(e);
  });

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e?.props?.hasSurvey) return next(e);
    const text = await renderStatusBand($, e, {
      ...options,
      lastUsage: observedUsage,
      lastRequestAt: observedRequestAt,
    });
    if (!text) return next(e);
    const { Text } = $.ui.resolve(e);
    return globalThis.h(Text, { dimColor: true }, text);
  });

  // Observe-only: the response of each model request carries its usage. `turn.step` streams, so the
  // hook is an async generator that forwards every chunk and returns the result unchanged.
  on('turn.step', async function* (_$, e, next) {
    const result = yield* next(e);
    const u = extractSessionUsage(result);
    if (u) {
      observedUsage = u;
      observedRequestAt = typeof options.now === 'function' ? options.now() : Date.now();
    }
    return result;
  });
};
