import { spawn, spawnSync } from 'node:child_process';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Config } from './config.js';
import { DEPTH_ENV } from './engines/claude.js';
import { getPackageVersion } from './version.js';

export const PACKAGE_NAME = '@fabersep/cache';
export const PLUGIN_ID = 'faber-cache-desktop@fabersep-cache';
export const MARKETPLACE_NAME = 'fabersep-cache';
export const DEFAULT_NPM_REGISTRY = 'https://registry.npmjs.org';
export const UPDATE_CHECK_FILE = 'update-check.json';
export const NO_UPDATE_CHECK_ENV = 'FABER_CACHE_NO_UPDATE_CHECK';
export const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
export const BACKGROUND_CHECK_TIMEOUT_MS = 2_000;
export const MANUAL_CHECK_TIMEOUT_MS = 10_000;
export const COMMAND_TIMEOUT_MS = 120_000;

export const NEW_DESKTOP_SESSION_LINE =
  'Open a new desktop session for the new plugin; a running base keeps the old one until you start a new base.';

/** FR-05.1: commands meant for a person that may print the one-line terminal update notice. */
export const TERMINAL_NOTICE_COMMANDS = new Set([
  'init',
  'status',
  'warm',
  'run',
  'keep-warm',
  'stats',
  'doctor',
  'report',
  'context',
  'model',
]);

/** FR-04.3: commands allowed to start the detached daily background version check. */
export const DAILY_CHECK_COMMANDS = new Set([
  ...TERMINAL_NOTICE_COMMANDS,
  'open',
  'desktop-base',
]);

export interface UpdateCheckState {
  latest: string | null;
  checkedAt: string;
  lastNotifiedVersion?: string | null;
  lastNotifiedAt?: string | null;
  cliVersion?: string;
}

export interface RegistryResult {
  ok: boolean;
  version: string | null;
  error: string | null;
}

export interface PluginDetection {
  claudeFound: boolean;
  installed: string | null;
}

export interface InstallDetection {
  kind: 'npm-global' | 'pnpm' | 'yarn' | 'volta' | 'npx' | 'npm-unwritable' | 'unknown';
  command: string;
  message?: string;
  globalRoot?: string;
}

export interface CommandRunResult {
  status: number | null;
  stdout: string;
  stderr: string;
  error?: Error;
}

export type CommandRunner = (
  cmd: string,
  args: string[],
  opts: { inheritOutput?: boolean; timeoutMs?: number },
) => CommandRunResult;

export interface UpdateCommandDeps {
  runningVersion?: string;
  home?: string;
  env?: NodeJS.ProcessEnv;
  now?: () => number;
  fetchLatest?: (opts: { timeoutMs: number; registryUrl: string }) => Promise<RegistryResult>;
  detectInstall?: () => InstallDetection;
  detectPlugin?: () => PluginDetection;
  runCommand?: CommandRunner;
  stdout?: (line: string) => void;
  stderr?: (line: string) => void;
}

export interface CheckJsonOutput {
  running: string;
  latest: string | null;
  updateAvailable: boolean;
  plugin: { installed: string; updateAvailable: boolean } | null;
  error: string | null;
}

const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
}

export function parseSemver(value: unknown): ParsedSemver | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  const m = SEMVER_RE.exec(trimmed);
  if (!m) return null;
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    prerelease: m[4] ? m[4].split('.') : [],
  };
}

export function isValidVersion(value: unknown): value is string {
  return parseSemver(value) !== null;
}

/** Compare two semver strings: > 0 if a > b, < 0 if a < b, 0 if equal. */
export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return 0;
  if (pa.major !== pb.major) return pa.major - pb.major;
  if (pa.minor !== pb.minor) return pa.minor - pb.minor;
  if (pa.patch !== pb.patch) return pa.patch - pb.patch;
  const aPre = pa.prerelease;
  const bPre = pb.prerelease;
  if (aPre.length === 0 && bPre.length === 0) return 0;
  if (aPre.length === 0) return 1;
  if (bPre.length === 0) return -1;
  const len = Math.max(aPre.length, bPre.length);
  for (let i = 0; i < len; i++) {
    const ai = aPre[i];
    const bi = bPre[i];
    if (ai === undefined) return -1;
    if (bi === undefined) return 1;
    if (ai === bi) continue;
    const aNum = /^\d+$/.test(ai);
    const bNum = /^\d+$/.test(bi);
    if (aNum && bNum) return Number(ai) - Number(bi);
    if (aNum) return -1;
    if (bNum) return 1;
    return ai < bi ? -1 : 1;
  }
  return 0;
}

