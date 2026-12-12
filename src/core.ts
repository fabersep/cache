import { spawn } from 'node:child_process';
import { binCommand } from './bin.js';
import { Config, Profile, READ_ONLY, cacheHome, loadConfig, projectConfig, resolveProfile, resolveProject } from './config.js';
import { inputEquivalents, WEIGHTS } from './cost.js';
import {
  EngineRun,
  Mode,
  Route,
  RunOptions,
  WARMUP_MESSAGE,
  claudeBin,
  claudeLoginId,
  claudeVersion,
  keyBits,
  modeRefusal,
  openArgs,
  scanForkActivity,
  runClaude,
  systemPromptOpenArgs,
  developerHasStatusLine,
  HANDOFF_STATUS_LINE,
  systemPromptSettingsFingerprint,
} from './engines/claude.js';
import { agyKeyBits, agyVersion, runAgy, UNVERIFIED_MESSAGE } from './engines/agy.js';
import {
  KeyParts,
  SystemPromptKeyParts,
  diffSystemPromptKeyParts,
  keyOf,
  keyParts,
  systemPromptKeyOf,
} from './key.js';
import { acquire, unlock } from './lock.js';
import { isModeVerified, modePolicy } from './measured.js';
import { Packet, baseMessage, buildPacket, packetInFront, renderPacket } from './packet.js';
import { appendRecord, ChurnWarning, computePacketChurn, readPacketRecords, readRecords, RecordKind, RunRecord, Usage } from './records.js';
import { BaseEntry, Registry } from './registry.js';
import {
  defaultKeepWarm,
  DESKTOP_HEARTBEAT_STALE_MS,
  DesktopBaseRecord,
  DesktopBaseRegistry,
  baseSessionTokens,
  DesktopCostEstimate,
  estimateDesktopKeepWarmCost,
} from './desktop-base.js';
import { cleanupHandoffs } from './handoff.js';
import {
  forkEntry,
  Health,
  HealthStore,
  judgeSystemPromptRequest,
  systemPromptEntry,
  versionChangeHealth,
} from './health.js';
import { developerExportsTelemetry, startTelemetryReceiver, TelemetryReceiver } from './telemetry.js';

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

function defaultForkActivity(home: string): (entry: BaseEntry) => number | null {
  return (entry) => {
    if (entry.engine !== 'claude') return null;
    const sessions = [entry.warmSession, entry.baseSession].filter((s): s is string => !!s);
    const scan = scanForkActivity(entry.project, sessions, entry.lastRead);
    // Feature 09 FR-03.2: files none of which names a parent, while forks of this base exist, mean the
    // session file format changed; the base is unknown, not "no activity".
    const store = new HealthStore(home);
    const id = forkEntry(entry.key);
    if (scan.format === 'unrecognized' && (entry.uses > 0 || entry.warmSession)) {
      if (store.get(id)?.state !== 'unknown') {
        const version = claudeVersion() ?? 'unknown';
        store.set(
          id,
          {
            state: 'unknown',
            cause: `session file format not recognized for Claude Code version ${version}`,
            advice: 'fork activity outside faber-cache runs is not counted; update faber-cache',
            at: new Date().toISOString(),
            evidence: { claudeVersion: version, sessionFiles: scan.files },
          },
          entry.project,
        );
      }
    } else if (scan.format === 'ok' && store.get(id)?.state === 'unknown') {
      store.clear(id);
    }
    return scan.latest;
  };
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
    forkActivity: overrides.forkActivity ?? defaultForkActivity(home),
  };
}

export interface TaskRequest {
  project: string;
  profile?: string;
  /** Execution route for Claude Code: `system-prompt` (default) or `fork` (feature 01). */
  route?: Route;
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
  /** The entry's health after the run, when not ok (feature 09 FR-05.1). */
  health?: Health | null;
}

interface Prepared {
  projectDir: string;
  engine: Engine;
  engineVersion: string;
  route: Route | 'prefix';
  mode: Mode;
  profileName: string;
  profile: Profile;
  model: string;
  packet: Packet;
  key: string;
  parts: Record<string, unknown>;
  systemPromptKeyParts?: SystemPromptKeyParts;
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

