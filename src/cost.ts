import { RunRecord, Usage } from './records.js';

/**
 * Price weights relative to one fresh input token, the same for every current Claude model:
 * a cache write costs 1.25x (five-minute lifetime) or 2x (one hour), a cache read 0.1x, output 5x.
 */
export const WEIGHTS = { input: 1, write5m: 1.25, write1h: 2, read: 0.1, output: 5 } as const;

/** A usage's cost in input-token equivalents. */
export function inputEquivalents(u: Usage | null | undefined): number {
  if (!u) return 0;
  const w1h = Math.min(u.cacheWrite1h ?? 0, u.cacheWrite);
  return (
    u.input * WEIGHTS.input +
    (u.cacheWrite - w1h) * WEIGHTS.write5m +
    w1h * WEIGHTS.write1h +
    u.cacheRead * WEIGHTS.read +
    u.output * WEIGHTS.output
  );
}

/**
 * Dollars per input-token equivalent, from the records whose engine-reported cost is their own
 * (builds and runs that resume nothing), or null when there are none.
 */
export function usdPerEquivalent(records: RunRecord[]): number | null {
  let usd = 0;
  let eq = 0;
  for (const r of records) {
    if (typeof r.costUsd !== 'number' || !r.total) continue;
    usd += r.costUsd;
    eq += inputEquivalents(r.total);
  }
  return usd > 0 && eq > 0 ? usd / eq : null;
}

/**
 * A conservative estimate of what a fork saved against sending the packet fresh: the tokens its
 * first request read from cache, priced as plain input instead of a cache read. It leaves out the
 * cache-write premium a fresh session would also pay, so the real saving is larger (see bench/).
 */
export function forkSaving(r: RunRecord): number {
  return (r.first?.cacheRead ?? 0) * (WEIGHTS.input - WEIGHTS.read);
}