export function isNewerVersion(candidate: string, current: string): boolean {
  if (!isValidVersion(candidate) || !isValidVersion(current)) return false;
  return compareSemver(candidate, current) > 0;
}

export function updateCheckPath(home: string): string {
  return path.join(home, UPDATE_CHECK_FILE);
}

/** FR-04.4: missing, unreadable or invalid stored state is treated as "never checked". */
export function readUpdateCheckState(home: string): UpdateCheckState | null {
  try {
    const raw = fs.readFileSync(updateCheckPath(home), 'utf8');
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const rec = parsed as Record<string, unknown>;
    if (typeof rec.checkedAt !== 'string' || Number.isNaN(Date.parse(rec.checkedAt))) return null;
    if (rec.latest !== null && !isValidVersion(rec.latest)) return null;
    const state: UpdateCheckState = {
      latest: rec.latest === null ? null : (rec.latest as string).trim(),
      checkedAt: rec.checkedAt,
    };
    if (rec.lastNotifiedVersion === null || isValidVersion(rec.lastNotifiedVersion)) {
      state.lastNotifiedVersion = rec.lastNotifiedVersion === null ? null : (rec.lastNotifiedVersion as string).trim();
    }
    if (typeof rec.lastNotifiedAt === 'string' && !Number.isNaN(Date.parse(rec.lastNotifiedAt))) {
      state.lastNotifiedAt = rec.lastNotifiedAt;
    }
    if (isValidVersion(rec.cliVersion)) {
      state.cliVersion = rec.cliVersion.trim();
    }
    return state;
  } catch {
    return null;
  }
}

/** Atomic whole-file write so concurrent readers never see a partial file (§6). */
export function writeUpdateCheckState(home: string, state: UpdateCheckState): void {
  fs.mkdirSync(home, { recursive: true });
  const file = updateCheckPath(home);
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, file);
}

export function isEnvOptedOut(env: NodeJS.ProcessEnv = process.env): boolean {
  return env[NO_UPDATE_CHECK_ENV] === '1';
}

export function isConfigOptedOut(config: Pick<Config, 'updateCheck'>): boolean {
  return config.updateCheck === false;
}

export function isDailyCheckDisabled(config: Pick<Config, 'updateCheck'>, env: NodeJS.ProcessEnv = process.env): boolean {
  return isEnvOptedOut(env) || isConfigOptedOut(config);
}

export function isCiEnv(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.CI);
}

export function isChildProcess(env: NodeJS.ProcessEnv = process.env): boolean {
  const depth = Number(env[DEPTH_ENV] ?? '0');
  return Number.isFinite(depth) && depth >= 1;
}

export function registryLatestUrl(env: NodeJS.ProcessEnv = process.env): string {
  const base = (env.npm_config_registry || DEFAULT_NPM_REGISTRY).trim().replace(/\/+$/, '');
  return `${base}/@fabersep%2Fcache/latest`;
}

/** Single anonymous read of the public npm registry entry (NG-03, ERR-03). */
export async function fetchLatestVersion(opts: {
  timeoutMs?: number;
  registryUrl?: string;
} = {}): Promise<RegistryResult> {
  const timeoutMs = opts.timeoutMs ?? MANUAL_CHECK_TIMEOUT_MS;
  const url = opts.registryUrl ?? registryLatestUrl();
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      return { ok: false, version: null, error: `Could not reach the npm registry (HTTP ${res.status}).` };
    }
    const body: unknown = await res.json();
    const version =
      body && typeof body === 'object' && !Array.isArray(body)
        ? (body as Record<string, unknown>).version
        : undefined;
    if (!isValidVersion(version)) {
      return { ok: false, version: null, error: 'The npm registry returned an invalid version.' };
    }
    return { ok: true, version: version.trim(), error: null };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const oneLine = msg.replace(/\s+/g, ' ').trim();
    return {
      ok: false,
      version: null,
      error: oneLine ? `Could not reach the npm registry: ${oneLine}` : 'Could not reach the npm registry.',
    };
  }
}

