import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import { desktopRuntimeVersion, Health } from './health.js';
import * as path from 'node:path';
import { FIVE_MINUTES_MS, promptCacheTtl } from './claude-settings.js';
import { Config, DEFAULTS, gitMainCheckoutRoot, resolveProject } from './config.js';
import { writeContentFileSync } from './content-file.js';
import { withLockSync } from './lock.js';
import { buildPacket, PACKET_HINT, Packet, PacketError, PacketFile, sha256 } from './packet.js';
import { computeHandoffPoint, type HandoffPoint, parseHandoffWarnAt, priceStepTable, settingsHandoffPoint, startFromRequestSizes } from './handoff-point.js';
import { modelRatios } from './prices.js';
import { appendDesktopRecord, recordPacketRender } from './records.js';

/** Maximum bytes per desktop packet chunk file so every file fits one Read call (feature 06 FR-02.1, R-01). */
export const MAX_DESKTOP_CHUNK_BYTES = 24_000;
/** Maximum lines per desktop packet chunk file (safely below Claude Code's 2000-line Read window). */
export const MAX_DESKTOP_CHUNK_LINES = 800;

/** Measured desktop app head size (~47K tokens, feature 06 §2.3 & FR-04.4). */
export const DESKTOP_HEAD_TOKENS = 47_000;
/** Approximate shared head (~20K tokens) that is not rewritten on expiry (§2.3). */
export const DESKTOP_SHARED_HEAD_TOKENS = 20_000;
/** Measured requests and write tokens per keep-warm wake (feature 06 FR-03.3, FR-03.4, R-06). */
export const DESKTOP_PING_REQUESTS = 2;
export const DESKTOP_PING_WRITE_TOKENS = 800;
export const DESKTOP_STOP_REQUESTS = 1;
export const DESKTOP_STOP_WRITE_TOKENS = 390;
/** Default idle gap before keep-warm pings (50 minutes, FR-03.2). */
export const DESKTOP_IDLE_GAP_MIN = 50;
/** Heartbeat staleness threshold (2 minutes; watcher heartbeats every 10 s, FR-03.3). */
export const DESKTOP_HEARTBEAT_STALE_MS = 2 * 60_000;

export type DesktopModelSource = 'session' | 'hook' | 'unknown';

export type KeepWarmState =
  | 'off'
  | 'running'
  | 'stopped'
  | 'lapsed'
  | 'lapsed-ended'
  | 'replaced'
  | 'error';

export interface DesktopKeepWarm {
  enabled: boolean;
  until: string | null;
  state: KeepWarmState;
  pings: number;
  lastPingAt: string | null;
  stoppedAt: string | null;
  forkStopAt: string | null;
  lapsedAt: string | null;
  resumedAt: string | null;
  errorAt: string | null;
  errorCode: number | null;
  heartbeatAt: string | null;
  keepAwakeSetting: boolean;
  keepAwakeActive: boolean;
  keepAwakePlatformNote: string | null;
}

export interface DesktopBaseRecord {
  id: string;
  project: string;
  model: string;
  /** How the model was obtained (R-08: desktop SessionStart omits model, so the skill passes it). */
  modelSource: DesktopModelSource;
  startedAt: string;
  /** The band reads this estimate from the registry without loading Claude settings itself. */
  cacheLifetimeMs?: number;
  /** Feature 05 full packet hash, used for staleness checks (feature 06 FR-04.3). */
  packetHash: string;
  /** Content hash of the desktop-only packet (files not auto-loaded by the app). */
  desktopPacketHash: string;
  packetBytes: number;
  /** Labels of files included in the desktop packet. */
  packetFiles: string[];
  /** Labels of files auto-loaded by the desktop app (left out of the desktop packet, FR-02.4). */
  appLoadedFiles: string[];
  /** Rendered chunk files that the skill reads with Read. */
  chunkFiles: string[];
  sessionId: string | null;
  hostSessionId: string | null;
  /** A recorded base start is never confirmed as cached (feature 06 FR-02.1, AC-14). */
  confirmed: false;
  status: 'current' | 'replaced';
  replacedAt: string | null;
  replacedBy: string | null;
  lastBasePromptAt?: string | null;
  lastForkPromptAt?: string | null;
  /** Last first prompt of a new fork: the only fork prompt that reads (and refreshes) the base's cache entry (FR-03.6). */
  lastForkStartAt?: string | null;
  forkSessionIds?: string[];
  /** Host session IDs of this base's known forks, so a fork of a fork joins this base (FR-02.8). */
  forkHostIds?: string[];
  /** Sub-base: the base whose fork this session was when the skill ran in it (FR-02.7). */
  parentId?: string | null;
  /** False for a base with no packet, kept warm by `faber-cache-keep-warm` (FR-06); missing means true. */
  packet?: boolean;
  keepWarm?: DesktopKeepWarm;
  /** Cache usage of the base and each fork, per session ID, from the plugin's `Stop` hook (FR-05.4). */
  sessionUsage?: Record<string, DesktopSessionUsage>;
  /**
   * Each fork's first prompt (feature 09 FR-04.1): when it came, and the base's likely-warm end time as
   * it was just before that prompt moved it on. Also the day's fork count for `doctor` (FR-04.5).
   */
  forkStarts?: Record<string, { at: string; baseWarmUntil: string | null; judged?: boolean }>;
  /** Feature 09 FR-01: the base's state when not ok; cleared by a new base (a new record). */
  health?: Health | null;
  /** Feature 09 FR-04.2: the desktop app version that ran `faber-cache-base`, when the app reports it. */
  runtimeVersion?: string | null;
  /** Feature 09 FR-04.3: the packet changed since the base started, as the prompt hook last saw it (for the band). */
  stale?: boolean;
}

/**
 * One session's own model requests summed from its transcript (FR-05.4). A fork's transcript starts
 * with the parent's entries; only entries carrying the session's own ID count.
 */
export interface DesktopSessionUsage {
  /** Cache read of the session's first own request: for a fork, what it read from the base. */
  firstRead: number | null;
  read: number;
  write: number;
  input: number;
  output: number;
  requests: number;
  lastRequestAt: string | null;
  updatedAt: string;
  /*
   * Fields below were added for FR-05.4 (AC-67). Records written before them lack them; read them
   * with `sessionSizeFields`, which reports a missing field as unknown (null).
   */
  /** The transcript path the `Stop` hook gave. */
  transcriptPath?: string | null;
  /** Uncached input, cache write and model of the session's first own request. */
  firstInput?: number | null;
  firstWrite?: number | null;
  firstModel?: string | null;
  /** Whether a `/compact` ran before the session's first own request (feature 09 FR-04.1: not judged). */
  firstAfterCompact?: boolean | null;
  /** Size of the last own request: its cache read, cache write and input together. */
  lastRequestSize?: number | null;
  /** Base only: size of its last request in the turn the skill ran (the base with the packet loaded). */
  skillTurnSize?: number | null;
  /** Base only: whether the skill's turn was the session's first. */
  skillTurnFirst?: boolean | null;
  /** Model of the last own request (feature 08 FR-05.7). */
  lastModel?: string | null;
  /** Feature 08 FR-05.5: `B` and `n` (since the start or last restart) from the own requests in order. */
  handoffStart?: number | null;
  handoffRequests?: number | null;
  /** Feature 08 FR-05.7: the hand-off point the `Stop` hook worked out; the band reads it. */
  handoff?: HandoffPoint | null;
}

