import { spawn } from 'node:child_process';
import { Config, Profile, READ_ONLY, cacheHome, loadConfig, projectConfig, resolveProfile, resolveProject } from './config.js';
import {
  EngineRun,
  Mode,
  RunOptions,
  WARMUP_MESSAGE,
  claudeBin,
  claudeVersion,
  keyBits,
  modeRefusal,
  openArgs,
  lastForkActivity,
  runClaude,
} from './engines/claude.js';
import { agyKeyBits, agyVersion, runAgy, UNVERIFIED_MESSAGE } from './engines/agy.js';
import { KeyParts, keyOf, keyParts } from './key.js';
import { acquire, unlock } from './lock.js';
import { isModeVerified, modePolicy } from './measured.js';
import { Packet, baseMessage, buildPacket, packetInFront } from './packet.js';
import { appendRecord, RunRecord, Usage } from './records.js';
import { BaseEntry, Registry } from './registry.js';

export const ENGINES = ['claude', 'agy', 'codex'] as const;
export type Engine = (typeof ENGINES)[number];

export class CacheError extends Error {}

export interface Context {
  home: string;
  config: Config;
  now: () => number;
  runner: (opts: RunOptions) => Promise<EngineRun>;
  log: (msg: string) => void;
  /** Latest activity of sessions forked from a base outside faber-cache's own runs (open sessions). */
  forkActivity: (entry: BaseEntry) => number | null;
}

function defaultForkActivity(entry: BaseEntry): number | null {
  if (entry.engine !== 'claude') return null;
  const sessions = [entry.warmSession, entry.baseSession].filter((s): s is string => !!s);
  return lastForkActivity(entry.project, sessions, entry.lastRead);
}

function defaultRunner(opts: RunOptions): Promise<EngineRun> {
  return opts.engine === 'agy' ? runAgy(opts) : runClaude(opts);
}

export function defaultContext(overrides: Partial<Context> = {}): Context {
  const home = overrides.home ?? cacheHome();
  return {
    home,
    config: overrides.config ?? loadConfig(home),
    now: overrides.now ?? (() => Date.now()),
    runner: overrides.runner ?? defaultRunner,
    log: overrides.log ?? ((msg) => process.stderr.write(`faber-cache: ${msg}\n`)),
    forkActivity: overrides.forkActivity ?? defaultForkActivity,
  };
}

export interface TaskRequest {
  project: string;
  profile?: string;
  mode?: Mode;
  engine?: string;
  model?: string;
  /** Expected uses of the base (FR-04.3); omitted means "unknown" (FR-04.4). */
  uses?: number;
  /** The MCP path: always the read-only profile (FR-08.4). */
  forceReadOnly?: boolean;
  maxTurns?: number;
  signal?: AbortSignal;
  onSpawn?: (pid: number) => void;
}

export interface TaskResult {
  task: string;
  reply: string;
  ok: boolean;
  error?: string;
  record: RunRecord;
}

interface Prepared {
  projectDir: string;
  engine: Engine;
  engineVersion: string;
  mode: Mode;
  profileName: string;
  profile: Profile;
  model: string;
  packet: Packet;
  key: string;
  parts: Record<string, unknown>;
  needsWarmup: boolean;
  breakEven: number;
}

function checkEngine(engine: string | undefined): Engine {
  const e = (engine ?? 'claude') as Engine;
  if (!ENGINES.includes(e)) throw new CacheError(`unknown engine "${engine}"; known: ${ENGINES.join(', ')}`);
  if (e === 'codex') {
    throw new CacheError('the codex adapter is not built yet (planned for a later release, unverified until measured); use --engine claude or --engine agy');
  }
  return e;
}

