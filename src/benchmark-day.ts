import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  BASE_READ_BAR,
  BenchRequest,
  forkStart,
  ForkStart,
  forkSteps,
  handoffEstimate,
  HandoffEstimate,
  OPUS_LIST,
  requestCost,
  requestSize,
  simulateLongSession,
  StartSummary,
  StreamStep,
  summarizeStarts,
  paybackFork,
  toUsd,
  freshStartCost,
} from './benchmark.js';
import { DESKTOP_SHARED_HEAD_TOKENS, DesktopBaseRegistry, findSessionTranscript, sessionSizeFields } from './desktop-base.js';
import { PriceRatios } from './prices.js';
import { DesktopRecord, readDesktopRecords, readRecords, RunRecord, Usage } from './records.js';
import { sessionFolder } from './engines/claude.js';
import { TERMINAL_ROUTE } from './terminal-base.js';
import { getPackageVersion } from './version.js';
import { gitMainCheckoutRoot } from './config.js';
import { listLiveForks, recoveredOpenRecord } from './terminal-live.js';
import { handoffSecrets, handoffSection, HandoffSection } from './benchmark-handoff.js';

/**
 * The day report of the savings benchmark (feature 12 FR-01, FR-02, FR-03, FR-07): reads what
 * `faber-cache` recorded for one project on one day and the token counts in Claude Code's own session
 * files, and prices every fork's start and the whole day against a fresh start and one long session.
 * Sessions appear only as neutral labels; no path, project name, session ID or message text leaves here.
 */

export type Surface = 'terminal' | 'desktop';

/** A session's own requests in a Claude Code session file: token counts, time, model and version only. */
export function parseBenchRequests(text: string, sessionId: string): BenchRequest[] {
  const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  const byId = new Map<string, BenchRequest>();
  let anon = 0;
  let compacted = false;
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let e: Record<string, unknown>;
    try {
      e = JSON.parse(line) as Record<string, unknown>;
    } catch {
      continue;
    }
    if (e.sessionId !== sessionId) continue;
    if (e.type === 'system' && e.subtype === 'compact_boundary') {
      compacted = true;
      continue;
    }
    if (e.type !== 'assistant') continue;
    const msg = e.message as Record<string, unknown> | undefined;
    const u = msg?.usage as Record<string, unknown> | undefined;
    if (!u || typeof u !== 'object') continue;
    if (msg?.model === '<synthetic>') continue;
    const id = typeof msg?.id === 'string' ? msg.id : `anon-${anon++}`;
    const split = u.cache_creation as Record<string, unknown> | undefined;
    const t = typeof e.timestamp === 'string' ? Date.parse(e.timestamp) : NaN;
    const prev = byId.get(id);
    byId.set(id, {
      id: id.startsWith('anon-') ? null : id,
      at: prev?.at ?? (Number.isNaN(t) ? null : t),
      input: num(u.input_tokens),
      write: num(u.cache_creation_input_tokens),
      write1h: split && typeof split.ephemeral_1h_input_tokens === 'number' ? split.ephemeral_1h_input_tokens : null,
      read: num(u.cache_read_input_tokens),
      output: num(u.output_tokens),
      model: typeof msg?.model === 'string' ? msg.model : null,
      version: typeof e.version === 'string' ? e.version : null,
      ...(prev?.afterCompact || (!prev && compacted) ? { afterCompact: true } : {}),
      // A message's lines share one stop reason; the last one named wins (FR-09.2).
      ...((typeof msg?.stop_reason === 'string' ? msg.stop_reason : prev?.stop) ? { stop: typeof msg?.stop_reason === 'string' ? msg.stop_reason : prev!.stop } : {}),
    });
    compacted = false;
  }
  return [...byId.values()].sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
}

/** Reads sessions' requests from Claude Code's project folder; each file once. */
export class SessionReader {
  private seen = new Map<string, BenchRequest[] | null>();
  constructor(private readonly env: NodeJS.ProcessEnv = process.env) {}

  /**
   * A session's own requests. A fork's file can hold its parent's requests under the fork's own ID
   * (`--fork-session` copies the history); requests whose message ID is one of `parent`'s are dropped
   * (FR-03.1, AC-09).
   */
  ownRequests(sessionId: string | null, parent: string | null, hint?: string | null): BenchRequest[] | null {
    const reqs = this.requests(sessionId, hint);
    if (!reqs || !parent) return reqs;
    const inherited = new Set((this.requests(parent) ?? []).map((r) => r.id).filter((x): x is string => !!x));
    const own = reqs.filter((r) => !r.id || !inherited.has(r.id));
    return own.length ? own : null;
  }

