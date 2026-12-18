import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DesktopBaseRegistry, recordKeepWarmSession, saveDesktopPluginSettings, startDesktopBase } from '../src/desktop-base.js';
import { handoffProjectKey, handoffsRoot, projectHandoffDir } from '../src/handoff.js';
import { readHandoffRecords, recordsDir } from '../src/records.js';
import { formatHandoffLine } from '../src/statusline.js';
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

// Group B: terminal warning (FR-05.4)

const usage = (read: number, write: number, input: number) => ({
  context_window: { current_usage: { cache_read_input_tokens: read, cache_creation_input_tokens: write, input_tokens: input, output_tokens: 10 } },
});

test('08 AC-07: the terminal status line warns at the threshold', () => {
  const e = setup();
  saveDesktopPluginSettings(e.home, { keepAwake: true, handoffWarnAt: 150_000 });
  const r = e.cli(['statusline'], TERMINAL, JSON.stringify(usage(140_000, 9_000, 1_500)));
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /context ~151K, hand-off point ~150K/);
  assert.match(r.stdout, /same task: \/faber-handoff, then \/clear and \/faber-continue; new task: \/clear/);
});

test('08 AC-08: the terminal status line below the threshold or without usage shows no warning', () => {
  const e = setup();
  saveDesktopPluginSettings(e.home, { keepAwake: true, handoffWarnAt: 150_000 });
  const below = e.cli(['statusline'], TERMINAL, JSON.stringify(usage(110_000, 9_000, 1_000)));
  assert.equal(below.stdout.trim(), 'context ~120K of ~150K');
  assert.equal(e.cli(['statusline'], TERMINAL, JSON.stringify({ context_window: {} })).stdout, '');
  assert.equal(e.cli(['statusline'], TERMINAL, JSON.stringify(usage(0, 0, 0))).stdout, '', 'zeros after /compact count as no usage');
  assert.equal(formatHandoffLine(null, null), '');
  saveDesktopPluginSettings(e.home, { keepAwake: true, handoffWarnAt: 100_000 });
  assert.match(e.cli(['statusline'], TERMINAL, JSON.stringify(usage(100_000, 4_000, 1_000))).stdout, /faber-handoff/);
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

test('08 AC-16, AC-19 to AC-21 (skill text): the README and skills say when to move on, what to leave out, and when files go', () => {
  // The README keeps the short version; the details live in the user guide it links to.
  const readme = ['README.md', 'docs/guide.md'].map((f) => fs.readFileSync(path.join(REPO_ROOT, f), 'utf8')).join('\n');
  assert.match(readme, /New task: new fork/);
  assert.match(readme, /at the session's hand-off point: summarize and move on/);
  assert.match(readme, /computes the point for each session/);
  assert.match(readme, /On Haiku 5\.5 it stays at 95K/);
  assert.match(readme, /never includes the files every new session already has from cache/);
  assert.match(readme, /desktop `\/compact` row is reasoning, not yet measured/);
  const handoff = fs.readFileSync(path.join(REPO_ROOT, 'plugin', 'skills', 'faber-handoff', 'SKILL.md'), 'utf8');
  assert.match(handoff, /removed after 7 days/);
  assert.match(handoff, /Write nothing/);
  const cont = fs.readFileSync(path.join(REPO_ROOT, 'plugin', 'skills', 'faber-continue', 'SKILL.md'), 'utf8');
  assert.match(cont, /Only after the `Read` succeeded/);
  assert.match(cont, /do not\*\* remove the file/);
  assert.match(cont, /\(cont\.\)/);
});

// Feature 06 FR-05.6: the band's hand-off warning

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

test('06 AC-57: the band warns when a fork\'s context reaches the hand-off threshold', async () => {
  const mod = await band();
  const text = mod.formatStatusBand({ base: forkBase(150_500), kind: 'fork', sessionId: 'fork-s' });
  assert.match(text, /context ~151K, hand-off point ~150K: same task: \/faber-handoff, then fork the base and run \/faber-continue; new task: fork the base/);
});

test('06 AC-58: no warning below the threshold, without usage, or in the base', async () => {
  const mod = await band();
  assert.doesNotMatch(mod.formatStatusBand({ base: forkBase(120_000), kind: 'fork', sessionId: 'fork-s' }), /faber-handoff/);
  assert.doesNotMatch(mod.formatStatusBand({ base: forkBase(null), kind: 'fork', sessionId: 'fork-s' }), /faber-handoff|context ~/);
  const inBase = mod.formatStatusBand({ base: forkBase(120_000), kind: 'base', sessionId: 'base-s' });
  assert.doesNotMatch(inBase, /faber-handoff|context ~/);
});

test('06 AC-59: the hand-off threshold follows the plugin setting', async () => {
  const mod = await band();
  const e = setup();
  saveDesktopPluginSettings(e.home, { keepAwake: true, handoffWarnAt: 100_000 });
  const records = path.join(e.home, 'desktop-bases.json');
  fs.writeFileSync(records, JSON.stringify({ bases: [forkBase(105_000)] }));
  const host = {
    fs: { read: async (p: string) => fs.readFileSync(p, 'utf8') },
    env: { get: async () => undefined },
    session: { id: async () => 'fork-s', cwd: async () => e.project },
  };
  const text = await mod.renderStatusBand(host, {}, { recordsPath: records });
  assert.match(text, /context ~105K, hand-off point ~100K: same task: \/faber-handoff/);
  assert.match(text, /set in settings/);
});

test('06 AC-65: a base with no packet shows the warning, naming the morning base', async () => {
  const mod = await band();
  const text = mod.formatStatusBand({ base: forkBase(120_000, { packet: false }), kind: 'base', sessionId: 'base-s' });
  assert.match(text, /context ~160K, hand-off point ~150K: same task: \/faber-handoff, then fork the project's morning base/);
});

test('06 AC-66: the warning uses the last request, not the session\'s totals', async () => {
  const mod = await band();
  const text = mod.formatStatusBand({ base: forkBase(90_000), kind: 'fork', sessionId: 'fork-s' });
  assert.match(text, /context ~90K/);
  assert.doesNotMatch(text, /faber-handoff/);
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

// Group E: hand-off records (FR-07)

/** Every record line of the cache home that is a hand-off record, as raw text and parsed. */
function handoffLines(e: Env): string[] {
  let names: string[] = [];
  try {
    names = fs.readdirSync(recordsDir(e.home)).filter((n) => n.endsWith('.jsonl'));
  } catch {
    return [];
  }
  return names
    .flatMap((n) => fs.readFileSync(path.join(recordsDir(e.home), n), 'utf8').split('\n'))
    .filter((l) => l.includes('"kind":"handoff"'));
}

test('08 AC-48: a new hand-off writes a written record', () => {
  const e = setup();
  const r = e.cli(['handoff', '--project', e.project], { ...TERMINAL, CLAUDE_CODE_SESSION_ID: 'abc-123' });
  assert.equal(r.code, 0, r.stderr);
  const recs = readHandoffRecords(e.home);
  assert.equal(recs.length, 1);
  assert.equal(recs[0].event, 'written');
  assert.equal(recs[0].handoffId, field(r.stdout, 'id'));
  assert.equal(recs[0].surface, 'terminal');
  assert.equal(recs[0].session, 'abc-123');
  assert.equal(recs[0].project, handoffProjectKey(e.home, e.project));
  assert.equal(recs[0].project, path.basename(projectHandoffDir(e.home, e.project)));
});

test('08 AC-49: a continued hand-off writes a continued record with the summary size', () => {
  const e = setup();
  const file = writeHandoff(e, e.project, Date.now() - 60_000);
  fs.writeFileSync(file, 'x'.repeat(9000));
  const id = path.basename(file, '.md');
  const r = e.cli(['handoff', '--done', id, '--project', e.project], { ...TERMINAL, CLAUDE_CODE_SESSION_ID: 'def-456' });
  assert.equal(r.code, 0, r.stderr);
  assert.ok(!fs.existsSync(file));
  const recs = readHandoffRecords(e.home);
  assert.equal(recs.length, 1);
  assert.deepEqual(
    { event: recs[0].event, handoffId: recs[0].handoffId, session: recs[0].session, bytes: recs[0].bytes },
    { event: 'continued', handoffId: id, session: 'def-456', bytes: 9000 },
  );
});

test('08 AC-50: a record holds no text, path or odd session ID', () => {
  const e = setup();
  const odd = { ...TERMINAL, CLAUDE_CODE_SESSION_ID: 'a/b c' };
  const r = e.cli(['handoff', '--project', e.project], odd);
  assert.equal(r.code, 0, r.stderr);
  const file = field(r.stdout, 'path');
  fs.writeFileSync(file, '# task\nthe secret plan\n');
  assert.equal(e.cli(['handoff', '--done', file, '--project', e.project], odd).code, 0);
  const lines = handoffLines(e);
  assert.equal(lines.length, 2);
  for (const l of lines) {
    assert.ok(!l.includes('secret plan'));
    assert.ok(!l.includes(file));
    assert.ok(!l.includes(e.home));
    assert.ok(!l.includes(e.project));
    assert.equal(JSON.parse(l).session, null);
  }
});

test('08 AC-51: read-only and clean-up calls write no record', () => {
  const e = setup();
  const old = writeHandoff(e, e.project, Date.now() - 8 * 24 * 60 * 60_000, 'aaaa');
  const today = writeHandoff(e, e.project, Date.now() - 60_000, 'bbbb');
  const r = e.cli(['handoff', '--latest', '--project', e.project], TERMINAL);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(r.stdout.trim(), today);
  assert.ok(!fs.existsSync(old), 'the 8-day-old file went in the clean-up');
  assert.equal(e.cli(['handoff', '--id', path.basename(today, '.md'), '--project', e.project], TERMINAL).code, 0);
  assert.deepEqual(handoffLines(e), []);
});

test('08 AC-52: a failed append warns and the hand-off goes on', () => {
  const e = setup();
  fs.mkdirSync(e.home, { recursive: true });
  fs.writeFileSync(recordsDir(e.home), 'not a folder');
  const r = e.cli(['handoff', '--project', e.project], TERMINAL);
  assert.equal(r.code, 0, r.stderr);
  assert.ok(field(r.stdout, 'path'));
  assert.equal(field(r.stdout, 'leave out'), 'AGENTS.md, docs/master-prd.md');
  const warnings = r.stderr.split('\n').filter((l) => /warning: could not write the hand-off record/.test(l));
  assert.equal(warnings.length, 1, r.stderr);
});

test('08 AC-53: other readers skip hand-off records', () => {
  const e = setup();
  assert.equal(e.cli(['run', '--project', e.project, 'task A']).code, 0);
  assert.equal(e.cli(['run', '--project', e.project, 'task B']).code, 0);
  baseIn(e, 'base-53');
  const views = () =>
    [['stats', '--today'], ['stats'], ['status'], ['doctor'], ['report', '--print']].map((args) => {
      const r = e.cli(args, TERMINAL);
      // Times and the report's own file name change between calls; everything else must not.
      return r.stdout.replace(/\d{4}-\d{2}-\d{2}T[\d:.]+Z/g, 'T').replace(/\b\d{1,2}:\d{2}(:\d{2})?\b/g, 'HH:MM').replace(/report-[\w-]+/g, 'report');
    });
  const before = views();
  const w = e.cli(['handoff', '--project', e.project], { ...TERMINAL, CLAUDE_CODE_SESSION_ID: 'w-1' });
  assert.equal(w.code, 0, w.stderr);
  fs.writeFileSync(field(w.stdout, 'path'), '# a task\n');
  const w2 = e.cli(['handoff', '--project', e.project], TERMINAL);
  assert.equal(w2.code, 0, w2.stderr);
  const d = e.cli(['handoff', '--done', field(w.stdout, 'id'), '--project', e.project], TERMINAL);
  assert.equal(d.code, 0, d.stderr);
  assert.equal(readHandoffRecords(e.home).length, 3);
  assert.deepEqual(views(), before);
  assert.equal(e.records().filter((r) => (r as { kind: string }).kind === 'handoff').length, 0);
});

test('08 AC-54: a refused hand-off writes no record', () => {
  const e = setup();
  baseIn(e, 'base-54');
  const r = e.cli(['handoff', '--project', e.project], desktop('base-54'));
  assert.equal(r.code, 1);
  const r2 = e.cli(['handoff', '--done', 'not-a-handoff', '--project', e.project], TERMINAL);
  assert.equal(r2.code, 1);
  assert.deepEqual(handoffLines(e), []);
});
