import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { execFileSync } from 'node:child_process';
import { status } from '../src/core.js';
import {
  DesktopBaseRegistry,
  MAX_DESKTOP_CHUNK_BYTES,
  MAX_DESKTOP_CHUNK_LINES,
  startDesktopBase,
} from '../src/desktop-base.js';
import { setup } from './helpers.js';

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');
const PLUGIN_DIR = path.join(REPO_ROOT, 'plugin');
const SKILL_FILE = path.join(PLUGIN_DIR, 'skills', 'faber-cache-base', 'SKILL.md');
const MANIFEST_FILE = path.join(PLUGIN_DIR, '.claude-plugin', 'plugin.json');

// Group A: Plugin (FR-01)

test('06 AC-01: installing the plugin gives the faber-cache-base skill', () => {
  assert.ok(fs.existsSync(MANIFEST_FILE), 'plugin manifest must exist');
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_FILE, 'utf8')) as Record<string, unknown>;
  assert.equal(manifest.name, 'faber-cache-desktop');
  assert.equal(typeof manifest.version, 'string');

  assert.ok(fs.existsSync(SKILL_FILE), 'faber-cache-base SKILL.md must exist');
  const skill = fs.readFileSync(SKILL_FILE, 'utf8');
  assert.match(skill, /^---\n[\s\S]*name:\s*faber-cache-base[\s\S]*---/);

  // Simulate installing the plugin into a user plugins directory and check availability.
  const e = setup();
  const installedDir = path.join(path.dirname(e.home), 'plugins', 'faber-cache-desktop');
  fs.cpSync(PLUGIN_DIR, installedDir, { recursive: true });
  assert.ok(fs.existsSync(path.join(installedDir, 'skills', 'faber-cache-base', 'SKILL.md')));
});

test('06 AC-02: the skill without faber-cache names the install command and records nothing', () => {
  const skill = fs.readFileSync(SKILL_FILE, 'utf8');
  // Feature 09 FR-07.2: the check is the command itself, which works in every shell.
  assert.match(skill, /faber-cache --version/);
  assert.match(skill, /npm install -g @fabersep\/cache/);
  assert.match(skill, /stop immediately/i);

  // Verify that when faber-cache is not on PATH, checking for it fails and no base is recorded.
  const e = setup();
  let found = true;
  try {
    execFileSync('faber-cache', ['--version'], { env: { PATH: path.join(e.root, 'nonexistent') }, stdio: 'pipe' });
  } catch {
    found = false;
  }
  assert.equal(found, false);
  const reg = new DesktopBaseRegistry(e.home);
  assert.equal(reg.forProject(e.project).length, 0);
});

test('06 AC-31: removing the plugin keeps the records', () => {
  const e = setup();
  const installedDir = path.join(path.dirname(e.home), 'plugins', 'faber-cache-desktop');
  fs.cpSync(PLUGIN_DIR, installedDir, { recursive: true });
  const installedSkill = path.join(installedDir, 'skills', 'faber-cache-base', 'SKILL.md');
  assert.ok(fs.existsSync(installedSkill));

  const res = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-opus-5-5',
    sessionId: 'sess-remove-1',
    hostSessionId: 'local_sess-remove-1',
  });

  // Remove the plugin.
  fs.rmSync(installedDir, { recursive: true, force: true });
  assert.equal(fs.existsSync(installedSkill), false);

  // Records in cache home stay intact and status still shows the base.
  const st = status(e.ctx(), { project: e.project });
  assert.equal(st.desktopBases.length, 1);
  assert.equal(st.desktopBases[0].id, res.base.id);

  const cliRes = e.cli(['status', '--project', e.project]);
  assert.equal(cliRes.code, 0, cliRes.stderr);
  assert.match(cliRes.stdout, new RegExp(res.base.id));
});

// Group B: Morning base (FR-02)

