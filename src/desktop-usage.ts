import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  DESKTOP_SHARED_HEAD_TOKENS,
  DesktopBaseRecord,
  DesktopBaseRegistry,
  findSessionTranscript,
  sessionSizeFields,
} from './desktop-base.js';
import { appendDesktopRecord, DesktopRecord, readDesktopRecords } from './records.js';
import { modelRatios, PriceRatios, usdPerEquivalentAtList } from './prices.js';

/**
 * Desktop usage for `stats` (feature 07 FR-02.4, FR-03, FR-04): token counts read from Claude Code's
 * own session files, the conservative packet saving, and the cost of the base and its pings.
 */

/** One model request of one session: only its identity, time and token counts (NG-03, AC-21). */
export interface SessionRequest {
  id: string;
  at: string | null;
  input: number;
  write: number;
  /** The one-hour part of `write`, when the file gives it. */
  write1h: number | null;
  read: number;
  output: number;
}

/**
 * The requests of one session in a session file, oldest first. Lines of other sessions (a fork's
 * copied history carries the parent's ID) are skipped (FR-03.3); a request written over several
 * lines with the same message ID counts once (FR-03.2). Only token counts, IDs and times are kept.
 */
export function parseSessionRequests(text: string, sessionId: string): SessionRequest[] {
  const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  const byId = new Map<string, SessionRequest>();
  let anon = 0;
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let e: Record<string, unknown>;
    try {
      e = JSON.parse(line) as Record<string, unknown>;
    } catch {
      continue;
    }
    if (e.sessionId !== sessionId || e.type !== 'assistant') continue;
    const msg = e.message as Record<string, unknown> | undefined;
    const u = msg?.usage as Record<string, unknown> | undefined;
    if (!u || typeof u !== 'object') continue;
    const id = typeof msg?.id === 'string' ? msg.id : `anon-${anon++}`;
    const split = u.cache_creation as Record<string, unknown> | undefined;
    const at = typeof e.timestamp === 'string' ? e.timestamp : null;
    const prev = byId.get(id);
    byId.set(id, {
      id,
      at: prev?.at ?? at,
      input: num(u.input_tokens),
      write: num(u.cache_creation_input_tokens),
      write1h: split && typeof split.ephemeral_1h_input_tokens === 'number' ? split.ephemeral_1h_input_tokens : null,
      read: num(u.cache_read_input_tokens),
      output: num(u.output_tokens),
    });
  }
  return [...byId.values()].sort((a, b) => (a.at ?? '').localeCompare(b.at ?? ''));
}

interface CacheEntry {
  path: string;
  size: number;
  requests: SessionRequest[];
}

/**
 * Parsed session files, kept under the cache home by session ID and file size, so a later `stats`
 * reads only files that grew (FR-03.6). Holds no message text.
 */
export class SessionUsageCache {
  readonly file: string;
  private data: Record<string, CacheEntry>;
  private dirty = false;
  /** Session files actually read in this process (for tests and doctor). */
  filesRead = 0;

  constructor(readonly home: string, private readonly env: NodeJS.ProcessEnv = process.env) {
    this.file = path.join(home, 'desktop-usage-cache.json');
    try {
      this.data = JSON.parse(fs.readFileSync(this.file, 'utf8')) as Record<string, CacheEntry>;
    } catch {
      this.data = {};
    }
  }

  /** A session's requests, or null when its file is missing, unreadable or holds none of its requests. */
  requests(sessionId: string | null, hookPath: string | null): SessionRequest[] | null {
    if (!sessionId) return null;
    const file = hookPath && fs.existsSync(hookPath) ? hookPath : findSessionTranscript(sessionId, this.env);
    if (!file) return null;
    let size: number;
    try {
      size = fs.statSync(file).size;
    } catch {
      return null;
    }
    const hit = this.data[sessionId];
    if (hit && hit.path === file && hit.size === size) return hit.requests.length ? hit.requests : null;
    let text: string;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch {
      return null;
    }
    this.filesRead += 1;
    const requests = parseSessionRequests(text, sessionId);
    this.data[sessionId] = { path: file, size, requests };
    this.dirty = true;
    return requests.length ? requests : null;
  }

  save(): void {
    if (!this.dirty) return;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.data) + '\n');
      fs.renameSync(tmp, this.file);
      this.dirty = false;
    } catch {
      // The cache is only a speed-up.
    }
  }
}

