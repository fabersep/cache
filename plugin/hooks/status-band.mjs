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
/** At most this many sessions keep their observed usage in memory (FR-05.4); the oldest is dropped first. */
export const MAX_LIVE_SESSIONS = 32;

const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

function parseSemver(value) {
  if (typeof value !== 'string') return null;
  const m = SEMVER_RE.exec(value.trim());
  if (!m) return null;
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]), pre: m[4] ? m[4].split('.') : [] };
}

function isNewerVersion(candidate, current) {
  const a = parseSemver(candidate);
  const b = parseSemver(current);
  if (!a || !b) return false;
  if (a.major !== b.major) return a.major > b.major;
  if (a.minor !== b.minor) return a.minor > b.minor;
  if (a.patch !== b.patch) return a.patch > b.patch;
  if (a.pre.length === 0 && b.pre.length === 0) return false;
  if (a.pre.length === 0) return true;
  if (b.pre.length === 0) return false;
  const len = Math.max(a.pre.length, b.pre.length);
  for (let i = 0; i < len; i++) {
    const ai = a.pre[i];
    const bi = b.pre[i];
    if (ai === undefined) return false;
    if (bi === undefined) return true;
    if (ai === bi) continue;
    const aNum = /^\d+$/.test(ai);
    const bNum = /^\d+$/.test(bi);
    if (aNum && bNum) return Number(ai) > Number(bi);
    if (aNum) return false;
    if (bNum) return true;
    return ai > bi;
  }
  return false;
}

/**
 * Feature 13 FR-07.2 / FR-07.3 / FR-07.5: optional update line for the status band.
 * Reads only stored data; makes no network request. Package update wins when both apply.
 */
export function updateBandLine({ updateCheck = null, cliVersion = null, pluginVersion = null, disabled = false } = {}) {
  if (disabled) return null;
  const latest = updateCheck && typeof updateCheck.latest === 'string' ? updateCheck.latest.trim() : null;
  const cli = typeof cliVersion === 'string' ? cliVersion.trim() : null;
  const plugin = typeof pluginVersion === 'string' ? pluginVersion.trim() : null;
  if (latest && cli && isNewerVersion(latest, cli)) {
    return `faber-cache ${latest} available: run faber-cache update`;
  }
  if (cli && plugin && isNewerVersion(cli, plugin)) {
    return `plugin ${plugin} is older than faber-cache ${cli}: run faber-cache update`;
  }
  return null;
}

function parentDir(filePath) {
  const idx = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'));
  return idx > 0 ? filePath.slice(0, idx) : '.';
}

function pluginManifestPath() {
  try {
    const u = new URL('../.claude-plugin/plugin.json', import.meta.url);
    let p = decodeURIComponent(u.pathname);
    if (/^\/[A-Za-z]:\//.test(p)) p = p.slice(1);
    return p;
  } catch {
    return null;
  }
}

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

/**
 * The context part of the band (FR-05.6): the last request's size as the `Stop` hook recorded it
 * (FR-05.4), never the session's totals. No hand-off point or warning (feature 08 OQ-04). A base with a
 * packet shows none (tasks do not run there); unknown size shows nothing.
 */
export function contextPart({ usage, kind, base }) {
  if (kind === 'base' && base?.packet !== false) return null;
  const size = numOrNull(usage?.lastRequestSize);
  if (size === null || size <= 0) return null;
  return `context ~${formatTokens(size)}`;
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
 * failed). `warning`: signals that are not yet a loss (any other health part). `null`: nothing needs attention. The alarm wins when both apply.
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
  updateLine = null,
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
  const ctxPart = contextPart({ usage, kind, base });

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
  const baseLine = `${expired || needsReport ? `${WARN_MARK} ` : ''}faber-cache ${parts.join(' \u00b7 ')}`;
  const text = updateLine ? `${baseLine}\n${updateLine}` : baseLine;
  const broken = Boolean(base.health && base.health.state === 'broken');
  const tone = expired || broken || keepWarmFailed ? 'alarm' : needsReport ? 'warning' : null;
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
  let parsedBases = null;
  let recordsUnreadable = false;
  try {
    const raw = await $.fs.read(recordsPath);
    parsedBases = JSON.parse(typeof raw === 'string' ? raw : String(raw ?? ''));
    bases = Array.isArray(parsedBases?.bases) ? parsedBases.bases : [];
  } catch {
    recordsUnreadable = true;
  }

  const ctx = await sessionContext($, e);
  const match = recordsUnreadable ? null : findMatchingBase(bases, ctx);

  let updateLine = null;
  if (match) {
    const cacheDir = parentDir(recordsPath);
    let updateDisabled = false;
    try {
      const rawCfg = await $.fs.read(`${cacheDir}/config.json`);
      const cfg = JSON.parse(typeof rawCfg === 'string' ? rawCfg : String(rawCfg ?? ''));
      if (cfg && typeof cfg === 'object' && cfg.updateCheck === false) updateDisabled = true;
    } catch {
      // Missing or unreadable config keeps default (updateCheck enabled).
    }

    if (!updateDisabled) {
      let updateCheck = null;
      try {
        const rawCheck = await $.fs.read(`${cacheDir}/update-check.json`);
        const parsed = JSON.parse(typeof rawCheck === 'string' ? rawCheck : String(rawCheck ?? ''));
        if (parsed && typeof parsed === 'object') updateCheck = parsed;
      } catch {
        updateCheck = null;
      }

      let pluginVersion = typeof options.pluginVersion === 'string' ? options.pluginVersion : null;
      if (!pluginVersion) {
        const manifest = pluginManifestPath();
        if (manifest) {
          try {
            const rawManifest = await $.fs.read(manifest);
            const parsed = JSON.parse(typeof rawManifest === 'string' ? rawManifest : String(rawManifest ?? ''));
            if (parsed && typeof parsed.version === 'string') pluginVersion = parsed.version;
          } catch {
            pluginVersion = null;
          }
        }
      }

      const cliVersion =
        (typeof options.cliVersion === 'string' && options.cliVersion) ||
        (typeof parsedBases?.cliVersion === 'string' && parsedBases.cliVersion) ||
        (typeof updateCheck?.cliVersion === 'string' && updateCheck.cliVersion) ||
        null;

      updateLine = updateBandLine({ updateCheck, cliVersion, pluginVersion, disabled: false });
    }
  }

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
    updateLine,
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
    // FR-05.7: an expired or broken cache draws red, other health signals yellow, else dim.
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
          live[sid] = { first: null, last: null, lastAt: 0 };
          liveOrder.push(sid);
          while (liveOrder.length > MAX_LIVE_SESSIONS) delete live[liveOrder.shift()];
        }
        const entry = live[sid];
        if (!entry.first) entry.first = u;
        entry.last = u;
        entry.lastAt = at;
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
