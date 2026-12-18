/**
 * Terminal base route for `faber-cache open` (feature 11): one managed base session per cache key,
 * every interactive session a fork of it, and the shared state the keep-warm watcher reads.
 */
import { spawn } from 'node:child_process';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FIVE_MINUTES_MS, fiveMinuteCache, SHORT_CACHE_REASON } from './claude-settings.js';
import { Config, projectConfig, resolveProfile, resolveProject, Profile } from './config.js';
import {
  claudeLoginId,
  claudeVersion,
  developerHasStatusLine,
  EngineRun,
  RunOptions,
  sessionFolder,
  systemPromptOpenArgs,
  systemPromptSettingsFingerprint,
} from './engines/claude.js';
import { parseKeepWarmUntil } from './desktop-base.js';
import { withLockSync } from './lock.js';
import { buildPacket, Packet, renderPacket, sha256 } from './packet.js';
import { modelRatios, usdPerEquivalentAtList } from './prices.js';
import { appendRecord, RunRecord, Usage } from './records.js';

/** The fixed first message of a terminal base (FR-01.3). */
export const TERMINAL_BUILD_MESSAGE = 'Reply with the single word: ready';
/**
 * The fixed message of the warm-up resume sent right after a build (FR-01.3). Claude Code sends the
 * build's trailing context message in another form than every later resume of the same history, so the
 * build's own cache entry for the message part is never read; this one resume writes the form forks read.
 */
export const TERMINAL_WARMUP_MESSAGE = 'Base warm-up: reply with the single word: ok';
/** The fixed message of a keep-warm ping (FR-05.2). */
export const TERMINAL_PING_MESSAGE = 'Keep-warm check: reply with the single word: ok';
/** A ping is due when the base's last read is this old (the lifetime less 10 minutes, FR-05.1). */
export const TERMINAL_IDLE_GAP_MIN = 50;
/** A watcher whose heartbeat is older than this counts as not running (FR-04.3). */
export const TERMINAL_HEARTBEAT_STALE_MS = 2 * 60_000;
/** How often a watcher checks. */
export const TERMINAL_POLL_MS = 30_000;
export const DEFAULT_TERMINAL_KEEP_WARM_HOURS = 4;
export const TERMINAL_ROUTE = 'terminal-base';
/** Placeholder for a base session that `--print` has not built. */
export const NEW_BASE_PLACEHOLDER = '<new-base-session-id>';

export type TerminalBaseStatus = 'current' | 'gone' | 'broken' | 'replaced';
export type TerminalReadBy = 'build' | 'ping' | 'fork';

export interface TerminalBase {
  /** The base's Claude Code session ID. */
  session: string;
  key: string;
  /** The key without the packet hash: bases of one stem differ only in their packet (FR-03.4). */
  stem: string;
  project: string;
  model: string;
  engineVersion: string;
  profile: string;
  login: string | null;
  packetHash: string;
  packetFile: string;
  /** File label to content hash, for the changed-files list (FR-03.1). */
  packetFiles: Record<string, string>;
  /** The packet's auto-loaded files excluded on the build, so every fork excludes the same ones. */
  excludePaths?: string[];
  packetTokens: number;
  builtAt: string;
  /** The last request that read this base session: its build, a ping, or a fork's first request (FR-02.1). */
  lastReadAt: string;
  lastReadBy: TerminalReadBy;
  status: TerminalBaseStatus;
  cause: string | null;
  forks: number;
  pings: number;
  /** The last ping's first-request write, for the cost line (`R-03`). */
  lastPingWrite?: number | null;
  build: Usage | null;
  /** An explicit five-minute setting when this base was written. */
  shortCache?: boolean;
  /** The first request of the warm-up resume after the build, when it succeeded (FR-01.3). */
  warmup?: Usage | null;
  /** When the first fork's first request was reported (it writes the interactive part, FR-01.3). */
  firstForkAt: string | null;
  firstForkWrite: number | null;
  /** The last reported first-request write and read of a later fork, for the `warm` cost line. */
  forkWrite: number | null;
  forkRead: number | null;
  /** The reference read of FR-07.3, once known. */
  refRead: number | null;
  /** True once a fork's first request has been reported, so a health check exists (FR-07.3). */
  reported: boolean;
}

export type TerminalWatcherState =
  | 'running'
  | 'lapsed'
  | 'ended'
  | 'stopped'
  | 'stopped (packet changed)'
  | 'stopped (login changed)'
  | 'error';

