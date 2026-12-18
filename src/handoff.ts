import * as crypto from 'node:crypto';
import { cleanupTerminalSessions } from './statusline.js';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Config, gitMainCheckoutRoot, resolveProject } from './config.js';
import { DesktopBaseRecord, DesktopBaseRegistry, displayModelName } from './desktop-base.js';
import { buildPacket, PacketError, sha256 } from './packet.js';

/** Hand-off files older than this are removed by the next `handoff`, `desktop-base` or `open` (feature 08 FR-01.4). */
export const HANDOFF_MAX_AGE_MS = 7 * 24 * 60 * 60_000;

/** `handoff-YYYYMMDD-HHMMSS-<4 hex>.md`, the time in UTC (feature 08 FR-01.1). */
const HANDOFF_FILE = /^handoff-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})-[0-9a-f]{4}\.md$/;

export type HandoffSurface = 'desktop' | 'terminal';

export interface HandoffPlan {
  /** Where the skill writes the summary; the folder exists, the file does not. */
  path: string;
  /** The file name without `.md`, for `--id` and `--done`. */
  id: string;
  project: string;
  /** Files the new session already holds: the packet's files and the files Claude Code loads by itself. */
  leaveOut: string[];
  surface: HandoffSurface;
  /** The next step in one line, for the skill's reply (feature 08 FR-02.1, FR-01.2). */
  nextStep: string;
  /** Set when this session is a desktop base with no packet: the morning base to fork (FR-01.2). */
  morningBase: { id: string; startedAt: string; model: string } | null;
  removedAfterDays: number;
}

export interface HandoffEnv {
  sessionId: string | null;
  /** Set by the Claude desktop app; absent in the terminal. */
  desktop: boolean;
}

export function handoffEnv(env: NodeJS.ProcessEnv = process.env): HandoffEnv {
  return {
    sessionId: env.CLAUDE_CODE_SESSION_ID?.trim() || null,
    desktop: Boolean(env.CLAUDE_CODE_DESKTOP_APP_VERSION?.trim()) || env.CLAUDE_CODE_ENTRYPOINT === 'claude-desktop',
  };
}

export function handoffsRoot(home: string): string {
  return path.join(home, 'handoffs');
}

/**
 * The folder that names a project for hand-offs: the main checkout of a git worktree, so a fork the
 * desktop app opens in another worktree of the same repository finds the hand-off; else the folder itself.
 */
export function handoffProjectRoot(projectDir: string): string {
  return gitMainCheckoutRoot(projectDir);
}

/** A project's hand-off folder: its folder name and a hash of its resolved path (no path is written in it). */
export function projectHandoffDir(home: string, projectDir: string): string {
  const root = handoffProjectRoot(projectDir);
  const name = path.basename(root).replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 40) || 'project';
  return path.join(handoffsRoot(home), `${name}-${sha256(root).slice(0, 12)}`);
}

/** The project key hand-off records carry: the hand-off folder's name, never a path (feature 08 FR-07.1). */
export function handoffProjectKey(home: string, projectDir: string): string {
  return path.basename(projectHandoffDir(home, projectDir));
}

/** The time in a hand-off file name, or null when the name is not a hand-off's. */
export function handoffTimeMs(fileName: string): number | null {
  const m = HANDOFF_FILE.exec(fileName);
  if (!m) return null;
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6]));
  return Number.isNaN(t) ? null : t;
}