/** The FR-05.4 size fields of a session's usage, each null when unknown (older records, AC-67). */
export interface DesktopSessionSizeFields {
  transcriptPath: string | null;
  firstRead: number | null;
  firstInput: number | null;
  firstWrite: number | null;
  firstModel: string | null;
  lastRequestAt: string | null;
  lastRequestSize: number | null;
  skillTurnSize: number | null;
  skillTurnFirst: boolean | null;
}

export function sessionSizeFields(u: DesktopSessionUsage | null | undefined): DesktopSessionSizeFields {
  return {
    transcriptPath: u?.transcriptPath ?? null,
    firstRead: u?.firstRead ?? null,
    firstInput: u?.firstInput ?? null,
    firstWrite: u?.firstWrite ?? null,
    firstModel: u?.firstModel ?? null,
    lastRequestAt: u?.lastRequestAt ?? null,
    lastRequestSize: u?.lastRequestSize ?? null,
    skillTurnSize: u?.skillTurnSize ?? null,
    skillTurnFirst: u?.skillTurnFirst ?? null,
  };
}

export interface DesktopPluginSettings {
  keepAwake: boolean;
  /** Hours keep-warm runs when the skill is given no end time (default 4, FR-03.1). */
  keepWarmHours?: number;
  /** A fixed hand-off point replacing the computed one on both surfaces (feature 08 FR-05.1); null when unset. */
  handoffWarnAt?: number | null;
}

/** Default keep-warm span when the skill is given no end time (feature 06 FR-03.1). */
export const DEFAULT_KEEP_WARM_HOURS = 4;

export interface DesktopCostEstimate {
  model: string;
  readWeight: number;
  writeWeight: number;
  baseTokens: number;
  onePingEquivalents: number;
  oneStopEquivalents: number;
  rewriteEquivalents: number;
  recordedPings: number;
  recordedStops: number;
  recordedEquivalents: number;
  idleSpanPings: number;
  idleSpanEquivalents: number;
  /** Where the base size came from: the session's last recorded request (FR-03.11) or packet + desktop head. */
  sizeSource: 'session' | 'packet';
  estimated: true;
}

export interface DesktopPacket {
  project: string;
  fullPacket: Packet;
  files: PacketFile[];
  appLoadedFiles: PacketFile[];
  hash: string;
  bytes: number;
  text: string;
}

export interface StartDesktopBaseRequest {
  project: string;
  model?: string;
  modelSource?: DesktopModelSource;
  sessionId?: string | null;
  hostSessionId?: string | null;
  now?: number;
  maxChunkBytes?: number;
  maxChunkLines?: number;
}

/** Another current base of the same project and model, still active (FR-02.6). */
export interface ActiveDesktopBase {
  id: string;
  startedAt: string;
  model: string;
}

export interface StartDesktopBaseResult {
  base: DesktopBaseRecord;
  replacedBaseId: string | null;
  /** Set for a sub-base: the base this session was a fork of (FR-02.7). No packet files are listed then. */
  parentBaseId: string | null;
  /** An active base of the same project and model in another session, for the skill's warning (FR-02.6). */
  activeBase: ActiveDesktopBase | null;
  /** The session title the skill sets through the app's title tool (FR-07.2). */
  title: string;
  chunkFiles: string[];
  packetFiles: string[];
  appLoadedFiles: string[];
}

interface DesktopBasesFile {
  bases: DesktopBaseRecord[];
  /** Price steps per model family, for the band's fallback before a session's first `Stop` (feature 08 FR-05.7). */
  priceSteps?: { match: string[]; above: number; name: string }[];
}

export function defaultKeepWarm(keepAwakeSetting = true): DesktopKeepWarm {
  return {
    enabled: false,
    until: null,
    state: 'off',
    pings: 0,
    lastPingAt: null,
    stoppedAt: null,
    forkStopAt: null,
    lapsedAt: null,
    resumedAt: null,
    errorAt: null,
    errorCode: null,
    heartbeatAt: null,
    keepAwakeSetting,
    keepAwakeActive: false,
    keepAwakePlatformNote: null,
  };
}

/**
 * Read desktop plugin settings from `<cache-home>/desktop-plugin.json`
 * (defaults: `keepAwake: true` (FR-03.8), `keepWarmHours: 4` (FR-03.1); `handoffWarnAt` null unless set to a positive
 * whole number, feature 08 FR-05.1 and FR-05.9).
 */
export function loadDesktopPluginSettings(
  home: string,
): { keepAwake: boolean; keepWarmHours: number; handoffWarnAt: number | null } {
  const file = path.join(home, 'desktop-plugin.json');
  let raw: Partial<DesktopPluginSettings> = {};
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<DesktopPluginSettings>;
  } catch {
    raw = {};
  }
  const hours = typeof raw.keepWarmHours === 'number' && raw.keepWarmHours > 0 ? raw.keepWarmHours : DEFAULT_KEEP_WARM_HOURS;
  return { keepAwake: raw.keepAwake !== false, keepWarmHours: hours, handoffWarnAt: parseHandoffWarnAt(raw.handoffWarnAt) };
}

