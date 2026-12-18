import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WEIGHTS } from './cost.js';

/** Price ratios to one fresh input token (feature 07 FR-04.6). */
export interface PriceRatios {
  input: number;
  write5m: number;
  write1h: number;
  read: number;
  output: number;
}

export interface PriceFamily {
  family: string;
  /** Display name, e.g. "Opus 5.5". */
  label?: string;
  match: string[];
  /** Prompt size above which the family's list price rises (a list-price fact); stats use the base price. */
  priceStepAbove?: number;
  /** Dollars per million fresh input tokens; null when the family's list price is not in the table. */
  inputUsdPerMTok: number | null;
  ratios: PriceRatios;
}

/** The shipped, dated list-price table (feature 07 FR-05.1). */
export interface PriceTable {
  date: string;
  families: PriceFamily[];
}

/** Feature 01 FR-09.6 weights: the fallback when a model's prices are unknown. */
export const FALLBACK_RATIOS: PriceRatios = { ...WEIGHTS };

let cached: PriceTable | undefined;

export function loadPriceTable(): PriceTable {
  if (process.env.FABER_CACHE_PRICES) {
    return JSON.parse(fs.readFileSync(process.env.FABER_CACHE_PRICES, 'utf8')) as PriceTable;
  }
  if (cached) return cached;
  const here = path.dirname(fileURLToPath(import.meta.url));
  cached = JSON.parse(fs.readFileSync(path.resolve(here, '../../data/list-prices.json'), 'utf8')) as PriceTable;
  return cached;
}

export function priceFamily(model: string, table = loadPriceTable()): PriceFamily | null {
  const m = model.toLowerCase();
  return table.families.find((f) => f.match.some((s) => m.includes(s))) ?? null;
}

/** A model's own price ratios, or the feature 01 weights when the model is not in the table. */
export function modelRatios(model: string): PriceRatios {
  return priceFamily(model)?.ratios ?? FALLBACK_RATIOS;
}

/** Dollars per input-token equivalent at list price, or null when the model has no list price (FR-05.3). */
export function usdPerEquivalentAtList(model: string): number | null {
  const usd = priceFamily(model)?.inputUsdPerMTok;
  return typeof usd === 'number' && usd > 0 ? usd / 1_000_000 : null;
}

/** The family name shown on the card: the table's family, else the recorded model name. */
export function modelFamilyName(model: string): string {
  return priceFamily(model)?.family ?? model;
}
