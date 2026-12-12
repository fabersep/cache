import { spawn, spawnSync } from 'node:child_process';
import { binCommand } from '../bin.js';
import { BYPASS_MODE, Profile } from '../config.js';
import { Usage } from '../records.js';
import { currentDepth, DEPTH_ENV, EngineRun, EngineStatus, RunOptions } from './claude.js';

export const UNVERIFIED_MESSAGE = 'unverified: no cache saving promised';

export function agyBin(): string {
  return process.env.FABER_CACHE_AGY_BIN || 'agy';
}

let versionCache: string | null | undefined;

export function agyVersion(): string | null {
  if (versionCache !== undefined) return versionCache;
  const out = spawnSync(...binCommand(agyBin(), ['--version']), { encoding: 'utf8' });
  if (out.error || out.status !== 0) {
    versionCache = null;
  } else {
    versionCache = (out.stdout.match(/\d+\.\d+\.\d+/) ?? [out.stdout.trim()])[0] || null;
  }
  return versionCache;
}

export function resetAgyVersionCache(): void {
  versionCache = undefined;
}

export function agyStatus(): EngineStatus {
  const version = agyVersion();
  if (!version) {
    return { engine: 'agy', installed: false, version: null, loggedIn: null, message: 'not installed: install Antigravity CLI (`agy`)' };
  }
  return { engine: 'agy', installed: true, version, loggedIn: null, message: 'ok (prefix mode)' };
}

export function agyKeyBits(): { settingSources: string; excludeDynamic: boolean; systemPromptSha: string | null } {
  return { settingSources: 'agy', excludeDynamic: false, systemPromptSha: null };
}

/** CLI arguments for one headless `agy` run in prefix mode (FR-07.3, FR-10.2). */
export function agyArgs(opts: Pick<RunOptions, 'profile' | 'model'>): string[] {
  const args = ['--input-format', 'stream-json', '--output-format', 'stream-json', '--disable-slash-commands'];
  if (opts.model && opts.model !== 'default') args.push('--model', opts.model);
  if (opts.profile.permissionMode === BYPASS_MODE) {
    args.push('--dangerously-skip-permissions');
  } else if (opts.profile.permissionMode === 'acceptEdits') {
    args.push('--mode', 'accept-edits');
  } else if (opts.profile.permissionMode === 'dontAsk') {
    args.push('--mode', 'plan', '--settings', JSON.stringify({ permissions: { allow: ['read_file(*)'] } }));
  }
  return args;
}

function usageOfAgy(u: Record<string, unknown> | undefined): Usage | null {
  if (!u) return null;
  return {
    input: Number(u.input_tokens ?? 0),
    cacheWrite: 0,
    cacheRead: Number(u.cache_read_tokens ?? 0),
    output: Number(u.output_tokens ?? 0),
  };
}

/** One headless `agy` call; sends the prompt as a stream-json user message on stdin. */
export function runAgy(opts: RunOptions): Promise<EngineRun> {
  return new Promise((resolve) => {
    const child = spawn(...binCommand(agyBin(), agyArgs(opts)), {
      cwd: opts.cwd,
      env: { ...process.env, [DEPTH_ENV]: String(currentDepth() + 1) },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    if (child.pid) opts.onSpawn?.(child.pid);
    let buf = '';
    let stderr = '';
    let first: Usage | null = null;
    const seen = new Set<number>();
    let initSession: string | null = null;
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
      if (ev.event === 'init') {
        if (typeof ev.conversation_id === 'string' && ev.conversation_id) initSession = ev.conversation_id;
      } else if (ev.event === 'step_update') {
        const su = ev.step_update as { step_index?: number; state?: string; step_type?: string; usage?: Record<string, unknown> } | undefined;
        if (su?.step_type === 'agent_response') {
          const idx = typeof su.step_index === 'number' ? su.step_index : seen.size;
          seen.add(idx);
          turns = seen.size;
          if (su.state === 'DONE' && su.usage && first === null) {
            first = usageOfAgy(su.usage);
          }
          if (opts.maxTurns && turns > opts.maxTurns) stop(`stopped after ${opts.maxTurns} turns`);
        }
      } else if (ev.event === 'result') {
        const r = ev.result as Record<string, unknown> | undefined;
        if (r && typeof r === 'object') result = r;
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
      resolve({ reply: '', session: null, first: null, total: null, turns, ok: false, error: `cannot start ${agyBin()}: ${err.message}`, resumeError: false, stopped: false });
    });
    child.on('close', (code) => {
      opts.signal?.removeEventListener('abort', onAbort);
      onLine(buf);
      const r = result;
      const status = typeof r?.status === 'string' ? r.status : '';
      const isError = stopped || !r || (status !== '' && status !== 'SUCCESS') || code !== 0;
      const total = usageOfAgy(r?.usage as Record<string, unknown> | undefined);
      const numTurns = Number(r?.num_turns ?? turns) || turns;
      if (first === null && total !== null && numTurns <= 1) first = total;
      const errText =
        typeof r?.error === 'string'
          ? r.error
          : typeof r?.message === 'string'
            ? r.message
            : status && status !== 'SUCCESS'
              ? `agy status ${status}`
              : '';
      const message = stopped
        ? stopReason
        : errText || stderr.trim() || (r ? '' : `no result from the engine (exit ${code})`);
      resolve({
        reply: r && !isError ? String(r.response ?? '') : '',
        session: (typeof r?.conversation_id === 'string' && r.conversation_id) || initSession,
        first,
        total,
        turns: numTurns,
        ok: !isError,
        error: isError ? message.slice(0, 2000) : undefined,
        resumeError: false,
        stopped,
      });
    });
    child.stdin.on('error', () => undefined);
    const payload = JSON.stringify({ event: 'user', message: { content: opts.stdin } }) + '\n';
    child.stdin.end(payload);
  });
}

export type AgyProfile = Profile;
