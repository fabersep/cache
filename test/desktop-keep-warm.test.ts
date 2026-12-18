import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { status } from '../src/core.js';
import {
  DesktopBaseRegistry,
  resolveDesktopBaseId,
  saveDesktopPluginSettings,
  startDesktopBase,
} from '../src/desktop-base.js';
import {
  DesktopKeepWarmWatcher,
  planDesktopKeepWarm,
  recordWatcherError,
  SleepHold,
  WATCHER_EXIT_PING,
  WATCHER_EXIT_STOP,
} from '../src/desktop-watcher.js';
import { setup } from './helpers.js';

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');
const SKILL_FILE = path.join(REPO_ROOT, 'plugin', 'skills', 'faber-cache-base', 'SKILL.md');
const HOOKS_FILE = path.join(REPO_ROOT, 'plugin', 'hooks', 'hooks.json');

function makeFakeHoldFactory() {
  let active = false;
  let acquires = 0;
  let releases = 0;
  const factory = (): SleepHold => {
    acquires += 1;
    active = true;
    return {
      get active() {
        return active;
      },
      release() {
        if (active) {
          active = false;
          releases += 1;
        }
      },
    };
  };
  return {
    factory,
    get active() {
      return active;
    },
    get acquires() {
      return acquires;
    },
    get releases() {
      return releases;
    },
  };
}

// Group C: Keep-warm (FR-03)

/** A time on the test day in the machine's local time zone (HH:MM end times are local). */
function localTime(h: number, m: number): number {
  return new Date(2026, 11, 11, h, m, 0, 0).getTime();
}

test('06 AC-04: answering no to keep-warm schedules nothing', () => {
  const e = setup();
  const res = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-opus-5-5',
    sessionId: 'sess-no',
    hostSessionId: 'local_sess-no',
  });
  const plan = planDesktopKeepWarm(e.home, { baseId: res.base.id, until: 'no' });
  assert.equal(plan.enabled, false);
  const saved = new DesktopBaseRegistry(e.home).get(res.base.id)!;
  assert.equal(saved.keepWarm?.enabled, false);
  assert.equal(saved.keepWarm?.state, 'off');
});

test('06 AC-05: a keep-warm end time in the past is refused', () => {
  const e = setup();
  const t1400 = localTime(14, 0);
  const res = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-opus-5-5',
    now: t1400,
  });
  assert.throws(
    () => planDesktopKeepWarm(e.home, { baseId: res.base.id, until: '13:00', now: t1400 }),
    /already passed/i,
  );
  const saved = new DesktopBaseRegistry(e.home).get(res.base.id)!;
  assert.equal(saved.keepWarm?.enabled, false);
});

test('06 AC-06: the watcher exits with ping after 50 idle minutes and records a ping', () => {
  const e = setup();
  let clock = Date.parse('2026-12-11T14:00:00.000Z');
  const res = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-opus-5-5',
    sessionId: 'sess-base',
    hostSessionId: 'local_sess-base',
    now: clock,
  });
  const hold = makeFakeHoldFactory();
  const watcher = new DesktopKeepWarmWatcher({
    home: e.home,
    baseId: res.base.id,
    until: '2026-12-11T18:00:00.000Z',
    sessionId: 'sess-base',
    now: () => clock,
    platform: 'darwin',
    createSleepHold: hold.factory,
  });

  assert.deepEqual(watcher.step(), { action: 'wait' });
  clock = Date.parse('2026-12-11T14:49:00.000Z');
  assert.deepEqual(watcher.step(), { action: 'wait' });

  clock = Date.parse('2026-12-11T14:50:00.000Z');
  const out = watcher.step();
  assert.deepEqual(out, { action: 'exit', code: WATCHER_EXIT_PING, reason: 'ping' });

  const saved = new DesktopBaseRegistry(e.home).get(res.base.id)!;
  assert.equal(saved.keepWarm?.pings, 1);
  assert.equal(saved.keepWarm?.lastPingAt, '2026-12-11T14:50:00.000Z');
});

test('06 AC-07: the watcher exits with stop at the end time and is not restarted', () => {
  const e = setup();
  let clock = Date.parse('2026-12-11T17:40:00.000Z');
  const res = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-opus-5-5',
    sessionId: 'sess-stop',
    hostSessionId: 'local_sess-stop',
    now: clock,
  });
  const hold = makeFakeHoldFactory();
  const watcher = new DesktopKeepWarmWatcher({
    home: e.home,
    baseId: res.base.id,
    until: '2026-12-11T18:00:00.000Z',
    sessionId: 'sess-stop',
    now: () => clock,
    platform: 'darwin',
    createSleepHold: hold.factory,
  });

  assert.deepEqual(watcher.step(), { action: 'wait' });
  clock = Date.parse('2026-12-11T18:00:00.000Z');
  const out = watcher.step();
  assert.deepEqual(out, { action: 'exit', code: WATCHER_EXIT_STOP, reason: 'stop' });

  const saved = new DesktopBaseRegistry(e.home).get(res.base.id)!;
  assert.equal(saved.keepWarm?.state, 'stopped');
  assert.equal(saved.keepWarm?.pings, 0);
  assert.equal(saved.keepWarm?.stoppedAt, '2026-12-11T18:00:00.000Z');

  // Verify skill instructs not restarting on exit code 3.
  const skill = fs.readFileSync(SKILL_FILE, 'utf8');
  assert.match(skill, /Exit code `3` \(stop\):.*Start nothing/i);
});