/** Packet, key and policy for a request; refuses before any engine starts (FR-01.5, FR-01.6). */
export function prepare(ctx: Context, req: TaskRequest, defaultMode: Mode = 'fixed', defaultProfile?: string): Prepared {
  const projectDir = resolveProject(req.project);
  const engine = checkEngine(req.engine);
  const { name: profileName, profile } = resolveProfile(ctx.config, projectDir, req.profile ?? defaultProfile, req.forceReadOnly);
  const packet = buildPacket(ctx.config, projectDir);

  if (engine === 'agy') {
    const mode = req.mode ?? 'prefix';
    if (mode !== 'prefix') throw new CacheError(`unknown mode "${mode}" for agy; agy only supports prefix mode`);
    const engineVersion = agyVersion();
    if (!engineVersion) throw new CacheError('Antigravity CLI is not installed or not on PATH (`agy --version` failed)');
    const model = req.model ?? 'default';
    const kp: KeyParts = {
      engine,
      engineVersion,
      model,
      mode,
      profile: profileName,
      tools: profile.tools,
      permissionMode: profile.permissionMode,
      ...agyKeyBits(),
    };
    return {
      projectDir,
      engine,
      engineVersion,
      mode,
      profileName,
      profile,
      model,
      packet,
      key: keyOf(kp, packet),
      parts: keyParts(kp, packet),
      needsWarmup: false,
      breakEven: 1,
    };
  }

  const mode = req.mode ?? defaultMode;
  if (mode !== 'fixed' && mode !== 'default') throw new CacheError(`unknown mode "${mode}"; use fixed or default`);
  const refusal = modeRefusal(mode);
  if (refusal) throw new CacheError(refusal);
  const model = req.model ?? projectConfig(ctx.config, projectDir).model ?? ctx.config.model;
  const engineVersion = claudeVersion();
  if (!engineVersion) throw new CacheError('Claude Code is not installed or not on PATH (`claude --version` failed)');
  const kp: KeyParts = {
    engine,
    engineVersion,
    model,
    mode,
    profile: profileName,
    tools: profile.tools,
    permissionMode: profile.permissionMode,
    ...keyBits(mode),
  };
  const policy = modePolicy(engine, mode);
  return {
    projectDir,
    engine,
    engineVersion,
    mode,
    profileName,
    profile,
    model,
    packet,
    key: keyOf(kp, packet),
    parts: keyParts(kp, packet),
    needsWarmup: policy.needsWarmup,
    breakEven: policy.breakEven,
  };
}

function effectiveLastRead(ctx: Context, entry: BaseEntry): number {
  return Math.max(entry.lastRead, ctx.forkActivity(entry) ?? 0);
}

export function isFresh(ctx: Context, entry: BaseEntry | undefined): entry is BaseEntry {
  if (!entry) return false;
  const maxAge = (ctx.config.lifetimeMin - ctx.config.marginMin) * 60_000;
  if (ctx.now() - entry.lastRead <= maxAge) return true;
  // An interactive fork reads the base on every request, so its last activity counts as a read.
  return ctx.now() - effectiveLastRead(ctx, entry) <= maxAge;
}

function prefixOf(u: Usage | null): number {
  return u ? u.input + u.cacheWrite + u.cacheRead : 0;
}

function record(ctx: Context, p: Prepared, fields: Partial<RunRecord> & Pick<RunRecord, 'kind' | 'base' | 'outcome'>): RunRecord {
  const rec: RunRecord = {
    at: new Date(ctx.now()).toISOString(),
    project: p.projectDir,
    profile: p.profileName,
    mode: p.mode,
    engine: p.engine,
    engineVersion: p.engineVersion,
    model: p.model,
    tools: p.profile.tools ? p.profile.tools.join(',') : 'all',
    key: p.key,
    fromSession: null,
    session: null,
    first: null,
    total: null,
    refPrefix: null,
    readShare: null,
    ownTokens: null,
    cacheMiss: false,
    ...fields,
  };
  appendRecord(ctx.home, rec);
  return rec;
}

type BaseOutcome = { entry: BaseEntry } | { fallback: 'lock-timeout' | 'warmup-failed' };