export function shouldStartDailyCheck(
  home: string,
  config: Pick<Config, 'updateCheck'>,
  opts: { cmd: string; json?: boolean; env?: NodeJS.ProcessEnv; nowMs?: number },
): boolean {
  const env = opts.env ?? process.env;
  if (!DAILY_CHECK_COMMANDS.has(opts.cmd)) return false;
  if (opts.json) return false;
  if (isCiEnv(env)) return false;
  if (isChildProcess(env)) return false;
  if (isDailyCheckDisabled(config, env)) return false;
  const nowMs = opts.nowMs ?? Date.now();
  const state = readUpdateCheckState(home);
  if (state) {
    const checkedMs = Date.parse(state.checkedAt);
    if (!Number.isNaN(checkedMs) && nowMs - checkedMs < CHECK_INTERVAL_MS) return false;
  }
  return true;
}

/**
 * FR-04.1 / FR-04.2: launch a detached background child to check the registry with a 2 s timeout.
 * Never waits, prints nothing, opens no window on Windows, and drops any error silently.
 */
export function maybeStartDailyCheck(
  home: string,
  config: Pick<Config, 'updateCheck'>,
  opts: { cmd: string; json?: boolean; env?: NodeJS.ProcessEnv; nowMs?: number; cliPath?: string },
): boolean {
  const env = opts.env ?? process.env;
  if (!shouldStartDailyCheck(home, config, opts)) return false;
  try {
    const cliScript = opts.cliPath ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'cli.js');
    const depth = Number(env[DEPTH_ENV] ?? '0');
    const nextDepth = Number.isFinite(depth) ? depth + 1 : 1;
    const child = spawn(process.execPath, [cliScript, '_update-check-bg'], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      env: {
        ...env,
        FABER_CACHE_HOME: home,
        [DEPTH_ENV]: String(nextDepth),
      },
    });
    child.unref();
    return true;
  } catch {
    return false;
  }
}

/** Executed inside the detached `_update-check-bg` worker (FR-04.1, FR-04.2). */
export async function runBackgroundUpdateCheck(
  home: string,
  opts: {
    env?: NodeJS.ProcessEnv;
    nowMs?: number;
    runningVersion?: string;
    fetchLatest?: (o: { timeoutMs: number; registryUrl: string }) => Promise<RegistryResult>;
  } = {},
): Promise<void> {
  const env = opts.env ?? process.env;
  const nowMs = opts.nowMs ?? Date.now();
  const runningVersion = opts.runningVersion ?? getPackageVersion();
  const fetcher = opts.fetchLatest ?? fetchLatestVersion;
  const prev = readUpdateCheckState(home);
  const res = await fetcher({
    timeoutMs: BACKGROUND_CHECK_TIMEOUT_MS,
    registryUrl: registryLatestUrl(env),
  });
  const next: UpdateCheckState = {
    latest: res.ok ? res.version : null,
    checkedAt: new Date(nowMs).toISOString(),
    cliVersion: runningVersion,
  };
  if (prev?.lastNotifiedVersion) next.lastNotifiedVersion = prev.lastNotifiedVersion;
  if (prev?.lastNotifiedAt) next.lastNotifiedAt = prev.lastNotifiedAt;
  try {
    writeUpdateCheckState(home, next);
  } catch {
    // FR-04.2: any error of the background check is dropped silently.
  }
}

/**
 * FR-05.1–05.3: print at most one stderr notice line per 24h for the same newest version,
 * only on human terminal commands when stderr is a TTY and not opted out.
 */
