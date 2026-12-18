import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DesktopBaseRegistry, recordKeepWarmSession, saveDesktopPluginSettings, startDesktopBase } from '../src/desktop-base.js';
import { handoffsRoot, projectHandoffDir } from '../src/handoff.js';
import { formatContextLine, statuslineDir } from '../src/statusline.js';
import { Env, setup } from './helpers.js';

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');
const MOD_PATH = path.join(REPO_ROOT, 'plugin', 'hooks', 'status-band.mjs');

/** A terminal session: no desktop app, no session ID unless given. */
const TERMINAL = { CLAUDE_CODE_SESSION_ID: '', CLAUDE_CODE_DESKTOP_APP_VERSION: '', CLAUDE_CODE_ENTRYPOINT: 'cli' };
const desktop = (sessionId: string) => ({ ...TERMINAL, CLAUDE_CODE_SESSION_ID: sessionId, CLAUDE_CODE_DESKTOP_APP_VERSION: '1.0.0' });

function handoffName(atMs: number, tag = 'abcd'): string {
  const d = new Date(atMs);
  const p = (n: number) => String(n).padStart(2, '0');
  return `handoff-${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}-${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}-${tag}.md`;
}

function writeHandoff(e: Env, projectDir: string, atMs: number, tag = 'abcd'): string {
  const dir = projectHandoffDir(e.home, projectDir);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, handoffName(atMs, tag));
  fs.writeFileSync(file, '# a task\n');
  return file;
}

function field(stdout: string, name: string): string {
  const line = stdout.split('\n').find((l) => l.startsWith(`${name}: `));
  assert.ok(line, `missing "${name}:" in\n${stdout}`);
  return line.slice(name.length + 2);
}

function baseIn(e: Env, sessionId: string, model = 'claude-opus-5-5') {
  return startDesktopBase(e.home, e.ctx().config, { project: e.project, model, sessionId, hostSessionId: `local_${sessionId}` });
}

// Group A: hand-off command (FR-01)

test('08 AC-01: the hand-off command gives a file path and the leave-out list', () => {
  const e = setup();
  const res = baseIn(e, 'base-01');
  new DesktopBaseRegistry(e.home).update(res.base.id, (b) => {
    b.forkSessionIds = ['fork-01'];
  });
  const r = e.cli(['handoff', '--project', e.project], desktop('fork-01'));
  assert.equal(r.code, 0, r.stderr);
  const file = field(r.stdout, 'path');
  assert.equal(path.dirname(file), projectHandoffDir(e.home, e.project));
  assert.ok(file.startsWith(handoffsRoot(e.home)));
  assert.ok(fs.existsSync(path.dirname(file)), 'the folder is created');
  assert.ok(!fs.existsSync(file), 'the file is not created');
  assert.equal(field(r.stdout, 'leave out'), 'AGENTS.md, docs/master-prd.md');
  assert.match(field(r.stdout, 'next step'), /fork the base \(not this session\), then run \/faber-continue/);
});

test('08 AC-02: the hand-off command in the desktop base is refused and creates nothing', () => {
  const e = setup();
  baseIn(e, 'base-02');
  const r = e.cli(['handoff', '--project', e.project], desktop('base-02'));
  assert.equal(r.code, 1);
  assert.match(r.stderr, /base needs no hand-off/);
  assert.equal(r.stdout, '');
  assert.ok(!fs.existsSync(handoffsRoot(e.home)), 'no handoffs folder');
});

test('08 AC-03: the latest option gives the newest hand-off of the project and keeps it', () => {
  const e = setup();
  const day = Date.now() - 60 * 60_000;
  writeHandoff(e, e.project, day - 60 * 60_000, 'aaaa');
  const newest = writeHandoff(e, e.project, day, 'bbbb');
  writeHandoff(e, path.join(e.root, 'other'), day + 30 * 60_000, 'cccc');
  const r = e.cli(['handoff', '--latest', '--project', e.project], TERMINAL);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.stdout.trim(), newest);
  assert.ok(fs.existsSync(newest));
});

