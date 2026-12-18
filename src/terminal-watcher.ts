/**
 * The terminal keep-warm watcher (feature 11 FR-04, FR-05, FR-06): one detached process per key that
 * sends a headless resume of the base after 50 minutes with no read, until its end time.
 */
import * as path from 'node:path';
import { FIVE_MINUTES_MS } from './claude-settings.js';
import { Config, resolveProfile } from './config.js';
import { createMacOsSleepHold, SleepHold, SleepHoldFactory } from './desktop-watcher.js';
import { claudeLoginId, EngineRun, RunOptions } from './engines/claude.js';
import { acquire, unlock } from './lock.js';
import { buildPacket } from './packet.js';
import {
  lifetimeMs,
  pingArgs,
  sharedArgs,
  TERMINAL_IDLE_GAP_MIN,
  TERMINAL_PING_MESSAGE,
  TERMINAL_POLL_MS,
  terminalRecord,
  TerminalBase,
  TerminalStore,
  TerminalWatcher,
  TerminalWatcherState,
} from './terminal-base.js';

export function terminalLockFile(home: string, key: string): string {
  return path.join(home, 'locks', `terminal-${key}.lock`);
}

export interface TerminalWatcherOptions {
  home: string;
  config: Config;
  key: string;
  owner: string;
  runner: (o: RunOptions) => Promise<EngineRun>;
  now?: () => number;
  platform?: NodeJS.Platform;
  createSleepHold?: SleepHoldFactory;
  /** The project's current packet hash (FR-05.3). */
  packetHash?: (project: string) => string;
  /** The active login, or null when it cannot be identified (FR-05.9). */
  login?: () => string | null;
  lockWaitMs?: number;
}

export type TerminalStep =
  | { action: 'wait' }
  | { action: 'exit'; reason: 'replaced' | 'ended' | TerminalWatcherState };

/** Stateful loop; `step()` is one check, so tests drive it with their own clock. */
export class TerminalKeepWarmWatcher {
  private readonly store: TerminalStore;
  private readonly now: () => number;
  private readonly platform: NodeJS.Platform;
  private readonly createSleepHold: SleepHoldFactory;
  private hold: SleepHold | null = null;

  constructor(private readonly opts: TerminalWatcherOptions) {
    this.store = new TerminalStore(opts.home);
    this.now = opts.now ?? (() => Date.now());
    this.platform = opts.platform ?? process.platform;
    this.createSleepHold = opts.createSleepHold ?? createMacOsSleepHold;
  }

  get holding(): boolean {
    return this.hold?.active ?? false;
  }

  private takeHold(w: TerminalWatcher): void {
    if (this.hold?.active || !w.keepAwake || this.platform !== 'darwin') return;
    this.hold = this.createSleepHold();
  }

  releaseHold(): void {
    this.hold?.release();
    this.hold = null;
  }

  /** Write the watcher's state only while it still owns the key (FR-04.3). */
  private write(fn: (w: TerminalWatcher) => void): boolean {
    return this.store.update((d) => {
      const w = d.watchers[this.opts.key];
      if (!w || w.owner !== this.opts.owner) return false;
      fn(w);
      w.heartbeatAt = new Date(this.now()).toISOString();
      w.keepAwakeActive = this.holding;
      return true;
    });
  }

  private finish(state: TerminalWatcherState, extra: (w: TerminalWatcher) => void = () => undefined): TerminalStep {
    this.releaseHold();
    this.write((w) => {
      w.state = state;
      extra(w);
    });
    return { action: 'exit', reason: state };
  }

  private currentBase(): TerminalBase | null {
    const list = this.store
      .load()
      .bases.filter((b) => b.key === this.opts.key && b.status !== 'replaced')
      .sort((a, b) => Date.parse(b.builtAt) - Date.parse(a.builtAt));
    return list[0] ?? null;
  }

  private mine(): TerminalWatcher | null {
    const w = this.store.watcher(this.opts.key);
    return w && w.owner === this.opts.owner ? w : null;
  }