export function maybePrintTerminalNotice(
  home: string,
  config: Pick<Config, 'updateCheck'>,
  opts: {
    cmd: string;
    json?: boolean;
    stderrIsTTY?: boolean;
    env?: NodeJS.ProcessEnv;
    nowMs?: number;
    runningVersion?: string;
    stderr?: (line: string) => void;
  },
): boolean {
  const env = opts.env ?? process.env;
  if (!TERMINAL_NOTICE_COMMANDS.has(opts.cmd)) return false;
  if (opts.json) return false;
  const isTTY = opts.stderrIsTTY ?? Boolean(process.stderr.isTTY);
  if (!isTTY) return false;
  if (isCiEnv(env)) return false;
  if (isChildProcess(env)) return false;
  if (isDailyCheckDisabled(config, env)) return false;

  const state = readUpdateCheckState(home);
  if (!state?.latest) return false;
  const running = opts.runningVersion ?? getPackageVersion();
  if (!isNewerVersion(state.latest, running)) return false;

  const nowMs = opts.nowMs ?? Date.now();
  if (state.lastNotifiedVersion === state.latest && state.lastNotifiedAt) {
    const notifiedMs = Date.parse(state.lastNotifiedAt);
    if (!Number.isNaN(notifiedMs) && nowMs - notifiedMs < CHECK_INTERVAL_MS) return false;
  }

  const writeStderr = opts.stderr ?? ((line: string) => console.error(line));
  writeStderr(`faber-cache ${state.latest} is available (you have ${running}): run faber-cache update`);

  try {
    writeUpdateCheckState(home, {
      ...state,
      lastNotifiedVersion: state.latest,
      lastNotifiedAt: new Date(nowMs).toISOString(),
    });
  } catch {
    // Never fail the command when persisting the notice timestamp.
  }
  return true;
}

/**
 * FR-07.3: shared update text for `desktop-base` stderr note and the desktop status band.
 * Package update wins when both apply (AC-57). Returns null when opted out or nothing is due.
 */
export function desktopUpdateLine(
  home: string,
  config: Pick<Config, 'updateCheck'>,
  opts: {
    env?: NodeJS.ProcessEnv;
    runningVersion?: string;
    pluginVersion?: string | null;
  } = {},
): string | null {
  const env = opts.env ?? process.env;
  if (isDailyCheckDisabled(config, env)) return null;
  const running = opts.runningVersion ?? getPackageVersion();
  const state = readUpdateCheckState(home);
  if (state?.latest && isNewerVersion(state.latest, running)) {
    return `faber-cache ${state.latest} available: run faber-cache update`;
  }
  if (opts.pluginVersion && isNewerVersion(running, opts.pluginVersion)) {
    return `plugin ${opts.pluginVersion} is older than faber-cache ${running}: run faber-cache update`;
  }
  return null;
}

/** FR-07.4 / FR-07.5: short segment for `faber-cache statusline` from stored state only. */
export function statusLineUpdateSegment(
  home: string,
  config: Pick<Config, 'updateCheck'>,
  opts: { env?: NodeJS.ProcessEnv; runningVersion?: string } = {},
): string | null {
  const env = opts.env ?? process.env;
  if (isDailyCheckDisabled(config, env)) return null;
  const state = readUpdateCheckState(home);
  if (!state?.latest) return null;
  const running = opts.runningVersion ?? getPackageVersion();
  if (!isNewerVersion(state.latest, running)) return null;
  return `update ${state.latest}`;
}

export function defaultCommandRunner(
  cmd: string,
  args: string[],
  opts: { inheritOutput?: boolean; timeoutMs?: number },
): CommandRunResult {
  // Windows needs the platform shell so npm.cmd / claude.cmd launchers work (feature 13 §6).
  // All callers pass fixed literal argument arrays.
  const useShell = process.platform === 'win32';
  const res = spawnSync(cmd, args, {
    encoding: 'utf8',
    shell: useShell,
    stdio: opts.inheritOutput ? 'inherit' : ['ignore', 'pipe', 'pipe'],
    timeout: opts.timeoutMs ?? COMMAND_TIMEOUT_MS,
    windowsHide: !opts.inheritOutput,
  });
  return {
    status: res.status,
    stdout: typeof res.stdout === 'string' ? res.stdout : '',
    stderr: typeof res.stderr === 'string' ? res.stderr : '',
    error: res.error,
  };
}

