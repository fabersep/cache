import { readRecords, RunRecord } from './records.js';
import { resolveProject } from './config.js';

export interface StatsRow {
  project: string;
  profile: string;
  engine: string;
  mode: string;
  runs: number;
  runsWithBase: number;
  meanReadShare: number | null;
  underBar: number;
  builds: number;
  buildCacheWrite: number;
  warmups: number;
  warmupCacheWrite: number;
  /** Stable-part tokens read from cache instead of sent fresh (FR-09.3). */
  savedTokens: number;
}

export function computeStats(home: string, opts: { project?: string; since?: string } = {}): StatsRow[] {
  const project = opts.project ? resolveProject(opts.project) : undefined;
  const since = opts.since ? Date.parse(opts.since) : undefined;
  if (opts.since && Number.isNaN(since)) throw new Error(`--since: not a date: ${opts.since}`);
  const groups = new Map<string, RunRecord[]>();
  for (const r of readRecords(home)) {
    if (project && r.project !== project) continue;
    if (since !== undefined && Date.parse(r.at) < since) continue;
    const g = [r.project, r.profile, r.engine, r.mode].join('\u0000');
    const list = groups.get(g) ?? [];
    list.push(r);
    groups.set(g, list);
  }
  const rows: StatsRow[] = [];
  for (const list of groups.values()) {
    const runs = list.filter((r) => r.kind === 'run');
    const withBase = runs.filter((r) => (r.base === 'with-base' || r.base === 'prefix') && r.readShare !== null && r.outcome === 'ok');
    const builds = list.filter((r) => r.kind === 'build' && r.outcome === 'ok');
    const warmups = list.filter((r) => r.kind === 'warmup');
    const head = list[0];
    rows.push({
      project: head.project,
      profile: head.profile,
      engine: head.engine,
      mode: head.mode,
      runs: runs.length,
      runsWithBase: withBase.length,
      meanReadShare: withBase.length ? round3(withBase.reduce((n, r) => n + (r.readShare ?? 0), 0) / withBase.length) : null,
      underBar: runs.filter((r) => r.cacheMiss).length,
      builds: builds.length,
      buildCacheWrite: builds.reduce((n, r) => n + (r.first?.cacheWrite ?? 0), 0),
      warmups: warmups.length,
      warmupCacheWrite: warmups.reduce((n, r) => n + (r.first?.cacheWrite ?? 0), 0),
      savedTokens: withBase.reduce((n, r) => n + (r.first?.cacheRead ?? 0), 0),
    });
  }
  return rows.sort((a, b) => a.project.localeCompare(b.project) || a.profile.localeCompare(b.profile));
}

function round3(x: number): number {
  return Math.round(x * 1000) / 1000;
}