  requests(sessionId: string | null, hint?: string | null): BenchRequest[] | null {
    if (!sessionId) return null;
    if (this.seen.has(sessionId)) return this.seen.get(sessionId)!;
    const file = hint && fs.existsSync(hint) ? hint : findSessionTranscript(sessionId, this.env);
    let out: BenchRequest[] | null = null;
    if (file) {
      try {
        const reqs = parseBenchRequests(fs.readFileSync(file, 'utf8'), sessionId);
        out = reqs.length ? reqs : null;
      } catch {
        out = null;
      }
    }
    this.seen.set(sessionId, out);
    return out;
  }
}

function fromUsage(u: Usage | null | undefined, at: number | null): BenchRequest | null {
  if (!u) return null;
  return { at, input: u.input, write: u.cacheWrite, write1h: u.cacheWrite1h ?? null, read: u.cacheRead, output: u.output };
}

/** The local day [start, end) of a `YYYY-MM-DD` date. */
export function dayWindow(date: string): { from: number; to: number } {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) throw new Error(`the date must be YYYY-MM-DD, got "${date}"`);
  const from = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
  const to = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + 1).getTime();
  return { from, to };
}

export interface HeadFigure {
  /** The head every fresh start of this surface uses (FR-06). */
  tokens: number;
  source: 'measured' | 'assumed';
  /** The measured fresh session's first request (FR-06.1, AC-21). */
  measuredRead: number | null;
  measuredWrite: number | null;
  engineVersion: string | null;
  /** The previous reference's head, shown next to the new one when they differ (AC-22). */
  previous: number | null;
}

export interface BaseCosts {
  build: number;
  warmup: number;
  ping: number;
  stop: number;
  /** The developer's own turns in a base session (desktop), counted in the day but not as a base cost. */
  other: number;
}

export interface BaseFigure {
  label: string;
  prefix: number;
  projectContext: number;
  pings: number;
  costs: BaseCosts;
  /** Forks started from this base on the day, and the one whose savings first covered its own costs. */
  forks?: number;
  paybackFork?: number | null;
}

export interface DayFigures {
  /** What the day cost with base and forks (FR-03.1). */
  withBase: number;
  /** One session compacting at 500K and at 200K, and every fork as a fresh session (FR-03.2, FR-03.3). */
  compact500: number;
  compact200: number;
  allFresh: number;
  compactions500: number;
  compactions200: number;
  idleRewrites: number;
  peak500: number;
  longForks: HandoffEstimate[];
}

export interface SurfaceReport {
  surface: Surface;
  model: string | null;
  head: HeadFigure;
  bases: BaseFigure[];
  forks: Array<ForkStart & { base: string }>;
  summary: StartSummary;
  baseCost: number;
  day: DayFigures;
}

export interface Target {
  id: string;
  priority: 'P0' | 'P1';
  claim: string;
  target: string;
  measured: string;
  met: boolean | null;
}

export interface DayReport {
  kind: 'day';
  date: string;
  faberCacheVersion: string;
  engineVersions: string[];
  prices: { family: string; usdPerMTokInput: number; ratios: PriceRatios; note: string };
  counterfactualLabel: string;
  surfaces: SurfaceReport[];
  incomplete: string[];
  targets: Target[];
  /** FR-07.3: true only when the day is complete and every P0 target is met. */
  readmeRedraw: boolean;
  /** FR-09: the day's hand-offs, or null on a day with no hand-off record. */
  handoffs: HandoffSection | null;
}

export interface DayOptions {
  home: string;
  date: string;
  project: string;
  env?: NodeJS.ProcessEnv;
  /** Session IDs of one fresh session per surface (FR-06). */
  fresh?: Partial<Record<Surface, string>>;
  /** Previous references' heads (AC-22). */
  previousHead?: Partial<Record<Surface, number>>;
  ratios?: PriceRatios;
}

function headFigure(reader: SessionReader, session: string | undefined, assumed: number, previous: number | undefined): HeadFigure {
  const first = session ? reader.requests(session)?.[0] ?? null : null;
  if (!first) {
    return { tokens: assumed, source: 'assumed', measuredRead: null, measuredWrite: null, engineVersion: null, previous: previous ?? null };
  }
  return {
    tokens: first.read,
    source: 'measured',
    measuredRead: first.read,
    measuredWrite: first.write,
    engineVersion: first.version ?? null,
    previous: previous ?? null,
  };
}

function emptyCosts(): BaseCosts {
  return { build: 0, warmup: 0, ping: 0, stop: 0, other: 0 };
}

function sumCosts(c: BaseCosts): number {
  return c.build + c.warmup + c.ping + c.stop;
}

interface ForkInput {
  base: string;
  label: string;
  session: string | null;
  /** The base session the fork was made from, whose copied requests are not the fork's own. */
  parent: string | null;
  recordFirst: BenchRequest | null;
  basePrefix: number;
  projectContext: number;
  baseModel: string | null;
  baseVersion: string | null;
  afterPing: boolean;
  at: number;
}