  if (engine === 'agy') {
    const packet = buildPacket(ctx.config, projectDir, { devExcludes: [] });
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
      route: 'prefix',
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

  const route: Route = req.route ?? 'system-prompt';
  if (route !== 'system-prompt' && route !== 'fork') {
    throw new CacheError(`unknown route "${String(route)}"; use system-prompt or fork`);
  }

  const packet = buildPacket(ctx.config, projectDir);
  const model = req.model ?? projectConfig(ctx.config, projectDir).model ?? ctx.config.model;
  const engineVersion = claudeVersion();
  if (!engineVersion) throw new CacheError('Claude Code is not installed or not on PATH (`claude --version` failed)');

  if (route === 'system-prompt') {
    if (req.mode !== undefined && req.mode !== 'system-prompt') {
      throw new CacheError(`--mode "${req.mode}" applies to --route fork only`);
    }
    const spParts: SystemPromptKeyParts = {
      route: 'system-prompt',
      engine,
      engineVersion,
      model,
      packetHash: packet.hash,
      profile: profileName,
      tools: profile.tools,
      permissionMode: profile.permissionMode,
      settingsFingerprint: systemPromptSettingsFingerprint(projectDir),
      login: claudeLoginId(),
    };
    return {
      projectDir,
      engine,
      engineVersion,
      route: 'system-prompt',
      mode: 'system-prompt',
      profileName,
      profile,
      model,
      packet,
      key: systemPromptKeyOf(spParts),
      parts: { ...spParts },
      systemPromptKeyParts: spParts,
      needsWarmup: false,
      breakEven: 1,
    };
  }

  const mode = req.mode ?? defaultMode;
  if (mode !== 'fixed' && mode !== 'default') throw new CacheError(`unknown mode "${mode}"; use fixed or default`);
  const refusal = modeRefusal(mode);
  if (refusal) throw new CacheError(refusal);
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
    route: 'fork',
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
    ...(p.route === 'system-prompt' || p.route === 'fork' ? { route: p.route } : {}),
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
  if (rec.route === 'system-prompt' && rec.first && rec.kind !== 'build') judgeSystemPrompt(ctx, p, rec);
  appendRecord(ctx.home, rec);
  return rec;
}

/** Feature 09 FR-02.1, FR-02.3: set or clear the key's state from this request; the record keeps it. */
function judgeSystemPrompt(ctx: Context, p: Prepared, rec: RunRecord): void {
  const store = new HealthStore(ctx.home);
  const id = systemPromptEntry(p.key);
  const verdict = judgeSystemPromptRequest({
    earlier: readRecords(ctx.home).filter((r) => r.key === p.key),
    current: rec,
    packetTokens: Math.ceil(p.packet.bytes / 4),
    lifetimeMs: ctx.config.lifetimeMin * 60_000,
  });
  if (verdict.kind === 'broken') {
    store.set(id, verdict.health, p.projectDir);
  } else if (verdict.kind === 'clear') {
    store.clear(id);
  }
  const h = store.get(id);
  if (h) rec.health = { state: h.state, cause: h.cause };
}

/** The current state of the entry a request used, or null when ok. */
function entryHealth(ctx: Context, p: Prepared): Health | null {
  const store = new HealthStore(ctx.home);
  return store.get(p.route === 'fork' ? forkEntry(p.key) : systemPromptEntry(p.key));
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
    // Feature 09 FR-01.3: a new base write replaces the entry, and with it any state.
    new HealthStore(ctx.home).clear(forkEntry(p.key));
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
  // Feature 09 FR-03.1: a flagged fork marks its base broken; a fork that reads the base again clears it.
  const store = new HealthStore(ctx.home);
  if (miss) {
    store.set(
      forkEntry(p.key),
      {
        state: 'broken',
        cause: `a fork read ${Math.round((share ?? 0) * 1000) / 10}% of the base from cache (bar ${Math.round(ctx.config.bar * 100)}%)`,
        advice: 'run `faber-cache doctor` to see what differs; the base is built again once it expires',
        at: new Date(ctx.now()).toISOString(),
        evidence: { readShare: share, cacheRead: out.first?.cacheRead ?? null, refPrefix: entry.refPrefix },
      },
      p.projectDir,
    );
  } else if (out.ok && share !== null && store.get(forkEntry(p.key))?.state === 'broken') {
    store.clear(forkEntry(p.key));
  }
  const forkHealth = store.get(forkEntry(p.key));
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
    ...(forkHealth ? { health: { state: forkHealth.state, cause: forkHealth.cause } } : {}),
  });
  return { task, reply: out.reply, ok: out.ok, error: out.error, record: rec, health: forkHealth };
}

