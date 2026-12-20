import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { PassThrough } from 'node:stream';
import { spawnSync } from 'node:child_process';
import { configPath, DEFAULT_MEMORY_INDEX, loadConfig, saveConfig } from '../src/config.js';
import { status } from '../src/core.js';
import { buildDesktopPacket } from '../src/desktop-base.js';
import { InitJsonOutput, PacketAddJsonOutput, runInit, runPacketCommand } from '../src/init.js';
import { classifyPacket, discoverCandidates } from '../src/packet.js';
import { setup } from './helpers.js';

const CLI_PATH = path.resolve(import.meta.dirname, '..', 'src', 'cli.js');
const FAKE_ENGINES = [
  { engine: 'claude', installed: true, version: '2.1.353', loggedIn: true, message: 'ok' },
  { engine: 'agy', installed: true, version: '1.6.1', loggedIn: true, message: 'ok (prefix mode)' },
];

interface Fixture {
  root: string;
  homeDir: string;
  cacheHome: string;
  projectDir: string;
  cleanup: () => void;
}

function makeFixture(name = 'example'): Fixture {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'faber-cache-f14-')));
  const homeDir = path.join(root, 'home');
  const cacheHome = path.join(root, 'cache-home');
  const projectDir = path.join(root, name);
  fs.mkdirSync(homeDir, { recursive: true });
  fs.mkdirSync(cacheHome, { recursive: true });
  fs.mkdirSync(projectDir, { recursive: true });
  return {
    root,
    homeDir,
    cacheHome,
    projectDir,
    cleanup: () => fs.rmSync(root, { recursive: true, force: true }),
  };
}

function writeDoc(dir: string, rel: string, content: string): string {
  const full = path.join(dir, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
  return full;
}

function runCli(args: string[], fixture: Fixture, cwd = fixture.projectDir, extraEnv: Record<string, string> = {}) {
  return spawnSync(process.execPath, [CLI_PATH, ...args], {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      HOME: fixture.homeDir,
      USERPROFILE: fixture.homeDir,
      FABER_CACHE_HOME: fixture.cacheHome,
      FABER_CACHE_NO_UPDATE_CHECK: '1',
      CI: '',
      ...extraEnv,
    },
  });
}

function makeTtyPair() {
  const input = new PassThrough() as PassThrough & { isTTY: boolean; setRawMode: (m: boolean) => void };
  input.isTTY = true;
  input.setRawMode = () => {};
  let rendered = '';
  const output = new PassThrough() as PassThrough & { isTTY: boolean };
  output.isTTY = true;
  output.on('data', (chunk) => {
    rendered += chunk.toString('utf8');
  });
  return { input, output, getRendered: () => rendered };
}

test('14 AC-01, AC-27: ready project leads with project context, separates app-loaded and shared docs, and keeps agy honest', async () => {
  const f = makeFixture('ready-app');
  try {
    writeDoc(f.projectDir, 'CLAUDE.md', '# Rules\nKeep edits small.\n');
    writeDoc(f.projectDir, 'AGENTS.md', '# Agents\nFollow specs.\n');
    writeDoc(f.projectDir, 'docs/architecture.md', '# Architecture\n'.padEnd(1600, 'a'));
    writeDoc(f.projectDir, 'docs/master-prd.md', '# Master PRD\n'.padEnd(2000, 'b'));
    writeDoc(f.projectDir, 'docs/api.md', '# API Guide\n'.padEnd(800, 'c'));

    const out: string[] = [];
    const code = await runInit({
      project: f.projectDir,
      home: f.cacheHome,
      noInput: true,
      devExcludes: [],
      engines: FAKE_ENGINES,
      writeOut: (s) => out.push(s),
    });
    assert.equal(code, 0);
    const text = out.join('\n');
    assert.ok(text.indexOf('Project context — ready-app') < text.indexOf('Engines'), 'project context must come before engines');
    assert.match(text, /Project folder:/);
    assert.match(text, /Assumed loaded by the desktop app/);
    assert.match(text, /CLAUDE\.md/);
    assert.match(text, /AGENTS\.md \(check instruction settings\)/);
    assert.match(text, /✓ docs\/architecture\.md\s+~400 tokens\s+\(default\)/);
    assert.match(text, /✓ docs\/master-prd\.md\s+~500 tokens\s+\(default\)/);
    assert.match(text, /○ docs\/api\.md\s+~200 tokens/);
    assert.match(text, /Shared desktop documents\s+~900 tokens/);
    assert.match(text, /Desktop base: Ready/);
    assert.match(text, /Start \/faber-cache-base in a new desktop Code session/);
    assert.match(text, /agy: 1\.6\.1, prefix mode \(no cache guarantee\)/);
    assert.ok(!text.includes('ok (prefix mode)'), 'must not imply agy saves tokens');
    assert.equal(fs.existsSync(configPath(f.cacheHome)), false, 'init must not create config.json when no selection made');
  } finally {
    f.cleanup();
  }
});