test('06 AC-19: turning keep-warm on shows the estimated cost first', () => {
  const e = setup();
  // Create ~37K-token (~148 KB) desktop packet.
  fs.writeFileSync(path.join(e.project, 'docs', 'master-prd.md'), '# PRD\n' + 'x'.repeat(148_000));
  const t0900 = localTime(9, 0);
  const res = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-opus-5-5',
    now: t0900,
  });

  const plan = planDesktopKeepWarm(e.home, {
    baseId: res.base.id,
    until: '18:00',
    now: t0900,
    platform: 'darwin',
  });
  assert.equal(plan.enabled, true);
  assert.ok(plan.cost);
  assert.equal(plan.cost.estimated, true);
  assert.equal(plan.cost.readWeight, 0.05);
  assert.ok(plan.cost.onePingEquivalents > 0);
  assert.ok(plan.cost.idleSpanPings >= 10);
  assert.equal(plan.until, new Date(localTime(18, 0)).toISOString(), 'HH:MM is read in local time');
  assert.ok(plan.cost.idleSpanEquivalents > plan.cost.onePingEquivalents);
  assert.ok(plan.cost.rewriteEquivalents > plan.cost.onePingEquivalents);
});

test('06 AC-22: a fork prompt holds the ping back and shows in status', () => {
  const e = setup();
  // Verify plugin hooks.json registers UserPromptSubmit hook.
  const hooks = JSON.parse(fs.readFileSync(HOOKS_FILE, 'utf8')) as { hooks?: Record<string, unknown> };
  assert.ok(hooks.hooks?.UserPromptSubmit);

  let clock = Date.parse('2026-12-11T14:00:00.000Z');
  const res = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-opus-5-5',
    sessionId: 'sess-base-22',
    hostSessionId: 'local_sess-base-22',
    now: clock,
  });
  const hold = makeFakeHoldFactory();
  const watcher = new DesktopKeepWarmWatcher({
    home: e.home,
    baseId: res.base.id,
    until: '2026-12-11T18:00:00.000Z',
    sessionId: 'sess-base-22',
    now: () => clock,
    platform: 'darwin',
    createSleepHold: hold.factory,
  });
  assert.deepEqual(watcher.step(), { action: 'wait' });

  // Hook records fork's first prompt at 14:30 carrying the fork note naming the base's host session ID.
  const t1430 = Date.parse('2026-12-11T14:30:00.000Z');
  const reg = new DesktopBaseRegistry(e.home);
  const hookRes = reg.recordPromptActivity({
    sessionId: 'sess-fork-1',
    prompt: '<system-reminder>The user forked this session from local_sess-base-22</system-reminder>\nDo task 1',
    now: t1430,
  });
  assert.equal(hookRes.kind, 'fork');
  assert.equal(hookRes.baseId, res.base.id);

  // At 14:50 watcher is still waiting (no ping).
  clock = Date.parse('2026-12-11T14:50:00.000Z');
  assert.deepEqual(watcher.step(), { action: 'wait' });

  const st = status(e.ctx({ now: () => clock }), { project: e.project });
  const db = st.desktopBases.find((b) => b.id === res.base.id)!;
  assert.equal(db.lastForkPromptAt, '2026-12-11T14:30:00.000Z');
  assert.equal(db.warmState, 'likely-warm');
  assert.equal(db.likelyWarmUntil, '2026-12-11T15:30:00.000Z');
});

test('06 AC-23: a session without the fork note is not counted as fork activity', () => {
  const e = setup();
  let clock = Date.parse('2026-12-11T14:00:00.000Z');
  const res = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-opus-5-5',
    sessionId: 'sess-base-23',
    hostSessionId: 'local_sess-base-23',
    now: clock,
  });
  const hold = makeFakeHoldFactory();
  const watcher = new DesktopKeepWarmWatcher({
    home: e.home,
    baseId: res.base.id,
    until: '2026-12-11T18:00:00.000Z',
    sessionId: 'sess-base-23',
    now: () => clock,
    platform: 'darwin',
    createSleepHold: hold.factory,
  });
  assert.deepEqual(watcher.step(), { action: 'wait' });

  // New session at 14:10 without a fork note -> ignored.
  const reg = new DesktopBaseRegistry(e.home);
  const ignored = reg.recordPromptActivity({
    sessionId: 'sess-unrelated-new',
    prompt: 'Explain the project architecture',
    now: Date.parse('2026-12-11T14:10:00.000Z'),
  });
  assert.equal(ignored.kind, 'ignored');

  // At 14:50 watcher pings as if no fork ran.
  clock = Date.parse('2026-12-11T14:50:00.000Z');
  assert.deepEqual(watcher.step(), { action: 'exit', code: WATCHER_EXIT_PING, reason: 'ping' });
  assert.equal(reg.get(res.base.id)?.lastForkPromptAt, null);
});

test('06 AC-24: a watcher started outside the base exits with stop at once', () => {
  const e = setup();
  const clock = Date.parse('2026-12-11T14:00:00.000Z');
  const res = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-opus-5-5',
    sessionId: 'sess-base-24',
    hostSessionId: 'local_sess-base-24',
    now: clock,
  });
  const hold = makeFakeHoldFactory();
  const watcher = new DesktopKeepWarmWatcher({
    home: e.home,
    baseId: res.base.id,
    until: '2026-12-11T18:00:00.000Z',
    sessionId: 'sess-fork-other',
    now: () => clock,
    platform: 'darwin',
    createSleepHold: hold.factory,
  });

  const out = watcher.step();
  assert.deepEqual(out, { action: 'exit', code: WATCHER_EXIT_STOP, reason: 'fork-stop' });
  const saved = new DesktopBaseRegistry(e.home).get(res.base.id)!;
  assert.equal(saved.keepWarm?.pings, 0);
  assert.ok(saved.keepWarm?.forkStopAt);
  assert.equal(hold.acquires, 0);
});