/**
 * Send one warm-up request on the system-prompt route under the key's lock, retrying once on failure
 * (feature 05 FR-03.1, FR-03.2, FR-03.4, FR-03.5).
 */
async function warmupSystemPrompt(
  ctx: Context,
  p: Prepared,
  req: TaskRequest,
  packetFile: string,
): Promise<{ ok: boolean; session: string | null; error?: string }> {
  const reg = new Registry(ctx.home);
  const lockFile = reg.keyLock(p.key);
  if (!(await acquire(lockFile, ctx.config.limits.lockWaitSec * 1000))) {
    ctx.log(`lock wait for ${p.key} timed out; running without warm-up`);
    return { ok: false, session: null, error: 'lock-timeout' };
  }
  try {
    let lastSession: string | null = null;
    let lastError: string | undefined;
    for (let attempt = 1; attempt <= 2; attempt++) {
      const out = await ctx.runner({
        engine: p.engine,
        mode: 'system-prompt',
        profile: p.profile,
        model: p.model,
        cwd: p.projectDir,
        stdin: WARMUP_MESSAGE,
        appendSystemPromptFile: packetFile,
        excludePaths: p.packet.excludePaths,
        signal: req.signal,
        onSpawn: req.onSpawn,
      });
      record(ctx, p, {
        kind: 'warmup',
        route: 'system-prompt',
        base: 'system-prompt',
        packetHash: p.packet.hash,
        keyParts: p.parts,
        session: out.session,
        first: out.first,
        total: out.total,
        costUsd: out.costUsd ?? null,
        cacheMiss: false,
        outcome: out.ok ? 'ok' : out.stopped ? 'stopped' : 'error',
        error: out.error,
        attempt,
      });
      lastSession = out.session;
      lastError = out.error;
      if (out.ok) return { ok: true, session: out.session };
      if (out.stopped) return { ok: false, session: out.session, error: out.error ?? 'stopped' };
    }
    return { ok: false, session: lastSession, error: lastError };
  } finally {
    unlock(lockFile);
  }
}

/** System-prompt route run (feature 05 FR-02): packet appended to system prompt, packet files excluded per run, no hit/miss label. */
async function runSystemPrompt(
  ctx: Context,
  p: Prepared,
  req: TaskRequest,
  task: string,
  opts: { packetFile?: string; warmupFailed?: boolean } = {},
): Promise<TaskResult> {
  const packetFile = opts.packetFile ?? renderPacket(ctx.home, p.packet, { now: ctx.now() });
  const out = await ctx.runner({
    engine: p.engine,
    mode: 'system-prompt',
    profile: p.profile,
    model: p.model,
    cwd: p.projectDir,
    stdin: task,
    appendSystemPromptFile: packetFile,
    excludePaths: p.packet.excludePaths,
    maxTurns: req.maxTurns,
    signal: req.signal,
    onSpawn: req.onSpawn,
  });
  const rec = record(ctx, p, {
    kind: 'run',
    route: 'system-prompt',
    base: opts.warmupFailed ? 'warmup-failed' : 'system-prompt',
    packetHash: p.packet.hash,
    keyParts: p.parts,
    fromSession: null,
    session: out.session,
    first: out.first,
    total: out.total,
    costUsd: out.costUsd ?? null,
    refPrefix: null,
    readShare: null,
    ownTokens: null,
    cacheMiss: false,
    outcome: out.ok ? 'ok' : out.stopped ? 'stopped' : 'error',
    error: out.error,
    task: task.slice(0, 120),
    ...(opts.warmupFailed ? { note: 'warm-up failed' } : {}),
  });
  return { task, reply: out.reply, ok: out.ok, error: out.error, record: rec, health: entryHealth(ctx, p) };
}