function safeRealpath(p: string): string {
  try {
    return fs.realpathSync(p);
  } catch {
    return path.resolve(p);
  }
}

function isWritableDir(dir: string): boolean {
  try {
    fs.accessSync(dir, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * FR-01.3: identify how the running `faber-cache` copy was installed and whether npm's global
 * folder is writable.
 */
export function detectInstallation(opts: {
  packageRoot?: string;
  argv1?: string;
  env?: NodeJS.ProcessEnv;
  npmGlobalRoot?: string | null;
  isWritable?: (dir: string) => boolean;
  runCommand?: CommandRunner;
} = {}): InstallDetection {
  const env = opts.env ?? process.env;
  const here = path.dirname(fileURLToPath(import.meta.url));
  const pkgRoot = safeRealpath(opts.packageRoot ?? path.resolve(here, '../..'));
  const scriptPath = opts.argv1 ? safeRealpath(opts.argv1) : '';
  const combined = `${pkgRoot}\n${scriptPath}`.replace(/\\/g, '/').toLowerCase();

  if (combined.includes('/_npx/') || env.npm_command === 'exec') {
    return {
      kind: 'npx',
      command: `npx ${PACKAGE_NAME}@latest`,
      message: `This copy was started through npx. npx ${PACKAGE_NAME}@latest always runs the newest version; there is nothing to install.`,
    };
  }
  const pnpmHome = (env.PNPM_HOME || '').replace(/\\/g, '/').toLowerCase();
  if (
    combined.includes('/.pnpm/') ||
    combined.includes('/pnpm/') ||
    combined.includes('/pnpm-global/') ||
    (pnpmHome && combined.includes(pnpmHome))
  ) {
    return {
      kind: 'pnpm',
      command: `pnpm add -g ${PACKAGE_NAME}@latest`,
      message: `Installed with pnpm. Run: pnpm add -g ${PACKAGE_NAME}@latest`,
    };
  }
  if (combined.includes('/yarn/global/') || combined.includes('/yarn/data/global/')) {
    return {
      kind: 'yarn',
      command: `yarn global add ${PACKAGE_NAME}@latest`,
      message: `Installed with yarn. Run: yarn global add ${PACKAGE_NAME}@latest`,
    };
  }
  if (combined.includes('/.volta/') || combined.includes('/volta/')) {
    return {
      kind: 'volta',
      command: `volta install ${PACKAGE_NAME}@latest`,
      message: `Installed with Volta. Run: volta install ${PACKAGE_NAME}@latest`,
    };
  }

  let globalRoot = opts.npmGlobalRoot;
  if (globalRoot === undefined) {
    const runner = opts.runCommand ?? defaultCommandRunner;
    const res = runner('npm', ['root', '-g'], { timeoutMs: 10_000 });
    globalRoot = res.status === 0 && res.stdout.trim() ? res.stdout.trim() : null;
  }

  if (globalRoot) {
    const resolvedGlobalRoot = safeRealpath(globalRoot);
    const expectedPkg = safeRealpath(path.join(resolvedGlobalRoot, '@fabersep', 'cache'));
    const normalizedRoot = resolvedGlobalRoot.replace(/\\/g, '/').toLowerCase();
    const normalizedPkg = pkgRoot.replace(/\\/g, '/').toLowerCase();
    const normalizedExpected = expectedPkg.replace(/\\/g, '/').toLowerCase();
    if (normalizedPkg === normalizedExpected || normalizedPkg.startsWith(`${normalizedRoot}/`)) {
      const checkWrite = opts.isWritable ?? isWritableDir;
      if (!checkWrite(resolvedGlobalRoot)) {
        return {
          kind: 'npm-unwritable',
          command: `npm install -g ${PACKAGE_NAME}@latest`,
          message: `The npm global folder needs write access (${resolvedGlobalRoot}). Run: npm install -g ${PACKAGE_NAME}@latest`,
        };
      }
      return {
        kind: 'npm-global',
        command: `npm install -g ${PACKAGE_NAME}@latest`,
        globalRoot: resolvedGlobalRoot,
      };
    }
  }

  return {
    kind: 'unknown',
    command: `npm install -g ${PACKAGE_NAME}@latest`,
    message: `Could not confirm an npm global install (local checkout or unknown installer). Run: npm install -g ${PACKAGE_NAME}@latest (note: this may not match how this copy was installed).`,
  };
}

/** Parse installed version of `faber-cache-desktop@fabersep-cache` from `claude plugin list --json`. */
export function parseClaudePluginListJson(raw: string): string | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      if (rec.id === PLUGIN_ID && isValidVersion(rec.version)) {
        return rec.version.trim();
      }
    }
    return null;
  } catch {
    return null;
  }
}

