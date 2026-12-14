import { ChurnWarning, computeAllPacketChurn, LiveOpenRecord, readLiveOpens, readRecords, RunRecord } from './records.js';
import { resolveProject } from './config.js';
import { forkSaving, inputEquivalents, usdPerEquivalent } from './cost.js';

export interface StatsRow {
  project: string;
  profile: string;
  engine: string;
  mode: string;
  runs: number;
  /** Interactive `faber-cache open` sessions (completed + active). */
  opens?: number;
  /** Interactive `faber-cache open` sessions currently running. */
  activeOpens?: number;
  /** Interactive `open` sessions with no first-request usage captured yet. */
  opensWithoutUsage?: number;
  runsWithBase: number;
  meanReadShare: number | null;
  underBar: number;
  builds: number;
  buildCacheWrite: number;
  warmups: number;
  warmupCacheWrite: number;
  /** Stable-part tokens read from cache instead of sent fresh (FR-09.3). */
  savedTokens: number;
  /** What the group cost, in input-token equivalents: builds, warm-ups and runs. */
  paidEquivalents: number;
  /** Conservative saving against sending the context fresh to every run, net of builds and warm-ups. */
  savedEquivalents: number;
  /** savedEquivalents / (paid + saved); null with no fork. */
  savedShare: number | null;
  /** Dollars, priced from the engine's own cost of the runs that resume nothing; null when unknown. */
  paidUsd: number | null;
  savedUsd: number | null;
  /** Raw first-request cache read/write totals for system-prompt runs (never classified as hit or miss). */
  rawCacheRead?: number;
  rawCacheWrite?: number;
  /** Packet churn warning when the project exceeds 5 packet changes in 7 days (feature 05 FR-04.2). */
  churnWarning?: ChurnWarning;
}

function liveToRecord(live: LiveOpenRecord): RunRecord {
  return {
    at: live.lastRequestAt ?? live.startedAt,
    kind: 'open',
    project: live.project,
    profile: live.profile,
    mode: live.mode,
    engine: live.engine,
    engineVersion: live.engineVersion,
    model: live.model,
    tools: 'all',
    key: live.key,
    route: live.route,
    packetHash: live.packetHash,
    fromSession: null,
    session: live.session,
    base: live.route,
    first: live.first,
    total: live.total,
    refPrefix: null,
    readShare: null,
    ownTokens: null,
    cacheMiss: false,
    outcome: 'ok',
  };
}

export function computeStats(home: string, opts: { project?: string; since?: string; now?: number } = {}): StatsRow[] {
  const project = opts.project ? resolveProject(opts.project) : undefined;
  const since = opts.since ? Date.parse(opts.since) : undefined;
  if (opts.since && Number.isNaN(since)) throw new Error(`--since: not a date: ${opts.since}`);
  const churnByProject = new Map<string, ChurnWarning>(
    computeAllPacketChurn(home, opts.now ?? Date.now(), project).map((w) => [w.project, w]),
  );
  const groups = new Map<string, RunRecord[]>();
  const activeCountByGroup = new Map<string, number>();
  const addToGroup = (r: RunRecord, isActive: boolean) => {
    if (project && r.project !== project) return;
    if (since !== undefined && Date.parse(r.at) < since) return;
    const g = [r.project, r.profile, r.engine, r.mode].join('\u0000');
    const list = groups.get(g) ?? [];
    list.push(r);
    groups.set(g, list);
    if (isActive) activeCountByGroup.set(g, (activeCountByGroup.get(g) ?? 0) + 1);
  };
  for (const r of readRecords(home)) addToGroup(r, false);
  for (const live of readLiveOpens(home)) addToGroup(liveToRecord(live), true);
  const rows: StatsRow[] = [];
  for (const [g, list] of groups.entries()) {
    const runs = list.filter((r) => r.kind === 'run');
    const opens = list.filter((r) => r.kind === 'open');
    const activeOpens = activeCountByGroup.get(g) ?? 0;
    const opensWithoutUsage = opens.filter((r) => r.first === null).length;
    const head = list[0];
    const isSystemPrompt = head.mode === 'system-prompt' || head.route === 'system-prompt';
    const spSessions = isSystemPrompt ? [...runs, ...opens] : runs;
    const withBase = isSystemPrompt
      ? []
      : runs.filter((r) => (r.base === 'with-base' || r.base === 'prefix') && r.readShare !== null && r.outcome === 'ok');
    const builds = list.filter((r) => r.kind === 'build' && r.outcome === 'ok');
    const warmups = list.filter((r) => r.kind === 'warmup');
    const paid = list.reduce((n, r) => n + inputEquivalents(r.total), 0);
    const overhead = [...builds, ...warmups].reduce((n, r) => n + inputEquivalents(r.total), 0);
    const forks = isSystemPrompt ? [] : runs.filter((r) => r.base === 'with-base' && r.outcome === 'ok');
    const saved = forks.length ? forks.reduce((n, r) => n + forkSaving(r), 0) - overhead : 0;
    const rate = usdPerEquivalent(list);
    rows.push({
      project: head.project,
      profile: head.profile,
      engine: head.engine,
      mode: head.mode,
      runs: runs.length,
      ...(opens.length > 0 ? { opens: opens.length } : {}),
      ...(activeOpens > 0 ? { activeOpens } : {}),
      ...(opensWithoutUsage > 0 ? { opensWithoutUsage } : {}),
      runsWithBase: withBase.length,
      meanReadShare: withBase.length ? round3(withBase.reduce((n, r) => n + (r.readShare ?? 0), 0) / withBase.length) : null,
      underBar: isSystemPrompt ? 0 : runs.filter((r) => r.cacheMiss).length,
      builds: builds.length,
      buildCacheWrite: builds.reduce((n, r) => n + (r.first?.cacheWrite ?? 0), 0),
      warmups: warmups.length,
      warmupCacheWrite: warmups.reduce((n, r) => n + (r.first?.cacheWrite ?? 0), 0),
      savedTokens: withBase.reduce((n, r) => n + (r.first?.cacheRead ?? 0), 0),
      paidEquivalents: Math.round(paid),
      savedEquivalents: Math.round(saved),
      savedShare: forks.length && paid + saved > 0 ? round3(saved / (paid + saved)) : null,
      paidUsd: rate === null ? null : round4(paid * rate),
      savedUsd: rate === null || !forks.length ? null : round4(saved * rate),
      ...(isSystemPrompt
        ? {
            rawCacheRead: spSessions.reduce((n, r) => n + (r.first?.cacheRead ?? 0), 0),
            rawCacheWrite: spSessions.reduce((n, r) => n + (r.first?.cacheWrite ?? 0), 0),
          }
        : {}),
      ...(churnByProject.has(head.project) ? { churnWarning: churnByProject.get(head.project) } : {}),
    });
  }
  return rows.sort((a, b) => a.project.localeCompare(b.project) || a.profile.localeCompare(b.profile));
}

