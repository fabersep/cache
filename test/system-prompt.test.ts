import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { buildPacket, renderPacket } from '../src/packet.js';
import { runTask, status, warm } from '../src/core.js';
import { doctor } from '../src/doctor.js';
import { McpServer } from '../src/mcp.js';
import { appendRecord, removeLiveOpen, writeLiveOpen } from '../src/records.js';
import { Registry } from '../src/registry.js';
import { engineCalls, setup } from './helpers.js';

// Group A: Packet (FR-01)

test('05 AC-01: the packet holds the present files in order and lists the skipped ones', () => {
  const e = setup();
  // Use default packet (no project packet override) and create memory index, AGENTS.md, CLAUDE.md, without PRD/arch.
  e.writeConfig({ projects: {} });
  fs.rmSync(path.join(e.project, 'docs', 'master-prd.md'));
  fs.writeFileSync(path.join(e.project, 'CLAUDE.md'), '# CLAUDE\nProject instructions.\n');
  const memFile = path.join(e.root, '.config', 'faber-memory', 'state', 'MEMORY.md');
  fs.mkdirSync(path.dirname(memFile), { recursive: true });
  fs.writeFileSync(memFile, '# Memory Index\n- rule-1\n');

  const r = e.cli(['status', '--project', e.project, '--json']);
  assert.equal(r.code, 0, r.stderr);
  const body = JSON.parse(r.stdout);
  assert.deepEqual(body.packet.files, [
    '~/.config/faber-memory/state/MEMORY.md',
    'AGENTS.md',
    'CLAUDE.md',
  ]);
  assert.deepEqual(body.packet.skipped, ['docs/master-prd.md', 'docs/architecture.md']);

  const text = e.cli(['status', '--project', e.project]);
  assert.equal(text.code, 0, text.stderr);
  assert.match(text.stdout, /MEMORY\.md, AGENTS\.md, CLAUDE\.md/);
  assert.match(text.stdout, /skipped: docs\/master-prd\.md, docs\/architecture\.md/);
});

test('05 AC-02: no packet file at all refuses to start', () => {
  const e = setup();
  const emptyDir = path.join(e.root, 'empty-project');
  fs.mkdirSync(emptyDir, { recursive: true });
  e.writeConfig({ projects: {} });

  const r = e.cli(['open', '--project', emptyDir]);
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /AGENTS\.md/);
  assert.match(r.stderr, /CLAUDE\.md/);
  assert.match(r.stderr, /docs\/master-prd\.md/);
  assert.match(r.stderr, /docs\/architecture\.md/);
  assert.equal(e.calls().length, 0);
});

test('05 AC-03: a file time change alone gives the same packet bytes', () => {
  const e = setup();
  const cfg = e.ctx().config;
  const p1 = buildPacket(cfg, e.project);
  const f1 = renderPacket(e.home, p1);
  const bytes1 = fs.readFileSync(f1);

  const agentsPath = path.join(e.project, 'AGENTS.md');
  const later = new Date(Date.now() + 3600_000);
  fs.utimesSync(agentsPath, later, later);

  const p2 = buildPacket(cfg, e.project);
  const f2 = renderPacket(e.home, p2);
  const bytes2 = fs.readFileSync(f2);

  assert.equal(f2, f1);
  assert.equal(p2.hash, p1.hash);
  assert.deepEqual(bytes2, bytes1);

  // FR-01.4: rendered packets are never deleted when content changes.
  fs.appendFileSync(agentsPath, '\nNew line.\n');
  const p3 = buildPacket(cfg, e.project);
  const f3 = renderPacket(e.home, p3);
  assert.notEqual(f3, f1);
  assert.ok(fs.existsSync(f1), 'previous rendered packet must not be deleted');
  assert.ok(fs.existsSync(f3));
});

