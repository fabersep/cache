import { PriceRatios } from './prices.js';

/**
 * Savings benchmark math (feature 12): the fresh-start price of a fork's start (FR-01), the per-fork
 * start figures (FR-02), and the one-long-session counterfactual of a working day (FR-03). Pure
 * functions on token counts; every figure is in input-token equivalents at the given price ratios,
 * turned into dollars by the caller (Opus 5.5 list prices, NG-05).
 */

/** Claude Opus 5.5 list prices, the one price set every published dollar figure uses (NG-05). */
export const OPUS_LIST = {
  family: 'claude-opus-5-5',
  usdPerMTokInput: 4,
  ratios: { input: 1, write5m: 1.25, write1h: 2, read: 0.05, output: 5 } as PriceRatios,
} as const;

/** FR-03.2: a compaction writes a 5K summary as output and leaves a 50K summary in context. */
export const COMPACTION_OUTPUT = 5_000;
export const COMPACTION_KEEP = 50_000;
/** FR-03.2: an idle gap longer than this makes the next request write the whole context again. */
export const IDLE_REWRITE_MS = 60 * 60_000;
/** FR-03.4: the hand-off point and summary size of the hand-off estimate. */
export const HANDOFF_AT = 150_000;
export const HANDOFF_SUMMARY = 5_000;
export const LONG_FORK = 200_000;
/** SC-01: the base read share a fork's first request must reach. */
export const BASE_READ_BAR = 0.95;
/** AC-35: Haiku's higher price tier starts above this request size. */
export const HAIKU_TIER_TOKENS = 100_000;

/** One model request: only its time and token counts. */
export interface BenchRequest {
  /** The request's message ID, when the session file gives one (to drop a fork's copied history). */
  id?: string | null;
  /** Epoch milliseconds; null when the session file gives no time. */
  at: number | null;
  input: number;
  write: number;
  /** The one-hour part of `write`, when known; null means all of it is one-hour. */
  write1h: number | null;
  read: number;
  output: number;
  model?: string | null;
  version?: string | null;
  /** True when the session was compacted just before this request (a `/compact` as the fork's first step). */
  afterCompact?: boolean;
  /** The reply's stop reason (`end_turn`, `tool_use`, ...), when the session file gives one (feature 12 FR-09.2). */
  stop?: string | null;
}

/** The request's prompt size: what it sent, read, written and fresh together. */
export function requestSize(r: Pick<BenchRequest, 'input' | 'write' | 'read'>): number {
  return r.input + r.write + r.read;
}

/** The input side of a request (FR-01.2): fresh input, cache write and cache read; no output. */
export function inputSideCost(r: Pick<BenchRequest, 'input' | 'write' | 'write1h' | 'read'>, w: PriceRatios): number {
  const w1h = r.write1h === null ? r.write : Math.min(r.write1h, r.write);
  return r.input * w.input + w1h * w.write1h + (r.write - w1h) * w.write5m + r.read * w.read;
}

/** A request's whole cost, output included (FR-03). */
export function requestCost(r: BenchRequest, w: PriceRatios): number {
  return inputSideCost(r, w) + r.output * w.output;
}

export interface FreshStartInput {
  /** The measured head of a fresh session on this surface (FR-06). */
  head: number;
  /** The project context the base loaded, net of the head (FR-01.3). */
  projectContext: number;
  /** The fork's first request. */
  first: Pick<BenchRequest, 'input' | 'write' | 'read'>;
}

/**
 * FR-01.2, AC-01: the same start as a fresh session, conservative for the base. The head read,
 * the project context written for one hour, and the fork's own new part (its size past the head and
 * the project context) as the fork paid for it: its fresh input at the input price, the rest written.
 */
export function freshStartCost(f: FreshStartInput, w: PriceRatios): number {
  const size = requestSize(f.first);
  const own = Math.max(0, size - f.head - f.projectContext);
  const ownInput = Math.min(f.first.input, own);
  return f.head * w.read + f.projectContext * w.write1h + ownInput * w.input + (own - ownInput) * w.write1h;
}

/** FR-01.5, AC-02: the simpler figure of the 2026-12-15 check: the fork's whole prefix written. */
export function wholePrefixWrittenCost(first: Pick<BenchRequest, 'input' | 'write' | 'read'>, w: PriceRatios): number {
  return first.input * w.input + (first.write + first.read) * w.write1h;
}

export type ForkExclusion = 'no first request' | 'model switch' | 'engine update' | 'compacted first';

export interface ForkStart {
  label: string;
  /** Where the first request came from (FR-02.5, AC-07). */
  source: 'record' | 'session file' | null;
  /** AC-08, AC-31, AC-16: why the fork is left out of the medians, if it is. */
  excluded: ForkExclusion | null;
  /** AC-32: a terminal fork whose base's last read before it was a keep-warm ping. */
  afterPing: boolean;
  prefix: number | null;
  baseReadShare: number | null;
  readShare: number | null;
  read: number | null;
  write: number | null;
  output: number | null;
  /** Input-side cost of the first request (FR-01.2). */
  cost: number | null;
  /** Conservative fresh start (FR-01.2) and the whole-prefix-written figure (FR-01.5). */
  fresh: number | null;
  freshWhole: number | null;
  /** fresh − cost, and its share of fresh. */
  saving: number | null;
  savingShare: number | null;
  savingShareWhole: number | null;
}