/**
 * Bases listed before this version get one backfilled "base recorded" line, and their listed forks
 * one "fork first prompt" line each, timed at the base's start (FR-02.4). A base or fork that
 * already has its line gets none, so this runs once per base.
 */
export function backfillDesktopRecords(home: string): number {
  const bases = new DesktopBaseRegistry(home).load();
  if (!bases.length) return 0;
  const records = readDesktopRecords(home);
  const recordedBases = new Set(records.filter((r) => r.event === 'base-recorded').map((r) => r.baseId));
  const recordedForks = new Set(records.filter((r) => r.event === 'fork-first-prompt').map((r) => r.session));
  let added = 0;
  for (const b of bases) {
    if (recordedBases.has(b.id)) continue;
    appendDesktopRecord(home, {
      at: b.startedAt,
      event: 'base-recorded',
      project: b.project,
      model: b.model,
      baseId: b.id,
      session: b.sessionId,
      parentBaseId: b.parentId ?? null,
      packet: b.packet !== false,
      packetBytes: b.packetBytes,
      backfilled: true,
    });
    added += 1;
    for (const f of b.forkSessionIds ?? []) {
      if (recordedForks.has(f)) continue;
      appendDesktopRecord(home, {
        at: b.startedAt,
        event: 'fork-first-prompt',
        project: b.project,
        model: b.model,
        baseId: b.id,
        session: f,
        fromBase: b.id,
        backfilled: true,
      });
      added += 1;
    }
  }
  return added;
}

/** What a base gives its forks' saving (FR-03.5). */
interface BaseFacts {
  base: DesktopBaseRecord | null;
  model: string;
  /** False for a base with no packet (feature 06 FR-06): its forks and pings are kept-warm sessions. */
  packet: boolean;
  subBase: boolean;
  /** Cache read of the base's first request: what every new session reads anyway; null when unknown. */
  headRead: number | null;
  packetTokens: number;
  packetEstimated: boolean;
  /**
   * What opening the base cost (FR-04.7): its own requests up to the end of the turn the skill ran;
   * for a base whose session file cannot be read, its first request's size plus the packet written
   * with a one-hour lifetime (FR-04.8, `openEstimated`); null when even that is unknown.
   */
  openCost: number | null;
  openEstimated: boolean;
}

/** Cost in input-token equivalents of one request at a model's ratios; a write with no split is taken as one-hour (desktop). */
export function requestEquivalents(r: SessionRequest, w: PriceRatios): number {
  const w1h = r.write1h === null ? r.write : Math.min(r.write1h, r.write);
  return r.input * w.input + w1h * w.write1h + (r.write - w1h) * w.write5m + r.read * w.read + r.output * w.output;
}

/**
 * The start saving against fresh sessions (FR-04.7): what the period's starts cost with the base
 * against the same starts as fresh sessions with the same context.
 */
export interface StartSaving {
  /** Bases opened, pings and stops, and forks' first own requests. */
  withBase: number;
  /** The same forks' first requests as fresh sessions: the shared head read, the rest written for one hour. */
  fresh: number;
  /** fresh − withBase; at or below zero is "not paid back yet" (FR-04.9). */
  saving: number;
  /** saving / fresh; null with no fresh-session cost to compare with. */
  share: number | null;
  notPaidBack: boolean;
  /** True when a base's opening cost was estimated (FR-04.8). */
  estimated: boolean;
  /** Forks with known usage left out of both sides because their base's opening cost is unknown (FR-04.8). */
  forksUnknown: number;
  /** Bases started in the period whose opening cost is unknown. */
  basesUnknown: number;
  stops: number;
  stopsUnknown: number;
  withBaseUsd: number | null;
  freshUsd: number | null;
  savedUsd: number | null;
}

export interface KeptWarmRoute {
  bases: number;
  forks: number;
  pings: number;
  pingsUnknown: number;
  /** What the pings cost (known ones). */
  costEquivalents: number;
}

