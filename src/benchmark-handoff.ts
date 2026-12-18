import { BenchRequest, COMPACTION_KEEP, COMPACTION_OUTPUT, requestCost, requestSize } from './benchmark.js';
import { DesktopBaseRegistry } from './desktop-base.js';
import { handoffProjectKey } from './handoff.js';
import { PriceRatios } from './prices.js';
import { HandoffRecord, readDesktopRecords, readHandoffRecords, readRecords } from './records.js';

/**
 * The hand-off section of the day report (feature 12 FR-09): pairs the day's hand-off records (feature 08
 * FR-07) and prices each pair from the token counts in Claude Code's session files. Hand-offs appear only
 * as `hand-off 1`, `hand-off 2`; no hand-off ID or session ID leaves here (FR-09.7).
 */

/** A `continued` record pairs with a `written` record of the same ID up to this long after it (FR-09.1). */
export const HANDOFF_PAIR_MS = 7 * 24 * 60 * 60_000;

/** Reads a session's requests; the day report's `SessionReader` fits. */
export interface HandoffSessionReader {
  requests(sessionId: string | null): BenchRequest[] | null;
  ownRequests(sessionId: string | null, parent: string | null): BenchRequest[] | null;
}

export type HandoffStatus = 'paired' | 'not continued' | 'no session' | 'no written record';

export interface HandoffCompact {
  /** One request reading the old context and writing a 5K summary, then the restart (FR-09.2). */
  cost: number;
  /** The context the compacted session goes on with. */
  context: number;
  /** The compaction and the follow-up's extra (or smaller) context against the hand-off's. */
  overFollowUp: number;
}

export interface HandoffPair {
  label: string;
  status: HandoffStatus;
  surface: 'desktop' | 'terminal' | null;
  /** Paired and `not continued` only. */
  oldContext: number | null;
  summaryCost: number | null;
  summaryRequests: number | null;
  /** Paired only. */
  newStart: number | null;
  newStartRead: number | null;
  summaryBytes: number | null;
  continueCost: number | null;
  switchCost: number | null;
  followUps: number | null;
  peakWith: number | null;
  peakWithout: number | null;
  avoided: number | null;
  net: number | null;
  /** The follow-up request at which the avoided cost first covers the switch cost; null is `not paid back`. */
  payback: number | null;
  compact: HandoffCompact | null;
}

export interface HandoffSection {
  modelLabel: string;
  pairs: HandoffPair[];
  totals: { paired: number; summaryCost: number; continueCost: number; avoided: number; net: number };
}

const at = (iso: string): number => Date.parse(iso);
const tOf = (r: BenchRequest): number => r.at ?? -Infinity;

/** The index of the request that ends the turn holding `from`: the first reply that calls no tool, else the last (FR-09.2). */
function turnEnd(reqs: BenchRequest[], from: number): number {
  for (let i = from; i < reqs.length; i++) if (reqs[i].stop === 'end_turn') return i;
  return reqs.length - 1;
}

/** The last request at or before a time, or -1. */
function lastAtOrBefore(reqs: BenchRequest[], t: number): number {
  let idx = -1;
  for (let i = 0; i < reqs.length; i++) if (tOf(reqs[i]) <= t) idx = i;
  return idx;
}

const sumCost = (reqs: BenchRequest[], w: PriceRatios): number => reqs.reduce((n, r) => n + requestCost(r, w), 0);

/** The session a continuing session was forked from, when the records name one (its copied history is not its own). */
function parentSessions(home: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const r of readRecords(home)) if (r.kind === 'open' && r.session && r.fromSession) out.set(r.session, r.fromSession);
  const desktop = readDesktopRecords(home);
  const registry = new Map(new DesktopBaseRegistry(home).load().map((b) => [b.id, b.sessionId]));
  const baseSession = (id: string): string | null =>
    desktop.find((r) => r.event === 'base-recorded' && r.baseId === id)?.session ?? registry.get(id) ?? null;
  for (const r of desktop) {
    if (r.event !== 'fork-first-prompt' || !r.session) continue;
    const parent = baseSession(r.fromBase ?? r.baseId);
    if (parent) out.set(r.session, parent);
  }
  return out;
}