export function saveDesktopPluginSettings(home: string, settings: DesktopPluginSettings): void {
  const file = path.join(home, 'desktop-plugin.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(settings, null, 2) + '\n');
  fs.renameSync(tmp, file);
}

/** Model-specific price ratios from the shipped price table (FR-04.4 & §2.3; feature 07 FR-04.6); unknown models fall back to FR-09.6. */
export function desktopModelPriceWeights(model: string): { read: number; write1h: number } {
  const r = modelRatios(model);
  return { read: r.read, write1h: r.write1h };
}

/**
 * Estimate keep-warm ping/stop cost vs rewriting the base once (feature 06 FR-04.4, AC-12, AC-19).
 * Uses measured desktop head + packet size and measured request counts; always marked `estimated: true`.
 */
export function estimateDesktopKeepWarmCost(opts: {
  model: string;
  packetBytes: number;
  pings?: number;
  stops?: number;
  spanMinutes?: number;
  /** The session's own size from its `Stop` hook record (last request: read + write + input), when known (FR-03.11). */
  sessionTokens?: number | null;
}): DesktopCostEstimate {
  const { read: readWeight, write1h: writeWeight } = desktopModelPriceWeights(opts.model);
  const packetTokens = Math.ceil(opts.packetBytes / 4);
  const fromSession = typeof opts.sessionTokens === 'number' && opts.sessionTokens > 0;
  const baseTokens = fromSession ? opts.sessionTokens! : DESKTOP_HEAD_TOKENS + packetTokens;
  const rewriteTokens = fromSession
    ? Math.max(0, baseTokens - DESKTOP_SHARED_HEAD_TOKENS)
    : Math.max(packetTokens, baseTokens - DESKTOP_SHARED_HEAD_TOKENS);

  const onePingEquivalents = Math.round(
    DESKTOP_PING_REQUESTS * baseTokens * readWeight + DESKTOP_PING_WRITE_TOKENS * writeWeight,
  );
  const oneStopEquivalents = Math.round(
    DESKTOP_STOP_REQUESTS * baseTokens * readWeight + DESKTOP_STOP_WRITE_TOKENS * writeWeight,
  );
  const rewriteEquivalents = Math.round(rewriteTokens * writeWeight);

  const recordedPings = opts.pings ?? 0;
  const recordedStops = opts.stops ?? 0;
  const recordedEquivalents = recordedPings * onePingEquivalents + recordedStops * oneStopEquivalents;

  const spanMin = Math.max(0, opts.spanMinutes ?? 0);
  const idleSpanPings = Math.floor(spanMin / DESKTOP_IDLE_GAP_MIN);
  const idleSpanEquivalents =
    spanMin > 0 ? idleSpanPings * onePingEquivalents + oneStopEquivalents : 0;

  return {
    model: opts.model,
    readWeight,
    writeWeight,
    baseTokens,
    onePingEquivalents,
    oneStopEquivalents,
    rewriteEquivalents,
    recordedPings,
    recordedStops,
    recordedEquivalents,
    idleSpanPings,
    idleSpanEquivalents,
    sizeSource: fromSession ? 'session' : 'packet',
    estimated: true,
  };
}

/** A base's own recorded size: its last request as kept by the `Stop` hook (FR-05.4), or null before that. */
export function baseSessionTokens(base: DesktopBaseRecord): number | null {
  if (!base.sessionId) return null;
  const size = base.sessionUsage?.[base.sessionId]?.lastRequestSize;
  return typeof size === 'number' && size > 0 ? size : null;
}

/** Last time a base was likely read: start, ping, stop, base prompt, new fork, own last request (FR-02.6, FR-04). */
export function baseLastActivityMs(base: DesktopBaseRecord): number {
  const ts = (iso: string | null | undefined): number => {
    if (!iso) return 0;
    const t = Date.parse(iso);
    return Number.isNaN(t) ? 0 : t;
  };
  const kw = base.keepWarm;
  const own = base.sessionId ? base.sessionUsage?.[base.sessionId]?.lastRequestAt : null;
  return Math.max(
    ts(base.startedAt),
    ts(kw?.lastPingAt),
    ts(kw?.stoppedAt),
    ts(base.lastBasePromptAt),
    ts(base.lastForkStartAt),
    ts(own),
  );
}

// The CLI and the app can see different environments. Retain a known short lifetime across processes.
export function desktopLifetimeMs(
  base: Pick<DesktopBaseRecord, 'project' | 'cacheLifetimeMs'>,
  configuredMs = DEFAULTS.lifetimeMin * 60_000,
  ttl = promptCacheTtl(base.project),
): number {
  if (ttl === '5m') return Math.min(FIVE_MINUTES_MS, configuredMs);
  if (ttl === '1h') return Math.min(60 * 60_000, configuredMs);
  const saved = base.cacheLifetimeMs;
  return typeof saved === 'number' && saved > 0 ? Math.min(saved, configuredMs) : configuredMs;
}

/**
 * Whether a base is still active for the second-base guard: its watcher's heartbeat is fresh, or it
 * was last read within one lifetime (FR-02.6).
 */
export function isDesktopBaseActive(
  base: DesktopBaseRecord,
  nowMs: number,
  lifetimeMs = DEFAULTS.lifetimeMin * 60_000,
  ttl = promptCacheTtl(base.project),
): boolean {
  if (base.status !== 'current') return false;
  const kw = base.keepWarm;
  const hb = kw?.heartbeatAt ? Date.parse(kw.heartbeatAt) : NaN;
  const effectiveMs = desktopLifetimeMs(base, lifetimeMs, ttl);
  // A leftover heartbeat cannot extend a cache too short for the watcher to maintain.
  if (effectiveMs > FIVE_MINUTES_MS && kw?.state === 'running' && nowMs - hb <= DESKTOP_HEARTBEAT_STALE_MS) return true;
  const last = baseLastActivityMs(base);
  return last > 0 && nowMs - last <= effectiveMs;
}

/** Short model name for a title: `claude-opus-5-5` -> `Opus 5.5`; anything else as given. */
export function displayModelName(model: string): string {
  const m = /^(?:claude-)?([a-z]+)-(\d+)-(\d+)(?:$|[-@\[])/i.exec(model.trim());
  if (!m) return model.trim() || 'unknown';
  return `${m[1][0].toUpperCase()}${m[1].slice(1).toLowerCase()} ${m[2]}.${m[3]}`;
}

/**
 * A typed `faber-cache-base` skill prompt, with or without the plugin prefix (FR-02.6, R-09: the hook
 * sees the prompt as typed, before the skill is expanded). `isNew` is true when the first argument is `new`.
 */
export function parseBaseSkillPrompt(prompt: string): { isNew: boolean } | null {
  const m = /^\s*\/(?:faber-cache-desktop:)?faber-cache-base(?=\s|$)([\s\S]*)$/.exec(prompt);
  if (!m) return null;
  return { isNew: /^\s*new(?:\s|$)/i.test(m[1]) };
}

/** Two project folders are one project when they are the same folder or git worktrees of one repository. */
export function sameDesktopProject(a: string, b: string): boolean {
  if (a === b) return true;
  return gitMainCheckoutRoot(a) === gitMainCheckoutRoot(b);
}

/**
 * The second-base guard before any request (FR-02.6, AC-50): the active bases of the prompt's project
 * when `prompt` is a `faber-cache-base` prompt (not `new`) in a session that is not itself a base or a
 * fork of one; otherwise `null`. The hook input carries no model (R-08), so any active base of the project
 * counts, newest first.
 */
export function desktopBaseGuard(
  home: string,
  opts: { sessionId: string | null; prompt: string; cwd: string; now: number; lifetimeMs: number },
): ActiveDesktopBase[] | null {
  const skill = parseBaseSkillPrompt(opts.prompt);
  if (!skill || skill.isNew) return null;
  if (extractForkParentHostId(opts.prompt)) return null;
  const bases = new DesktopBaseRegistry(home).load();
  const sid = opts.sessionId;
  // The same session refreshes its own base, and a fork becomes a sub-base: neither writes the packet again.
  if (sid && bases.some((b) => b.sessionId === sid || b.forkSessionIds?.includes(sid))) return null;
  const project = resolveProject(opts.cwd);
  const ttl = promptCacheTtl(project);
  const active = bases
    .filter(
      (b) =>
        b.packet !== false &&
        !b.parentId &&
        sameDesktopProject(b.project, project) &&
        isDesktopBaseActive(b, opts.now, opts.lifetimeMs, b.project === project ? ttl : promptCacheTtl(b.project)),
    )
    .reverse()
    .map((b) => ({ id: b.id, startedAt: b.startedAt, model: b.model }));
  return active.length > 0 ? active : null;
}

/**
 * Added to a fork's first prompt by the `UserPromptSubmit` hook (FR-07.3): the app names a fork after
 * the base's first message, so the model names it after its own task. It comes after the base's prefix.
 */
export const FORK_TITLE_INSTRUCTION =
  "FaberSEP Cache: this session is a fork of the project's base. Set this session's title to a short name of " +
  'this task (at most about six words, in the language of the project\'s files), without "fork" or the project ' +
  'name, with the app\'s session title tool (a deferred tool: load it first with a tool search for "session title"). ' +
  'Do it once, alongside your first step, and do not mention it.';

/**
 * The base's session title: `Base · <model> · <day.month> <HH:MM> · <project>` in local time (FR-07.2).
 * The start time tells apart several bases of one day; the project is the main checkout's folder name,
 * so a base the app opens in a git worktree is still named after its repository.
 */
export function desktopBaseTitle(projectDir: string, model: string, nowMs: number): string {
  const d = new Date(nowMs);
  const two = (n: number): string => String(n).padStart(2, '0');
  const when = `${two(d.getDate())}.${two(d.getMonth() + 1)} ${two(d.getHours())}:${two(d.getMinutes())}`;
  const project = path.basename(gitMainCheckoutRoot(path.resolve(projectDir)));
  return `Base \u00b7 ${displayModelName(model)} \u00b7 ${when} \u00b7 ${project}`;
}

/**
 * Parse a keep-warm end time (`HH:MM` in local time on the current local day, or an ISO-8601 timestamp)
 * and refuse times in the past (AC-05).
 */
export function parseKeepWarmUntil(input: string, nowMs: number): { ok: true; untilMs: number; untilIso: string } | { ok: false; error: string } {
  const raw = input.trim();
  if (!raw) return { ok: false, error: 'end time is required' };
  let untilMs: number;
  const hhmm = /^(\d{1,2}):(\d{2})$/.exec(raw);
  if (hhmm) {
    const h = Number(hhmm[1]);
    const m = Number(hhmm[2]);
    if (h < 0 || h > 23 || m < 0 || m > 59) return { ok: false, error: `invalid time "${raw}"; use HH:MM (24-hour)` };
    const d = new Date(nowMs);
    d.setHours(h, m, 0, 0);
    untilMs = d.getTime();
  } else {
    untilMs = Date.parse(raw);
    if (Number.isNaN(untilMs)) return { ok: false, error: `invalid time "${raw}"; use HH:MM or ISO-8601` };
  }
  if (untilMs <= nowMs) {
    return { ok: false, error: `the time ${raw} has already passed; choose a future end time` };
  }
  return { ok: true, untilMs, untilIso: new Date(untilMs).toISOString() };
}

/**
 * Extract a parent host session ID (`local_<id>`) from a desktop fork's first `UserPromptSubmit` note (R-04).
 * Returns null if the prompt carries no fork note (e.g. a new session opened without Fork, AC-23).
 */
export function extractForkParentHostId(prompt: string): string | null {
  if (!prompt || !/forked/i.test(prompt)) return null;
  const match = /\b(local_[A-Za-z0-9_-]+)\b/.exec(prompt);
  return match ? match[1] : null;
}

/**
 * Build the desktop packet for a project: feature 05's packet minus files the desktop app
 * already auto-loads (entry files CLAUDE.md/AGENTS.md, their imports, and memory index) (FR-02.4).
 */
export function buildDesktopPacket(config: Config, projectDir: string): DesktopPacket {
  const fullPacket = buildPacket(config, projectDir);
  const appLoadedFiles = fullPacket.files.filter((f) => f.autoLoaded);
  const files = fullPacket.files.filter((f) => !f.autoLoaded);
  if (files.length === 0) {
    throw new PacketError(
      'the desktop packet has no files beyond what the desktop app is assumed to load',
      [...appLoadedFiles.map((f) => `assumed loaded by app: ${f.label}`), PACKET_HINT],
    );
  }
  const text = files.map((f) => `===== ${f.label} =====\n${f.content.trimEnd()}\n`).join('\n');
  const bytes = files.reduce((n, f) => n + f.bytes, 0);
  const hash = sha256(text).slice(0, 16);
  return { project: fullPacket.project, fullPacket, files, appLoadedFiles, hash, bytes, text };
}

function splitLongLine(line: string, maxBytes: number): string[] {
  const parts: string[] = [];
  let cur = '';
  let curBytes = 0;
  for (const ch of line) {
    const b = Buffer.byteLength(ch, 'utf8');
    if (cur && curBytes + b > maxBytes) {
      parts.push(cur);
      cur = ch;
      curBytes = b;
    } else {
      cur += ch;
      curBytes += b;
    }
  }
  if (cur || parts.length === 0) parts.push(cur);
  return parts;
}

/**
 * Split text into chunks where every chunk is <= maxBytes and <= maxLines,
 * preserving line boundaries whenever a single line fits.
 */
export function chunkTextForRead(
  text: string,
  maxBytes: number = MAX_DESKTOP_CHUNK_BYTES,
  maxLines: number = MAX_DESKTOP_CHUNK_LINES,
): string[] {
  const rawLines = text.replace(/\r\n/g, '\n').split('\n');
  const lines: string[] = [];
  for (const line of rawLines) {
    if (Buffer.byteLength(line, 'utf8') + 1 > maxBytes) {
      lines.push(...splitLongLine(line, Math.max(64, maxBytes - 1)));
    } else {
      lines.push(line);
    }
  }

  const chunks: string[] = [];
  let curLines: string[] = [];
  let curBytes = 0;

  for (const line of lines) {
    const lineBytes = Buffer.byteLength(line, 'utf8') + (curLines.length > 0 ? 1 : 0);
    if (curLines.length > 0 && (curLines.length >= maxLines || curBytes + lineBytes > maxBytes)) {
      chunks.push(curLines.join('\n') + '\n');
      curLines = [line];
      curBytes = Buffer.byteLength(line, 'utf8') + 1;
    } else {
      curLines.push(line);
      curBytes += lineBytes;
    }
  }
  if (curLines.length > 0) chunks.push(curLines.join('\n') + '\n');
  return chunks.length > 0 ? chunks : [''];
}

/**
 * Render the desktop packet into one or more files under `<cache-home>/packets/` so each file
 * fits one `Read` call (FR-02.1, AC-30). Idempotent and never deletes old packet files.
 */
export function renderDesktopPacket(
  home: string,
  dp: DesktopPacket,
  opts: { now?: number; maxChunkBytes?: number; maxChunkLines?: number } = {},
): string[] {
  const maxBytes = opts.maxChunkBytes ?? MAX_DESKTOP_CHUNK_BYTES;
  const maxLines = opts.maxChunkLines ?? MAX_DESKTOP_CHUNK_LINES;

  const appList = dp.appLoadedFiles.length ? dp.appLoadedFiles.map((f) => f.label).join(', ') : '(none)';
  const packetList = dp.files.map((f) => f.label).join(', ');
  const headerPrefix = [
    `[FaberSEP Cache desktop packet — hash: ${dp.hash}]`,
    `Packet files: ${packetList}`,
    `Loaded by the app (assumed, check your instruction settings): ${appList}`,
    'This is a snapshot copy of the listed packet files. The current content of any file is what reading the file returns.',
    '',
  ].join('\n');

  const combined = `${headerPrefix}\n${dp.text}`;
  const rawChunks = chunkTextForRead(combined, maxBytes, maxLines);
  const total = rawChunks.length;
  const dir = path.join(home, 'packets');
  fs.mkdirSync(dir, { recursive: true });

  const written: string[] = [];
  for (let i = 0; i < total; i++) {
    const partNum = String(i + 1).padStart(2, '0');
    const file = path.join(dir, `desktop-${dp.hash}-part-${partNum}-of-${String(total).padStart(2, '0')}.md`);
    writeContentFileSync(file, rawChunks[i]);
    written.push(file);
  }

  // Record the full packet render for packet history / churn tracking.
  const fileHashes: Record<string, string> = {};
  for (const f of dp.fullPacket.files) fileHashes[f.label] = f.sha;
  recordPacketRender(home, dp.project, dp.fullPacket.hash, fileHashes, opts.now ?? Date.now());

  return written;
}

/** Host-local registry of Claude desktop morning bases (feature 06 FR-02, FR-03), written atomically under a lock. */
export class DesktopBaseRegistry {
  readonly file: string;
  readonly lockFile: string;

  constructor(readonly home: string) {
    this.file = path.join(home, 'desktop-bases.json');
    this.lockFile = path.join(home, 'locks', 'desktop-bases.lock');
  }

  load(): DesktopBaseRecord[] {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8')) as Partial<DesktopBasesFile>;
      return Array.isArray(raw.bases) ? raw.bases : [];
    } catch {
      return [];
    }
  }

  forProject(projectDir: string): DesktopBaseRecord[] {
    return this.load().filter((b) => b.project === projectDir);
  }

  get(id: string): DesktopBaseRecord | undefined {
    return this.load().find((b) => b.id === id);
  }

  isReplaced(id: string): boolean {
    const b = this.get(id);
    return b?.status === 'replaced';
  }

  /**
   * Record a base. A base is known by its session (FR-02.3): only a current base of the **same**
   * session is replaced (the skill run again there); bases of other sessions are never replaced.
   */
  record(base: DesktopBaseRecord): { replacedBaseId: string | null } {
    let replacedBaseId: string | null = null;
    this.mutate((data) => {
      for (const existing of data.bases) {
        if (base.sessionId && existing.sessionId === base.sessionId && existing.status === 'current') {
          existing.status = 'replaced';
          // A silently stopped watcher must never write again. Retire it in this same registry update.
          if (existing.keepWarm) {
            existing.keepWarm.state = 'replaced';
            existing.keepWarm.enabled = false;
            existing.keepWarm.keepAwakeActive = false;
          }
          existing.replacedAt = base.startedAt;
          existing.replacedBy = base.id;
          replacedBaseId = existing.id;
        }
      }
      data.bases.push(base);
    });
    return { replacedBaseId };
  }

  update(id: string, fn: (base: DesktopBaseRecord) => void): DesktopBaseRecord | null {
    let updated: DesktopBaseRecord | null = null;
    this.mutate((data) => {
      const target = data.bases.find((b) => b.id === id);
      if (!target) return;
      fn(target);
      updated = { ...target };
    });
    return updated;
  }

  /**
   * Record prompt activity from the plugin's `UserPromptSubmit` hook (FR-03.6).
   * - If `sessionId` matches a base's own `sessionId`, records `lastBasePromptAt` (AC-25).
   * - If `sessionId` is already a known fork of a base, OR `prompt` carries the app's fork note
   *   naming a base's `hostSessionId`, records `lastForkPromptAt` (AC-22).
   * - Otherwise (new session without fork note), records nothing (AC-23).
   */
  recordPromptActivity(opts: {
    sessionId: string | null;
    prompt: string;
    /** This session's own host session ID (`CLAUDE_CODE_HOST_SESSION_ID`), kept for forks of forks (FR-02.8). */
    hostSessionId?: string | null;
    now?: number;
    /** Feature 09 FR-04.2: the desktop app version running this prompt, when reported. */
    runtimeVersion?: string | null;
    lifetimeMs?: number;
  }): { kind: 'base' | 'fork' | 'ignored'; baseId: string | null; firstPrompt: boolean } {
    const { sessionId, prompt } = opts;
    const hostId = opts.hostSessionId?.trim() || null;
    const keepHost = (b: DesktopBaseRecord): void => {
      if (!hostId || hostId === b.hostSessionId) return;
      if (!b.forkHostIds) b.forkHostIds = [];
      if (!b.forkHostIds.includes(hostId)) b.forkHostIds.push(hostId);
    };
    if (!sessionId) return { kind: 'ignored', baseId: null, firstPrompt: false };
    const nowMs = opts.now ?? Date.now();
    const atIso = new Date(nowMs).toISOString();
    const runtime = opts.runtimeVersion?.trim() || null;
    const updateSession = (b: DesktopBaseRecord): void => {
      b.cacheLifetimeMs = desktopLifetimeMs(b, opts.lifetimeMs);
      // Feature 09 FR-04.2: the app (and its Claude Code) changed since the base was started.
      if (!runtime || !b.runtimeVersion || runtime === b.runtimeVersion || b.health) return;
      b.health = {
        state: 'likely-dropped',
        cause: `the desktop app changed from ${b.runtimeVersion} to ${runtime}`,
        advice: 'start a new base with /faber-cache-base',
        at: atIso,
        evidence: { recordedVersion: b.runtimeVersion, currentVersion: runtime },
      };
    };
    let result: { kind: 'base' | 'fork' | 'ignored'; baseId: string | null; firstPrompt: boolean } = {
      kind: 'ignored',
      baseId: null,
      firstPrompt: false,
    };
    let forkOf: { project: string; model: string; baseId: string } | null = null as { project: string; model: string; baseId: string } | null;

    this.mutate((data) => {
      // 1. Direct prompt in a base session.
      const ownBase = [...data.bases].reverse().find((b) => b.sessionId === sessionId);
      if (ownBase) {
        updateSession(ownBase);
        ownBase.lastBasePromptAt = atIso;
        result = { kind: 'base', baseId: ownBase.id, firstPrompt: false };
        return;
      }

      // 2. Prompt in an already-known fork session: recorded for status only. It reads the fork's own,
      // longer cache entry, not the base's, so it does not hold the ping back (FR-03.6, AC-43).
      const knownForkBase = [...data.bases].reverse().find((b) => b.forkSessionIds?.includes(sessionId));
      if (knownForkBase) {
        updateSession(knownForkBase);
        knownForkBase.lastForkPromptAt = atIso;
        keepHost(knownForkBase);
        result = { kind: 'fork', baseId: knownForkBase.id, firstPrompt: false };
        return;
      }

      // 3. First prompt of a fork: carries the app's fork note naming the parent's hostSessionId.
      // The parent is a base, or a fork of a base that is not a base itself; then the new fork joins
      // the nearest base up the chain, whose whole prefix it reads too (FR-02.8).
      const parentHostId = extractForkParentHostId(prompt);
      if (!parentHostId) return;
      const newestFirst = [...data.bases].reverse();
      const byRank = (b: DesktopBaseRecord): number => (b.status === 'current' ? 0 : 1);
      const ranked = newestFirst.map((b, i) => ({ b, i })).sort((x, y) => byRank(x.b) - byRank(y.b) || x.i - y.i).map((x) => x.b);
      const parentBase =
        ranked.find((b) => b.hostSessionId === parentHostId) ?? ranked.find((b) => b.forkHostIds?.includes(parentHostId));
      if (!parentBase) return;
      if (!parentBase.forkSessionIds) parentBase.forkSessionIds = [];
      if (!parentBase.forkSessionIds.includes(sessionId)) parentBase.forkSessionIds.push(sessionId);
      keepHost(parentBase);
      updateSession(parentBase);
      // Feature 09 FR-04.1: the base's likely-warm end as it was before this prompt moves it on.
      const lastMs = baseLastActivityMs(parentBase);
      const lifetimeMs = parentBase.cacheLifetimeMs ?? DEFAULTS.lifetimeMin * 60_000;
      if (!parentBase.forkStarts) parentBase.forkStarts = {};
      parentBase.forkStarts[sessionId] = {
        at: atIso,
        baseWarmUntil: lastMs > 0 ? new Date(lastMs + lifetimeMs).toISOString() : null,
      };
      parentBase.lastForkPromptAt = atIso;
      parentBase.lastForkStartAt = atIso;
      result = { kind: 'fork', baseId: parentBase.id, firstPrompt: true };
      forkOf = { project: parentBase.project, model: parentBase.model, baseId: parentBase.id };
    });

    if (forkOf) {
      appendDesktopRecord(this.home, {
        at: atIso,
        event: 'fork-first-prompt',
        project: forkOf.project,
        model: forkOf.model,
        baseId: forkOf.baseId,
        session: sessionId,
        fromBase: forkOf.baseId,
      });
    }
    return result;
  }

  private mutate(fn: (data: DesktopBasesFile) => void): void {
    withLockSync(this.lockFile, () => {
      const data: DesktopBasesFile = { bases: this.load(), priceSteps: priceStepTable() };
      fn(data);
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n');
      fs.renameSync(tmp, this.file);
    });
  }
}

/**
 * Sum a session's own model requests from a Claude Code transcript (JSON lines). A request is
 * written as several lines with the same `message.id`; each is counted once. Lines from the parent
 * session (a fork's copied history) are skipped by `sessionId`.
 */
export function summarizeTranscriptUsage(
  text: string,
  sessionId: string,
  nowMs: number = Date.now(),
  opts: { skillTurnAt?: string | null } = {},
): DesktopSessionUsage {
  const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  type Req = { at: string | null; u: Record<string, unknown>; model: string | null };
  const byId = new Map<string, Req>();
  /** Times of the session's own user prompts (not tool results or meta lines), in file order. */
  const prompts: string[] = [];
  let anon = 0;
  /** A compaction of this session before its first own request (its summary replaces the base's history). */
  let compactBeforeFirst = false;
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let e: Record<string, unknown>;
    try {
      e = JSON.parse(line) as Record<string, unknown>;
    } catch {
      continue;
    }
    if (e.sessionId !== sessionId) continue;
    const at = typeof e.timestamp === 'string' ? e.timestamp : null;
    const msg = e.message as Record<string, unknown> | undefined;
    if (e.type === 'system' && e.subtype === 'compact_boundary') {
      if (byId.size === 0) compactBeforeFirst = true;
      continue;
    }
    if (e.type === 'user') {
      if (at && e.isMeta !== true && isPromptContent(msg?.content)) prompts.push(at);
      continue;
    }
    if (e.type !== 'assistant') continue;
    const u = msg?.usage as Record<string, unknown> | undefined;
    if (!u || typeof u !== 'object') continue;
    const id = typeof msg?.id === 'string' ? msg.id : `anon-${anon++}`;
    const model = typeof msg?.model === 'string' ? msg.model : null;
    const prev = byId.get(id);
    byId.set(id, { at: prev?.at ?? at, u, model: prev?.model ?? model });
  }
  const size = (u: Record<string, unknown>): number =>
    num(u.cache_read_input_tokens) + num(u.cache_creation_input_tokens) + num(u.input_tokens);
  const out: DesktopSessionUsage = {
    firstRead: null,
    read: 0,
    write: 0,
    input: 0,
    output: 0,
    requests: 0,
    lastRequestAt: null,
    updatedAt: new Date(nowMs).toISOString(),
    firstInput: null,
    firstWrite: null,
    firstModel: null,
    firstAfterCompact: compactBeforeFirst,
    lastRequestSize: null,
  };
  let lastSeen: Req | null = null;
  for (const r of byId.values()) {
    const { at, u } = r;
    const read = num(u.cache_read_input_tokens);
    if (out.firstRead === null) {
      out.firstRead = read;
      out.firstInput = num(u.input_tokens);
      out.firstWrite = num(u.cache_creation_input_tokens);
      out.firstModel = r.model;
    }
    out.read += read;
    out.write += num(u.cache_creation_input_tokens);
    out.input += num(u.input_tokens);
    out.output += num(u.output_tokens);
    out.requests += 1;
    if (at && (!out.lastRequestAt || at > out.lastRequestAt)) out.lastRequestAt = at;
    if (!lastSeen || (at && (!lastSeen.at || at >= lastSeen.at))) lastSeen = r;
  }
  if (lastSeen) {
    out.lastRequestSize = size(lastSeen.u);
    out.lastModel = lastSeen.model;
  }
  const start = startFromRequestSizes([...byId.values()].map((r) => size(r.u)));
  out.handoffStart = start?.start ?? null;
  out.handoffRequests = start?.requests ?? null;

  // The skill's turn: the turn whose prompt is the latest one at or before the time the base was recorded.
  if (opts.skillTurnAt) {
    const t = opts.skillTurnAt;
    let idx = -1;
    for (let i = 0; i < prompts.length; i++) if (prompts[i] <= t) idx = i;
    if (idx >= 0) {
      const from = prompts[idx];
      const to = prompts[idx + 1] ?? null;
      let last: Req | null = null;
      for (const r of byId.values()) {
        if (!r.at || r.at < from || (to && r.at >= to)) continue;
        if (!last || (last.at && r.at >= last.at)) last = r;
      }
      out.skillTurnSize = last ? size(last.u) : null;
      out.skillTurnFirst = idx === 0;
    } else {
      out.skillTurnSize = null;
      out.skillTurnFirst = null;
    }
  }
  return out;
}