test('08 AC-04: the latest option without a hand-off says so', () => {
  const e = setup();
  const r = e.cli(['handoff', '--latest', '--project', e.project], TERMINAL);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /there is no hand-off for this project/);
  assert.equal(r.stdout, '');
});

for (const [label, args] of [
  ['handoff --latest', ['handoff', '--latest']],
  ['desktop-base', ['desktop-base', '--model', 'claude-opus-5-5']],
  ['open --print', ['open', '--print']],
] as const) {
  test(`08 AC-05: hand-off files older than 7 days are removed by ${label}`, () => {
    const e = setup();
    const other = path.join(e.root, 'other');
    const day = 24 * 60 * 60_000;
    const old1 = writeHandoff(e, e.project, Date.now() - 8 * day, 'aaaa');
    const old2 = writeHandoff(e, other, Date.now() - 8 * day, 'bbbb');
    const new1 = writeHandoff(e, e.project, Date.now() - 2 * day, 'cccc');
    const new2 = writeHandoff(e, other, Date.now() - 2 * day, 'dddd');
    const r = e.cli([...args, '--project', e.project], TERMINAL);
    assert.equal(r.code, 0, r.stderr);
    assert.ok(!fs.existsSync(old1) && !fs.existsSync(old2), 'both 8-day-old files are gone');
    assert.ok(fs.existsSync(new1) && fs.existsSync(new2), 'both 2-day-old files stay');
  });
}

test('08 AC-06: the hand-off command works in a terminal session with no desktop base', () => {
  const e = setup();
  const r = e.cli(['handoff', '--project', e.project], { ...TERMINAL, CLAUDE_CODE_SESSION_ID: 'term-06' });
  assert.equal(r.code, 0, r.stderr);
  assert.ok(field(r.stdout, 'path').endsWith('.md'));
  assert.equal(field(r.stdout, 'leave out'), 'AGENTS.md, docs/master-prd.md');
  assert.match(field(r.stdout, 'next step'), /^run \/clear, then \/faber-continue/);
});

test('08 AC-13: the id option gives the named hand-off', () => {
  const e = setup();
  const at = Date.now() - 2 * 60 * 60_000;
  const ten = writeHandoff(e, e.project, at, 'aaaa');
  const eleven = writeHandoff(e, e.project, at + 60 * 60_000, 'bbbb');
  const r = e.cli(['handoff', '--id', path.basename(ten, '.md'), '--project', e.project], TERMINAL);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.stdout.trim(), ten);
  assert.ok(fs.existsSync(ten) && fs.existsSync(eleven));
});

test('08 AC-17: a long session kept warm with no packet can hand off to a fork of the morning base', () => {
  const e = setup();
  const morning = baseIn(e, 'morning-17');
  recordKeepWarmSession(e.home, { project: e.project, model: 'claude-opus-5-5' }, { CLAUDE_CODE_SESSION_ID: 'long-17' } as NodeJS.ProcessEnv);
  const r = e.cli(['handoff', '--project', e.project, '--json'], desktop('long-17'));
  assert.equal(r.code, 0, r.stderr);
  const plan = JSON.parse(r.stdout) as { morningBase: { id: string } | null; nextStep: string };
  assert.equal(plan.morningBase?.id, morning.base.id);
  assert.match(plan.nextStep, /fork the morning base .* \(not this session\), then run \/faber-continue/);

  // With no morning base on that model it says to start one first.
  const e2 = setup();
  baseIn(e2, 'morning-other', 'claude-sonnet-5-5');
  recordKeepWarmSession(e2.home, { project: e2.project, model: 'claude-opus-5-5' }, { CLAUDE_CODE_SESSION_ID: 'long-17b' } as NodeJS.ProcessEnv);
  const r2 = e2.cli(['handoff', '--project', e2.project], desktop('long-17b'));
  assert.equal(r2.code, 0, r2.stderr);
  assert.match(field(r2.stdout, 'next step'), /no morning base .* start one with \/faber-cache-base/);
});

