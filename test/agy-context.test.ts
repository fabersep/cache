import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { runContext } from '../src/context/command.js';
import { buildRows, explain, formatList, planText, toJson } from '../src/context/model.js';
import { ContextScreen } from '../src/context/screen.js';
import { backupDir } from '../src/context/writes.js';
import { AGY_CAPABILITIES, AgyContextAdapter } from '../src/engines/agy-context.js';
import { setup } from './helpers.js';

interface AgyFixture {
  dir: string;
  project: string;
  geminiDir: string;
  fakeBin: string;
  logFile: string;
  cacheHome: string;
  userMcp: string;
  projectMcp: string;
  userConfig: string;
  cliDir: string;
  appDir: string;
  env: Record<string, string>;
  writeJson(file: string, obj: unknown): void;
  setMcpList(text: string): void;
  setPluginList(plugins: unknown[]): void;
  setLiveTools(tools: string[], convId?: string): void;
  setVersion(v: string): void;
  setMode(mode: string): void;
  calls(): string[][];
  withEnv<T>(fn: () => Promise<T>): Promise<T>;
}

/** Build an isolated fake `agy` binary + synthetic `.gemini` state tree (zero personal data). */
function agySetup(): AgyFixture {
  const base = setup();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'faber-agy-ctx-'));
  const geminiDir = path.join(dir, 'gemini');
  const cliDir = path.join(geminiDir, 'antigravity-cli');
  const appDir = path.join(geminiDir, 'antigravity');
  const userMcp = path.join(geminiDir, 'config', 'mcp_config.json');
  const projectMcp = path.join(base.project, '.agents', 'mcp_config.json');
  const userConfig = path.join(geminiDir, 'config', 'config.json');
  const stateDir = path.join(dir, 'fake-state');
  const logFile = path.join(stateDir, 'calls.jsonl');
  fs.mkdirSync(path.dirname(userMcp), { recursive: true });
  fs.mkdirSync(cliDir, { recursive: true });
  fs.mkdirSync(appDir, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });

  const stateFile = path.join(stateDir, 'state.json');
  const state: Record<string, unknown> = {
    version: '1.5.22',
    mcpList: null,
    pluginList: null,
    liveTools: ['view_file', 'grep_search'],
    probeConvId: 'probe-conv-0001',
    mode: 'ok',
  };
  const saveState = () => fs.writeFileSync(stateFile, JSON.stringify(state, null, 2));
  saveState();

  const fakeBin = path.join(dir, 'fake-agy.mjs');
  fs.writeFileSync(
    fakeBin,
    `#!/usr/bin/env node
import * as fs from 'node:fs';
import * as path from 'node:path';
import { spawn } from 'node:child_process';

const args = process.argv.slice(2);
const stateFile = ${JSON.stringify(stateFile)};
const logFile = ${JSON.stringify(logFile)};
const geminiDir = ${JSON.stringify(geminiDir)};
const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
fs.appendFileSync(logFile, JSON.stringify(args) + '\\n');

if (args[0] === '--version') {
  process.stdout.write(state.version + '\\n');
  process.exit(0);
}

if (args[0] === 'mcp' && args[1] === 'list') {
  if (typeof state.mcpList === 'string') {
    process.stdout.write(state.mcpList);
    process.exit(0);
  }
  const mcpPath = path.join(geminiDir, 'config', 'mcp_config.json');
  if (!fs.existsSync(mcpPath)) process.exit(0);
  const cfg = JSON.parse(fs.readFileSync(mcpPath, 'utf8'));
  const servers = cfg.mcpServers || {};
  const names = Object.keys(servers);
  if (!names.length) process.exit(0);
  const lines = ['NAME  TYPE  STATUS  COMMAND/URL'];
  for (const n of names) {
    const status = servers[n].disabled === true ? 'disabled' : 'enabled';
    lines.push(n + '  stdio  ' + status + '  npx example');
  }
  process.stdout.write(lines.join('\\n') + '\\n');
  process.exit(0);
}

if (args[0] === 'plugin' && args[1] === 'list' && args[2] === '--json') {
  const list = Array.isArray(state.pluginList) ? state.pluginList : [];
  if (state.overridePluginList === true) {
    process.stdout.write(JSON.stringify(list) + '\\n');
    process.exit(0);
  }
  const cfgPath = path.join(geminiDir, 'config', 'config.json');
  let cfgPlugins = {};
  if (fs.existsSync(cfgPath)) {
    try { cfgPlugins = JSON.parse(fs.readFileSync(cfgPath, 'utf8')).plugins || {}; } catch {}
  }
  const merged = list.map((p) => {
    const dirName = p.path ? path.basename(p.path) : p.name;
    const enabled = cfgPlugins[dirName] && typeof cfgPlugins[dirName].enabled === 'boolean' ? cfgPlugins[dirName].enabled : p.enabled;
    return { ...p, enabled };
  });
  process.stdout.write(JSON.stringify(merged) + '\\n');
  process.exit(0);
}

if (args.includes('stream-json')) {
  if (state.mode === 'hang-with-child') {
    const parentPidFile = path.join(path.dirname(stateFile), 'parent.pid');
    const childPidFile = path.join(path.dirname(stateFile), 'child.pid');
    const c = spawn(process.execPath, ['-e', 'setInterval(() => {}, 10000)'], { stdio: 'ignore' });
    fs.writeFileSync(parentPidFile, String(process.pid));
    fs.writeFileSync(childPidFile, String(c.pid));
    setInterval(() => {}, 10000);
  } else if (state.mode === 'auth-required') {
    const parentPidFile = path.join(path.dirname(stateFile), 'parent.pid');
    const childPidFile = path.join(path.dirname(stateFile), 'child.pid');
    const c = spawn(process.execPath, ['-e', 'setInterval(() => {}, 10000)'], { stdio: 'ignore' });
    fs.writeFileSync(parentPidFile, String(process.pid));
    fs.writeFileSync(childPidFile, String(c.pid));
    process.stderr.write('Authentication required. Please visit the URL to log in:\\n');
    setInterval(() => {}, 10000);
  } else if (state.mode === 'cost') {
    process.stdout.write(JSON.stringify({ event: 'init', conversation_id: state.probeConvId, init: { tools: state.liveTools } }) + '\\n');
    process.stdout.write(JSON.stringify({ event: 'result', result: { usage: { input_tokens: 150, output_tokens: 10 } } }) + '\\n');
    process.exit(0);
  } else {
    const convId = state.probeConvId;
    const convDir = path.join(geminiDir, 'antigravity-cli', 'conversations');
    const brainDir = path.join(geminiDir, 'antigravity-cli', 'brain', convId);
    fs.mkdirSync(convDir, { recursive: true });
    fs.mkdirSync(brainDir, { recursive: true });
    fs.writeFileSync(path.join(convDir, convId + '.db'), 'synthetic-probe-db');
    fs.writeFileSync(path.join(brainDir, 'meta.txt'), 'synthetic');
    process.stdout.write(JSON.stringify({ event: 'init', conversation_id: convId, init: { tools: state.liveTools } }) + '\\n');
    process.exit(0);
  }
}
`,
    { mode: 0o755 },
  );

  const env: Record<string, string> = {
    FABER_CACHE_HOME: base.home,
    FABER_CACHE_AGY_BIN: fakeBin,
    FABER_CACHE_AGY_GEMINI_DIR: geminiDir,
  };

  return {
    dir,
    project: base.project,
    geminiDir,
    fakeBin,
    logFile,
    cacheHome: base.home,
    userMcp,
    projectMcp,
    userConfig,
    cliDir,
    appDir,
    env,
    writeJson(file: string, obj: unknown) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(obj, null, 2) + '\n');
    },
    setMcpList(text: string) {
      state.mcpList = text;
      saveState();
    },
    setPluginList(plugins: unknown[], override = false) {
      state.pluginList = plugins;
      state.overridePluginList = override;
      saveState();
    },
    setLiveTools(tools: string[], convId = 'probe-conv-0001') {
      state.liveTools = tools;
      state.probeConvId = convId;
      saveState();
    },
    setVersion(v: string) {
      state.version = v;
      saveState();
    },
    setMode(mode: string) {
      state.mode = mode;
      saveState();
    },
    calls() {
      if (!fs.existsSync(logFile)) return [];
      return fs
        .readFileSync(logFile, 'utf8')
        .trim()
        .split('\n')
        .filter(Boolean)
        .map((l) => JSON.parse(l) as string[]);
    },
    async withEnv<T>(fn: () => Promise<T>): Promise<T> {
      const prev: Record<string, string | undefined> = {};
      for (const [k, v] of Object.entries(env)) {
        prev[k] = process.env[k];
        process.env[k] = v;
      }
      try {
        return await fn();
      } finally {
        for (const [k, v] of Object.entries(prev)) {
          if (v === undefined) delete process.env[k];
          else process.env[k] = v;
        }
      }
    },
  };
}