/** The session's hand-off point from its recorded usage (feature 08 FR-05.5 to FR-05.7), or null without requests. */
export function sessionHandoffPoint(usage: DesktopSessionUsage, handoffWarnAt: number | null): HandoffPoint | null {
  const fixed = parseHandoffWarnAt(handoffWarnAt);
  if (fixed !== null) return settingsHandoffPoint(fixed);
  const start = usage.handoffStart;
  const requests = usage.handoffRequests;
  const current = usage.lastRequestSize;
  if (typeof start !== 'number' || typeof requests !== 'number' || typeof current !== 'number') return null;
  return computeHandoffPoint({
    start,
    requests,
    current,
    model: usage.lastModel ?? usage.firstModel ?? null,
    surface: 'desktop',
  });
}

/** A user line is a prompt unless all its content blocks are tool results. */
function isPromptContent(content: unknown): boolean {
  if (typeof content === 'string') return content.trim().length > 0;
  if (!Array.isArray(content) || content.length === 0) return false;
  return content.some((c) => !(c && typeof c === 'object' && (c as { type?: unknown }).type === 'tool_result'));
}

/**
 * Record a base's or fork's own usage from the plugin's `Stop` hook (FR-05.4). Sessions that are
 * neither a recorded base nor a known fork are ignored and their transcript is not read.
 */