export interface TerminalWatcher {
  key: string;
  project: string;
  /** The one owning watcher (FR-04.3); a watcher that finds another owner exits at once. */
  owner: string;
  pid: number | null;
  startedAt: string;
  until: string;
  heartbeatAt: string;
  state: TerminalWatcherState;
  pings: number;
  lastPingAt: string | null;
  lapsedAt: string | null;
  error: string | null;
  keepAwake: boolean;
  keepAwakeActive: boolean;
  keepAwakeNote: string | null;
  /** The packet hash of the base the watcher was started for. */
  packetHash: string;
}

interface TerminalFile {
  bases: TerminalBase[];
  watchers: Record<string, TerminalWatcher>;
}

/** `terminal-bases.json` in the cache home, written atomically under its own lock. */
export class TerminalStore {
  readonly file: string;
  private readonly lockFile: string;

  constructor(readonly home: string) {
    this.file = path.join(home, 'terminal-bases.json');
    this.lockFile = path.join(home, 'locks', 'terminal-bases.lock');
  }

  load(): TerminalFile {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8')) as Partial<TerminalFile>;
      return { bases: Array.isArray(raw.bases) ? raw.bases : [], watchers: raw.watchers ?? {} };
    } catch {
      return { bases: [], watchers: {} };
    }
  }

  private save(data: TerminalFile): void {
    fs.mkdirSync(this.home, { recursive: true });
    const tmp = `${this.file}.${process.pid}.${crypto.randomUUID().slice(0, 8)}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n');
    fs.renameSync(tmp, this.file);
  }

  update<T>(fn: (data: TerminalFile) => T): T {
    return withLockSync(this.lockFile, () => {
      const data = this.load();
      const out = fn(data);
      this.save(data);
      return out;
    });
  }

  base(session: string): TerminalBase | undefined {
    return this.load().bases.find((b) => b.session === session);
  }

  updateBase(session: string, fn: (b: TerminalBase) => void): TerminalBase | null {
    return this.update((d) => {
      const b = d.bases.find((x) => x.session === session);
      if (!b) return null;
      fn(b);
      return { ...b };
    });
  }

  watcher(key: string): TerminalWatcher | undefined {
    return this.load().watchers[key];
  }

  forProject(project: string): { bases: TerminalBase[]; watchers: TerminalWatcher[] } {
    const d = this.load();
    return {
      bases: d.bases.filter((b) => b.project === project),
      watchers: Object.values(d.watchers).filter((w) => w.project === project),
    };
  }
}

/** Keep-warm settings: global in the config, a project's own entry overrides them (FR-04.1, `OQ-03`). */
export interface TerminalSettings {
  keepWarmHours: number;
  keepAwake: boolean;
  confirmRebuild: boolean;
}

export function terminalSettings(config: Config, projectDir: string): TerminalSettings {
  const g = config as Config & Partial<TerminalSettings>;
  const p = projectConfig(config, projectDir) as Partial<TerminalSettings>;
  const hours = p.keepWarmHours ?? g.keepWarmHours;
  return {
    keepWarmHours: typeof hours === 'number' && hours > 0 ? hours : DEFAULT_TERMINAL_KEEP_WARM_HOURS,
    keepAwake: (p.keepAwake ?? g.keepAwake) !== false,
    confirmRebuild: (p.confirmRebuild ?? g.confirmRebuild) === true,
  };
}

export type KeepWarmChoice = { kind: 'default' } | { kind: 'off' } | { kind: 'until'; untilMs: number };

/**
 * `--keep-warm <value>`: a duration (`90m`, `4h`), a local `HH:MM` today, or `off`; none means the
 * default span. A passed time or an unreadable value is refused (FR-04.1, AC-25).
 */
export function parseKeepWarm(value: string | undefined, nowMs: number): KeepWarmChoice {
  if (value === undefined) return { kind: 'default' };
  const raw = value.trim().toLowerCase();
  if (raw === 'off' || raw === 'no') return { kind: 'off' };
  const dur = /^(\d+(?:\.\d+)?)\s*(m|min|h)$/.exec(raw);
  if (dur) {
    const n = Number(dur[1]);
    if (!(n > 0)) throw new TerminalError(`--keep-warm ${value}: the span must be more than zero`);
    return { kind: 'until', untilMs: nowMs + n * (dur[2] === 'h' ? 3_600_000 : 60_000) };
  }
  if (!/^\d{1,2}:\d{2}$/.test(raw)) {
    throw new TerminalError(`--keep-warm ${value}: use a duration (90m, 4h), a local time (HH:MM) or off`);
  }
  const parsed = parseKeepWarmUntil(raw, nowMs);
  if (!parsed.ok) throw new TerminalError(`--keep-warm ${value}: ${parsed.error}`);
  return { kind: 'until', untilMs: parsed.untilMs };
}

export class TerminalError extends Error {}

/** Everything an `open` of one key needs: packet, key, profile and the shared arguments. */
export interface TerminalPrepared {
  projectDir: string;
  engineVersion: string;
  model: string;
  profileName: string;
  profile: Profile;
  packet: Packet;
  packetTokens: number;
  key: string;
  stem: string;
  login: string | null;
  keyParts: Record<string, unknown>;
}

/** The key of a terminal base (FR-01.2): the system-prompt key parts on their own route. */
export function prepareTerminal(config: Config, req: { project: string; model?: string; profile?: string; forceReadOnly?: boolean }): TerminalPrepared {
  const projectDir = resolveProject(req.project);
  const { name: profileName, profile } = resolveProfile(config, projectDir, req.profile ?? 'interactive', req.forceReadOnly);
  const packet = buildPacket(config, projectDir);
  const model = req.model ?? projectConfig(config, projectDir).model ?? config.model;
  const engineVersion = claudeVersion();
  if (!engineVersion) throw new TerminalError('Claude Code is not installed or not on PATH (`claude --version` failed)');
  const login = claudeLoginId();
  // The project is part of the key (FR-01.2): two checkouts with the same packet never share a base.
  const stemParts = {
    route: TERMINAL_ROUTE,
    project: projectDir,
    engine: 'claude',
    engineVersion,
    model,
    profile: profileName,
    tools: profile.tools,
    permissionMode: profile.permissionMode,
    settingsFingerprint: systemPromptSettingsFingerprint(projectDir),
    login,
  };
  const stem = sha256(JSON.stringify(stemParts)).slice(0, 20);
  const key = sha256(JSON.stringify({ ...stemParts, packetHash: packet.hash })).slice(0, 20);
  return {
    projectDir,
    engineVersion,
    model,
    profileName,
    profile,
    packet,
    packetTokens: Math.ceil(packet.bytes / 4),
    key,
    stem,
    login,
    keyParts: { ...stemParts, packetHash: packet.hash },
  };
}

/** The status line `open` sets for its fork, unless the developer has one (FR-07.2, feature 08 FR-05.4). */
export function terminalStatusLine(projectDir: string, key: string): { type: string; command: string } | null {
  return developerHasStatusLine(projectDir) ? null : { type: 'command', command: `faber-cache statusline --terminal-key ${key}` };
}

/** Flags shared by the build, every ping and every fork of one base, so their prefixes match. */
export function sharedArgs(t: Pick<TerminalPrepared, 'profile' | 'model' | 'packet' | 'projectDir' | 'key'>, packetFile: string): string[] {
  return systemPromptOpenArgs(t.profile, t.model, packetFile, t.packet.excludePaths, terminalStatusLine(t.projectDir, t.key));
}

export function buildArgs(shared: string[]): string[] {
  return shared;
}

export function pingArgs(shared: string[], session: string): string[] {
  return [...shared, '--resume', session];
}

export function forkArgs(shared: string[], session: string, opts?: { effort?: string; extraArgs?: string[] }): string[] {
  const args = [...shared, '--resume', session, '--fork-session'];
  if (opts?.effort) args.push('--effort', opts.effort);
  if (opts?.extraArgs?.length) args.push(...opts.extraArgs);
  return args;
}

/** Flags after `--` that change the model or collide with `open`'s managed launch (FR-01.4). */
const REFUSED_FORK_FLAGS = new Set([
  '-m',
  '--model',
  '-r',
  '--resume',
  '-c',
  '--continue',
  '--fork-session',
  '--session-id',
  '-p',
  '--print',
  '--output-format',
  '--input-format',
  '--settings',
  '--setting-sources',
  '--system-prompt',
  '--system-prompt-file',
  '--append-system-prompt',
  '--append-system-prompt-file',
]);

/** Flags after `--` that may change the cached prefix (FR-01.4). */
const WARNED_FORK_FLAGS = new Set([
  '--tools',
  '--allowedTools',
  '--disallowedTools',
  '--mcp-config',
  '--strict-mcp-config',
  '--permission-mode',
  '--add-dir',
  '--agent',
  '--agents',
  '--plugin-dir',
]);

function flagName(arg: string): string {
  const eq = arg.indexOf('=');
  return eq >= 0 ? arg.slice(0, eq) : arg;
}

/** Validate per-fork arguments passed after `--` to `faber-cache open` (FR-01.4). */
export function validateForkArgs(extraArgs: string[]): { warnings: string[] } {
  const warnings: string[] = [];
  const warned = new Set<string>();
  for (const raw of extraArgs) {
    const flag = flagName(raw);
    if (REFUSED_FORK_FLAGS.has(flag)) {
      if (flag === '-m' || flag === '--model') {
        throw new TerminalError(
          `${flag} cannot be passed after -- because changing the model breaks the base cache; use \`faber-cache open --model <name>\` instead`,
        );
      }
      throw new TerminalError(`${flag} cannot be passed after -- to \`faber-cache open\` because it conflicts with the managed fork launch`);
    }
    if (WARNED_FORK_FLAGS.has(flag) && !warned.has(flag)) {
      warned.add(flag);
      warnings.push(`warning: ${flag} passed after -- may change the cached prefix`);
    }
  }
  return { warnings };
}