test('08 AC-18: the done option removes only the named hand-off of the project', () => {
  const e = setup();
  const at = Date.now() - 2 * 60 * 60_000;
  const ten = writeHandoff(e, e.project, at, 'aaaa');
  const eleven = writeHandoff(e, e.project, at + 60 * 60_000, 'bbbb');
  const foreign = writeHandoff(e, path.join(e.root, 'other'), at, 'cccc');
  const r = e.cli(['handoff', '--done', path.basename(ten, '.md'), '--project', e.project], TERMINAL);
  assert.equal(r.code, 0, r.stderr);
  assert.ok(!fs.existsSync(ten));
  assert.ok(fs.existsSync(eleven));
  const r2 = e.cli(['handoff', '--done', foreign, '--project', e.project], TERMINAL);
  assert.equal(r2.code, 1);
  assert.match(r2.stderr, /not a hand-off of this project/);
  assert.ok(fs.existsSync(foreign));
});

test('08 AC-20 (command half): after --done, --latest says there is no hand-off', () => {
  const e = setup();
  const only = writeHandoff(e, e.project, Date.now() - 60_000);
  assert.equal(e.cli(['handoff', '--done', only, '--project', e.project], TERMINAL).code, 0);
  const r = e.cli(['handoff', '--latest', '--project', e.project], TERMINAL);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /no hand-off/);
});

// Group B: terminal context size (FR-05.4); the hand-off warning was removed (OQ-04)

const usage = (read: number, write: number, input: number) => ({
  context_window: { current_usage: { cache_read_input_tokens: read, cache_creation_input_tokens: write, input_tokens: input, output_tokens: 10 } },
});

test('08 AC-07: the terminal status line shows the context size and no hand-off warning', () => {
  const e = setup();
  const r = e.cli(['statusline'], TERMINAL, JSON.stringify(usage(140_000, 9_000, 1_500)));
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.stdout.trim(), 'context ~151K');
});

test('08 AC-08: the terminal status line without usage prints nothing', () => {
  const e = setup();
  assert.equal(e.cli(['statusline'], TERMINAL, JSON.stringify({ context_window: {} })).stdout, '');
  assert.equal(e.cli(['statusline'], TERMINAL, JSON.stringify(usage(0, 0, 0))).stdout, '', 'zeros after /compact count as no usage');
  assert.equal(formatContextLine(null), '');
});

test('08 AC-48: a handoffWarnAt setting has no effect, and the status line writes no session file', () => {
  const e = setup();
  fs.writeFileSync(path.join(e.home, 'desktop-plugin.json'), JSON.stringify({ keepAwake: true, handoffWarnAt: 100_000 }));
  const input = { session_id: 'term-1', prompt_cache: { requests: 3 }, ...usage(149_000, 1_000, 500) };
  const r = e.cli(['statusline'], TERMINAL, JSON.stringify(input));
  assert.equal(r.stdout.trim(), 'context ~151K');
  assert.equal(fs.existsSync(statuslineDir(e.home)), false);
});

test('08 AC-28: old terminal session files are cleaned up, nothing else', () => {
  const e = setup();
  const dir = statuslineDir(e.home);
  fs.mkdirSync(dir, { recursive: true });
  const old = path.join(dir, 'old-1.json');
  const fresh = path.join(dir, 'new-1.json');
  const other = path.join(dir, 'notes.txt');
  for (const f of [old, fresh, other]) fs.writeFileSync(f, '{}');
  const eightDays = (Date.now() - 8 * 24 * 3600 * 1000) / 1000;
  fs.utimesSync(old, eightDays, eightDays);
  fs.utimesSync(other, eightDays, eightDays);
  e.cli(['handoff', '--latest', '--project', e.project], TERMINAL);
  assert.equal(fs.existsSync(old), false);
  assert.equal(fs.existsSync(fresh), true);
  assert.equal(fs.existsSync(other), true);
});