export function recordSessionUsage(
  home: string,
  opts: { sessionId: string | null; transcriptPath: string | null; now?: number },
): { kind: 'base' | 'fork' | 'ignored'; baseId: string | null; usage: DesktopSessionUsage | null } {
  const { sessionId, transcriptPath } = opts;
  const ignored = { kind: 'ignored' as const, baseId: null, usage: null };
  if (!sessionId || !transcriptPath) return ignored;
  const reg = new DesktopBaseRegistry(home);
  const bases = [...reg.load()].reverse();
  const own = bases.find((b) => b.sessionId === sessionId);
  const parent = own ? undefined : bases.find((b) => b.forkSessionIds?.includes(sessionId));
  const target = own ?? parent;
  if (!target) return ignored;
  let text: string;
  try {
    text = fs.readFileSync(transcriptPath, 'utf8');
  } catch {
    return ignored;
  }
  const prev = target.sessionUsage?.[sessionId];
  // The skill turn is found once and then kept, so a later compaction of the transcript cannot lose it.
  const skillKnown = own && prev?.skillTurnSize != null;
  const usage = summarizeTranscriptUsage(text, sessionId, opts.now, {
    skillTurnAt: own && !skillKnown ? target.startedAt : null,
  });
  usage.transcriptPath = transcriptPath;
  if (skillKnown) {
    usage.skillTurnSize = prev!.skillTurnSize;
    usage.skillTurnFirst = prev!.skillTurnFirst ?? null;
  }
  usage.handoff = sessionHandoffPoint(usage, loadDesktopPluginSettings(home).handoffWarnAt);
  reg.update(target.id, (b) => {
    b.sessionUsage = { ...(b.sessionUsage ?? {}), [sessionId]: usage };
    if (!own) judgeForkStart(b, sessionId, usage);
  });
  if (own) {
    // Ends a ping's wake, so the ping's requests can be found (feature 07 FR-02.1, FR-03.4).
    appendDesktopRecord(home, {
      at: new Date(opts.now ?? Date.now()).toISOString(),
      event: 'base-turn-end',
      project: target.project,
      model: target.model,
      baseId: target.id,
      session: sessionId,
    });
  }
  return { kind: own ? 'base' : 'fork', baseId: target.id, usage };
}