test('05 AC-04: the packet starts with the snapshot note and no time stamp', () => {
  const e = setup();
  const packet = buildPacket(e.ctx().config, e.project);
  const file = renderPacket(e.home, packet);
  const content = fs.readFileSync(file, 'utf8');
  const head = content.split('\n').slice(0, 4).join('\n');

  assert.ok(path.basename(file).includes(packet.hash), 'filename must include content hash');
  assert.ok(head.includes(packet.hash), 'snapshot note must include content hash');
  assert.ok(head.includes('AGENTS.md'), 'snapshot note must list packet files');
  assert.ok(head.includes('docs/master-prd.md'), 'snapshot note must list packet files');
  assert.match(head, /current content.*reading the file returns/i);
  assert.doesNotMatch(head, /\d{4}-\d{2}-\d{2}/, 'snapshot note must not hold a date');
  assert.doesNotMatch(head, /\d{2}:\d{2}/, 'snapshot note must not hold a time');
});

test('05 AC-05: a packet file that fails the scan refuses to start', () => {
  const e = setup();
  fs.appendFileSync(path.join(e.project, 'AGENTS.md'), '\nSee /Users/example/private.md\n');
  const r = e.cli(['open', '--project', e.project]);
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /machine-path/);
  assert.doesNotMatch(r.stderr, /example\/private/);
  assert.equal(e.calls().length, 0);
});

test('05 AC-50: a file the developer excludes is left out of the packet', () => {
  const e = setup();
  e.writeConfig({ projects: {} });
  fs.writeFileSync(path.join(e.project, 'secret-notes.md'), 'SECRET_EXCLUDED_BODY\n');
  fs.writeFileSync(path.join(e.project, 'kept-import.md'), 'KEPT_IMPORT_BODY\n');
  fs.writeFileSync(path.join(e.project, 'CLAUDE.md'), '@secret-notes.md\n@kept-import.md\n');

  const userSettings = path.join(e.env.CLAUDE_CONFIG_DIR, 'settings.json');
  fs.writeFileSync(
    userSettings,
    JSON.stringify({ excludeDynamicSystemPromptSections: true, claudeMdExcludes: ['**/secret-notes.md'] }),
  );

  const packet = buildPacket(e.ctx().config, e.project);
  const file = renderPacket(e.home, packet);
  const rendered = fs.readFileSync(file, 'utf8');
  assert.doesNotMatch(rendered, /SECRET_EXCLUDED_BODY/);
  assert.match(rendered, /KEPT_IMPORT_BODY/);
  assert.ok(packet.excluded.includes('secret-notes.md'));

  const st = e.cli(['status', '--project', e.project]);
  assert.equal(st.code, 0, st.stderr);
  assert.match(st.stdout, /excluded by developer: secret-notes\.md/);
});

// Group B: System-prompt route (FR-02)

test('05 AC-06: a terminal session gets the packet in its system prompt', () => {
  const e = setup();
  const r = e.cli(['open', '--project', e.project]);
  assert.equal(r.code, 0, r.stderr);

  const calls = e.calls();
  assert.equal(calls.length, 1);
  const call = calls[0];
  assert.equal(fs.realpathSync(call.cwd), fs.realpathSync(e.project));
  const idx = call.args.indexOf('--append-system-prompt-file');
  assert.ok(idx >= 0, 'must pass --append-system-prompt-file');
  const packetFile = call.args[idx + 1];
  assert.ok(fs.existsSync(packetFile), 'rendered packet file must exist');
  assert.ok(!call.args.includes('--setting-sources'), 'must keep developer settings sources');
  assert.ok(!call.args.includes('--strict-mcp-config'), 'must keep developer MCP servers');
  assert.ok(!call.args.includes('--resume'), 'must not fork a base on system-prompt route');
  assert.ok(!call.args.includes('--tools'), 'open must keep developer own tools');
  assert.ok(!call.args.includes('--permission-mode'), 'open must keep developer own permissions');
});

test('05 AC-07: the packet own files are not auto-loaded a second time', () => {
  const e = setup();
  e.writeConfig({ projects: {} });
  fs.writeFileSync(path.join(e.project, 'imported.md'), 'Imported rule.\n');
  fs.writeFileSync(path.join(e.project, 'CLAUDE.md'), '# CLAUDE\n@imported.md\n');
  fs.writeFileSync(path.join(e.project, 'CLAUDE.local.md'), '# Local only\n');

  const r = e.cli(['open', '--project', e.project]);
  assert.equal(r.code, 0, r.stderr);

  const call = e.calls()[0];
  const idx = call.args.indexOf('--settings');
  assert.ok(idx >= 0, 'must pass per-run --settings');
  const perRun = JSON.parse(call.args[idx + 1]) as { claudeMdExcludes?: string[] };
  const excludes = perRun.claudeMdExcludes ?? [];

  assert.ok(excludes.includes(path.resolve(e.project, 'AGENTS.md')));
  assert.ok(excludes.includes(path.resolve(e.project, 'CLAUDE.md')));
  assert.ok(excludes.includes(path.resolve(e.project, 'imported.md')));
  assert.ok(!excludes.includes(path.resolve(e.project, 'CLAUDE.local.md')), 'non-packet auto-loaded file must stay loaded');
});

