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
const DEFAULT_PACKET_SET = new Set(DEFAULT_PACKET);

const DOC_ROOT_DIRS = new Set([
  'docs',
  'doc',
  'documentation',
  'spec',
  'specs',
  'design',
  'architecture',
  'adr',
  'guides',
  'wiki',
]);

const SKIP_DIRS = new Set([
  'node_modules',
  'vendor',
  '.venv',
  'venv',
  '__pycache__',
  'dist',
  'build',
  'out',
  'target',
  'coverage',
  '.next',
  '.nuxt',
]);

const SKIP_BASENAMES = new Set([
  'CHANGELOG.md',
  'LICENSE',
  'LICENSE.md',
  'LICENSE.txt',
  'CODE_OF_CONDUCT.md',
]);

const CANDIDATE_EXTS = new Set(['.md', '.mdx', '.txt']);
const MAX_DISCOVERY_DEPTH = 3;
const MAX_DISCOVERY_INSPECTED = 200;
const MAX_DISCOVERY_ENTRIES = 2000;
const MAX_DISCOVERY_SUGGESTIONS = 10;

export type PacketOrigin = 'default' | 'configured' | 'imported';

export interface PacketFile {
  /** The name as configured (relative or `~/`), never an absolute machine path. */
  label: string;
  /** Resolved path on disk (used for per-run exclusions, never written into the packet text). */
  resolvedPath: string;
  /** Real path on disk after symlink resolution. */
  realPath: string;
  bytes: number;
  sha: string;
  content: string;
  /** True for entry files, their imports, and the memory index (files Claude Code auto-loads). */
  autoLoaded: boolean;
  /** Origin of the file: built-in default, user-configured, or @imported from an entry file. */
  origin: PacketOrigin;
}

export interface PacketClassification {
  project: string;
  /** Resolved real path of the project folder, or null if the folder could not be resolved. */
  root: string | null;
  /** Whether the project has an explicit saved `packet` list in config.json. */
  configured: boolean;
  files: PacketFile[];
  appLoadedFiles: PacketFile[];
  sharedFiles: PacketFile[];
  skipped: string[];
  excluded: string[];
  excludePaths: string[];
  bytes: number;
  estimatedTokens: number;
  desktopBytes: number;
  desktopEstimatedTokens: number;
  desktopReady: boolean;
  hygieneFindings: string[];
  sizeExceeded: boolean;
  maxPacketBytes: number;
  error: string | null;
}

export interface CandidateFile {
  label: string;
  bytes: number;
  estimatedTokens: number;
}

export interface DiscoveryResult {
  candidates: CandidateFile[];
  totalEligible: number;
  omittedByChecks: number;
  truncated: boolean;
}

export interface PacketAddSkipped {
  file: string;
  reason: string;
}

export interface PacketAddResult {
  ok: boolean;
  project: string;
  added: string[];
  skipped: PacketAddSkipped[];
  errors: string[];
  packet: string[];
  desktopReady: boolean;
  desktopEstimatedTokens: number;
  configWritten: boolean;
  classification: PacketClassification | null;
}