/** OQ-02: detect `claude` availability and installed `faber-cache-desktop@fabersep-cache` version. */
export function detectInstalledPlugin(opts: {
  claudeBin?: string;
  runCommand?: CommandRunner;
} = {}): PluginDetection {
  const runner = opts.runCommand ?? defaultCommandRunner;
  const bin = opts.claudeBin ?? process.env.FABER_CACHE_CLAUDE_BIN ?? 'claude';
  const res = runner(bin, ['plugin', 'list', '--json'], { timeoutMs: 10_000 });
  if (res.error) {
    const code = (res.error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') return { claudeFound: false, installed: null };
  }
  if (res.status === 127 || (res.status !== 0 && /not recognized|command not found|ENOENT/i.test(res.stderr))) {
    return { claudeFound: false, installed: null };
  }
  if (res.status !== 0) {
    return { claudeFound: true, installed: null };
  }
  return { claudeFound: true, installed: parseClaudePluginListJson(res.stdout) };
}

/** FR-01, FR-02, FR-03: `faber-cache update` and `faber-cache update --check [--json]`. */
export async function runUpdateCommand(
  opts: { check?: boolean; json?: boolean },
  deps: UpdateCommandDeps = {},
): Promise<number> {
  const env = deps.env ?? process.env;
  const running = deps.runningVersion ?? getPackageVersion();
  const now = deps.now ?? (() => Date.now());
  const out = deps.stdout ?? ((line: string) => console.log(line));
  const errOut = deps.stderr ?? ((line: string) => console.error(line));
  const fetcher = deps.fetchLatest ?? fetchLatestVersion;
  const runner = deps.runCommand ?? defaultCommandRunner;

  const reg = await fetcher({
    timeoutMs: MANUAL_CHECK_TIMEOUT_MS,
    registryUrl: registryLatestUrl(env),
  });

  if (!reg.ok || !reg.version) {
    const msg = reg.error ?? 'Could not reach the npm registry.';
    if (opts.check && opts.json) {
      const payload: CheckJsonOutput = {
        running,
        latest: null,
        updateAvailable: false,
        plugin: null,
        error: msg,
      };
      out(JSON.stringify(payload));
    } else {
      errOut(msg);
    }
    return 2;
  }

  const latest = reg.version;
  const plugin = deps.detectPlugin ? deps.detectPlugin() : detectInstalledPlugin({ runCommand: runner });
  const pkgUpdateAvailable = isNewerVersion(latest, running);
  const pluginInfo =
    plugin.claudeFound && plugin.installed
      ? { installed: plugin.installed, updateAvailable: isNewerVersion(latest, plugin.installed) }
      : null;

  if (opts.check) {
    if (opts.json) {
      const payload: CheckJsonOutput = {
        running,
        latest,
        updateAvailable: pkgUpdateAvailable,
        plugin: pluginInfo,
        error: null,
      };
      out(JSON.stringify(payload));
    } else {
      out(`faber-cache: ${running} (latest ${latest})`);
      if (pluginInfo) {
        out(`plugin: ${pluginInfo.installed} (latest ${latest})`);
      } else if (!plugin.claudeFound) {
        out('plugin: claude not found');
      } else {
        out('plugin: not installed');
      }
    }
    return pkgUpdateAvailable || Boolean(pluginInfo?.updateAvailable) ? 1 : 0;
  }

  // Package update step (FR-01)
  if (pkgUpdateAvailable) {
    const install = deps.detectInstall ? deps.detectInstall() : detectInstallation({ env, runCommand: runner });
    if (install.kind !== 'npm-global') {
      errOut(install.message ?? `Run: ${install.command}`);
      return 1;
    }
    const installRes = runner('npm', ['install', '-g', `${PACKAGE_NAME}@latest`], {
      inheritOutput: true,
      timeoutMs: COMMAND_TIMEOUT_MS,
    });
    if (installRes.error || installRes.status !== 0) {
      const reason =
        installRes.error?.message ||
        installRes.stderr.trim() ||
        `npm install exited with status ${installRes.status ?? 'unknown'}`;
      errOut(`npm install failed: ${reason}`);
      errOut(`Run by hand: npm install -g ${PACKAGE_NAME}@latest`);
      return 1;
    }
    out(`faber-cache ${running} \u2192 ${latest}`);
  } else {
    out(`faber-cache ${running} is up to date`);
  }

  // Record fresh check result so notices reflect the current state.
  if (deps.home) {
    try {
      const prev = readUpdateCheckState(deps.home);
      writeUpdateCheckState(deps.home, {
        latest,
        checkedAt: new Date(now()).toISOString(),
        cliVersion: pkgUpdateAvailable ? latest : running,
        ...(prev?.lastNotifiedVersion ? { lastNotifiedVersion: prev.lastNotifiedVersion } : {}),
        ...(prev?.lastNotifiedAt ? { lastNotifiedAt: prev.lastNotifiedAt } : {}),
      });
    } catch {
      // Best-effort cache refresh; never fails an otherwise successful update.
    }
  }

  // Desktop plugin step (FR-02)
  if (!plugin.claudeFound) {
    out('plugin steps skipped: claude was not found');
    return 0;
  }
  if (!plugin.installed) {
    out('plugin steps skipped: faber-cache-desktop is not installed');
    return 0;
  }
  if (!isNewerVersion(latest, plugin.installed)) {
    out(`plugin ${plugin.installed} is up to date`);
    return 0;
  }

  const claudeBin = env.FABER_CACHE_CLAUDE_BIN || 'claude';
  const mktRes = runner(claudeBin, ['plugin', 'marketplace', 'update', MARKETPLACE_NAME], {
    inheritOutput: true,
    timeoutMs: COMMAND_TIMEOUT_MS,
  });
  if (mktRes.error || mktRes.status !== 0) {
    const reason =
      mktRes.error?.message ||
      mktRes.stderr.trim() ||
      `marketplace update exited with status ${mktRes.status ?? 'unknown'}`;
    errOut(`plugin marketplace update failed: ${reason}`);
    errOut(`Run by hand:\n  claude plugin marketplace update ${MARKETPLACE_NAME}\n  claude plugin update ${PLUGIN_ID}`);
    return 1;
  }

  const updRes = runner(claudeBin, ['plugin', 'update', PLUGIN_ID], {
    inheritOutput: true,
    timeoutMs: COMMAND_TIMEOUT_MS,
  });
  if (updRes.error || updRes.status !== 0) {
    const reason =
      updRes.error?.message ||
      updRes.stderr.trim() ||
      `plugin update exited with status ${updRes.status ?? 'unknown'}`;
    errOut(`plugin update failed: ${reason}`);
    errOut(`Run by hand:\n  claude plugin marketplace update ${MARKETPLACE_NAME}\n  claude plugin update ${PLUGIN_ID}`);
    return 1;
  }

  out(`plugin ${plugin.installed} \u2192 ${latest}`);
  out(NEW_DESKTOP_SESSION_LINE);
  return 0;
}