test('05 AC-08: the developer own exclusions stay in force', () => {
  const e = setup();
  e.writeConfig({ projects: {} });
  fs.writeFileSync(path.join(e.project, 'personal.md'), 'Personal file.\n');
  fs.writeFileSync(path.join(e.project, 'CLAUDE.md'), '# CLAUDE\n@personal.md\n');

  const userSettingsPath = path.join(e.env.CLAUDE_CONFIG_DIR, 'settings.json');
  const userSettingsBefore = JSON.stringify({
    excludeDynamicSystemPromptSections: true,
    claudeMdExcludes: ['**/personal.md'],
  });
  fs.writeFileSync(userSettingsPath, userSettingsBefore);

  const r = e.cli(['open', '--project', e.project]);
  assert.equal(r.code, 0, r.stderr);

  // User settings are untouched (merged by Claude Code with per-run --settings per R-06).
  assert.equal(fs.readFileSync(userSettingsPath, 'utf8'), userSettingsBefore);
  const call = e.calls()[0];
  const packetFile = call.args[call.args.indexOf('--append-system-prompt-file') + 1];
  assert.doesNotMatch(fs.readFileSync(packetFile, 'utf8'), /Personal file/);
  const perRun = JSON.parse(call.args[call.args.indexOf('--settings') + 1]) as { claudeMdExcludes: string[] };
  assert.ok(perRun.claudeMdExcludes.includes(path.resolve(e.project, 'AGENTS.md')));
  assert.ok(perRun.claudeMdExcludes.includes(path.resolve(e.project, 'CLAUDE.md')));
});

test('05 AC-09: the developer settings files are unchanged after a run', () => {
  const e = setup();
  const userSettings = path.join(e.env.CLAUDE_CONFIG_DIR, 'settings.json');
  const projectSettings = path.join(e.project, '.claude', 'settings.json');
  const localSettings = path.join(e.project, '.claude', 'settings.local.json');
  fs.mkdirSync(path.dirname(projectSettings), { recursive: true });
  fs.writeFileSync(projectSettings, JSON.stringify({ claudeMdExcludes: ['ignored.md'] }, null, 2));
  fs.writeFileSync(localSettings, JSON.stringify({ permissions: { allow: ['Read'] } }, null, 2));

  const before = [userSettings, projectSettings, localSettings].map((f) => fs.readFileSync(f, 'utf8'));
  const r = e.cli(['run', '--project', e.project, 'summarize the repo']);
  assert.equal(r.code, 0, r.stderr);
  const after = [userSettings, projectSettings, localSettings].map((f) => fs.readFileSync(f, 'utf8'));
  assert.deepEqual(after, before);
});

test('05 AC-10: print mode shows the command and starts nothing', () => {
  const e = setup();
  const r = e.cli(['open', '--project', e.project, '--print']);
  assert.equal(r.code, 0, r.stderr);
  const line = r.stdout.trim();
  assert.ok(line.startsWith(`cd ${e.project} && `));
  assert.match(line, /--append-system-prompt-file \S+packet-[0-9a-f]+\.md/);
  assert.match(line, /--settings /);
  assert.ok(!line.includes(' -p '));
  assert.equal(e.calls().length, 0);
});

test('05 AC-11: status says when a printed command packet is outdated', () => {
  const e = setup();
  const pr = e.cli(['open', '--project', e.project, '--print']);
  assert.equal(pr.code, 0, pr.stderr);

  const stBefore = e.cli(['status', '--project', e.project, '--json']);
  assert.equal(JSON.parse(stBefore.stdout).printedWarning, null);

  fs.appendFileSync(path.join(e.project, 'AGENTS.md'), '\nEdited after print.\n');
  const stAfter = e.cli(['status', '--project', e.project]);
  assert.equal(stAfter.code, 0, stAfter.stderr);
  assert.match(stAfter.stdout, /printed command opens an older packet/i);
  assert.match(stAfter.stdout, /print it again/i);
});