test('14 AC-02: memory-only project reports Needs a shared document, notes terminal validity, and does not write config', () => {
  const f = makeFixture('example');
  try {
    writeDoc(f.homeDir, '.config/faber-memory/state/MEMORY.md', '# Memory index\n- rule one\n');
    const r = runCli(['init', '--no-input'], f);
    assert.equal(r.status, 0);
    assert.match(r.stdout, /MEMORY\.md \(FaberSEP Memory index\)/);
    assert.match(r.stdout, /Shared documents selected: none/);
    assert.match(r.stdout, /valid for terminal use/);
    assert.match(r.stdout, /Desktop base: Needs a shared document/);
    assert.match(r.stdout, /Only the memory index was found/);
    assert.match(r.stdout, /faber-cache packet add <file>/);
    assert.match(r.stdout, /faber-cache context/);
    assert.equal(fs.existsSync(configPath(f.cacheHome)), false);
  } finally {
    f.cleanup();
  }
});

test('14 AC-03, AC-04: CLAUDE.md-only and completely empty projects exit cleanly without writing config', () => {
  const fEmpty = makeFixture('empty-proj');
  const fClaude = makeFixture('claude-only');
  try {
    const rEmpty = runCli(['init', '--no-input'], fEmpty);
    assert.equal(rEmpty.status, 0);
    assert.match(rEmpty.stdout, /Shared documents selected: none/);
    assert.match(rEmpty.stdout, /Desktop base: Needs a shared document/);
    assert.match(rEmpty.stdout, /No packet files were found/);
    assert.equal(fs.existsSync(configPath(fEmpty.cacheHome)), false);

    writeDoc(fClaude.projectDir, 'CLAUDE.md', '# Project rules\n');
    const rClaude = runCli(['init', '--no-input'], fClaude);
    assert.equal(rClaude.status, 0);
    assert.match(rClaude.stdout, /Assumed loaded by the desktop app/);
    assert.match(rClaude.stdout, /CLAUDE\.md/);
    assert.match(rClaude.stdout, /Desktop base: Needs a shared document/);
    assert.ok(!/verified|guaranteed savings|warm cache/i.test(rClaude.stdout));
    assert.equal(fs.existsSync(configPath(fClaude.cacheHome)), false);
  } finally {
    fEmpty.cleanup();
    fClaude.cleanup();
  }
});

test('14 AC-05, AC-06, AC-07: default architecture vs @import vs ordinary Markdown link', () => {
  const fDefault = makeFixture('default-arch');
  const fImport = makeFixture('imported-arch');
  const fLink = makeFixture('linked-doc');
  try {
    // AC-05: default docs/architecture.md with no link in CLAUDE.md
    writeDoc(fDefault.projectDir, 'CLAUDE.md', '# Entry\n');
    writeDoc(fDefault.projectDir, 'docs/architecture.md', '# Arch\n'.padEnd(400, 'x'));
    const r1 = runCli(['init', '--json'], fDefault);
    assert.equal(r1.status, 0);
    const j1 = JSON.parse(r1.stdout) as InitJsonOutput;
    assert.equal(j1.desktopReady, true);
    assert.deepEqual(j1.sharedFiles.map((x) => x.label), ['docs/architecture.md']);
    assert.equal(j1.sharedFiles[0].origin, 'default');

    // AC-06: @import docs/architecture.md with no other docs -> assumed app-loaded, no duplicate, not ready
    writeDoc(fImport.projectDir, 'CLAUDE.md', '# Entry\n@docs/architecture.md\n');
    writeDoc(fImport.projectDir, 'docs/architecture.md', '# Arch\n'.padEnd(400, 'x'));
    const r2 = runCli(['init', '--json'], fImport);
    assert.equal(r2.status, 0);
    const j2 = JSON.parse(r2.stdout) as InitJsonOutput;
    assert.equal(j2.desktopReady, false);
    assert.deepEqual(j2.sharedFiles, []);
    assert.deepEqual(j2.appLoadedFiles.map((x) => x.label), ['CLAUDE.md', 'docs/architecture.md']);
    assert.equal(j2.appLoadedFiles[1].origin, 'imported');
    assert.deepEqual(j2.candidates, []);

    // AC-07: ordinary Markdown link is NOT an @import
    writeDoc(fLink.projectDir, 'CLAUDE.md', '# Entry\nSee [Design](docs/system-design.md).\n');
    writeDoc(fLink.projectDir, 'docs/system-design.md', '# System Design\nDetails.\n');
    const r3 = runCli(['init', '--json'], fLink);
    assert.equal(r3.status, 0);
    const j3 = JSON.parse(r3.stdout) as InitJsonOutput;
    assert.deepEqual(j3.appLoadedFiles.map((x) => x.label), ['CLAUDE.md']);
    assert.deepEqual(j3.candidates.map((x) => x.label), ['docs/system-design.md']);
  } finally {
    fDefault.cleanup();
    fImport.cleanup();
    fLink.cleanup();
  }
});

