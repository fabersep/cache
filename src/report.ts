import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { spawnSync } from 'node:child_process';
import { binCommand } from './bin.js';
import { DesktopBaseRegistry } from './desktop-base.js';
import { claudeVersion } from './engines/claude.js';
import { desktopRuntimeVersion, Health, HealthStore, readErrorLog } from './health.js';
import { redactSecrets } from './hygiene.js';
import { readRecords } from './records.js';
import { TerminalStore } from './terminal-base.js';
import { getPackageVersion } from './version.js';

/** Feature 09 FR-06.4 (OQ-01): issues go to this repository, desktop plugin failures included. */
export const ISSUE_REPO = 'fabersep/cache';
/** Prefilled links longer than this keep the full report in the file (FR-06.4). */
export const MAX_LINK_LENGTH = 7000;
const ERROR_LIMIT = 20;
const DAY_MS = 24 * 60 * 60_000;

export type Surface = 'terminal' | 'desktop' | 'fork route';

export const SENDING_DISABLED = 'sending disabled: the secret scan could not run';

export interface ReportResult {
  /** The redacted report text, as shown and as sent. */
  text: string;
  /** Where it was written, under the cache home. */
  file: string;
  surface: Surface;
  /** Secrets the scan replaced with a marker. */
  removed: number;
  /** False when the secret scan could not run: the report is not offered for sending (FR-06.5). */
  sendable: boolean;
  healthCount: number;
}

export interface ReportOptions {
  now?: number;
  env?: NodeJS.ProcessEnv;
  /** The secret scan; injectable so a failing scan can be tested (AC-45). */
  scan?: (text: string) => { text: string; removed: number };
}