/**
 * True when an explicit `--effort` may split the prompt cache (FR-01.2, feature 05 R-05).
 * Measured non-splitting setups: direct Anthropic API / claude.ai subscription on Claude 5.x models
 * (Fable 5.1+, Opus 5.5, Sonnet 5.5, Haiku 5.5, or default/family aliases).
 */
export function effortMaySplitCache(model: string, env: NodeJS.ProcessEnv = process.env): boolean {
  const truthy = (v: string | undefined): boolean => v === '1' || v?.toLowerCase() === 'true';
  if (
    truthy(env.CLAUDE_CODE_USE_BEDROCK) ||
    truthy(env.CLAUDE_CODE_USE_VERTEX) ||
    truthy(env.CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS)
  ) {
    return true;
  }
  const baseUrl = env.ANTHROPIC_BASE_URL?.trim();
  if (baseUrl && !/^https:\/\/api\.anthropic\.com\/?$/i.test(baseUrl)) return true;
  const m = model.trim().toLowerCase();
  if (!m || m === 'default' || m === 'opus' || m === 'sonnet' || m === 'haiku') return false;
  if (/^claude-(opus|sonnet|haiku)-5[-.]5\b/.test(m)) return false;
  if (/^claude-fable-5[-.]([1-9]|\d{2,})\b/.test(m)) return false;
  return true;
}