test('05 AC-13: the first run after a model change is marked new key with the model', async () => {
  const e = setup();
  await runTask(e.ctx(), { project: e.project, model: 'sonnet' }, 'task 1');
  await runTask(e.ctx(), { project: e.project, model: 'haiku' }, 'task 2');

  const st = status(e.ctx(), { project: e.project, model: 'haiku' });
  const haikuKey = st.systemPromptKeys.find((k) => k.model === 'haiku');
  assert.ok(haikuKey);
  assert.equal(haikuKey.runs[0].newKey, true);
  assert.deepEqual(haikuKey.runs[0].changedParts, ['model']);

  const cliOut = e.cli(['status', '--project', e.project, '--model', 'haiku']);
  assert.equal(cliOut.code, 0, cliOut.stderr);
  assert.match(cliOut.stdout, /new key: model changed/i);
});

test('05 AC-14: a run shows its raw numbers and no hit or miss label', () => {
  const e = setup();
  const r1 = e.cli(['run', '--project', e.project, 'first task']);
  assert.equal(r1.code, 0, r1.stderr);

  const r2 = e.cli(['run', '--project', e.project, 'second task'], {
    FAKE_FIRST_READ: '11284',
    FAKE_FIRST_WRITE: '37800',
  });
  assert.equal(r2.code, 0, r2.stderr);
  assert.match(r2.stderr, /11284 read, 37800 written/);
  assert.doesNotMatch(r2.stderr, /\b(hit|miss|CACHE MISS)\b/i);

  const last = e.records().at(-1);
  assert.equal(last?.first?.cacheRead, 11284);
  assert.equal(last?.first?.cacheWrite, 37800);
  assert.equal(last?.cacheMiss, false);
  assert.equal(last?.readShare, null);

  const st = e.cli(['status', '--project', e.project]);
  assert.equal(st.code, 0, st.stderr);
  assert.match(st.stdout, /11284 read, 37800 written/);
  assert.doesNotMatch(st.stdout, /\b(hit|miss)\b/i);
});

test('05 AC-51: no run on this route is labeled hit or miss', async () => {
  const e = setup();
  // System-prompt runs with arbitrary numbers
  await runTask(e.ctx(), { project: e.project }, 'sp task 1');
  process.env.FAKE_FIRST_READ = '10';
  process.env.FAKE_FIRST_WRITE = '40000';
  await runTask(e.ctx(), { project: e.project }, 'sp task 2');
  delete process.env.FAKE_FIRST_READ;
  delete process.env.FAKE_FIRST_WRITE;

  // Fork-route run alongside it
  await warm(e.ctx(), { project: e.project, route: 'fork' });
  await runTask(e.ctx(), { project: e.project, route: 'fork' }, 'fork task');

  const jsonRes = e.cli(['stats', '--project', e.project, '--json']);
  assert.equal(jsonRes.code, 0, jsonRes.stderr);
  const rows = JSON.parse(jsonRes.stdout) as Array<Record<string, unknown>>;
  const spRow = rows.find((x) => x.mode === 'system-prompt');
  const forkRow = rows.find((x) => x.mode === 'fixed');
  assert.ok(spRow);
  assert.equal(spRow.underBar, 0);
  assert.equal(spRow.runsWithBase, 0);
  assert.equal(spRow.meanReadShare, null);
  assert.ok(forkRow);
  assert.equal(forkRow.runsWithBase, 1);
  assert.ok(typeof forkRow.meanReadShare === 'number' && forkRow.meanReadShare >= 0.9);

  const textRes = e.cli(['stats', '--project', e.project]);
  const spBlock = textRes.stdout.split('\n\n').find((b) => b.includes('system-prompt route')) ?? '';
  assert.ok(spBlock);
  assert.doesNotMatch(spBlock, /\b(hit|miss|read less than expected)\b/i);
});