/** Build (and warm) a key's base under its lock, or return the fresh one (FR-02, FR-03). */
async function ensureBase(ctx: Context, p: Prepared, req: TaskRequest, force = false): Promise<BaseOutcome> {
  const reg = new Registry(ctx.home);
  const lockFile = reg.keyLock(p.key);
  if (!(await acquire(lockFile, ctx.config.limits.lockWaitSec * 1000))) {
    ctx.log(`lock wait for ${p.key} timed out; running with no base`);
    return { fallback: 'lock-timeout' };
  }
  try {
    const existing = reg.get(p.key);
    if (!force && isFresh(ctx, existing)) return { entry: existing };
    const common = { engine: p.engine, mode: p.mode, profile: p.profile, model: p.model, cwd: p.projectDir, signal: req.signal, onSpawn: req.onSpawn };
    const built = await ctx.runner({ ...common, stdin: baseMessage(p.packet) });
    record(ctx, p, {
      kind: 'build',
      base: 'with-base',
      session: built.session,
      first: built.first,
      total: built.total,
      costUsd: built.costUsd ?? null,
      refPrefix: prefixOf(built.first),
      outcome: built.ok ? 'ok' : built.stopped ? 'stopped' : 'error',
      error: built.error,
    });
    if (!built.ok || !built.session) throw new CacheError(`building the base failed: ${built.error ?? 'no session id'}`);
    let warm: string | null = null;
    let refPrefix = prefixOf(built.first);
    if (p.needsWarmup) {
      for (let attempt = 1; attempt <= 2 && !warm; attempt++) {
        const w = await ctx.runner({ ...common, stdin: WARMUP_MESSAGE, resume: built.session });
        record(ctx, p, {
          kind: 'warmup',
          base: 'with-base',
          fromSession: built.session,
          session: w.session,
          first: w.first,
          total: w.total,
          refPrefix: prefixOf(w.first),
          outcome: w.ok ? 'ok' : w.stopped ? 'stopped' : 'error',
          error: w.error,
          attempt,
        });
        if (w.ok && w.session) {
          warm = w.session;
          refPrefix = prefixOf(w.first);
        } else if (w.stopped) {
          break;
        }
      }
      if (!warm) {
        ctx.log(`warm-up failed twice on base ${built.session}; nothing registered, running with no base`);
        return { fallback: 'warmup-failed' };
      }
    }
    const now = ctx.now();
    const entry: BaseEntry = {
      key: p.key,
      project: p.projectDir,
      profile: p.profileName,
      mode: p.mode,
      engine: p.engine,
      engineVersion: p.engineVersion,
      model: p.model,
      baseSession: built.session,
      warmSession: warm,
      created: now,
      lastRead: now,
      uses: 0,
      refPrefix,
      parts: p.parts,
    };
    reg.put(entry);
    return { entry };
  } finally {
    unlock(lockFile);
  }
}

async function runNoBase(ctx: Context, p: Prepared, req: TaskRequest, task: string, base: string): Promise<TaskResult> {
  const out = await ctx.runner({
    engine: p.engine,
    mode: p.mode,
    profile: p.profile,
    model: p.model,
    cwd: p.projectDir,
    stdin: packetInFront(p.packet, task),
    maxTurns: req.maxTurns,
    signal: req.signal,
    onSpawn: req.onSpawn,
  });
  const rec = record(ctx, p, {
    kind: 'run',
    base,
    session: out.session,
    first: out.first,
    total: out.total,
    costUsd: out.costUsd ?? null,
    ownTokens: out.first ? out.first.input + out.first.cacheWrite : null,
    outcome: out.ok ? 'ok' : out.stopped ? 'stopped' : 'error',
    error: out.error,
    task: task.slice(0, 120),
  });
  return { task, reply: out.reply, ok: out.ok, error: out.error, record: rec };
}