test('14 AC-08, AC-25, AC-26: deterministic candidate ordering, 10-item cap, hidden/build/depth-3 boundary', () => {
  const f = makeFixture('discovery');
  try {
    writeDoc(f.projectDir, 'CLAUDE.md', '# Entry\n');
    writeDoc(f.projectDir, 'docs/system-design.md', '# Design\n');
    writeDoc(f.projectDir, 'docs/business-rules.md', '# Rules\n');
    writeDoc(f.projectDir, 'README.md', '# Readme\n');
    writeDoc(f.projectDir, '.git/notes.md', '# Hidden\n');
    writeDoc(f.projectDir, 'dist/summary.md', '# Build\n');
    writeDoc(f.projectDir, 'docs/a/b/ok-depth3.md', '# Depth 3\n');
    writeDoc(f.projectDir, 'docs/a/b/c/too-deep-depth4.md', '# Depth 4\n');

    const r1 = runCli(['init', '--json'], f);
    const r2 = runCli(['init', '--json'], f);
    assert.equal(r1.status, 0);
    const j1 = JSON.parse(r1.stdout) as InitJsonOutput;
    const j2 = JSON.parse(r2.stdout) as InitJsonOutput;
    assert.deepEqual(j1.candidates, j2.candidates);
    assert.deepEqual(
      j1.candidates.map((c) => c.label),
      ['docs/a/b/ok-depth3.md', 'docs/business-rules.md', 'docs/system-design.md', 'README.md'],
    );
    assert.equal(fs.existsSync(configPath(f.cacheHome)), false);

    // AC-25: 12 eligible docs -> cap at 10 in deterministic order
    const fCap = makeFixture('cap');
    try {
      writeDoc(fCap.projectDir, 'CLAUDE.md', '# Entry\n');
      for (let i = 1; i <= 12; i += 1) {
        writeDoc(fCap.projectDir, `docs/doc-${String(i).padStart(2, '0')}.md`, `# Doc ${i}\n`);
      }
      const rCap = runCli(['init', '--json'], fCap);
      const jCap = JSON.parse(rCap.stdout) as InitJsonOutput;
      assert.equal(jCap.candidates.length, 10);
      assert.equal(jCap.candidates[0].label, 'docs/doc-01.md');
      assert.equal(jCap.candidates[9].label, 'docs/doc-10.md');
    } finally {
      fCap.cleanup();
    }
  } finally {
    f.cleanup();
  }
});

