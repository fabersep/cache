import { spawn, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Profile } from '../config.js';
import { sha256 } from '../packet.js';
import { Usage } from '../records.js';

export type Mode = 'fixed' | 'default' | 'prefix';

export const FIXED_SYSTEM_PROMPT =
  'You are a careful software assistant working on one task at a time in this project. ' +
  'The first message holds the project background; read it, then do the task you are given.';

export const WARMUP_MESSAGE = 'Reply with the single word: ok';

export const DEPTH_ENV = 'FABER_CACHE_DEPTH';

export interface EngineRun {
  reply: string;
  session: string | null;
  first: Usage | null;
  total: Usage | null;
  turns: number;
  /** The run's cost as the engine reports it, in US dollars; for a fork it includes the parent's cost. */
  costUsd?: number | null;
  ok: boolean;
  error?: string;
  resumeError: boolean;
  stopped: boolean;
}

export interface RunOptions {
  engine?: string;
  mode: Mode;
  profile: Profile;
  model: string;
  cwd: string;
  stdin: string;
  resume?: string;
  maxTurns?: number;
  signal?: AbortSignal;
  /** Called with the child's PID once it starts (tests, MCP clean-up). */
  onSpawn?: (pid: number) => void;
}

export interface EngineStatus {
  engine: string;
  installed: boolean;
  version: string | null;
  loggedIn: boolean | null;
  message: string;
}

export function claudeBin(): string {
  return process.env.FABER_CACHE_CLAUDE_BIN || 'claude';
}

export function currentDepth(): number {
  return Number(process.env[DEPTH_ENV] || 0) || 0;
}

let versionCache: string | null | undefined;

export function claudeVersion(): string | null {
  if (versionCache !== undefined) return versionCache;
  const out = spawnSync(claudeBin(), ['--version'], { encoding: 'utf8' });
  if (out.error || out.status !== 0) {
    versionCache = null;
  } else {
    versionCache = (out.stdout.match(/\d+\.\d+\.\d+/) ?? [out.stdout.trim()])[0] || null;
  }
  return versionCache;
}

export function resetVersionCache(): void {
  versionCache = undefined;
}

export function claudeStatus(): EngineStatus {
  const version = claudeVersion();
  if (!version) {
    return { engine: 'claude', installed: false, version: null, loggedIn: null, message: 'not installed: install Claude Code, then run `claude auth login`' };
  }
  const out = spawnSync(claudeBin(), ['auth', 'status'], { encoding: 'utf8' });
  let loggedIn: boolean | null = null;
  try {
    loggedIn = Boolean((JSON.parse(out.stdout) as { loggedIn?: boolean }).loggedIn);
  } catch {
    loggedIn = out.status === 0 ? null : false;
  }
  return {
    engine: 'claude',
    installed: true,
    version,
    loggedIn,
    message: loggedIn === false ? 'logged out: run `claude auth login`' : loggedIn ? 'ok' : 'login state unknown',
  };
}

function claudeConfigDir(): string {
  return process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
}

/**
 * The latest activity (ms since epoch) of any Claude Code session forked from one of `sessions`
 * in `projectDir`, or null. Every request of such a session reads the base's prefix and so keeps
 * the engine's cache entry alive, though the registry never sees it. A fork's transcript names its
 * ancestors in a `derived-from` record near the top; the file's mtime is its last request.
 */
export function lastForkActivity(projectDir: string, sessions: string[], since = 0): number | null {
  if (sessions.length === 0) return null;
  const dir = path.join(claudeConfigDir(), 'projects', projectDir.replace(/[^a-zA-Z0-9]/g, '-'));
  let names: string[];
  try {
    names = fs.readdirSync(dir).filter((n) => n.endsWith('.jsonl'));
  } catch {
    return null;
  }
  let latest: number | null = null;
  for (const name of names) {
    const file = path.join(dir, name);
    let mtime: number;
    try {
      mtime = fs.statSync(file).mtimeMs;
    } catch {
      continue;
    }
    if (mtime <= since || (latest !== null && mtime <= latest)) continue;
    if (derivedFromAny(file, sessions)) latest = mtime;
  }
  return latest;
}

function derivedFromAny(file: string, sessions: string[]): boolean {
  let head: string;
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const buf = Buffer.alloc(16 * 1024);
      head = buf.toString('utf8', 0, fs.readSync(fd, buf, 0, buf.length, 0));
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false;
  }
  for (const line of head.split('\n')) {
    if (!line.includes('"derived-from"')) continue;
    try {
      const rec = JSON.parse(line) as { type?: string; sessions?: { id?: string }[] };
      if (rec.type !== 'derived-from') continue;
      return (rec.sessions ?? []).some((s) => s.id !== undefined && sessions.includes(s.id));
    } catch {
      continue;
    }
  }
  return false;
}

/** Whether per-machine sections are moved out of the system prompt (FR-01.3, FR-01.6). */
export function excludeDynamicOn(): boolean {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(claudeConfigDir(), 'settings.json'), 'utf8')) as Record<string, unknown>;
    return raw.excludeDynamicSystemPromptSections === true;
  } catch {
    return false;
  }
}

/** A reason the mode cannot run, or null. */
export function modeRefusal(mode: Mode): string | null {
  if (mode === 'default' && !excludeDynamicOn()) {
    return 'default-prompt mode needs `"excludeDynamicSystemPromptSections": true` in the Claude Code user settings (~/.claude/settings.json); without it the folder, date and git status sit in the system prompt and every fork misses the cache';
  }
  return null;
}