test('06 AC-25: a prompt in the base holds the ping back', () => {
  const e = setup();
  let clock = Date.parse('2026-12-11T14:00:00.000Z');
  const res = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-opus-5-5',
    sessionId: 'sess-base-25',
    hostSessionId: 'local_sess-base-25',
    now: clock,
  });
  const hold = makeFakeHoldFactory();
  const watcher = new DesktopKeepWarmWatcher({
    home: e.home,
    baseId: res.base.id,
    until: '2026-12-11T18:00:00.000Z',
    sessionId: 'sess-base-25',
    now: () => clock,
    platform: 'darwin',
    createSleepHold: hold.factory,
  });
  assert.deepEqual(watcher.step(), { action: 'wait' });

  // Prompt in the base at 14:40.
  new DesktopBaseRegistry(e.home).recordPromptActivity({
    sessionId: 'sess-base-25',
    prompt: 'Quick follow-up in the base',
    now: Date.parse('2026-12-11T14:40:00.000Z'),
  });

  // At 14:50 still waiting.
  clock = Date.parse('2026-12-11T14:50:00.000Z');
  assert.deepEqual(watcher.step(), { action: 'wait' });

  // At 15:30 exits with ping.
  clock = Date.parse('2026-12-11T15:30:00.000Z');
  assert.deepEqual(watcher.step(), { action: 'exit', code: WATCHER_EXIT_PING, reason: 'ping' });
});

test('06 AC-26: after a short sleep the watcher pings at once', () => {
  const e = setup();
  let clock = Date.parse('2026-12-11T14:00:00.000Z');
  const res = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-opus-5-5',
    sessionId: 'sess-base-26',
    hostSessionId: 'local_sess-base-26',
    now: clock,
  });
  const hold = makeFakeHoldFactory();
  const watcher = new DesktopKeepWarmWatcher({
    home: e.home,
    baseId: res.base.id,
    until: '2026-12-11T18:00:00.000Z',
    sessionId: 'sess-base-26',
    now: () => clock,
    platform: 'darwin',
    createSleepHold: hold.factory,
  });
  assert.deepEqual(watcher.step(), { action: 'wait' });

  // Mac sleeps 14:10 -> 14:55 (55 min since 14:00: < 60 min lifetime, >= 50 min idle).
  clock = Date.parse('2026-12-11T14:55:00.000Z');
  assert.deepEqual(watcher.step(), { action: 'exit', code: WATCHER_EXIT_PING, reason: 'ping' });
  assert.equal(new DesktopBaseRegistry(e.home).get(res.base.id)?.keepWarm?.pings, 1);
});

test('06 AC-27 & AC-36: after a sleep longer than the lifetime the watcher lapses, releases sleep hold, and does not exit', () => {
  const e = setup();
  let clock = Date.parse('2026-12-11T12:00:00.000Z');
  const res = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-opus-5-5',
    sessionId: 'sess-base-27',
    hostSessionId: 'local_sess-base-27',
    now: clock,
  });
  const hold = makeFakeHoldFactory();
  const watcher = new DesktopKeepWarmWatcher({
    home: e.home,
    baseId: res.base.id,
    until: '2026-12-11T18:00:00.000Z',
    sessionId: 'sess-base-27',
    now: () => clock,
    platform: 'darwin',
    createSleepHold: hold.factory,
  });
  assert.deepEqual(watcher.step(), { action: 'wait' });
  assert.equal(hold.active, true);

  // Mac sleeps 12:10 -> 13:30 (90 min > 60 min lifetime).
  clock = Date.parse('2026-12-11T13:30:00.000Z');
  const out = watcher.step();
  assert.deepEqual(out, { action: 'idle', reason: 'lapsed' });
  assert.equal(hold.active, false, 'AC-36: lapse must release sleep hold');

  const st = status(e.ctx({ now: () => clock }), { project: e.project });
  const db = st.desktopBases.find((b) => b.id === res.base.id)!;
  assert.equal(db.watcherStatus, 'lapsed');
  assert.equal(db.keepWarm?.lapsedAt, '2026-12-11T13:30:00.000Z');
  assert.equal(db.keepAwakeStatus, 'off');
});

test('06 AC-28: keep-warm keeps an idle Mac awake until the end time by default', () => {
  const e = setup();
  let clock = Date.parse('2026-12-11T14:00:00.000Z');
  const res = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-opus-5-5',
    sessionId: 'sess-base-28',
    hostSessionId: 'local_sess-base-28',
    now: clock,
  });
  const hold = makeFakeHoldFactory();
  const watcher = new DesktopKeepWarmWatcher({
    home: e.home,
    baseId: res.base.id,
    until: '2026-12-11T18:00:00.000Z',
    sessionId: 'sess-base-28',
    now: () => clock,
    platform: 'darwin',
    createSleepHold: hold.factory,
  });

  assert.deepEqual(watcher.step(), { action: 'wait' });
  assert.equal(hold.active, true);
  assert.equal(status(e.ctx({ now: () => clock }), { project: e.project }).desktopBases[0].keepAwakeStatus, 'on');

  // Keep activity fresh until 18:00, then stop releases hold.
  new DesktopBaseRegistry(e.home).recordPromptActivity({
    sessionId: 'sess-base-28',
    prompt: 'keep active',
    now: Date.parse('2026-12-11T17:30:00.000Z'),
  });
  clock = Date.parse('2026-12-11T18:00:00.000Z');
  assert.deepEqual(watcher.step(), { action: 'exit', code: WATCHER_EXIT_STOP, reason: 'stop' });
  assert.equal(hold.active, false);
});