function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

test('04 AC-02, AC-27: discovery reads both user and project MCP files, names source files, and reports version', async () => {
  const f = agySetup();
  f.writeJson(f.userMcp, {
    mcpServers: {
      alpha: { command: 'npx', args: ['alpha'] },
      beta: { command: 'npx', args: ['beta'], disabled: true },
    },
  });
  f.writeJson(f.projectMcp, {
    mcpServers: {
      gamma: { command: 'npx', args: ['gamma'] },
    },
  });
  await f.withEnv(async () => {
    const adapter = new AgyContextAdapter();
    const d = await adapter.discover(f.project, 'project');
    assert.equal(d.engineVersion, '1.5.22');
    const byName = (n: string) => d.items.find((i) => i.kind === 'mcp-server' && i.name === n)!;
    assert.equal(byName('alpha').surface, 'both');
    assert.equal(byName('alpha').state, 'on');
    assert.ok(byName('alpha').stateSource.includes(f.userMcp));
    assert.equal(byName('beta').state, 'off');
    assert.ok(byName('beta').stateSource.includes(f.userMcp));
    assert.equal(byName('gamma').state, 'on');
    assert.ok(byName('gamma').stateSource.includes(f.projectMcp));
    const list = formatList(d, AGY_CAPABILITIES, 'all', 'project');
    assert.match(list, /^agy 1\.5\.22/);
  });
});