export function estimateTokens(bytes: number): number {
  return Math.ceil(bytes / 4);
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

export function isAutoLoadedBasename(label: string): boolean {
  const base = path.basename(label);
  return ENTRY_BASENAMES.has(base) || base === MEMORY_BASENAME;
}

function isAutoLoadedLabel(label: string): boolean {
  return isAutoLoadedBasename(label);
}

function isEntryLabel(label: string): boolean {
  return ENTRY_BASENAMES.has(path.basename(label));
}

function inside(root: string, file: string): boolean {
  const rel = path.relative(root, file);
  return rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

export const PACKET_HINT =
  'Run faber-cache packet add <file> in this folder (or add an existing document to this folder\'s packet list in ~/.faber/cache/config.json).';

/**
 * Shared non-throwing packet classification used by `init`, `status`, `buildPacket`,
 * and `buildDesktopPacket` (feature 14 FR-05.1).
 */
export function classifyPacket(
  config: Config,
  projectDir: string,
  opts: BuildPacketOptions = {},
): PacketClassification {
  const configuredList = projectConfig(config, projectDir).packet;
  const configured = configuredList !== undefined;
  const names = configuredList ?? DEFAULT_PACKET;
  const maxPacketBytes = config.limits.maxPacketBytes;

  let root: string;
  try {
    root = fs.realpathSync(projectDir);
  } catch {
    return {
      project: projectDir,
      root: null,
      configured,
      files: [],
      appLoadedFiles: [],
      sharedFiles: [],
      skipped: [],
      excluded: [],
      excludePaths: [],
      bytes: 0,
      estimatedTokens: 0,
      desktopBytes: 0,
      desktopEstimatedTokens: 0,
      desktopReady: false,
      hygieneFindings: [],
      sizeExceeded: false,
      maxPacketBytes,
      error: 'cannot resolve the project folder',
    };
  }

  const devExcludes = opts.devExcludes ?? readDeveloperExcludes(projectDir);
  const files: PacketFile[] = [];
  const skipped: string[] = [];
  const excluded: string[] = [];
  const visited = new Set<string>();
  const excludedSet = new Set<string>();

  const addFile = (
    label: string,
    resolvedPath: string,
    autoLoaded: boolean,
    followImports: boolean,
    depth: number,
    origin: PacketOrigin,
  ): void => {
    const norm = path.normalize(resolvedPath);
    // Only a direct local selection or the default memory index can name an external file.
    // An in-project link is still a project selection, even if listed in the local config.
    const local = inside(projectDir, norm) || inside(root, norm);
    const external = !local && depth === 0 && (configured || label === DEFAULT_MEMORY_INDEX);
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
      realPath: real,
      bytes: Buffer.byteLength(content),
      sha: sha256(content),
      content,
      autoLoaded,
      origin,
    });

    if (followImports && depth < MAX_IMPORT_DEPTH) {
      const baseDir = path.dirname(norm);
      for (const ref of extractImports(content)) {
        const target = ref.startsWith('~/')
          ? path.normalize(expandHome(ref))
          : path.normalize(path.resolve(baseDir, ref));
        const childLabel = labelForPath(target, projectDir);
        addFile(childLabel, target, true, true, depth + 1, 'imported');
      }
    }
  };

  for (const label of names) {
    const full = path.resolve(projectDir, expandHome(label));
    const origin: PacketOrigin = DEFAULT_PACKET_SET.has(label) ? 'default' : 'configured';
    addFile(label, full, isAutoLoadedLabel(label), isEntryLabel(label), 0, origin);
  }

  const bytes = files.reduce((n, f) => n + f.bytes, 0);
  const sizeExceeded = bytes > maxPacketBytes;
  const hygieneFindings: string[] = [];
  for (const f of files) {
    for (const h of scanHygiene(f.content)) hygieneFindings.push(formatFinding(f.label, h));
  }

  const appLoadedFiles = files.filter((f) => f.autoLoaded);
  const sharedFiles = files.filter((f) => !f.autoLoaded);
  const desktopBytes = sharedFiles.reduce((n, f) => n + f.bytes, 0);
  const desktopEstimatedTokens = estimateTokens(desktopBytes);
  const desktopReady = sharedFiles.length > 0 && !sizeExceeded && hygieneFindings.length === 0;
  const excludePaths = appLoadedFiles.map((f) => f.resolvedPath);

  return {
    project: projectDir,
    root,
    configured,
    files,
    appLoadedFiles,
    sharedFiles,
    skipped,
    excluded,
    excludePaths,
    bytes,
    estimatedTokens: estimateTokens(bytes),
    desktopBytes,
    desktopEstimatedTokens,
    desktopReady,
    hygieneFindings,
    sizeExceeded,
    maxPacketBytes,
    error: null,
  };
}

/**
 * The project's packet: its files in order (FR-01.1), refused when empty, over the size limit,
 * or when a file holds a secret or a machine path (FR-01.3 / feature 01 FR-01.5). Nothing is sent
 * before this passes.
 */
