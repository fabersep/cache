import { ChurnWarning, computeAllPacketChurn, readRecords, RunRecord } from './records.js';
import { resolveProject } from './config.js';
import { forkSaving, inputEquivalents, usdPerEquivalent } from './cost.js';
import { isLiveForkAlive, listActiveLiveForks, LiveCheckFn, LiveTerminalFork } from './terminal-live.js';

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
  /** Terminal base route (feature 11): fork launches, active forks, keep-warm pings and the pings' first-request writes. */
  opens?: number;
  activeOpens?: number;
  pings?: number;
  pingCacheWrite?: number;
  /** Packet churn warning when the project exceeds 5 packet changes in 7 days (feature 05 FR-04.2). */
  churnWarning?: ChurnWarning;
}

export function computeStats(
  home: string,
  opts: {
    project?: string;
    since?: string;
    now?: number;
    from?: number;
    to?: number;
    byModel?: boolean;
    /** Include currently running terminal `open` forks (default true; false for `--card`, feature 07 FR-06.1). */
    includeActive?: boolean;
    checkAlive?: LiveCheckFn;
  } = {},
): Array<StatsRow & { model?: string }> {
  const project = opts.project ? resolveProject(opts.project) : undefined;
  const since = opts.since ? Date.parse(opts.since) : undefined;
  if (opts.since && Number.isNaN(since)) throw new Error(`--since: not a date: ${opts.since}`);
  const churnByProject = new Map<string, ChurnWarning>(
    computeAllPacketChurn(home, opts.now ?? Date.now(), project).map((w) => [w.project, w]),
  );
  const allRecords = readRecords(home);
  const recordedForkIds = new Set<string>();
  for (const r of allRecords) {
    if (r.forkId) recordedForkIds.add(r.forkId);
  }
  const groups = new Map<string, RunRecord[]>();
  for (const r of allRecords) {
    if (project && r.project !== project) continue;
    if (since !== undefined && Date.parse(r.at) < since) continue;
    if (opts.from !== undefined && Date.parse(r.at) < opts.from) continue;
    if (opts.to !== undefined && Date.parse(r.at) > opts.to) continue;
    const g = [r.project, r.profile, r.engine, r.mode, opts.byModel ? r.model : ''].join('\u0000');
    const list = groups.get(g) ?? [];
    list.push(r);
    groups.set(g, list);
  }
  const activeByGroup = new Map<string, LiveTerminalFork[]>();
  if (opts.includeActive !== false) {
    for (const live of listActiveLiveForks(home, opts.checkAlive ?? isLiveForkAlive)) {
      if (recordedForkIds.has(live.forkId)) continue;
      if (project && live.project !== project) continue;
      const ts = Date.parse(live.launchAt);
      if (since !== undefined && ts < since) continue;
      if (opts.from !== undefined && ts < opts.from) continue;
      if (opts.to !== undefined && ts > opts.to) continue;
      const g = [live.project, live.profile, live.engine, 'terminal-base', opts.byModel ? live.model : ''].join('\u0000');
      const list = activeByGroup.get(g) ?? [];
      list.push(live);
      activeByGroup.set(g, list);
      if (!groups.has(g)) groups.set(g, []);
    }
  }
  const rows: Array<StatsRow & { model?: string }> = [];
  for (const [g, list] of groups.entries()) {
    const activeList = activeByGroup.get(g) ?? [];
    const runs = list.filter((r) => r.kind === 'run');
    const head = list[0];
    const meta = head
      ? { project: head.project, profile: head.profile, engine: head.engine, mode: head.mode, model: head.model, route: head.route }
      : {
          project: activeList[0].project,
          profile: activeList[0].profile,
          engine: activeList[0].engine,
          mode: 'terminal-base',
          model: activeList[0].model,
          route: 'terminal-base',
        };
    const isSystemPrompt = meta.mode === 'system-prompt' || meta.route === 'system-prompt';
    const withBase = isSystemPrompt
      ? []
      : runs.filter((r) => (r.base === 'with-base' || r.base === 'prefix') && r.readShare !== null && r.outcome === 'ok');
    const builds = list.filter((r) => r.kind === 'build' && r.outcome === 'ok');
    const warmups = list.filter((r) => r.kind === 'warmup');
    // Feature 07 FR-01.2: an open record's total is the whole interactive session, never cache overhead, in every mode.
    const paidList =
      meta.mode === 'terminal-base'
        ? list.filter((r) => r.kind === 'build' || r.kind === 'warmup' || r.kind === 'ping')
        : list.filter((r) => r.kind !== 'open');
    const paid = paidList.reduce((n, r) => n + inputEquivalents(r.total), 0);
    const overhead = [...builds, ...warmups].reduce((n, r) => n + inputEquivalents(r.total), 0);
    const forks = isSystemPrompt ? [] : runs.filter((r) => r.base === 'with-base' && r.outcome === 'ok');
    const saved = forks.length ? forks.reduce((n, r) => n + forkSaving(r), 0) - overhead : 0;
    const rate = usdPerEquivalent(paidList);
    const spOpens = isSystemPrompt ? list.filter((r) => r.kind === 'open' && r.outcome !== 'error') : [];
    const closedTerminalOpens = meta.mode === 'terminal-base' ? list.filter((r) => r.kind === 'open' && r.outcome !== 'error').length : 0;
    rows.push({
      ...(opts.byModel ? { model: meta.model } : {}),
      project: meta.project,
      profile: meta.profile,
      engine: meta.engine,
      mode: meta.mode,
      runs: runs.length,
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
            ...(spOpens.length > 0 ? { opens: spOpens.length } : {}),
            rawCacheRead: [...runs, ...spOpens].reduce((n, r) => n + (r.first?.cacheRead ?? 0), 0),
            rawCacheWrite: [...runs, ...spOpens].reduce((n, r) => n + (r.first?.cacheWrite ?? 0), 0),
          }
        : {}),
      ...(meta.mode === 'terminal-base'
        ? {
            opens: closedTerminalOpens + activeList.length,
            activeOpens: activeList.length,
            pings: list.filter((r) => r.kind === 'ping' && r.outcome === 'ok').length,
            pingCacheWrite: list.filter((r) => r.kind === 'ping').reduce((n, r) => n + (r.first?.cacheWrite ?? 0), 0),
          }
        : {}),
      ...(churnByProject.has(meta.project) ? { churnWarning: churnByProject.get(meta.project) } : {}),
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
  if (r.mode === 'terminal-base') {
    const paid = r.paidUsd === null ? `${short(r.paidEquivalents)} input-token equivalents` : dollars(r.paidUsd);
    const active = r.activeOpens ? ` (${r.activeOpens} active)` : '';
    const lines = [
      `${r.project}  (${r.engine}, terminal base route, ${r.profile} profile)`,
      `  opens:  ${r.opens ?? 0} forks${active} of ${plural(r.builds, 'base build')}; ${plural(r.pings ?? 0, 'keep-warm ping')} wrote ${r.pingCacheWrite ?? 0} tokens`,
      `  cost:   paid ${paid} for builds, warm-ups and pings`,
    ];
    if (r.opens) lines.push('  Savings for interactive opens are not measured.');
    if (r.churnWarning) lines.push(`  warning: ${r.churnWarning.message}`);
    return lines.join('\n');
  }
  if (r.mode === 'system-prompt') {
    const paid = r.paidUsd === null ? `${short(r.paidEquivalents)} input-token equivalents` : dollars(r.paidUsd);
    const openPart = r.opens ? `, ${plural(r.opens, 'open')}` : '';
    const lines = [
      `${r.project}  (${r.engine}, system-prompt route, ${r.profile} profile)`,
      `  runs:   ${r.runs}${openPart}; ${plural(r.warmups, 'warm-up')}`,
      `  cache:  first-request totals ${r.rawCacheRead ?? 0} read, ${r.rawCacheWrite ?? 0} written`,
      `  cost:   paid ${paid}`,
    ];
    if (r.opens) lines.push('  Savings for interactive opens are not measured.');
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