export interface ForkStartInput {
  label: string;
  first: BenchRequest | null;
  source: 'record' | 'session file' | null;
  basePrefix: number;
  baseModel: string | null;
  baseVersion: string | null;
  head: number;
  projectContext: number;
  afterPing?: boolean;
}

function share(n: number, d: number): number | null {
  return d > 0 ? n / d : null;
}

/** FR-02.3, AC-04, AC-05: one fork's start figures; AC-08, AC-31, AC-16: its exclusion, if any. */
export function forkStart(i: ForkStartInput, w: PriceRatios): ForkStart {
  const blank: ForkStart = {
    label: i.label,
    source: i.source,
    excluded: 'no first request',
    afterPing: i.afterPing ?? false,
    prefix: null,
    baseReadShare: null,
    readShare: null,
    read: null,
    write: null,
    output: null,
    cost: null,
    fresh: null,
    freshWhole: null,
    saving: null,
    savingShare: null,
    savingShareWhole: null,
  };
  const f = i.first;
  if (!f) return blank;
  const prefix = requestSize(f);
  const cost = inputSideCost(f, w);
  const fresh = freshStartCost({ head: i.head, projectContext: i.projectContext, first: f }, w);
  const freshWhole = wholePrefixWrittenCost(f, w);
  const raw = share(f.read, i.basePrefix);
  // A fork can read slightly more than the base's recorded prefix (a ping grew it); the share is capped.
  const baseReadShare = raw === null ? null : Math.min(1, raw);
  let excluded: ForkExclusion | null = null;
  if (i.baseModel && f.model && f.model !== i.baseModel) excluded = 'model switch';
  else if (f.afterCompact) excluded = 'compacted first';
  else if (i.baseVersion && f.version && f.version !== i.baseVersion && (baseReadShare ?? 0) < BASE_READ_BAR) excluded = 'engine update';
  return {
    ...blank,
    excluded,
    prefix,
    baseReadShare,
    readShare: share(f.read, prefix),
    read: f.read,
    write: f.write,
    output: f.output,
    cost,
    fresh,
    freshWhole,
    saving: fresh - cost,
    savingShare: share(fresh - cost, fresh),
    savingShareWhole: share(freshWhole - cost, freshWhole),
  };
}

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * AC-06: the fork (1-based, in time order) whose start savings, added up, first cover the base's
 * own costs; null when they never do. Excluded forks still count: their savings are real money.
 */
export function paybackFork(savingsInOrder: Array<number | null>, baseCost: number): number | null {
  let sum = 0;
  for (let i = 0; i < savingsInOrder.length; i++) {
    sum += savingsInOrder[i] ?? 0;
    if (sum >= baseCost) return i + 1;
  }
  return null;
}

export interface StartSummary {
  forks: number;
  counted: number;
  medianSaving: number | null;
  lowestSaving: number | null;
  medianSavingWhole: number | null;
  /** SC-01: counted forks whose base read share is at least the bar. */
  readingBase: number;
  lowestBaseRead: number | null;
  paybackFork: number | null;
}

/** FR-02.4, AC-06: medians and the lowest saving over counted forks, and the pay-back fork. */
export function summarizeStarts(forks: ForkStart[], baseCost: number): StartSummary {
  const counted = forks.filter((f) => f.excluded === null && f.savingShare !== null);
  const reads = counted.map((f) => f.baseReadShare).filter((x): x is number => x !== null);
  return {
    forks: forks.length,
    counted: counted.length,
    medianSaving: median(counted.map((f) => f.savingShare!)),
    lowestSaving: counted.length ? Math.min(...counted.map((f) => f.savingShare!)) : null,
    medianSavingWhole: median(counted.map((f) => f.savingShareWhole!).filter((x) => x !== null)),
    readingBase: reads.filter((x) => x >= BASE_READ_BAR).length,
    lowestBaseRead: reads.length ? Math.min(...reads) : null,
    paybackFork: paybackFork(forks.map((f) => f.saving), baseCost),
  };
}

/** One step of the merged one-long-session stream (FR-03.2): a request's own new part. */
export interface StreamStep {
  at: number | null;
  /** The request's own new part: its growth over the session's previous request. */
  delta: number;
  input: number;
  output: number;
}

/**
 * A fork's requests as steps of the merged stream: the first request's own part is its size past
 * the base's prefix, every later one its growth over the previous request. A shrinking request (a
 * compaction inside the fork) adds nothing.
 */