test('14 AC-09, AC-20: table-driven filtering of ineligible candidates and exact omitted count (2)', async () => {
  const f = makeFixture('filtering');
  const outsideFile = path.join(f.root, 'outside.md');
  fs.writeFileSync(outsideFile, '# Outside secret\n');
  try {
    writeDoc(f.projectDir, 'CLAUDE.md', '# Entry\n');
    writeDoc(f.projectDir, 'node_modules/pkg/README.md', '# Dep\n');
    const secretToken = ['sk', 'ant', 'api03', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890'].join('-');
    writeDoc(f.projectDir, 'docs/secret.md', `token = ${secretToken}\n`);
    writeDoc(f.projectDir, 'docs/huge.md', 'x'.repeat(210_000));
    fs.mkdirSync(path.join(f.projectDir, 'docs'), { recursive: true });
    fs.writeFileSync(path.join(f.projectDir, 'docs/binary.txt'), Buffer.from([0x61, 0x00, 0x62]));
    writeDoc(f.projectDir, 'docs/CLAUDE.md', '# Nested entry name\n');
    writeDoc(f.projectDir, 'docs/excluded.md', '# Excluded\n');
    fs.symlinkSync(outsideFile, path.join(f.projectDir, 'docs/link.md'));
    writeDoc(f.projectDir, 'docs/valid.md', '# Valid doc\nSafe content.\n');

    const out: string[] = [];
    const code = await runInit({
      project: f.projectDir,
      home: f.cacheHome,
      noInput: true,
      devExcludes: ['docs/excluded.md'],
      engines: FAKE_ENGINES,
      writeOut: (s) => out.push(s),
    });
    assert.equal(code, 0);
    const text = out.join('\n');
    assert.match(text, /○ docs\/valid\.md/);
    assert.match(text, /2 documents not suggested \(size or secret\/machine-path check\)/);
    assert.ok(!text.includes(secretToken), 'secret value must never be printed');
    for (const bad of ['node_modules', 'docs/secret.md', 'docs/huge.md', 'docs/binary.txt', 'docs/CLAUDE.md', 'docs/excluded.md', 'docs/link.md']) {
      assert.ok(!text.includes(bad), `${bad} must not appear in suggestions`);
    }

    // AC-20: --json output
    const jsonOut: string[] = [];
    const jsonCode = await runInit({
      project: f.projectDir,
      home: f.cacheHome,
      json: true,
      devExcludes: ['docs/excluded.md'],
      engines: FAKE_ENGINES,
      writeOut: (s) => jsonOut.push(s),
    });
    assert.equal(jsonCode, 0);
    const parsed = JSON.parse(jsonOut.join('\n')) as InitJsonOutput;
    assert.equal(parsed.desktopReady, false);
    assert.equal(parsed.configWritten, false);
    assert.equal(parsed.error, null);
    assert.equal(parsed.omittedByChecks, 2);
    assert.deepEqual(parsed.candidates.map((c) => c.label), ['docs/valid.md']);
  } finally {
    f.cleanup();
  }
});

test('14 AC-10, AC-21a, AC-21b, AC-21c: interactive Space/Arrow/Enter picker, Esc skip, Ctrl-C 130, and prompt when Ready', async () => {
  const f = makeFixture('interactive');
  const prevHome = process.env.HOME;
  const prevUserProfile = process.env.USERPROFILE;
  const prevCi = process.env.CI;
  process.env.HOME = f.homeDir;
  process.env.USERPROFILE = f.homeDir;
  delete process.env.CI;
  try {
    writeDoc(f.projectDir, 'CLAUDE.md', '# Entry\n');
    writeDoc(f.projectDir, 'docs/business-rules.md', '# Business Rules\n'.padEnd(400, 'r'));
    writeDoc(f.projectDir, 'docs/system-design.md', '# System Design\n'.padEnd(400, 's'));

    // AC-21a: Enter with nothing toggled skips cleanly without writing config
    {
      const tty = makeTtyPair();
      const out: string[] = [];
      const promise = runInit({
        project: f.projectDir,
        home: f.cacheHome,
        devExcludes: [],
        engines: FAKE_ENGINES,
        input: tty.input,
        output: tty.output,
        writeOut: (s) => out.push(s),
      });
      tty.input.write('\r');
      assert.equal(await promise, 0);
      assert.equal(fs.existsSync(configPath(f.cacheHome)), false);
    }

    // AC-21b: Ctrl-C exits 130 without writing config
    {
      const tty = makeTtyPair();
      const promise = runInit({
        project: f.projectDir,
        home: f.cacheHome,
        devExcludes: [],
        engines: FAKE_ENGINES,
        input: tty.input,
        output: tty.output,
        writeOut: () => {},
      });
      tty.input.write('\u0003');
      assert.equal(await promise, 130);
      assert.equal(fs.existsSync(configPath(f.cacheHome)), false);
    }

    // AC-10: Space toggles first item (docs/business-rules.md), Enter confirms -> saves ["CLAUDE.md", "docs/business-rules.md"]
    {
      const tty = makeTtyPair();
      const out: string[] = [];
      const promise = runInit({
        project: f.projectDir,
        home: f.cacheHome,
        devExcludes: [],
        engines: FAKE_ENGINES,
        input: tty.input,
        output: tty.output,
        writeOut: (s) => out.push(s),
      });
      tty.input.write(' '); // toggle docs/business-rules.md
      tty.input.write('\r'); // confirm
      assert.equal(await promise, 0);
      const saved = loadConfig(f.cacheHome);
      assert.deepEqual(saved.projects[f.projectDir]?.packet, ['CLAUDE.md', 'docs/business-rules.md']);
      assert.match(out.join('\n'), /Desktop base: Ready/);
    }

    // AC-21c: Already-Ready project still offers picker for remaining candidate (docs/system-design.md)
    {
      const tty = makeTtyPair();
      const out: string[] = [];
      const promise = runInit({
        project: f.projectDir,
        home: f.cacheHome,
        devExcludes: [],
        engines: FAKE_ENGINES,
        input: tty.input,
        output: tty.output,
        writeOut: (s) => out.push(s),
      });
      tty.input.write(' '); // toggle docs/system-design.md
      tty.input.write('\r');
      assert.equal(await promise, 0);
      const saved = loadConfig(f.cacheHome);
      assert.deepEqual(saved.projects[f.projectDir]?.packet, [
        'CLAUDE.md',
        'docs/business-rules.md',
        'docs/system-design.md',
      ]);
    }
  } finally {
    if (prevHome === undefined) delete process.env.HOME;
    else process.env.HOME = prevHome;
    if (prevUserProfile === undefined) delete process.env.USERPROFILE;
    else process.env.USERPROFILE = prevUserProfile;
    if (prevCi === undefined) delete process.env.CI;
    else process.env.CI = prevCi;
    f.cleanup();
  }
});

test('14 AC-11, AC-12, AC-13, AC-14, AC-22, AC-24: non-interactive init and packet add all-or-nothing contract', () => {
  const f = makeFixture('packet-add');
  const outsideFile = path.join(f.root, 'outside.md');
  fs.writeFileSync(outsideFile, '# Outside\n');
  try {
    writeDoc(f.homeDir, '.config/faber-memory/state/MEMORY.md', '# Memory\n');
    writeDoc(f.projectDir, 'docs/domain.md', '# Domain\n'.padEnd(400, 'd'));
    writeDoc(f.projectDir, 'docs/extra.md', '# Extra\n'.padEnd(400, 'e'));
    writeDoc(f.projectDir, 'docs/CLAUDE.md', '# Nested\n');
    writeDoc(f.projectDir, 'docs/excluded.md', '# Excluded\n');
    const secretVal = ['sk', 'ant', 'api03', 'SECRET1234567890ABCDEFGHIJKLMNOPQRSTUVWXYZ'].join('-');
    writeDoc(f.projectDir, 'docs/secret.md', `key=${secretVal}\n`);
    writeDoc(f.projectDir, 'docs/huge.md', 'z'.repeat(210_000));
    fs.symlinkSync(outsideFile, path.join(f.projectDir, 'docs/link.md'));

    // AC-11: non-interactive init prints exact packet add recovery command without writing config
    const rInit = runCli(['init'], f, f.projectDir, { CI: '1' });
    assert.equal(rInit.status, 0);
    assert.match(rInit.stdout, /faber-cache packet add docs\/domain\.md/);
    assert.equal(fs.existsSync(configPath(f.cacheHome)), false);

    // AC-22: unsupported packet subcommands exit 2
    for (const sub of [[], ['list'], ['remove', 'docs/domain.md']]) {
      const rSub = runCli(['packet', ...sub], f);
      assert.equal(rSub.status, 2);
      assert.match(rSub.stderr, /packet subcommands available: add/);
    }

    // Seed another project in config to verify preservation (AC-12)
    const cfg = loadConfig(f.cacheHome);
    cfg.projects['/other/project'] = { packet: ['README.md'], profile: 'card' };
    saveConfig(cfg, f.cacheHome);

    // AC-12: packet add saves relative POSIX path and preserves other project
    const rAdd = runCli(['packet', 'add', 'docs/domain.md'], f);
    assert.equal(rAdd.status, 0);
    assert.match(rAdd.stdout, /added: docs\/domain\.md/);
    assert.match(rAdd.stdout, /Desktop base: Ready/);
    const afterAdd = loadConfig(f.cacheHome);
    assert.deepEqual(afterAdd.projects['/other/project'], { packet: ['README.md'], profile: 'card' });
    assert.deepEqual(afterAdd.projects[f.projectDir]?.packet, [DEFAULT_MEMORY_INDEX, 'docs/domain.md']);

    // AC-12 --json
    const rAddJson = runCli(['packet', 'add', 'docs/extra.md', '--json'], f);
    assert.equal(rAddJson.status, 0);
    const jAdd = JSON.parse(rAddJson.stdout) as PacketAddJsonOutput;
    assert.deepEqual(jAdd.added, ['docs/extra.md']);
    assert.equal(jAdd.desktopReady, true);
    assert.equal(jAdd.configWritten, true);
    assert.equal(jAdd.error, null);

    // AC-14(a): already included -> exit 0, skipped, configWritten: false
    const rDup = runCli(['packet', 'add', 'docs/domain.md', '--json'], f);
    assert.equal(rDup.status, 0);
    const jDup = JSON.parse(rDup.stdout) as PacketAddJsonOutput;
    assert.deepEqual(jDup.added, []);
    assert.equal(jDup.skipped.length, 1);
    assert.equal(jDup.skipped[0].file, 'docs/domain.md');
    assert.equal(jDup.configWritten, false);

    // AC-13 & AC-24: table-driven refusals + all-or-nothing leave config byte-for-byte unchanged
    const beforeBytes = fs.readFileSync(configPath(f.cacheHome), 'utf8');
    const refusalCases = [
      ['docs/missing.md'],
      ['docs'],
      ['../outside.md'],
      ['docs/link.md'],
      ['docs/CLAUDE.md'],
      ['docs/secret.md'],
      ['docs/huge.md'],
    ];
    for (const args of refusalCases) {
      const rBad = runCli(['packet', 'add', ...args], f);
      assert.equal(rBad.status, 1, `expected exit 1 for ${args.join(' ')}`);
      assert.ok(!rBad.stderr.includes(secretVal), 'secret must not leak');
      assert.equal(fs.readFileSync(configPath(f.cacheHome), 'utf8'), beforeBytes);
    }

    // AC-13 developer-excluded file via runPacketCommand
    const exclErr: string[] = [];
    const exclCode = runPacketCommand('add', ['docs/excluded.md'], {
      project: f.projectDir,
      home: f.cacheHome,
      cwd: f.projectDir,
      devExcludes: ['docs/excluded.md'],
      writeErr: (s) => exclErr.push(s),
    });
    assert.equal(exclCode, 1);
    assert.match(exclErr.join('\n'), /excluded by developer claudeMdExcludes/);
    assert.equal(fs.readFileSync(configPath(f.cacheHome), 'utf8'), beforeBytes);

    // AC-24: one valid + one refused is all-or-nothing
    writeDoc(f.projectDir, 'docs/good.md', '# Good\n');
    const rMix = runCli(['packet', 'add', 'docs/good.md', 'docs/CLAUDE.md'], f);
    assert.equal(rMix.status, 1);
    assert.equal(fs.readFileSync(configPath(f.cacheHome), 'utf8'), beforeBytes);

    // AC-14(b): @imported file refused with exit 1
    const fImp = makeFixture('imp-add');
    try {
      writeDoc(fImp.projectDir, 'CLAUDE.md', '@docs/rules.md\n');
      writeDoc(fImp.projectDir, 'docs/rules.md', '# Rules\n');
      const rImp = runCli(['packet', 'add', 'docs/rules.md'], fImp);
      assert.equal(rImp.status, 1);
      assert.match(rImp.stderr, /assumed loaded by the desktop app/);
    } finally {
      fImp.cleanup();
    }
  } finally {
    f.cleanup();
  }
});

test('14 AC-15, AC-16, AC-16b, AC-17, AC-28: repeat runs, live defaults, legacy memory-only recovery, missing configured path, and malformed config', async () => {
  const f = makeFixture('repeat');
  try {
    // AC-15(b): live defaults when unset
    writeDoc(f.projectDir, 'CLAUDE.md', '# Entry\n');
    const r1 = runCli(['init', '--json'], f);
    assert.equal((JSON.parse(r1.stdout) as InitJsonOutput).desktopReady, false);
    assert.equal(fs.existsSync(configPath(f.cacheHome)), false);

    writeDoc(f.projectDir, 'docs/architecture.md', '# Arch\n'.padEnd(400, 'a'));
    const r2 = runCli(['init', '--json'], f);
    const j2 = JSON.parse(r2.stdout) as InitJsonOutput;
    assert.equal(j2.desktopReady, true);
    assert.deepEqual(j2.sharedFiles.map((x) => x.label), ['docs/architecture.md']);

    // AC-15(a) + AC-28: custom config preserved + missing configured path shown as skipped
    writeDoc(f.projectDir, 'docs/system-design.md', '# Design\n'.padEnd(400, 'd'));
    const cfg = loadConfig(f.cacheHome);
    cfg.projects[f.projectDir] = {
      packet: ['CLAUDE.md', 'docs/system-design.md', 'docs/deleted.md'],
      profile: 'card',
    };
    saveConfig(cfg, f.cacheHome);
    const r3 = runCli(['init', '--json'], f);
    const j3 = JSON.parse(r3.stdout) as InitJsonOutput;
    assert.equal(j3.sharedFiles[0].origin, 'configured');
    assert.deepEqual(j3.skipped, ['docs/deleted.md']);
    assert.equal(loadConfig(f.cacheHome).projects[f.projectDir]?.profile, 'card');

    // AC-16 & AC-16b: legacy saved memory-only config surfaces new docs without silent overwrite, then interactive selection preserves memory index
    const fLeg = makeFixture('legacy-mem');
    try {
      writeDoc(fLeg.homeDir, '.config/faber-memory/state/MEMORY.md', '# Memory\n');
      const lcfg = loadConfig(fLeg.cacheHome);
      lcfg.projects[fLeg.projectDir] = { packet: [DEFAULT_MEMORY_INDEX] };
      saveConfig(lcfg, fLeg.cacheHome);
      writeDoc(fLeg.projectDir, 'docs/architecture.md', '# Arch\n'.padEnd(400, 'a'));
      writeDoc(fLeg.projectDir, 'docs/domain.md', '# Domain\n'.padEnd(400, 'd'));

      const rLeg = runCli(['init', '--json'], fLeg);
      const jLeg = JSON.parse(rLeg.stdout) as InitJsonOutput;
      assert.equal(jLeg.desktopReady, false);
      assert.deepEqual(jLeg.candidates.map((c) => c.label), ['docs/architecture.md', 'docs/domain.md']);
      assert.deepEqual(loadConfig(fLeg.cacheHome).projects[fLeg.projectDir]?.packet, [DEFAULT_MEMORY_INDEX]);

      // AC-16b: interactive pick of docs/architecture.md preserves MEMORY.md
      const prevHome = process.env.HOME;
      const prevUserProfile = process.env.USERPROFILE;
      const prevCi = process.env.CI;
      process.env.HOME = fLeg.homeDir;
      process.env.USERPROFILE = fLeg.homeDir;
      delete process.env.CI;
      try {
        const tty = makeTtyPair();
        const promise = runInit({
          project: fLeg.projectDir,
          home: fLeg.cacheHome,
          devExcludes: [],
          engines: FAKE_ENGINES,
          input: tty.input,
          output: tty.output,
          writeOut: () => {},
        });
        tty.input.write(' '); // docs/architecture.md
        tty.input.write('\r');
        assert.equal(await promise, 0);
        assert.deepEqual(loadConfig(fLeg.cacheHome).projects[fLeg.projectDir]?.packet, [
          DEFAULT_MEMORY_INDEX,
          'docs/architecture.md',
        ]);
      } finally {
        if (prevHome === undefined) delete process.env.HOME;
        else process.env.HOME = prevHome;
        if (prevUserProfile === undefined) delete process.env.USERPROFILE;
        else process.env.USERPROFILE = prevUserProfile;
        if (prevCi === undefined) delete process.env.CI;
        else process.env.CI = prevCi;
      }
    } finally {
      fLeg.cleanup();
    }

    // AC-17(a): malformed config.json fails non-zero without overwriting
    const fBadCfg = makeFixture('bad-cfg');
    try {
      const badJson = '{ invalid json';
      fs.writeFileSync(configPath(fBadCfg.cacheHome), badJson);
      const rBadInit = runCli(['init', '--json'], fBadCfg);
      assert.equal(rBadInit.status, 1);
      const jBad = JSON.parse(rBadInit.stdout) as InitJsonOutput;
      assert.equal(jBad.configWritten, false);
      assert.ok(jBad.error && jBad.error.includes('config.json'));
      assert.equal(fs.readFileSync(configPath(fBadCfg.cacheHome), 'utf8'), badJson);

      const rBadAdd = runCli(['packet', 'add', 'docs/a.md', '--json'], fBadCfg);
      assert.equal(rBadAdd.status, 1);
      assert.equal(fs.readFileSync(configPath(fBadCfg.cacheHome), 'utf8'), badJson);
    } finally {
      fBadCfg.cleanup();
    }

    // AC-17(b): existing packet with secret fails init non-zero without writing config
    const fBadPkt = makeFixture('bad-pkt');
    try {
      const secretVal = ['sk', 'ant', 'api03', 'LEAKTEST1234567890ABCDEFGHIJKLMNOPQRSTUVWXYZ'].join('-');
      writeDoc(fBadPkt.projectDir, 'CLAUDE.md', `secret = ${secretVal}\n`);
      const rSec = runCli(['init', '--json'], fBadPkt);
      assert.equal(rSec.status, 1);
      const jSec = JSON.parse(rSec.stdout) as InitJsonOutput;
      assert.equal(jSec.configWritten, false);
      assert.ok(jSec.error && jSec.error.includes('secret'));
      assert.ok(!rSec.stdout.includes(secretVal));
      assert.equal(fs.existsSync(configPath(fBadPkt.cacheHome)), false);
    } finally {
      fBadPkt.cleanup();
    }
  } finally {
    f.cleanup();
  }
});

test('14 AC-18, AC-19: init, status, desktop-base parity, JSON backward compatibility, and refusal hints', () => {
  const e = setup();
  // Ready project
  writeDoc(e.project, 'CLAUDE.md', '# Entry\n');
  writeDoc(e.project, 'docs/architecture.md', '# Arch\n'.padEnd(600, 'a'));

  const ctx = e.ctx();
  const s = status(ctx, { project: e.project });
  const c = classifyPacket(ctx.config, e.project, { devExcludes: [] });
  const dp = buildDesktopPacket(ctx.config, e.project);
  assert.equal(s.packet.desktopReady, true);
  assert.deepEqual(s.packet.desktopFiles, c.sharedFiles.map((f) => f.label));
  assert.deepEqual(s.packet.desktopFiles, dp.files.map((f) => f.label));
  assert.deepEqual(s.packet.appLoadedFiles, dp.appLoadedFiles.map((f) => f.label));
  assert.equal(s.packet.desktopEstimatedTokens, Math.ceil(dp.bytes / 4));
  // Pre-existing status fields preserved
  assert.equal(typeof s.project, 'string');
  assert.equal(typeof s.currentKey, 'string');
  assert.ok(Array.isArray(s.packet.files));
  assert.ok(Array.isArray(s.desktopBases));
  assert.ok(Array.isArray(s.terminalBases));

  // AC-19(b): desktop-base refusal with CLAUDE.md + AGENTS.md includes AGENTS.md note and packet add hint
  const fOnly = makeFixture('entry-only');
  try {
    writeDoc(fOnly.projectDir, 'CLAUDE.md', '# Entry\n');
    writeDoc(fOnly.projectDir, 'AGENTS.md', '# Agents\n');
    const rDesk = runCli(['desktop-base'], fOnly);
    assert.notEqual(rDesk.status, 0);
    assert.match(rDesk.stderr, /assumed loaded by app: AGENTS\.md/);
    assert.match(rDesk.stderr, /loading AGENTS\.md alongside CLAUDE\.md depends on your Claude Code settings or an @import/);
    assert.match(rDesk.stderr, /faber-cache packet add <file> in this folder/);

    // status on entry-only reports Needs a shared document
    const rStat = runCli(['status'], fOnly);
    assert.equal(rStat.status, 0);
    assert.match(rStat.stdout, /desktop base: Needs a shared document/);
    assert.match(rStat.stdout, /faber-cache packet add <file> in this folder/);
  } finally {
    fOnly.cleanup();
  }

  // AC-19(a): empty project status keeps non-zero exit with updated packet add hint
  const fEmpty = makeFixture('empty-status');
  try {
    const rEmptyStat = runCli(['status'], fEmpty);
    assert.notEqual(rEmptyStat.status, 0);
    assert.match(rEmptyStat.stderr, /faber-cache packet add <file> in this folder/);
  } finally {
    fEmpty.cleanup();
  }
});