function emptyPair(label: string, status: HandoffStatus, surface: HandoffPair['surface']): HandoffPair {
  return {
    label,
    status,
    surface,
    oldContext: null,
    summaryCost: null,
    summaryRequests: null,
    newStart: null,
    newStartRead: null,
    summaryBytes: null,
    continueCost: null,
    switchCost: null,
    followUps: null,
    peakWith: null,
    peakWithout: null,
    avoided: null,
    net: null,
    payback: null,
    compact: null,
  };
}

/** The compact comparison by surface (FR-09.2): the old context compacted instead of handed off. */
export function compactComparison(
  surface: 'desktop' | 'terminal',
  oldContext: number,
  basePrefix: number,
  newStart: number,
  followUps: number,
  w: PriceRatios,
): HandoffCompact {
  const compaction = oldContext * w.read + COMPACTION_OUTPUT * w.output;
  // Desktop: the head, the project context (together the base prefix) and the summary are written again.
  // Terminal: a `/compact` keeps the packet in cache, so the base prefix is read and only the summary written.
  const restart = surface === 'desktop' ? (basePrefix + COMPACTION_KEEP) * w.write1h : basePrefix * w.read + COMPACTION_KEEP * w.write1h;
  const context = basePrefix + COMPACTION_KEEP;
  return { cost: compaction + restart, context, overFollowUp: compaction + restart + followUps * (context - newStart) * w.read };
}

/**
 * The hand-off section for one project and one day, or null when the day has no hand-off record
 * (FR-09.6: slash commands in the session files are never searched).
 */