test('04 AC-03, AC-04, AC-05, AC-07, AC-12, AC-13: GEMINI.md, built-in skills, built-in plugins, footer estimate', async () => {
  const f = agySetup();
  fs.writeFileSync(path.join(f.geminiDir, 'GEMINI.md'), 'x'.repeat(4000));
  const skill1 = path.join(f.cliDir, 'builtin', 'skills', 'alpha-skill');
  const skill2 = path.join(f.cliDir, 'builtin', 'skills', 'beta-skill');
  fs.mkdirSync(skill1, { recursive: true });
  fs.mkdirSync(skill2, { recursive: true });
  fs.writeFileSync(path.join(skill1, 'SKILL.md'), `---\nname: alpha-skill\ndescription: ${'a'.repeat(400)}\n---\nBody\n`);
  fs.writeFileSync(path.join(skill2, 'SKILL.md'), '# No frontmatter\n');
  fs.mkdirSync(path.join(f.cliDir, 'builtin', 'plugins', 'swarm'), { recursive: true });

  await f.withEnv(async () => {
    const adapter = new AgyContextAdapter();
    const d = await adapter.discover(f.project, 'user');
    const mem = d.items.find((i) => i.kind === 'memory-file')!;
    assert.equal(mem.tokens, 1000);
    assert.equal(mem.tokensSource, 'estimated');
    assert.equal(mem.switchable, 'shown for its size only');

    const s1 = d.items.find((i) => i.kind === 'skill' && i.name === 'alpha-skill')!;
    const s2 = d.items.find((i) => i.kind === 'skill' && i.name === 'beta-skill')!;
    assert.equal(s1.tokens, 100);
    assert.equal(s1.tokensSource, 'estimated');
    assert.equal(s1.switchable, 'no verified switch');
    assert.equal(s2.tokens, null);
    assert.equal(s2.tokensSource, 'unknown');
    assert.equal(s2.switchable, 'no verified switch');

    const plug = d.items.find((i) => i.kind === 'plugin' && i.name === 'swarm')!;
    assert.equal(plug.switchable, 'no verified switch');

    // Interactive screen checks: AC-05, AC-07, AC-12
    const screen = new ContextScreen(d, adapter, f.project, 'user');
    screen.cursor = screen.find('alpha-skill');
    await screen.key({ name: 'space', sequence: ' ' });
    assert.equal(screen.pending.size, 0);
    const rSkill = screen.render(120);
    assert.match(rSkill, /no verified switch/);
    assert.match(rSkill, /estimate; omits system prompt, built-in tool schemas, plugin-bundled rules, and workspace rules\/instructions/);

    screen.cursor = screen.find('~/.gemini/GEMINI.md');
    await screen.key({ name: 'space', sequence: ' ' });
    assert.equal(screen.pending.size, 0);
    assert.match(screen.render(120), /shown for its size only/);
  });
});

test('04 AC-06, AC-06b, AC-08, AC-16: MCP server toggle off/on preserves keys, backs up outside project, verifies without probe, no cache statement', async () => {
  const f = agySetup();
  const original = JSON.stringify(
    {
      mcpServers: {
        demo: {
          command: 'npx',
          args: ['demo-server'],
          env: { MODE: 'test' },
        },
      },
    },
    null,
    2,
  ) + '\n';
  fs.writeFileSync(f.userMcp, original);
  const demoCache = path.join(f.cliDir, 'mcp', 'demo');
  fs.mkdirSync(demoCache, { recursive: true });
  fs.writeFileSync(path.join(demoCache, 'instructions.md'), 'x'.repeat(400));

  await f.withEnv(async () => {
    const adapter = new AgyContextAdapter();
    const before = await adapter.discover(f.project, 'user');
    const srv = before.items.find((i) => i.kind === 'mcp-server' && i.name === 'demo')!;

    // Turn off (AC-06, AC-16)
    const planOff = adapter.plan([{ item: srv, to: 'off' }], 'user', f.project);
    assert.deepEqual(planOff.refusals, []);
    assert.deepEqual(planOff.notes, []); // AC-16: no cache or warm-base statement
    assert.doesNotMatch(planText(planOff), /cache|warm/i);
    adapter.apply(planOff);

    const backups = fs.readdirSync(backupDir(f.cacheHome));
    assert.ok(backups.length >= 1);
    const afterOffRaw = fs.readFileSync(f.userMcp, 'utf8');
    const afterOff = JSON.parse(afterOffRaw) as { mcpServers: { demo: Record<string, unknown> } };
    assert.deepEqual(Object.keys(afterOff.mcpServers.demo), ['command', 'args', 'env', 'disabled']);
    assert.equal(afterOff.mcpServers.demo.disabled, true);

    // Verify (AC-08): no stream-json probe started, reports estimated base total before/after
    const vOff = await adapter.verify([{ item: srv, to: 'off' }], before, f.project, 'user');
    assert.equal(vOff.rows[0].result, 'now off');
    assert.equal(vOff.totalBefore, before.baseTotal);
    assert.equal(vOff.totalAfter, (before.baseTotal ?? 0) - 100);
    assert.match(vOff.note, /CLI, App, and IDE sessions/);
    assert.ok(!f.calls().some((a) => a.includes('stream-json')));

    // Turn back on (AC-06b): deletes "disabled" key completely
    const afterOffDisc = await adapter.discover(f.project, 'user');
    const srvOff = afterOffDisc.items.find((i) => i.kind === 'mcp-server' && i.name === 'demo')!;
    const planOn = adapter.plan([{ item: srvOff, to: 'on' }], 'user', f.project);
    adapter.apply(planOn);
    const afterOn = JSON.parse(fs.readFileSync(f.userMcp, 'utf8')) as { mcpServers: { demo: Record<string, unknown> } };
    assert.equal('disabled' in afterOn.mcpServers.demo, false);
  });
});

