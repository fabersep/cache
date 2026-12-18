/** Terminal bases in `status` and the terminal status band (feature 11 FR-07). */
import { Config } from './config.js';
import { Usage } from './records.js';
import { formatTokens, statusLinePromptCache, statusLineSessionId, statusLineUsage } from './statusline.js';
import {
  isWatcherAlive,
  keepWarmCost,
  lifetimeMs,
  TerminalBase,
  TerminalReadBy,
  TerminalStore,
  TerminalWatcher,
} from './terminal-base.js';
import { readLiveFork, updateLiveFork } from './terminal-live.js';

export interface TerminalWatcherStatus {
  state: TerminalWatcher['state'] | 'stopped (no watcher)';
  until: string;
  pings: number;
  lastPingAt: string | null;
  keepAwake: 'on' | 'off' | 'not available on this system';
  error: string | null;
  pingCost: string;
  rebuildCost: string;
}

export interface TerminalBaseStatus {
  key: string;
  session: string;
  model: string;
  builtAt: string;
  packetHash: string;
  packet: 'current' | 'stale';
  status: TerminalBase['status'];
  cause: string | null;
  lastReadAt: string;
  lastReadBy: TerminalReadBy;
  forks: number;
  pings: number;
  /** One lifetime after the last read, not confirmed; null once past, or when the base is not current. */
  likelyWarmUntil: string | null;
  /** FR-07.3: `unknown` until a fork's first request is reported. */
  health: 'ok' | 'broken' | 'unknown';
  watcher: TerminalWatcherStatus | null;
}

function watcherStatus(w: TerminalWatcher, base: TerminalBase, nowMs: number): TerminalWatcherStatus {
  let state: TerminalWatcherStatus['state'] = w.state;
  if ((w.state === 'running' || w.state === 'lapsed') && !isWatcherAlive(w, nowMs)) state = 'stopped (no watcher)';
  const keepAwake: TerminalWatcherStatus['keepAwake'] =
    w.keepAwakeNote === 'not available on this system' ? 'not available on this system' : w.keepAwake && w.keepAwakeActive && state === 'running' ? 'on' : 'off';
  const cost = keepWarmCost(base, base.model, 0);
  return { state, until: w.until, pings: w.pings, lastPingAt: w.lastPingAt, keepAwake, error: w.error, pingCost: cost.ping, rebuildCost: cost.rebuild };
}

/** Every terminal base of the project that is not replaced, newest first. */
export function terminalStatus(home: string, config: Config, projectDir: string, packetHash: string, nowMs: number): TerminalBaseStatus[] {
  const { bases, watchers } = new TerminalStore(home).forProject(projectDir);
  return bases
    .filter((b) => b.status !== 'replaced')
    .sort((a, b) => Date.parse(b.builtAt) - Date.parse(a.builtAt))
    .map((b) => {
      const until = Date.parse(b.lastReadAt) + lifetimeMs(config, b);
      const w = watchers.find((x) => x.key === b.key);
      return {
        key: b.key,
        session: b.session,
        model: b.model,
        builtAt: b.builtAt,
        packetHash: b.packetHash,
        packet: b.packetHash === packetHash ? 'current' : 'stale',
        status: b.status,
        cause: b.cause,
        lastReadAt: b.lastReadAt,
        lastReadBy: b.lastReadBy,
        forks: b.forks,
        pings: b.pings,
        likelyWarmUntil: b.status === 'current' && nowMs <= until ? new Date(until).toISOString() : null,
        // The first fork carries no check (FR-07.3): ok only once a reference read exists.
        health: b.status === 'broken' ? 'broken' : b.reported && b.refRead !== null ? 'ok' : 'unknown',
        watcher: w ? watcherStatus(w, b, nowMs) : null,
      };
    });
}