/** The desktop route of one project for a period (FR-01.3, FR-04). */
export interface DesktopRoute {
  project: string;
  models: string[];
  bases: number;
  subBases: number;
  forks: number;
  forksKnown: number;
  /** Forks whose session file could not be read (FR-03.7). */
  forksUnknown: number;
  /** Forks with known usage whose base's head read is unknown: their saving is unknown, not zero (FR-04.2). */
  forksSavingUnknown: number;
  pings: number;
  pingsKnown: number;
  pingsUnknown: number;
  /** Mean share of a fork's first request read from cache, over forks with known usage. */
  meanForkReadShare: number | null;
  /** Packet size per base started in the period; `estimated` when taken from bytes (FR-03.8). */
  packets: Array<{ tokens: number; estimated: boolean }>;
  /** Sum of the forks' packet savings before costs (FR-04.2). */
  grossSaving: number;
  /** The packet load's cache write in the bases started in the period (FR-04.3). */
  packetLoadCost: number;
  /** Known pings' cost (FR-03.4). */
  pingCost: number;
  /** Forks' own first requests (what they paid to start). */
  forkStartCost: number;
  paidEquivalents: number;
  /** gross − packet load − pings; at or below zero is "not paid back yet" (FR-04.5). */
  netSaving: number;
  notPaidBack: boolean;
  /** True when a packet size used in the saving was estimated from bytes. */
  estimated: boolean;
  paidUsd: number | null;
  savedUsd: number | null;
  /** Input-token equivalents on models with no list price, left out of the dollars (FR-05.3). */
  unpricedEquivalents: number;
  keptWarm: KeptWarmRoute;
  /** The headline desktop saving (FR-04.7); the fields above are the packet-only floor (FR-04.9). */
  start: StartSaving;
}

export interface DesktopPeriod {
  from?: number;
  to?: number;
  project?: string;
}

function inWindow(at: string, p: DesktopPeriod): boolean {
  const t = Date.parse(at);
  if (Number.isNaN(t)) return false;
  if (p.from !== undefined && t < p.from) return false;
  if (p.to !== undefined && t > p.to) return false;
  return true;
}

function emptyRoute(project: string): DesktopRoute {
  return {
    project,
    models: [],
    bases: 0,
    subBases: 0,
    forks: 0,
    forksKnown: 0,
    forksUnknown: 0,
    forksSavingUnknown: 0,
    pings: 0,
    pingsKnown: 0,
    pingsUnknown: 0,
    meanForkReadShare: null,
    packets: [],
    grossSaving: 0,
    packetLoadCost: 0,
    pingCost: 0,
    forkStartCost: 0,
    paidEquivalents: 0,
    netSaving: 0,
    notPaidBack: false,
    estimated: false,
    paidUsd: null,
    savedUsd: null,
    unpricedEquivalents: 0,
    keptWarm: { bases: 0, forks: 0, pings: 0, pingsUnknown: 0, costEquivalents: 0 },
    start: {
      withBase: 0,
      fresh: 0,
      saving: 0,
      share: null,
      notPaidBack: false,
      estimated: false,
      forksUnknown: 0,
      basesUnknown: 0,
      stops: 0,
      stopsUnknown: 0,
      withBaseUsd: null,
      freshUsd: null,
      savedUsd: null,
    },
  };
}

