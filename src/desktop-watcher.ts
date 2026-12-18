import { ChildProcess, spawn } from 'node:child_process';
import { FIVE_MINUTES_MS, fiveMinuteCache, SHORT_CACHE_REASON } from './claude-settings.js';
import { appendDesktopRecord } from './records.js';
import {
  defaultKeepWarm,
  DESKTOP_IDLE_GAP_MIN,
  DesktopBaseRecord,
  DesktopBaseRegistry,
  baseSessionTokens,
  DesktopCostEstimate,
  estimateDesktopKeepWarmCost,
  loadDesktopPluginSettings,
  parseKeepWarmUntil,
} from './desktop-base.js';

/** Exit codes communicated to the base session via the background-command notification (FR-03.3). */
export const WATCHER_EXIT_PING = 0;
export const WATCHER_EXIT_STOP = 3;

export interface SleepHold {
  readonly active: boolean;
  release: () => void;
}

export type SleepHoldFactory = () => SleepHold;

/** macOS idle-sleep hold tied to the watcher process via `caffeinate -i -w <pid>` (FR-03.8). */
export function createMacOsSleepHold(): SleepHold {
  let child: ChildProcess | null = null;
  let active = false;
  try {
    child = spawn('caffeinate', ['-i', '-w', String(process.pid)], { stdio: 'ignore' });
    child.unref();
    active = true;
    child.on('error', () => {
      active = false;
      child = null;
    });
    child.on('exit', () => {
      active = false;
      child = null;
    });
  } catch {
    active = false;
    child = null;
  }
  return {
    get active() {
      return active;
    },
    release() {
      if (child && !child.killed) {
        try {
          child.kill();
        } catch {
          // Process already ended.
        }
      }
      active = false;
      child = null;
    },
  };
}

export interface KeepWarmPlanResult {
  enabled: boolean;
  baseId: string;
  until: string | null;
  cost: DesktopCostEstimate | null;
  keepAwakeSetting: boolean;
  keepAwakeNote: string;
  offReason?: string;
}

/**
 * Configure keep-warm for a desktop base (FR-03.1):
 * - `until = 'off' | 'no'`: records keep-warm off and schedules nothing (AC-04).
 * - `until = 'default'`: `keepWarmHours` (default 4) from now.
 * - Past end time: throws an error refusing the time (AC-05).
 * - Future end time: returns the estimated cost of one ping and an idle span vs one rewrite (AC-19),
 *   plus the keep-awake note for the current platform/settings (AC-28, AC-29, AC-37).
 */
export function planDesktopKeepWarm(
  home: string,
  opts: {
    baseId: string;
    until: string;
    now?: number;
    platform?: NodeJS.Platform;
  },
): KeepWarmPlanResult {
  const reg = new DesktopBaseRegistry(home);
  const base = reg.get(opts.baseId);
  if (!base) throw new Error(`desktop base "${opts.baseId}" not found`);

  const nowMs = opts.now ?? Date.now();
  const platform = opts.platform ?? process.platform;
  const settings = loadDesktopPluginSettings(home);
  const raw = opts.until.trim().toLowerCase();

  const short = fiveMinuteCache(base.project);
  if (short || raw === 'no' || raw === 'off' || raw === 'none') {
    reg.update(base.id, (b) => {
      b.keepWarm = {
        ...(b.keepWarm ?? defaultKeepWarm(settings.keepAwake)),
        enabled: false,
        until: null,
        state: 'off',
        keepAwakeSetting: settings.keepAwake,
        keepAwakeActive: false,
        keepAwakePlatformNote: null,
      };
    });
    return {
      enabled: false,
      baseId: base.id,
      until: null,
      cost: null,
      keepAwakeSetting: settings.keepAwake,
      keepAwakeNote: 'keep-warm is off',
      ...(short ? { offReason: SHORT_CACHE_REASON } : {}),
    };
  }

  // `default` (the skill's no-argument case): the settings' span from now (FR-03.1).
  const untilInput =
    raw === 'default' ? new Date(nowMs + settings.keepWarmHours * 3_600_000).toISOString() : opts.until;
  const parsed = parseKeepWarmUntil(untilInput, nowMs);
  if (!parsed.ok) throw new Error(parsed.error);

  const spanMinutes = Math.max(0, (parsed.untilMs - nowMs) / 60_000);
  const cost = estimateDesktopKeepWarmCost({
    model: base.model,
    packetBytes: base.packetBytes,
    sessionTokens: baseSessionTokens(base),
    pings: base.keepWarm?.pings ?? 0,
    stops: base.keepWarm?.stoppedAt ? 1 : 0,
    spanMinutes,
  });

  let keepAwakeNote: string;
  let platformNote: string | null = null;
  if (platform === 'win32') {
    keepAwakeNote = 'keep-awake is not available on this system';
    platformNote = keepAwakeNote;
  } else if (!settings.keepAwake) {
    keepAwakeNote = 'keepAwake is off: the computer may sleep during keep-warm';
    platformNote = 'computer may sleep';
  } else {
    keepAwakeNote = `the computer will stay awake until ${parsed.untilIso} (set keepAwake: false in desktop-plugin.json to turn off)`;
    platformNote = null;
  }

  reg.update(base.id, (b) => {
    const prev = b.keepWarm ?? defaultKeepWarm(settings.keepAwake);
    b.keepWarm = {
      ...prev,
      enabled: true,
      until: parsed.untilIso,
      keepAwakeSetting: settings.keepAwake,
      keepAwakePlatformNote: platformNote,
    };
  });

  return {
    enabled: true,
    baseId: base.id,
    until: parsed.untilIso,
    cost,
    keepAwakeSetting: settings.keepAwake,
    keepAwakeNote,
  };
}