  async step(): Promise<TerminalStep> {
    const w = this.mine();
    // Another owner, or stopped: exit without a ping, a state write or a sleep hold (FR-04.3, AC-55).
    if (!w || (w.state !== 'running' && w.state !== 'lapsed')) {
      this.releaseHold();
      return { action: 'exit', reason: 'replaced' };
    }
    const nowMs = this.now();
    const nowIso = new Date(nowMs).toISOString();
    if (nowMs >= Date.parse(w.until)) return this.finish('ended');

    const base = this.currentBase();
    const ttl = lifetimeMs(this.opts.config, base ?? undefined);
    if (ttl <= FIVE_MINUTES_MS) return this.finish('stopped');
    const lastRead = base && base.status === 'current' ? Date.parse(base.lastReadAt) : 0;
    const age = nowMs - lastRead;
    // Lapse (FR-05.4): no current base, or its last read is a lifetime old; wait for a new read.
    if (!base || base.status !== 'current' || age >= ttl) {
      this.releaseHold();
      this.write((x) => {
        if (x.state !== 'lapsed') {
          x.state = 'lapsed';
          x.lapsedAt = nowIso;
        }
      });
      return { action: 'wait' };
    }
    if (w.state === 'lapsed') this.write((x) => (x.state = 'running'));
    if (!w.keepAwake) this.releaseHold();
    this.takeHold(w);

    if (age < TERMINAL_IDLE_GAP_MIN * 60_000) {
      this.write((x) => (x.state = 'running'));
      return { action: 'wait' };
    }

    // FR-05.3: a changed packet stops the watcher before any ping.
    const project = base.project;
    let hashNow: string;
    try {
      hashNow = (this.opts.packetHash ?? ((p) => buildPacket(this.opts.config, p).hash))(project);
    } catch (e) {
      // A packet that can no longer be built (a file removed, refused by the scan) is a changed packet.
      return this.finish('stopped (packet changed)', (w) => (w.error = String((e as Error).message ?? e).slice(0, 500)));
    }
    if (hashNow !== base.packetHash) return this.finish('stopped (packet changed)');
    // FR-05.9: a detectable login change stops it too; read fresh, never the process's cached value.
    const login = (this.opts.login ?? (() => claudeLoginId(true)))();
    if (base.login && login && login !== base.login) return this.finish('stopped (login changed)');

    // FR-05.7: a ping and an open of the key never run at once.
    const lockFile = terminalLockFile(this.opts.home, this.opts.key);
    if (!(await acquire(lockFile, this.opts.lockWaitMs ?? this.opts.config.limits.lockWaitSec * 1000))) {
      this.write(() => undefined);
      return { action: 'wait' };
    }
    try {
      // Check again after the wait: owner, end time, base and its last read (AC-51).
      const again = this.mine();
      if (!again || (again.state !== 'running' && again.state !== 'lapsed')) {
        this.releaseHold();
        return { action: 'exit', reason: 'replaced' };
      }
      const t2 = this.now();
      if (t2 >= Date.parse(again.until)) return this.finish('ended');
      const fresh = this.currentBase();
      if (!fresh || fresh.session !== base.session || t2 - Date.parse(fresh.lastReadAt) < TERMINAL_IDLE_GAP_MIN * 60_000) {
        this.write(() => undefined);
        return { action: 'wait' };
      }
      // The wait may have outlived the base, or an open may have marked it gone or broken (FR-05.4).
      const freshTtl = lifetimeMs(this.opts.config, fresh);
      if (freshTtl <= FIVE_MINUTES_MS) return this.finish('stopped');
      if (fresh.status !== 'current' || t2 - Date.parse(fresh.lastReadAt) >= freshTtl) {
        this.releaseHold();
        this.write((x) => {
          if (x.state !== 'lapsed') {
            x.state = 'lapsed';
            x.lapsedAt = new Date(t2).toISOString();
          }
        });
        return { action: 'wait' };
      }
      return await this.ping(fresh);
    } finally {
      unlock(lockFile);
    }
  }

  private async ping(base: TerminalBase): Promise<TerminalStep> {
    const { profile } = resolveProfile(this.opts.config, base.project, base.profile);
    let packet: ReturnType<typeof buildPacket>;
    try {
      packet = buildPacket(this.opts.config, base.project);
    } catch (e) {
      // The packet broke during the lock wait: the same stop as before the wait (FR-05.3).
      return this.finish('stopped (packet changed)', (w) => (w.error = String((e as Error).message ?? e).slice(0, 500)));
    }
    if (packet.hash !== base.packetHash) return this.finish('stopped (packet changed)');
    const t = { profile, model: base.model, packet, projectDir: base.project, key: base.key };
    const args = pingArgs(sharedArgs(t, base.packetFile), base.session);
    let last: EngineRun | null = null;
    for (let attempt = 1; attempt <= 2; attempt++) {
      const run = await this.opts.runner({
        mode: 'system-prompt',
        profile,
        model: base.model,
        cwd: base.project,
        stdin: TERMINAL_PING_MESSAGE,
        rawArgs: args,
      });
      const at = this.now();
      terminalRecord(
        this.opts.home,
        {
          projectDir: base.project,
          profileName: base.profile,
          engineVersion: base.engineVersion,
          model: base.model,
          profile,
          key: base.key,
          keyParts: {},
          packetHash: base.packetHash,
        },
        {
          kind: 'ping',
          fromSession: base.session,
          session: run.session,
          first: run.first,
          total: run.total,
          outcome: run.ok ? 'ok' : 'error',
          attempt,
          ...(run.ok ? {} : { error: run.error }),
        },
        at,
      );
      if (run.ok) {
        const iso = new Date(at).toISOString();
        this.store.updateBase(base.session, (b) => {
          b.lastReadAt = iso;
          b.lastReadBy = 'ping';
          b.pings += 1;
          b.lastPingWrite = run.first ? run.first.input + run.first.cacheWrite : null;
        });
        this.write((w) => {
          w.state = 'running';
          w.pings += 1;
          w.lastPingAt = iso;
        });
        return { action: 'wait' };
      }
      last = run;
      if (run.resumeError) break;
    }
    if (last?.resumeError) {
      this.store.updateBase(base.session, (b) => {
        b.status = 'gone';
        b.cause = `base session ${base.session} is missing`;
      });
      return this.finish('error', (w) => (w.error = 'base gone'));
    }
    return this.finish('error', (w) => (w.error = (last?.error ?? 'ping failed').slice(0, 500)));
  }

  /** The real loop: check, then wait, until a step exits. */
  async run(wait: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms))): Promise<TerminalStep> {
    try {
      for (;;) {
        const s = await this.step();
        if (s.action === 'exit') return s;
        await wait(TERMINAL_POLL_MS);
      }
    } finally {
      this.releaseHold();
    }
  }
}