type LifetimeSource = Pick<TerminalBase, 'project' | 'shortCache'> & { build?: Usage | null };

export function lifetimeMs(config: Config, base?: LifetimeSource): number {
  const configured = config.lifetimeMin * 60_000;
  // Missing split counts give no evidence about the TTL. A reported zero only counts with a write.
  const build = base?.build;
  const shortWrite = build && build.cacheWrite > 0 && build.cacheWrite1h === 0;
  return base && (shortWrite || base.shortCache || fiveMinuteCache(base.project))
    ? Math.min(configured, FIVE_MINUTES_MS)
    : configured;
}

/** Current while the last read is younger than the lifetime less the margin (FR-02.1). */
export function isCurrent(config: Config, base: TerminalBase, nowMs: number): boolean {
  if (base.status !== 'current') return false;
  const ttl = lifetimeMs(config, base);
  const margin = config.marginMin * 60_000;
  // A full five-minute margin would make a short base expire as soon as it was created.
  const effectiveMargin = ttl <= FIVE_MINUTES_MS && margin >= ttl ? ttl / 10 : margin;
  return nowMs - Date.parse(base.lastReadAt) <= ttl - effectiveMargin;
}

export type OpenCase = 'warm' | 'cold' | 'expired' | 'packet changed';

export interface OpenDecision {
  case: OpenCase;
  /** The base to fork when warm. */
  base: TerminalBase | null;
  /** Packet changed: the most recent base of the same stem, when still current (FR-03.4). */
  previous: TerminalBase | null;
  changedFiles: string[];
  /** Why an expired base is rebuilt: last read, missing session, broken read. */
  cause: string | null;
}

function latest(list: TerminalBase[]): TerminalBase | null {
  return [...list].sort((a, b) => Date.parse(b.builtAt) - Date.parse(a.builtAt))[0] ?? null;
}

function hhmm(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function changedFiles(before: Record<string, string>, after: Record<string, string>): string[] {
  const out: string[] = [];
  for (const [label, sha] of Object.entries(after)) if (before[label] !== sha) out.push(label);
  for (const label of Object.keys(before)) if (!(label in after)) out.push(`${label} (removed)`);
  return out;
}

export function packetFileHashes(packet: Packet): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of packet.files) out[f.label] = f.sha;
  return out;
}