test('06 AC-29: with keep-awake off, no sleep hold is taken', () => {
  const e = setup();
  saveDesktopPluginSettings(e.home, { keepAwake: false });
  const clock = Date.parse('2026-12-11T14:00:00.000Z');
  const res = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-opus-5-5',
    sessionId: 'sess-base-29',
    hostSessionId: 'local_sess-base-29',
    now: clock,
  });

  const plan = planDesktopKeepWarm(e.home, { baseId: res.base.id, until: '2026-12-11T18:00:00.000Z', now: clock, platform: 'darwin' });
  assert.match(plan.keepAwakeNote, /may sleep/i);

  const hold = makeFakeHoldFactory();
  const watcher = new DesktopKeepWarmWatcher({
    home: e.home,
    baseId: res.base.id,
    until: plan.until!,
    sessionId: 'sess-base-29',
    now: () => clock,
    platform: 'darwin',
    createSleepHold: hold.factory,
  });
  assert.deepEqual(watcher.step(), { action: 'wait' });
  assert.equal(hold.acquires, 0);

  const st = status(e.ctx({ now: () => clock }), { project: e.project });
  assert.equal(st.desktopBases[0].keepAwakeStatus, 'off (computer may sleep)');
});

test('06 AC-35: after a lapse, a fork prompt resumes keep-warm', () => {
  const e = setup();
  let clock = Date.parse('2026-12-11T12:00:00.000Z');
  const res = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-opus-5-5',
    sessionId: 'sess-base-35',
    hostSessionId: 'local_sess-base-35',
    now: clock,
  });
  const hold = makeFakeHoldFactory();
  const watcher = new DesktopKeepWarmWatcher({
    home: e.home,
    baseId: res.base.id,
    until: '2026-12-11T18:00:00.000Z',
    sessionId: 'sess-base-35',
    now: () => clock,
    platform: 'darwin',
    createSleepHold: hold.factory,
  });
  watcher.step();

  // Lapse at 13:30.
  clock = Date.parse('2026-12-11T13:30:00.000Z');
  assert.deepEqual(watcher.step(), { action: 'idle', reason: 'lapsed' });
  assert.equal(hold.active, false);

  // Fork prompt at 14:00 resumes keep-warm and re-acquires sleep hold.
  clock = Date.parse('2026-12-11T14:00:00.000Z');
  new DesktopBaseRegistry(e.home).recordPromptActivity({
    sessionId: 'sess-fork-35',
    prompt: 'The user forked this session from local_sess-base-35',
    now: clock,
  });
  assert.deepEqual(watcher.step(), { action: 'wait' });
  assert.equal(hold.active, true);
  assert.equal(new DesktopBaseRegistry(e.home).get(res.base.id)?.keepWarm?.resumedAt, '2026-12-11T14:00:00.000Z');

  // 50 minutes later (14:50), exits with ping.
  clock = Date.parse('2026-12-11T14:50:00.000Z');
  assert.deepEqual(watcher.step(), { action: 'exit', code: WATCHER_EXIT_PING, reason: 'ping' });
});

test('06 AC-37: on Windows keep-awake is shown as not available', () => {
  const e = setup();
  const clock = Date.parse('2026-12-11T14:00:00.000Z');
  const res = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-opus-5-5',
    sessionId: 'sess-base-37',
    hostSessionId: 'local_sess-base-37',
    now: clock,
  });
  const plan = planDesktopKeepWarm(e.home, { baseId: res.base.id, until: '2026-12-11T18:00:00.000Z', now: clock, platform: 'win32' });
  assert.match(plan.keepAwakeNote, /not available on this system/i);

  const hold = makeFakeHoldFactory();
  const watcher = new DesktopKeepWarmWatcher({
    home: e.home,
    baseId: res.base.id,
    until: plan.until!,
    sessionId: 'sess-base-37',
    now: () => clock,
    platform: 'win32',
    createSleepHold: hold.factory,
  });
  assert.deepEqual(watcher.step(), { action: 'wait' });
  assert.equal(hold.acquires, 0);

  const st = status(e.ctx({ now: () => clock }), { project: e.project });
  assert.equal(st.desktopBases[0].keepAwakeStatus, 'not available on this system');
});

test('06 AC-38: a watcher that exits with an unexpected code is not restarted and status shows failure', () => {
  const e = setup();
  const t1420 = Date.parse('2026-12-11T14:20:00.000Z');
  const res = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-opus-5-5',
    now: Date.parse('2026-12-11T14:00:00.000Z'),
  });
  recordWatcherError(e.home, res.base.id, 137, t1420);

  const st = status(e.ctx({ now: () => t1420 }), { project: e.project });
  assert.equal(st.desktopBases[0].watcherStatus, 'error');
  assert.equal(st.desktopBases[0].keepWarm?.errorCode, 137);

  const skill = fs.readFileSync(SKILL_FILE, 'utf8');
  assert.match(skill, /Any other exit code.*Do \*\*not\*\* restart/i);
  assert.match(skill, /desktop-watcher-error/);
});

test('06 AC-39: status shows keep-warm stopped (no watcher) when heartbeat is stale', () => {
  const e = setup();
  let clock = Date.parse('2026-12-11T14:00:00.000Z');
  const res = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-opus-5-5',
    sessionId: 'sess-base-39',
    hostSessionId: 'local_sess-base-39',
    now: clock,
  });
  const hold = makeFakeHoldFactory();
  const watcher = new DesktopKeepWarmWatcher({
    home: e.home,
    baseId: res.base.id,
    until: '2026-12-11T18:00:00.000Z',
    sessionId: 'sess-base-39',
    now: () => clock,
    platform: 'darwin',
    createSleepHold: hold.factory,
  });
  watcher.step();

  // App closed at 14:00 -> no more heartbeats; developer checks status at 14:30.
  clock = Date.parse('2026-12-11T14:30:00.000Z');
  const st = status(e.ctx({ now: () => clock }), { project: e.project });
  assert.equal(st.desktopBases[0].watcherStatus, 'stopped (no watcher)');
});

