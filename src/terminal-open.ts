/**
 * `faber-cache open` on the terminal base route (feature 11 FR-01, FR-03): decide, print one line,
 * ask when asked to, build under the key's lock, fork, and start or update the key's watcher.
 */
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { binCommand } from './bin.js';
import { Config } from './config.js';
import { claudeBin, EngineRun, RunOptions } from './engines/claude.js';
import { cleanupHandoffs } from './handoff.js';
import { acquire, unlock } from './lock.js';
import { Packet } from './packet.js';
import { Usage } from './records.js';
import {
  applyKeepWarm,
  buildTerminalBase,
  claudeSessionExists,
  decideOpen,
  forkArgs,
  KeepWarmChoice,
  openLine,
  OpenDecision,
  parseKeepWarm,
  prepareTerminal,
  recordForkFirstRequest,
  sharedArgs,
  spawnTerminalWatcher,
  TERMINAL_BUILD_MESSAGE,
  terminalRecord,
  terminalSettings,
  TerminalBase,
  TerminalError,
  TerminalPrepared,
  TerminalStore,
  NEW_BASE_PLACEHOLDER,
} from './terminal-base.js';
import { terminalLockFile } from './terminal-watcher.js';
import { developerExportsTelemetry, startTelemetryReceiver, TelemetryReceiver } from './telemetry.js';

export interface OpenTerminalRequest {
  project: string;
  model?: string;
  profile?: string;
  route?: string;
  engine?: string;
  /** The MCP path: the read-only profile on the build and the fork (FR-01.10). */
  forceReadOnly?: boolean;
}

export interface OpenTerminalOptions {
  print?: boolean;
  confirm?: boolean;
  keepWarm?: string;
  noKeepAwake?: boolean;
}

export interface OpenTerminalDeps {
  home: string;
  config: Config;
  now: () => number;
  runner: (o: RunOptions) => Promise<EngineRun>;
  say: (line: string) => void;
  isTTY: boolean;
  ask: (question: string) => Promise<string>;
  sessionExists: (projectDir: string, session: string) => boolean;
  spawnWatcher: (key: string, owner: string) => number | null;
  /** Start the interactive fork; resolves with its exit code. */
  launch: (bin: string, args: string[], cwd: string, env: NodeJS.ProcessEnv) => Promise<number>;
  platform: NodeJS.Platform;
}

export function defaultOpenDeps(base: Pick<OpenTerminalDeps, 'home' | 'config' | 'now' | 'runner'> & Partial<OpenTerminalDeps>): OpenTerminalDeps {
  return {
    say: (line) => process.stderr.write(`faber-cache: ${line}\n`),
    isTTY: Boolean(process.stdin.isTTY),
    ask: askLine,
    sessionExists: claudeSessionExists,
    spawnWatcher: spawnTerminalWatcher,
    launch: (bin, args, cwd, env) =>
      new Promise((resolve) => {
        const child = spawn(...binCommand(bin, args), { cwd, stdio: 'inherit', env });
        child.on('error', () => resolve(1));
        child.on('close', (c) => resolve(c ?? 0));
      }),
    platform: process.platform,
    ...base,
  };
}

async function askLine(question: string): Promise<string> {
  process.stderr.write(question);
  const { createInterface } = await import('node:readline');
  const rl = createInterface({ input: process.stdin });
  return new Promise((resolve) => {
    let done = false;
    rl.once('line', (line) => {
      done = true;
      rl.close();
      resolve(line);
    });
    rl.once('close', () => {
      if (!done) resolve('');
    });
  });
}

/** `--route` is refused for `open`: it has only the terminal base route (FR-01.1, AC-04, AC-47). */
export function refuseOpenRoute(route: string | undefined, engine: string | undefined): void {
  if (engine === 'agy') throw new TerminalError('agy has no fork, so there is no interactive open for it (FR-06.4)');
  if (engine === 'codex') throw new TerminalError('the Codex adapter is not built; interactive open needs its fork');
  if (route === undefined) return;
  if (route === 'system-prompt') {
    throw new TerminalError(
      'open --route system-prompt: the fresh-session route for open was replaced by the terminal base route (feature 11); run `faber-cache open` without --route',
    );
  }
  if (route === 'fork') {
    throw new TerminalError('open --route fork: open has only the terminal base route (feature 11); --route applies to run and warm');
  }
  throw new TerminalError(`open --route ${route}: open has only the terminal base route (feature 11)`);
}

