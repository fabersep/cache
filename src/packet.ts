import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { claudeSettings } from './claude-settings.js';
import { Config, DEFAULT_MEMORY_INDEX, DEFAULT_PACKET, expandHome, projectConfig } from './config.js';
import { writeContentFileSync } from './content-file.js';
import { HygieneFinding, scanHygiene } from './hygiene.js';
import { recordPacketRender } from './records.js';

export const READY_LINE = 'Reply with the single word: ready';

const ENTRY_BASENAMES = new Set(['AGENTS.md', 'CLAUDE.md', 'CLAUDE.local.md']);
const MEMORY_BASENAME = 'MEMORY.md';
const MAX_IMPORT_DEPTH = 5;

export interface PacketFile {
  /** The name as configured (relative or `~/`), never an absolute machine path. */
  label: string;
  /** Resolved path on disk (used for per-run exclusions, never written into the packet text). */
  resolvedPath: string;
  bytes: number;
  sha: string;
  content: string;
  /** True for entry files, their imports, and the memory index (files Claude Code auto-loads). */
  autoLoaded: boolean;
}

export interface Packet {
  /** Resolved project folder this packet was assembled for. */
  project: string;
  files: PacketFile[];
  /** Files unavailable or outside the project boundary. */
  skipped: string[];
  /** Files left out because the developer's own settings exclude them from automatic loading. */
  excluded: string[];
  /** Resolved paths of the packet's own auto-loaded files, for per-run exclusion (FR-02.2). */
  excludePaths: string[];
  /** Content hash of the packet (deterministic, independent of file mtimes). */
  hash: string;
  /** The packet body as the first message (fork/prefix routes), without the ready line or a task. */
  text: string;
  /** The rendered packet file text with the fixed snapshot note and no time stamp (FR-01.2). */
  renderedText: string;
  bytes: number;
}

export interface BuildPacketOptions {
  /** Override developer `claudeMdExcludes` patterns; when omitted, read from Claude Code settings layers. */
  devExcludes?: string[];
}

export class PacketError extends Error {
  constructor(message: string, readonly details: string[] = []) {
    super(details.length ? `${message}\n${details.map((d) => `  ${d}`).join('\n')}` : message);
  }
}

export function sha256(text: string): string {
  return crypto.createHash('sha256').update(text).digest('hex');
}

/** Read the developer's own `claudeMdExcludes` patterns across all Claude Code settings layers. */
export function readDeveloperExcludes(projectDir: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const { claudeMdExcludes: excludes } of claudeSettings(projectDir)) {
    if (!Array.isArray(excludes)) continue;
    for (const item of excludes) {
      if (typeof item === 'string' && item.trim() && !seen.has(item)) {
        seen.add(item);
        out.push(item);
      }
    }
  }
  return out;
}

function toPosix(p: string): string {
  return p.split(path.sep).join('/');
}

function globToRegExp(pattern: string): RegExp {
  let re = '^';
  let i = 0;
  while (i < pattern.length) {
    const ch = pattern[i];
    if (ch === '*') {
      if (pattern[i + 1] === '*') {
        if (pattern[i + 2] === '/') {
          re += '(?:.*/)?';
          i += 3;
        } else {
          re += '.*';
          i += 2;
        }
      } else {
        re += '[^/]*';
        i += 1;
      }
    } else if (ch === '?') {
      re += '[^/]';
      i += 1;
    } else if ('\\^$.|+()[]{}'.includes(ch)) {
      re += `\\${ch}`;
      i += 1;
    } else {
      re += ch;
      i += 1;
    }
  }
  re += '$';
  return new RegExp(re);
}

/** Match a resolved file path against a single `claudeMdExcludes` entry (exact path or glob). */
export function matchesExcludePattern(resolvedFile: string, pattern: string, projectDir: string): boolean {
  const expanded = expandHome(pattern.trim());
  const normFile = toPosix(path.normalize(resolvedFile));
  const relFile = toPosix(path.relative(projectDir, resolvedFile));
  const hasGlob = /[*?]/.test(expanded);
  if (!hasGlob) {
    const target = path.isAbsolute(expanded)
      ? toPosix(path.normalize(expanded))
      : toPosix(path.normalize(path.resolve(projectDir, expanded)));
    return normFile === target;
  }
  const normPattern = toPosix(expanded);
  const rx = globToRegExp(normPattern);
  if (rx.test(normFile)) return true;
  if (!relFile.startsWith('..') && rx.test(relFile)) return true;
  return false;
}

function isExcludedByDeveloper(resolvedFile: string, patterns: string[], projectDir: string): boolean {
  return patterns.some((p) => matchesExcludePattern(resolvedFile, p, projectDir));
}