test('06 AC-40: a sleep that ends after the end time stops keep-warm with no ping', () => {
  const e = setup();
  let clock = Date.parse('2026-12-11T17:40:00.000Z');
  const res = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-opus-5-5',
    sessionId: 'sess-base-40',
    hostSessionId: 'local_sess-base-40',
    now: clock,
  });
  const hold = makeFakeHoldFactory();
  const watcher = new DesktopKeepWarmWatcher({
    home: e.home,
    baseId: res.base.id,
    until: '2026-12-11T18:00:00.000Z',
    sessionId: 'sess-base-40',
    now: () => clock,
    platform: 'darwin',
    createSleepHold: hold.factory,
  });
  watcher.step();

  // Mac sleeps 17:50 -> 18:05 (only 25 min since 17:40 < lifetime, but past 18:00 end time).
  clock = Date.parse('2026-12-11T18:05:00.000Z');
  assert.deepEqual(watcher.step(), { action: 'exit', code: WATCHER_EXIT_STOP, reason: 'stop' });
  const saved = new DesktopBaseRegistry(e.home).get(res.base.id)!;
  assert.equal(saved.keepWarm?.pings, 0);
  assert.equal(saved.keepWarm?.state, 'stopped');
});

test('06 AC-41: a sleep longer than the lifetime that ends after the end time wakes nothing', () => {
  const e = setup();
  let clock = Date.parse('2026-12-11T16:00:00.000Z');
  const res = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-opus-5-5',
    sessionId: 'sess-base-41',
    hostSessionId: 'local_sess-base-41',
    now: clock,
  });
  const hold = makeFakeHoldFactory();
  const watcher = new DesktopKeepWarmWatcher({
    home: e.home,
    baseId: res.base.id,
    until: '2026-12-11T18:00:00.000Z',
    sessionId: 'sess-base-41',
    now: () => clock,
    platform: 'darwin',
    createSleepHold: hold.factory,
  });
  watcher.step();

  // Mac sleeps 16:10 -> 18:05 (125 min > lifetime AND past 18:00 end time).
  clock = Date.parse('2026-12-11T18:05:00.000Z');
  assert.deepEqual(watcher.step(), { action: 'idle', reason: 'lapsed-ended' });
  assert.equal(hold.active, false);
  const saved = new DesktopBaseRegistry(e.home).get(res.base.id)!;
  assert.equal(saved.keepWarm?.state, 'lapsed-ended');
  assert.equal(saved.keepWarm?.pings, 0);
});

test('06 AC-33 (watcher): a replaced base watcher records replaced, releases hold, and never exits', () => {
  const e = setup();
  let clock = Date.parse('2026-12-11T09:00:00.000Z');
  const first = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-opus-5-5',
    sessionId: 'sess-old',
    hostSessionId: 'local_sess-old',
    now: clock,
  });
  const hold = makeFakeHoldFactory();
  const watcher = new DesktopKeepWarmWatcher({
    home: e.home,
    baseId: first.base.id,
    until: '2026-12-11T18:00:00.000Z',
    sessionId: 'sess-old',
    now: () => clock,
    platform: 'darwin',
    createSleepHold: hold.factory,
  });
  watcher.step();
  assert.equal(hold.active, true);

  // The skill run again in the same session at 11:00 refreshes the base and replaces the old record.
  clock = Date.parse('2026-12-11T11:00:00.000Z');
  startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-opus-5-5',
    sessionId: 'sess-old',
    hostSessionId: 'local_sess-old',
    now: clock,
  });
  assert.deepEqual(watcher.step(), { action: 'idle', reason: 'replaced' });
  assert.equal(hold.active, false);
  assert.equal(new DesktopBaseRegistry(e.home).get(first.base.id)?.keepWarm?.state, 'replaced');
});

// Group D: Base in status (FR-04)

test('06 AC-11 (05 AC-35) & AC-12 (05 AC-36): status shows pings, unconfirmed likely-warm time, and estimated cost', () => {
  const e = setup();
  const t0900 = Date.parse('2026-12-11T09:00:00.000Z');
  const t1115 = Date.parse('2026-12-11T11:15:00.000Z');
  const t1130 = Date.parse('2026-12-11T11:30:00.000Z');

  const res = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-opus-5-5',
    now: t0900,
  });
  new DesktopBaseRegistry(e.home).update(res.base.id, (b) => {
    b.keepWarm = {
      ...b.keepWarm!,
      enabled: true,
      until: '2026-12-11T18:00:00.000Z',
      state: 'running',
      pings: 3,
      lastPingAt: new Date(t1115).toISOString(),
      heartbeatAt: new Date(t1130).toISOString(),
      keepAwakeActive: true,
    };
  });

  const st = status(e.ctx({ now: () => t1130 }), { project: e.project });
  const db = st.desktopBases[0];
  assert.equal(db.startedAt, '2026-12-11T09:00:00.000Z');
  assert.equal(db.keepWarm?.until, '2026-12-11T18:00:00.000Z');
  assert.equal(db.keepWarm?.pings, 3);
  assert.equal(db.warmState, 'likely-warm');
  assert.equal(db.likelyWarmUntil, '2026-12-11T12:15:00.000Z');

  // AC-12: estimated cost from base size + model price ratios (Opus 5.5 read = 0.05).
  assert.equal(db.costEstimate.estimated, true);
  assert.equal(db.costEstimate.readWeight, 0.05);
  assert.equal(db.costEstimate.recordedPings, 3);
  assert.ok(db.costEstimate.recordedEquivalents > 0);
  assert.ok(db.costEstimate.rewriteEquivalents > 0);
});