function surfaceFigures(
  surface: Surface,
  head: HeadFigure,
  bases: BaseFigure[],
  forkInputs: ForkInput[],
  reader: SessionReader,
  w: PriceRatios,
  model: string | null,
): SurfaceReport {
  forkInputs.sort((a, b) => a.at - b.at);
  const forks: Array<ForkStart & { base: string }> = [];
  const steps: StreamStep[] = [];
  let forksTotal = 0;
  let allFresh = 0;
  const longForks: HandoffEstimate[] = [];
  forkInputs.forEach((f, i) => {
    f.label = `${surface} fork ${i + 1}`;
    const reqs = reader.ownRequests(f.session, f.parent) ?? [];
    const fileFirst = reqs[0] ?? null;
    const first = f.recordFirst
      ? { ...f.recordFirst, model: fileFirst?.model ?? null, version: fileFirst?.version ?? null, ...(fileFirst?.afterCompact ? { afterCompact: true } : {}) }
      : fileFirst;
    const source = f.recordFirst ? 'record' : fileFirst ? 'session file' : null;
    const start = forkStart(
      {
        label: f.label,
        first,
        source,
        basePrefix: f.basePrefix,
        baseModel: f.baseModel,
        baseVersion: f.baseVersion,
        head: head.tokens,
        projectContext: f.projectContext,
        afterPing: f.afterPing,
      },
      w,
    );
    forks.push({ ...start, base: f.base });
    const own = reqs.length ? reqs : first ? [first] : [];
    if (!own.length) return;
    forksTotal += own.reduce((n, r) => n + requestCost(r, w), 0);
    allFresh +=
      freshStartCost({ head: head.tokens, projectContext: f.projectContext, first: own[0] }, w) +
      own[0].output * w.output +
      own.slice(1).reduce((n, r) => n + requestCost(r, w), 0);
    steps.push(...forkSteps(own, f.basePrefix));
    const h = handoffEstimate(f.label, own, f.basePrefix, w);
    if (h) longForks.push(h);
  });
  // SC-04 per base: each base against the savings of its own forks.
  for (const b of bases) {
    const own = forks.filter((f) => f.base === b.label);
    b.forks = own.length;
    b.paybackFork = paybackFork(own.map((f) => f.saving), sumCosts(b.costs));
  }
  const baseCost = bases.reduce((n, b) => n + sumCosts(b.costs), 0);
  const baseOther = bases.reduce((n, b) => n + b.costs.other, 0);
  const pc = bases.length ? Math.round(bases.reduce((n, b) => n + b.projectContext, 0) / bases.length) : 0;
  const c500 = simulateLongSession(steps, { head: head.tokens, projectContext: pc, compactAt: 500_000 }, w);
  const c200 = simulateLongSession(steps, { head: head.tokens, projectContext: pc, compactAt: 200_000 }, w);
  return {
    surface,
    model,
    head,
    bases,
    forks,
    summary: summarizeStarts(forks, baseCost),
    baseCost,
    day: {
      withBase: baseCost + baseOther + forksTotal,
      compact500: c500.cost + baseOther,
      compact200: c200.cost + baseOther,
      allFresh: allFresh + baseOther,
      compactions500: c500.compactions,
      compactions200: c200.compactions,
      idleRewrites: c500.idleRewrites,
      peak500: c500.peak,
      longForks,
    },
  };
}

const at = (iso: string): number => Date.parse(iso);

/**
 * One project across its git worktrees: a record made in any worktree of the repository counts for
 * the project, the same way hand-offs name a project by its main checkout.
 */
function projectMatcher(project: string): (p: string | null | undefined) => boolean {
  const root = gitMainCheckoutRoot(project);
  const seen = new Map<string, boolean>();
  return (p) => {
    if (!p) return false;
    if (p === project) return true;
    let hit = seen.get(p);
    if (hit === undefined) {
      hit = gitMainCheckoutRoot(p) === root;
      seen.set(p, hit);
    }
    return hit;
  };
}

/**
 * The day's terminal records, plus an `open` record for each fork still running (its record is
 * written only on exit, FR-01.8), built from its live entry.
 */
function terminalRecords(o: Pick<DayOptions, 'home'>): RunRecord[] {
  const recs = readRecords(o.home);
  const recorded = new Set(recs.filter((r) => r.kind === 'open' && r.session).map((r) => r.session));
  const live = listLiveForks(o.home)
    .filter((e) => !e.sessionId || !recorded.has(e.sessionId))
    .map((e) => recoveredOpenRecord(o.home, e));
  return [...recs, ...live];
}