test('04 AC-08b, AC-08c: verify reports "written, not confirmed" when CLI list disagrees with config file', async () => {
  const f = agySetup();
  f.writeJson(f.userMcp, { mcpServers: { demo: { command: 'npx' } } });
  f.setPluginList([{ name: 'Example Plugin', enabled: true, path: '/tmp/plugins/example-dir' }]);

  await f.withEnv(async () => {
    const adapter = new AgyContextAdapter();
    const before = await adapter.discover(f.project, 'user');
    const srv = before.items.find((i) => i.kind === 'mcp-server' && i.name === 'demo')!;
    const plug = before.items.find((i) => i.kind === 'plugin' && i.name === 'Example Plugin')!;

    // Disagreement on MCP server (AC-08b)
    const planMcp = adapter.plan([{ item: srv, to: 'off' }], 'user', f.project);
    adapter.apply(planMcp);
    f.setMcpList('NAME  TYPE  STATUS  COMMAND/URL\ndemo  stdio  enabled  npx\n');
    const vMcp = await adapter.verify([{ item: srv, to: 'off' }], before, f.project, 'user');
    assert.equal(vMcp.rows[0].result, 'written, not confirmed');

    // Disagreement on Plugin (AC-08c)
    const d2 = await adapter.discover(f.project, 'user');
    const planPlug = adapter.plan([{ item: plug, to: 'off' }], 'user', f.project);
    adapter.apply(planPlug);
    (f as unknown as { setPluginList(p: unknown[], o: boolean): void }).setPluginList(
      [{ name: 'Example Plugin', enabled: true, path: '/tmp/plugins/example-dir' }],
      true,
    );
    const vPlug = await adapter.verify([{ item: plug, to: 'off' }], d2, f.project, 'user');
    assert.equal(vPlug.rows[0].result, 'written, not confirmed');
  });
});

test('04 AC-09, AC-14, AC-28: default --list starts no live probe, shows CLI alwaysLoaded and IDE-only items, and version mismatch note', async () => {
  const f = agySetup();
  await f.withEnv(async () => {
    const lines: string[] = [];
    await runContext({ engine: 'agy', project: f.project, list: true }, (s) => lines.push(s));
    const out = lines.join('\n');
    assert.ok(!f.calls().some((a) => a.includes('stream-json')));
    assert.match(out, /\[-\] view_file \(CLI only\)/);
    assert.doesNotMatch(out, /\[\.\] view_file/);
    assert.match(out, /\[-\] read_file \(IDE only\) {2}\? {2}\(built into the engine\)/);

    // AC-28: newer version shows checked on 1.5.22
    f.setVersion('1.6.0');
    const lines2: string[] = [];
    await runContext({ engine: 'agy', project: f.project, list: true }, (s) => lines2.push(s));
    assert.match(lines2.join('\n'), /checked on 1\.5\.22/);
  });
});