export function buildPacket(config: Config, projectDir: string, opts: BuildPacketOptions = {}): Packet {
  const c = classifyPacket(config, projectDir, opts);
  if (c.error) throw new PacketError(c.error);

  if (c.files.length === 0) {
    const lookedFor = [
      ...c.skipped.map((s) => `skipped: ${s}`),
      ...c.excluded.map((e) => `excluded: ${e}`),
    ];
    throw new PacketError('the packet is empty: no packet file was found', [...lookedFor, PACKET_HINT]);
  }

  if (c.sizeExceeded) {
    throw new PacketError(
      `packet is ${c.bytes} bytes, over the limit of ${c.maxPacketBytes}`,
      c.files.map((f) => `${f.label}: ${f.bytes} bytes`),
    );
  }

  if (c.hygieneFindings.length) {
    throw new PacketError('packet refused by the secret and machine-path scan', c.hygieneFindings);
  }

  const text = c.files.map((f) => `===== ${f.label} =====\n${f.content.trimEnd()}\n`).join('\n');
  const hash = sha256(text).slice(0, 16);
  const snapshotNote = [
    `[FaberSEP Cache packet snapshot — hash: ${hash}]`,
    `Files: ${c.files.map((f) => f.label).join(', ')}`,
    'This is a snapshot copy of the listed files. The current content of any file is what reading the file returns.',
    '',
  ].join('\n');
  const renderedText = `${snapshotNote}\n${text}`;

  return {
    project: projectDir,
    files: c.files,
    skipped: c.skipped,
    excluded: c.excluded,
    excludePaths: c.excludePaths,
    hash,
    text,
    renderedText,
    bytes: c.bytes,
  };
}

function isSkippedCandidateBasename(base: string): boolean {
  if (isAutoLoadedBasename(base)) return true;
  if (SKIP_BASENAMES.has(base)) return true;
  if (base.toLowerCase().startsWith('.env')) return true;
  return false;
}

function candidateTier(relPosix: string): number {
  if (relPosix.includes('/')) return 0;
  if (/^readme(\.|$)/i.test(relPosix)) return 2;
  return 1;
}

/**
 * Bounded, deterministic local documentation candidate discovery (feature 14 FR-02).
 * Never prints contents, never sends files to a model, and never mutates config.
 */