/** Which of the four cases an `open` of this key is (FR-02.2, FR-03.1). */
export function decideOpen(config: Config, bases: TerminalBase[], t: TerminalPrepared, nowMs: number): OpenDecision {
  const own = latest(bases.filter((b) => b.key === t.key && b.status !== 'replaced'));
  const none = { base: null, previous: null, changedFiles: [], cause: null };
  if (own) {
    if (isCurrent(config, own, nowMs)) return { ...none, case: 'warm', base: own };
    let cause: string;
    if (own.status === 'gone') cause = `base session ${own.session} is missing`;
    else if (own.status === 'broken') cause = own.cause ?? 'a fork read far less than the base';
    else cause = `last read ${hhmm(own.lastReadAt)}`;
    return { ...none, case: 'expired', cause };
  }
  const others = bases.filter((b) => b.stem === t.stem && b.packetHash !== t.packet.hash && b.status !== 'replaced');
  const prev = latest(others);
  if (prev) {
    const files = changedFiles(prev.packetFiles, packetFileHashes(t.packet));
    const keepable = latest(others.filter((b) => isCurrent(config, b, nowMs)));
    return {
      ...none,
      case: 'packet changed',
      previous: keepable,
      changedFiles: keepable ? changedFiles(keepable.packetFiles, packetFileHashes(t.packet)) : files,
    };
  }
  return { ...none, case: 'cold' };
}

/** Input-token equivalents and list-price dollars of one usage on a model (feature 07 FR-04). */
export function usageCost(model: string, u: { input: number; cacheWrite: number; cacheRead: number }): { equivalents: number; usd: number | null } {
  const r = modelRatios(model);
  const equivalents = u.input * r.input + u.cacheWrite * r.write1h + u.cacheRead * r.read;
  const rate = usdPerEquivalentAtList(model);
  return { equivalents: Math.round(equivalents), usd: rate === null ? null : equivalents * rate };
}

function money(c: { equivalents: number; usd: number | null }): string {
  return c.usd === null ? `~${c.equivalents} input-token equivalents` : `~$${c.usd.toFixed(3)}`;
}

/** Recorded counts of the stem's latest build and forks, for the cost line (FR-03.1). */
function recordedCounts(
  bases: TerminalBase[],
  t: TerminalPrepared,
): { build: Usage | null; warmupWrite: number | null; firstForkWrite: number | null; fork: TerminalBase | null } {
  const mine = bases.filter((b) => b.stem === t.stem).sort((a, b) => Date.parse(b.builtAt) - Date.parse(a.builtAt));
  const built = mine.find((b) => b.build) ?? null;
  const build = built?.build ?? null;
  const warmupWrite = built?.warmup ? built.warmup.input + built.warmup.cacheWrite : null;
  const firstForkWrite =
    (built?.warmup ? mine.find((b) => b.warmup && b.firstForkWrite !== null) : mine.find((b) => b.firstForkWrite !== null))?.firstForkWrite ?? null;
  const fork = mine.find((b) => b.forkWrite !== null && b.forkRead !== null) ?? null;
  return { build, warmupWrite, firstForkWrite, fork };
}

/** The one status line every `open` prints before Claude Code starts (FR-03.1). */
export function openLine(d: OpenDecision, bases: TerminalBase[], t: TerminalPrepared): string {
  const counts = recordedCounts(bases, t);
  if (d.case === 'warm' && d.base) {
    const f = counts.fork;
    const cost = f
      ? `; fork writes ~${f.forkWrite} tokens and reads ~${f.forkRead}, ${money(usageCost(t.model, { input: 0, cacheWrite: f.forkWrite!, cacheRead: f.forkRead! }))} (estimated)`
      : '; the fork writes only its own part (cost unknown until a fork is recorded)';
    return `warm: forking base started ${hhmm(d.base.builtAt)}${cost}`;
  }
  const head =
    d.case === 'cold'
      ? 'cold: building base'
      : d.case === 'expired'
        ? `expired: rebuilding base (${d.cause})`
        : `packet changed: rebuilding base (${d.changedFiles.join(', ') || 'packet files'})`;
  if (counts.build) {
    const write = counts.build.input + counts.build.cacheWrite + (counts.warmupWrite ?? 0) + (counts.firstForkWrite ?? 0);
    const c = usageCost(t.model, { input: 0, cacheWrite: write, cacheRead: counts.build.cacheRead });
    return `${head}; build and first fork write ~${write} tokens, ${money(c)} (estimated)`;
  }
  return `${head}; writes ~${t.packetTokens} packet tokens plus the first fork's part; cost unknown until the first build is recorded`;
}

/** Whether Claude Code still has the session (only the file's presence; nothing in it is read, NG-05). */
export function claudeSessionExists(projectDir: string, session: string): boolean {
  let real = projectDir;
  try {
    real = fs.realpathSync(projectDir);
  } catch {
    // Keep the given path.
  }
  const dirs = [...new Set([sessionFolder(projectDir), sessionFolder(real)])].filter((d) => fs.existsSync(d));
  if (dirs.length === 0) return true; // No session folder to check: let the fork try.
  return dirs.some((d) => fs.existsSync(path.join(d, `${session}.jsonl`)));
}