test('04 AC-10: invalid JSON or JSONC in mcp_config.json or config.json is read-only and blocks saving', async () => {
  const f = agySetup();
  const jsonc = '{\n  // comment makes this invalid JSON\n  "mcpServers": { "demo": { "command": "npx" } }\n}\n';
  fs.writeFileSync(f.userMcp, jsonc);
  fs.writeFileSync(f.userConfig, '{ broken json');
  f.setPluginList([{ name: 'Example Plugin', enabled: true, path: '/tmp/plugins/example-dir' }]);

  await f.withEnv(async () => {
    const adapter = new AgyContextAdapter();
    const d = await adapter.discover(f.project, 'user');
    assert.ok(f.userMcp in d.invalidFiles);
    assert.ok(f.userConfig in d.invalidFiles);
    const plug = d.items.find((i) => i.kind === 'plugin' && i.name === 'Example Plugin')!;
    assert.ok(plug, 'plugins remain listed read-only when config.json is invalid');
    assert.notEqual(plug.switchable, true);
    const plan = adapter.plan([{ item: plug, to: 'off' }], 'user', f.project);
    assert.ok(plan.refusals.some((r) => r.includes('config.json')));
    assert.throws(() => adapter.apply(plan), /config\.json/);
    const list = formatList(d, AGY_CAPABILITIES, 'all', 'user');
    assert.match(list, /read-only:.*mcp_config\.json/);
    assert.match(list, /read-only:.*config\.json/);
    assert.equal(fs.readFileSync(f.userMcp, 'utf8'), jsonc);
    assert.equal(fs.readFileSync(f.userConfig, 'utf8'), '{ broken json');
  });
});

test('04 AC-11, AC-15, AC-26: missing agy, unsupported local scope, and --measure all exit non-zero without writing', async () => {
  const f = agySetup();
  await f.withEnv(async () => {
    await assert.rejects(
      runContext({ engine: 'agy', scope: 'local', project: f.project, list: true }),
      /local scope is not supported for Antigravity/,
    );
    await assert.rejects(
      runContext({ engine: 'agy', measure: true, project: f.project }),
      /sizes cannot be measured/,
    );
    process.env.FABER_CACHE_AGY_BIN = '/nonexistent/path/to/agy-missing';
    await assert.rejects(
      runContext({ engine: 'agy', project: f.project, list: true }),
      /Antigravity CLI not found/,
    );
  });
});

test('04 AC-17: user plugin toggles via config.json using folder basename when name differs and plugins key is missing', async () => {
  const f = agySetup();
  f.writeJson(f.userConfig, { theme: 'dark' });
  f.setPluginList([{ name: 'Display Name Plugin', enabled: true, path: '/synthetic/plugins/folder-key' }]);

  await f.withEnv(async () => {
    const adapter = new AgyContextAdapter();
    const before = await adapter.discover(f.project, 'user');
    const plug = before.items.find((i) => i.kind === 'plugin' && i.name === 'Display Name Plugin')!;
    assert.equal(plug.switchable, true);
    const plan = adapter.plan([{ item: plug, to: 'off' }], 'user', f.project);
    adapter.apply(plan);
    const cfg = JSON.parse(fs.readFileSync(f.userConfig, 'utf8')) as Record<string, unknown>;
    assert.deepEqual(cfg, { theme: 'dark', plugins: { 'folder-key': { enabled: false } } });
    const v = await adapter.verify([{ item: plug, to: 'off' }], before, f.project, 'user');
    assert.equal(v.rows[0].result, 'now off');
  });
});

test('04 AC-18: project-scope MCP server is read, toggled, and verified in .agents/mcp_config.json with backup outside project', async () => {
  const f = agySetup();
  f.writeJson(f.projectMcp, { mcpServers: { localSrv: { command: 'node', args: ['srv.js'] } } });

  await f.withEnv(async () => {
    const adapter = new AgyContextAdapter();
    const before = await adapter.discover(f.project, 'project');
    const srv = before.items.find((i) => i.kind === 'mcp-server' && i.name === 'localSrv')!;
    assert.equal(srv.switchable, true);
    const plan = adapter.plan([{ item: srv, to: 'off' }], 'project', f.project);
    adapter.apply(plan);
    const after = JSON.parse(fs.readFileSync(f.projectMcp, 'utf8')) as { mcpServers: { localSrv: { disabled?: boolean } } };
    assert.equal(after.mcpServers.localSrv.disabled, true);
    // Backup lives outside project
    assert.deepEqual(fs.readdirSync(path.dirname(f.projectMcp)), ['mcp_config.json']);
    assert.ok(fs.readdirSync(backupDir(f.cacheHome)).length >= 1);
    const v = await adapter.verify([{ item: srv, to: 'off' }], before, f.project, 'project');
    assert.equal(v.rows[0].result, 'now off');
  });
});