/** One task (FR-05.1 / feature 05 FR-02): system-prompt route by default for Claude Code, or fork route with `--route fork`. */
export async function runTask(ctx: Context, req: TaskRequest, task: string): Promise<TaskResult> {
  const p = prepare(ctx, req);
  if (p.mode === 'prefix') return runPrefix(ctx, p, req, task);
  if (p.route === 'system-prompt') return runSystemPrompt(ctx, p, req, task);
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

/** A fan-out (FR-05.3): run every task with a parallel limit. */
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
  if (p.route === 'system-prompt') {
    const packetFile = renderPacket(ctx.home, p.packet, { now: ctx.now() });
    if (tasks.length === 1) {
      return [await runSystemPrompt(ctx, p, req, tasks[0], { packetFile })];
    }
    const warmRes = await warmupSystemPrompt(ctx, p, req, packetFile);
    if (!warmRes.ok) ctx.log(`warm-up failed (${warmRes.error ?? 'unknown error'}); running tasks anyway`);
    const results: TaskResult[] = new Array(tasks.length);
    let next = 0;
    const worker = async () => {
      while (next < tasks.length) {
        const i = next++;
        results[i] = await runSystemPrompt(ctx, p, req, tasks[i], { packetFile, warmupFailed: !warmRes.ok });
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

export interface WarmResult {
  route: Route;
  key: string;
  project: string;
  profile: string;
  mode: string;
  engine: string;
  engineVersion: string;
  model: string;
  baseSession: string | null;
  warmSession: string | null;
  session?: string | null;
  packetFile?: string;
}

/** `faber-cache warm` (FR-04.5 / feature 05 FR-10): sends a system-prompt warm-up, or builds a fork base with `--route fork`. */
export async function warm(ctx: Context, req: TaskRequest): Promise<WarmResult> {
  if (req.engine === 'agy') {
    throw new CacheError('agy runs in prefix mode and has no base session to warm; run tasks directly with --engine agy');
  }
  const p = prepare(ctx, req, 'fixed');
  if (p.route === 'system-prompt') {
    const packetFile = renderPacket(ctx.home, p.packet, { now: ctx.now() });
    const warmRes = await warmupSystemPrompt(ctx, p, req, packetFile);
    if (!warmRes.ok) throw new CacheError(`warm-up failed: ${warmRes.error ?? 'unknown error'}`);
    return {
      route: 'system-prompt',
      key: p.key,
      project: p.projectDir,
      profile: p.profileName,
      mode: p.mode,
      engine: p.engine,
      engineVersion: p.engineVersion,
      model: p.model,
      baseSession: null,
      warmSession: null,
      session: warmRes.session,
      packetFile,
    };
  }
  const got = await ensureBase(ctx, p, req);
  if ('fallback' in got) throw new CacheError(`no base built: ${got.fallback}`);
  return { ...got.entry, route: 'fork' };
}

function shellQuote(s: string): string {
  return /^[A-Za-z0-9_./:=,@+-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`;
}

export interface OpenPlan {
  route: Route;
  cwd: string;
  bin: string;
  args: string[];
  command: string;
  packetFile?: string;
  entry: BaseEntry | null;
  prepared: Prepared;
}

function refuseNoFork(engine: string | undefined): void {
  if (engine === 'agy') throw new CacheError('agy has no fork, so there is no interactive open for it (FR-06.4)');
  if (engine === 'codex') throw new CacheError('the Codex adapter is not in v0.1; interactive open needs its fork, unverified until measured');
}

/** Plan an interactive session: system-prompt route by default (feature 05 FR-02), or fork of a warm base with `--route fork`. */
export async function planOpen(ctx: Context, req: TaskRequest, opts: { print?: boolean } = {}): Promise<OpenPlan> {
  refuseNoFork(req.engine);
  // Feature 08 FR-01.4: old hand-off files go inside commands that already run (no daemon).
  cleanupHandoffs(ctx.home, ctx.now());
  const p = prepare(ctx, req, 'default', 'interactive');
  const bin = claudeBin();
  if (p.route === 'system-prompt') {
    const packetFile = renderPacket(ctx.home, p.packet, { now: ctx.now() });
    // Feature 08 FR-05.4: the hand-off status line for this session only, unless the developer has one.
    const statusLine = developerHasStatusLine(p.projectDir) ? null : HANDOFF_STATUS_LINE;
    const args = systemPromptOpenArgs(p.profile, p.model, packetFile, p.packet.excludePaths, statusLine);
    const command = `cd ${shellQuote(p.projectDir)} && ${[bin, ...args].map(shellQuote).join(' ')}`;
    if (opts.print) {
      new Registry(ctx.home).recordPrinted(p.projectDir, { packetHash: p.packet.hash, packetFile, at: ctx.now() });
    }
    return { route: 'system-prompt', cwd: p.projectDir, bin, args, command, packetFile, entry: null, prepared: p };
  }
  const got = await ensureBase(ctx, p, req);
  if ('fallback' in got) throw new CacheError(`no base to open: ${got.fallback}`);
  const session = got.entry.warmSession ?? got.entry.baseSession;
  const args = openArgs(p.mode, p.profile, p.model, session);
  const command = `cd ${shellQuote(p.projectDir)} && ${[bin, ...args].map(shellQuote).join(' ')}`;
  return { route: 'fork', cwd: p.projectDir, bin, args, command, entry: got.entry, prepared: p };
}

/** Launch the planned interactive session in this terminal. */
export async function launchOpen(ctx: Context, plan: OpenPlan): Promise<number> {
  if (plan.route === 'fork' && plan.entry) {
    const reg = new Registry(ctx.home);
    reg.touch(plan.entry.key, ctx.now());
    record(ctx, plan.prepared, {
      kind: 'open',
      route: 'fork',
      base: 'with-base',
      fromSession: plan.entry.warmSession ?? plan.entry.baseSession,
      refPrefix: plan.entry.refPrefix,
      outcome: 'ok',
    });
    return new Promise((resolve) => {
      const child = spawn(...binCommand(plan.bin, plan.args), { cwd: plan.cwd, stdio: 'inherit' });
      child.on('error', () => resolve(1));
      child.on('close', (code) => resolve(code ?? 0));
    });
  }

  // FR-02.5 / R-07: capture interactive first-request usage from claude_code.api_request on a local
  // receiver set only on the launched process, unless the developer already exports telemetry.
  let receiver: TelemetryReceiver | null = null;
  if (!developerExportsTelemetry(plan.cwd)) {
    try {
      receiver = await startTelemetryReceiver(ctx.now);
    } catch {
      receiver = null;
    }
  }
  const childEnv = receiver ? { ...process.env, ...receiver.env } : process.env;
  const code = await new Promise<number>((resolve) => {
    const child = spawn(...binCommand(plan.bin, plan.args), { cwd: plan.cwd, stdio: 'inherit', env: childEnv });
    child.on('error', () => resolve(1));
    child.on('close', (c) => resolve(c ?? 0));
  });
  const snap = receiver ? receiver.snapshot() : null;
  if (receiver) await receiver.close();
  record(ctx, plan.prepared, {
    at: new Date(snap?.lastRequestAt ?? ctx.now()).toISOString(),
    kind: 'open',
    route: 'system-prompt',
    base: 'system-prompt',
    packetHash: plan.prepared.packet.hash,
    keyParts: plan.prepared.parts,
    session: snap?.sessionId ?? null,
    first: snap?.first ?? null,
    total: snap?.total ?? null,
    outcome: code === 0 ? 'ok' : 'error',
  });
  return code;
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
  /** Feature 09 FR-05.2: the base's state when not ok. */
  health: Health | null;
}

export interface PacketSummary {
  hash: string;
  files: string[];
  skipped: string[];
  excluded: string[];
  bytes: number;
  estimatedTokens: number;
  lastChangedAt: string | null;
}

export interface PrintedCommandWarning {
  outdated: boolean;
  printedHash: string;
  currentHash: string;
  message: string;
}

export interface SystemPromptRunSummary {
  at: string;
  kind: RecordKind;
  key: string;
  model: string;
  engineVersion: string;
  profile: string;
  cacheRead: number | null;
  cacheWrite: number | null;
  newKey: boolean;
  changedParts: string[];
}

export interface SystemPromptKeyStatus {
  key: string;
  model: string;
  engineVersion: string;
  profile: string;
  packetHash: string | null;
  runs: SystemPromptRunSummary[];
  firstRunAt: string | null;
  lastRunAt: string | null;
  runCount: number;
  likelyWarmUntil: string | null;
  likelyExpired: boolean;
  loginScoped: boolean;
  warmupCount: number;
  warmupCostEquivalents: number;
  packetRewriteEquivalents: number;
  /** Feature 09 FR-01.4, FR-05.2: the key's state when not ok; then no likely-warm time is given. */
  health: Health | null;
}

export interface DesktopBaseStatus extends DesktopBaseRecord {
  /** True when the project's current packet hash differs from the base's recorded packet hash (feature 06 FR-04.3). */
  stale: boolean;
  /** Desktop bases past their likely-warm time are 'unknown', never 'expired' (feature 06 FR-04.2, AC-13). */
  warmState: 'likely-warm' | 'unknown';
  likelyWarmUntil: string | null;
  watcherStatus:
    | 'off'
    | 'running'
    | 'stopped (no watcher)'
    | 'stopped'
    | 'lapsed'
    | 'lapsed-ended'
    | 'replaced'
    | 'error';
  keepAwakeStatus: 'on' | 'off' | 'off (computer may sleep)' | 'not available on this system';
  costEstimate: DesktopCostEstimate;
  /** Feature 09 FR-01.4: the base's state when not ok; then no likely-warm time is given. */
  health: Health | null;
  /** Feature 09 FR-04.4: keep-warm failures, shown with the report line. */
  warnings: string[];
  /** Feature 09 FR-04.5: forks counted today (local day). */
  forksToday: number;
}

export interface ProjectStatus {
  project: string;
  route: Route | 'prefix';
  currentKey: string;
  loginScoped: boolean;
  hasRecords: boolean;
  unseenSessionsNote: string;
  packet: PacketSummary;
  printedWarning: PrintedCommandWarning | null;
  churnWarning: ChurnWarning | null;
  systemPromptKeys: SystemPromptKeyStatus[];
  desktopBases: DesktopBaseStatus[];
  rows: StatusRow[];
  /** Feature 09 FR-05.2: some entry is not ok, or has a keep-warm warning; `status` then ends with the report line. */
  notOk: boolean;
}

function keyPartsFromRecord(r: RunRecord): Partial<SystemPromptKeyParts> {
  if (r.keyParts && typeof r.keyParts === 'object') {
    return r.keyParts as Partial<SystemPromptKeyParts>;
  }
  return {
    model: r.model,
    engineVersion: r.engineVersion,
    packetHash: r.packetHash,
    tools: r.tools === 'all' ? null : r.tools.split(','),
  };
}

/** `faber-cache status` (FR-12.2 / feature 05 FR-01, FR-02.4, FR-02.6, FR-09): packet, system-prompt keys, and fork-route bases. */
export function status(ctx: Context, req: TaskRequest): ProjectStatus {
  const p = prepare(ctx, req);
  const reg = new Registry(ctx.home);
  const healthStore = new HealthStore(ctx.home);
  const loaded = reg.load();
  const bases = loaded.bases;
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
        health: healthStore.get(forkEntry(e.key)),
        _lastRead: lastRead,
      };
    })
    .sort((a, b) => b._lastRead - a._lastRead)
    .map(({ _lastRead: _, ...row }) => row);

  const packetHistory = readPacketRecords(ctx.home).filter((r) => r.project === p.projectDir);
  const lastPacketChange = [...packetHistory].reverse().find((r) => r.changed);
  const estimatedTokens = Math.ceil(p.packet.bytes / 4);
  const packet: PacketSummary = {
    hash: p.packet.hash,
    files: p.packet.files.map((f) => f.label),
    skipped: p.packet.skipped,
    excluded: p.packet.excluded,
    bytes: p.packet.bytes,
    estimatedTokens,
    lastChangedAt: lastPacketChange?.at ?? null,
  };

  const lastPrinted = loaded.printed[p.projectDir];
  const printedWarning: PrintedCommandWarning | null =
    lastPrinted && lastPrinted.packetHash !== p.packet.hash
      ? {
          outdated: true,
          printedHash: lastPrinted.packetHash,
          currentHash: p.packet.hash,
          message: `printed command opens an older packet (${lastPrinted.packetHash}, current ${p.packet.hash}); print it again with \`faber-cache open --print\``,
        }
      : null;

  const lifetimeMs = ctx.config.lifetimeMin * 60_000;
  const packetRewriteEquivalents = Math.round(estimatedTokens * WEIGHTS.write1h);
  const spRecords = readRecords(ctx.home).filter(
    (r) => r.project === p.projectDir && (r.route === 'system-prompt' || r.mode === 'system-prompt'),
  );
  const seenKeys = new Set<string>();
  let prevParts: Partial<SystemPromptKeyParts> | null = null;
  const byKey = new Map<
    string,
    {
      meta: Omit<SystemPromptKeyStatus, 'runs' | 'firstRunAt' | 'lastRunAt' | 'runCount' | 'likelyWarmUntil' | 'likelyExpired' | 'health'>;
      allRuns: Array<{ summary: SystemPromptRunSummary; ts: number; hasUsage: boolean }>;
      lastUsageAt: number | null;
    }
  >();

  for (const r of spRecords) {
    const currParts = keyPartsFromRecord(r);
    let newKey = false;
    let changedParts: string[] = [];
    if (!seenKeys.has(r.key)) {
      seenKeys.add(r.key);
      if (prevParts !== null) {
        newKey = true;
        changedParts = diffSystemPromptKeyParts(prevParts, currParts);
      }
      prevParts = currParts;
    }
    let group = byKey.get(r.key);
    if (!group) {
      group = {
        meta: {
          key: r.key,
          model: r.model,
          engineVersion: r.engineVersion,
          profile: r.profile,
          packetHash: r.packetHash ?? currParts.packetHash ?? null,
          loginScoped: Boolean(currParts.login),
          warmupCount: 0,
          warmupCostEquivalents: 0,
          packetRewriteEquivalents,
        },
        allRuns: [],
        lastUsageAt: null,
      };
      byKey.set(r.key, group);
    }
    if (r.kind === 'warmup') {
      group.meta.warmupCount += 1;
      group.meta.warmupCostEquivalents += Math.round(inputEquivalents(r.total ?? r.first));
    }
    const ts = Date.parse(r.at);
    const hasUsage = r.first !== null;
    group.allRuns.push({
      summary: {
        at: r.at,
        kind: r.kind,
        key: r.key,
        model: r.model,
        engineVersion: r.engineVersion,
        profile: r.profile,
        cacheRead: r.first ? r.first.cacheRead : null,
        cacheWrite: r.first ? r.first.cacheWrite : null,
        newKey,
        changedParts,
      },
      ts: Number.isNaN(ts) ? 0 : ts,
      hasUsage,
    });
    if (hasUsage && !Number.isNaN(ts) && (group.lastUsageAt === null || ts > group.lastUsageAt)) {
      group.lastUsageAt = ts;
    }
  }

  const systemPromptKeys: SystemPromptKeyStatus[] = [...byKey.values()].map(({ meta, allRuns, lastUsageAt }) => {
    // Current stretch: runs since the last gap > lifetimeMs between consecutive runs with reported usage (FR-06.1).
    let stretchStart = 0;
    let prevUsageTs: number | null = null;
    for (let i = 0; i < allRuns.length; i++) {
      if (allRuns[i].hasUsage) {
        if (prevUsageTs !== null && allRuns[i].ts - prevUsageTs > lifetimeMs) {
          stretchStart = i;
        }
        prevUsageTs = allRuns[i].ts;
      }
    }
    const stretch = allRuns.slice(stretchStart).map((x) => x.summary);
    const warmUntilMs = lastUsageAt !== null ? lastUsageAt + lifetimeMs : null;
    const likelyExpired = warmUntilMs !== null && ctx.now() > warmUntilMs;
    // Feature 09 FR-02.2: a Claude Code update likely dropped a key that still looks warm.
    let health = healthStore.get(systemPromptEntry(meta.key));
    if (!health && !likelyExpired && p.engine === 'claude' && p.engineVersion !== 'unknown' && meta.engineVersion !== p.engineVersion) {
      health = versionChangeHealth(
        'Claude Code',
        meta.engineVersion,
        p.engineVersion,
        'the next run starts a new key and writes the packet once',
        ctx.now(),
      );
    }
    const likelyWarmUntil = warmUntilMs !== null && !likelyExpired && !health ? new Date(warmUntilMs).toISOString() : null;
    return {
      ...meta,
      health,
      runs: stretch,
      firstRunAt: stretch[0]?.at ?? null,
      lastRunAt: stretch.at(-1)?.at ?? null,
      runCount: stretch.length,
      likelyWarmUntil,
      likelyExpired,
    };
  });

  const desktopBases: DesktopBaseStatus[] = new DesktopBaseRegistry(ctx.home)
    .forProject(p.projectDir)
    .map((b) => {
      const kw = b.keepWarm ?? defaultKeepWarm();
      const tsOf = (iso: string | null | undefined): number => {
        if (!iso) return 0;
        const t = Date.parse(iso);
        return Number.isNaN(t) ? 0 : t;
      };
      const lastActivityMs = Math.max(
        tsOf(b.startedAt),
        tsOf(kw.lastPingAt),
        tsOf(kw.stoppedAt),
        tsOf(b.lastBasePromptAt),
        tsOf(b.lastForkStartAt),
      );
      const warmUntilMs = lastActivityMs > 0 ? lastActivityMs + lifetimeMs : 0;
      const warmState: 'likely-warm' | 'unknown' = warmUntilMs > 0 && ctx.now() <= warmUntilMs ? 'likely-warm' : 'unknown';
      const likelyWarmUntil = warmState === 'likely-warm' ? new Date(warmUntilMs).toISOString() : null;

      let watcherStatus: DesktopBaseStatus['watcherStatus'] = kw.state;
      const heartbeatMs = tsOf(kw.heartbeatAt);
      if (kw.state === 'running' && heartbeatMs > 0 && ctx.now() - heartbeatMs > DESKTOP_HEARTBEAT_STALE_MS) {
        watcherStatus = 'stopped (no watcher)';
      }

      let keepAwakeStatus: DesktopBaseStatus['keepAwakeStatus'] = 'off';
      if (kw.keepAwakePlatformNote?.includes('not available')) {
        keepAwakeStatus = 'not available on this system';
      } else if (!kw.keepAwakeSetting) {
        keepAwakeStatus = 'off (computer may sleep)';
      } else if (watcherStatus === 'running' && kw.keepAwakeActive) {
        keepAwakeStatus = 'on';
      }

      const costEstimate = estimateDesktopKeepWarmCost({
        model: b.model,
        packetBytes: b.packetBytes,
        sessionTokens: baseSessionTokens(b),
        pings: kw.pings,
        stops: kw.stoppedAt && kw.state !== 'lapsed-ended' ? 1 : 0,
      });

      const health = b.status === 'current' ? (b.health ?? null) : null;
      const warnings: string[] = [];
      if (b.status === 'current') {
        if (kw.state === 'error') warnings.push(`keep-warm stopped with an error (exit ${kw.errorCode ?? '?'})`);
        else if (watcherStatus === 'stopped (no watcher)') warnings.push('keep-warm should be running but its watcher has not reported for over 2 minutes');
      }
      const today = new Date(ctx.now());
      today.setHours(0, 0, 0, 0);
      const forksToday = Object.values(b.forkStarts ?? {}).filter((f) => tsOf(f.at) >= today.getTime()).length;
      return {
        ...b,
        keepWarm: kw,
        stale: b.packet !== false && b.packetHash !== p.packet.hash,
        warmState: health ? 'unknown' : warmState,
        likelyWarmUntil: health ? null : likelyWarmUntil,
        health,
        warnings,
        forksToday,
        watcherStatus,
        keepAwakeStatus,
        costEstimate,
      };
    });

  const loginScoped = p.systemPromptKeyParts?.login != null;
  const churnWarning = computePacketChurn(ctx.home, p.projectDir, ctx.now());
  const hasRecords = systemPromptKeys.length > 0 || rows.length > 0 || desktopBases.length > 0;
  const notOk =
    systemPromptKeys.some((k) => k.health) ||
    rows.some((r) => r.health) ||
    desktopBases.some((b) => b.health || b.warnings.length > 0 || (b.status === 'current' && b.stale));
  const unseenSessionsNote = 'sessions not started by this tool are not counted';
  return {
    project: p.projectDir,
    route: p.route,
    currentKey: p.key,
    loginScoped,
    hasRecords,
    unseenSessionsNote,
    packet,
    printedWarning,
    notOk,
    churnWarning,
    systemPromptKeys,
    desktopBases,
    rows,
  };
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