function openSettings(stdout: string): Record<string, unknown> | null {
  const m = /--settings '([^']*)'/.exec(stdout) ?? /--settings (\S+)/.exec(stdout);
  return m ? (JSON.parse(m[1]) as Record<string, unknown>) : null;
}

test('08 AC-09: open sets the status line for its own session only', () => {
  const e = setup();
  const settingsFile = path.join(e.env.CLAUDE_CONFIG_DIR, 'settings.json');
  const before = fs.readFileSync(settingsFile, 'utf8');
  const r = e.cli(['open', '--project', e.project, '--print'], TERMINAL);
  assert.equal(r.code, 0, r.stderr);
  // Feature 11 FR-07.2: the command names the terminal base's key, so the band can show it.
  const line = openSettings(r.stdout)?.statusLine as { type: string; command: string } | undefined;
  assert.equal(line?.type, 'command');
  assert.match(line?.command ?? '', /^faber-cache statusline --terminal-key [0-9a-f]{20}$/);
  assert.equal(fs.readFileSync(settingsFile, 'utf8'), before);
});

test('08 AC-10: open keeps the developer\'s own status line', () => {
  const e = setup();
  const settingsFile = path.join(e.env.CLAUDE_CONFIG_DIR, 'settings.json');
  fs.writeFileSync(settingsFile, JSON.stringify({ excludeDynamicSystemPromptSections: true, statusLine: { type: 'command', command: 'my-line' } }));
  const r = e.cli(['open', '--project', e.project, '--print'], TERMINAL);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(openSettings(r.stdout)?.statusLine, undefined);
  assert.doesNotMatch(r.stdout, /statusline/);
});

// Group C: packaging and docs (FR-04, FR-06)

test('08 AC-15: both skills ship in the one plugin, which says it serves both surfaces', () => {
  for (const skill of ['faber-handoff', 'faber-continue']) {
    const file = path.join(REPO_ROOT, 'plugin', 'skills', skill, 'SKILL.md');
    assert.match(fs.readFileSync(file, 'utf8'), new RegExp(`^---\\nname: ${skill}\\n`));
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'plugin', '.claude-plugin', 'plugin.json'), 'utf8')) as { description: string };
  assert.match(manifest.description, /terminal and the desktop app/);
});

