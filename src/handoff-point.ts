/**
 * The hand-off point of one session (feature 08 FR-05.5 to FR-05.9): the context size at which moving
 * the task to a new session becomes cheaper than keeping it, from the cost model of the session-length
 * research note, `C* = B + sqrt(2 · R · d / r)` with no idle breaks.
 */

import { priceFamily, type PriceTable, loadPriceTable } from './prices.js';
import { formatTokens } from './statusline.js';

export type HandoffSurface = 'desktop' | 'terminal';

/** The point before a desktop session's first `Stop`, for old records, and the pre-v0.11 fixed value. */
export const FALLBACK_HANDOFF_POINT = 150_000;
/** Growth per request assumed until it is measured (FR-05.5). */
export const DEFAULT_GROWTH = 10_000;
/** Requests needed before the growth per request is measured (FR-05.5). */
export const MEASURED_FROM_REQUESTS = 4;
/** The growth part `C* - B` is kept in this range (FR-05.5). */
export const MIN_GROWTH_PART = 60_000;
export const MAX_GROWTH_PART = 200_000;
/** Summary and fork-notes sizes behind the cost of moving on (FR-05.5). */
export const SUMMARY_TOKENS = 4_000;
export const FORK_NOTES_TOKENS = 2_500;
/** A price step caps the point at this share of the step's prompt size (FR-05.6). */
export const PRICE_STEP_SHARE = 0.95;
/** Ratios for a model not in the price table (FR-05.5). */
export const UNKNOWN_MODEL_RATIOS = { read: 0.1, write1h: 2, output: 5 } as const;

export interface PriceStep {
  /** Prompt size above which the family's price rises. */
  above: number;
  /** Short family name for the warning, e.g. "Haiku". */
  name: string;
}

export interface HandoffPoint {
  /** Context size at which the warning shows. */
  point: number;
  /** How the point was worked out. */
  source: 'computed' | 'settings' | 'fallback';
  /** True while the growth per request is not measured yet (fewer than four requests). */
  estimate: boolean;
  /** Set when a price step capped the point. */
  cap: PriceStep | null;
  /** Inputs, for the band's details (computed points only). */
  start: number | null;
  growth: number | null;
  modelLabel: string | null;
}

export interface HandoffInputs {
  /** `B`: the context of the session's first own request, or of its last restart. */
  start: number;
  /** `n`: the session's own requests since the start or last restart, the start's request included. */
  requests: number;
  /** `C`: the current context. */
  current: number;
  /** Model of the latest request; null when unknown. */
  model: string | null;
  surface: HandoffSurface;
}

/** A `handoffWarnAt` setting that is a positive whole number, else null (FR-05.9). */
export function parseHandoffWarnAt(v: unknown): number | null {
  return typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : null;
}

/** The family's price step, or null when the model is unknown or has none (FR-05.6). */
export function priceStepFor(model: string | null, table: PriceTable = loadPriceTable()): PriceStep | null {
  if (!model) return null;
  const f = priceFamily(model, table);
  const above = f?.priceStepAbove;
  if (!f || typeof above !== 'number' || !(above > 0)) return null;
  return { above, name: shortFamilyName(f.label ?? f.family) };
}

/** Every family's price step, for the desktop band's fallback before the first `Stop` (FR-05.7). */
export function priceStepTable(table: PriceTable = loadPriceTable()): { match: string[]; above: number; name: string }[] {
  const out: { match: string[]; above: number; name: string }[] = [];
  for (const f of table.families) {
    if (typeof f.priceStepAbove === 'number' && f.priceStepAbove > 0) {
      out.push({ match: f.match, above: f.priceStepAbove, name: shortFamilyName(f.label ?? f.family) });
    }
  }
  return out;
}

function shortFamilyName(label: string): string {
  const named = label.replace(/^claude-/, '').split(/[\s-]/)[0] ?? label;
  return named.charAt(0).toUpperCase() + named.slice(1);
}

/** Rounded to the nearest 5K, a half rounding up (FR-05.5). */
export function roundTo5K(n: number): number {
  return Math.floor(n / 5_000 + 0.5) * 5_000;
}