test('04 AC-19, AC-19b, AC-19c, AC-20: lazy/eager MCP tool tokens, instructions.md, disabled server split, CLI cache preference, orphan ignored', async () => {
  const f = agySetup();
  f.writeJson(f.userMcp, {
    mcpServers: {
      demo: { command: 'npx' },
      eagerSrv: { command: 'npx', tools: { run_query: { eager: true } } },
      offSrv: { command: 'npx', disabled: true },
    },
  });
  // CLI cache for demo (preferred over App cache)
  const demoCli = path.join(f.cliDir, 'mcp', 'demo');
  const demoApp = path.join(f.appDir, 'mcp', 'demo');
  fs.mkdirSync(demoCli, { recursive: true });
  fs.mkdirSync(demoApp, { recursive: true });
  fs.writeFileSync(path.join(demoCli, 'search_docs.json'), 'a'.repeat(2000));
  fs.writeFileSync(path.join(demoApp, 'search_docs.json'), 'b'.repeat(9999));

  // Eager server with instructions.md
  const eagerCli = path.join(f.cliDir, 'mcp', 'eagerSrv');
  fs.mkdirSync(eagerCli, { recursive: true });
  fs.writeFileSync(path.join(eagerCli, 'instructions.md'), 'i'.repeat(400));
  fs.writeFileSync(path.join(eagerCli, 'run_query.json'), 'q'.repeat(800));

  // Disabled server with lazy tool
  const offCli = path.join(f.cliDir, 'mcp', 'offSrv');
  fs.mkdirSync(offCli, { recursive: true });
  fs.writeFileSync(path.join(offCli, 'search_docs.json'), 'c'.repeat(1200));

  // Orphan cache folder
  const orphanCli = path.join(f.cliDir, 'mcp', 'orphanSrv');
  fs.mkdirSync(orphanCli, { recursive: true });
  fs.writeFileSync(path.join(orphanCli, 'ghost.json'), 'g'.repeat(4000));

  await f.withEnv(async () => {
    const adapter = new AgyContextAdapter();
    const d = await adapter.discover(f.project, 'user');

    // AC-19: demo (4) + search_docs (11) => ceil(15/4) = 4 base, 500 deferred
    const demoTool = d.items.find((i) => i.kind === 'mcp-tool' && i.group === 'demo' && i.name === 'search_docs')!;
    assert.equal(demoTool.tokens, 4);
    assert.equal(demoTool.deferredTokens, 500);
    const demoSrv = d.items.find((i) => i.kind === 'mcp-server' && i.name === 'demo')!;
    assert.equal(demoSrv.tokens, 4);
    assert.equal(demoSrv.deferredTokens, 500);
    assert.ok(demoSrv.stateSource.includes(demoCli)); // AC-20: CLI cache preferred

    // AC-19b: eager tool (200) + instructions.md (100) = 300
    const eagerSrv = d.items.find((i) => i.kind === 'mcp-server' && i.name === 'eagerSrv')!;
    assert.equal(eagerSrv.tokens, 300);
    assert.equal(eagerSrv.deferredTokens, undefined);

    // AC-19c: disabled server keeps split on row (offSrv(6)+search_docs(11)=17 => ceil(17/4)=5, 300 deferred) and contributes 0 to baseTotal
    const offSrv = d.items.find((i) => i.kind === 'mcp-server' && i.name === 'offSrv')!;
    assert.equal(offSrv.state, 'off');
    assert.equal(offSrv.tokens, 5);
    assert.equal(offSrv.deferredTokens, 300);

    // AC-20: orphan ignored
    assert.equal(d.items.find((i) => i.name === 'orphanSrv'), undefined);
    assert.equal(d.baseTotal, 304); // 4 (demo) + 300 (eagerSrv) + 0 (offSrv)
  });
});

test('04 AC-21, AC-21b, AC-22: duplicate-scope MCP server, cross-scope MCP server, and project-scope user plugin are locked read-only', async () => {
  const f = agySetup();
  f.writeJson(f.userMcp, {
    mcpServers: {
      shared: { command: 'npx' },
      userOnly: { command: 'npx' },
    },
  });
  f.writeJson(f.projectMcp, {
    mcpServers: {
      shared: { command: 'npx' },
    },
  });
  f.setPluginList([{ name: 'User Plugin', enabled: true, path: '/synthetic/plugins/user-plugin' }]);

  await f.withEnv(async () => {
    const adapter = new AgyContextAdapter();
    const d = await adapter.discover(f.project, 'project');

    const shared = d.items.find((i) => i.kind === 'mcp-server' && i.name === 'shared')!;
    assert.equal(shared.switchable, 'no verified switch');
    const sharedDetail = explain(shared, AGY_CAPABILITIES);
    assert.match(sharedDetail, /mcp_config\.json.*mcp_config\.json/);

    const userOnly = d.items.find((i) => i.kind === 'mcp-server' && i.name === 'userOnly')!;
    assert.equal(userOnly.switchable, 'no verified switch');
    const userOnlyDetail = explain(userOnly, AGY_CAPABILITIES);
    assert.match(userOnlyDetail, /mcp_config\.json/);
    assert.match(userOnlyDetail, /--scope user/);

    const plug = d.items.find((i) => i.kind === 'plugin' && i.name === 'User Plugin')!;
    assert.equal(plug.switchable, 'no verified switch');
  });
});