/** A model ID without a context-size suffix (`claude-opus-5-5[1m]` is `claude-opus-5-5`). */
function modelFamily(model: string): string {
  return model.replace(/\[[^\]]*\]$/, '').trim().toLowerCase();
}

/** Estimated tokens of a base's desktop packet (bytes / 4, as `status` estimates packets). */
export function basePacketTokens(base: DesktopBaseRecord): number | null {
  if (base.packet === false) return null;
  return base.packetBytes > 0 ? Math.ceil(base.packetBytes / 4) : null;
}

/**
 * Feature 09 FR-04.1: judge a fork's first request once the `Stop` hook has recorded it. A fork whose
 * first prompt came inside the base's likely-warm time, on the base's model, and whose first request
 * wrote at least the base's packet tokens (no packet: half the base's last request size) marks the
 * base broken. A fork with an unknown model or no first-request counts is not judged (AC-16), nor one
 * whose first request came after a `/compact` (AC-48).
 */
export function judgeForkStart(base: DesktopBaseRecord, sessionId: string, usage: DesktopSessionUsage): void {
  const start = base.forkStarts?.[sessionId];
  if (!start || start.judged) return;
  const write = usage.firstWrite;
  const model = usage.firstModel;
  if (typeof write !== 'number' || !model) return;
  start.judged = true;
  // A fork that compacted before its first request writes its summary and the app's context again, not a lost base.
  if (usage.firstAfterCompact === true) return;
  if (!base.model || base.model === 'unknown' || modelFamily(model) !== modelFamily(base.model)) return;
  const untilMs = start.baseWarmUntil ? Date.parse(start.baseWarmUntil) : NaN;
  const atMs = Date.parse(start.at);
  if (Number.isNaN(untilMs) || Number.isNaN(atMs) || atMs > untilMs) return;
  const own = base.sessionId ? base.sessionUsage?.[base.sessionId]?.lastRequestSize : null;
  const threshold = base.packet === false ? (typeof own === 'number' && own > 0 ? own / 2 : null) : basePacketTokens(base);
  if (threshold === null || write < threshold) return;
  if (base.health?.state === 'broken') return;
  base.health = {
    state: 'broken',
    cause: `a fork's first request wrote ${write} tokens to cache inside the base's likely-warm time (a fork that reads the base writes under about 1K; ${base.packet === false ? 'half the base' : 'the packet'} is ~${Math.round(threshold)})`,
    advice: 'start a new base with /faber-cache-base',
    at: new Date().toISOString(),
    evidence: { firstWrite: write, threshold: Math.round(threshold), forkFirstPromptAt: start.at, baseWarmUntil: start.baseWarmUntil },
  };
}