/** Prefix-mode run (FR-07.3, AC-26, AC-27): packet first, no base session stored. */
async function runPrefix(ctx: Context, p: Prepared, req: TaskRequest, task: string): Promise<TaskResult> {
  const verified = isModeVerified(p.engine, p.mode, ctx.config.bar);
  const unverified = !verified;
  if (unverified) ctx.log(UNVERIFIED_MESSAGE);
  const out = await ctx.runner({
    engine: p.engine,
    mode: p.mode,
    profile: p.profile,
    model: p.model,
    cwd: p.projectDir,
    stdin: packetInFront(p.packet, task),
    maxTurns: req.maxTurns,
    signal: req.signal,
    onSpawn: req.onSpawn,
  });
  const refPrefix = prefixOf(out.first);
  const share = out.first && refPrefix > 0 ? Math.round((out.first.cacheRead / refPrefix) * 1000) / 1000 : null;
  const miss = out.ok && verified && share !== null && share < ctx.config.bar;
  if (miss) ctx.log(`cache miss: prefix run read ${out.first?.cacheRead} of ${refPrefix} tokens (${Math.round((share ?? 0) * 100)}%)`);
  const rec = record(ctx, p, {
    kind: 'run',
    base: 'prefix',
    fromSession: null,
    session: out.session,
    first: out.first,
    total: out.total,
    costUsd: out.costUsd ?? null,
    refPrefix: refPrefix || null,
    readShare: share,
    ownTokens: out.first ? out.first.input + out.first.cacheWrite : null,
    cacheMiss: miss,
    outcome: out.ok ? 'ok' : out.stopped ? 'stopped' : 'error',
    error: out.error,
    task: task.slice(0, 120),
    ...(unverified ? { unverified: true, note: UNVERIFIED_MESSAGE } : {}),
  });
  return { task, reply: out.reply, ok: out.ok, error: out.error, record: rec };
}

async function runFork(ctx: Context, p: Prepared, req: TaskRequest, task: string, entry: BaseEntry, retried = false): Promise<TaskResult> {
  const from = entry.warmSession ?? entry.baseSession;
  const out = await ctx.runner({
    engine: p.engine,
    mode: p.mode,
    profile: p.profile,
    model: p.model,
    cwd: p.projectDir,
    stdin: task,
    resume: from,
    maxTurns: req.maxTurns,
    signal: req.signal,
    onSpawn: req.onSpawn,
  });
  const reg = new Registry(ctx.home);
  if (out.resumeError && !retried) {
    // FR-03.5: the engine cannot resume the session; replace the entry and fork the new base.
    ctx.log(`session ${from} can no longer be resumed; rebuilding the base`);
    reg.forget(p.key);
    const rebuilt = await ensureBase(ctx, p, req, true);
    if ('fallback' in rebuilt) return runNoBase(ctx, p, req, task, rebuilt.fallback);
    return runFork(ctx, p, req, task, rebuilt.entry, true);
  }
  if (out.ok) reg.touch(p.key, ctx.now());
  const share = out.first && entry.refPrefix ? Math.round((out.first.cacheRead / entry.refPrefix) * 1000) / 1000 : null;
  const miss = out.ok && share !== null && share < ctx.config.bar;
  if (miss) ctx.log(`cache miss: the fork read ${out.first?.cacheRead} of ${entry.refPrefix} prefix tokens (${Math.round((share ?? 0) * 100)}%)`);
  const rec = record(ctx, p, {
    kind: 'run',
    base: 'with-base',
    fromSession: from,
    session: out.session,
    first: out.first,
    total: out.total,
    refPrefix: entry.refPrefix,
    readShare: share,
    ownTokens: out.first ? out.first.input + out.first.cacheWrite : null,
    cacheMiss: miss,
    outcome: out.ok ? 'ok' : out.stopped ? 'stopped' : 'error',
    error: out.error,
    task: task.slice(0, 120),
  });
  return { task, reply: out.reply, ok: out.ok, error: out.error, record: rec };
}

/** One task (FR-05.1): fork a fresh base, build one when it pays, or run with the packet in front. */
export async function runTask(ctx: Context, req: TaskRequest, task: string): Promise<TaskResult> {
  const p = prepare(ctx, req);
  if (p.mode === 'prefix') return runPrefix(ctx, p, req, task);
  const reg = new Registry(ctx.home);
  const entry = reg.get(p.key);
  if (isFresh(ctx, entry)) return runFork(ctx, p, req, task, entry);

  let build: boolean;
  if (req.uses !== undefined) {
    build = req.uses >= p.breakEven;
  } else if (p.breakEven <= 1) {
    build = true;
  } else {
    const seen = reg.seenAt(p.key);
    build = seen !== undefined && ctx.now() - seen <= ctx.config.lifetimeMin * 60_000;
    if (!build) reg.markSeen(p.key, ctx.now());
  }
  if (!build) return runNoBase(ctx, p, req, task, 'no-base');
  const got = await ensureBase(ctx, p, req);
  if ('fallback' in got) return runNoBase(ctx, p, req, task, got.fallback);
  return runFork(ctx, p, req, task, got.entry);
}