/** Record an unexpected watcher exit so `status` shows the failure and the base does not restart it (FR-03.3, AC-38). */
export function recordWatcherError(
  home: string,
  baseId: string,
  exitCode: number,
  nowMs: number = Date.now(),
): DesktopBaseRecord | null {
  const reg = new DesktopBaseRegistry(home);
  const updated: DesktopBaseRecord | null = reg.update(baseId, (b) => {
    const prev = b.keepWarm ?? defaultKeepWarm();
    b.keepWarm = {
      ...prev,
      state: 'error',
      errorAt: new Date(nowMs).toISOString(),
      errorCode: exitCode,
      keepAwakeActive: false,
    };
  });
  if (updated) {
    appendDesktopRecord(home, {
      at: new Date(nowMs).toISOString(),
      event: 'keep-warm-stop',
      project: updated.project,
      model: updated.model,
      baseId: updated.id,
      session: updated.sessionId,
      reason: 'error',
    });
  }
  return updated;
}

export interface WatcherOptions {
  home: string;
  baseId: string;
  until: string;
  sessionId?: string | null;
  now?: () => number;
  idleGapMs?: number;
  lifetimeMs?: number;
  pollIntervalMs?: number;
  platform?: NodeJS.Platform;
  createSleepHold?: SleepHoldFactory;
}

export type WatcherStepOutcome =
  | { action: 'wait' }
  | { action: 'idle'; reason: 'lapsed' | 'lapsed-ended' | 'replaced' | 'off' }
  | { action: 'exit'; code: number; reason: 'ping' | 'stop' | 'fork-stop' | 'off' };

function tsOrZero(iso: string | null | undefined): number {
  if (!iso) return 0;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? 0 : t;
}

/**
 * Stateful keep-warm watcher (feature 06 FR-03).
 * Call `step()` directly in tests with an injectable clock, or `run()` for the real background loop.
 */
export class DesktopKeepWarmWatcher {
  private readonly reg: DesktopBaseRegistry;
  private readonly now: () => number;
  private readonly idleGapMs: number;
  private readonly lifetimeMs: number;
  private readonly pollIntervalMs: number;
  private readonly platform: NodeJS.Platform;
  private readonly createSleepHold: SleepHoldFactory;
  private readonly sessionId: string | null;
  private untilMs: number;
  private untilIso: string;

  private watcherStartMs: number;
  private sleepHold: SleepHold | null = null;
  private lapsed = false;
  private lapsedAtMs = 0;
  private initialized = false;
  private turnedOff = false;
  private keepAwakeSetting = true;
  private platformNote: string | null = null;