function terminalSurface(o: DayOptions, reader: SessionReader, w: PriceRatios, win: { from: number; to: number }): SurfaceReport | null {
  const inProject = projectMatcher(o.project);
  const recs = terminalRecords(o).filter(
    (r) => r.route === TERMINAL_ROUTE && inProject(r.project) && at(r.at) >= win.from && at(r.at) < win.to,
  );
  const builds = recs.filter((r) => r.kind === 'build' && r.outcome === 'ok' && r.session);
  if (!builds.length && !recs.some((r) => r.kind === 'open')) return null;
  const head = headFigure(reader, o.fresh?.terminal, DESKTOP_SHARED_HEAD_TOKENS, o.previousHead?.terminal);
  const baseOf = new Map<string, { fig: BaseFigure; build: RunRecord; reads: Array<{ at: number; by: 'build' | 'ping' | 'fork' }> }>();
  builds.forEach((b, i) => {
    const size = b.first ? b.first.input + b.first.cacheWrite + b.first.cacheRead : 0;
    const costs = emptyCosts();
    const total = fromUsage(b.total ?? b.first, null);
    if (total) costs.build = requestCost(total, w);
    const fig: BaseFigure = { label: `terminal base ${i + 1}`, prefix: size, projectContext: Math.max(0, size - head.tokens), pings: 0, costs };
    baseOf.set(b.session!, { fig, build: b, reads: [{ at: at(b.at), by: 'build' }] });
  });
  for (const r of recs) {
    const b = r.fromSession ? baseOf.get(r.fromSession) : undefined;
    if (!b) continue;
    const u = fromUsage(r.total ?? r.first, null);
    if (r.kind === 'warmup' && u) b.fig.costs.warmup += requestCost(u, w);
    if (r.kind === 'ping') {
      b.fig.pings += 1;
      if (u) b.fig.costs.ping += requestCost(u, w);
      b.reads.push({ at: at(r.at), by: 'ping' });
    }
  }
  const forks: ForkInput[] = [];
  for (const r of recs.filter((x) => x.kind === 'open' && x.fromSession)) {
    const b = baseOf.get(r.fromSession!);
    const file = reader.ownRequests(r.session, r.fromSession);
    const t = file?.[0]?.at ?? at(r.at);
    if (b) b.reads.push({ at: t, by: 'fork' });
    forks.push({
      base: b?.fig.label ?? 'terminal base (built earlier)',
      label: '',
      session: r.session,
      parent: r.fromSession,
      recordFirst: fromUsage(r.first, t),
      basePrefix: b?.fig.prefix ?? 0,
      projectContext: b?.fig.projectContext ?? 0,
      baseModel: b ? reader.requests(b.build.session)?.[0]?.model ?? null : null,
      baseVersion: b?.build.engineVersion ?? null,
      afterPing: false,
      at: t,
    });
  }
  // AC-32: a fork whose base's last read before it was a keep-warm ping.
  for (const f of forks) {
    const b = [...baseOf.values()].find((x) => x.fig.label === f.base);
    if (!b) continue;
    const before = b.reads.filter((x) => x.at < f.at).sort((x, y) => y.at - x.at)[0];
    f.afterPing = before?.by === 'ping';
  }
  const model = builds[0] ? reader.requests(builds[0].session)?.[0]?.model ?? builds[0].model : recs[0]?.model ?? null;
  return surfaceFigures('terminal', head, [...baseOf.values()].map((b) => b.fig), forks, reader, w, model);
}

