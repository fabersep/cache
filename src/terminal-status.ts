/** Terminal bases in `status` and the terminal status band (feature 11 FR-07). */
import { Config } from './config.js';
import {
  isWatcherAlive,
  keepWarmCost,
  lifetimeMs,
  TerminalBase,
  TerminalReadBy,
  TerminalStore,
  TerminalWatcher,
} from './terminal-base.js';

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
      const until = Date.parse(b.lastReadAt) + lifetimeMs(config);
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

/** The band of a fork of a terminal base (FR-07.2): the base, its likely-warm time and the watcher. */
export function terminalBandLine(home: string, config: Config, key: string, nowMs: number): string {
  const store = new TerminalStore(home);
  const data = store.load();
  const base = data.bases
    .filter((b) => b.key === key && b.status !== 'replaced')
    .sort((a, b) => Date.parse(b.builtAt) - Date.parse(a.builtAt))[0];
  if (!base) return '';
  const until = Date.parse(base.lastReadAt) + lifetimeMs(config);
  const warm = base.status !== 'current' ? base.status : nowMs <= until ? `likely warm until ${hhmm(new Date(until).toISOString())}` : 'likely expired';
  const parts = [`fork of terminal base ${hhmm(base.builtAt)}`, warm];
  const w = data.watchers[key];
  if (w && isWatcherAlive(w, nowMs)) parts.push(`keep-warm until ${hhmm(w.until)}, ${w.pings} ping${w.pings === 1 ? '' : 's'}`);
  return parts.join(' · ');
}