test('04 AC-23, AC-23b: opt-in --live-tools marks live tools on, omitted catalog tools [.] inactive, and deletes only probe conversation record', async () => {
  const f = agySetup();
  const convDir = path.join(f.cliDir, 'conversations');
  fs.mkdirSync(convDir, { recursive: true });
  const existingDb = path.join(convDir, 'existing-0001.db');
  fs.writeFileSync(existingDb, 'keep-me');
  f.setLiveTools(['view_file', 'grep_search'], 'probe-conv-9999');

  await f.withEnv(async () => {
    const lines: string[] = [];
    await runContext({ engine: 'agy', project: f.project, liveTools: true, list: true }, (s) => lines.push(s));
    const out = lines.join('\n');
    assert.match(out, /\[-\] view_file \(CLI only\)/);
    assert.match(out, /\[-\] grep_search \(CLI only\)/);
    assert.match(out, /\[\.\] run_command \(CLI only\)/);

    // AC-23b: probe's own db & brain dir deleted; existing db untouched
    assert.equal(fs.existsSync(path.join(convDir, 'probe-conv-9999.db')), false);
    assert.equal(fs.existsSync(path.join(f.cliDir, 'brain', 'probe-conv-9999')), false);
    assert.equal(fs.readFileSync(existingDb, 'utf8'), 'keep-me');
  });
});

test('04 AC-24: opt-in --live-tools timeout kills the whole process group leaving no orphan child', async () => {
  const f = agySetup();
  f.setMode('hang-with-child');
  await f.withEnv(async () => {
    await assert.rejects(
      // 3 s, not 1: on a slow Windows runner the fake agy can still be spawning its child at 1 s,
      // so the timeout fired between writing parent.pid and child.pid and the test saw no child.
      runContext({ engine: 'agy', project: f.project, liveTools: true, timeoutSec: 3, list: true }),
      /timed out after 3 s: agy --input-format stream-json --output-format stream-json/,
    );
    const parentPidFile = path.join(f.dir, 'fake-state', 'parent.pid');
    const pidFile = path.join(f.dir, 'fake-state', 'child.pid');
    assert.equal(fs.existsSync(parentPidFile), true, 'fake agy parent.pid should exist');
    assert.equal(fs.existsSync(pidFile), true, 'fake agy child.pid should exist');
    const parentPid = Number(fs.readFileSync(parentPidFile, 'utf8').trim());
    const childPid = Number(fs.readFileSync(pidFile, 'utf8').trim());
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(isPidAlive(parentPid), false, `orphan parent ${parentPid} still running`);
    assert.equal(isPidAlive(childPid), false, `orphan child ${childPid} still running`);
  });
});

test('04 AC-24b: opt-in --live-tools aborts on Authentication required, kills process group, reports not logged in', async () => {
  const f = agySetup();
  f.setMode('auth-required');
  const t0 = Date.now();
  await f.withEnv(async () => {
    await assert.rejects(
      runContext({ engine: 'agy', project: f.project, liveTools: true, timeoutSec: 10, list: true }),
      /Antigravity CLI not logged in/,
    );
    assert.ok(Date.now() - t0 < 5000, 'should abort early before timeout');
    const parentPidFile = path.join(f.dir, 'fake-state', 'parent.pid');
    const pidFile = path.join(f.dir, 'fake-state', 'child.pid');
    assert.equal(fs.existsSync(parentPidFile), true, 'fake agy parent.pid should exist');
    assert.equal(fs.existsSync(pidFile), true, 'fake agy child.pid should exist');
    const parentPid = Number(fs.readFileSync(parentPidFile, 'utf8').trim());
    const childPid = Number(fs.readFileSync(pidFile, 'utf8').trim());
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(isPidAlive(parentPid), false, `orphan parent ${parentPid} still running`);
    assert.equal(isPidAlive(childPid), false, `orphan child ${childPid} still running`);
  });
});

test('04 AC-25: a configuration file changed between read and save is not overwritten', async () => {
  const f = agySetup();
  f.writeJson(f.userMcp, { mcpServers: { demo: { command: 'npx' } } });
  await f.withEnv(async () => {
    const adapter = new AgyContextAdapter();
    const d = await adapter.discover(f.project, 'user');
    const srv = d.items.find((i) => i.kind === 'mcp-server' && i.name === 'demo')!;
    const plan = adapter.plan([{ item: srv, to: 'off' }], 'user', f.project);
    const external = JSON.stringify({ mcpServers: { demo: { command: 'npx', args: ['external-edit'] } } }, null, 2) + '\n';
    fs.writeFileSync(f.userMcp, external);
    assert.throws(() => adapter.apply(plan), /changed since it was read/);
    assert.equal(fs.readFileSync(f.userMcp, 'utf8'), external);
  });
});