function newHandoffName(nowMs: number): string {
  const d = new Date(nowMs);
  const p = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}-${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`;
  return `handoff-${stamp}-${crypto.randomBytes(2).toString('hex')}.md`;
}

/**
 * Remove hand-off files of every project older than 7 days, by the time in the file name (FR-01.4).
 * Lists one folder per project; a failure to remove is ignored and retried on the next call.
 */
export function cleanupHandoffs(home: string, nowMs: number): string[] {
  // Feature 08 FR-05.7: terminal status line session files go in the same clean-up.
  const removed: string[] = cleanupTerminalSessions(home, nowMs);
  const root = handoffsRoot(home);
  let projects: string[];
  try {
    projects = fs.readdirSync(root);
  } catch {
    return removed;
  }
  for (const dir of projects) {
    let files: string[];
    try {
      files = fs.readdirSync(path.join(root, dir));
    } catch {
      continue;
    }
    for (const f of files) {
      const t = handoffTimeMs(f);
      if (t === null || nowMs - t <= HANDOFF_MAX_AGE_MS) continue;
      const file = path.join(root, dir, f);
      try {
        fs.unlinkSync(file);
        removed.push(file);
      } catch {
        // Retried on the next call.
      }
    }
  }
  return removed;
}

/** Hand-off files of one project, newest first. */
export function listHandoffs(home: string, projectDir: string): { id: string; path: string; atMs: number }[] {
  const dir = projectHandoffDir(home, projectDir);
  let files: string[];
  try {
    files = fs.readdirSync(dir);
  } catch {
    return [];
  }
  return files
    .map((f) => ({ f, t: handoffTimeMs(f) }))
    .filter((x): x is { f: string; t: number } => x.t !== null)
    .sort((a, b) => b.t - a.t || (a.f < b.f ? 1 : -1))
    .map(({ f, t }) => ({ id: f.slice(0, -3), path: path.join(dir, f), atMs: t }));
}

/** The newest current morning base (with a packet) of a project on a model, by start time. */
function newestMorningBase(bases: DesktopBaseRecord[], projectDir: string, model: string): DesktopBaseRecord | null {
  const found = bases
    .filter((b) => b.status === 'current' && b.packet !== false && b.project === projectDir && b.model === model)
    .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
  return found[0] ?? null;
}

function localHHMM(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/**
 * Plan a hand-off (feature 08 FR-01.1, FR-01.2): the new file's path and the leave-out list.
 * Creates the folder, never the file. Refused in a desktop base with a packet. Runs the 7-day clean-up first.
 */
export function planHandoff(
  home: string,
  config: Config,
  req: { project: string; now?: number; env?: HandoffEnv },
): HandoffPlan {
  const now = req.now ?? Date.now();
  const env = req.env ?? handoffEnv();
  cleanupHandoffs(home, now);
  const projectDir = resolveProject(req.project);

  const bases = new DesktopBaseRegistry(home).load();
  const own = env.sessionId
    ? [...bases].reverse().find((b) => b.sessionId === env.sessionId && b.status === 'current')
    : undefined;
  if (own && own.packet !== false) {
    throw new PacketError('this session is a desktop base: the base needs no hand-off; fork it and work on the task in the fork');
  }
  const isFork = env.sessionId
    ? bases.some((b) => b.status === 'current' && b.forkSessionIds?.includes(env.sessionId as string))
    : false;
  const surface: HandoffSurface = own || isFork || env.desktop ? 'desktop' : 'terminal';

  let morningBase: HandoffPlan['morningBase'] = null;
  let nextStep: string;
  if (own) {
    // A base with no packet (feature 06 FR-06) is a long task session: hand off to a fork of the morning base.
    const mb = newestMorningBase(bases, projectDir, own.model);
    if (mb) {
      morningBase = { id: mb.id, startedAt: mb.startedAt, model: mb.model };
      nextStep = `fork the morning base of ${displayModelName(mb.model)} started at ${localHHMM(mb.startedAt)} (not this session), then run /faber-continue as its first message`;
    } else {
      nextStep = `no morning base of this project on ${displayModelName(own.model)}: start one with /faber-cache-base in a new session, fork it, then run /faber-continue as the fork's first message`;
    }
  } else if (surface === 'desktop') {
    nextStep = 'fork the base (not this session), then run /faber-continue as its first message';
  } else {
    nextStep = 'run /clear, then /faber-continue (or the same in a new faber-cache open)';
  }

  const packet = buildPacket(config, projectDir);
  const dir = projectHandoffDir(home, projectDir);
  fs.mkdirSync(dir, { recursive: true });
  const name = newHandoffName(now);
  return {
    path: path.join(dir, name),
    id: name.slice(0, -3),
    project: projectDir,
    leaveOut: packet.files.map((f) => f.label),
    surface,
    nextStep,
    morningBase,
    removedAfterDays: HANDOFF_MAX_AGE_MS / (24 * 60 * 60_000),
  };
}

/** The newest hand-off of a project, or a named one (`--id`); never removes a file (FR-01.3, FR-01.5). */
export function findHandoff(home: string, req: { project: string; id?: string; now?: number }): { id: string; path: string } {
  cleanupHandoffs(home, req.now ?? Date.now());
  const projectDir = resolveProject(req.project);
  const all = listHandoffs(home, projectDir);
  const id = req.id?.trim().replace(/\.md$/, '');
  const hit = id ? all.find((h) => h.id === id || h.id === path.basename(id)) : all[0];
  if (!hit) {
    throw new PacketError(id ? `no hand-off "${id}" for this project` : 'there is no hand-off for this project');
  }
  return { id: hit.id, path: hit.path };
}

/**
 * Remove one hand-off of the project (FR-01.5): by id or by path. A name that is not a hand-off of this
 * project (another project's file, any other file) is refused and nothing is removed.
 */
export function removeHandoff(
  home: string,
  req: { project: string; target: string; now?: number },
): { path: string; id: string; bytes: number | null } {
  cleanupHandoffs(home, req.now ?? Date.now());
  const projectDir = resolveProject(req.project);
  const dir = projectHandoffDir(home, projectDir);
  const target = req.target.trim();
  const looksLikePath = target.includes('/') || target.includes(path.sep);
  const file = looksLikePath ? path.resolve(target) : path.join(dir, target.endsWith('.md') ? target : `${target}.md`);
  if (path.dirname(file) !== dir || handoffTimeMs(path.basename(file)) === null) {
    throw new PacketError(`"${target}" is not a hand-off of this project; nothing removed`);
  }
  // The size is taken just before removal for the `continued` record (FR-07.2).
  let bytes: number | null = null;
  try {
    bytes = fs.statSync(file).size;
  } catch {
    bytes = null;
  }
  try {
    fs.unlinkSync(file);
  } catch {
    throw new PacketError(`no hand-off "${path.basename(file, '.md')}" for this project`);
  }
  return { path: file, id: path.basename(file, '.md'), bytes };
}
