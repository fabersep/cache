import { readDesktopRecords, readRecords } from './records.js';
import { computeStats, StatsRow } from './stats.js';
import { isLiveForkAlive, listActiveLiveForks, LiveCheckFn } from './terminal-live.js';
import { backfillDesktopRecords, computeDesktopRoutes, DesktopRoute, SessionUsageCache } from './desktop-usage.js';
import { loadPriceTable, modelFamilyName, usdPerEquivalentAtList } from './prices.js';
import { scanHygiene } from './hygiene.js';

/**
 * Daily and weekly summary and the anonymous share card (feature 07 FR-01, FR-04, FR-05, FR-06).
 */

export type PeriodKind = 'today' | 'week' | 'since' | 'all';

export interface Period {
  kind: PeriodKind;
  /** Start of the period (local midnight for today and week), or undefined for all time. */
  from?: number;
  to: number;
  /** Number of local calendar days in the period; null for all time. */
  days: number | null;
}

const DAY_MS = 24 * 60 * 60_000;

function localMidnight(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function localDay(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

/** The period for `--today`, `--week` or `--since` (FR-01.1); flags that exclude each other are refused. */
export function resolvePeriod(flags: { today?: boolean; week?: boolean; since?: string }, now = Date.now()): Period {
  const given = [flags.today ? '--today' : null, flags.week ? '--week' : null, flags.since !== undefined ? '--since' : null].filter(
    (x): x is string => x !== null,
  );
  if (given.length > 1) throw new PeriodConflictError(`${given.join(' and ')} exclude each other; give only one`);
  if (flags.today) return { kind: 'today', from: localMidnight(now), to: now, days: 1 };
  if (flags.week) {
    const start = new Date(localMidnight(now));
    start.setDate(start.getDate() - 6);
    return { kind: 'week', from: start.getTime(), to: now, days: 7 };
  }
  if (flags.since !== undefined) {
    const from = Date.parse(flags.since);
    if (Number.isNaN(from)) throw new Error(`--since: not a date: ${flags.since}`);
    const days = Math.max(1, Math.round((localMidnight(now) - localMidnight(from)) / DAY_MS) + 1);
    return { kind: 'since', from, to: now, days };
  }
  return { kind: 'all', to: now, days: null };
}

export class PeriodConflictError extends Error {}

export interface ProjectBlock {
  project: string;
  terminal: StatsRow[];
  desktop: DesktopRoute | null;
}

export interface SummaryTotals {
  desktop: {
    bases: number;
    subBases: number;
    forks: number;
    forksKnown: number;
    pings: number;
    pingsKnown: number;
    meanForkReadShare: number | null;
    keptWarmSessions: number;
    netSaving: number;
    notPaidBack: boolean;
    /** The start saving against fresh sessions over all projects (FR-04.7); the headline desktop saving. */
    start: {
      withBase: number;
      fresh: number;
      saving: number;
      share: number | null;
      notPaidBack: boolean;
      estimated: boolean;
      withBaseUsd: number | null;
      freshUsd: number | null;
      savedUsd: number | null;
    };
  };
  terminal: { runs: number; runsFromBaseOrPacket: number; builds: number; warmups: number; opens: number; activeOpens: number };
  paidEquivalents: number;
  savedEquivalents: number;
  /** saved / (paid + saved): the saving's share of what the period would have cost without this tool. */
  savedShare: number | null;
  notPaidBack: boolean;
  /** True when a packet size used in the saving was estimated from bytes. */
  estimated: boolean;
  /** Dollars at list price for every route (FR-05.4); null when no activity is on a priced model. */
  paidUsd: number | null;
  savedUsd: number | null;
  /** Input-token equivalents on models with no list price (FR-05.3). */
  unpricedEquivalents: number;
  listPriceDate: string;
}

export interface Summary {
  period: { kind: PeriodKind; from: string | null; to: string; days: number | null };
  totals: SummaryTotals;
  projects: ProjectBlock[];
  /** `starts`: bases, stops and forks left out of the start saving (FR-04.8). */
  unknown: { forks: number; pings: number; forkSavings: number; starts: number; total: number };
  activeDays: number;
  models: string[];
  packets: Array<{ tokens: number; estimated: boolean }>;
  empty: boolean;
}

export function computeSummary(
  home: string,
  period: Period,
  opts: { project?: string; env?: NodeJS.ProcessEnv; includeActive?: boolean; checkAlive?: LiveCheckFn } = {},
): Summary {
  backfillDesktopRecords(home);
  const cache = new SessionUsageCache(home, opts.env);
  const range = { from: period.from, to: period.to };
  const terminal = computeStats(home, { project: opts.project, ...range, includeActive: opts.includeActive, checkAlive: opts.checkAlive });
  const byModel = computeStats(home, {
    project: opts.project,
    ...range,
    byModel: true,
    includeActive: opts.includeActive,
    checkAlive: opts.checkAlive,
  });
  const desktop = computeDesktopRoutes(home, { ...range, project: opts.project }, cache);
  cache.save();

  const projects = new Map<string, ProjectBlock>();
  const block = (p: string): ProjectBlock => {
    let b = projects.get(p);
    if (!b) {
      b = { project: p, terminal: [], desktop: null };
      projects.set(p, b);
    }
    return b;
  };
  for (const row of terminal) block(row.project).terminal.push(row);
  for (const d of desktop) block(d.project).desktop = d;

  const sum = <T>(xs: T[], f: (x: T) => number): number => xs.reduce((n, x) => n + f(x), 0);
  const sp = (r: StatsRow) => r.mode === 'system-prompt';
  const knownShares = desktop.filter((d) => d.meanForkReadShare !== null);
  const forksKnown = sum(desktop, (d) => d.forksKnown);
  const meanShare = forksKnown
    ? Math.round((sum(knownShares, (d) => (d.meanForkReadShare ?? 0) * d.forksKnown) / forksKnown) * 1000) / 1000
    : null;
  const desktopNet = sum(desktop, (d) => d.netSaving);
  const desktopActive = desktop.some((d) => d.bases + d.forks + d.pings > 0);
  const terminalSaved = sum(terminal, (r) => (r.savedShare === null ? 0 : r.savedEquivalents));
  const paid = sum(terminal, (r) => r.paidEquivalents) + sum(desktop, (d) => d.paidEquivalents + d.keptWarm.costEquivalents);
  const saved = terminalSaved + desktopNet;

  // List price for every route, so the routes add up (FR-05.4).
  let paidUsd: number | null = null;
  let savedUsd: number | null = null;
  let unpriced = 0;
  for (const r of byModel) {
    const rate = usdPerEquivalentAtList(r.model ?? '');
    if (rate === null) {
      unpriced += r.paidEquivalents;
      continue;
    }
    paidUsd = (paidUsd ?? 0) + r.paidEquivalents * rate;
    savedUsd = (savedUsd ?? 0) + (r.savedShare === null ? 0 : r.savedEquivalents) * rate;
  }
  for (const d of desktop) {
    unpriced += d.unpricedEquivalents;
    if (d.paidUsd !== null) {
      paidUsd = (paidUsd ?? 0) + d.paidUsd;
      // The route's own dollars, net of base and pings (it can be negative before the total is clamped).
      const rate = d.models.map(usdPerEquivalentAtList).find((x) => x !== null) ?? null;
      savedUsd = (savedUsd ?? 0) + (rate === null ? 0 : d.netSaving * rate);
    }
    const kwRate = d.models.map(usdPerEquivalentAtList).find((x) => x !== null) ?? null;
    if (d.keptWarm.costEquivalents) {
      if (kwRate === null) unpriced += d.keptWarm.costEquivalents;
      else paidUsd = (paidUsd ?? 0) + d.keptWarm.costEquivalents * kwRate;
    }
  }
  const notPaidBack = (desktopActive || terminal.some((r) => r.savedShare !== null)) && saved <= 0;
  const r4 = (x: number | null) => (x === null ? null : Math.round(x * 10000) / 10000);
  const sumUsd = (f: (d: DesktopRoute) => number | null): number | null =>
    desktop.reduce<number | null>((n, d) => {
      const v = f(d);
      return v === null ? n : (n ?? 0) + v;
    }, null);
  const startWithBase = sum(desktop, (d) => d.start.withBase);
  const startFresh = sum(desktop, (d) => d.start.fresh);
  const startSaving = startFresh - startWithBase;
  const startActive = desktop.some((d) => d.bases + d.forks + d.pings + d.start.stops > 0);
  const startNotPaidBack = startActive && startSaving <= 0;
  const startWithBaseUsd = sumUsd((d) => d.start.withBaseUsd);
  const startFreshUsd = sumUsd((d) => d.start.freshUsd);

  const totals: SummaryTotals = {
    desktop: {
      bases: sum(desktop, (d) => d.bases),
      subBases: sum(desktop, (d) => d.subBases),
      forks: sum(desktop, (d) => d.forks),
      forksKnown,
      pings: sum(desktop, (d) => d.pings),
      pingsKnown: sum(desktop, (d) => d.pingsKnown),
      meanForkReadShare: meanShare,
      keptWarmSessions: sum(desktop, (d) => d.keptWarm.bases),
      netSaving: desktopNet,
      notPaidBack: desktopActive && desktopNet <= 0,
      start: {
        withBase: startWithBase,
        fresh: startFresh,
        saving: startSaving,
        share: startFresh > 0 ? Math.round((startSaving / startFresh) * 1000) / 1000 : null,
        notPaidBack: startNotPaidBack,
        estimated: desktop.some((d) => d.start.estimated),
        withBaseUsd: r4(startWithBaseUsd),
        freshUsd: r4(startFreshUsd),
        savedUsd:
          startWithBaseUsd === null || startFreshUsd === null ? null : startNotPaidBack ? 0 : r4(startFreshUsd - startWithBaseUsd),
      },
    },
    terminal: {
      runs: sum(terminal, (r) => r.runs),
      runsFromBaseOrPacket: sum(terminal, (r) => (sp(r) ? r.runs : r.runsWithBase)),
      builds: sum(terminal, (r) => r.builds),
      warmups: sum(terminal, (r) => r.warmups),
      opens: sum(terminal, (r) => r.opens ?? 0),
      activeOpens: sum(terminal, (r) => r.activeOpens ?? 0),
    },
    paidEquivalents: Math.round(paid),
    savedEquivalents: Math.round(saved),
    savedShare: saved > 0 && paid + saved > 0 ? Math.round((saved / (paid + saved)) * 1000) / 1000 : null,
    notPaidBack,
    estimated: desktop.some((d) => d.estimated),
    paidUsd: r4(paidUsd),
    savedUsd: savedUsd === null ? null : r4(Math.max(0, savedUsd)),
    unpricedEquivalents: Math.round(unpriced),
    listPriceDate: loadPriceTable().date,
  };

  // Days with activity, and the models seen, over every record in the period.
  const inPeriod = (at: string) => {
    const t = Date.parse(at);
    return !Number.isNaN(t) && (period.from === undefined || t >= period.from) && t <= period.to;
  };
  const mine = (p: string) => !opts.project || p === opts.project;
  const days = new Set<string>();
  const models = new Set<string>();
  for (const r of readRecords(home)) {
    if (!mine(r.project) || !inPeriod(r.at)) continue;
    days.add(localDay(Date.parse(r.at)));
    if (r.model) models.add(r.model);
  }
  for (const r of readDesktopRecords(home)) {
    if (!mine(r.project) || !inPeriod(r.at)) continue;
    days.add(localDay(Date.parse(r.at)));
    if (r.model) models.add(r.model);
  }
  if (opts.includeActive !== false) {
    for (const live of listActiveLiveForks(home, opts.checkAlive ?? isLiveForkAlive)) {
      if (!mine(live.project) || !inPeriod(live.launchAt)) continue;
      days.add(localDay(Date.parse(live.launchAt)));
      if (live.model) models.add(live.model);
    }
  }

  const unknown = {
    forks: sum(desktop, (d) => d.forksUnknown),
    pings: sum(desktop, (d) => d.pingsUnknown + d.keptWarm.pingsUnknown),
    forkSavings: sum(desktop, (d) => d.forksSavingUnknown),
    starts: sum(desktop, (d) => d.start.forksUnknown + d.start.basesUnknown + d.start.stopsUnknown),
    total: 0,
  };
  unknown.total = unknown.forks + unknown.pings + unknown.forkSavings + unknown.starts;

  return {
    period: {
      kind: period.kind,
      from: period.from === undefined ? null : new Date(period.from).toISOString(),
      to: new Date(period.to).toISOString(),
      days: period.days,
    },
    totals,
    projects: [...projects.values()].sort((a, b) => a.project.localeCompare(b.project)),
    unknown,
    activeDays: days.size,
    models: [...models].sort(),
    packets: desktop.flatMap((d) => d.packets),
    empty: projects.size === 0,
  };
}

// ---- Text ----

function plural(n: number, word: string, many = `${word}s`): string {
  return `${n} ${n === 1 ? word : many}`;
}

export function short(n: number): string {
  const a = Math.abs(n);
  return a >= 10_000 ? `${Math.round(n / 1000)}K` : String(Math.round(n));
}

function pct(x: number | null): string {
  return x === null ? 'n/a' : `${Math.round(x * 100)}%`;
}

function money(n: number): string {
  return `$${n.toFixed(Math.abs(n) < 1 ? 4 : 2)}`;
}

function usd(n: number, date: string): string {
  return `${money(n)} at list price (${date})`;
}

/** "$a instead of $b at list price (date)": the starts with the base against fresh sessions. */
function usdPair(withBase: number, fresh: number, date: string): string {
  return `${money(withBase)} instead of ${usd(fresh, date)}`;
}

const LIST_PRICE_NOTE =
  'note: list price is a comparison, not a bill; on a subscription plan the same tokens count against usage limits instead';

function periodTitle(p: Summary['period']): string {
  if (p.kind === 'today') return 'Today';
  if (p.kind === 'week') return 'Last 7 days';
  if (p.kind === 'since') return `Since ${p.from?.slice(0, 10)}`;
  return 'All records';
}

/** The total block (FR-01.2). */
export function formatTotals(s: Summary): string {
  const t = s.totals;
  const d = t.desktop;
  const date = t.listPriceDate;
  const lines = [`${periodTitle(s.period)}, all projects`];
  const sub = d.subBases ? ` (${plural(d.subBases, 'sub-base')})` : '';
  const kept = d.keptWarmSessions ? `; ${plural(d.keptWarmSessions, 'session')} kept warm without a packet` : '';
  lines.push(
    `  desktop:  ${plural(d.bases, 'base')}${sub}, ${plural(d.forks, 'fork')}, ${plural(d.pings, 'ping')}${kept}` +
      (d.forksKnown ? `; ${plural(d.forksKnown, 'fork')} with known usage read on average ${pct(d.meanForkReadShare)} of their start from cache` : ''),
  );
  const openPart = t.terminal.opens
    ? `, ${plural(t.terminal.opens, 'open')}${t.terminal.activeOpens ? ` (${t.terminal.activeOpens} active)` : ''}`
    : '';
  lines.push(
    `  terminal: ${plural(t.terminal.runs, 'terminal run')}, ${t.terminal.runsFromBaseOrPacket} started from a base or packet; ` +
      `${plural(t.terminal.builds, 'base build')}, ${plural(t.terminal.warmups, 'warm-up')}${openPart}`,
  );
  const est = t.estimated ? ' (estimated)' : '';
  const paidUsd = t.paidUsd !== null ? `, ${usd(t.paidUsd, date)}` : '';
  lines.push(`  paid:     ${short(t.paidEquivalents)} input-token equivalents${paidUsd}`);
  const st = d.start;
  const hasStarts = st.withBase > 0 || st.fresh > 0;
  if (hasStarts) {
    // The headline desktop saving: the starts against fresh sessions (FR-01.2, FR-04.7).
    const stEst = st.estimated ? ' (estimated)' : '';
    const dollars =
      st.withBaseUsd !== null && st.freshUsd !== null ? `; ${usdPair(st.withBaseUsd, st.freshUsd, date)}` : '';
    lines.push(
      st.notPaidBack
        ? `  starts:   not paid back yet: the desktop starts cost ${short(st.withBase)} with the base, ${short(st.fresh)} as fresh sessions${dollars}${stEst}`
        : `  starts:   the desktop starts cost ${short(st.withBase)} input-token equivalents with the base instead of ${short(st.fresh)} as fresh sessions, ${pct(st.share)} less${dollars}${stEst}`,
    );
  }
  // "Not paid back yet" applies to the floor only when the start saving is not above zero either (FR-04.9).
  if (t.terminal.opens && t.savedShare === null && !t.notPaidBack) {
    lines.push('  saved:    not measured for interactive opens');
  } else if (t.notPaidBack && !(hasStarts && !st.notPaidBack)) {
    lines.push(`  saved:    not paid back yet${est}`);
  } else if (t.notPaidBack) {
    lines.push(`  saved:    at least 0 input-token equivalents counting only the packet read from cache (a floor)${est}`);
  } else if (t.savedShare === null) {
    lines.push('  saved:    nothing yet (no fork or run started from a base)');
  } else {
    const savedUsd = t.savedUsd !== null ? `, ${usd(t.savedUsd, date)}` : '';
    lines.push(
      `  saved:    at least ${short(t.savedEquivalents)} input-token equivalents${savedUsd} (${pct(t.savedShare)} of what the period would have cost without faber-cache)${est}` +
        (hasStarts ? '; a floor: the desktop route counts only the packet read from cache' : ''),
    );
  }
  if (t.terminal.opens && (t.savedShare !== null || t.notPaidBack)) {
    lines.push('  Savings exclude interactive opens (unmeasured).');
  }
  if (t.unpricedEquivalents > 0) lines.push(`  ${short(t.unpricedEquivalents)} input-token equivalents are on models with no list price: no dollars for them`);
  if (s.unknown.total) {
    const starts = s.unknown.starts ? `, ${s.unknown.starts} desktop starts` : '';
    lines.push(
      `  unknown:  ${plural(s.unknown.forks, 'fork')}, ${plural(s.unknown.pings, 'ping')}, ${s.unknown.forkSavings} fork savings${starts} could not be read; they are left out of every sum and mean`,
    );
  }
  if (t.paidUsd !== null) lines.push(`  ${LIST_PRICE_NOTE}`);
  return lines.join('\n');
}

/** One project's desktop route (FR-01.3, FR-04.5). */
export function formatDesktopRoute(r: DesktopRoute, date = loadPriceTable().date): string {
  const sub = r.subBases ? ` (${plural(r.subBases, 'sub-base')})` : '';
  const known = r.forks ? ` (${r.forksKnown} with known usage)` : '';
  const packets = r.packets.length
    ? `; packet ${r.packets.map((p) => `${short(p.tokens)} tokens${p.estimated ? ' (estimated)' : ''}`).join(', ')}`
    : '';
  const lines = [
    `${r.project}  (claude, desktop route)`,
    `  desktop: ${plural(r.bases, 'base')}${sub}, ${plural(r.forks, 'fork')}${known}, ${plural(r.pings, 'ping')}${packets}`,
  ];
  if (r.meanForkReadShare !== null) lines.push(`  cache:   on average a fork read ${pct(r.meanForkReadShare)} of its start from cache`);
  const est = r.estimated ? ' (estimated)' : '';
  const costs =
    `the forks saved ${short(r.grossSaving)}, loading the packet cost ${short(r.packetLoadCost)}, ` +
    `${plural(r.pingsKnown, 'ping')} cost ${short(r.pingCost)} input-token equivalents`;
  const st = r.start;
  if (r.bases || r.forks || r.pings || st.stops) {
    // The headline: the starts against fresh sessions (FR-04.7), then the packet-only floor (FR-04.9).
    const stEst = st.estimated ? ' (estimated)' : '';
    const stops = st.stops ? `, ${plural(st.stops, 'stop')}` : '';
    const both = `${short(st.withBase)} input-token equivalents with the base, ${short(st.fresh)} as fresh sessions`;
    if (st.notPaidBack) {
      lines.push(`  starts:  not paid back yet: ${plural(r.forks, 'fork')}, ${plural(r.pings, 'ping')}${stops}; ${both}${stEst}`);
    } else {
      const dollars =
        st.withBaseUsd !== null && st.freshUsd !== null && st.savedUsd !== null
          ? `; ${usdPair(st.withBaseUsd, st.freshUsd, date)}, ${money(st.savedUsd)} saved`
          : '';
      lines.push(`  starts:  cost ${both}: ${short(st.saving)} saved, ${pct(st.share)} less${dollars}${stEst}`);
    }
    if (r.notPaidBack && st.notPaidBack) {
      lines.push(`  floor:   not paid back yet: ${plural(r.forks, 'fork')}, ${plural(r.pings, 'ping')}; ${costs}${est}`);
    } else {
      const floor = r.notPaidBack ? 0 : r.netSaving;
      const dollars = r.savedUsd !== null ? `, ${usd(r.savedUsd, date)}` : '';
      lines.push(
        `  floor:   at least ${short(floor)} input-token equivalents${dollars} counting only the packet, net of the base and pings (${costs})${est}`,
      );
    }
  }
  if (st.basesUnknown) lines.push(`  ${plural(st.basesUnknown, 'base')} whose opening cost could not be read: left out of the start saving`);
  if (st.forksUnknown) lines.push(`  ${plural(st.forksUnknown, 'fork')} of a base whose opening cost is unknown: left out of the start saving`);
  if (st.stopsUnknown) {
    lines.push(`  ${plural(st.stopsUnknown, 'keep-warm stop')} could not be matched to the session file: the start saving leaves them out`);
  }
  if (r.pingsUnknown) lines.push(`  ${plural(r.pingsUnknown, 'ping')} could not be matched to the session file: the net saving leaves them out`);
  if (r.forksUnknown) lines.push(`  ${plural(r.forksUnknown, 'fork')} with unknown usage (session file not readable)`);
  if (r.forksSavingUnknown) lines.push(`  ${plural(r.forksSavingUnknown, 'fork')} of a base whose head read is unknown: saving unknown`);
  const kw = r.keptWarm;
  if (kw.bases || kw.forks || kw.pings) {
    lines.push(
      `  kept warm without a packet: ${plural(kw.bases, 'session')}, ${plural(kw.forks, 'fork')}, ${plural(kw.pings, 'ping')}; pings cost ${short(kw.costEquivalents)} input-token equivalents (no packet saving)`,
    );
  }
  return lines.join('\n');
}

// ---- Share card ----

/** Format 2 added the start fields (FR-04.7); format 1 had none. */
export const CARD_VERSION = 2;

/** The card's fields (FR-06.2). Field names and types are fixed within a card version (FR-07.2). */
export interface Card {
  cardVersion: number;
  faberCache: string;
  claudeCode: string | null;
  models: string[];
  periodDays: number;
  activeDays: number;
  projects: number;
  desktopBases: number;
  forks: number;
  pings: number;
  forksKnown: number;
  meanForkReadShare: number | null;
  packetKTokens: { min: number; max: number } | null;
  terminalRuns: number;
  paidKEquivalents: number;
  savedKEquivalents: number;
  savedShare: number | null;
  /** The desktop starts' cost with the base and as fresh sessions, and the start saving's share (FR-06.2, format 2). */
  startWithBaseKEquivalents: number;
  startFreshKEquivalents: number;
  startSavedShare: number | null;
  listPriceUsd: { paid: number; saved: number; startWithBase: number | null; startFresh: number | null; date: string } | null;
}

export class CardRefusedError extends Error {}

export function buildCard(s: Summary, versions: { faberCache: string; claudeCode: string | null }): Card {
  const t = s.totals;
  const k = (n: number) => Math.round(n / 1000);
  const c2 = (n: number) => Math.round(n * 100) / 100;
  const st = t.desktop.start;
  const sizes = s.packets.map((p) => k(p.tokens));
  const mm = versions.claudeCode?.match(/^(\d+)\.(\d+)/);
  return {
    cardVersion: CARD_VERSION,
    faberCache: versions.faberCache,
    claudeCode: mm ? `${mm[1]}.${mm[2]}` : null,
    models: [...new Set(s.models.map(modelFamilyName))].sort(),
    periodDays: s.period.days ?? s.activeDays,
    activeDays: s.activeDays,
    projects: s.projects.length,
    desktopBases: t.desktop.bases,
    forks: t.desktop.forks,
    pings: t.desktop.pings,
    forksKnown: t.desktop.forksKnown,
    meanForkReadShare: t.desktop.meanForkReadShare,
    packetKTokens: sizes.length ? { min: Math.min(...sizes), max: Math.max(...sizes) } : null,
    terminalRuns: t.terminal.runs,
    paidKEquivalents: k(t.paidEquivalents),
    savedKEquivalents: k(Math.max(0, t.savedEquivalents)),
    savedShare: t.savedShare,
    startWithBaseKEquivalents: k(st.withBase),
    startFreshKEquivalents: k(st.fresh),
    startSavedShare: st.share === null ? null : Math.max(0, st.share),
    listPriceUsd:
      t.paidUsd === null
        ? null
        : {
            paid: c2(t.paidUsd),
            saved: c2(t.savedUsd ?? 0),
            startWithBase: st.withBaseUsd === null ? null : c2(st.withBaseUsd),
            startFresh: st.freshUsd === null ? null : c2(st.freshUsd),
            date: t.listPriceDate,
          },
  };
}

export const CARD_SENT_NOTE = 'Nothing was sent. Copy this card and share it anywhere you choose, if you want to.';

/** The card text: a few plain lines, one JSON line, then the note that nothing was sent (FR-06.1, FR-06.5). */
export function formatCard(c: Card, completedOpens = 0): string {
  const packet = c.packetKTokens
    ? c.packetKTokens.min === c.packetKTokens.max
      ? `; packet ~${c.packetKTokens.min}K tokens`
      : `; packet ~${c.packetKTokens.min}K-${c.packetKTokens.max}K tokens`
    : '';
  const opens = completedOpens ? `, ${plural(completedOpens, 'completed interactive open')} (savings not measured)` : '';
  const saved = c.savedShare !== null
    ? `, saved ~${c.savedKEquivalents}K (${Math.round(c.savedShare * 100)}%)`
    : completedOpens ? '' : ', nothing saved yet';
  const price = c.listPriceUsd;
  const savedPrice = price && (c.savedShare !== null || !completedOpens) ? `, $${price.saved.toFixed(2)} saved` : '';
  const dollars = price ? `; $${price.paid.toFixed(2)} paid${savedPrice} at list price (${price.date})` : '';
  const lines = [
    `faber-cache ${c.faberCache} usage card (${plural(c.periodDays, 'day')}, ${c.activeDays} with activity, ${plural(c.projects, 'project')})`,
    `  models: ${c.models.join(', ') || 'none'}; Claude Code ${c.claudeCode ?? 'unknown'}`,
    `  desktop: ${plural(c.desktopBases, 'base')}, ${plural(c.forks, 'fork')} (${c.forksKnown} known, mean ${pct(c.meanForkReadShare)} read from cache), ${plural(c.pings, 'ping')}${packet}`,
    `  terminal and runners: ${plural(c.terminalRuns, 'run')}${opens}`,
    `  paid ~${c.paidKEquivalents}K input-token equivalents${saved}${dollars}`,
  ];
  if (c.startWithBaseKEquivalents || c.startFreshKEquivalents) {
    const p = c.listPriceUsd;
    const startUsd =
      p && p.startWithBase !== null && p.startFresh !== null ? ` ($${p.startWithBase.toFixed(2)} instead of $${p.startFresh.toFixed(2)})` : '';
    lines.splice(
      3,
      0,
      `  desktop starts: ~${c.startWithBaseKEquivalents}K with the base instead of ~${c.startFreshKEquivalents}K as fresh sessions, ${pct(c.startSavedShare)} less${startUsd}`,
    );
  }
  const text = lines.join('\n');
  const json = JSON.stringify(c);
  checkCard(c, text);
  return [text, json, CARD_SENT_NOTE].join('\n');
}

/** The same secret and machine-path rules as the packet scan; a finding refuses the card and names the field (FR-06.4). */
function checkCard(c: Card, text: string): void {
  for (const [field, value] of Object.entries(c)) {
    const found = scanHygiene(typeof value === 'string' ? value : JSON.stringify(value));
    if (found.length) throw new CardRefusedError(`card refused: field "${field}" has a ${found[0].category} finding (${found[0].pattern}); nothing printed`);
  }
  const found = scanHygiene(text);
  if (found.length) throw new CardRefusedError(`card refused: the card text has a ${found[0].category} finding (${found[0].pattern}); nothing printed`);
}