/** Compute every project's desktop route for a period. Session files are read through `cache`. */
export function computeDesktopRoutes(home: string, period: DesktopPeriod, cache: SessionUsageCache): DesktopRoute[] {
  const all = readDesktopRecords(home);
  const registry = new Map(new DesktopBaseRegistry(home).load().map((b) => [b.id, b]));
  const recordedBase = new Map(all.filter((r) => r.event === 'base-recorded').map((r) => [r.baseId, r]));
  const turnEnds = all.filter((r) => r.event === 'base-turn-end');
  const wakes = all.filter((r) => r.event === 'ping' || r.event === 'keep-warm-stop');
  const factsById = new Map<string, BaseFacts>();

  const ownUsage = (b: DesktopBaseRecord | null, session: string | null) =>
    b && session ? b.sessionUsage?.[session] ?? null : null;

  /**
   * A base's own requests up to the end of the turn the skill ran (FR-04.7): the first turn end of
   * the base after it was recorded, when no ping or stop came between (that turn end would close a
   * wake, not the skill's turn). The turn starts after the session's last recorded turn end or wake
   * before the base was recorded, so a base refreshed in the same session (a new base ID on the same
   * session) does not count the earlier base's opening, pings or work again. Null when the session
   * file or that turn end cannot be found.
   */
  const openingCost = (id: string, session: string | null, b: DesktopBaseRecord | null, recordedAt: string | null, model: string): number | null => {
    if (!session || !recordedAt) return null;
    const end = turnEnds.find((t) => t.baseId === id && t.at >= recordedAt);
    if (!end || wakes.some((w) => w.baseId === id && w.at >= recordedAt && w.at <= end.at)) return null;
    const start = [...turnEnds, ...wakes]
      .filter((t) => t.session === session && t.at < recordedAt)
      .reduce<string | null>((m, t) => (m === null || t.at > m ? t.at : m), null);
    const reqs = cache.requests(session, sessionSizeFields(ownUsage(b, session)).transcriptPath);
    const mine = reqs?.filter((q) => q.at !== null && (start === null || q.at > start) && q.at <= end.at) ?? [];
    if (!mine.length) return null;
    const w = modelRatios(model);
    return mine.reduce((n, q) => n + requestEquivalents(q, w), 0);
  };

  const factsOf = (id: string, depth = 0): BaseFacts => {
    const known = factsById.get(id);
    if (known) return known;
    const b = registry.get(id) ?? null;
    const rec = recordedBase.get(id);
    const model = b?.model ?? rec?.model ?? 'unknown';
    const packet = (b ? b.packet : rec?.packet) !== false;
    const parentId = b?.parentId ?? rec?.parentBaseId ?? null;
    const bytes = b?.packetBytes ?? rec?.packetBytes ?? 0;
    let facts: BaseFacts;
    if (parentId && depth < 5) {
      // A sub-base reads no packet: it takes its parent's head and packet size (FR-03.5).
      const parent = factsOf(parentId, depth + 1);
      const session = b?.sessionId ?? rec?.session ?? null;
      const open = openingCost(id, session, b, rec?.at ?? b?.startedAt ?? null, model);
      facts = { ...parent, base: b, model, packet, subBase: true, openCost: open, openEstimated: false };
    } else {
      const session = b?.sessionId ?? rec?.session ?? null;
      const s = sessionSizeFields(ownUsage(b, session));
      let headRead = s.firstRead;
      let firstSize = s.firstRead !== null && s.firstInput !== null && s.firstWrite !== null ? s.firstRead + s.firstInput + s.firstWrite : null;
      if (headRead === null && packet) {
        const reqs = cache.requests(session, s.transcriptPath);
        if (reqs?.length) {
          headRead = reqs[0].read;
          firstSize = reqs[0].read + reqs[0].input + reqs[0].write;
        }
      }
      const measured =
        s.skillTurnFirst === true && s.skillTurnSize !== null && firstSize !== null && s.skillTurnSize > firstSize
          ? s.skillTurnSize - firstSize
          : null;
      const packetTokens = measured ?? Math.ceil(bytes / 4);
      let openCost = packet ? openingCost(id, session, b, rec?.at ?? b?.startedAt ?? null, model) : null;
      let openEstimated = false;
      if (packet && openCost === null && firstSize !== null) {
        openCost = (firstSize + packetTokens) * modelRatios(model).write1h;
        openEstimated = true;
      }
      facts = {
        base: b,
        model,
        packet,
        subBase: false,
        headRead,
        packetTokens,
        packetEstimated: measured === null,
        openCost,
        openEstimated,
      };
    }
    factsById.set(id, facts);
    return facts;
  };

  const routes = new Map<string, DesktopRoute>();
  const shares = new Map<string, number[]>();
  const route = (project: string): DesktopRoute => {
    let r = routes.get(project);
    if (!r) {
      r = emptyRoute(project);
      routes.set(project, r);
      shares.set(project, []);
    }
    return r;
  };
  const addModel = (r: DesktopRoute, model: string) => {
    if (!r.models.includes(model)) r.models.push(model);
  };
  const price = (r: DesktopRoute, model: string, paid: number, saved: number) => {
    const rate = usdPerEquivalentAtList(model);
    if (rate === null) {
      r.unpricedEquivalents += paid;
      return;
    }
    r.paidUsd = (r.paidUsd ?? 0) + paid * rate;
    r.savedUsd = (r.savedUsd ?? 0) + saved * rate;
  };

  const priceStart = (r: DesktopRoute, model: string, withBase: number, fresh: number) => {
    const rate = usdPerEquivalentAtList(model);
    if (rate === null) return;
    r.start.withBaseUsd = (r.start.withBaseUsd ?? 0) + withBase * rate;
    r.start.freshUsd = (r.start.freshUsd ?? 0) + fresh * rate;
  };

  for (const rec of all) {
    if (period.project && rec.project !== period.project) continue;
    if (!inWindow(rec.at, period)) continue;
    if (rec.event === 'base-recorded') {
      const r = route(rec.project);
      const f = factsOf(rec.baseId);
      addModel(r, f.model);
      if (!f.packet) {
        r.keptWarm.bases += 1;
        continue;
      }
      r.bases += 1;
      if (f.openCost === null) r.start.basesUnknown += 1;
      else {
        r.start.withBase += f.openCost;
        if (f.openEstimated) r.start.estimated = true;
        priceStart(r, f.model, f.openCost, 0);
      }
      if (f.subBase) {
        r.subBases += 1;
        continue;
      }
      r.packets.push({ tokens: f.packetTokens, estimated: f.packetEstimated });
      const load = f.packetTokens * modelRatios(f.model).write1h;
      r.packetLoadCost += load;
      if (f.packetEstimated) r.estimated = true;
      price(r, f.model, load, -load);
    } else if (rec.event === 'fork-first-prompt') {
      const baseId = rec.fromBase ?? rec.baseId;
      const f = factsOf(baseId);
      const r = route(rec.project);
      addModel(r, f.model);
      if (!f.packet) {
        r.keptWarm.forks += 1;
        continue;
      }
      r.forks += 1;
      const s = sessionSizeFields(ownUsage(registry.get(baseId) ?? null, rec.session));
      let first: { read: number; input: number; write: number } | null =
        s.firstRead !== null ? { read: s.firstRead, input: s.firstInput ?? 0, write: s.firstWrite ?? 0 } : null;
      if (!first) {
        const reqs = cache.requests(rec.session, s.transcriptPath);
        if (reqs?.length) first = { read: reqs[0].read, input: reqs[0].input, write: reqs[0].write };
      }
      if (!first) {
        r.forksUnknown += 1;
        continue;
      }
      r.forksKnown += 1;
      const w = modelRatios(f.model);
      const size = first.read + first.input + first.write;
      if (size > 0) shares.get(rec.project)!.push(first.read / size);
      const cost = first.input * w.input + first.write * w.write1h + first.read * w.read;
      r.forkStartCost += cost;
      let saved = 0;
      if (f.headRead === null) {
        r.forksSavingUnknown += 1;
      } else {
        saved = Math.min(Math.max(first.read - f.headRead, 0), f.packetTokens) * (w.input - w.read);
        if (saved > 0 && f.packetEstimated) r.estimated = true;
        r.grossSaving += saved;
      }
      price(r, f.model, cost, saved);
      if (f.openCost === null) {
        r.start.forksUnknown += 1;
      } else {
        // The same start as a fresh session: the app's shared head read, the rest written for one hour.
        const head = Math.min(DESKTOP_SHARED_HEAD_TOKENS, size);
        const written = Math.max(0, size - head - first.input);
        const fresh = head * w.read + written * w.write1h + first.input * w.input;
        r.start.withBase += cost;
        r.start.fresh += fresh;
        priceStart(r, f.model, cost, fresh);
      }
    } else if (rec.event === 'keep-warm-stop') {
      const f = factsOf(rec.baseId);
      if (!f.packet) continue;
      const r = route(rec.project);
      addModel(r, f.model);
      r.start.stops += 1;
      const cost = pingCost(rec, f, turnEnds, cache);
      if (cost === null) r.start.stopsUnknown += 1;
      else {
        r.start.withBase += cost;
        priceStart(r, f.model, cost, 0);
      }
    } else if (rec.event === 'ping') {
      const f = factsOf(rec.baseId);
      const r = route(rec.project);
      addModel(r, f.model);
      const cost = pingCost(rec, f, turnEnds, cache);
      if (!f.packet) {
        r.keptWarm.pings += 1;
        if (cost === null) r.keptWarm.pingsUnknown += 1;
        else r.keptWarm.costEquivalents += cost;
        continue;
      }
      r.pings += 1;
      if (cost === null) {
        r.pingsUnknown += 1;
        continue;
      }
      r.pingsKnown += 1;
      r.pingCost += cost;
      price(r, f.model, cost, -cost);
      r.start.withBase += cost;
      priceStart(r, f.model, cost, 0);
    }
  }

  for (const r of routes.values()) {
    const s = shares.get(r.project)!;
    r.meanForkReadShare = s.length ? round3(s.reduce((a, b) => a + b, 0) / s.length) : null;
    r.paidEquivalents = Math.round(r.packetLoadCost + r.pingCost + r.forkStartCost);
    r.netSaving = Math.round(r.grossSaving - r.packetLoadCost - r.pingCost);
    r.notPaidBack = (r.bases > 0 || r.forks > 0 || r.pings > 0) && r.netSaving <= 0;
    r.grossSaving = Math.round(r.grossSaving);
    r.packetLoadCost = Math.round(r.packetLoadCost);
    r.pingCost = Math.round(r.pingCost);
    r.forkStartCost = Math.round(r.forkStartCost);
    r.keptWarm.costEquivalents = Math.round(r.keptWarm.costEquivalents);
    if (r.paidUsd !== null) r.paidUsd = round4(r.paidUsd);
    if (r.savedUsd !== null) r.savedUsd = r.notPaidBack ? 0 : round4(r.savedUsd);
    r.unpricedEquivalents = Math.round(r.unpricedEquivalents);
    const st = r.start;
    const active = r.bases > 0 || r.forks > 0 || r.pings > 0 || st.stops > 0;
    st.saving = Math.round(st.fresh - st.withBase);
    st.share = st.fresh > 0 ? round3(st.saving / st.fresh) : null;
    st.notPaidBack = active && st.saving <= 0;
    st.withBase = Math.round(st.withBase);
    st.fresh = Math.round(st.fresh);
    if (st.withBaseUsd !== null && st.freshUsd !== null) {
      st.savedUsd = st.notPaidBack ? 0 : round4(st.freshUsd - st.withBaseUsd);
      st.withBaseUsd = round4(st.withBaseUsd);
      st.freshUsd = round4(st.freshUsd);
    }
  }
  return [...routes.values()].sort((a, b) => a.project.localeCompare(b.project));
}