function desktopSurface(o: DayOptions, reader: SessionReader, w: PriceRatios, win: { from: number; to: number }): SurfaceReport | null {
  const inProject = projectMatcher(o.project);
  const all = readDesktopRecords(o.home).filter((r) => inProject(r.project));
  const inDay = (r: DesktopRecord) => at(r.at) >= win.from && at(r.at) < win.to;
  const forkRecs = all.filter((r) => r.event === 'fork-first-prompt' && inDay(r));
  const baseIds = new Set([...all.filter((r) => r.event === 'base-recorded' && inDay(r)).map((r) => r.baseId), ...forkRecs.map((r) => r.fromBase ?? r.baseId)]);
  if (!baseIds.size) return null;
  const registry = new Map(new DesktopBaseRegistry(o.home).load().map((b) => [b.id, b]));
  const head = headFigure(reader, o.fresh?.desktop, DESKTOP_SHARED_HEAD_TOKENS, o.previousHead?.desktop);
  const bases = new Map<string, { fig: BaseFigure; session: string | null; model: string | null; version: string | null }>();
  let n = 0;
  for (const id of baseIds) {
    const rec = all.find((r) => r.event === 'base-recorded' && r.baseId === id);
    if (rec?.packet === false || registry.get(id)?.packet === false) continue;
    const session = rec?.session ?? registry.get(id)?.sessionId ?? null;
    const usage = session ? registry.get(id)?.sessionUsage?.[session] : undefined;
    const reqs = reader.requests(session, sessionSizeFields(usage).transcriptPath) ?? [];
    const events = all.filter((r) => r.baseId === id && r.session === session);
    const turnEnds = events.filter((r) => r.event === 'base-turn-end').map((r) => at(r.at));
    const recordedAt = rec ? at(rec.at) : -Infinity;
    const firstEnd = turnEnds.filter((t) => t >= recordedAt).sort((a, b) => a - b)[0] ?? null;
    const wakes = events
      .filter((r) => r.event === 'ping' || r.event === 'keep-warm-stop')
      .map((r) => ({ at: at(r.at), kind: r.event === 'ping' ? ('ping' as const) : ('stop' as const) }));
    const costs = emptyCosts();
    let pings = 0;
    let skillSize: number | null = null;
    for (const q of reqs) {
      if (q.at === null || q.at < win.from || q.at >= win.to) continue;
      const c = requestCost(q, w);
      if (firstEnd !== null && q.at <= firstEnd && q.at >= recordedAt - 5 * 60_000) {
        costs.build += c;
        skillSize = requestSize(q);
        continue;
      }
      const wake = wakes.filter((x) => x.at <= q.at!).sort((a, b) => b.at - a.at)[0];
      const end = wake ? turnEnds.filter((t) => t >= wake.at).sort((a, b) => a - b)[0] : undefined;
      if (wake && end !== undefined && q.at <= end) costs[wake.kind] += c;
      else costs.other += c;
    }
    pings = wakes.filter((x) => x.kind === 'ping' && x.at >= win.from && x.at < win.to).length;
    const prefix = sessionSizeFields(usage).skillTurnSize ?? skillSize ?? 0;
    n += 1;
    bases.set(id, {
      fig: { label: `desktop base ${n}`, prefix, projectContext: Math.max(0, prefix - head.tokens), pings, costs },
      session,
      model: reqs[0]?.model ?? registry.get(id)?.model ?? null,
      version: reqs[0]?.version ?? null,
    });
  }
  const forks: ForkInput[] = forkRecs
    .filter((r) => bases.has(r.fromBase ?? r.baseId))
    .map((r) => {
      const b = bases.get(r.fromBase ?? r.baseId)!;
      const usage = registry.get(r.fromBase ?? r.baseId)?.sessionUsage?.[r.session ?? ''];
      const s = sessionSizeFields(usage);
      const file = reader.ownRequests(r.session, b.session, s.transcriptPath);
      const t = file?.[0]?.at ?? at(r.at);
      const recordFirst: BenchRequest | null =
        s.firstRead !== null && s.firstWrite !== null
          ? { at: t, input: s.firstInput ?? 0, write: s.firstWrite, write1h: null, read: s.firstRead, output: file?.[0]?.output ?? 0 }
          : null;
      return {
        base: b.fig.label,
        label: '',
        session: r.session,
        parent: b.session,
        recordFirst,
        basePrefix: b.fig.prefix,
        projectContext: b.fig.projectContext,
        baseModel: b.model,
        baseVersion: b.version,
        afterPing: false,
        at: t,
      };
    });
  const model = [...bases.values()][0]?.model ?? null;
  return surfaceFigures('desktop', head, [...bases.values()].map((b) => b.fig), forks, reader, w, model);
}

/** SC-04: a base is judged once it had this many forks. */
export const SC04_MIN_FORKS = 3;

const pct = (x: number | null): string => (x === null ? 'n/a' : `${Math.round(x * 100)}%`);

/** FR-07.2, AC-25: each success criterion with its target, the measured value and met / not met. */
export function evaluateTargets(surfaces: SurfaceReport[]): Target[] {
  const t = surfaces.find((s) => s.surface === 'terminal');
  const d = surfaces.find((s) => s.surface === 'desktop');
  const out: Target[] = [];
  const counted = surfaces.flatMap((s) => s.forks.filter((f) => f.excluded === null && f.baseReadShare !== null));
  const lowest = counted.length ? Math.min(...counted.map((f) => f.baseReadShare!)) : null;
  out.push({
    id: 'SC-01',
    priority: 'P0',
    claim: 'A fork reads its base',
    target: `every fork reads at least ${pct(BASE_READ_BAR)} of its base`,
    measured: `${counted.filter((f) => f.baseReadShare! >= BASE_READ_BAR).length} of ${counted.length} forks; lowest ${pct(lowest)}`,
    met: counted.length ? lowest! >= BASE_READ_BAR : null,
  });
  const median = (s: SurfaceReport | undefined) => s?.summary.medianSaving ?? null;
  out.push({
    id: 'SC-02',
    priority: 'P0',
    claim: 'A start is much cheaper (desktop)',
    target: 'median first-request saving at least 80%',
    measured: pct(median(d)),
    met: median(d) === null ? null : median(d)! >= 0.8,
  });
  out.push({
    id: 'SC-03',
    priority: 'P0',
    claim: 'A start is much cheaper (terminal)',
    target: 'median first-request saving at least 75%',
    measured: pct(median(t)),
    met: median(t) === null ? null : median(t)! >= 0.75,
  });
  // SC-04 is judged per base (owner, 2026-12-18): each base with at least SC04_MIN_FORKS forks must pay
  // for itself by its third fork. A base with fewer forks (one cut short by an engine update, say) is
  // listed and not judged.
  const allBases = surfaces.flatMap((s) => s.bases);
  const judged = allBases.filter((b) => (b.forks ?? 0) >= SC04_MIN_FORKS);
  const notJudged = allBases.filter((b) => (b.forks ?? 0) < SC04_MIN_FORKS);
  const paid = (b: BaseFigure) => (b.paybackFork === null || b.paybackFork === undefined ? 'not paid back' : `fork ${b.paybackFork}`);
  const measured = [
    judged.map((b) => `${b.label}: ${paid(b)}`).join('; ') || 'no base with 3 forks',
    notJudged.length ? `not judged (fewer than ${SC04_MIN_FORKS} forks): ${notJudged.map((b) => `${b.label}, ${b.forks ?? 0} fork(s)`).join('; ')}` : '',
  ]
    .filter(Boolean)
    .join('; ');
  out.push({
    id: 'SC-04',
    priority: 'P0',
    claim: 'Each base pays for itself',
    target: 'by its third fork',
    measured,
    met: judged.length ? judged.every((b) => b.paybackFork !== null && b.paybackFork !== undefined && b.paybackFork <= 3) : null,
  });
  const withBase = surfaces.reduce((n, s) => n + s.day.withBase, 0);
  const c500 = surfaces.reduce((n, s) => n + s.day.compact500, 0);
  const daySaving = c500 > 0 ? 1 - withBase / c500 : null;
  out.push({
    id: 'SC-05',
    priority: 'P0',
    claim: 'The day costs less',
    target: 'at least 20% below one session compacting at 500K',
    measured: pct(daySaving),
    met: daySaving === null ? null : daySaving >= 0.2,
  });
  return out;
}