test('08 AC-16, AC-19 to AC-21 (skill text): the README and skills say when a hand-off fits, what to leave out, and when files go, with no saving claimed', () => {
  // The README keeps the short version; the details live in the user guide it links to.
  const readme = ['README.md', 'docs/guide.md'].map((f) => fs.readFileSync(path.join(REPO_ROOT, f), 'utf8')).join('\n');
  assert.match(readme, /New task: new fork/);
  assert.match(readme, /Same task, fresh session: hand it off/);
  assert.match(readme, /holds the project files whole/);
  assert.match(readme, /should stay in its session/);
  assert.match(readme, /never includes the files every new session already has from cache/);
  assert.match(readme, /\*\*Do not use it\*\* \(measured/);
  // 08 NG-06: no hand-off point and no saving claimed.
  assert.doesNotMatch(readme, /at the session.s hand-off point|paid for themselves|hand off each time the warning shows|cost curve is flat/);
  const handoff = fs.readFileSync(path.join(REPO_ROOT, 'plugin', 'skills', 'faber-handoff', 'SKILL.md'), 'utf8');
  assert.match(handoff, /removed after 7 days/);
  assert.match(handoff, /Write nothing/);
  const cont = fs.readFileSync(path.join(REPO_ROOT, 'plugin', 'skills', 'faber-continue', 'SKILL.md'), 'utf8');
  assert.match(cont, /Only after the `Read` succeeded/);
  assert.match(cont, /do not\*\* remove the file/);
  assert.match(cont, /\(cont\.\)/);
});

// Feature 06 FR-05.6: the band's context size (no hand-off warning since feature 08 OQ-04)

interface BandMod {
  formatStatusBand: (opts: Record<string, unknown>) => string;
  renderStatusBand: (host: unknown, e: unknown, options?: Record<string, unknown>) => Promise<string>;
}

async function band(): Promise<BandMod> {
  return (await import(pathToFileURL(MOD_PATH).href)) as BandMod;
}

function forkBase(lastRequestSize: number | null, extra: Record<string, unknown> = {}) {
  return {
    id: 'b1',
    sessionId: 'base-s',
    status: 'current',
    startedAt: new Date().toISOString(),
    forkSessionIds: ['fork-s'],
    keepWarm: { enabled: false, state: 'off', pings: 0 },
    sessionUsage: {
      'fork-s': { firstRead: 60_000, read: 400_000, write: 20_000, input: 100, lastRequestAt: new Date().toISOString(), lastRequestSize },
      'base-s': { firstRead: 0, read: 10_000, write: 60_000, input: 10, lastRequestAt: new Date().toISOString(), lastRequestSize: 160_000 },
    },
    ...extra,
  };
}

test('06 AC-57: the band shows a fork\'s context size with no hand-off warning', async () => {
  const mod = await band();
  const text = mod.formatStatusBand({ base: forkBase(150_500), kind: 'fork', sessionId: 'fork-s' });
  assert.match(text, /context ~151K/);
  assert.doesNotMatch(text, /hand-off|faber-handoff| of ~/);
});

test('06 AC-58: no context part without usage or in a base with a packet', async () => {
  const mod = await band();
  assert.doesNotMatch(mod.formatStatusBand({ base: forkBase(null), kind: 'fork', sessionId: 'fork-s' }), /context ~/);
  assert.doesNotMatch(mod.formatStatusBand({ base: forkBase(120_000), kind: 'base', sessionId: 'base-s' }), /context ~/);
});

test('06 AC-59: a handoffWarnAt setting has no effect', async () => {
  const mod = await band();
  const e = setup();
  fs.writeFileSync(path.join(e.home, 'desktop-plugin.json'), JSON.stringify({ keepAwake: true, handoffWarnAt: 100_000 }));
  const records = path.join(e.home, 'desktop-bases.json');
  fs.writeFileSync(records, JSON.stringify({ bases: [forkBase(105_000)] }));
  const host = {
    fs: { read: async (p: string) => fs.readFileSync(p, 'utf8') },
    env: { get: async () => undefined },
    session: { id: async () => 'fork-s', cwd: async () => e.project },
  };
  const text = await mod.renderStatusBand(host, {}, { recordsPath: records });
  assert.match(text, /context ~105K/);
  assert.doesNotMatch(text, /hand-off|faber-handoff/);
});

test('06 AC-65: a base with no packet shows its context size', async () => {
  const mod = await band();
  const text = mod.formatStatusBand({ base: forkBase(120_000, { packet: false }), kind: 'base', sessionId: 'base-s' });
  assert.match(text, /context ~160K/);
  assert.doesNotMatch(text, /hand-off|faber-handoff/);
});

test('06 AC-66: the context size uses the last request, not the session\'s totals', async () => {
  const mod = await band();
  assert.match(mod.formatStatusBand({ base: forkBase(90_000), kind: 'fork', sessionId: 'fork-s' }), /context ~90K/);
});

test('08 FR-01.3: a fork in another git worktree of the same repository finds the hand-off', () => {
  const e = setup();
  const repo = path.join(e.root, 'repo');
  const wt = path.join(repo, '.claude', 'worktrees', 'fork-b');
  fs.mkdirSync(path.join(repo, '.git', 'worktrees', 'fork-b'), { recursive: true });
  fs.mkdirSync(wt, { recursive: true });
  fs.writeFileSync(path.join(wt, '.git'), `gitdir: ${path.join(repo, '.git', 'worktrees', 'fork-b')}\n`);
  assert.equal(projectHandoffDir(e.home, wt), projectHandoffDir(e.home, repo));
  assert.notEqual(projectHandoffDir(e.home, repo), projectHandoffDir(e.home, e.project));
});