  constructor(private readonly opts: WatcherOptions) {
    this.reg = new DesktopBaseRegistry(opts.home);
    this.now = opts.now ?? (() => Date.now());
    this.idleGapMs = opts.idleGapMs ?? DESKTOP_IDLE_GAP_MIN * 60_000;
    this.lifetimeMs = opts.lifetimeMs ?? 60 * 60_000;
    this.pollIntervalMs = opts.pollIntervalMs ?? 10_000;
    this.platform = opts.platform ?? process.platform;
    this.createSleepHold = opts.createSleepHold ?? createMacOsSleepHold;
    this.sessionId = opts.sessionId !== undefined ? opts.sessionId : (process.env.CLAUDE_CODE_SESSION_ID?.trim() || null);
    this.watcherStartMs = this.now();

    const parsed = parseKeepWarmUntil(opts.until, this.watcherStartMs - 1);
    if (!parsed.ok) {
      // Allow an already-passed timestamp to be evaluated by `step()` (e.g. waking after end time).
      const direct = Date.parse(opts.until);
      if (Number.isNaN(direct)) throw new Error(parsed.error);
      this.untilMs = direct;
      this.untilIso = new Date(direct).toISOString();
    } else {
      this.untilMs = parsed.untilMs;
      this.untilIso = parsed.untilIso;
    }
  }

  get sleepHoldActive(): boolean {
    return this.sleepHold?.active ?? false;
  }

  private acquireHoldIfAllowed(): void {
    if (this.sleepHold?.active) return;
    if (this.platform === 'win32') {
      this.platformNote = 'keep-awake is not available on this system';
      return;
    }
    if (!this.keepAwakeSetting) {
      this.platformNote = 'computer may sleep';
      return;
    }
    if (this.platform === 'darwin') {
      this.sleepHold = this.createSleepHold();
      this.platformNote = null;
    }
  }

  private releaseHold(): void {
    if (this.sleepHold) {
      this.sleepHold.release();
      this.sleepHold = null;
    }
  }

  private initOnce(base: DesktopBaseRecord, nowMs: number): void {
    if (this.initialized) return;
    this.initialized = true;
    const settings = loadDesktopPluginSettings(this.opts.home);
    this.keepAwakeSetting = settings.keepAwake;
    if (base.keepWarm?.state === 'lapsed' && base.keepWarm.lapsedAt) {
      this.lapsed = true;
      this.lapsedAtMs = tsOrZero(base.keepWarm.lapsedAt);
    } else {
      this.acquireHoldIfAllowed();
    }
    this.reg.update(base.id, (b) => {
      const prev = b.keepWarm ?? defaultKeepWarm(this.keepAwakeSetting);
      b.keepWarm = {
        ...prev,
        enabled: true,
        until: this.untilIso,
        state: this.lapsed ? 'lapsed' : 'running',
        heartbeatAt: new Date(nowMs).toISOString(),
        keepAwakeSetting: this.keepAwakeSetting,
        keepAwakeActive: this.sleepHoldActive,
        keepAwakePlatformNote: this.platformNote,
      };
    });
  }