/** The same project gives the same short hash (FR-06.2, AC-44). */
export function projectHash(projectDir: string): string {
  return `project-${crypto.createHash('sha256').update(path.resolve(projectDir)).digest('hex').slice(0, 8)}`;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * FR-06.2: project paths and folder names become their short hash, the home folder becomes `~`,
 * e-mail addresses, the user name and the machine name are removed.
 */
export function redactIdentity(text: string, projects: string[], env: NodeJS.ProcessEnv = process.env): string {
  let out = text;
  // Placeholders first, so a replaced value is never matched again, and the product's own name is kept
  // even when a project folder shares a word with it.
  const tokens: string[] = [];
  const hold = (value: string): string => {
    tokens.push(value);
    return `\u0000${tokens.length - 1}\u0000`;
  };
  const sorted = [...new Set(projects.map((p) => path.resolve(p)))].sort((a, b) => b.length - a.length);
  for (const p of sorted) out = out.split(p).join(hold(projectHash(p)));
  const homes = [env.HOME, env.USERPROFILE, os.homedir()].filter((h): h is string => !!h && h.length > 1);
  for (const h of [...new Set(homes)].sort((a, b) => b.length - a.length)) out = out.split(h).join(hold('~'));
  out = out.replace(/faber-cache/g, () => hold('faber-cache'));
  for (const p of sorted) {
    const name = path.basename(p);
    if (name.length >= 3) out = out.replace(new RegExp(`(?<![A-Za-z0-9_])${escapeRegExp(name)}(?![A-Za-z0-9_])`, 'g'), () => hold(projectHash(p)));
  }
  out = out.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email removed]');
  // Remaining home paths of other users.
  out = out.replace(/\/Users\/[A-Za-z0-9._-]+\//g, '~/').replace(/\/home\/[A-Za-z0-9._-]+\//g, '~/');
  out = out.replace(/\b[A-Za-z]:\\Users\\[A-Za-z0-9._-]+\\/g, '~\\');
  let user: string | null = null;
  try {
    user = os.userInfo().username;
  } catch {
    user = null;
  }
  for (const name of [user, env.USER, env.USERNAME, os.hostname()]) {
    if (name && name.length >= 3) out = out.replace(new RegExp(`(?<![A-Za-z0-9_])${escapeRegExp(name)}(?![A-Za-z0-9_])`, 'gi'), '[name removed]');
  }
  return out.replace(/\u0000(\d+)\u0000/g, (_m, i: string) => tokens[Number(i)]);
}

/** The stack's file and line names only: no message text (FR-06.1, AC-44). */
export function stackFrames(stack: string | null): string[] {
  if (!stack) return [];
  const frames: string[] = [];
  for (const line of stack.split('\n').slice(1)) {
    const m = /\(?((?:file:\/\/)?[^\s()]+):(\d+):(\d+)\)?\s*$/.exec(line.trim());
    if (m && line.trim().startsWith('at ')) frames.push(`${m[1].replace(/^file:\/\//, '')}:${m[2]}`);
    if (frames.length >= 8) break;
  }
  return frames;
}

/** The desktop plugin's installed version, from the Claude Code plugin cache, when installed. */
export function desktopPluginVersion(env: NodeJS.ProcessEnv = process.env): string | null {
  const configDir = env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  const root = path.join(configDir, 'plugins', 'cache');
  let markets: string[];
  try {
    markets = fs.readdirSync(root);
  } catch {
    return null;
  }
  const versions: string[] = [];
  for (const m of markets) {
    try {
      versions.push(...fs.readdirSync(path.join(root, m, 'faber-cache-desktop')));
    } catch {
      // not this marketplace
    }
  }
  const sorted = versions.filter((v) => /^\d+\.\d+\.\d+/.test(v)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  return sorted.at(-1) ?? null;
}

interface StateLine {
  surface: Surface;
  subject: string;
  project: string | null;
  health: Health;
}

function evidenceText(h: Health): string {
  return Object.entries(h.evidence)
    .map(([k, v]) => `${k}=${v === null ? '-' : v}`)
    .join(', ');
}

/** Build, redact and write a report (FR-06.1 to FR-06.3); nothing leaves the machine here. */
export function buildReport(home: string, opts: ReportOptions = {}): ReportResult {
  const env = opts.env ?? process.env;
  const now = opts.now ?? Date.now();
  const states: StateLine[] = [];
  const store = new HealthStore(home);
  for (const [id, h] of Object.entries(store.load().entries)) {
    const surface: Surface = id.startsWith('fork:') ? 'fork route' : 'terminal';
    states.push({ surface, subject: `${surface === 'fork route' ? 'fork-route base' : 'terminal key'} ${id.split(':')[1]}`, project: h.project ?? null, health: h });
  }
  // Terminal bases (feature 11): a broken base or a watcher that stopped with an error, as `status` flags them.
  const terminal = new TerminalStore(home).load();
  for (const b of terminal.bases) {
    if (b.status !== 'broken') continue;
    states.push({
      surface: 'terminal',
      subject: `terminal base ${b.session}`,
      project: b.project,
      health: { state: 'broken', cause: b.cause ?? 'a fork read far less than the base', advice: 'the next faber-cache open rebuilds it', at: b.lastReadAt, evidence: { refRead: b.refRead, forkRead: b.forkRead } },
    });
  }
  for (const w of Object.values(terminal.watchers)) {
    if (w.state !== 'error') continue;
    states.push({
      surface: 'terminal',
      subject: `terminal keep-warm watcher ${w.key}`,
      project: w.project,
      health: { state: 'broken', cause: `keep-warm stopped with an error: ${w.error ?? 'unknown'}`, advice: 'run faber-cache keep-warm to start it again', at: w.heartbeatAt, evidence: { pings: w.pings } },
    });
  }
  const desktop = new DesktopBaseRegistry(home).load();
  for (const b of desktop) {
    if (b.status === 'current' && b.health) states.push({ surface: 'desktop', subject: `desktop base ${b.id}`, project: b.project, health: b.health });
  }

  const surface: Surface = desktopRuntimeVersion(env)
    ? 'desktop'
    : (states.find((s) => s.surface === 'desktop')?.surface ?? states[0]?.surface ?? 'terminal');

  const lines: string[] = [];
  lines.push('# faber-cache report');
  lines.push('');
  lines.push(`generated: ${new Date(now).toISOString()}`);
  lines.push(`surface: ${surface}`);
  lines.push(`faber-cache: ${getPackageVersion()}`);
  lines.push(`Claude Code: ${claudeVersion() ?? 'not found'}`);
  const plugin = desktopPluginVersion(env);
  if (plugin) lines.push(`desktop plugin: ${plugin}`);
  const app = desktopRuntimeVersion(env);
  if (app) lines.push(`desktop app: ${app}`);
  lines.push(`OS: ${os.platform()} ${os.release()} (${os.arch()})`);
  lines.push(`Node: ${process.version}`);
  lines.push('');

  lines.push('## Health');
  if (states.length === 0) {
    lines.push('no health warnings');
  } else {
    for (const s of states) {
      lines.push(`- ${s.subject}${s.project ? ` (${s.project})` : ''}: ${s.health.state}, ${s.health.cause} (found ${s.health.at}; ${evidenceText(s.health)})`);
    }
  }
  lines.push('');

  lines.push('## Errors');
  const log = readErrorLog(home);
  if (!log.available) {
    lines.push('the error log was unavailable');
  } else if (log.entries.length === 0) {
    lines.push('no logged errors');
  } else {
    for (const e of log.entries.slice(-ERROR_LIMIT)) {
      const frames = stackFrames(e.stack);
      lines.push(`- ${e.at} ${e.command}: ${e.errorClass}${e.code ? ` (${e.code})` : ''}${frames.length ? ` at ${frames.join(' < ')}` : ''}`);
    }
  }
  lines.push('');

  lines.push('## Records of the last day (affected entries)');
  const keys = new Set(
    Object.keys(store.load().entries).map((id) => id.slice(id.indexOf(':') + 1)),
  );
  // Terminal bases and watchers listed under Health bring their records too.
  for (const b of terminal.bases) if (b.status === 'broken') keys.add(b.key);
  for (const w of Object.values(terminal.watchers)) if (w.state === 'error') keys.add(w.key);
  const recent = readRecords(home).filter((r) => keys.has(r.key) && now - Date.parse(r.at) <= DAY_MS);
  for (const r of recent) {
    const first = r.first ? `read ${r.first.cacheRead}, written ${r.first.cacheWrite}, input ${r.first.input}` : 'no usage';
    const flags = [r.cacheMiss ? 'cache miss' : null, r.readShare !== null ? `read share ${r.readShare}` : null, r.health ? r.health.state : null]
      .filter(Boolean)
      .join(', ');
    lines.push(`- ${r.at} ${r.kind} ${r.route ?? r.mode} key ${r.key} claude ${r.engineVersion} ${r.model}: ${first}${flags ? `; ${flags}` : ''}`);
  }
  for (const b of desktop.filter((x) => x.status === 'current' && x.health)) {
    for (const [sid, u] of Object.entries(b.sessionUsage ?? {})) {
      if (u.lastRequestAt && now - Date.parse(u.lastRequestAt) > DAY_MS) continue;
      const role = sid === b.sessionId ? 'base' : 'fork';
      lines.push(
        `- desktop ${role} of ${b.id}: first read ${u.firstRead ?? '-'}, first write ${u.firstWrite ?? '-'}, model ${u.firstModel ?? '-'}, ${u.requests} requests, last ${u.lastRequestAt ?? '-'}`,
      );
    }
  }
  if (recent.length === 0 && !desktop.some((x) => x.status === 'current' && x.health)) lines.push('none');
  lines.push('');

  const projects = [
    ...states.map((s) => s.project).filter((p): p is string => !!p),
    ...desktop.map((b) => b.project),
    ...readRecords(home).map((r) => r.project),
  ];
  let text = redactIdentity(lines.join('\n'), projects, env);
  let removed = 0;
  let sendable = true;
  try {
    const scanned = (opts.scan ?? redactSecrets)(text);
    text = scanned.text;
    removed = scanned.removed;
  } catch {
    sendable = false;
  }
  text += `secrets removed: ${removed}\n`;
  if (!sendable) text += `${SENDING_DISABLED}\n`;

  const dir = path.join(home, 'reports');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `report-${new Date(now).toISOString().replace(/[:.]/g, '-')}.md`);
  fs.writeFileSync(file, text);
  return { text, file, surface, removed, sendable, healthCount: states.length };
}

export function issueTitle(r: Pick<ReportResult, 'surface' | 'healthCount'>): string {
  return `faber-cache report (${r.surface}): ${r.healthCount ? `${r.healthCount} health warning${r.healthCount === 1 ? '' : 's'}` : 'no health warnings'}`;
}

export function surfaceLabel(surface: Surface): string {
  return `surface: ${surface}`;
}

/** A prefilled new-issue link; a body too long for a link points to the report file instead (FR-06.4). */
export function prefilledIssueLink(r: Pick<ReportResult, 'text' | 'file' | 'surface' | 'healthCount'>): { url: string; full: boolean } {
  const base = `https://github.com/${ISSUE_REPO}/issues/new`;
  const make = (body: string): string =>
    `${base}?${new URLSearchParams({ title: issueTitle(r), body, labels: surfaceLabel(r.surface) }).toString()}`;
  const full = make(r.text);
  if (full.length <= MAX_LINK_LENGTH) return { url: full, full: true };
  const head = r.text.split('\n## Health')[0].slice(0, 1500);
  const short = `${head}\n\nThe full report is too long for a link: paste the report file here.\n`;
  return { url: make(short), full: false };
}

function ghBin(env: NodeJS.ProcessEnv): string {
  return env.FABER_CACHE_GH_BIN || 'gh';
}

/** Whether `gh` is installed and logged in. */
export function ghReady(env: NodeJS.ProcessEnv = process.env): boolean {
  const r = spawnSync(...binCommand(ghBin(env), ['auth', 'status']), { encoding: 'utf8', env });
  return !r.error && r.status === 0;
}

/**
 * Send a report the developer said yes to (FR-06.4): an issue through `gh` with the surface label (a
 * missing label falls back to the title only), else a prefilled link.
 */
export function sendReport(
  r: Pick<ReportResult, 'text' | 'file' | 'surface' | 'healthCount' | 'sendable'>,
  env: NodeJS.ProcessEnv = process.env,
): { via: 'gh' | 'link' | 'none'; url: string | null; note: string } {
  if (!r.sendable) return { via: 'none', url: null, note: SENDING_DISABLED };
  if (ghReady(env)) {
    const args = ['issue', 'create', '--repo', ISSUE_REPO, '--title', issueTitle(r), '--body-file', r.file];
    let out = spawnSync(...binCommand(ghBin(env), [...args, '--label', surfaceLabel(r.surface)]), { encoding: 'utf8', env });
    if (out.status !== 0) out = spawnSync(...binCommand(ghBin(env), args), { encoding: 'utf8', env });
    if (out.status === 0) {
      const url = (out.stdout.match(/https:\/\/\S+/) ?? [null])[0];
      return { via: 'gh', url, note: url ? `issue opened: ${url}` : 'issue opened' };
    }
  }
  const link = prefilledIssueLink(r);
  return {
    via: 'link',
    url: link.url,
    note: link.full
      ? `open this link to file the issue: ${link.url}`
      : `open this link to file the issue, then paste the report file (${r.file}): ${link.url}`,
  };
}

/** A report file written earlier, as the desktop skill sends it after the developer's yes (FR-06.5). */
export function loadReportFile(home: string, file: string): ReportResult {
  const resolved = path.resolve(file);
  const dir = path.resolve(home, 'reports');
  if (path.dirname(resolved) !== dir) throw new Error(`not a report file of this cache home: ${file}`);
  const text = fs.readFileSync(resolved, 'utf8');
  const surface = (/^surface: (terminal|desktop|fork route)$/m.exec(text)?.[1] ?? 'terminal') as Surface;
  const healthCount = text.includes('\nno health warnings\n') ? 0 : (text.split('## Errors')[0].match(/^- /gm) ?? []).length;
  return { text, file: resolved, surface, removed: 0, sendable: !text.includes(SENDING_DISABLED), healthCount };
}