/** Append a record of a terminal build, fork launch or ping (FR-01.8). */
export function terminalRecord(
  home: string,
  t: Pick<TerminalPrepared, 'projectDir' | 'profileName' | 'engineVersion' | 'model' | 'profile' | 'key' | 'keyParts'> & { packetHash: string },
  fields: Partial<RunRecord> & Pick<RunRecord, 'kind' | 'outcome'>,
  nowMs: number,
): RunRecord {
  const rec: RunRecord = {
    at: new Date(nowMs).toISOString(),
    project: t.projectDir,
    profile: t.profileName,
    mode: TERMINAL_ROUTE,
    engine: 'claude',
    engineVersion: t.engineVersion,
    model: t.model,
    tools: t.profile.tools ? t.profile.tools.join(',') : 'all',
    key: t.key,
    route: TERMINAL_ROUTE,
    packetHash: t.packetHash,
    keyParts: t.keyParts,
    fromSession: null,
    session: null,
    base: 'with-base',
    first: null,
    total: null,
    refPrefix: null,
    readShare: null,
    ownTokens: null,
    cacheMiss: false,
    ...fields,
  };
  appendRecord(home, rec);
  return rec;
}

/**
 * The warm-up resume right after a build (FR-01.3): one headless resume of the new base, so the resumed
 * form of its history is written once, under the build's lock, and every fork reads the whole base. A
 * failed warm-up keeps the base (the first fork or ping then writes that part, as before); it is recorded.
 */
async function warmUpTerminalBase(
  home: string,
  t: TerminalPrepared,
  shared: string[],
  session: string,
  runner: (o: RunOptions) => Promise<EngineRun>,
  now: () => number,
): Promise<Usage | null> {
  const run = await runner({
    mode: 'system-prompt',
    profile: t.profile,
    model: t.model,
    cwd: t.projectDir,
    stdin: TERMINAL_WARMUP_MESSAGE,
    rawArgs: pingArgs(shared, session),
  });
  terminalRecord(
    home,
    { ...t, packetHash: t.packet.hash },
    {
      kind: 'warmup',
      fromSession: session,
      session: run.session,
      first: run.first,
      total: run.total,
      outcome: run.ok ? 'ok' : 'error',
      ...(run.ok ? {} : { error: run.error ?? 'warm-up failed' }),
    },
    now(),
  );
  return run.ok ? (run.first ?? null) : null;
}

/** Build one headless base and warm it up (FR-01.3); a failed build is retried once (FR-01.6). */
export async function buildTerminalBase(
  home: string,
  t: TerminalPrepared,
  runner: (o: RunOptions) => Promise<EngineRun>,
  now: () => number,
): Promise<{ base: TerminalBase } | { error: string }> {
  const packetFile = renderPacket(home, t.packet, { now: now() });
  const shared = sharedArgs(t, packetFile);
  let last = '';
  for (let attempt = 1; attempt <= 2; attempt++) {
    const run = await runner({
      mode: 'system-prompt',
      profile: t.profile,
      model: t.model,
      cwd: t.projectDir,
      stdin: TERMINAL_BUILD_MESSAGE,
      rawArgs: buildArgs(shared),
    });
    const ok = run.ok && !!run.session;
    terminalRecord(
      home,
      { ...t, packetHash: t.packet.hash },
      {
        kind: 'build',
        session: run.session,
        first: run.first,
        total: run.total,
        costUsd: run.costUsd ?? null,
        outcome: ok ? 'ok' : 'error',
        attempt,
        ...(ok ? {} : { error: run.error ?? 'no session ID' }),
      },
      now(),
    );
    if (ok) {
      const warmup = await warmUpTerminalBase(home, t, shared, run.session!, runner, now);
      const at = new Date(now()).toISOString();
      const base: TerminalBase = {
        session: run.session!,
        key: t.key,
        stem: t.stem,
        project: t.projectDir,
        model: t.model,
        engineVersion: t.engineVersion,
        profile: t.profileName,
        login: t.login,
        packetHash: t.packet.hash,
        packetFile,
        packetFiles: packetFileHashes(t.packet),
        excludePaths: t.packet.excludePaths,
        packetTokens: t.packetTokens,
        builtAt: at,
        lastReadAt: at,
        lastReadBy: 'build',
        status: 'current',
        cause: null,
        forks: 0,
        pings: 0,
        build: run.first,
        ...(fiveMinuteCache(t.projectDir) ? { shortCache: true } : {}),
        warmup,
        firstForkAt: null,
        firstForkWrite: null,
        forkWrite: null,
        forkRead: null,
        refRead: null,
        reported: false,
      };
      new TerminalStore(home).update((d) => {
        // A rebuilt key's older current bases are replaced (gone and broken keep their cause); their
        // sessions stay with Claude Code (FR-02.4).
        for (const b of d.bases) if (b.key === t.key && b.status === 'current') b.status = 'replaced';
        d.bases.push(base);
      });
      return { base };
    }
    last = run.error ?? 'the engine gave no session ID';
  }
  return { error: last };
}