test('06 AC-13 (05 AC-54): a desktop base past its likely-warm time is unknown, not expired', () => {
  const e = setup();
  const now = Date.now();
  const ninetyMinAgo = now - 90 * 60_000;
  startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-opus-5-5',
    now: ninetyMinAgo,
  });

  const st = status(e.ctx({ now: () => now }), { project: e.project });
  assert.equal(st.desktopBases[0].warmState, 'unknown');
  assert.equal(st.desktopBases[0].likelyWarmUntil, null);

  const cliRes = e.cli(['status', '--project', e.project]);
  assert.equal(cliRes.code, 0, cliRes.stderr);
  assert.match(cliRes.stdout, /state: unknown \(forks may have kept it warm\)/i);
  assert.doesNotMatch(cliRes.stdout, /likely expired/i);
});

test('06 AC-15 (05 AC-23): a base older than its packet is shown as stale', () => {
  const e = setup();
  startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-opus-5-5',
  });

  // Edit a packet file after the base was started.
  fs.appendFileSync(path.join(e.project, 'docs', 'master-prd.md'), '\n## New requirement added later\n');

  const st = status(e.ctx(), { project: e.project });
  assert.equal(st.desktopBases[0].stale, true);

  const cliRes = e.cli(['status', '--project', e.project]);
  assert.equal(cliRes.code, 0, cliRes.stderr);
  assert.match(cliRes.stdout, /stale: packet changed, start a new base/i);
});

test('06 AC-04: keep-warm commands find the session\'s own base without a base ID (the base command prints only files)', () => {
  const e = setup();
  const res = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-opus-5-5',
    sessionId: 'sess-own',
    hostSessionId: 'local_sess-own',
    now: localTime(9, 0),
  });
  assert.equal(resolveDesktopBaseId(e.home, undefined, { CLAUDE_CODE_SESSION_ID: 'sess-own' }), res.base.id);
  assert.equal(resolveDesktopBaseId(e.home, 'explicit-id', { CLAUDE_CODE_SESSION_ID: 'sess-own' }), 'explicit-id');
  assert.throws(() => resolveDesktopBaseId(e.home, undefined, { CLAUDE_CODE_SESSION_ID: 'sess-other' }), /no current desktop base/);
  assert.throws(() => resolveDesktopBaseId(e.home, undefined, {}), /--base <id> is required/);
});

test('06 AC-43: later prompts in an existing fork do not hold the ping back', () => {
  const e = setup();
  let clock = Date.parse('2026-12-11T14:00:00.000Z');
  const res = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-opus-5-5',
    sessionId: 'sess-base-43',
    hostSessionId: 'local_sess-base-43',
    now: clock,
  });
  const watcher = new DesktopKeepWarmWatcher({
    home: e.home,
    baseId: res.base.id,
    until: '2026-12-11T18:00:00.000Z',
    sessionId: 'sess-base-43',
    now: () => clock,
    platform: 'darwin',
    createSleepHold: makeFakeHoldFactory().factory,
  });
  assert.deepEqual(watcher.step(), { action: 'wait' });

  const reg = new DesktopBaseRegistry(e.home);
  const first = reg.recordPromptActivity({
    sessionId: 'sess-fork-43',
    prompt: 'The user forked this session from local_sess-base-43\nTask',
    now: Date.parse('2026-12-11T14:05:00.000Z'),
  });
  assert.equal(first.kind, 'fork');
  for (const t of ['2026-12-11T14:30:00.000Z', '2026-12-11T14:50:00.000Z']) {
    assert.equal(reg.recordPromptActivity({ sessionId: 'sess-fork-43', prompt: 'more work', now: Date.parse(t) }).kind, 'fork');
  }

  clock = Date.parse('2026-12-11T14:54:00.000Z');
  assert.deepEqual(watcher.step(), { action: 'wait' });
  clock = Date.parse('2026-12-11T14:55:00.000Z');
  assert.deepEqual(watcher.step(), { action: 'exit', code: WATCHER_EXIT_PING, reason: 'ping' });

  const st = status(e.ctx({ now: () => clock }), { project: e.project });
  const db = st.desktopBases.find((b) => b.id === res.base.id)!;
  assert.equal(db.lastForkPromptAt, '2026-12-11T14:50:00.000Z');
  assert.equal(db.lastForkStartAt, '2026-12-11T14:05:00.000Z');
});

test('06 AC-44: a new end time reaches a running watcher', () => {
  const e = setup();
  let clock = localTime(14, 0);
  const res = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-opus-5-5',
    sessionId: 'sess-base-44',
    hostSessionId: 'local_sess-base-44',
    now: clock,
  });
  planDesktopKeepWarm(e.home, { baseId: res.base.id, until: '18:00', now: clock, platform: 'darwin' });
  const watcher = new DesktopKeepWarmWatcher({
    home: e.home,
    baseId: res.base.id,
    until: new Date(localTime(18, 0)).toISOString(),
    sessionId: 'sess-base-44',
    now: () => clock,
    platform: 'darwin',
    createSleepHold: makeFakeHoldFactory().factory,
  });
  assert.deepEqual(watcher.step(), { action: 'wait' });

  clock = localTime(15, 0);
  planDesktopKeepWarm(e.home, { baseId: res.base.id, until: '18:30', now: clock, platform: 'darwin' });
  const reg = new DesktopBaseRegistry(e.home);
  // The base stays busy, so neither the 50-minute gap nor the lifetime ends.
  for (let t = localTime(15, 0); t <= localTime(18, 29); t += 30 * 60_000) {
    reg.recordPromptActivity({ sessionId: 'sess-base-44', prompt: 'work', now: t });
    clock = t;
    assert.deepEqual(watcher.step(), { action: 'wait' });
  }
  clock = localTime(18, 0) + 60_000;
  reg.recordPromptActivity({ sessionId: 'sess-base-44', prompt: 'work', now: clock });
  assert.deepEqual(watcher.step(), { action: 'wait' }, 'does not stop at the old end time');
  clock = localTime(18, 30);
  assert.deepEqual(watcher.step(), { action: 'exit', code: WATCHER_EXIT_STOP, reason: 'stop' });
});