/** FR-02.1, FR-02.2, FR-06: what keeps the day from being complete; an incomplete day never redraws the README (AC-28). */
export function incompleteReasons(surfaces: SurfaceReport[]): string[] {
  const out: string[] = [];
  for (const surface of ['terminal', 'desktop'] as const) {
    const s = surfaces.find((x) => x.surface === surface);
    if (!s) {
      out.push(`no ${surface} base or forks on this day`);
      continue;
    }
    if (s.summary.counted < 5) out.push(`${surface}: ${s.summary.counted} counted forks, at least 5 needed`);
    if (s.head.source !== 'measured') out.push(`${surface}: head assumed (${s.head.tokens} tokens), not measured from a fresh session (FR-06)`);
    if (surface === 'terminal' && !s.forks.some((f) => f.afterPing)) out.push('terminal: no fork after a keep-warm ping (FR-02.1)');
  }
  return out;
}

/** Build the day report for one project and one local date. */
export function dayReport(o: DayOptions): DayReport {
  const w = o.ratios ?? OPUS_LIST.ratios;
  const reader = new SessionReader(o.env);
  const win = dayWindow(o.date);
  const surfaces = [terminalSurface(o, reader, w, win), desktopSurface(o, reader, w, win)].filter((s): s is SurfaceReport => s !== null);
  const versions = new Set<string>();
  for (const s of surfaces) if (s.head.engineVersion) versions.add(s.head.engineVersion);
  const inProject = projectMatcher(o.project);
  for (const r of readRecords(o.home)) {
    if (r.route === TERMINAL_ROUTE && inProject(r.project) && at(r.at) >= win.from && at(r.at) < win.to) versions.add(r.engineVersion);
  }
  const incomplete = incompleteReasons(surfaces);
  const targets = evaluateTargets(surfaces);
  return {
    kind: 'day',
    date: o.date,
    faberCacheVersion: getPackageVersion(),
    engineVersions: [...versions].sort(),
    prices: {
      family: OPUS_LIST.family,
      usdPerMTokInput: OPUS_LIST.usdPerMTokInput,
      ratios: w,
      note: 'Every dollar figure at Claude Opus 5.5 list prices (feature 12 NG-05).',
    },
    counterfactualLabel: "A model built from the day's measured request sizes, not a second run (FR-03.5).",
    surfaces,
    incomplete,
    targets,
    readmeRedraw: incomplete.length === 0 && targets.every((t) => t.priority !== 'P0' || t.met === true),
    handoffs: handoffSection({ home: o.home, project: o.project, win }, reader, w),
  };
}

const usd = (eq: number | null): string => (eq === null ? 'n/a' : `$${toUsd(eq).toFixed(2)}`);
const k = (n: number | null): string => (n === null ? 'n/a' : `${(n / 1000).toFixed(1)}K`);
const saved = (base: number, other: number): string => (other > 0 ? pct(1 - base / other) : 'n/a');