  /** Execute one deterministic check tick (FR-03.2, FR-03.5, FR-03.7, FR-03.8). */
  step(): WatcherStepOutcome {
    const nowMs = this.now();
    const nowIso = new Date(nowMs).toISOString();
    const base = this.reg.get(this.opts.baseId);
    if (!base) {
      this.releaseHold();
      return { action: 'exit', code: WATCHER_EXIT_STOP, reason: 'stop' };
    }

    // FR-03.5 / AC-24: a watcher started outside the base exits with stop at once and records a fork stop.
    if (base.sessionId && this.sessionId && this.sessionId !== base.sessionId) {
      this.releaseHold();
      this.reg.update(base.id, (b) => {
        const prev = b.keepWarm ?? defaultKeepWarm();
        b.keepWarm = {
          ...prev,
          state: 'stopped',
          forkStopAt: nowIso,
          keepAwakeActive: false,
          heartbeatAt: nowIso,
        };
      });
      this.recordEvent(base, 'keep-warm-stop', nowIso, 'fork-stop');
      return { action: 'exit', code: WATCHER_EXIT_STOP, reason: 'fork-stop' };
    }

    if (this.turnedOff) return { action: 'idle', reason: 'off' };
    const short = fiveMinuteCache(base.project);
    const firstStep = !this.initialized;
    if (!short) this.initOnce(base, nowMs);

    // FR-02.3 / AC-33: replaced base -> record "replaced", release sleep hold, stay idle without exiting.
    if (base.status === 'replaced') {
      this.releaseHold();
      this.reg.update(base.id, (b) => {
        const prev = b.keepWarm ?? defaultKeepWarm(this.keepAwakeSetting);
        b.keepWarm = {
          ...prev,
          state: 'replaced',
          keepAwakeActive: false,
          heartbeatAt: nowIso,
        };
      });
      return { action: 'idle', reason: 'replaced' };
    }

    // FR-03.1 / AC-69: keep-warm turned off while the watcher runs stops it at its next check, with no ping.
    // Only an off recorded after the watcher started counts: its own start records keep-warm as on.
    // A replaced base (above) stays idle first (AC-33). Once off, the watcher only idles and writes nothing,
    // so a keep-warm turned on again later is never overwritten by it.
    if (short || (!firstStep && base.keepWarm?.enabled === false)) {
      this.turnedOff = true;
      this.releaseHold();
      const offPromptMs = Math.max(tsOrZero(base.lastBasePromptAt), tsOrZero(base.lastForkStartAt));
      const offActivityMs = Math.max(this.watcherStartMs, offPromptMs, tsOrZero(base.keepWarm?.lastPingAt));
      // A lapsed cache (FR-03.7): exiting would wake the base and write it again, so stay idle instead.
      const silent = this.lapsed || nowMs - offActivityMs >= (short ? FIVE_MINUTES_MS : this.lifetimeMs);
      this.reg.update(base.id, (b) => {
        const prev = b.keepWarm ?? defaultKeepWarm(this.keepAwakeSetting);
        if (!short && prev.enabled !== false) return; // turned on again meanwhile: leave the new plan alone
        b.keepWarm = {
          ...prev,
          enabled: false,
          until: null,
          state: 'off',
          // stoppedAt marks a stop wake (status counts it as activity and as a paid wake): only on exit.
          stoppedAt: silent ? prev.stoppedAt : nowIso,
          keepAwakeActive: false,
          heartbeatAt: nowIso,
        };
      });
      if (silent) return { action: 'idle', reason: 'off' };
      this.recordEvent(base, 'keep-warm-stop', nowIso, 'off');
      return { action: 'exit', code: WATCHER_EXIT_STOP, reason: 'off' };
    }

    // FR-03.1 / AC-44: a new end time set while the watcher runs applies at its next check.
    const recordedUntil = base.keepWarm?.until ? Date.parse(base.keepWarm.until) : NaN;
    if (!Number.isNaN(recordedUntil) && recordedUntil !== this.untilMs) {
      this.untilMs = recordedUntil;
      this.untilIso = new Date(recordedUntil).toISOString();
    }

    // FR-03.6 / AC-43: only base prompts and forks' first prompts read the base's cache entry.
    const lastPromptMs = Math.max(tsOrZero(base.lastBasePromptAt), tsOrZero(base.lastForkStartAt));

    // FR-03.7 / AC-35 / AC-41: lapsed watcher never exits; resumes on a new base/fork prompt, or marks ended at end time.
    if (this.lapsed) {
      if (nowMs >= this.untilMs) {
        this.releaseHold();
        this.reg.update(base.id, (b) => {
          const prev = b.keepWarm ?? defaultKeepWarm(this.keepAwakeSetting);
          b.keepWarm = {
            ...prev,
            state: 'lapsed-ended',
            stoppedAt: prev.stoppedAt ?? nowIso,
            keepAwakeActive: false,
            heartbeatAt: nowIso,
          };
        });
        return { action: 'idle', reason: 'lapsed-ended' };
      }
      if (lastPromptMs > this.lapsedAtMs) {
        // Resumed by a new base or fork prompt (AC-35)!
        this.lapsed = false;
        this.lapsedAtMs = 0;
        this.watcherStartMs = lastPromptMs;
        this.acquireHoldIfAllowed();
        this.reg.update(base.id, (b) => {
          const prev = b.keepWarm ?? defaultKeepWarm(this.keepAwakeSetting);
          b.keepWarm = {
            ...prev,
            state: 'running',
            resumedAt: new Date(lastPromptMs).toISOString(),
            keepAwakeActive: this.sleepHoldActive,
            keepAwakePlatformNote: this.platformNote,
            heartbeatAt: nowIso,
          };
        });
        // Fall through to normal checks (in case 50 minutes have already elapsed since the resuming prompt).
      } else {
        this.reg.update(base.id, (b) => {
          const prev = b.keepWarm ?? defaultKeepWarm(this.keepAwakeSetting);
          b.keepWarm = { ...prev, heartbeatAt: nowIso, keepAwakeActive: false };
        });
        return { action: 'idle', reason: 'lapsed' };
      }
    }

    const lastActivityMs = Math.max(this.watcherStartMs, lastPromptMs, tsOrZero(base.keepWarm?.lastPingAt));

    // Ordered checks (FR-03.7):
    // (a) Lifetime exceeded -> lapse, release sleep hold, never exit (AC-27, AC-36, AC-41).
    if (nowMs - lastActivityMs >= this.lifetimeMs) {
      this.lapsed = true;
      this.lapsedAtMs = nowMs;
      this.releaseHold();
      const ended = nowMs >= this.untilMs;
      this.reg.update(base.id, (b) => {
        const prev = b.keepWarm ?? defaultKeepWarm(this.keepAwakeSetting);
        b.keepWarm = {
          ...prev,
          state: ended ? 'lapsed-ended' : 'lapsed',
          lapsedAt: nowIso,
          stoppedAt: ended ? nowIso : prev.stoppedAt,
          keepAwakeActive: false,
          heartbeatAt: nowIso,
        };
      });
      return { action: 'idle', reason: ended ? 'lapsed-ended' : 'lapsed' };
    }

    // (b) At or after end time -> stop (exit 3), no ping (AC-07, AC-40).
    if (nowMs >= this.untilMs) {
      this.releaseHold();
      this.reg.update(base.id, (b) => {
        const prev = b.keepWarm ?? defaultKeepWarm(this.keepAwakeSetting);
        b.keepWarm = {
          ...prev,
          state: 'stopped',
          stoppedAt: nowIso,
          keepAwakeActive: false,
          heartbeatAt: nowIso,
        };
      });
      this.recordEvent(base, 'keep-warm-stop', nowIso, 'end-time');
      return { action: 'exit', code: WATCHER_EXIT_STOP, reason: 'stop' };
    }

    // (c) 50 minutes or more idle -> ping (exit 0) (AC-06, AC-26).
    if (nowMs - lastActivityMs >= this.idleGapMs) {
      this.releaseHold();
      this.reg.update(base.id, (b) => {
        const prev = b.keepWarm ?? defaultKeepWarm(this.keepAwakeSetting);
        b.keepWarm = {
          ...prev,
          state: 'running',
          pings: prev.pings + 1,
          lastPingAt: nowIso,
          keepAwakeActive: false,
          heartbeatAt: nowIso,
        };
      });
      this.recordEvent(base, 'ping', nowIso);
      return { action: 'exit', code: WATCHER_EXIT_PING, reason: 'ping' };
    }

    // (d) Keep waiting and update heartbeat.
    this.reg.update(base.id, (b) => {
      const prev = b.keepWarm ?? defaultKeepWarm(this.keepAwakeSetting);
      b.keepWarm = {
        ...prev,
        state: 'running',
        heartbeatAt: nowIso,
        keepAwakeActive: this.sleepHoldActive,
        keepAwakePlatformNote: this.platformNote,
      };
    });
    return { action: 'wait' };
  }

  /** Append a desktop event record (feature 07 FR-02.1); never fails the watcher. */
  private recordEvent(base: DesktopBaseRecord, event: 'ping' | 'keep-warm-stop', at: string, reason?: 'end-time' | 'fork-stop' | 'off'): void {
    appendDesktopRecord(this.opts.home, {
      at,
      event,
      project: base.project,
      model: base.model,
      baseId: base.id,
      session: base.sessionId,
      ...(reason ? { reason } : {}),
    });
  }

  /** Run the real polling loop until `step()` returns an exit action or `signal` aborts. */
  async run(
    wait: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
    signal?: AbortSignal,
  ): Promise<number> {
    try {
      while (!signal?.aborted) {
        const outcome = this.step();
        if (outcome.action === 'exit') return outcome.code;
        await wait(this.pollIntervalMs);
      }
      return WATCHER_EXIT_STOP;
    } finally {
      this.releaseHold();
    }
  }
}