/** Feature 09 FR-04.3: keep the stale mark on the record, so the band can show it. */
export function markDesktopBaseStale(home: string, config: Config, baseId: string): void {
  const reg = new DesktopBaseRegistry(home);
  const base = reg.get(baseId);
  if (!base || base.packet === false || base.status !== 'current') return;
  let stale: boolean;
  try {
    stale = buildDesktopPacket(config, base.project).fullPacket.hash !== base.packetHash;
  } catch {
    return;
  }
  if (Boolean(base.stale) === stale) return;
  reg.update(baseId, (b) => {
    b.stale = stale;
  });
}

/**
 * The base a keep-warm command acts on: the `--base` given, else the current base recorded for this
 * session (`CLAUDE_CODE_SESSION_ID`), since the base command prints only file paths (AC-30).
 * A shell with no session ID (the app's `!` prompt) falls back to the host session ID, then to the
 * only current base of the project in the working folder (AC-70); more than one needs `--base`.
 */
export function resolveDesktopBaseId(
  home: string,
  explicit: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
  cwd: string = process.cwd(),
): string {
  if (explicit?.trim()) return explicit.trim();
  const bases = [...new DesktopBaseRegistry(home).load()].reverse().filter((b) => b.status === 'current');
  const sessionId = env.CLAUDE_CODE_SESSION_ID?.trim();
  if (sessionId) {
    const base = bases.find((b) => b.sessionId === sessionId);
    if (!base) throw new PacketError('no current desktop base is recorded for this session; run faber-cache desktop-base first');
    return base.id;
  }
  // A shell the developer opens from the session (the app's `!` prompt) may carry only the host session ID.
  const hostSessionId = env.CLAUDE_CODE_HOST_SESSION_ID?.trim();
  if (hostSessionId) {
    const base = bases.find((b) => b.hostSessionId === hostSessionId);
    if (base) return base.id;
    // A fork's shell must not fall through to the folder match and act on its parent base by accident.
    const parent = bases.find((b) => b.forkHostIds?.includes(hostSessionId));
    if (parent) {
      throw new PacketError(
        `this session is a fork of desktop base ${parent.id}; keep-warm runs on the base: pass --base ${parent.id} to change it`,
      );
    }
  }
  // With no session in the environment, the only current base of the project in this folder is the one meant.
  const real = (p: string): string => {
    try {
      return fs.realpathSync(p);
    } catch {
      return p;
    }
  };
  const dir = real(resolveProject(cwd));
  const own = bases.filter((b) => {
    const project = real(b.project);
    return dir === project || dir.startsWith(project + path.sep);
  });
  if (own.length === 1) return own[0].id;
  if (own.length > 1) {
    throw new PacketError(
      `--base <id> is required: this project has ${own.length} current desktop bases (${own.map((b) => b.id).join(', ')})`,
    );
  }
  throw new PacketError('--base <id> is required outside a desktop base session: no current desktop base is recorded for this project');
}

/**
 * Render the desktop packet into Read-sized files and record a new desktop morning base (FR-02.1).
 * - A base is known by its session (FR-02.3): run again in the same session it refreshes that base;
 *   it never replaces a base of another session.
 * - Run in a known fork of a base it starts a sub-base (FR-02.7): the packet is already in the fork's
 *   context, so no packet file is listed and the parent stays current.
 * - Another active base of the same project and model is returned for the skill's warning (FR-02.6).
 */