/** A fan-out (FR-05.3): build and warm once, then fork every task with a parallel limit. */
export async function runTasks(ctx: Context, req: TaskRequest, tasks: string[]): Promise<TaskResult[]> {
  if (tasks.length === 0) return [];
  const p = prepare(ctx, req);
  if (p.mode === 'prefix') {
    const results: TaskResult[] = new Array(tasks.length);
    let next = 0;
    const worker = async () => {
      while (next < tasks.length) {
        const i = next++;
        results[i] = await runPrefix(ctx, p, req, tasks[i]);
      }
    };
    const width = Math.max(1, Math.min(ctx.config.limits.parallel, tasks.length));
    await Promise.all(Array.from({ length: width }, worker));
    return results;
  }
  const got = await ensureBase(ctx, p, req);
  const results: TaskResult[] = new Array(tasks.length);
  let next = 0;
  const worker = async () => {
    while (next < tasks.length) {
      const i = next++;
      results[i] = 'fallback' in got
        ? await runNoBase(ctx, p, req, tasks[i], got.fallback)
        : await runFork(ctx, p, req, tasks[i], got.entry);
    }
  };
  const width = Math.max(1, Math.min(ctx.config.limits.parallel, tasks.length));
  await Promise.all(Array.from({ length: width }, worker));
  return results;
}

/** `faber-cache warm` (FR-04.5): one build ahead of a batch, never a schedule. */
export async function warm(ctx: Context, req: TaskRequest): Promise<BaseEntry> {
  if (req.engine === 'agy') {
    throw new CacheError('agy runs in prefix mode and has no base session to warm; run tasks directly with --engine agy');
  }
  const p = prepare(ctx, req, 'fixed');
  const got = await ensureBase(ctx, p, req);
  if ('fallback' in got) throw new CacheError(`no base built: ${got.fallback}`);
  return got.entry;
}