/**
 * A fork's first request was reported (FR-02.1, FR-07.3): it reads **that** base session, and gives
 * the base its reference read or a broken mark.
 */
export function recordForkFirstRequest(home: string, baseSession: string, first: Usage, nowMs: number): TerminalBase | null {
  const at = new Date(nowMs).toISOString();
  return new TerminalStore(home).updateBase(baseSession, (b) => {
    if (Date.parse(at) > Date.parse(b.lastReadAt)) {
      b.lastReadAt = at;
      b.lastReadBy = 'fork';
    }
    b.reported = true;
    if (b.firstForkAt === null) {
      b.firstForkAt = at;
      b.firstForkWrite = first.input + first.cacheWrite;
      return;
    }
    b.forkWrite = first.input + first.cacheWrite;
    b.forkRead = first.cacheRead;
    if (b.status !== 'current') return;
    if (b.refRead === null) {
      if (first.cacheRead >= b.packetTokens) {
        b.refRead = first.cacheRead;
      } else {
        b.status = 'broken';
        b.cause = `a fork read ${first.cacheRead} tokens, less than the packet's ${b.packetTokens}`;
      }
      return;
    }
    if (b.refRead - first.cacheRead >= b.packetTokens / 2) {
      b.status = 'broken';
      b.cause = `a fork read ${first.cacheRead} tokens against the reference ${b.refRead}`;
    }
  });
}

/** Start the detached watcher process of one key (FR-04.3). */
export function spawnTerminalWatcher(key: string, owner: string): number | null {
  // Tests set this so no detached process outlives them.
  if (process.env.FABER_CACHE_NO_DETACH === '1') return null;
  // The CLI's own file: dist/src/cli.js next to this module.
  const cli = path.join(path.dirname(fileURLToPath(import.meta.url)), 'cli.js');
  try {
    const child = spawn(process.execPath, [cli, 'terminal-watch', '--key', key, '--owner', owner], {
      detached: true,
      stdio: 'ignore',
      env: process.env,
    });
    child.unref();
    return child.pid ?? null;
  } catch {
    return null;
  }
}

/** The keep-awake note for a platform and setting (FR-06). */
export function keepAwakeNote(platform: NodeJS.Platform, setting: boolean): string | null {
  if (platform !== 'darwin') return 'not available on this system';
  return setting ? null : 'off';
}

/** Cost of one ping and of a fully idle span against one rebuild (FR-04.5). */
export function keepWarmCost(base: TerminalBase, model: string, spanMs: number): { ping: string; idle: string; rebuild: string } {
  const size = base.packetTokens + 20_000;
  // A recorded ping's write when there is one; else the 2026-12-14 measurement (`R-03`).
  const pingWrite = typeof base.lastPingWrite === 'number' ? base.lastPingWrite : 4_300;
  const ping = usageCost(model, { input: 0, cacheWrite: pingWrite, cacheRead: size });
  const pings = Math.floor(spanMs / (TERMINAL_IDLE_GAP_MIN * 60_000));
  const idle = { equivalents: ping.equivalents * pings, usd: ping.usd === null ? null : ping.usd * pings };
  const rebuildWrite =
    (base.build ? base.build.input + base.build.cacheWrite : base.packetTokens) + (base.warmup ? base.warmup.input + base.warmup.cacheWrite : 0);
  const rebuild = usageCost(model, { input: 0, cacheWrite: rebuildWrite + (base.firstForkWrite ?? 0), cacheRead: 0 });
  return { ping: money(ping), idle: `${money(idle)} (${pings} ping${pings === 1 ? '' : 's'})`, rebuild: money(rebuild) };
}

export function isWatcherAlive(w: TerminalWatcher | undefined, nowMs: number): boolean {
  if (!w) return false;
  if (w.state !== 'running' && w.state !== 'lapsed') return false;
  return nowMs - Date.parse(w.heartbeatAt) <= TERMINAL_HEARTBEAT_STALE_MS;
}

export interface WatcherAction {
  line: string | null;
  started: boolean;
  stopped: boolean;
}

/**
 * Start, update or stop the key's watcher (FR-04.2): none running starts one; a running one keeps its
 * end time unless a time or duration is given, and `off` stops it.
 */