export function keyBits(mode: Mode): { settingSources: string; excludeDynamic: boolean; systemPromptSha: string | null } {
  return mode === 'fixed'
    ? { settingSources: '', excludeDynamic: false, systemPromptSha: sha256(FIXED_SYSTEM_PROMPT).slice(0, 16) }
    : { settingSources: 'user,project,local', excludeDynamic: excludeDynamicOn(), systemPromptSha: null };
}

/** Arguments shared by headless runs and the interactive open, so the prefix stays identical. */
export function sessionArgs(mode: Mode, profile: Profile, model: string): string[] {
  const args: string[] = [];
  if (model && model !== 'default') args.push('--model', model);
  if (mode === 'fixed') args.push('--system-prompt', FIXED_SYSTEM_PROMPT, '--setting-sources', '', '--strict-mcp-config');
  if (profile.tools) args.push('--tools', profile.tools.join(','));
  if (profile.permissionMode) args.push('--permission-mode', profile.permissionMode);
  return args;
}

export function headlessArgs(opts: Pick<RunOptions, 'mode' | 'profile' | 'model' | 'resume'>): string[] {
  const args = ['-p', '--output-format', 'stream-json', '--verbose', ...sessionArgs(opts.mode, opts.profile, opts.model)];
  if (opts.resume) args.push('--resume', opts.resume, '--fork-session');
  return args;
}

/** The interactive fork of a warm session (FR-06.1). */
export function openArgs(mode: Mode, profile: Profile, model: string, session: string): string[] {
  return [...sessionArgs(mode, profile, model), '--resume', session, '--fork-session'];
}

function usageOf(u: Record<string, unknown> | undefined): Usage | null {
  if (!u) return null;
  return {
    input: Number(u.input_tokens ?? 0),
    cacheWrite: Number(u.cache_creation_input_tokens ?? 0),
    ...(typeof (u.cache_creation as Record<string, unknown> | undefined)?.ephemeral_1h_input_tokens === 'number'
      ? { cacheWrite1h: Number((u.cache_creation as Record<string, unknown>).ephemeral_1h_input_tokens) }
      : {}),
    cacheRead: Number(u.cache_read_input_tokens ?? 0),
    output: Number(u.output_tokens ?? 0),
  };
}

/** One headless `claude -p` call; the first request's usage comes from the first assistant event. */
export function runClaude(opts: RunOptions): Promise<EngineRun> {
  return new Promise((resolve) => {
    const child = spawn(claudeBin(), headlessArgs(opts), {
      cwd: opts.cwd,
      env: { ...process.env, [DEPTH_ENV]: String(currentDepth() + 1) },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    if (child.pid) opts.onSpawn?.(child.pid);
    let buf = '';
    let stderr = '';
    let first: Usage | null = null;
    const seen = new Set<string>();
    let result: Record<string, unknown> | null = null;
    let turns = 0;
    let stopped = false;
    let stopReason = '';
    const stop = (why: string) => {
      if (stopped) return;
      stopped = true;
      stopReason = why;
      child.kill('SIGTERM');
      setTimeout(() => child.exitCode === null && child.kill('SIGKILL'), 2000).unref();
    };
    const onAbort = () => stop('stopped');
    if (opts.signal?.aborted) onAbort();
    opts.signal?.addEventListener('abort', onAbort, { once: true });

    const onLine = (line: string) => {
      if (!line.trim()) return;
      let ev: Record<string, unknown>;
      try {
        ev = JSON.parse(line) as Record<string, unknown>;
      } catch {
        return;
      }
      if (ev.type === 'assistant') {
        const msg = ev.message as { id?: string; usage?: Record<string, unknown> } | undefined;
        // One API request can stream several assistant events with the same message id.
        const id = msg?.id ?? `turn-${seen.size}`;
        if (!seen.has(id)) {
          seen.add(id);
          if (first === null) first = usageOf(msg?.usage);
        }
        turns = seen.size;
        if (opts.maxTurns && turns > opts.maxTurns) stop(`stopped after ${opts.maxTurns} turns`);
      } else if (ev.type === 'result') {
        result = ev;
      }
    };
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      buf += chunk;
      let i: number;
      while ((i = buf.indexOf('\n')) >= 0) {
        onLine(buf.slice(0, i));
        buf = buf.slice(i + 1);
      }
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (c: string) => (stderr += c));
    child.on('error', (err) => {
      opts.signal?.removeEventListener('abort', onAbort);
      resolve({ reply: '', session: null, first: null, total: null, turns, ok: false, error: `cannot start ${claudeBin()}: ${err.message}`, resumeError: false, stopped: false });
    });
    child.on('close', (code) => {
      opts.signal?.removeEventListener('abort', onAbort);
      onLine(buf);
      const r = result as Record<string, unknown> | null;
      const errors = Array.isArray(r?.errors) ? (r?.errors as unknown[]).map(String).join('; ') : '';
      const isError = stopped || !r || r.is_error === true || code !== 0;
      const message = stopped
        ? stopReason
        : errors || (r?.is_error ? String(r.result ?? '') : '') || stderr.trim() || (r ? '' : `no result from the engine (exit ${code})`);
      resolve({
        reply: r && !r.is_error ? String(r.result ?? '') : '',
        session: r ? String(r.session_id ?? '') || null : null,
        first,
        total: usageOf(r?.usage as Record<string, unknown> | undefined),
        turns,
        costUsd: typeof r?.total_cost_usd === 'number' ? (r.total_cost_usd as number) : null,
        ok: !isError,
        error: isError ? message.slice(0, 2000) : undefined,
        resumeError: /no conversation found/i.test(`${errors} ${stderr}`),
        stopped,
      });
    });
    child.stdin.on('error', () => undefined);
    child.stdin.end(opts.stdin);
  });
}