function capAt(step: PriceStep): number {
  return Math.round(step.above * PRICE_STEP_SHARE);
}

/** The cost of moving on, in input-token units (FR-05.5). */
export function moveOnCost(model: string | null, surface: HandoffSurface, table: PriceTable = loadPriceTable()): number {
  const r = (model ? priceFamily(model, table)?.ratios : null) ?? UNKNOWN_MODEL_RATIOS;
  const summary = (r.output + r.write1h) * SUMMARY_TOKENS;
  return surface === 'desktop' ? summary + r.write1h * FORK_NOTES_TOKENS : summary;
}

/** The computed hand-off point of a session (FR-05.5, FR-05.6). */
export function computeHandoffPoint(inp: HandoffInputs, table: PriceTable = loadPriceTable()): HandoffPoint {
  const family = inp.model ? priceFamily(inp.model, table) : null;
  const read = family?.ratios.read ?? UNKNOWN_MODEL_RATIOS.read;
  const estimate = inp.requests < MEASURED_FROM_REQUESTS;
  const growth = estimate ? DEFAULT_GROWTH : Math.max(0, (inp.current - inp.start) / (inp.requests - 1));
  const raw = Math.sqrt((2 * moveOnCost(inp.model, inp.surface, table) * growth) / read);
  const part = Math.min(MAX_GROWTH_PART, Math.max(MIN_GROWTH_PART, raw));
  let point = roundTo5K(inp.start + part);
  const step = priceStepFor(inp.model, table);
  let cap: PriceStep | null = null;
  if (step && point > capAt(step)) {
    point = capAt(step);
    cap = step;
  }
  return {
    point,
    source: 'computed',
    estimate: estimate && !cap,
    cap,
    start: inp.start,
    growth,
    modelLabel: family?.label ?? inp.model,
  };
}

/** A developer's fixed `handoffWarnAt` (FR-05.1): it replaces the computed point, the cap included. */
export function settingsHandoffPoint(fixed: number): HandoffPoint {
  return { point: fixed, source: 'settings', estimate: false, cap: null, start: null, growth: null, modelLabel: null };
}

/** 150K, capped by the model's price step when it has one (FR-05.7). */
export function fallbackHandoffPoint(model: string | null, table: PriceTable = loadPriceTable()): HandoffPoint {
  const step = priceStepFor(model, table);
  const capped = step !== null && capAt(step) < FALLBACK_HANDOFF_POINT;
  return {
    point: capped ? capAt(step) : FALLBACK_HANDOFF_POINT,
    source: 'fallback',
    estimate: !capped,
    cap: capped ? step : null,
    start: null,
    growth: null,
    modelLabel: null,
  };
}

/**
 * `B` and `n` from the sizes of a session's own requests in order (FR-05.5): a request smaller than the
 * start (a `/compact`, or a `/clear` that keeps the session ID) restarts the session from it.
 */
export function startFromRequestSizes(sizes: number[]): { start: number; requests: number } | null {
  let start: number | null = null;
  let requests = 0;
  for (const s of sizes) {
    if (!(s > 0)) continue;
    if (start === null || s < start) {
      start = s;
      requests = 1;
    } else {
      requests += 1;
    }
  }
  return start === null ? null : { start, requests };
}

/** "Haiku price rises above 100K" (FR-05.6). */
export function capWords(step: PriceStep): string {
  return `${step.name} price rises above ${formatTokens(step.above)}`;
}

/** How the point was worked out, for the desktop band (FR-05.8); empty for the fallback with no cap. */
export function handoffDetails(hp: HandoffPoint): string {
  if (hp.source === 'settings') return 'set in settings';
  if (hp.cap) return capWords(hp.cap);
  if (hp.source === 'fallback') return '';
  const parts = [`start ${formatTokens(hp.start ?? 0)}`, `+${formatTokens(hp.growth ?? 0)} a request`];
  if (hp.modelLabel) parts.push(hp.modelLabel);
  return parts.join(', ');
}