test('06 AC-69: keep-warm turned off stops a running watcher at its next check, with no ping', () => {
  const e = setup();
  let clock = localTime(14, 0);
  const res = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-opus-5-5',
    sessionId: 'sess-base-68',
    hostSessionId: 'local_sess-base-68',
    now: clock,
  });
  planDesktopKeepWarm(e.home, { baseId: res.base.id, until: '18:00', now: clock, platform: 'darwin' });
  const hold = makeFakeHoldFactory();
  const watcher = new DesktopKeepWarmWatcher({
    home: e.home,
    baseId: res.base.id,
    until: new Date(localTime(18, 0)).toISOString(),
    sessionId: 'sess-base-68',
    now: () => clock,
    platform: 'darwin',
    createSleepHold: hold.factory,
  });
  assert.deepEqual(watcher.step(), { action: 'wait' });
  assert.equal(hold.active, true);

  clock = localTime(14, 30);
  planDesktopKeepWarm(e.home, { baseId: res.base.id, until: 'no', now: clock });
  // Its next check is past the 50-minute gap: it must stop, not ping.
  clock = localTime(14, 55);
  assert.deepEqual(watcher.step(), { action: 'exit', code: WATCHER_EXIT_STOP, reason: 'off' });
  assert.equal(hold.active, false, 'the keep-awake hold is released');
  const kw = new DesktopBaseRegistry(e.home).get(res.base.id)!.keepWarm!;
  assert.equal(kw.enabled, false);
  assert.equal(kw.state, 'off');
  assert.equal(kw.pings, 0);

  // A watcher started again on the off base stops at once instead of failing.
  const cliRes = e.cli(['desktop-watch', '--base', res.base.id], { CLAUDE_CODE_SESSION_ID: '' });
  assert.equal(cliRes.code, WATCHER_EXIT_STOP, cliRes.stderr);
  assert.match(cliRes.stdout, /keep-warm is off/);
});

test('06 AC-69: keep-warm turned off while the watcher is lapsed keeps it idle and never resumes', () => {
  const e = setup();
  let clock = localTime(9, 0);
  const res = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-opus-5-5',
    sessionId: 'sess-base-68b',
    hostSessionId: 'local_sess-base-68b',
    now: clock,
  });
  planDesktopKeepWarm(e.home, { baseId: res.base.id, until: '18:00', now: clock, platform: 'darwin' });
  const watcher = new DesktopKeepWarmWatcher({
    home: e.home,
    baseId: res.base.id,
    until: new Date(localTime(18, 0)).toISOString(),
    sessionId: 'sess-base-68b',
    now: () => clock,
    platform: 'darwin',
    createSleepHold: makeFakeHoldFactory().factory,
  });
  assert.deepEqual(watcher.step(), { action: 'wait' });
  clock = localTime(11, 0); // past one lifetime: lapsed
  assert.equal(watcher.step().action, 'idle');
  planDesktopKeepWarm(e.home, { baseId: res.base.id, until: 'no', now: clock });
  clock = localTime(11, 5);
  assert.deepEqual(watcher.step(), { action: 'idle', reason: 'off' });
  new DesktopBaseRegistry(e.home).recordPromptActivity({ sessionId: 'sess-base-68b', prompt: 'work', now: localTime(11, 10) });
  clock = localTime(12, 30);
  assert.deepEqual(watcher.step(), { action: 'idle', reason: 'off' }, 'a new prompt does not resume an off watcher');
});