/** The day report as Markdown for `docs/benchmark.md` (FR-07.2): neutral labels only (AC-24). */
export function dayMarkdown(r: DayReport): string {
  const out: string[] = [];
  out.push(`## Working day ${r.date}`, '');
  out.push(`FaberSEP Cache ${r.faberCacheVersion}, Claude Code ${r.engineVersions.join(', ') || 'unknown'}. ${r.prices.note}`, '');
  if (r.incomplete.length) out.push('**Incomplete day:** ' + r.incomplete.join('; ') + '. The README is not redrawn from it.', '');
  out.push('### Success criteria', '', '| ID | Claim | Target | Measured | Result |', '| :--- | :--- | :--- | :--- | :--- |');
  for (const t of r.targets) out.push(`| ${t.id} | ${t.claim} | ${t.target} | ${t.measured} | ${t.met === null ? 'not measured' : t.met ? 'met' : 'not met'} |`);
  out.push('');
  for (const s of r.surfaces) {
    out.push(`### Starts: ${s.surface} (${s.model ?? 'model unknown'})`, '');
    out.push(
      `Head: ${k(s.head.tokens)} (${s.head.source}${s.head.previous !== null && s.head.previous !== s.head.tokens ? `; previous reference ${k(s.head.previous)}` : ''}).`,
      '',
    );
    out.push('| Base | Prefix | Project context | Build | Warm-up | Pings | Stop | Forks | Paid back |', '| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :--- |');
    for (const b of s.bases) {
      out.push(`| ${b.label} | ${k(b.prefix)} | ${k(b.projectContext)} | ${usd(b.costs.build)} | ${usd(b.costs.warmup)} | ${usd(b.costs.ping)} (${b.pings}) | ${usd(b.costs.stop)} | ${b.forks ?? 0} | ${b.paybackFork ? `fork ${b.paybackFork}` : 'no'} |`);
    }
    out.push('');
    out.push(
      '| Fork | Prefix | Base read | Read share | Write | Start cost | Fresh start | Saving | Whole prefix written | Output | Note |',
      '| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :--- |',
    );
    for (const f of s.forks) {
      const note = [f.excluded, f.afterPing ? 'after a ping' : null, f.source === 'session file' ? 'from session file' : null].filter(Boolean).join(', ');
      out.push(
        `| ${f.label} | ${k(f.prefix)} | ${pct(f.baseReadShare)} | ${pct(f.readShare)} | ${k(f.write)} | ${usd(f.cost)} | ${usd(f.fresh)} | ${pct(f.savingShare)} | ${pct(f.savingShareWhole)} | ${f.output ?? 'n/a'} | ${note} |`,
      );
    }
    out.push('');
    out.push(
      `Median saving ${pct(s.summary.medianSaving)} (whole prefix written: ${pct(s.summary.medianSavingWhole)}), lowest ${pct(s.summary.lowestSaving)}, over ${s.summary.counted} of ${s.summary.forks} forks. ` +
        `All bases together cost ${usd(s.baseCost)}; ${s.summary.paybackFork === null ? "together not paid back on this day" : `together paid back at fork ${s.summary.paybackFork}`}.`,
      '',
    );
    out.push(`### Day: ${s.surface}`, '', r.counterfactualLabel, '');
    out.push('| Way of working | Cost | Saving with base and forks |', '| :--- | ---: | ---: |');
    out.push(`| Base and forks (measured) | ${usd(s.day.withBase)} | |`);
    out.push(`| One session, compacting at 500K (${s.day.compactions500} compactions) | ${usd(s.day.compact500)} | ${saved(s.day.withBase, s.day.compact500)} |`);
    out.push(`| One session, compacting at 200K (${s.day.compactions200} compactions) | ${usd(s.day.compact200)} | ${saved(s.day.withBase, s.day.compact200)} |`);
    out.push(`| Every fork as a fresh session | ${usd(s.day.allFresh)} | ${saved(s.day.withBase, s.day.allFresh)} |`);
    out.push('');
    if (s.day.idleRewrites) out.push(`The one-session model wrote its whole context again after ${s.day.idleRewrites} idle gap(s) over an hour.`, '');
    if (s.day.longForks.length) {
      out.push('| Fork past 200K | Peak | Cost above 150K | Had it been handed off at 150K |', '| :--- | ---: | ---: | ---: |');
      for (const h of s.day.longForks) out.push(`| ${h.label} | ${k(h.peak)} | ${usd(h.costAbove)} | ${usd(h.estimatedAbove)} |`);
      out.push('');
    }
  }
  if (r.handoffs) out.push(...handoffMarkdown(r.handoffs));
  return out.join('\n');
}