function shellQuote(s: string): string {
  return /^[A-Za-z0-9_./:=,@+-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`;
}

export interface OpenPlan {
  cwd: string;
  bin: string;
  args: string[];
  command: string;
  entry: BaseEntry;
  prepared: Prepared;
}

function refuseNoFork(engine: string | undefined): void {
  if (engine === 'agy') throw new CacheError('agy has no fork, so there is no interactive open for it (FR-06.4)');
  if (engine === 'codex') throw new CacheError('the Codex adapter is not in v0.1; interactive open needs its fork, unverified until measured');
}

/** The interactive fork of the warm default-prompt base, built first if needed (FR-06.1). */
export async function planOpen(ctx: Context, req: TaskRequest): Promise<OpenPlan> {
  refuseNoFork(req.engine);
  const p = prepare(ctx, req, 'default', 'interactive');
  const got = await ensureBase(ctx, p, req);
  if ('fallback' in got) throw new CacheError(`no base to open: ${got.fallback}`);
  const session = got.entry.warmSession ?? got.entry.baseSession;
  const bin = claudeBin();
  const args = openArgs(p.mode, p.profile, p.model, session);
  const command = `cd ${shellQuote(p.projectDir)} && ${[bin, ...args].map(shellQuote).join(' ')}`;
  return { cwd: p.projectDir, bin, args, command, entry: got.entry, prepared: p };
}

/** Launch the interactive fork in this terminal (FR-06.3): last read updated, one open record. */
export async function launchOpen(ctx: Context, plan: OpenPlan): Promise<number> {
  const reg = new Registry(ctx.home);
  reg.touch(plan.entry.key, ctx.now());
  record(ctx, plan.prepared, {
    kind: 'open',
    base: 'with-base',
    fromSession: plan.entry.warmSession ?? plan.entry.baseSession,
    refPrefix: plan.entry.refPrefix,
    outcome: 'ok',
  });
  return new Promise((resolve) => {
    const child = spawn(plan.bin, plan.args, { cwd: plan.cwd, stdio: 'inherit' });
    child.on('error', () => resolve(1));
    child.on('close', (code) => resolve(code ?? 0));
  });
}

export interface StatusRow {
  key: string;
  engine: string;
  profile: string;
  mode: string;
  model: string;
  engineVersion: string;
  fresh: boolean;
  uses: number;
  lastReadMinAgo: number;
  warm: boolean;
  current: boolean;
}

/** `faber-cache status` (FR-12.2): the current key and every registered base of the project. */
export function status(ctx: Context, req: TaskRequest): { project: string; currentKey: string; rows: StatusRow[] } {
  const p = prepare(ctx, req);
  const bases = new Registry(ctx.home).load().bases;
  const maxAge = (ctx.config.lifetimeMin - ctx.config.marginMin) * 60_000;
  const rows = Object.values(bases)
    .filter((e) => e.project === p.projectDir)
    .map((e) => {
      const lastRead = effectiveLastRead(ctx, e);
      return {
        key: e.key,
        engine: e.engine,
        profile: e.profile,
        mode: e.mode,
        model: e.model,
        engineVersion: e.engineVersion,
        fresh: ctx.now() - lastRead <= maxAge,
        uses: e.uses,
        lastReadMinAgo: Math.round((ctx.now() - lastRead) / 6000) / 10,
        warm: e.warmSession !== null,
        current: e.key === p.key,
        _lastRead: lastRead,
      };
    })
    .sort((a, b) => b._lastRead - a._lastRead)
    .map(({ _lastRead: _, ...row }) => row);
  return { project: p.projectDir, currentKey: p.key, rows };
}

export interface AgyMeasurementRun {
  index: number;
  delayMin: number;
  at: string;
  ok: boolean;
  session: string | null;
  first: Usage | null;
  total: Usage | null;
  refPrefix: number | null;
  readShare: number | null;
  error?: string;
}

export interface AgyMeasurementResult {
  engine: 'agy';
  mode: 'prefix';
  engineVersion: string;
  model: string;
  date: string;
  runs: AgyMeasurementRun[];
  passed: boolean;
  meanReadShare: number | null;
}

/** FR-11.5 / AC-57: three independent single-turn agy runs with the same packet at 0, 1 and 10 min. */
export async function measureAgy(
  ctx: Context,
  req: Omit<TaskRequest, 'engine' | 'mode'>,
  opts: { delaysMin?: number[]; sleep?: (ms: number) => Promise<void> } = {},
): Promise<AgyMeasurementResult> {
  const delaysMin = opts.delaysMin ?? [0, 1, 10];
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((res) => setTimeout(res, ms)));
  const fullReq: TaskRequest = { ...req, engine: 'agy', mode: 'prefix' };
  const p = prepare(ctx, fullReq);
  const prompts = [
    'Reply with the single word: ready',
    'Reply with the single word: check-one',
    'Reply with the single word: check-two',
  ];
  const runs: AgyMeasurementRun[] = [];
  for (let i = 0; i < delaysMin.length; i++) {
    const waitMin = i === 0 ? delaysMin[0] : Math.max(0, delaysMin[i] - delaysMin[i - 1]);
    if (waitMin > 0) await sleep(waitMin * 60_000);
    const res = await runPrefix(ctx, p, fullReq, prompts[i] ?? `Reply with the single word: check-${i}`);
    runs.push({
      index: i + 1,
      delayMin: delaysMin[i],
      at: res.record.at,
      ok: res.ok,
      session: res.record.session,
      first: res.record.first,
      total: res.record.total,
      refPrefix: res.record.refPrefix,
      readShare: res.record.readShare,
      error: res.error,
    });
  }
  const later = runs.slice(1).filter((r) => r.ok && r.readShare !== null);
  const meanReadShare = later.length
    ? Math.round((later.reduce((sum, r) => sum + (r.readShare ?? 0), 0) / later.length) * 1000) / 1000
    : null;
  const passed = runs.length >= 3 && later.length === runs.length - 1 && later.every((r) => (r.readShare ?? 0) >= ctx.config.bar);
  return {
    engine: 'agy',
    mode: 'prefix',
    engineVersion: p.engineVersion,
    model: p.model,
    date: new Date(ctx.now()).toISOString().slice(0, 10),
    runs,
    passed,
    meanReadShare,
  };
}

export { READ_ONLY };