/**
 * A ping's cost: every request in the base's session file from the ping's time up to the base's
 * next turn end (FR-03.4). Null when the file cannot be read or the wake has no end yet.
 */
function pingCost(ping: DesktopRecord, f: BaseFacts, turnEnds: DesktopRecord[], cache: SessionUsageCache): number | null {
  const end = turnEnds.find((t) => t.baseId === ping.baseId && t.at >= ping.at);
  if (!end) return null;
  const s = sessionSizeFields(f.base && ping.session ? f.base.sessionUsage?.[ping.session] : null);
  const reqs = cache.requests(ping.session, s.transcriptPath);
  if (!reqs) return null;
  const w = modelRatios(f.model);
  return reqs
    .filter((q) => q.at !== null && q.at >= ping.at && q.at <= end.at)
    .reduce((n, q) => n + requestEquivalents(q, w), 0);
}

/** Desktop sessions recorded in the last 7 days and how many of their session files could be read (FR-03.9). */
export function desktopReadability(home: string, now = Date.now(), env: NodeJS.ProcessEnv = process.env): { sessions: number; readable: number } {
  const since = now - 7 * 24 * 60 * 60_000;
  const registry = new Map(new DesktopBaseRegistry(home).load().map((b) => [b.id, b]));
  const cache = new SessionUsageCache(home, env);
  const seen = new Set<string>();
  let readable = 0;
  for (const r of readDesktopRecords(home)) {
    if (r.event !== 'base-recorded' && r.event !== 'fork-first-prompt') continue;
    if (!r.session || seen.has(r.session) || Date.parse(r.at) < since) continue;
    seen.add(r.session);
    const base = registry.get(r.fromBase ?? r.baseId);
    const hookPath = sessionSizeFields(base?.sessionUsage?.[r.session]).transcriptPath;
    if (cache.requests(r.session, hookPath)) readable += 1;
  }
  cache.save();
  return { sessions: seen.size, readable };
}

function round3(x: number): number {
  return Math.round(x * 1000) / 1000;
}

function round4(x: number): number {
  return Math.round(x * 10000) / 10000;
}
