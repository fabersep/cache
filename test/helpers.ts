// First: the test clock's time zone (see noon-clock.ts).
import './noon-clock.js';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Config, DEFAULTS } from '../src/config.js';
import { Context, defaultContext } from '../src/core.js';
import { resetAgyVersionCache } from '../src/engines/agy.js';
import { resetVersionCache } from '../src/engines/claude.js';
import { readRecords, RunRecord } from '../src/records.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const CLI = path.resolve(here, '../src/cli.js');
const FAKE = path.resolve(here, 'fake-claude.js');
const FAKE_AGY = path.resolve(here, 'fake-agy.js');

export interface Env {
  root: string;
  home: string;
  project: string;
  fakeDir: string;
  bin: string;
  agyBin: string;
  ctx: (over?: Partial<Context>) => Context;
  calls: () => Array<{ args: string[]; cwd: string; depth: string | null; stdin: string; pid: number; at: number }>;
  agyCalls: () => Array<{ args: string[]; cwd: string; depth: string | null; content: string; pid: number }>;
  records: () => RunRecord[];
  writeConfig: (c: Partial<Config>) => void;
  env: Record<string, string>;
  cli: (args: string[], extra?: Record<string, string>, input?: string, cwd?: string) => { code: number; stdout: string; stderr: string };
}

const FAKE_KEYS = [
  'FORCE_PROMPT_CACHING_5M',
  'CLAUDE_CODE_PROMPT_CACHE_TTL',
  'FAKE_VERSION',
  'FAKE_LOGGED_OUT',
  'FAKE_DELAY_MS',
  'FAKE_FAIL_WARMUPS',
  'FAKE_BASE_GAP',
  'FAKE_TURNS',
  'FAKE_FIRST_READ',
  'FAKE_FIRST_WRITE',
  'FAKE_SHORT_WRITE',
  'FAKE_AGY_VERSION',
  'FAKE_AGY_CACHE_RATIO',
  'FAKE_AGY_TURNS',
  'FAKE_AGY_ERROR',
  'FAKE_AGY_DELAY_MS',
  'FABER_CACHE_MEASURED',
  'FABER_CACHE_DEPTH',
  'FAKE_CTX_COST',
  'FAKE_CTX_CONNECTING',
  'FAKE_OPEN_TELEMETRY',
  'FABER_CACHE_CONTEXT_TIMEOUT_SEC',
];

/** A temp home, a fake engine on a wrapper script, and a small project with a packet. */
export function setup(opts: { excludeDynamic?: boolean; git?: boolean; agy?: boolean } = {}): Env {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'faber-cache-test-'));
  const home = path.join(root, 'cache-home');
  const project = path.join(root, 'project');
  const fakeDir = path.join(root, 'fake');
  const claudeDir = path.join(root, 'claude-config');
  fs.mkdirSync(path.join(project, 'docs'), { recursive: true });
  fs.mkdirSync(fakeDir, { recursive: true });
  fs.mkdirSync(claudeDir, { recursive: true });
  fs.writeFileSync(path.join(project, 'AGENTS.md'), `# AGENTS\n\n${'Project rule line.\n'.repeat(200)}`);
  fs.writeFileSync(path.join(project, 'docs', 'master-prd.md'), `# PRD\n\n${'Product line.\n'.repeat(400)}`);
  fs.writeFileSync(path.join(claudeDir, 'settings.json'), JSON.stringify({ excludeDynamicSystemPromptSections: opts.excludeDynamic ?? true }));
  // Windows cannot run a shebang script: there the fake engines run as .js files through Node (src/bin.ts).
  const win = process.platform === 'win32';
  const bin = win ? FAKE : path.join(root, 'claude');
  if (!win) {
    fs.writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${FAKE}" "$@"\n`);
    fs.chmodSync(bin, 0o755);
  }
  const agyBinPath = win ? FAKE_AGY : path.join(root, 'agy');
  if (opts.agy && !win) {
    fs.writeFileSync(agyBinPath, `#!/bin/sh\nexec "${process.execPath}" "${FAKE_AGY}" "$@"\n`);
    fs.chmodSync(agyBinPath, 0o755);
  }
  if (opts.git) {
    spawnSync('git', ['init', '-q'], { cwd: project });
    spawnSync('git', ['add', '-A'], { cwd: project });
    spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-qm', 'init'], { cwd: project });
  }
  const env: Record<string, string> = {
    HOME: root,
    FABER_CACHE_HOME: home,
    FABER_CACHE_CLAUDE_BIN: bin,
    FABER_CACHE_AGY_BIN: opts.agy ? agyBinPath : path.join(root, 'no-agy'),
    USERPROFILE: root,
    FABER_CACHE_CODEX_BIN: path.join(root, 'no-codex'),
    CLAUDE_CONFIG_DIR: claudeDir,
    FABER_CACHE_CLAUDE_MANAGED: path.join(root, 'managed-settings.json'),
    FAKE_DIR: fakeDir,
    FABER_CACHE_NO_DETACH: '1',
    FABER_CACHE_NO_UPDATE_CHECK: '1',
  };
  for (const k of FAKE_KEYS) delete process.env[k];
  // A test run inside the desktop app must not look like a desktop session (feature 09 R-02).
  delete process.env.CLAUDE_CODE_DESKTOP_APP_VERSION;
  Object.assign(process.env, env);
  resetVersionCache();
  resetAgyVersionCache();
  const writeConfig = (c: Partial<Config>) => {
    fs.mkdirSync(home, { recursive: true });
    fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ ...c }));
  };
  writeConfig({ projects: { [project]: { packet: ['AGENTS.md', 'docs/master-prd.md'] } } });
  return {
    root,
    home,
    project,
    fakeDir,
    bin,
    agyBin: agyBinPath,
    env,
    writeConfig,
    ctx: (over = {}) => defaultContext({ home, log: () => undefined, ...over }),
    calls: () => {
      try {
        return fs.readFileSync(path.join(fakeDir, 'calls.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
      } catch {
        return [];
      }
    },
    agyCalls: () => {
      try {
        return fs.readFileSync(path.join(fakeDir, 'agy-calls.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
      } catch {
        return [];
      }
    },
    records: () => readRecords(home),
    cli: (args, extra = {}, input = '', cwd) => {
      const r = spawnSync(process.execPath, [CLI, ...args], { env: { ...process.env, ...env, ...extra }, encoding: 'utf8', input, cwd });
      return { code: r.status ?? -1, stdout: r.stdout, stderr: r.stderr };
    },
  };
}

export function withConfig(e: Env, over: Partial<Config>): Context {
  return e.ctx({ config: { ...DEFAULTS, ...over, limits: { ...DEFAULTS.limits, ...(over.limits ?? {}) }, projects: { [e.project]: { packet: ['AGENTS.md', 'docs/master-prd.md'] }, ...(over.projects ?? {}) } } });
}

export function engineCalls(e: Env): number {
  return e.calls().filter((c) => c.args[0] === '-p').length;
}

export function measuredFile(e: Env, data: unknown): string {
  const file = path.join(e.root, 'measured.json');
  fs.writeFileSync(file, JSON.stringify(data));
  return file;
}