function shellQuote(s: string): string {
  return /^[A-Za-z0-9_./:=,@+-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`;
}

/** The packet file path; written when missing so a printed command works, with no render record (AC-10). */
function packetFileFor(home: string, packet: Packet): string {
  const file = path.join(home, 'packets', `packet-${packet.hash}.md`);
  let same = false;
  try {
    same = fs.readFileSync(file, 'utf8') === packet.renderedText;
  } catch {
    same = false;
  }
  if (!same) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, packet.renderedText, 'utf8');
  }
  return file;
}

/** The commands an `open` would run: the build when one is needed, then the fork (FR-01.9, FR-01.10). */
export function openCommands(home: string, config: Config, req: OpenTerminalRequest, nowMs: number): { commands: string[]; prepared: TerminalPrepared; decision: OpenDecision } {
  refuseOpenRoute(req.route, req.engine);
  // Feature 08 FR-01.4: old hand-off files go inside commands that already run.
  cleanupHandoffs(home, nowMs);
  const t = prepareTerminal(config, req);
  const d = decideOpen(config, new TerminalStore(home).load().bases, t, nowMs);
  const bin = claudeBin();
  const cd = `cd ${shellQuote(t.projectDir)} && `;
  const commands: string[] = [];
  let session: string;
  if (d.case === 'warm' && d.base) {
    session = d.base.session;
  } else {
    session = NEW_BASE_PLACEHOLDER;
  }
  const shared = sharedArgs(t, d.base?.packetFile ?? packetFileFor(home, t.packet));
  if (d.case !== 'warm') {
    const build = ['-p', '--output-format', 'stream-json', '--verbose', ...shared];
    commands.push(`${cd}echo ${shellQuote(TERMINAL_BUILD_MESSAGE)} | ${[bin, ...build].map(shellQuote).join(' ')}`);
  }
  commands.push(`${cd}${[bin, ...forkArgs(shared, session)].map(shellQuote).join(' ')}`);
  return { commands, prepared: t, decision: d };
}

type Answer = 'rebuild' | 'keep' | 'cancel';

async function confirmBuild(deps: OpenTerminalDeps, previous: TerminalBase | null): Promise<Answer> {
  if (!deps.isTTY) {
    deps.say('no terminal on standard input: took the default answer (rebuild)');
    return 'rebuild';
  }
  const q = previous
    ? `faber-cache: [r]ebuild a base on the new packet, [k]eep the previous base (forks its older packet copy), or [c]ancel? [r/k/c] `
    : 'faber-cache: build the base? [y]es / [c]ancel ';
  const a = (await deps.ask(q)).trim().toLowerCase();
  if (a === '' || a === 'r' || a === 'rebuild' || a === 'y' || a === 'yes') return 'rebuild';
  if (previous && (a === 'k' || a === 'keep')) return 'keep';
  return 'cancel';
}

export interface OpenTerminalResult {
  code: number;
  base: TerminalBase | null;
  prepared: TerminalPrepared;
}

/** `faber-cache open` (feature 11). */
export async function openTerminal(req: OpenTerminalRequest, opts: OpenTerminalOptions, deps: OpenTerminalDeps): Promise<OpenTerminalResult> {
  refuseOpenRoute(req.route, req.engine);
  // Feature 08 FR-01.4: old hand-off files go inside commands that already run.
  cleanupHandoffs(deps.home, deps.now());
  const choice: KeepWarmChoice = parseKeepWarm(opts.keepWarm, deps.now());
  const t = prepareTerminal(deps.config, req);
  const store = new TerminalStore(deps.home);
  const bases = store.load().bases;
  const d = decideOpen(deps.config, bases, t, deps.now());
  deps.say(openLine(d, bases, t));
  const settings = terminalSettings(deps.config, t.projectDir);
  const confirmOn = Boolean(opts.confirm) || settings.confirmRebuild;

  let keep: TerminalBase | null = null;
  if (d.case !== 'warm' && confirmOn) {
    const a = await confirmBuild(deps, d.case === 'packet changed' ? d.previous : null);
    if (a === 'cancel') {
      deps.say('cancelled: nothing was built or started');
      return { code: 0, base: null, prepared: t };
    }
    if (a === 'keep') keep = d.previous;
  }

  const lockWaitMs = deps.config.limits.lockWaitSec * 1000;
  const lockError = () => new TerminalError('another open or a keep-warm ping of this key held its lock too long; try again');
  let lockFile = terminalLockFile(deps.home, keep?.key ?? t.key);
  if (!(await acquire(lockFile, lockWaitMs))) throw lockError();
  let held = true;
  let launched: Promise<number> | null = null;
  let receiver: TelemetryReceiver | null = null;
  let base: TerminalBase;
  const launchAt = deps.now();
  try {
    if (keep) {
      base = keep;
    } else {
      // Another open may have built the base while this one waited (FR-01.5).
      const d2 = decideOpen(deps.config, store.load().bases, t, deps.now());
      if (d2.case === 'warm' && d2.base) {
        base = d2.base;
      } else {
        const built = await buildTerminalBase(deps.home, t, deps.runner, deps.now);
        if ('error' in built) {
          deps.say(`the base build failed twice, nothing started: ${built.error}`);
          return { code: 1, base: null, prepared: t };
        }
        base = built.base;
      }
    }

    // FR-01.7: a base Claude Code no longer has is marked gone and rebuilt once.
    if (!deps.sessionExists(base.project, base.session)) {
      const missing = base.session;
      terminalRecord(deps.home, { ...t, packetHash: base.packetHash, key: base.key }, { kind: 'open', fromSession: missing, outcome: 'error', error: 'no such session' }, deps.now());
      store.updateBase(missing, (b) => {
        b.status = 'gone';
        b.cause = `base session ${missing} is missing`;
      });
      const d3 = decideOpen(deps.config, store.load().bases, t, deps.now());
      if (d3.case === 'warm' && d3.base && d3.base.session !== missing && deps.sessionExists(d3.base.project, d3.base.session)) {
        base = d3.base;
        // A kept base's lock is another key's: fork the rebuilt base under its own key's lock.
        const ownLock = terminalLockFile(deps.home, t.key);
        if (ownLock !== lockFile) {
          unlock(lockFile);
          held = false;
          lockFile = ownLock;
          if (!(await acquire(lockFile, lockWaitMs))) throw lockError();
          held = true;
        }
      } else {
        deps.say(`expired: rebuilding base (base session ${missing} is missing)`);
        // Never wait for an answer while holding a lock, and build only under this key's own lock (a kept
        // base of an older packet has another key).
        const ownLock = terminalLockFile(deps.home, t.key);
        if (confirmOn || ownLock !== lockFile) {
          unlock(lockFile);
          held = false;
          if (confirmOn && (await confirmBuild(deps, null)) === 'cancel') {
            deps.say('cancelled: nothing was built or started');
            return { code: 0, base: null, prepared: t };
          }
          lockFile = ownLock;
          if (!(await acquire(lockFile, lockWaitMs))) throw lockError();
          held = true;
        }
        // Another open may have rebuilt it while this one waited.
        const d4 = decideOpen(deps.config, store.load().bases, t, deps.now());
        if (d4.case === 'warm' && d4.base && deps.sessionExists(d4.base.project, d4.base.session)) {
          base = d4.base;
        } else {
          const built = await buildTerminalBase(deps.home, t, deps.runner, deps.now);
          if ('error' in built) {
            deps.say(`the base could not be rebuilt, nothing started: ${built.error}`);
            return { code: 1, base: null, prepared: t };
          }
          base = built.base;
        }
      }
    }

    const kw = applyKeepWarm(deps.home, deps.config, base, choice, {
      nowMs: deps.now(),
      noKeepAwake: opts.noKeepAwake,
      platform: deps.platform,
      spawn: deps.spawnWatcher,
    });
    if (kw.line) deps.say(kw.line);

    // FR-01.8 / feature 05 R-07: the fork's first request, from a local telemetry receiver.
    const forked = base;
    if (!developerExportsTelemetry(t.projectDir)) {
      try {
        receiver = await startTelemetryReceiver(deps.now, (usage: Usage, _session, index) => {
          if (index === 1) recordForkFirstRequest(deps.home, forked.session, usage, deps.now());
        });
      } catch {
        receiver = null;
      }
    }
    const env = receiver ? { ...process.env, ...receiver.env } : process.env;
    // A kept base of an older packet excludes its own packet's files, not the new packet's (FR-03.4).
    const packet = { ...t.packet, excludePaths: base.excludePaths ?? t.packet.excludePaths };
    const args = forkArgs(sharedArgs({ ...t, packet, model: base.model, key: base.key }, base.packetFile), base.session);
    store.updateBase(base.session, (b) => {
      b.forks += 1;
    });
    launched = deps.launch(claudeBin(), args, t.projectDir, env);
  } finally {
    // The lock is released once the fork has started, not when it ends (FR-01.5).
    if (held) unlock(lockFile);
  }
  const code = await launched;
  const snap = receiver ? receiver.snapshot() : null;
  if (receiver) await receiver.close();
  terminalRecord(
    deps.home,
    { ...t, packetHash: base.packetHash, key: base.key },
    {
      at: new Date(launchAt).toISOString(),
      kind: 'open',
      fromSession: base.session,
      session: snap?.sessionId ?? null,
      first: snap?.first ?? null,
      total: snap?.total ?? null,
      outcome: code === 0 ? 'ok' : 'error',
    },
    launchAt,
  );
  return { code, base, prepared: t };
}