export function applyKeepWarm(
  home: string,
  config: Config,
  base: TerminalBase,
  choice: KeepWarmChoice,
  opts: { nowMs: number; noKeepAwake?: boolean; platform?: NodeJS.Platform; spawn?: (key: string, owner: string) => number | null },
): WatcherAction {
  const store = new TerminalStore(home);
  const existing = store.watcher(base.key);
  const alive = isWatcherAlive(existing, opts.nowMs);
  const short = lifetimeMs(config, base) <= FIVE_MINUTES_MS;
  if (choice.kind === 'off' || short) {
    const stopped = alive && stopTerminalWatchers(home, { key: base.key, nowMs: opts.nowMs }) > 0;
    const line = short ? `keep-warm off because ${SHORT_CACHE_REASON}` : stopped ? 'keep-warm: stopped for this base' : null;
    return { line, started: false, stopped };
  }
  const settings = terminalSettings(config, base.project);
  const untilMs = choice.kind === 'until' ? choice.untilMs : opts.nowMs + settings.keepWarmHours * 3_600_000;
  const until = new Date(untilMs).toISOString();
  const keepAwake = settings.keepAwake && !opts.noKeepAwake;
  const platform = opts.platform ?? process.platform;
  const stop = `stop: faber-cache keep-warm stop --project ${base.project}`;
  const cost = keepWarmCost(base, base.model, untilMs - opts.nowMs);
  const awake = keepAwakeNote(platform, keepAwake);
  const awakeTextOf = (note: string | null, endIso: string) =>
    note === null ? `computer kept awake until ${hhmm(endIso)}` : note === 'off' ? 'computer may sleep (keep-awake off)' : `keep-awake ${note}`;
  const awakeText = awakeTextOf(awake, until);
  if (alive && existing) {
    // `--no-keep-awake` on a running watcher turns its hold off at the next check; a default open keeps its end time.
    const awakeOff = Boolean(opts.noKeepAwake) && existing.keepAwake;
    if (choice.kind === 'default' && !awakeOff) return { line: null, started: false, stopped: false };
    const runningUntil = choice.kind === 'default' ? existing.until : until;
    // The line describes the watcher as stored after this update, not the request alone.
    const runningKeepAwake = awakeOff ? false : existing.keepAwake;
    const runningNote = keepAwakeNote(platform, runningKeepAwake);
    const runningCost = keepWarmCost(base, base.model, Math.max(0, Date.parse(runningUntil) - opts.nowMs));
    store.update((d) => {
      const w = d.watchers[base.key];
      if (w) {
        w.until = runningUntil;
        if (awakeOff) {
          w.keepAwake = false;
          w.keepAwakeNote = runningNote;
        }
      }
    });
    return {
      line: `keep-warm: until ${hhmm(runningUntil)} (the running watcher takes it at its next check); one ping ${runningCost.ping}, idle span ${runningCost.idle} vs rebuild ${runningCost.rebuild} (estimated); ${awakeTextOf(runningNote, runningUntil)}; ${stop}`,
      started: false,
      stopped: false,
    };
  }
  const owner = crypto.randomUUID();
  const at = new Date(opts.nowMs).toISOString();
  store.update((d) => {
    d.watchers[base.key] = {
      key: base.key,
      project: base.project,
      owner,
      pid: null,
      startedAt: at,
      until,
      heartbeatAt: at,
      state: 'running',
      pings: 0,
      lastPingAt: null,
      lapsedAt: null,
      error: null,
      keepAwake,
      keepAwakeActive: false,
      keepAwakeNote: awake,
      packetHash: base.packetHash,
    };
  });
  const pid = (opts.spawn ?? spawnTerminalWatcher)(base.key, owner);
  store.update((d) => {
    const w = d.watchers[base.key];
    if (w && w.owner === owner) w.pid = pid;
  });
  return {
    line: `keep-warm: until ${hhmm(until)}; one ping ${cost.ping}, idle span ${cost.idle} vs rebuild ${cost.rebuild} (estimated); ${awakeText}; ${stop}`,
    started: true,
    stopped: false,
  };
}

function stopWatcherProcess(w: TerminalWatcher | undefined): void {
  if (!w?.pid) return;
  try {
    process.kill(w.pid, 'SIGTERM');
  } catch {
    // Already gone.
  }
}

/** `keep-warm stop`: the key's watcher, or with `all` every terminal watcher; never a desktop one (FR-04.4, NG-02). */
export function stopTerminalWatchers(home: string, opts: { key?: string; all?: boolean; nowMs: number }): number {
  const store = new TerminalStore(home);
  const stopped: TerminalWatcher[] = [];
  store.update((d) => {
    for (const w of Object.values(d.watchers)) {
      if (!opts.all && w.key !== opts.key) continue;
      if (!isWatcherAlive(w, opts.nowMs)) continue;
      stopped.push({ ...w });
      w.state = 'stopped';
      w.keepAwakeActive = false;
      w.owner = `stopped-${w.owner}`;
    }
  });
  for (const w of stopped) stopWatcherProcess(w);
  return stopped.length;
}