export function discoverCandidates(
  config: Config,
  projectDir: string,
  classification: PacketClassification,
  opts: BuildPacketOptions = {},
): DiscoveryResult {
  if (!classification.root) {
    return { candidates: [], totalEligible: 0, omittedByChecks: 0, truncated: false };
  }
  const root = classification.root;
  const devExcludes = opts.devExcludes ?? readDeveloperExcludes(projectDir);
  const alreadyInPacket = new Set(classification.files.map((f) => f.realPath));
  const seenFiles = new Set<string>();
  const seenDirs = new Set<string>();
  const eligible: CandidateFile[] = [];
  let inspected = 0;
  let entriesSeen = 0;
  let omittedByChecks = 0;
  let truncated = false;

  const inspectFile = (fullPath: string): void => {
    if (inspected >= MAX_DISCOVERY_INSPECTED) {
      truncated = true;
      return;
    }
    const base = path.basename(fullPath);
    if (base.startsWith('.')) return;
    if (isSkippedCandidateBasename(base)) return;
    const ext = path.extname(base).toLowerCase();
    if (!CANDIDATE_EXTS.has(ext)) return;

    let real: string;
    let stat: fs.Stats;
    try {
      real = fs.realpathSync(fullPath);
      if (!inside(root, real)) return;
      stat = fs.statSync(real);
      if (!stat.isFile()) return;
    } catch {
      return;
    }

    if (alreadyInPacket.has(real) || seenFiles.has(real)) return;
    seenFiles.add(real);

    if (isExcludedByDeveloper(fullPath, devExcludes, projectDir) || isExcludedByDeveloper(real, devExcludes, root)) {
      return;
    }

    const rel = toPosix(path.relative(root, real));
    if (!rel || rel.startsWith('..')) return;
    const depth = rel.split('/').length - 1;
    if (depth > MAX_DISCOVERY_DEPTH) return;

    inspected += 1;

    if (stat.size === 0) return;
    if (stat.size > config.limits.maxPacketBytes) {
      omittedByChecks += 1;
      return;
    }

    let buf: Buffer;
    try {
      buf = fs.readFileSync(real);
    } catch {
      return;
    }
    if (buf.length === 0 || buf.includes(0)) return;
    const content = buf.toString('utf8');
    if (content.includes('\uFFFD')) return;

    const bytes = Buffer.byteLength(content);
    if (bytes > config.limits.maxPacketBytes || scanHygiene(content).length > 0) {
      omittedByChecks += 1;
      return;
    }

    eligible.push({ label: rel, bytes, estimatedTokens: estimateTokens(bytes) });
  };

  const walkDir = (dirPath: string, depth: number): void => {
    if (depth > MAX_DISCOVERY_DEPTH || inspected >= MAX_DISCOVERY_INSPECTED || entriesSeen >= MAX_DISCOVERY_ENTRIES) {
      if (inspected >= MAX_DISCOVERY_INSPECTED || entriesSeen >= MAX_DISCOVERY_ENTRIES) truncated = true;
      return;
    }
    let realDir: string;
    try {
      realDir = fs.realpathSync(dirPath);
      if (!inside(root, realDir) && realDir !== root) return;
    } catch {
      return;
    }
    if (seenDirs.has(realDir)) return;
    seenDirs.add(realDir);

    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(realDir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

    for (const entry of entries) {
      if (inspected >= MAX_DISCOVERY_INSPECTED || entriesSeen >= MAX_DISCOVERY_ENTRIES) {
        truncated = true;
        return;
      }
      entriesSeen += 1;
      const name = entry.name;
      if (name.startsWith('.')) continue;
      const childPath = path.join(realDir, name);

      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(name)) continue;
        if (depth === 0) {
          if (DOC_ROOT_DIRS.has(name.toLowerCase())) walkDir(childPath, 1);
        } else if (depth < MAX_DISCOVERY_DEPTH) {
          walkDir(childPath, depth + 1);
        }
        continue;
      }

      if (entry.isFile() || entry.isSymbolicLink()) {
        if (entry.isSymbolicLink()) {
          try {
            const targetReal = fs.realpathSync(childPath);
            if (!inside(root, targetReal)) continue;
            const st = fs.statSync(targetReal);
            if (st.isDirectory()) {
              if (SKIP_DIRS.has(name)) continue;
              if (depth === 0 && DOC_ROOT_DIRS.has(name.toLowerCase())) {
                walkDir(targetReal, 1);
              } else if (depth > 0 && depth < MAX_DISCOVERY_DEPTH) {
                walkDir(targetReal, depth + 1);
              }
              continue;
            }
          } catch {
            continue;
          }
        }
        inspectFile(childPath);
      }
    }
  };

  walkDir(root, 0);

  eligible.sort((a, b) => {
    const ta = candidateTier(a.label);
    const tb = candidateTier(b.label);
    if (ta !== tb) return ta - tb;
    return a.label < b.label ? -1 : a.label > b.label ? 1 : 0;
  });

  return {
    candidates: eligible.slice(0, MAX_DISCOVERY_SUGGESTIONS),
    totalEligible: eligible.length,
    omittedByChecks,
    truncated,
  };
}

/**
 * Validate and add one or more files to a project's packet list (feature 14 FR-03.3).
 * All-or-nothing on refusals; already-included files are reported in `skipped` with ok: true.
 */