function hhmm(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function formatFirstRequest(first: Usage | null): string {
  if (!first) return '1st req: unknown';
  const total = first.input + first.cacheWrite + first.cacheRead;
  if (first.cacheRead === 0 && first.cacheWrite > 0) {
    return `1st req: cold (${formatTokens(first.cacheWrite)} write, 0 read)`;
  }
  const pct = total > 0 ? Math.round((first.cacheRead / total) * 100) : 0;
  return `1st req: ${formatTokens(first.cacheRead)} read (${pct}%), ${formatTokens(first.cacheWrite)} write`;
}

export interface TerminalBandOptions {
  forkId?: string | null;
  input?: unknown;
}

export interface TerminalBandResult {
  line: string;
  /** True once the fork has sent its first message (so `context_window.current_usage` belongs to the fork, not the base). */
  hasFirstMessage: boolean;
}

/**
 * Fork-centric terminal status band (feature 11 FR-07.2, R-04):
 * - Before 1st message: exact base session + waiting for 1st msg + base likely-warm clock time.
 * - After 1st message: 1st-request cache outcome + fork's own cache expiry clock time + optional short alarm tag.
 */
export function renderTerminalBand(
  home: string,
  config: Config,
  key: string,
  nowMs: number,
  opts: TerminalBandOptions = {},
): TerminalBandResult {
  const store = new TerminalStore(home);
  const data = store.load();
  const forkId = opts.forkId ?? null;
  let live = forkId ? readLiveFork(home, forkId) : null;
  const sessionId = statusLineSessionId(opts.input);
  const pc = statusLinePromptCache(opts.input);
  const curUsage = statusLineUsage(opts.input);

  // FR-07.2 / F-13 / F-16: persist session_id on first call and backfill 1st request ONLY at requests===1 (display-only).
  if (live && forkId) {
    const needSession = Boolean(sessionId && !live.sessionId);
    const needFirst = Boolean(!live.first && pc && pc.requests === 1 && curUsage);
    if (needSession || needFirst) {
      live = updateLiveFork(home, forkId, (entry) => {
        if (sessionId && !entry.sessionId) entry.sessionId = sessionId;
        if (!entry.first && pc && pc.requests === 1 && curUsage) {
          entry.first = curUsage;
          entry.firstSource = 'statusline';
          if (!entry.lastRequestAt) entry.lastRequestAt = new Date(nowMs).toISOString();
        }
      }) ?? live;
    }
  }

  // FR-07.2 / F-5: look up exact base via live.baseSession; fall back to key-newest only without a live entry.
  const base = live
    ? data.bases.find((b) => b.session === live.baseSession) ?? null
    : data.bases
        .filter((b) => b.key === key && b.status !== 'replaced')
        .sort((a, b) => Date.parse(b.builtAt) - Date.parse(a.builtAt))[0] ?? null;

  if (!base && !live) return { line: '', hasFirstMessage: false };
  const ttl = lifetimeMs(config, base ?? live!);
  const builtIso = base?.builtAt ?? live!.baseBuiltAt;
  const builtLabel = `fork of base ${hhmm(builtIso)}`;

  // R-04: before 1st message, current_usage echoes the base while prompt_cache is null; detect 1st msg via live.first or prompt_cache.requests >= 1.
  const hasFirstMessage = Boolean(live?.first) || Boolean(pc && pc.requests >= 1);
  if (!hasFirstMessage) {
    const warm = !base
      ? 'base unknown'
      : base.status !== 'current'
        ? `base ${base.status}`
        : nowMs <= Date.parse(base.lastReadAt) + ttl
          ? `base likely warm until ${hhmm(new Date(Date.parse(base.lastReadAt) + ttl).toISOString())}`
          : 'base likely expired';
    return { line: `${builtLabel} · waiting for 1st msg (${warm})`, hasFirstMessage: false };
  }

  const first = live?.first ?? (pc && pc.requests === 1 ? curUsage : null);
  const parts = [builtLabel, formatFirstRequest(first)];

  // Fork's own cache expiry clock time (no remaining minutes per R-04: no idle redraws).
  const expiresAtMs =
    pc?.expiresAtMs ??
    (live?.lastRequestAt ? Date.parse(live.lastRequestAt) + (pc?.ttlMs ?? ttl) : null);
  if (expiresAtMs !== null) {
    const exp = hhmm(new Date(expiresAtMs).toISOString());
    parts.push(nowMs > expiresAtMs ? `cache likely expired at ${exp} (next msg writes fresh)` : `warm until ${exp}`);
  }

  // FR-07.2 / OQ-04: short alarm tag if base broken or watcher in error, with no base times.
  const w = data.watchers[base?.key ?? key];
  if (base?.status === 'broken') parts.push('base broken');
  if (w && w.state === 'error') parts.push('keep-warm error');

  return { line: parts.join(' · '), hasFirstMessage: true };
}

/** The band of a fork of a terminal base (FR-07.2). */
export function terminalBandLine(home: string, config: Config, key: string, nowMs: number, opts?: TerminalBandOptions): string {
  return renderTerminalBand(home, config, key, nowMs, opts).line;
}