test('06 AC-03: the skill records a base for the project', () => {
  const e = setup();
  const cliRes = e.cli(['desktop-base', '--project', e.project, '--model', 'claude-opus-5-5'], {
    CLAUDE_CODE_SESSION_ID: 'sess-morning-1',
    CLAUDE_CODE_HOST_SESSION_ID: 'local_sess-morning-1',
  });
  assert.equal(cliRes.code, 0, cliRes.stderr);

  const reg = new DesktopBaseRegistry(e.home);
  const bases = reg.forProject(e.project);
  assert.equal(bases.length, 1);
  const b = bases[0];
  assert.equal(b.project, e.project);
  assert.equal(b.model, 'claude-opus-5-5');
  assert.equal(b.modelSource, 'session');
  assert.ok(b.id.length > 0);
  assert.ok(b.packetHash.length > 0);
  assert.ok(!Number.isNaN(Date.parse(b.startedAt)));
  assert.equal(b.sessionId, 'sess-morning-1');
  assert.equal(b.hostSessionId, 'local_sess-morning-1');

  const stCli = e.cli(['status', '--project', e.project]);
  assert.equal(stCli.code, 0, stCli.stderr);
  assert.match(stCli.stdout, new RegExp(b.id));
  assert.match(stCli.stdout, /claude-opus-5-5 \(reported by session\)/);
  assert.match(stCli.stdout, new RegExp(b.packetHash));
});

test('06 AC-14 (05 AC-55): an interrupted base load stays an unconfirmed start', () => {
  const e = setup();
  const res = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-sonnet-5-5',
    sessionId: 'sess-interrupted',
    hostSessionId: 'local_sess-interrupted',
  });

  // Session closed before its first reply: record remains unconfirmed.
  const st = status(e.ctx(), { project: e.project });
  assert.equal(st.desktopBases.length, 1);
  assert.equal(st.desktopBases[0].id, res.base.id);
  assert.equal(st.desktopBases[0].confirmed, false);

  const stCli = e.cli(['status', '--project', e.project]);
  assert.equal(stCli.code, 0, stCli.stderr);
  assert.match(stCli.stdout, /started \(not confirmed\)/i);
  assert.doesNotMatch(stCli.stdout, /confirmed cache/i);
});

test('06 AC-21: the desktop packet leaves out the files the app already loads', () => {
  const e = setup();
  // Use default FaberSEP packet (no narrowed test override).
  const cfgPath = path.join(e.home, 'config.json');
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { projects: Record<string, { packet?: string[] }> };
  delete cfg.projects[e.project].packet;
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2));

  // Create a FaberSEP project with CLAUDE.md importing AGENTS.md and a memory index, plus master PRD and architecture.
  const memFile = path.join(e.project, 'MEMORY.md');
  fs.writeFileSync(memFile, '# Memory Index\nUNIQUE_MEMORY_BODY_MARKER\n');
  fs.writeFileSync(path.join(e.project, 'AGENTS.md'), '# Agents\nUNIQUE_AGENTS_BODY_MARKER\n');
  fs.writeFileSync(
    path.join(e.project, 'CLAUDE.md'),
    '# Claude\nUNIQUE_CLAUDE_BODY_MARKER\n@AGENTS.md\n@MEMORY.md\n',
  );
  fs.writeFileSync(path.join(e.project, 'docs', 'master-prd.md'), '# Master PRD\nUNIQUE_PRD_BODY_MARKER\n');
  fs.writeFileSync(path.join(e.project, 'docs', 'architecture.md'), '# Architecture\nUNIQUE_ARCH_BODY_MARKER\n');

  const res = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-opus-5-5',
  });

  assert.deepEqual(res.packetFiles, ['docs/master-prd.md', 'docs/architecture.md']);
  assert.ok(res.appLoadedFiles.includes('CLAUDE.md'));
  assert.ok(res.appLoadedFiles.includes('AGENTS.md'));
  assert.ok(res.appLoadedFiles.includes('MEMORY.md'));

  // Rendered files read with Read hold master PRD and architecture only, never duplicating app-loaded bodies.
  const combined = res.chunkFiles.map((f) => fs.readFileSync(f, 'utf8')).join('\n');
  assert.match(combined, /UNIQUE_PRD_BODY_MARKER/);
  assert.match(combined, /UNIQUE_ARCH_BODY_MARKER/);
  assert.doesNotMatch(combined, /UNIQUE_CLAUDE_BODY_MARKER/);
  assert.doesNotMatch(combined, /UNIQUE_AGENTS_BODY_MARKER/);
  assert.doesNotMatch(combined, /UNIQUE_MEMORY_BODY_MARKER/);

  // Header lists which files were loaded by the app and which came from the packet.
  assert.match(combined, /Loaded by the app.*AGENTS\.md/);
  assert.match(combined, /Loaded by the app.*CLAUDE\.md/);
  assert.match(combined, /Loaded by the app.*MEMORY\.md/);
  assert.match(combined, /Packet files: docs\/master-prd\.md, docs\/architecture\.md/);
});