test('05 AC-56: a CLI run keeps the read-only profile on the new route', () => {
  const e = setup();
  fs.writeFileSync(
    path.join(e.env.CLAUDE_CONFIG_DIR, 'settings.json'),
    JSON.stringify({ permissions: { allow: ['Edit', 'Write', 'Bash'] } }),
  );
  fs.writeFileSync(path.join(e.project, 'target.txt'), 'original\n');

  const r = e.cli(['run', '--project', e.project, 'EDIT target.txt']);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(fs.readFileSync(path.join(e.project, 'target.txt'), 'utf8'), 'original\n');
  const call = e.calls().find((c) => c.args[0] === '-p');
  assert.ok(call);
  assert.equal(call.args[call.args.indexOf('--tools') + 1], 'Read,Glob,Grep');
  assert.equal(call.args[call.args.indexOf('--permission-mode') + 1], 'dontAsk');
});

test('05 AC-58: a printed command is not recorded as a run', () => {
  const e = setup();
  const r = e.cli(['open', '--project', e.project, '--print']);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(e.records().length, 0);
});

// Group I: Cache keys (FR-09)

test('05 AC-46: status makes no claim about effort before it is measured', async () => {
  const e = setup();
  await runTask(e.ctx(), { project: e.project }, 'first run');
  await runTask(e.ctx(), { project: e.project }, 'second run');

  const r = e.cli(['status', '--project', e.project]);
  assert.equal(r.code, 0, r.stderr);
  assert.doesNotMatch(r.stdout, /\beffort\b/i);
});

test('05 AC-59: status says likely-warm is not scoped to the login', async () => {
  const e = setup();
  await runTask(e.ctx(), { project: e.project }, 'task');

  const r = e.cli(['status', '--project', e.project]);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /likely warm until/i);
  assert.match(r.stdout, /not scoped to the login/i);
});

test('05 AC-63: doctor lists the login limit until the login is part of the key', () => {
  const e = setup();
  const d = doctor(e.home);
  assert.ok(d.limits.some((l) => /not scoped to the login/i.test(l)));

  const r = e.cli(['doctor']);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /likely-warm time in status is not scoped to the login/i);
});

// Group J: Compatibility (FR-10)

test('05 AC-47: the fork option runs today fork route', () => {
  const e = setup();
  const r = e.cli(['run', '--project', e.project, '--route', 'fork', '--mode', 'fixed', 'task']);
  assert.equal(r.code, 0, r.stderr);
  const runRec = e.records().find((x) => x.kind === 'run');
  assert.equal(runRec?.route, 'fork');
  assert.equal(runRec?.mode, 'fixed');
  assert.equal(runRec?.base, 'with-base');
  assert.ok(new Registry(e.home).get(runRec!.key));

  // --mode without --route fork is refused
  const bad = e.cli(['run', '--project', e.project, '--mode', 'fixed', 'task']);
  assert.notEqual(bad.code, 0);
  assert.match(bad.stderr, /--route fork/);
});

test('05 AC-48: MCP runs keep the read-only profile on the new route', async () => {
  const e = setup();
  e.writeConfig({ projects: { [e.project]: { packet: ['AGENTS.md', 'docs/master-prd.md'], profile: 'card' } } });
  fs.writeFileSync(path.join(e.project, 'target.txt'), 'original\n');

  const server = new McpServer(e.ctx());
  const res = await server.callTool('cache_run', { project: e.project, tasks: ['EDIT target.txt'] });
  assert.notEqual(res.isError, true);
  const body = JSON.parse(res.content[0].text);
  assert.equal(body.results[0].record.route, 'system-prompt');
  assert.equal(body.results[0].record.profile, 'read-only');
  assert.equal(fs.readFileSync(path.join(e.project, 'target.txt'), 'utf8'), 'original\n');
  assert.equal(engineCalls(e), 1);
  assert.ok(e.calls()[0].args.includes('--append-system-prompt-file'));
});

test('05 AC-49: Antigravity runs are unchanged', async () => {
  const e = setup({ agy: true });
  const r = e.cli(['run', '--project', e.project, '--engine', 'agy', 'check repo']);
  assert.equal(r.code, 0, r.stderr);
  const runRec = e.records().find((x) => x.kind === 'run');
  assert.equal(runRec?.engine, 'agy');
  assert.equal(runRec?.mode, 'prefix');
  assert.equal(runRec?.base, 'prefix');
  assert.equal(e.agyCalls().length, 1);
});