/** FR-09: one row per hand-off, the compact comparison, and the day's totals. */
function handoffMarkdown(h: HandoffSection): string[] {
  const out: string[] = ['### Hand-offs', '', h.modelLabel, ''];
  out.push(
    '| Hand-off | Surface | Old context | Summary turn | New start (base read) | Summary | Continue turn | Switch cost | Follow-up | Peak with / without | Avoided | Net | Paid back |',
    '| :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :--- |',
  );
  for (const p of h.pairs) {
    if (p.status !== 'paired') {
      const note = p.status === 'not continued' ? `not continued (summary turn ${usd(p.summaryCost)})` : p.status;
      out.push(`| ${p.label} | ${p.surface ?? ''} | ${k(p.oldContext)} | ${usd(p.summaryCost)} | | | | | | | | | ${note} |`);
      continue;
    }
    out.push(
      `| ${p.label} | ${p.surface ?? ''} | ${k(p.oldContext)} | ${usd(p.summaryCost)} | ${k(p.newStart)} (${k(p.newStartRead)}) | ${p.summaryBytes === null ? 'n/a' : `${p.summaryBytes} B`} | ${usd(p.continueCost)} | ${usd(p.switchCost)} | ${p.followUps} | ${k(p.peakWith)} / ${k(p.peakWithout)} | ${usd(p.avoided)} | ${signedUsd(p.net)} | ${p.payback === null ? 'not paid back' : `request ${p.payback}`} |`,
    );
  }
  out.push('');
  const compacts = h.pairs.filter((p) => p.status === 'paired' && p.compact);
  if (compacts.length) {
    out.push('| Hand-off | Compact instead: switch | Context after (hand-off) | Compact over the follow-up | Hand-off switch cost |', '| :--- | ---: | ---: | ---: | ---: |');
    for (const p of compacts) out.push(`| ${p.label} | ${usd(p.compact!.cost)} | ${k(p.compact!.context)} (${k(p.newStart)}) | ${usd(p.compact!.overFollowUp)} | ${usd(p.switchCost)} |`);
    out.push('');
  }
  const t = h.totals;
  out.push(
    `${t.paired} hand-off(s) paired: summary turns ${usd(t.summaryCost)}, new starts ${usd(t.continueCost)}, avoided ${usd(t.avoided)}, net saving ${signedUsd(t.net)}. Hand-offs not paired are listed and not in these totals.`,
    '',
  );
  return out;
}

const signedUsd = (eq: number | null): string => (eq === null ? 'n/a' : eq < 0 ? `-$${toUsd(-eq).toFixed(2)}` : usd(eq));

const ENTRYPOINT: Record<Surface, string> = { terminal: 'cli', desktop: 'claude-desktop' };

/**
 * FR-06: the latest plain session of the day on a surface: started in the project from that surface
 * (the session file's `entrypoint`), not a fork of anything (no `derived-from` line), and not a base,
 * fork, ping or run `faber-cache` recorded. Null when there is none.
 */
export function findFreshSession(o: Pick<DayOptions, 'home' | 'project' | 'date'>, surface: Surface): string | null {
  const win = dayWindow(o.date);
  const known = new Set(daySecrets(o));
  let best: { id: string; at: number } | null = null;
  for (const { dir, n } of projectSessionFiles(o.project)) {
    const id = n.slice(0, -'.jsonl'.length);
    if (known.has(id)) continue;
    let text: string;
    try {
      text = fs.readFileSync(path.join(dir, n), 'utf8');
    } catch {
      continue;
    }
    if (text.includes('"derived-from"') || !text.includes(`"entrypoint":"${ENTRYPOINT[surface]}"`)) continue;
    const first = parseBenchRequests(text, id)[0];
    if (!first?.at || first.at < win.from || first.at >= win.to) continue;
    if (!best || first.at > best.at) best = { id, at: first.at };
  }
  return best?.id ?? null;
}

/** Session files of the project's Claude Code folders: the main checkout's and each of its git worktrees'. */
function projectSessionFiles(project: string): Array<{ dir: string; n: string }> {
  const main = sessionFolder(gitMainCheckoutRoot(project));
  const parent = path.dirname(main);
  const own = path.basename(main);
  const folders = new Set([sessionFolder(project), main]);
  try {
    for (const d of fs.readdirSync(parent)) if (d.startsWith(`${own}--claude-worktrees-`)) folders.add(path.join(parent, d));
  } catch {
    // No Claude Code projects folder.
  }
  const out: Array<{ dir: string; n: string }> = [];
  for (const dir of folders) {
    try {
      for (const n of fs.readdirSync(dir)) if (n.endsWith('.jsonl')) out.push({ dir, n });
    } catch {
      // Folder missing.
    }
  }
  return out;
}

/** Every private string the report must not contain (AC-24): the project path and name, session IDs. */
export function daySecrets(o: Pick<DayOptions, 'home' | 'project' | 'date'>): string[] {
  const win = dayWindow(o.date);
  const ids = new Set<string>([o.project, path.basename(o.project), o.home]);
  for (const r of terminalRecords(o)) if (at(r.at) >= win.from && at(r.at) < win.to) for (const s of [r.session, r.fromSession, r.key]) if (s) ids.add(s);
  for (const r of readDesktopRecords(o.home)) if (at(r.at) >= win.from && at(r.at) < win.to) for (const s of [r.session, r.baseId]) if (s) ids.add(s);
  for (const s of handoffSecrets(o.home, o.project, win)) ids.add(s);
  return [...ids];
}