test('06 AC-30: the base command prints only a list of packet files, each readable in one call', () => {
  const e = setup();
  const cfgPath = path.join(e.home, 'config.json');
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { projects: Record<string, { packet?: string[] }> };
  cfg.projects[e.project].packet = ['AGENTS.md', 'docs/master-prd.md', 'docs/architecture.md'];
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2));

  // Build a ~37K-token (~148 KB) desktop packet across master PRD and architecture.
  const line = 'This is a stable architecture requirement line for the desktop packet test.\n';
  const bigPrd = '# Master PRD\n' + line.repeat(1000); // ~76 KB
  const bigArch = '# Architecture\n' + line.repeat(1000); // ~76 KB
  fs.writeFileSync(path.join(e.project, 'docs', 'master-prd.md'), bigPrd);
  fs.writeFileSync(path.join(e.project, 'docs', 'architecture.md'), bigArch);

  const cliRes = e.cli(['desktop-base', '--project', e.project, '--model', 'claude-opus-5-5']);
  assert.equal(cliRes.code, 0, cliRes.stderr);

  const outputLines = cliRes.stdout.trim().split('\n').filter(Boolean);
  assert.ok(outputLines.length > 1, `expected multiple chunks for ~150 KB packet, got ${outputLines.length}`);

  let totalText = '';
  for (const filePath of outputLines) {
    assert.ok(path.isAbsolute(filePath), `expected only file paths on stdout, got: ${filePath}`);
    assert.ok(fs.existsSync(filePath), `listed chunk file must exist: ${filePath}`);
    const content = fs.readFileSync(filePath, 'utf8');
    const bytes = Buffer.byteLength(content, 'utf8');
    const lineCount = content.split('\n').length;
    assert.ok(bytes <= MAX_DESKTOP_CHUNK_BYTES, `chunk ${filePath} is ${bytes} bytes > ${MAX_DESKTOP_CHUNK_BYTES}`);
    assert.ok(lineCount <= MAX_DESKTOP_CHUNK_LINES + 1, `chunk ${filePath} has ${lineCount} lines > ${MAX_DESKTOP_CHUNK_LINES}`);
    totalText += content;
  }
  assert.match(totalText, /# Master PRD/);
  assert.match(totalText, /# Architecture/);

  // Verify skill instructs calling Read on every listed file.
  const skill = fs.readFileSync(SKILL_FILE, 'utf8');
  assert.match(skill, /Call `Read` on \*\*every\*\* file path printed by `faber-cache desktop-base`/);
});

test('06 AC-32: the skill gives the one-line usage of the base', () => {
  const skill = fs.readFileSync(SKILL_FILE, 'utf8');
  assert.match(
    skill,
    /Fork this base for each task \(keep forks on this base's model and effort\); a new fork inside the hour keeps it warm; a new session without Fork does not use it\./,
  );
});

test('06 AC-33: the skill run again in the same session refreshes the base; another session is never replaced', () => {
  const e = setup();
  const t0900 = Date.parse('2026-12-11T09:00:00.000Z');
  const t1100 = Date.parse('2026-12-11T11:00:00.000Z');

  const first = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-opus-5-5',
    sessionId: 'sess-1',
    hostSessionId: 'local_sess-1',
    now: t0900,
  });
  const other = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-opus-5-5',
    sessionId: 'sess-2',
    hostSessionId: 'local_sess-2',
    now: t0900 + 60_000,
  });
  assert.equal(other.replacedBaseId, null);
  const second = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-opus-5-5',
    sessionId: 'sess-1',
    hostSessionId: 'local_sess-1',
    now: t1100,
  });

  assert.equal(second.replacedBaseId, first.base.id);
  const reg = new DesktopBaseRegistry(e.home);
  assert.equal(reg.isReplaced(first.base.id), true);
  assert.equal(reg.isReplaced(second.base.id), false);
  assert.equal(reg.isReplaced(other.base.id), false);
  assert.equal(reg.get(first.base.id)?.replacedBy, second.base.id);

  const st = status(e.ctx(), { project: e.project });
  assert.equal(st.desktopBases.length, 3);
  const stFirst = st.desktopBases.find((b) => b.id === first.base.id)!;
  const stSecond = st.desktopBases.find((b) => b.id === second.base.id)!;
  assert.equal(stFirst.status, 'replaced');
  assert.equal(stSecond.status, 'current');

  const stCli = e.cli(['status', '--project', e.project]);
  assert.equal(stCli.code, 0, stCli.stderr);
  assert.match(stCli.stdout, new RegExp(`${second.base.id}.*current`));
  assert.match(stCli.stdout, new RegExp(`${other.base.id}.*current`));
  assert.match(stCli.stdout, new RegExp(`${first.base.id}.*replaced`));
});

