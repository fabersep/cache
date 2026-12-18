/**
 * Optional Claude desktop status band mod (feature 06 FR-05, R-03).
 * Draws above the prompt (`AbovePrompt`) in a base or fork session.
 * Shows only in a recorded base or a known fork. The numbers come from the plugin's `Stop` hook
 * (`faber-cache desktop-hook-stop`), which keeps them in the records, so they survive an app restart;
 * during a turn the band also uses the usage of each main request it observes (`turn.step`), so the
 * fork's start and the context size show as soon as the first request ends, not only at the turn's end.
 * Display-only: changes no prompt, tool, or context; reads only `desktop-bases.json` under the cache
 * home (`FABER_CACHE_HOME`, default `~/.faber/cache`) via the host `$.fs.read` capability and never
 * uses the `statusLine` setting.
 */

export const DEFAULT_LIFETIME_MS = 60 * 60_000;
export const DEFAULT_RECORDS_PATH = '~/.faber/cache/desktop-bases.json';
/**
 * Hand-off point before a session's first `Stop` and for old records (feature 08 FR-05.7). After it, the
 * point the `Stop` hook worked out (`sessionUsage[id].handoff`); `handoffWarnAt` in desktop-plugin.json replaces both.
 */
export const FALLBACK_HANDOFF_POINT = 150_000;
/** A price step caps the point at this share of its prompt size (feature 08 FR-05.6). */
export const PRICE_STEP_SHARE = 0.95;
/** At most this many sessions keep their observed usage in memory (FR-05.4); the oldest is dropped first. */
export const MAX_LIVE_SESSIONS = 32;
export const FORK_HANDOFF_WARNING = 'same task: /faber-handoff, then fork the base and run /faber-continue; new task: fork the base';
export const NO_PACKET_HANDOFF_WARNING =
  "same task: /faber-handoff, then fork the project's morning base and run /faber-continue; new task: fork the morning base";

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

/**
 * The session's usage for the band: the records the `Stop` hook kept, with what the mod observed in
 * this turn on top (FR-05.4). The observed first request fills the start only while the records have
 * none; an observed last request newer than the recorded one gives the context size and its time.
 */
export function mergeLiveUsage(recorded, live) {
  if (!live) return recorded || null;
  const merged = { ...(recorded || {}) };
  if (typeof merged.firstRead !== 'number' && live.first) {
    merged.firstRead = live.first.read;
    merged.firstWrite = live.first.write;
    merged.firstInput = live.first.input;
  }
  const recordedAt = tsOrZero(merged.lastRequestAt);
  if (live.last && live.lastAt > recordedAt) {
    merged.lastRequestSize = live.last.read + live.last.write + live.last.input;
    merged.lastRequestAt = new Date(live.lastAt).toISOString();
  }
  return merged;
}

/**
 * Find the current desktop base this session belongs to, and whether it is the base itself or a
 * known fork. Any other session (a new session without Fork, another project) gets null: the band
 * shows only in sessions this tool started (FR-05.1).
 */
export function findMatchingBase(bases, ctx) {
  if (!Array.isArray(bases) || bases.length === 0) return null;
  const sessionId = ctx?.sessionId || null;
  if (!sessionId) return null;
  const own = [...bases].reverse().find((b) => b.sessionId === sessionId && b.status === 'current');
  if (own) {
    const parent = own.parentId ? bases.find((b) => b.id === own.parentId) || null : null;
    return { base: own, kind: 'base', parent };
  }
  const parent = [...bases]
    .reverse()
    .find((b) => Array.isArray(b.forkSessionIds) && b.forkSessionIds.includes(sessionId) && b.status === 'current');
  if (parent) return { base: parent, kind: 'fork' };
  return null;
}