function round3(x: number): number {
  return Math.round(x * 1000) / 1000;
}

function round4(x: number): number {
  return Math.round(x * 10000) / 10000;
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

function short(n: number): string {
  return n >= 10_000 ? `${Math.round(n / 1000)}K` : String(Math.round(n));
}

function dollars(n: number): string {
  return `$${n.toFixed(Math.abs(n) < 1 ? 4 : 2)}`;
}

/** The plain-language stats block for one project, profile, engine and mode. */
export function formatStatsRow(r: StatsRow): string {
  if (r.mode === 'system-prompt') {
    const paid = r.paidUsd === null ? `${short(r.paidEquivalents)} input-token equivalents` : dollars(r.paidUsd);
    const activePart = r.activeOpens && r.activeOpens > 0 ? ` (${r.activeOpens} active)` : '';
    const runsPart =
      r.opens && r.opens > 0
        ? `${r.runs} headless, ${r.opens} open${activePart}`
        : `${r.runs}`;
    const noUsagePart =
      r.opensWithoutUsage && r.opensWithoutUsage > 0
        ? ` (${r.opensWithoutUsage} without usage yet)`
        : '';
    const lines = [
      `${r.project}  (${r.engine}, system-prompt route, ${r.profile} profile)`,
      `  runs:   ${runsPart}; ${plural(r.warmups, 'warm-up')}`,
      `  cache:  first-request totals ${r.rawCacheRead ?? 0} read, ${r.rawCacheWrite ?? 0} written${noUsagePart}`,
      `  cost:   paid ${paid}`,
    ];
    if (r.churnWarning) lines.push(`  warning: ${r.churnWarning.message}`);
    return lines.join('\n');
  }
  const share = r.meanReadShare === null ? 'n/a' : `${Math.round(r.meanReadShare * 100)}%`;
  const lines = [
    `${r.project}  (${r.engine}, ${r.mode} mode, ${r.profile} profile)`,
    `  runs:   ${r.runs}, ${r.runsWithBase} of them started from the warm base; ${plural(r.builds, 'base build')}, ${plural(r.warmups, 'warm-up')}`,
    `  cache:  on average a run read ${share} of its project context from cache` +
      (r.underBar ? `; ${r.underBar} read less than expected (faber-cache doctor says why)` : ''),
  ];
  const paid = r.paidUsd === null ? `${short(r.paidEquivalents)} input-token equivalents` : dollars(r.paidUsd);
  if (r.savedShare === null) {
    lines.push(`  cost:   paid ${paid}; no run has started from a base yet, so nothing saved`);
  } else if (r.savedEquivalents <= 0) {
    lines.push(`  cost:   paid ${paid}; too few runs per base so far to pay back building it`);
  } else {
    const saved = r.savedUsd === null ? `${short(r.savedEquivalents)} input-token equivalents` : dollars(r.savedUsd);
    lines.push(`  saved:  at least ${saved} (${Math.round(r.savedShare * 100)}%) against sending the context fresh to every run; paid ${paid}`);
  }
  if (r.churnWarning) lines.push(`  warning: ${r.churnWarning.message}`);
  return lines.join('\n');
}