export function forkSteps(requests: BenchRequest[], basePrefix: number): StreamStep[] {
  const out: StreamStep[] = [];
  let prev = basePrefix;
  for (const r of requests) {
    const size = requestSize(r);
    out.push({ at: r.at, delta: Math.max(0, size - prev), input: r.input, output: r.output });
    prev = size;
  }
  return out;
}

export interface LongSessionOptions {
  head: number;
  projectContext: number;
  /** Compact on reaching this context; null for never. */
  compactAt: number | null;
  /** Context at the session's start beyond the head and the project context (a hand-off summary). */
  carried?: number;
  /** False when the session's start is not priced (a hand-off continues a session already paid for). */
  priceStart?: boolean;
}

export interface LongSessionResult {
  cost: number;
  compactions: number;
  idleRewrites: number;
  peak: number;
}

/**
 * FR-03.2, AC-10, AC-11, AC-33: the steps as one session that started fresh once with the project
 * context. Each request reads the session's context so far and writes its own part (its fresh input
 * at the input price). Once the context reaches `compactAt`, one compaction request reads it all and
 * writes a 5K summary as output; the next context is the head, the project context and a 50K summary,
 * all written again (AC-33). An idle gap of over an hour makes the next request write the whole context again.
 */
export function simulateLongSession(steps: StreamStep[], o: LongSessionOptions, w: PriceRatios): LongSessionResult {
  const base = o.head + o.projectContext;
  let ctx = base + (o.carried ?? 0);
  let cost = o.priceStart === false ? 0 : o.head * w.read + (o.projectContext + (o.carried ?? 0)) * w.write1h;
  let compactions = 0;
  let idleRewrites = 0;
  let peak = ctx;
  let last: number | null = null;
  const sorted = [...steps].sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
  for (const s of sorted) {
    const idle = last !== null && s.at !== null && s.at - last > IDLE_REWRITE_MS;
    if (idle) idleRewrites += 1;
    const fresh = Math.min(s.input, s.delta);
    cost += ctx * (idle ? w.write1h : w.read) + fresh * w.input + (s.delta - fresh) * w.write1h + s.output * w.output;
    ctx += s.delta;
    peak = Math.max(peak, ctx);
    if (s.at !== null) last = s.at;
    if (o.compactAt !== null && ctx >= o.compactAt && ctx > base + COMPACTION_KEEP) {
      cost += ctx * w.read + COMPACTION_OUTPUT * w.output;
      ctx = base + COMPACTION_KEEP;
      cost += ctx * w.write1h;
      compactions += 1;
    }
  }
  return { cost, compactions, idleRewrites, peak };
}

export interface HandoffEstimate {
  label: string;
  peak: number;
  /** What the fork's requests above 150K cost (FR-03.4). */
  costAbove: number;
  /** The same work had the fork been handed off at 150K: a summary, then a new fork of the base. */
  estimatedAbove: number;
}

/**
 * FR-03.4, AC-12: for a fork that went past 200K, what its requests from the first one at or above
 * 150K cost, against the same steps in a new fork that starts from the base's prefix and a 5K summary
 * (the summary request reads the context and writes 5K as output).
 */
export function handoffEstimate(label: string, requests: BenchRequest[], basePrefix: number, w: PriceRatios): HandoffEstimate | null {
  const sizes = requests.map(requestSize);
  const peak = sizes.length ? Math.max(...sizes) : 0;
  if (peak <= LONG_FORK) return null;
  const at = sizes.findIndex((s) => s >= HANDOFF_AT);
  const above = requests.slice(at);
  const costAbove = above.reduce((n, r) => n + requestCost(r, w), 0);
  const ctxAtHandoff = at > 0 ? sizes[at - 1] : basePrefix;
  const summary = ctxAtHandoff * w.read + HANDOFF_SUMMARY * w.output;
  const steps = forkSteps(above, ctxAtHandoff);
  const rest = simulateLongSession(steps, { head: basePrefix, projectContext: 0, compactAt: null, carried: HANDOFF_SUMMARY, priceStart: false }, w);
  const start = basePrefix * w.read + HANDOFF_SUMMARY * w.write1h;
  return { label, peak, costAbove, estimatedAbove: summary + start + rest.cost };
}

export function toUsd(equivalents: number, usdPerMTokInput: number = OPUS_LIST.usdPerMTokInput): number {
  return Math.round(((equivalents * usdPerMTokInput) / 1_000_000) * 10_000) / 10_000;
}

/** AC-24: the private strings (paths, session IDs, project names) found in a text about to be published. */
export function privateLeaks(text: string, secrets: Array<string | null | undefined>): string[] {
  const found = new Set<string>();
  for (const s of secrets) if (s && s.length >= 6 && text.includes(s)) found.add(s);
  for (const m of text.match(/\/(?:Users|home)\/[^\s"'`]+/g) ?? []) found.add(m);
  for (const m of text.match(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi) ?? []) found.add(m);
  for (const m of text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? []) found.add(m);
  return [...found];
}