/** Local HH:MM of a time in ms (records keep UTC; the band shows the developer's local time). */
export function localHHMM(ms) {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** Compact token count: 950, 65.1K, 1.83M. */
export function formatTokens(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '?';
  if (n < 1000) return String(Math.round(n));
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 100_000 ? 1 : 0)}K`.replace('.0K', 'K');
  return `${(n / 1_000_000).toFixed(2)}M`.replace(/\.?0+M$/, 'M');
}

function priceStepFor(model, priceSteps) {
  if (!model || !Array.isArray(priceSteps)) return null;
  const m = String(model).toLowerCase();
  const step = priceSteps.find((p) => Array.isArray(p?.match) && p.match.some((s) => m.includes(String(s))));
  return step && typeof step.above === 'number' && step.above > 0 ? step : null;
}

/**
 * The session's hand-off point (feature 08 FR-05.1, FR-05.7): the developer's `handoffWarnAt`; else the
 * point the `Stop` hook recorded; else 150K, capped by the price step of the observed request's model, or
 * of the base's model when the observed request names none.
 */
export function bandHandoffPoint({ usage, live = null, base = null, priceSteps = null, warnAt = null }) {
  if (typeof warnAt === 'number' && Number.isInteger(warnAt) && warnAt > 0) {
    return { point: warnAt, source: 'settings', estimate: false, cap: null, details: 'set in settings' };
  }
  const rec = usage?.handoff;
  if (rec && typeof rec.point === 'number' && rec.point > 0) {
    const cap = rec.cap && typeof rec.cap.above === 'number' ? rec.cap : null;
    return { point: rec.point, source: rec.source, estimate: rec.estimate === true, cap, details: recordedDetails(rec, cap) };
  }
  const step = priceStepFor(live?.lastModel || base?.model, priceSteps);
  const capAt = step ? Math.round(step.above * PRICE_STEP_SHARE) : null;
  if (capAt !== null && capAt < FALLBACK_HANDOFF_POINT) {
    return { point: capAt, source: 'fallback', estimate: false, cap: step, details: capWords(step) };
  }
  return { point: FALLBACK_HANDOFF_POINT, source: 'fallback', estimate: true, cap: null, details: '' };
}

function capWords(step) {
  return `${step.name} price rises above ${formatTokens(step.above)}`;
}

function recordedDetails(rec, cap) {
  if (rec.source === 'settings') return 'set in settings';
  if (cap) return capWords(cap);
  if (rec.source !== 'computed') return '';
  const parts = [`start ${formatTokens(rec.start)}`, `+${formatTokens(rec.growth)} a request`];
  if (rec.modelLabel) parts.push(rec.modelLabel);
  return parts.join(', ');
}

/**
 * The context part of the band (FR-05.6): the last request's size as the `Stop` hook recorded it
 * (FR-05.4), never the session's totals, with the session's hand-off point (feature 08 FR-05.8); at or
 * above the point, the hand-off warning. A base with a packet shows neither (tasks do not run there);
 * unknown size shows nothing.
 */
export function contextPart({ usage, kind, base, live = null, priceSteps = null, warnAt = null }) {
  if (kind === 'base' && base?.packet !== false) return null;
  const size = numOrNull(usage?.lastRequestSize);
  if (size === null || size <= 0) return null;
  const hp = bandHandoffPoint({ usage, live, base, priceSteps, warnAt });
  const label = `context ~${formatTokens(size)}`;
  const details = hp.details ? ` · ${hp.details}` : '';
  if (size < hp.point) return `${label} of ~${formatTokens(hp.point)}${hp.estimate ? ' (estimate)' : ''}${details}`;
  const warning = kind === 'base' ? NO_PACKET_HANDOFF_WARNING : FORK_HANDOFF_WARNING;
  return `${label}, hand-off point ~${formatTokens(hp.point)}: ${warning}${details}`;
}

/** Warning mark of a band whose cache has likely expired (FR-05.2). */
export const WARN_MARK = '\u26a0';

/** Feature 09 FR-05: the line every health warning ends with. */
export const REPORT_LINE = 'Report it: faber-cache report';
/** A watcher heartbeat older than this means keep-warm should run but does not (feature 06 FR-03, feature 09 FR-04.4). */
export const HEARTBEAT_STALE_MS = 2 * 60_000;

function healthLabel(state) {
  return state === 'likely-dropped' ? 'likely dropped' : String(state);
}

/** A model ID without a context-size suffix. */
function modelFamily(model) {
  return String(model || '').replace(/\[[^\]]*\]$/, '').trim().toLowerCase();
}

/**
 * Feature 09 FR-05.3: the health part of the band. A base shows its state and cause (in place of its
 * likely-warm time); a fork shows a short mark that its base is not ok. A changed packet (FR-04.3) and a
 * keep-warm failure (FR-04.4) join the same part. Returns null when all is ok.
 */
export function healthPart({ base, kind, nowMs = Date.now() }) {
  if (!base) return null;
  const items = [];
  const h = base.health && typeof base.health === 'object' && base.health.state ? base.health : null;
  if (h) items.push(kind === 'base' ? `${healthLabel(h.state)}: ${h.cause}; ${h.advice}` : `base ${healthLabel(h.state)}`);
  if (base.stale === true) items.push(kind === 'base' ? 'stale: packet changed, start a new base' : 'base stale: packet changed, start a new base');
  if (kind === 'base') {
    const kw = base.keepWarm || {};
    const hb = tsOrZero(kw.heartbeatAt);
    if (kw.state === 'running' && hb > 0 && nowMs - hb > HEARTBEAT_STALE_MS) items.push('keep-warm stopped (no watcher)');
  }
  return items.length ? items.join(' \u00b7 ') : null;
}

function keepWarmPart(kw) {
  const pings = typeof kw.pings === 'number' ? kw.pings : 0;
  const pingLabel = `${pings} ping${pings === 1 ? '' : 's'}`;
  if (kw.state === 'error') return `keep-warm stopped with an error`;
  if (kw.state === 'lapsed' || kw.state === 'lapsed-ended') return `keep-warm lapsed (${pingLabel})`;
  if (kw.state === 'stopped') return `keep-warm ended (${pingLabel})`;
  if (kw.enabled && kw.until) {
    const t = Date.parse(kw.until);
    return `keep-warm until ${Number.isNaN(t) ? String(kw.until) : localHHMM(t)} (${pingLabel})`;
  }
  return 'keep-warm off';
}

/**
 * Pure status band formatter (FR-05).
 * - Base: likely-warm end time, keep-warm and pings, forks.
 * - Fork: what its first request read from the base, likely-warm end time;
 *   no pings, since nothing pings a fork.
 * - Neither, or records unreadable: empty (the band shows only in this tool's sessions).
 * The end time is a clock time, not minutes left, so it stays right between redraws; past it the
 * band starts with a warning mark. It never claims a confirmed warm cache (`~` marks the estimate).
 */
export function formatStatusBand(opts) {
  return statusBand(opts).text;
}

/** FR-05.7: the band's draw props for a tone: red for `alarm`, yellow for `warning`, else dim. */
export function bandProps(tone) {
  if (tone === 'alarm') return { color: 'red' };
  if (tone === 'warning') return { color: 'yellow' };
  return { dimColor: true };
}

/**
 * The band's text and its tone (FR-05.7). `alarm`: the next message pays for the cache again or the
 * cache is known broken (likely expired, a `broken` health state on the base or a fork's base, keep-warm
 * failed). `warning`: advice and signals that are not yet a loss (the hand-off warning, any other health
 * part). `null`: nothing needs attention. The alarm wins when both apply.
 */
export function statusBand({
  base,
  kind = 'base',
  parent = null,
  sessionId = null,
  recordsUnreadable = false,
  sessionLastRequestAt = null,
  live = null,
  nowMs = Date.now(),
  lifetimeMs,
  handoffWarnAt = null,
  priceSteps = null,
}) {
  if (recordsUnreadable || !base) return { text: '', tone: null };
  const usage = mergeLiveUsage((sessionId && base.sessionUsage && base.sessionUsage[sessionId]) || null, live);
  const lastObservedMs =
    typeof sessionLastRequestAt === 'number' ? sessionLastRequestAt : tsOrZero(sessionLastRequestAt);
  const ownLastMs = Math.max(tsOrZero(usage?.lastRequestAt), lastObservedMs);

  let latestMs;
  if (kind === 'base') {
    const kw = base.keepWarm || {};
    latestMs = Math.max(
      tsOrZero(base.startedAt),
      tsOrZero(kw.lastPingAt),
      tsOrZero(kw.stoppedAt),
      tsOrZero(base.lastBasePromptAt),
      tsOrZero(base.lastForkStartAt),
      ownLastMs,
    );
  } else {
    latestMs = ownLastMs;
  }
  const saved = base.cacheLifetimeMs;
  const ttl = lifetimeMs ?? (Number.isFinite(saved) && saved > 0 ? saved : DEFAULT_LIFETIME_MS);
  const warmUntilMs = latestMs > 0 ? latestMs + ttl : 0;
  const health = healthPart({ base, kind, nowMs });
  // Feature 09 FR-01.4: a base not ok shows its state in place of its likely-warm time; a fork keeps its own.
  const baseHealthy = !(base.health && base.health.state);
  const expired = warmUntilMs > 0 && nowMs > warmUntilMs && (kind !== 'base' || baseHealthy);
  const timePart =
    warmUntilMs === 0 || (kind === 'base' && !baseHealthy)
      ? null
      : expired
        ? `cache likely expired at ${localHHMM(warmUntilMs)} (the next message writes it again)`
        : `warm until ~${localHHMM(warmUntilMs)}`;
  const keepWarmFailed = kind === 'base' && (base.keepWarm || {}).state === 'error';
  const needsReport = Boolean(health) || keepWarmFailed;
  const ctxPart = contextPart({ usage, kind, base, live, priceSteps, warnAt: handoffWarnAt });

  const parts = [];
  if (kind === 'base') {
    const parentMs = parent ? tsOrZero(parent.startedAt) : 0;
    parts.push(
      parentMs > 0
        ? `base (child of base ${localHHMM(parentMs)})`
        : base.packet === false
          ? 'base (no packet)'
          : 'base',
    );
    // Order (FR-05.3): health, likely expired, context size.
    if (health) parts.push(health);
    if (timePart) parts.push(timePart);
    parts.push(keepWarmPart(base.keepWarm || {}));
    const forks = Array.isArray(base.forkSessionIds) ? base.forkSessionIds.length : 0;
    parts.push(`${forks} fork${forks === 1 ? '' : 's'}`);
    if (ctxPart) parts.push(ctxPart);
  } else {
    parts.push('fork');
    if (health) parts.push(health);
    const firstModel = usage && typeof usage.firstModel === 'string' ? usage.firstModel : null;
    if (firstModel && base.model && base.model !== 'unknown' && modelFamily(firstModel) !== modelFamily(base.model)) {
      parts.push(`on another model (${firstModel}): this fork wrote the base again`);
    }
    parts.push(
      usage && typeof usage.firstRead === 'number'
        ? `start: ${formatTokens(usage.firstRead)} from cache`
        : 'start: not recorded yet',
    );
    if (timePart) parts.push(timePart);
    if (ctxPart) parts.push(ctxPart);
  }
  if (needsReport) parts.push(REPORT_LINE);
  const text = `${expired || needsReport ? `${WARN_MARK} ` : ''}faber-cache ${parts.join(' \u00b7 ')}`;
  const broken = Boolean(base.health && base.health.state === 'broken');
  const handoffWarning = Boolean(ctxPart && ctxPart.includes('/faber-handoff'));
  const tone = expired || broken || keepWarmFailed ? 'alarm' : needsReport || handoffWarning ? 'warning' : null;
  return { text, tone };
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

/** `handoffWarnAt` from `desktop-plugin.json` next to the records when it is a positive whole number, else null (feature 08 FR-05.9). */
export async function readHandoffWarnAt($, recordsPath) {
  try {
    const file = recordsPath.replace(/desktop-bases\.json$/, 'desktop-plugin.json');
    const raw = await $.fs.read(file);
    const v = JSON.parse(typeof raw === 'string' ? raw : String(raw ?? ''))?.handoffWarnAt;
    return typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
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
  return (await renderStatusBandView($, e, options)).text;
}

/** As `renderStatusBand`, with the band's tone (FR-05.7). */
export async function renderStatusBandView($, e, options = {}) {
  const recordsPath = await resolveRecordsPath($, options);
  const nowMs = typeof options.now === 'function' ? options.now() : Date.now();

  const sessionLastRequestAt = options.lastRequestAt ?? e?.lastRequestAt ?? e?.session?.lastRequestAt ?? null;
  const liveBySession = options.live || null;

  let bases = null;
  let priceSteps = null;
  let recordsUnreadable = false;
  try {
    const raw = await $.fs.read(recordsPath);
    const parsed = JSON.parse(typeof raw === 'string' ? raw : String(raw ?? ''));
    bases = Array.isArray(parsed?.bases) ? parsed.bases : [];
    priceSteps = Array.isArray(parsed?.priceSteps) ? parsed.priceSteps : null;
  } catch {
    recordsUnreadable = true;
  }

  const ctx = await sessionContext($, e);
  const match = recordsUnreadable ? null : findMatchingBase(bases, ctx);
  const handoffWarnAt = match ? (options.handoffWarnAt ?? (await readHandoffWarnAt($, recordsPath))) : null;

  return statusBand({
    base: match?.base ?? null,
    kind: match?.kind ?? 'base',
    parent: match?.parent ?? null,
    sessionId: ctx.sessionId,
    recordsUnreadable,
    sessionLastRequestAt,
    live: (liveBySession && ctx.sessionId && liveBySession[ctx.sessionId]) || null,
    nowMs,
    lifetimeMs: options.lifetimeMs,
    handoffWarnAt,
    priceSteps,
  });
}

/**
 * Claude Code mod entry point (FR-05).
 * Display-only: observes each model response's usage (`turn.step`) and draws one line (dim, or colored by FR-05.7) in the
 * `AbovePrompt` band; it changes no prompt, tool, response or context.
 */
export const register = (on, options = {}) => {
  let observedRequestAt = null;
  /** Per session: the first and last main request this mod observed, kept in memory only. */
  const live = {};
  /** Sessions in `live`, oldest first, so the map stays small in a long-running host. */
  const liveOrder = [];

  // FR-05.2 / AC-45: redraw the band once a minute so the warning shows once the end time passes.
  on('session.start', async ($, e, next) => {
    $.clock.every(60_000, () => $.ui.invalidate('ui.render'));
    return next(e);
  });

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e?.props?.hasSurvey) return next(e);
    const { text, tone } = await renderStatusBandView($, e, {
      ...options,
      lastRequestAt: observedRequestAt,
      live,
    });
    if (!text) return next(e);
    const { Text } = $.ui.resolve(e);
    // FR-05.7: an expired or broken cache draws red, advice (hand-off, other health signals) yellow, else dim.
    return globalThis.h(Text, bandProps(tone), text);
  });

  // Observe-only: the response of each model request carries its usage. `turn.step` streams, so the
  // hook is an async generator that forwards every chunk and returns the result unchanged.
  // Only the main conversation's requests count: a subagent's request is not this session's context.
  on('turn.step', async function* ($, e, next) {
    const result = yield* next(e);
    const u = e?.agentId ? null : extractSessionUsage(result);
    if (u) {
      const at = typeof options.now === 'function' ? options.now() : Date.now();
      observedRequestAt = at;
      const { sessionId: sid } = await sessionContext($, e);
      if (sid) {
        if (!live[sid]) {
          live[sid] = { first: null, last: null, lastAt: 0, lastModel: null };
          liveOrder.push(sid);
          while (liveOrder.length > MAX_LIVE_SESSIONS) delete live[liveOrder.shift()];
        }
        const entry = live[sid];
        if (!entry.first) entry.first = u;
        entry.last = u;
        entry.lastAt = at;
        // Feature 08 FR-05.7: the observed request's model, when the response names one, for the price-step cap.
        const model = result?.model ?? result?.message?.model ?? null;
        if (typeof model === 'string' && model) entry.lastModel = model;
      }
      // Redraw now, not on the next minute tick, so the start and context show during the turn.
      try {
        $.ui.invalidate('ui.render');
      } catch {
        // Display only: a host without invalidate redraws on its own schedule.
      }
    }
    return result;
  });
};