test('04 AC-29: plugin-bundled skills/MCP servers and user/workspace skills appear read-only with estimated sizes', async () => {
  const f = agySetup();
  const plugDir = path.join(f.dir, 'plugins', 'my-plug');
  const bundledSkillDir = path.join(plugDir, 'skills', 'plug-skill');
  fs.mkdirSync(bundledSkillDir, { recursive: true });
  fs.writeFileSync(path.join(bundledSkillDir, 'SKILL.md'), `---\nname: plug-skill\ndescription: ${'p'.repeat(200)}\n---\n`);
  f.setPluginList([
    {
      name: 'my-plug',
      enabled: true,
      path: plugDir,
      skills: ['plug-skill'],
      mcpServers: ['plug-mcp'],
    },
  ]);

  const userSkillDir = path.join(f.geminiDir, 'config', 'skills', 'user-skill');
  const wsSkillDir = path.join(f.project, '.agents', 'skills', 'ws-skill');
  fs.mkdirSync(userSkillDir, { recursive: true });
  fs.mkdirSync(wsSkillDir, { recursive: true });
  fs.writeFileSync(path.join(userSkillDir, 'SKILL.md'), `---\nname: user-skill\ndescription: ${'u'.repeat(160)}\n---\n`);
  fs.writeFileSync(path.join(wsSkillDir, 'SKILL.md'), `---\nname: ws-skill\ndescription: ${'w'.repeat(120)}\n---\n`);

  await f.withEnv(async () => {
    const adapter = new AgyContextAdapter();
    const d = await adapter.discover(f.project, 'user');
    const rows = buildRows(d);
    const plugIdx = rows.findIndex((r) => r.item?.name === 'my-plug');
    const nestedNames = rows.slice(plugIdx + 1, plugIdx + 3).map((r) => r.item?.name);
    assert.ok(nestedNames.includes('plug-skill'));
    assert.ok(nestedNames.includes('plug-mcp'));

    const bundledSkill = d.items.find((i) => i.name === 'plug-skill')!;
    assert.equal(bundledSkill.tokens, 50);
    assert.equal(bundledSkill.switchable, 'no verified switch');
    const bundledMcp = d.items.find((i) => i.name === 'plug-mcp')!;
    assert.equal(bundledMcp.group, 'my-plug');
    assert.equal(bundledMcp.switchable, 'no verified switch');

    const uSkill = d.items.find((i) => i.name === 'user-skill')!;
    assert.equal(uSkill.tokens, 40);
    assert.equal(uSkill.switchable, 'no verified switch');
    const wSkill = d.items.find((i) => i.name === 'ws-skill')!;
    assert.equal(wSkill.tokens, 30);
    assert.equal(wSkill.switchable, 'no verified switch');
  });
});

test('04 edge cases: --live-tools aborts on non-zero cost; format changes in mcp list fail cleanly', async () => {
  const f = agySetup();
  f.setMode('cost');
  await f.withEnv(async () => {
    await assert.rejects(
      runContext({ engine: 'agy', project: f.project, liveTools: true, list: true }),
      /cost something on Antigravity 1\.5\.22/,
    );
    f.setMode('ok');
    f.setMcpList('UNEXPECTED OUTPUT FORMAT\n');
    await assert.rejects(
      runContext({ engine: 'agy', project: f.project, list: true }),
      /Antigravity 1\.5\.22 `agy mcp list` format changed/,
    );
  });
});

test('04 hardening: probe never deletes pre-existing conversation IDs, schema lookup rejects path traversal, and --json includes estimate metadata', async () => {
  const f = agySetup();
  const convDir = path.join(f.cliDir, 'conversations');
  const brainDir = path.join(f.cliDir, 'brain', 'pre-existing-conv');
  fs.mkdirSync(convDir, { recursive: true });
  fs.mkdirSync(brainDir, { recursive: true });
  const preDb = path.join(convDir, 'pre-existing-conv.db');
  fs.writeFileSync(preDb, 'keep-existing-db');
  fs.writeFileSync(path.join(brainDir, 'keep.txt'), 'keep-existing-brain');
  f.setLiveTools(['view_file'], 'pre-existing-conv');

  // Craft a workspace MCP server name attempting path traversal outside mcp/ cache dir.
  const escapeDir = path.join(f.cliDir, 'escape-target');
  fs.mkdirSync(escapeDir, { recursive: true });
  fs.writeFileSync(path.join(escapeDir, 'instructions.md'), 's'.repeat(400));
  f.writeJson(f.projectMcp, { mcpServers: { '../escape-target': { command: 'npx' } } });

  await f.withEnv(async () => {
    const adapter = new AgyContextAdapter();
    const d = await adapter.discover(f.project, 'project', { liveTools: true });

    // Pre-existing conversation record must remain untouched even if probe echoed its ID.
    assert.equal(fs.existsSync(preDb), true);
    assert.equal(fs.existsSync(brainDir), true);

    // Path traversal server name must not read instructions.md outside mcp/ cache.
    const srv = d.items.find((i) => i.kind === 'mcp-server' && i.name === '../escape-target')!;
    assert.ok(srv);
    assert.equal(srv.tokens, null);

    // toJson includes baseTotalEstimated and totalNote.
    const json = toJson(d) as Record<string, unknown>;
    assert.equal(json.baseTotalEstimated, true);
    assert.equal(typeof json.totalNote, 'string');
  });
});