// Group K: Effort, passthrough args, and open sessions in stats

test('open, run and warm forward --effort and extra Claude args after --', () => {
  const e = setup();
  const openRes = e.cli([
    'open',
    '--project',
    e.project,
    '--model',
    'haiku',
    '--effort',
    'low',
    '--print',
    '--',
    '--permission-mode',
    'plan',
  ]);
  assert.equal(openRes.code, 0, openRes.stderr);
  assert.match(openRes.stdout, /--model haiku/);
  assert.match(openRes.stdout, /--effort low/);
  assert.match(openRes.stdout, /--permission-mode plan/);

  const runRes = e.cli([
    'run',
    '--project',
    e.project,
    '--model',
    'haiku',
    '--effort',
    'low',
    'check repo',
    '--',
    '--max-budget-usd',
    '1',
  ]);
  assert.equal(runRes.code, 0, runRes.stderr);
  const runCall = e.calls().at(-1)!;
  assert.ok(runCall.args.includes('--effort'));
  assert.equal(runCall.args[runCall.args.indexOf('--effort') + 1], 'low');
  assert.ok(runCall.args.includes('--max-budget-usd'));
  assert.equal(runCall.args[runCall.args.indexOf('--max-budget-usd') + 1], '1');

  const badEffort = e.cli(['open', '--project', e.project, '--effort', 'low;rm', '--print']);
  assert.notEqual(badEffort.code, 0);
  assert.match(badEffort.stderr, /valid effort level/i);
});

test('stats include completed and active interactive open sessions on the system-prompt route', () => {
  const e = setup();
  const now = new Date().toISOString();
  appendRecord(e.home, {
    at: now,
    kind: 'open',
    project: e.project,
    profile: 'interactive',
    mode: 'system-prompt',
    route: 'system-prompt',
    engine: 'claude',
    engineVersion: '2.1.345',
    model: 'sonnet',
    tools: 'all',
    key: 'sp-key-1',
    packetHash: 'abc123',
    fromSession: null,
    session: 'sess-closed-1',
    base: 'system-prompt',
    first: { input: 2, cacheWrite: 30000, cacheRead: 0, output: 10 },
    total: { input: 10, cacheWrite: 31000, cacheRead: 25000, output: 100 },
    refPrefix: null,
    readShare: null,
    ownTokens: null,
    cacheMiss: false,
    outcome: 'ok',
  });

  writeLiveOpen(e.home, {
    openId: 'live-test-1',
    pid: process.pid,
    project: e.project,
    profile: 'interactive',
    engine: 'claude',
    engineVersion: '2.1.345',
    model: 'sonnet',
    mode: 'system-prompt',
    route: 'system-prompt',
    key: 'sp-key-1',
    packetHash: 'abc123',
    packetTokens: 16500,
    packetFiles: 2,
    expectedWarm: true,
    priorLastRequestAt: now,
    startedAt: now,
    lastRequestAt: now,
    session: 'sess-live-1',
    first: { input: 2, cacheWrite: 11000, cacheRead: 29000, output: 15 },
    last: { input: 2, cacheWrite: 11000, cacheRead: 29000, output: 15 },
    total: { input: 2, cacheWrite: 11000, cacheRead: 29000, output: 15 },
  });

  try {
    const jsonRes = e.cli(['stats', '--project', e.project, '--json']);
    assert.equal(jsonRes.code, 0, jsonRes.stderr);
    const [row] = JSON.parse(jsonRes.stdout);
    assert.equal(row.opens, 2);
    assert.equal(row.activeOpens, 1);
    assert.equal(row.rawCacheRead, 29000);
    assert.equal(row.rawCacheWrite, 41000);

    const textRes = e.cli(['stats', '--project', e.project]);
    assert.equal(textRes.code, 0, textRes.stderr);
    assert.match(textRes.stdout, /2 open \(1 active\)/);
    assert.match(textRes.stdout, /29000 read, 41000 written/);
  } finally {
    removeLiveOpen(e.home, 'live-test-1');
  }
});
