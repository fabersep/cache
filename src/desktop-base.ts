import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Config, resolveProject } from './config.js';
import { WEIGHTS } from './cost.js';
import { withLockSync } from './lock.js';
import { buildPacket, Packet, PacketError, PacketFile, sha256 } from './packet.js';
import { recordPacketRender } from './records.js';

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
  keepWarm?: DesktopKeepWarm;
}

export interface DesktopPluginSettings {
  keepAwake: boolean;
}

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

export interface StartDesktopBaseResult {
  base: DesktopBaseRecord;
  replacedBaseId: string | null;
  chunkFiles: string[];
  packetFiles: string[];
  appLoadedFiles: string[];
}

interface DesktopBasesFile {
  bases: DesktopBaseRecord[];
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

/** Read desktop plugin settings from `<cache-home>/desktop-plugin.json` (default: `keepAwake: true`, FR-03.8). */
export function loadDesktopPluginSettings(home: string): DesktopPluginSettings {
  const file = path.join(home, 'desktop-plugin.json');
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<DesktopPluginSettings>;
    return { keepAwake: raw.keepAwake !== false };
  } catch {
    return { keepAwake: true };
  }
}

export function saveDesktopPluginSettings(home: string, settings: DesktopPluginSettings): void {
  const file = path.join(home, 'desktop-plugin.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(settings, null, 2) + '\n');
  fs.renameSync(tmp, file);
}

/** Model-specific cache read ratio (FR-04.4 & §2.3): Opus/Sonnet 5.5 use 0.05; unknown models fall back to FR-09.6 (0.1). */
export function desktopModelPriceWeights(model: string): { read: number; write1h: number } {
  const m = model.toLowerCase();
  if (m.includes('opus-5-5') || m.includes('opus-5.5') || m.includes('sonnet-5-5') || m.includes('sonnet-5.5')) {
    return { read: 0.05, write1h: WEIGHTS.write1h };
  }
  return { read: WEIGHTS.read, write1h: WEIGHTS.write1h };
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
}): DesktopCostEstimate {
  const { read: readWeight, write1h: writeWeight } = desktopModelPriceWeights(opts.model);
  const packetTokens = Math.ceil(opts.packetBytes / 4);
  const baseTokens = DESKTOP_HEAD_TOKENS + packetTokens;
  const rewriteTokens = Math.max(packetTokens, baseTokens - DESKTOP_SHARED_HEAD_TOKENS);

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
    estimated: true,
  };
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
      'the desktop packet has no files beyond what the desktop app already loads',
      appLoadedFiles.map((f) => `loaded by app: ${f.label}`),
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
    `Loaded by the app (not duplicated here): ${appList}`,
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
    const content = rawChunks[i];
    let needsWrite = true;
    try {
      if (fs.readFileSync(file, 'utf8') === content) needsWrite = false;
    } catch {
      // Not written yet.
    }
    if (needsWrite) {
      const tmp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, content, 'utf8');
      fs.renameSync(tmp, file);
    }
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

  record(base: DesktopBaseRecord): { replacedBaseId: string | null } {
    let replacedBaseId: string | null = null;
    this.mutate((data) => {
      for (const existing of data.bases) {
        if (existing.project === base.project && existing.model === base.model && existing.status === 'current') {
          existing.status = 'replaced';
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
    now?: number;
  }): { kind: 'base' | 'fork' | 'ignored'; baseId: string | null } {
    const { sessionId, prompt } = opts;
    if (!sessionId) return { kind: 'ignored', baseId: null };
    const atIso = new Date(opts.now ?? Date.now()).toISOString();
    let result: { kind: 'base' | 'fork' | 'ignored'; baseId: string | null } = { kind: 'ignored', baseId: null };

    this.mutate((data) => {
      // 1. Direct prompt in a base session.
      const ownBase = [...data.bases].reverse().find((b) => b.sessionId === sessionId);
      if (ownBase) {
        ownBase.lastBasePromptAt = atIso;
        result = { kind: 'base', baseId: ownBase.id };
        return;
      }

      // 2. Prompt in an already-known fork session: recorded for status only. It reads the fork's own,
      // longer cache entry, not the base's, so it does not hold the ping back (FR-03.6, AC-43).
      const knownForkBase = [...data.bases].reverse().find((b) => b.forkSessionIds?.includes(sessionId));
      if (knownForkBase) {
        knownForkBase.lastForkPromptAt = atIso;
        result = { kind: 'fork', baseId: knownForkBase.id };
        return;
      }

      // 3. First prompt of a fork: carries the app's fork note naming the parent's hostSessionId.
      const parentHostId = extractForkParentHostId(prompt);
      if (!parentHostId) return;
      const parentBase = [...data.bases].reverse().find((b) => b.hostSessionId === parentHostId);
      if (!parentBase) return;
      if (!parentBase.forkSessionIds) parentBase.forkSessionIds = [];
      if (!parentBase.forkSessionIds.includes(sessionId)) parentBase.forkSessionIds.push(sessionId);
      parentBase.lastForkPromptAt = atIso;
      parentBase.lastForkStartAt = atIso;
      result = { kind: 'fork', baseId: parentBase.id };
    });

    return result;
  }

  private mutate(fn: (data: DesktopBasesFile) => void): void {
    withLockSync(this.lockFile, () => {
      const data: DesktopBasesFile = { bases: this.load() };
      fn(data);
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n');
      fs.renameSync(tmp, this.file);
    });
  }
}

/**
 * The base a keep-warm command acts on: the `--base` given, else the current base recorded for this
 * session (`CLAUDE_CODE_SESSION_ID`), since the base command prints only file paths (AC-30).
 */
export function resolveDesktopBaseId(
  home: string,
  explicit: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): string {
  if (explicit?.trim()) return explicit.trim();
  const sessionId = env.CLAUDE_CODE_SESSION_ID?.trim();
  if (!sessionId) throw new PacketError('--base <id> is required outside a desktop base session');
  const base = [...new DesktopBaseRegistry(home).load()]
    .reverse()
    .find((b) => b.sessionId === sessionId && b.status === 'current');
  if (!base) throw new PacketError('no current desktop base is recorded for this session; run faber-cache desktop-base first');
  return base.id;
}

/**
 * Render the desktop packet into Read-sized files and record a new desktop morning base (FR-02.1).
 * A second base for the same project and model replaces the older one (FR-02.3); bases on
 * different models stay separate (FR-02.5).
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
  const chunkFiles = renderDesktopPacket(home, dp, {
    now,
    maxChunkBytes: req.maxChunkBytes,
    maxChunkLines: req.maxChunkLines,
  });

  const model = req.model?.trim() || 'unknown';
  const modelSource: DesktopModelSource = req.modelSource ?? (req.model?.trim() ? 'session' : 'unknown');
  const sessionId = req.sessionId !== undefined ? req.sessionId : (env.CLAUDE_CODE_SESSION_ID?.trim() || null);
  const hostSessionId =
    req.hostSessionId !== undefined ? req.hostSessionId : (env.CLAUDE_CODE_HOST_SESSION_ID?.trim() || null);
  const settings = loadDesktopPluginSettings(home);

  const base: DesktopBaseRecord = {
    id: crypto.randomUUID().slice(0, 12),
    project: projectDir,
    model,
    modelSource,
    startedAt: new Date(now).toISOString(),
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
    keepWarm: defaultKeepWarm(settings.keepAwake),
  };

  const reg = new DesktopBaseRegistry(home);
  const { replacedBaseId } = reg.record(base);

  return {
    base,
    replacedBaseId,
    chunkFiles,
    packetFiles: base.packetFiles,
    appLoadedFiles: base.appLoadedFiles,
  };
}