export function handoffSection(
  o: { home: string; project: string; win: { from: number; to: number } },
  reader: HandoffSessionReader,
  w: PriceRatios,
): HandoffSection | null {
  const key = handoffProjectKey(o.home, o.project);
  const all = readHandoffRecords(o.home).filter((r) => r.project === key);
  const inDay = (r: HandoffRecord) => at(r.at) >= o.win.from && at(r.at) < o.win.to;
  const written = all.filter((r) => r.event === 'written');
  const continued = all.filter((r) => r.event === 'continued');
  const dayWritten = written.filter(inDay);
  // FR-09.4: a `continued` record of the day whose `written` record is not within the 7 days before it.
  const orphans = continued.filter(
    (c) => inDay(c) && !written.some((x) => x.handoffId === c.handoffId && at(x.at) <= at(c.at) && at(c.at) - at(x.at) <= HANDOFF_PAIR_MS),
  );
  if (!dayWritten.length && !orphans.length) return null;
  const parents = parentSessions(o.home);
  const items = [
    ...dayWritten.map((r) => ({ t: at(r.at), written: r as HandoffRecord | null, cont: null as HandoffRecord | null })),
    ...orphans.map((r) => ({ t: at(r.at), written: null as HandoffRecord | null, cont: r as HandoffRecord | null })),
  ].sort((a, b) => a.t - b.t);

  const pairs: HandoffPair[] = items.map((item, i) => {
    const label = `hand-off ${i + 1}`;
    if (!item.written) return emptyPair(label, 'no written record', null);
    const wr = item.written;
    const surface = wr.surface ?? null;
    const cont =
      continued
        .filter((c) => c.handoffId === wr.handoffId && at(c.at) >= at(wr.at) && at(c.at) - at(wr.at) <= HANDOFF_PAIR_MS)
        .sort((a, b) => at(a.at) - at(b.at))[0] ?? null;
    const oldReqs = wr.session ? reader.requests(wr.session) : null;
    if (!oldReqs) return emptyPair(label, 'no session', surface);
    const idx0 = lastAtOrBefore(oldReqs, at(wr.at));
    if (idx0 < 0) return emptyPair(label, 'no session', surface);
    const sumEnd = turnEnd(oldReqs, idx0);
    const summary = oldReqs.slice(idx0, sumEnd + 1);
    const oldContext = requestSize(oldReqs[idx0]);
    const base = { ...emptyPair(label, 'not continued', surface), oldContext, summaryCost: sumCost(summary, w), summaryRequests: summary.length };
    if (!cont) return base;
    if (!cont.session) return emptyPair(label, 'no session', surface);

    // FR-09.2: the new start, by whether the continuing session is the old one (a terminal `/clear`).
    let contReqs: BenchRequest[];
    let startIdx: number;
    if (cont.session === wr.session) {
      contReqs = oldReqs.slice(sumEnd + 1);
      startIdx = contReqs.findIndex((r) => requestSize(r) < oldContext);
    } else {
      contReqs = reader.ownRequests(cont.session, parents.get(cont.session) ?? null) ?? [];
      startIdx = contReqs.length ? 0 : -1;
    }
    if (startIdx < 0) return emptyPair(label, 'no session', surface);
    contReqs = contReqs.slice(startIdx);
    const ranDone = Math.max(0, lastAtOrBefore(contReqs, at(cont.at)));
    const contEnd = turnEnd(contReqs, ranDone);
    const contTurn = contReqs.slice(0, contEnd + 1);
    const nextWritten = written
      .filter((x) => x.session === cont.session && at(x.at) > at(cont.at))
      .map((x) => at(x.at))
      .sort((a, b) => a - b)[0];
    const follow = contReqs.slice(contEnd + 1).filter((r) => nextWritten === undefined || tOf(r) < nextWritten);

    const newStart = requestSize(contReqs[0]);
    const diff = Math.max(0, oldContext - newStart);
    const perRequest = diff * w.read;
    const continueCost = sumCost(contTurn, w);
    const switchCost = base.summaryCost + continueCost;
    const avoided = follow.length * perRequest;
    let payback: number | null = null;
    for (let n = 1; n <= follow.length; n++) {
      if (n * perRequest >= switchCost) {
        payback = n;
        break;
      }
    }
    const peakWith = follow.length ? Math.max(...follow.map(requestSize)) : null;
    return {
      ...base,
      status: 'paired',
      newStart,
      newStartRead: contReqs[0].read,
      summaryBytes: cont.bytes ?? null,
      continueCost,
      switchCost,
      followUps: follow.length,
      peakWith,
      peakWithout: peakWith === null ? null : peakWith + diff,
      avoided,
      net: avoided - switchCost,
      payback,
      compact: surface ? compactComparison(surface, oldContext, contReqs[0].read, newStart, follow.length, w) : null,
    };
  });

  const paired = pairs.filter((p) => p.status === 'paired');
  return {
    modelLabel: "The avoided cost and the compact comparison are a model built from the day's measured request sizes, not a second run (FR-09.3).",
    pairs,
    totals: {
      paired: paired.length,
      summaryCost: paired.reduce((n, p) => n + (p.summaryCost ?? 0), 0),
      continueCost: paired.reduce((n, p) => n + (p.continueCost ?? 0), 0),
      avoided: paired.reduce((n, p) => n + (p.avoided ?? 0), 0),
      net: paired.reduce((n, p) => n + (p.net ?? 0), 0),
    },
  };
}

/** Private strings of the day's hand-off records, for the report's leak check (FR-09.7). */
export function handoffSecrets(home: string, project: string, win: { from: number; to: number }): string[] {
  const key = handoffProjectKey(home, project);
  const out = new Set<string>([key]);
  for (const r of readHandoffRecords(home)) {
    if (r.project !== key) continue;
    if (at(r.at) < win.from - HANDOFF_PAIR_MS || at(r.at) >= win.to + HANDOFF_PAIR_MS) continue;
    out.add(r.handoffId);
    if (r.session) out.add(r.session);
  }
  return [...out];
}