test('06 AC-34: bases on two models are listed apart', () => {
  const e = setup();
  const opus = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-opus-5-5',
    sessionId: 'sess-opus',
    hostSessionId: 'local_sess-opus',
  });
  const sonnet = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-sonnet-5-5',
    sessionId: 'sess-sonnet',
    hostSessionId: 'local_sess-sonnet',
  });

  assert.equal(sonnet.replacedBaseId, null);

  const st = status(e.ctx(), { project: e.project });
  assert.equal(st.desktopBases.length, 2);
  for (const b of st.desktopBases) {
    assert.equal(b.status, 'current');
  }

  const stCli = e.cli(['status', '--project', e.project]);
  assert.equal(stCli.code, 0, stCli.stderr);
  assert.match(stCli.stdout, new RegExp(`${opus.base.id}.*claude-opus-5-5`));
  assert.match(stCli.stdout, new RegExp(`${sonnet.base.id}.*claude-sonnet-5-5`));
  assert.doesNotMatch(stCli.stdout, /replaced/);
});

test('06 AC-73: an instruction-only project gets directions before any base is recorded', () => {
  const e = setup();
  e.writeConfig({});
  fs.renameSync(path.join(e.project, 'AGENTS.md'), path.join(e.project, 'CLAUDE.md'));
  fs.renameSync(path.join(e.project, 'docs', 'master-prd.md'), path.join(e.project, 'README.md'));
  const result = e.cli(['desktop-base', '--project', e.project, '--model', 'opus']);
  assert.notEqual(result.code, 0);
  assert.match(result.stderr, /faber-cache packet add <file> in this folder.*packet.*config\.json/);
  assert.deepEqual(new DesktopBaseRegistry(e.home).forProject(e.project), []);
});

test('06 AC-74: desktop plans respect the explicit lifetime and leave settings unchanged', () => {
  const e = setup();
  const { base } = startDesktopBase(e.home, e.ctx().config, { project: e.project, model: 'opus' });
  const settings = path.join(e.project, '.claude', 'settings.local.json');
  fs.mkdirSync(path.dirname(settings));
  const original = JSON.stringify({ promptCacheTtl: '5m' });
  fs.writeFileSync(settings, original);
  const args = ['desktop-keep-warm-plan', '--base', base.id, '--until', 'default'];
  const r = e.cli(args);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /keep-warm off.*five-minute.*50-minute/);
  const reg = new DesktopBaseRegistry(e.home);
  assert.equal(reg.get(base.id)?.cacheLifetimeMs, 5 * 60_000);
  const env = { CLAUDE_CODE_PROMPT_CACHE_TTL: '1h' };
  assert.equal(JSON.parse(e.cli([...args, '--json'], env).stdout).enabled, true);
  assert.equal(reg.get(base.id)?.cacheLifetimeMs, 60 * 60_000);
  const forced = e.cli([...args, '--json'], { ...env, FORCE_PROMPT_CACHING_5M: '1' });
  assert.equal(reg.get(base.id)?.cacheLifetimeMs, 5 * 60_000);
  assert.equal(JSON.parse(forced.stdout).enabled, false);
  assert.equal(new DesktopBaseRegistry(e.home).get(base.id)?.keepWarm?.enabled, false);
  assert.equal(fs.readFileSync(settings, 'utf8'), original);
});