test('06 AC-70: keep-warm commands find the base from a shell with no session ID', () => {
  const e = setup();
  const res = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-opus-5-5',
    sessionId: 'sess-69',
    hostSessionId: 'local_sess-69',
    now: localTime(9, 0),
  });
  // By the host session ID.
  assert.equal(resolveDesktopBaseId(e.home, undefined, { CLAUDE_CODE_HOST_SESSION_ID: 'local_sess-69' }, '/elsewhere'), res.base.id);
  // By the project's only current base, from the project folder or a folder inside it.
  assert.equal(resolveDesktopBaseId(e.home, undefined, {}, e.project), res.base.id);
  assert.equal(resolveDesktopBaseId(e.home, undefined, {}, path.join(e.project, 'docs')), res.base.id);
  assert.throws(() => resolveDesktopBaseId(e.home, undefined, {}, '/elsewhere'), /--base <id> is required/);

  // A known fork's shell is refused and told the base, rather than acting on its parent by the folder match.
  new DesktopBaseRegistry(e.home).update(res.base.id, (b) => {
    b.forkHostIds = ['local_fork-69'];
  });
  assert.throws(
    () => resolveDesktopBaseId(e.home, undefined, { CLAUDE_CODE_HOST_SESSION_ID: 'local_fork-69' }, e.project),
    new RegExp(`fork of desktop base ${res.base.id}.*--base ${res.base.id}`),
  );

  // The developer's own `!` command turns keep-warm off.
  planDesktopKeepWarm(e.home, { baseId: res.base.id, until: '18:00', now: localTime(9, 0), platform: 'darwin' });
  assert.equal(new DesktopBaseRegistry(e.home).get(res.base.id)!.keepWarm?.enabled, true);
  const cliRes = e.cli(['desktop-keep-warm-plan', '--until', 'no'], { CLAUDE_CODE_SESSION_ID: '', CLAUDE_CODE_HOST_SESSION_ID: '' }, '', e.project);
  assert.equal(cliRes.code, 0, cliRes.stderr);
  assert.match(cliRes.stdout, new RegExp(`keep-warm off for base ${res.base.id}`));
  const kw = new DesktopBaseRegistry(e.home).get(res.base.id)!.keepWarm!;
  assert.equal(kw.enabled, false);
  assert.equal(kw.until, null);
  assert.equal(kw.state, 'off');

  // Two current bases of the project: the base must be named.
  const other = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-sonnet-5-5',
    sessionId: 'sess-69b',
    hostSessionId: 'local_sess-69b',
    now: localTime(9, 5),
  });
  assert.throws(
    () => resolveDesktopBaseId(e.home, undefined, {}, e.project),
    (err: Error) =>
      /2 current desktop bases/.test(err.message) && err.message.includes(res.base.id) && err.message.includes(other.base.id),
  );
});

/** A base with keep-warm until 18:00 and a watcher started at 14:00 (AC-69 helpers). */
function offFixture(tag: string) {
  const e = setup();
  const clock = { t: localTime(14, 0) };
  const res = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-opus-5-5',
    sessionId: `sess-${tag}`,
    hostSessionId: `local_sess-${tag}`,
    now: clock.t,
  });
  planDesktopKeepWarm(e.home, { baseId: res.base.id, until: '18:00', now: clock.t, platform: 'darwin' });
  const watcher = new DesktopKeepWarmWatcher({
    home: e.home,
    baseId: res.base.id,
    until: new Date(localTime(18, 0)).toISOString(),
    sessionId: `sess-${tag}`,
    now: () => clock.t,
    platform: 'darwin',
    createSleepHold: makeFakeHoldFactory().factory,
  });
  assert.deepEqual(watcher.step(), { action: 'wait' });
  return { e, clock, baseId: res.base.id, watcher, reg: new DesktopBaseRegistry(e.home) };
}

test('06 AC-69: an off watcher writes nothing later, so keep-warm turned on again keeps its new plan', () => {
  const f = offFixture('69c');
  f.clock.t = localTime(14, 10);
  planDesktopKeepWarm(f.e.home, { baseId: f.baseId, until: 'no', now: f.clock.t });
  f.clock.t = localTime(14, 11);
  assert.deepEqual(f.watcher.step(), { action: 'exit', code: WATCHER_EXIT_STOP, reason: 'off' });
  // Turned on again with a new watcher; the old one (if still alive) must not undo it.
  f.clock.t = localTime(14, 20);
  planDesktopKeepWarm(f.e.home, { baseId: f.baseId, until: '17:00', now: f.clock.t, platform: 'darwin' });
  f.clock.t = localTime(14, 21);
  assert.deepEqual(f.watcher.step(), { action: 'idle', reason: 'off' });
  const kw = f.reg.get(f.baseId)!.keepWarm!;
  assert.equal(kw.enabled, true);
  assert.equal(kw.until, new Date(localTime(17, 0)).toISOString());
});

test('06 AC-69: keep-warm turned off with its next check a lifetime later stays idle and wakes nothing', () => {
  const f = offFixture('69d');
  f.clock.t = localTime(14, 10);
  planDesktopKeepWarm(f.e.home, { baseId: f.baseId, until: 'no', now: f.clock.t });
  // The computer slept: the next check comes after one lifetime with no activity.
  f.clock.t = localTime(15, 5);
  assert.deepEqual(f.watcher.step(), { action: 'idle', reason: 'off' });
  const kw = f.reg.get(f.baseId)!.keepWarm!;
  assert.equal(kw.state, 'off');
  assert.equal(kw.stoppedAt, null, 'no stop wake is recorded for a silent off');
});

test('06 AC-69: a replaced base stays idle even when keep-warm was also turned off', () => {
  const f = offFixture('69e');
  f.clock.t = localTime(14, 10);
  planDesktopKeepWarm(f.e.home, { baseId: f.baseId, until: 'no', now: f.clock.t });
  f.reg.update(f.baseId, (b) => {
    b.status = 'replaced';
  });
  assert.deepEqual(f.watcher.step(), { action: 'idle', reason: 'replaced' });
});

test('06 AC-33, AC-69: a refresh replaces a silently stopped watcher without another watcher write', () => {
  const f = offFixture('refresh-off');
  planDesktopKeepWarm(f.e.home, { baseId: f.baseId, until: 'no', now: f.clock.t });
  f.clock.t = localTime(15, 5);
  assert.deepEqual(f.watcher.step(), { action: 'idle', reason: 'off' });
  startDesktopBase(f.e.home, f.e.ctx().config, {
    project: f.e.project,
    model: 'claude-opus-5-5',
    sessionId: 'sess-refresh-off',
    now: f.clock.t,
  });
  const saved = f.reg.get(f.baseId);
  assert.equal(saved?.status, 'replaced');
  assert.equal(saved?.keepWarm?.state, 'replaced');
  f.clock.t = localTime(15, 10);
  assert.deepEqual(f.watcher.step(), { action: 'idle', reason: 'replaced' });
  assert.deepEqual(f.reg.get(f.baseId), saved);
});