export function addPacketFiles(
  config: Config,
  projectDir: string,
  fileArgs: string[],
  opts: { cwd?: string; devExcludes?: string[]; save?: (next: Config) => void } = {},
): PacketAddResult {
  const current = classifyPacket(config, projectDir, { devExcludes: opts.devExcludes });
  if (current.error || !current.root) {
    return {
      ok: false,
      project: projectDir,
      added: [],
      skipped: [],
      errors: [current.error ?? 'cannot resolve the project folder'],
      packet: [],
      desktopReady: false,
      desktopEstimatedTokens: 0,
      configWritten: false,
      classification: null,
    };
  }
  const root = current.root;
  const cwd = opts.cwd ?? process.cwd();
  const devExcludes = opts.devExcludes ?? readDeveloperExcludes(projectDir);

  const existingByReal = new Map<string, PacketFile>();
  for (const f of current.files) existingByReal.set(f.realPath, f);

  const baseList: string[] =
    config.projects[projectDir]?.packet !== undefined
      ? [...(config.projects[projectDir].packet ?? [])]
      : DEFAULT_PACKET.filter((f) => fs.existsSync(path.resolve(projectDir, expandHome(f))));

  const toAdd: string[] = [];
  const toAddReal = new Set<string>();
  const skipped: PacketAddSkipped[] = [];
  const errors: string[] = [];

  for (const rawArg of fileArgs) {
    const resolved = path.normalize(path.resolve(cwd, expandHome(rawArg)));
    let real: string;
    let stat: fs.Stats;
    try {
      real = fs.realpathSync(resolved);
      stat = fs.statSync(real);
    } catch {
      errors.push(`${rawArg}: file not found`);
      continue;
    }

    if (!stat.isFile()) {
      errors.push(`${rawArg}: not a regular file`);
      continue;
    }

    if (!inside(root, real)) {
      errors.push(`${rawArg}: outside the project folder (${projectDir})`);
      continue;
    }

    const rel = toPosix(path.relative(root, real));
    if (isAutoLoadedBasename(rel)) {
      errors.push(
        `${rel}: assumed loaded by the desktop app (entry-file or memory index basename; cannot be added as a shared desktop document)`,
      );
      continue;
    }

    const existing = existingByReal.get(real);
    if (existing) {
      if (existing.autoLoaded) {
        errors.push(
          `${rel}: already assumed loaded by the desktop app (${existing.origin === 'imported' ? 'imported from an entry file' : 'entry file'})`,
        );
      } else {
        skipped.push({ file: rel, reason: 'already in packet' });
      }
      continue;
    }

    if (toAddReal.has(real)) {
      skipped.push({ file: rel, reason: 'duplicate argument' });
      continue;
    }

    if (isExcludedByDeveloper(resolved, devExcludes, projectDir) || isExcludedByDeveloper(real, devExcludes, root)) {
      errors.push(`${rel}: excluded by developer claudeMdExcludes settings`);
      continue;
    }

    toAddReal.add(real);
    toAdd.push(rel);
  }

  if (errors.length > 0) {
    return {
      ok: false,
      project: projectDir,
      added: [],
      skipped,
      errors,
      packet: baseList,
      desktopReady: current.desktopReady,
      desktopEstimatedTokens: current.desktopEstimatedTokens,
      configWritten: false,
      classification: current,
    };
  }

  if (toAdd.length === 0) {
    return {
      ok: true,
      project: projectDir,
      added: [],
      skipped,
      errors: [],
      packet: baseList,
      desktopReady: current.desktopReady,
      desktopEstimatedTokens: current.desktopEstimatedTokens,
      configWritten: false,
      classification: current,
    };
  }

  const nextPacket = [...baseList, ...toAdd];
  const nextConfig: Config = {
    ...config,
    projects: {
      ...config.projects,
      [projectDir]: {
        ...config.projects[projectDir],
        packet: nextPacket,
      },
    },
  };

  const validated = classifyPacket(nextConfig, projectDir, { devExcludes });
  if (validated.error) {
    return {
      ok: false,
      project: projectDir,
      added: [],
      skipped,
      errors: [validated.error],
      packet: baseList,
      desktopReady: current.desktopReady,
      desktopEstimatedTokens: current.desktopEstimatedTokens,
      configWritten: false,
      classification: current,
    };
  }
  if (validated.sizeExceeded) {
    return {
      ok: false,
      project: projectDir,
      added: [],
      skipped,
      errors: [
        `packet would be ${validated.bytes} bytes, over the limit of ${validated.maxPacketBytes}`,
        ...validated.files.map((f) => `${f.label}: ${f.bytes} bytes`),
      ],
      packet: baseList,
      desktopReady: current.desktopReady,
      desktopEstimatedTokens: current.desktopEstimatedTokens,
      configWritten: false,
      classification: current,
    };
  }
  if (validated.hygieneFindings.length > 0) {
    return {
      ok: false,
      project: projectDir,
      added: [],
      skipped,
      errors: ['packet refused by the secret and machine-path scan', ...validated.hygieneFindings],
      packet: baseList,
      desktopReady: current.desktopReady,
      desktopEstimatedTokens: current.desktopEstimatedTokens,
      configWritten: false,
      classification: current,
    };
  }

  if (opts.save) opts.save(nextConfig);

  return {
    ok: true,
    project: projectDir,
    added: toAdd,
    skipped,
    errors: [],
    packet: nextPacket,
    desktopReady: validated.desktopReady,
    desktopEstimatedTokens: validated.desktopEstimatedTokens,
    configWritten: Boolean(opts.save),
    classification: validated,
  };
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