function labelForPath(resolvedFile: string, projectDir: string): string {
  const rel = path.relative(projectDir, resolvedFile);
  if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
    return toPosix(rel);
  }
  const home = os.homedir();
  const relHome = path.relative(home, resolvedFile);
  if (relHome && !relHome.startsWith('..') && !path.isAbsolute(relHome)) {
    return `~/${toPosix(relHome)}`;
  }
  return path.basename(resolvedFile);
}

/** Extract `@path` imports from a markdown entry file, skipping fenced code blocks and inline code. */
export function extractImports(content: string): string[] {
  const refs: string[] = [];
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  let inFence = false;
  for (const line of lines) {
    if (/^\s*(?:`{3,}|~{3,})/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const stripped = line.replace(/`[^`]*`/g, '');
    const rx = /(?:^|[\s(])@((?:~\/|\.\.?\/|[A-Za-z0-9_.-])[^\s"'`<>()[\]{},;:]*)/g;
    let m: RegExpExecArray | null;
    while ((m = rx.exec(stripped)) !== null) {
      const ref = m[1].replace(/[.)]+$/, '');
      if (ref) refs.push(ref);
    }
  }
  return refs;
}

function isAutoLoadedLabel(label: string): boolean {
  const base = path.basename(label);
  return ENTRY_BASENAMES.has(base) || base === MEMORY_BASENAME;
}

function isEntryLabel(label: string): boolean {
  return ENTRY_BASENAMES.has(path.basename(label));
}

function inside(root: string, file: string): boolean {
  const rel = path.relative(root, file);
  return rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

export const PACKET_HINT =
  'Run faber-cache init in the project, then add an existing document (such as docs/domain.md) to its packet list in config.json.';

/**
 * The project's packet: its files in order (FR-01.1), refused when empty, over the size limit,
 * or when a file holds a secret or a machine path (FR-01.3 / feature 01 FR-01.5). Nothing is sent
 * before this passes.
 */
export function buildPacket(config: Config, projectDir: string, opts: BuildPacketOptions = {}): Packet {
  const configured = projectConfig(config, projectDir).packet;
  const names = configured ?? DEFAULT_PACKET;
  let root: string;
  try {
    root = fs.realpathSync(projectDir);
  } catch {
    throw new PacketError('cannot resolve the project folder');
  }
  const devExcludes = opts.devExcludes ?? readDeveloperExcludes(projectDir);

  const files: PacketFile[] = [];
  const skipped: string[] = [];
  const excluded: string[] = [];
  const visited = new Set<string>();
  const excludedSet = new Set<string>();

  const addFile = (label: string, resolvedPath: string, autoLoaded: boolean, followImports: boolean, depth: number): void => {
    const norm = path.normalize(resolvedPath);
    // Only a direct local selection or the default memory index can name an external file.
    // An in-project link is still a project selection, even if listed in the local config.
    const local = inside(projectDir, norm) || inside(root, norm);
    const external = !local && depth === 0 && (configured !== undefined || label === DEFAULT_MEMORY_INDEX);
    if (!local && !external) {
      skipped.push(`${label} (outside project)`);
      return;
    }

    let real: string;
    try {
      real = fs.realpathSync(norm);
      if (!external && !inside(root, real)) {
        skipped.push(`${label} (outside project)`);
        return;
      }
      if (visited.has(real)) return;
      if (!fs.statSync(real).isFile()) {
        skipped.push(`${label} (not a regular file)`);
        return;
      }
    } catch {
      // A markdown @mention need not name a file.
      if (depth === 0) skipped.push(label);
      return;
    }

    if (isExcludedByDeveloper(norm, devExcludes, projectDir) || isExcludedByDeveloper(real, devExcludes, root)) {
      if (!excludedSet.has(label)) {
        excludedSet.add(label);
        excluded.push(label);
      }
      return;
    }

    let content: string;
    try {
      content = fs.readFileSync(real, 'utf8');
    } catch {
      skipped.push(label);
      return;
    }

    visited.add(real);
    files.push({
      label,
      resolvedPath: norm,
      bytes: Buffer.byteLength(content),
      sha: sha256(content),
      content,
      autoLoaded,
    });

    if (followImports && depth < MAX_IMPORT_DEPTH) {
      const baseDir = path.dirname(norm);
      for (const ref of extractImports(content)) {
        const target = ref.startsWith('~/')
          ? path.normalize(expandHome(ref))
          : path.normalize(path.resolve(baseDir, ref));
        const childLabel = labelForPath(target, projectDir);
        addFile(childLabel, target, true, true, depth + 1);
      }
    }
  };

  for (const label of names) {
    const full = path.resolve(projectDir, expandHome(label));
    addFile(label, full, isAutoLoadedLabel(label), isEntryLabel(label), 0);
  }

  if (files.length === 0) {
    const lookedFor = [
      ...skipped.map((s) => `skipped: ${s}`),
      ...excluded.map((e) => `excluded: ${e}`),
    ];
    throw new PacketError('the packet is empty: no packet file was found', [...lookedFor, PACKET_HINT]);
  }

  const bytes = files.reduce((n, f) => n + f.bytes, 0);
  if (bytes > config.limits.maxPacketBytes) {
    throw new PacketError(
      `packet is ${bytes} bytes, over the limit of ${config.limits.maxPacketBytes}`,
      files.map((f) => `${f.label}: ${f.bytes} bytes`),
    );
  }

  const findings: string[] = [];
  for (const f of files) {
    for (const h of scanHygiene(f.content)) findings.push(formatFinding(f.label, h));
  }
  if (findings.length) throw new PacketError('packet refused by the secret and machine-path scan', findings);

  const text = files.map((f) => `===== ${f.label} =====\n${f.content.trimEnd()}\n`).join('\n');
  const hash = sha256(text).slice(0, 16);
  const snapshotNote = [
    `[FaberSEP Cache packet snapshot — hash: ${hash}]`,
    `Files: ${files.map((f) => f.label).join(', ')}`,
    'This is a snapshot copy of the listed files. The current content of any file is what reading the file returns.',
    '',
  ].join('\n');
  const renderedText = `${snapshotNote}\n${text}`;
  const excludePaths = files.filter((f) => f.autoLoaded).map((f) => f.resolvedPath);

  return { project: projectDir, files, skipped, excluded, excludePaths, hash, text, renderedText, bytes };
}

export interface RenderPacketOptions {
  /** Override timestamp (ms since epoch) recorded in packet history. */
  now?: number;
  /** Override project path recorded in packet history. */
  project?: string;
}

/**
 * Write the rendered packet to cache home under a filename containing its content hash (FR-01.2),
 * and record the render with its hash and per-file hashes (FR-04.1).
 * Idempotent: identical bytes are not rewritten, and old packets are never deleted (FR-01.4).
 */
export function renderPacket(home: string, packet: Packet, opts: RenderPacketOptions = {}): string {
  const dir = path.join(home, 'packets');
  const file = path.join(dir, `packet-${packet.hash}.md`);
  fs.mkdirSync(dir, { recursive: true });
  writeContentFileSync(file, packet.renderedText);
  const project = opts.project ?? packet.project;
  if (project) {
    const fileHashes: Record<string, string> = {};
    for (const f of packet.files) fileHashes[f.label] = f.sha;
    recordPacketRender(home, project, packet.hash, fileHashes, opts.now ?? Date.now());
  }
  return file;
}

const RENAME_RETRY_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
const RENAME_RETRY_DELAYS_MS = [10, 25, 50, 100, 200];

/**
 * Move a written temp file onto a content-addressed target. On Windows a rename fails with
 * EPERM, EBUSY or EACCES while another process holds the target open (for example a parallel
 * call writing or reading the same packet). The rename is retried a few times with short
 * delays; if it still fails and the target already holds the same bytes, the temp file is
 * removed and the target is kept, since the name is the content hash.
 */
export function renameIntoPlace(
  tmp: string,
  file: string,
  expected: string,
  rename: (from: string, to: string) => void = fs.renameSync,
  delays: readonly number[] = RENAME_RETRY_DELAYS_MS,
): void {
  for (let attempt = 0; ; attempt++) {
    try {
      rename(tmp, file);
      return;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code ?? '';
      if (!RENAME_RETRY_CODES.has(code)) throw err;
      let same = false;
      try {
        same = fs.readFileSync(file, 'utf8') === expected;
      } catch {
        // Target not readable yet.
      }
      if (same) {
        fs.rmSync(tmp, { force: true });
        return;
      }
      if (attempt >= delays.length) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, delays[attempt]);
    }
  }
}

function formatFinding(label: string, h: HygieneFinding): string {
  return `${label} line ${h.line} [${h.category}/${h.pattern}]: ${h.redactedSnippet}`;
}

/** The base's first message: the packet, then the fixed ready line. */
export function baseMessage(packet: Packet): string {
  return `${packet.text}\n${READY_LINE}`;
}

/** A run with no base: the packet in front of the task, in one message. */
export function packetInFront(packet: Packet, task: string): string {
  return `${packet.text}\n${task}`;
}