export function startDesktopBase(
  home: string,
  config: Config,
  req: StartDesktopBaseRequest,
  env: NodeJS.ProcessEnv = process.env,
): StartDesktopBaseResult {
  const projectDir = resolveProject(req.project);
  const now = req.now ?? Date.now();
  const dp = buildDesktopPacket(config, projectDir);

  const model = req.model?.trim() || 'unknown';
  const modelSource: DesktopModelSource = req.modelSource ?? (req.model?.trim() ? 'session' : 'unknown');
  const sessionId = req.sessionId !== undefined ? req.sessionId : (env.CLAUDE_CODE_SESSION_ID?.trim() || null);
  const hostSessionId =
    req.hostSessionId !== undefined ? req.hostSessionId : (env.CLAUDE_CODE_HOST_SESSION_ID?.trim() || null);
  const settings = loadDesktopPluginSettings(home);

  const reg = new DesktopBaseRegistry(home);
  const known = [...reg.load()].reverse();
  const own = sessionId ? known.find((b) => b.sessionId === sessionId && b.status === 'current') : undefined;
  // Sub-base: this session is a known fork of a current base, or refreshes a sub-base it already is.
  const forkOf = sessionId
    ? known.find((b) => b.status === 'current' && b.sessionId !== sessionId && b.forkSessionIds?.includes(sessionId))
    : undefined;
  const parentId = own?.parentId ?? (own ? null : forkOf?.id ?? null);

  const ttl = promptCacheTtl(projectDir, env);
  let activeBase: ActiveDesktopBase | null = null;
  if (!parentId) {
    const lifetimeMs = config.lifetimeMin * 60_000;
    const other = known.find(
      (b) =>
        sameDesktopProject(b.project, projectDir) &&
        b.model === model &&
        b.packet !== false &&
        !b.parentId &&
        (!sessionId || b.sessionId !== sessionId) &&
        isDesktopBaseActive(b, now, lifetimeMs, b.project === projectDir ? ttl : promptCacheTtl(b.project, env)),
    );
    if (other) activeBase = { id: other.id, startedAt: other.startedAt, model: other.model };
  }

  const chunkFiles = parentId
    ? []
    : renderDesktopPacket(home, dp, {
        now,
        maxChunkBytes: req.maxChunkBytes,
        maxChunkLines: req.maxChunkLines,
      });

  const base: DesktopBaseRecord = {
    id: crypto.randomUUID().slice(0, 12),
    project: projectDir,
    model,
    modelSource,
    startedAt: new Date(now).toISOString(),
    cacheLifetimeMs: desktopLifetimeMs({ project: projectDir }, config.lifetimeMin * 60_000, ttl),
    packetHash: dp.fullPacket.hash,
    desktopPacketHash: dp.hash,
    packetBytes: dp.bytes,
    packetFiles: dp.files.map((f) => f.label),
    appLoadedFiles: dp.appLoadedFiles.map((f) => f.label),
    chunkFiles,
    sessionId,
    hostSessionId,
    confirmed: false,
    status: 'current',
    replacedAt: null,
    replacedBy: null,
    lastBasePromptAt: null,
    lastForkPromptAt: null,
    lastForkStartAt: null,
    forkSessionIds: [],
    forkHostIds: [],
    parentId,
    packet: true,
    keepWarm: defaultKeepWarm(settings.keepAwake),
    runtimeVersion: desktopRuntimeVersion(env),
  };

  const { replacedBaseId } = reg.record(base);
  recordBaseEvents(home, base, replacedBaseId);

  return {
    base,
    replacedBaseId,
    parentBaseId: parentId,
    activeBase,
    title: desktopBaseTitle(projectDir, model, now),
    chunkFiles,
    packetFiles: base.packetFiles,
    appLoadedFiles: base.appLoadedFiles,
  };
}

/** Record a base start, and the base it replaced in the same session (feature 07 FR-02.1). */
function recordBaseEvents(home: string, base: DesktopBaseRecord, replacedBaseId: string | null): void {
  const common = { at: base.startedAt, project: base.project, model: base.model, session: base.sessionId };
  if (replacedBaseId) appendDesktopRecord(home, { ...common, event: 'base-replaced', baseId: replacedBaseId });
  appendDesktopRecord(home, {
    ...common,
    event: 'base-recorded',
    baseId: base.id,
    parentBaseId: base.parentId ?? null,
    packet: base.packet !== false,
    packetBytes: base.packetBytes,
  });
}

/**
 * Find a session's transcript by its ID under the Claude Code config folder (`$CLAUDE_CONFIG_DIR`,
 * default `~/.claude`): `projects/<folder>/<session-id>.jsonl`. Null when not found.
 */
export function findSessionTranscript(sessionId: string, env: NodeJS.ProcessEnv = process.env): string | null {
  if (!/^[A-Za-z0-9_-]+$/.test(sessionId)) return null;
  const root = env.CLAUDE_CONFIG_DIR?.trim() || path.join(env.HOME ?? '', '.claude');
  const projects = path.join(root, 'projects');
  let dirs: string[];
  try {
    dirs = fs.readdirSync(projects);
  } catch {
    return null;
  }
  for (const d of dirs) {
    const file = path.join(projects, d, `${sessionId}.jsonl`);
    if (fs.existsSync(file)) return file;
  }
  return null;
}

export interface KeepWarmSessionResult {
  base: DesktopBaseRecord;
  /** True when this session was already a current base: only its keep-warm end time changes (FR-06.3). */
  existing: boolean;
}

/**
 * Record the session the `faber-cache-keep-warm` skill runs in as a base with no packet (FR-06.2),
 * so the watcher, the fork hook, `status` and the band treat it like any base. Nothing is rendered
 * or read. Its size is taken from its own transcript when it can be found (FR-03.11).
 */
export function recordKeepWarmSession(
  home: string,
  req: { project: string; model?: string; sessionId?: string | null; hostSessionId?: string | null; now?: number },
  env: NodeJS.ProcessEnv = process.env,
): KeepWarmSessionResult {
  const projectDir = resolveProject(req.project);
  const now = req.now ?? Date.now();
  const sessionId = req.sessionId !== undefined ? req.sessionId : (env.CLAUDE_CODE_SESSION_ID?.trim() || null);
  if (!sessionId) throw new PacketError('faber-cache-keep-warm runs only inside a desktop session (CLAUDE_CODE_SESSION_ID is not set)');
  const hostSessionId =
    req.hostSessionId !== undefined ? req.hostSessionId : (env.CLAUDE_CODE_HOST_SESSION_ID?.trim() || null);
  const reg = new DesktopBaseRegistry(home);
  const own = [...reg.load()].reverse().find((b) => b.sessionId === sessionId && b.status === 'current');
  if (own) return { base: own, existing: true };

  const model = req.model?.trim() || 'unknown';
  const settings = loadDesktopPluginSettings(home);
  const base: DesktopBaseRecord = {
    id: crypto.randomUUID().slice(0, 12),
    project: projectDir,
    model,
    modelSource: req.model?.trim() ? 'session' : 'unknown',
    startedAt: new Date(now).toISOString(),
    cacheLifetimeMs: desktopLifetimeMs({ project: projectDir }, undefined, promptCacheTtl(projectDir, env)),
    packetHash: '',
    desktopPacketHash: '',
    packetBytes: 0,
    packetFiles: [],
    appLoadedFiles: [],
    chunkFiles: [],
    sessionId,
    hostSessionId,
    confirmed: false,
    status: 'current',
    replacedAt: null,
    replacedBy: null,
    lastBasePromptAt: null,
    lastForkPromptAt: null,
    lastForkStartAt: null,
    forkSessionIds: [],
    forkHostIds: [],
    parentId: null,
    packet: false,
    keepWarm: defaultKeepWarm(settings.keepAwake),
  };
  const transcriptPath = findSessionTranscript(sessionId, env);
  if (transcriptPath) {
    try {
      const usage = summarizeTranscriptUsage(fs.readFileSync(transcriptPath, 'utf8'), sessionId, now);
      usage.transcriptPath = transcriptPath;
      if (usage.requests > 0) base.sessionUsage = { [sessionId]: usage };
    } catch {
      // Unreadable transcript: the estimate falls back until the Stop hook records the size.
    }
  }
  const { replacedBaseId } = reg.record(base);
  recordBaseEvents(home, base, replacedBaseId);
  return { base, existing: false };
}
