import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

export interface CostUsage {
  input: number;
  cacheWrite: number;
  cacheRead: number;
}

/** One measured mode, shipped as package data (FR-11.3). */
export interface MeasuredMode {
  engineVersion: string;
  date: string;
  model: string;
  tools: string;
  /** All of FR-11.2 done (timed forks and the expiry check). */
  complete: boolean;
  needsWarmup: boolean;
  /** The base's first request: also what one run with the packet in front costs. */
  build: CostUsage;
  warmup: CostUsage | null;
  /** A task fork's first request: what it reads, and the base tail it rewrites. */
  fork: { cacheRead: number; tailWrite: number };
  readShare: number;
  note?: string;
}

export type MeasuredData = Record<string, Record<string, MeasuredMode>>;

/** Token-unit weights: input 1, 1-hour cache write 2, cache read 0.1. */
export const WEIGHTS = { input: 1, cacheWrite: 2, cacheRead: 0.1 };
/** A base pays when its path costs at most this much more than running without one. */
export const BREAK_EVEN_TOLERANCE = 0.1;

export function cost(u: CostUsage): number {
  return u.input * WEIGHTS.input + u.cacheWrite * WEIGHTS.cacheWrite + u.cacheRead * WEIGHTS.cacheRead;
}

/** The smallest number of uses for which a base pays (FR-04.3; architecture §6). */
export function breakEven(m: MeasuredMode, max = 100): number {
  const noBase = cost(m.build);
  const fixed = cost(m.build) + (m.warmup ? cost(m.warmup) : 0);
  const perFork = m.fork.cacheRead * WEIGHTS.cacheRead + m.fork.tailWrite * WEIGHTS.cacheWrite;
  for (let n = 1; n <= max; n++) {
    if (fixed + n * perFork <= (1 + BREAK_EVEN_TOLERANCE) * n * noBase) return n;
  }
  return max;
}

let cached: MeasuredData | undefined;

export function loadMeasured(): MeasuredData {
  if (process.env.FABER_CACHE_MEASURED) {
    return JSON.parse(fs.readFileSync(process.env.FABER_CACHE_MEASURED, 'utf8')) as MeasuredData;
  }
  if (cached) return cached;
  const here = path.dirname(fileURLToPath(import.meta.url));
  cached = JSON.parse(fs.readFileSync(path.resolve(here, '../../data/measured-modes.json'), 'utf8')) as MeasuredData;
  return cached;
}

export function measuredMode(engine: string, mode: string): MeasuredMode | undefined {
  return loadMeasured()[engine]?.[mode];
}

/** Defaults for an unmeasured mode: assume a warm-up is needed and a base pays from 2 uses. */
export function modePolicy(engine: string, mode: string): { needsWarmup: boolean; breakEven: number; measured: boolean } {
  const m = measuredMode(engine, mode);
  if (!m) return { needsWarmup: true, breakEven: 2, measured: false };
  return { needsWarmup: m.needsWarmup, breakEven: breakEven(m), measured: true };
}

export function major(version: string): string {
  return version.split('.')[0] ?? version;
}

/** Whether a mode has a completed measurement that passed the read-share bar (FR-11.3, FR-07.3). */
export function isModeVerified(engine: string, mode: string, bar = 0.9): boolean {
  const m = measuredMode(engine, mode);
  return Boolean(m && m.complete && m.readShare >= bar);
}
