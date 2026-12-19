import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  CHECK_INTERVAL_MS,
  CommandRunResult,
  CommandRunner,
  desktopUpdateLine,
  detectInstallation,
  detectInstalledPlugin,
  maybePrintTerminalNotice,
  maybeStartDailyCheck,
  NEW_DESKTOP_SESSION_LINE,
  readUpdateCheckState,
  runBackgroundUpdateCheck,
  runUpdateCommand,
  shouldStartDailyCheck,
  statusLineUpdateSegment,
  updateCheckPath,
  writeUpdateCheckState,
} from '../src/update.js';
import { getPackageVersion } from '../src/version.js';
import { setup } from './helpers.js';

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');
const MOD_PATH = path.join(REPO_ROOT, 'plugin', 'hooks', 'status-band.mjs');
const BASE_SKILL_PATH = path.join(REPO_ROOT, 'plugin', 'skills', 'faber-cache-base', 'SKILL.md');

function okRegistry(version = '0.13.0') {
  return async () => ({ ok: true, version, error: null });
}

function failRegistry(error = 'Could not reach the npm registry: network down') {
  return async () => ({ ok: false, version: null, error });
}

function npmGlobalInstall() {
  return () => ({ kind: 'npm-global' as const, command: 'npm install -g @fabersep/cache@latest', globalRoot: '/usr/local/lib/node_modules' });
}

function makeTempHome(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'faber-cache-update-'));
}

async function waitForFile(file: string, timeoutMs = 4000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (fs.existsSync(file)) return true;
    await new Promise((r) => setTimeout(r, 40));
  }
  return fs.existsSync(file);
}

interface MockRegistry {
  url: string;
  hits: () => number;
  close: () => Promise<void>;
}

async function startMockRegistry(handler: (req: http.IncomingMessage, res: http.ServerResponse) => void): Promise<MockRegistry> {
  let count = 0;
  const server = http.createServer((req, res) => {
    count++;
    handler(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('unexpected server address');
  return {
    url: `http://127.0.0.1:${addr.port}`,
    hits: () => count,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

// ============================================================================
// Group A: faber-cache update — package (FR-01)
// ============================================================================

test('13 AC-01: newer version installed and ends with faber-cache 0.12.0 → 0.13.0', async () => {
  const calls: Array<{ cmd: string; args: string[] }> = [];
  const out: string[] = [];
  const err: string[] = [];
  const runner: CommandRunner = (cmd, args) => {
    calls.push({ cmd, args });
    return { status: 0, stdout: '', stderr: '' };
  };
  const code = await runUpdateCommand(
    {},
    {
      runningVersion: '0.12.0',
      fetchLatest: okRegistry('0.13.0'),
      detectInstall: npmGlobalInstall(),
      detectPlugin: () => ({ claudeFound: false, installed: null }),
      runCommand: runner,
      stdout: (l) => out.push(l),
      stderr: (l) => err.push(l),
    },
  );
  assert.equal(code, 0);
  assert.deepEqual(calls, [{ cmd: 'npm', args: ['install', '-g', '@fabersep/cache@latest'] }]);
  assert.ok(out.includes('faber-cache 0.12.0 \u2192 0.13.0'));
  assert.equal(err.length, 0);
});

test('13 AC-02: already newest installs nothing and says up to date', async () => {
  const calls: string[] = [];
  const out: string[] = [];
  const code = await runUpdateCommand(
    {},
    {
      runningVersion: '0.13.0',
      fetchLatest: okRegistry('0.13.0'),
      detectInstall: npmGlobalInstall(),
      detectPlugin: () => ({ claudeFound: false, installed: null }),
      runCommand: (cmd) => {
        calls.push(cmd);
        return { status: 0, stdout: '', stderr: '' };
      },
      stdout: (l) => out.push(l),
      stderr: () => undefined,
    },
  );
  assert.equal(code, 0);
  assert.equal(calls.length, 0);
  assert.ok(out.includes('faber-cache 0.13.0 is up to date'));
});

test('13 AC-03: running newer than registry (0.14.0-dev vs 0.13.0) installs nothing', async () => {
  const calls: string[] = [];
  const out: string[] = [];
  const code = await runUpdateCommand(
    {},
    {
      runningVersion: '0.14.0-dev',
      fetchLatest: okRegistry('0.13.0'),
      detectInstall: npmGlobalInstall(),
      detectPlugin: () => ({ claudeFound: false, installed: null }),
      runCommand: (cmd) => {
        calls.push(cmd);
        return { status: 0, stdout: '', stderr: '' };
      },
      stdout: (l) => out.push(l),
      stderr: () => undefined,
    },
  );
  assert.equal(code, 0);
  assert.equal(calls.length, 0);
  assert.ok(out.includes('faber-cache 0.14.0-dev is up to date'));
});

test('13 AC-04: pnpm install prints pnpm command, installs nothing, exits 1', async () => {
  const det = detectInstallation({
    packageRoot: '/home/dev/.local/share/pnpm/global/5/node_modules/@fabersep/cache',
    npmGlobalRoot: '/usr/local/lib/node_modules',
  });
  assert.equal(det.kind, 'pnpm');
  const calls: string[] = [];
  const err: string[] = [];
  const code = await runUpdateCommand(
    {},
    {
      runningVersion: '0.12.0',
      fetchLatest: okRegistry('0.13.0'),
      detectInstall: () => det,
      detectPlugin: () => ({ claudeFound: true, installed: '0.12.0' }),
      runCommand: (cmd) => {
        calls.push(cmd);
        return { status: 0, stdout: '', stderr: '' };
      },
      stdout: () => undefined,
      stderr: (l) => err.push(l),
    },
  );
  assert.equal(code, 1);
  assert.equal(calls.length, 0);
  assert.match(err.join('\n'), /pnpm add -g @fabersep\/cache@latest/);
});

test('13 AC-05: npx run prints that npx @fabersep/cache@latest always runs newest', async () => {
  const det = detectInstallation({
    packageRoot: '/home/dev/.npm/_npx/12345/node_modules/@fabersep/cache',
    npmGlobalRoot: '/usr/local/lib/node_modules',
  });
  assert.equal(det.kind, 'npx');
  const calls: string[] = [];
  const err: string[] = [];
  const code = await runUpdateCommand(
    {},
    {
      runningVersion: '0.12.0',
      fetchLatest: okRegistry('0.13.0'),
      detectInstall: () => det,
      detectPlugin: () => ({ claudeFound: false, installed: null }),
      runCommand: (cmd) => {
        calls.push(cmd);
        return { status: 0, stdout: '', stderr: '' };
      },
      stdout: () => undefined,
      stderr: (l) => err.push(l),
    },
  );
  assert.equal(code, 1);
  assert.equal(calls.length, 0);
  assert.match(err.join('\n'), /npx @fabersep\/cache@latest always runs the newest version/);
});

test('13 AC-06: unwritable global folder prints npm command and write access note, never runs sudo', async () => {
  const det = detectInstallation({
    packageRoot: '/usr/local/lib/node_modules/@fabersep/cache',
    npmGlobalRoot: '/usr/local/lib/node_modules',
    isWritable: () => false,
  });
  assert.equal(det.kind, 'npm-unwritable');
  const calls: string[] = [];
  const err: string[] = [];
  const code = await runUpdateCommand(
    {},
    {
      runningVersion: '0.12.0',
      fetchLatest: okRegistry('0.13.0'),
      detectInstall: () => det,
      detectPlugin: () => ({ claudeFound: false, installed: null }),
      runCommand: (cmd) => {
        calls.push(cmd);
        return { status: 0, stdout: '', stderr: '' };
      },
      stdout: () => undefined,
      stderr: (l) => err.push(l),
    },
  );
  assert.equal(code, 1);
  assert.equal(calls.length, 0);
  const text = err.join('\n');
  assert.match(text, /npm install -g @fabersep\/cache@latest/);
  assert.match(text, /write access/i);
  assert.doesNotMatch(text, /\bsudo\b/);
});

test('13 AC-07: install failure prints error and npm command, exits 1', async () => {
  const err: string[] = [];
  const code = await runUpdateCommand(
    {},
    {
      runningVersion: '0.12.0',
      fetchLatest: okRegistry('0.13.0'),
      detectInstall: npmGlobalInstall(),
      detectPlugin: () => ({ claudeFound: false, installed: null }),
      runCommand: () => ({ status: 1, stdout: '', stderr: 'EPERM: file in use' }),
      stdout: () => undefined,
      stderr: (l) => err.push(l),
    },
  );
  assert.equal(code, 1);
  const text = err.join('\n');
  assert.match(text, /EPERM: file in use/);
  assert.match(text, /npm install -g @fabersep\/cache@latest/);
});

test('13 AC-08: no plugin command runs after a failed npm install', async () => {
  const calls: Array<{ cmd: string; args: string[] }> = [];
  const code = await runUpdateCommand(
    {},
    {
      runningVersion: '0.12.0',
      fetchLatest: okRegistry('0.13.0'),
      detectInstall: npmGlobalInstall(),
      detectPlugin: () => ({ claudeFound: true, installed: '0.12.0' }),
      runCommand: (cmd, args) => {
        calls.push({ cmd, args });
        return { status: 1, stdout: '', stderr: 'install failed' };
      },
      stdout: () => undefined,
      stderr: () => undefined,
    },
  );
  assert.equal(code, 1);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].cmd, 'npm');
});

test('13 AC-09: unreachable registry prints one line, runs nothing, exits 2', async () => {
  const calls: string[] = [];
  const err: string[] = [];
  const code = await runUpdateCommand(
    {},
    {
      runningVersion: '0.12.0',
      fetchLatest: failRegistry('Could not reach the npm registry: offline'),
      detectInstall: npmGlobalInstall(),
      detectPlugin: () => ({ claudeFound: true, installed: '0.12.0' }),
      runCommand: (cmd) => {
        calls.push(cmd);
        return { status: 0, stdout: '', stderr: '' };
      },
      stdout: () => undefined,
      stderr: (l) => err.push(l),
    },
  );
  assert.equal(code, 2);
  assert.equal(calls.length, 0);
  assert.equal(err.length, 1);
  assert.match(err[0], /registry/i);
});

// ============================================================================
// Group B: faber-cache update — desktop plugin (FR-02)
// ============================================================================

test('13 AC-10 & AC-11: older plugin runs marketplace + plugin update, prints arrow and new-session line', async () => {
  const calls: Array<{ cmd: string; args: string[] }> = [];
  const out: string[] = [];
  const code = await runUpdateCommand(
    {},
    {
      runningVersion: '0.12.0',
      env: {},
      fetchLatest: okRegistry('0.13.0'),
      detectInstall: npmGlobalInstall(),
      detectPlugin: () => ({ claudeFound: true, installed: '0.12.0' }),
      runCommand: (cmd, args) => {
        calls.push({ cmd, args });
        return { status: 0, stdout: '', stderr: '' };
      },
      stdout: (l) => out.push(l),
      stderr: () => undefined,
    },
  );
  assert.equal(code, 0);
  assert.deepEqual(calls, [
    { cmd: 'npm', args: ['install', '-g', '@fabersep/cache@latest'] },
    { cmd: 'claude', args: ['plugin', 'marketplace', 'update', 'fabersep-cache'] },
    { cmd: 'claude', args: ['plugin', 'update', 'faber-cache-desktop@fabersep-cache'] },
  ]);
  assert.ok(out.includes('plugin 0.12.0 \u2192 0.13.0'), 'AC-10: plugin arrow line');
  assert.ok(out.includes(NEW_DESKTOP_SESSION_LINE), 'AC-11: new desktop session line');
});

test('13 AC-12: plugin already newest runs no plugin command and prints no new-session line', async () => {
  const calls: Array<{ cmd: string; args: string[] }> = [];
  const out: string[] = [];
  const code = await runUpdateCommand(
    {},
    {
      runningVersion: '0.12.0',
      fetchLatest: okRegistry('0.13.0'),
      detectInstall: npmGlobalInstall(),
      detectPlugin: () => ({ claudeFound: true, installed: '0.13.0' }),
      runCommand: (cmd, args) => {
        calls.push({ cmd, args });
        return { status: 0, stdout: '', stderr: '' };
      },
      stdout: (l) => out.push(l),
      stderr: () => undefined,
    },
  );
  assert.equal(code, 0);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].cmd, 'npm');
  assert.ok(out.includes('plugin 0.13.0 is up to date'));
  assert.ok(!out.includes(NEW_DESKTOP_SESSION_LINE));
});

test('13 AC-13: plugin not installed skips plugin step and exits 0', async () => {
  const det = detectInstalledPlugin({
    claudeBin: 'claude',
    runCommand: () => ({ status: 0, stdout: JSON.stringify([{ id: 'other@market', version: '1.0.0' }]), stderr: '' }),
  });
  assert.deepEqual(det, { claudeFound: true, installed: null });
  const calls: string[] = [];
  const out: string[] = [];
  const code = await runUpdateCommand(
    {},
    {
      runningVersion: '0.13.0',
      fetchLatest: okRegistry('0.13.0'),
      detectInstall: npmGlobalInstall(),
      detectPlugin: () => det,
      runCommand: (cmd) => {
        calls.push(cmd);
        return { status: 0, stdout: '', stderr: '' };
      },
      stdout: (l) => out.push(l),
      stderr: () => undefined,
    },
  );
  assert.equal(code, 0);
  assert.equal(calls.length, 0);
  assert.match(out.join('\n'), /not installed/);
});

test('13 AC-14: claude not found skips plugin step and exits 0', async () => {
  const enoent = Object.assign(new Error('spawn claude ENOENT'), { code: 'ENOENT' });
  const det = detectInstalledPlugin({
    claudeBin: 'claude',
    runCommand: () => ({ status: null, stdout: '', stderr: '', error: enoent }),
  });
  assert.deepEqual(det, { claudeFound: false, installed: null });
  const calls: string[] = [];
  const out: string[] = [];
  const code = await runUpdateCommand(
    {},
    {
      runningVersion: '0.13.0',
      fetchLatest: okRegistry('0.13.0'),
      detectInstall: npmGlobalInstall(),
      detectPlugin: () => det,
      runCommand: (cmd) => {
        calls.push(cmd);
        return { status: 0, stdout: '', stderr: '' };
      },
      stdout: (l) => out.push(l),
      stderr: () => undefined,
    },
  );
  assert.equal(code, 0);
  assert.equal(calls.length, 0);
  assert.match(out.join('\n'), /claude was not found/);
});

test('13 AC-15 & AC-16: plugin update failure prints error + both plugin commands, exits 1, keeps installed package', async () => {
  let installedPkgVersion = '0.12.0';
  const err: string[] = [];
  const out: string[] = [];
  const runner: CommandRunner = (cmd, args): CommandRunResult => {
    if (cmd === 'npm' && args[0] === 'install') {
      installedPkgVersion = '0.13.0';
      return { status: 0, stdout: '', stderr: '' };
    }
    if (args[1] === 'marketplace') return { status: 0, stdout: '', stderr: '' };
    return { status: 1, stdout: '', stderr: 'plugin registry timeout' };
  };
  const code = await runUpdateCommand(
    {},
    {
      runningVersion: '0.12.0',
      env: {},
      fetchLatest: okRegistry('0.13.0'),
      detectInstall: npmGlobalInstall(),
      detectPlugin: () => ({ claudeFound: true, installed: '0.12.0' }),
      runCommand: runner,
      stdout: (l) => out.push(l),
      stderr: (l) => err.push(l),
    },
  );
  assert.equal(code, 1);
  const errText = err.join('\n');
  assert.match(errText, /plugin registry timeout/);
  assert.match(errText, /claude plugin marketplace update fabersep-cache/);
  assert.match(errText, /claude plugin update faber-cache-desktop@fabersep-cache/);
  assert.equal(installedPkgVersion, '0.13.0', 'AC-16: newly installed package stays installed');
  assert.ok(out.includes('faber-cache 0.12.0 \u2192 0.13.0'));
});

// ============================================================================
// Group C: faber-cache update --check (FR-03)
// ============================================================================

test('13 AC-17: --check with older package prints versions, installs nothing, exits 1', async () => {
  const calls: string[] = [];
  const out: string[] = [];
  const code = await runUpdateCommand(
    { check: true },
    {
      runningVersion: '0.12.0',
      fetchLatest: okRegistry('0.13.0'),
      detectPlugin: () => ({ claudeFound: true, installed: '0.12.0' }),
      runCommand: (cmd) => {
        calls.push(cmd);
        return { status: 0, stdout: '', stderr: '' };
      },
      stdout: (l) => out.push(l),
      stderr: () => undefined,
    },
  );
  assert.equal(code, 1);
  assert.equal(calls.length, 0);
  const text = out.join('\n');
  assert.match(text, /0\.12\.0/);
  assert.match(text, /0\.13\.0/);
});

test('13 AC-18: --check with both package and plugin newest exits 0', async () => {
  const code = await runUpdateCommand(
    { check: true },
    {
      runningVersion: '0.13.0',
      fetchLatest: okRegistry('0.13.0'),
      detectPlugin: () => ({ claudeFound: true, installed: '0.13.0' }),
      stdout: () => undefined,
      stderr: () => undefined,
    },
  );
  assert.equal(code, 0);
});

test('13 AC-19: --check with only plugin older exits 1', async () => {
  const code = await runUpdateCommand(
    { check: true },
    {
      runningVersion: '0.13.0',
      fetchLatest: okRegistry('0.13.0'),
      detectPlugin: () => ({ claudeFound: true, installed: '0.12.0' }),
      stdout: () => undefined,
      stderr: () => undefined,
    },
  );
  assert.equal(code, 1);
});

test('13 AC-20: --check with unreachable registry prints one line and exits 2', async () => {
  const err: string[] = [];
  const code = await runUpdateCommand(
    { check: true },
    {
      runningVersion: '0.12.0',
      fetchLatest: failRegistry('Could not reach the npm registry: EAI_AGAIN'),
      stdout: () => undefined,
      stderr: (l) => err.push(l),
    },
  );
  assert.equal(code, 2);
  assert.equal(err.length, 1);
  assert.match(err[0], /registry/i);
});

test('13 AC-21: --check --json prints one JSON object with all named fields', async () => {
  const out: string[] = [];
  const code = await runUpdateCommand(
    { check: true, json: true },
    {
      runningVersion: '0.12.0',
      fetchLatest: okRegistry('0.13.0'),
      detectPlugin: () => ({ claudeFound: true, installed: '0.12.0' }),
      stdout: (l) => out.push(l),
      stderr: () => undefined,
    },
  );
  assert.equal(code, 1);
  assert.equal(out.length, 1);
  assert.deepEqual(JSON.parse(out[0]), {
    running: '0.12.0',
    latest: '0.13.0',
    updateAvailable: true,
    plugin: { installed: '0.12.0', updateAvailable: true },
    error: null,
  });
});

test('13 AC-22: --check --json without plugin sets plugin to null', async () => {
  const out: string[] = [];
  const code = await runUpdateCommand(
    { check: true, json: true },
    {
      runningVersion: '0.12.0',
      fetchLatest: okRegistry('0.13.0'),
      detectPlugin: () => ({ claudeFound: true, installed: null }),
      stdout: (l) => out.push(l),
      stderr: () => undefined,
    },
  );
  assert.equal(code, 1);
  assert.equal(JSON.parse(out[0]).plugin, null);
});

test('13 AC-23: --check --json with unreachable registry prints one JSON object with error and exits 2', async () => {
  const out: string[] = [];
  const err: string[] = [];
  const code = await runUpdateCommand(
    { check: true, json: true },
    {
      runningVersion: '0.12.0',
      fetchLatest: failRegistry('Could not reach the npm registry: offline'),
      stdout: (l) => out.push(l),
      stderr: (l) => err.push(l),
    },
  );
  assert.equal(code, 2);
  assert.equal(out.length, 1);
  assert.equal(err.length, 0);
  const parsed = JSON.parse(out[0]);
  assert.equal(parsed.running, '0.12.0');
  assert.equal(parsed.latest, null);
  assert.equal(parsed.updateAvailable, false);
  assert.equal(parsed.plugin, null);
  assert.equal(typeof parsed.error, 'string');
  assert.ok(!parsed.error.includes('\n'));
});

// ============================================================================
// Group D: Daily check (FR-04)
// ============================================================================

test('13 AC-24: one check in 24 hours across two status runs', async () => {
  const env = setup();
  const reg = await startMockRegistry((_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ version: '9.9.9' }));
  });
  try {
    const extra = { FABER_CACHE_NO_UPDATE_CHECK: '', CI: '', npm_config_registry: reg.url };
    const r1 = env.cli(['status', '--project', env.project], extra);
    assert.equal(r1.code, 0);
    assert.ok(await waitForFile(updateCheckPath(env.home)), 'background check should write update-check.json');
    const state = readUpdateCheckState(env.home);
    assert.equal(state?.latest, '9.9.9');
    assert.ok(state?.checkedAt);

    const r2 = env.cli(['status', '--project', env.project], extra);
    assert.equal(r2.code, 0);
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(reg.hits(), 1, 'second status within 24h must not re-read registry');
  } finally {
    await reg.close();
  }
});

test('13 AC-25: failed check is not retried within 24 hours', async () => {
  const home = makeTempHome();
  const t0 = Date.parse('2026-12-19T10:00:00Z');
  await runBackgroundUpdateCheck(home, {
    nowMs: t0,
    runningVersion: '0.12.0',
    fetchLatest: failRegistry(),
  });
  const stored = readUpdateCheckState(home);
  assert.equal(stored?.latest, null);
  assert.equal(stored?.checkedAt, new Date(t0).toISOString());

  // 10 minutes later: must not retry
  assert.equal(
    shouldStartDailyCheck(home, {}, { cmd: 'status', env: {}, nowMs: t0 + 10 * 60_000 }),
    false,
  );
  // After 24 hours: may check again
  assert.equal(
    shouldStartDailyCheck(home, {}, { cmd: 'status', env: {}, nowMs: t0 + CHECK_INTERVAL_MS + 1000 }),
    true,
  );
});

test('13 AC-26: slow registry (30s) does not delay faber-cache status', async () => {
  const env = setup();
  const sockets = new Set<import('node:net').Socket>();
  const reg = await startMockRegistry((req, _res) => {
    sockets.add(req.socket);
    // Intentionally never respond (simulates 30s+ hang); background worker times out at 2s.
  });
  try {
    const start = Date.now();
    const r = env.cli(['status', '--project', env.project], {
      FABER_CACHE_NO_UPDATE_CHECK: '',
      CI: '',
      npm_config_registry: reg.url,
    });
    const elapsed = Date.now() - start;
    assert.equal(r.code, 0);
    assert.ok(elapsed < 3000, `status should not wait for slow registry (took ${elapsed}ms)`);
  } finally {
    for (const s of sockets) s.destroy();
    await reg.close();
  }
});

test('13 AC-27: check error leaves command stdout, stderr and exit status unchanged', async () => {
  const env = setup();
  const reg = await startMockRegistry((_req, res) => {
    res.writeHead(500);
    res.end('server error');
  });
  try {
    const off = env.cli(['status', '--project', env.project], { FABER_CACHE_NO_UPDATE_CHECK: '1', CI: '' });
    const on = env.cli(['status', '--project', env.project], {
      FABER_CACHE_NO_UPDATE_CHECK: '',
      CI: '',
      npm_config_registry: reg.url,
    });
    assert.equal(on.code, off.code);
    assert.equal(on.stdout, off.stdout);
    assert.equal(on.stderr, off.stderr);
    assert.ok(await waitForFile(updateCheckPath(env.home)));
    assert.equal(readUpdateCheckState(env.home)?.latest, null);
  } finally {
    await reg.close();
  }
});

test('13 AC-28: desktop-base starts the daily check in the background', async () => {
  const env = setup();
  const reg = await startMockRegistry((_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ version: '9.9.9' }));
  });
  try {
    const r = env.cli(['desktop-base', '--project', env.project, '--model', 'sonnet'], {
      FABER_CACHE_NO_UPDATE_CHECK: '',
      CI: '',
      npm_config_registry: reg.url,
      CLAUDE_CODE_SESSION_ID: 'sess-ac28',
    });
    assert.equal(r.code, 0);
    assert.ok(await waitForFile(updateCheckPath(env.home)));
    assert.equal(readUpdateCheckState(env.home)?.latest, '9.9.9');
    assert.equal(reg.hits(), 1);
  } finally {
    await reg.close();
  }
});

test('13 AC-29..AC-34 & AC-63: disallowed commands, depth marker, CI, and --json never start check', () => {
  const home = makeTempHome();
  assert.equal(shouldStartDailyCheck(home, {}, { cmd: 'mcp', env: {} }), false, 'AC-29: mcp');
  assert.equal(shouldStartDailyCheck(home, {}, { cmd: 'desktop-hook-prompt', env: {} }), false, 'AC-30: hook prompt');
  assert.equal(shouldStartDailyCheck(home, {}, { cmd: 'desktop-hook-stop', env: {} }), false, 'AC-30: hook stop');
  assert.equal(shouldStartDailyCheck(home, {}, { cmd: 'statusline', env: {} }), false, 'AC-31: statusline');
  assert.equal(shouldStartDailyCheck(home, {}, { cmd: 'terminal-watch', env: {} }), false, 'AC-32: terminal-watch');
  assert.equal(shouldStartDailyCheck(home, {}, { cmd: 'desktop-watch', env: {} }), false, 'AC-32: desktop-watch');
  assert.equal(shouldStartDailyCheck(home, {}, { cmd: 'status', env: { FABER_CACHE_DEPTH: '1' } }), false, 'AC-33: depth marker');
  assert.equal(shouldStartDailyCheck(home, {}, { cmd: 'status', env: { CI: 'true' } }), false, 'AC-34: CI');
  assert.equal(shouldStartDailyCheck(home, {}, { cmd: 'status', json: true, env: {} }), false, 'AC-63: --json');
  assert.equal(maybeStartDailyCheck(home, {}, { cmd: 'status', json: true, env: {} }), false, 'AC-63: maybeStartDailyCheck');
});

test('13 AC-35: broken result file prints no notice and is replaced whole by new check', async () => {
  const env = setup();
  fs.mkdirSync(env.home, { recursive: true });
  fs.writeFileSync(updateCheckPath(env.home), '{not valid json', 'utf8');
  assert.equal(readUpdateCheckState(env.home), null);

  const stderrLines: string[] = [];
  const printed = maybePrintTerminalNotice(env.home, {}, {
    cmd: 'status',
    stderrIsTTY: true,
    env: {},
    runningVersion: '0.12.0',
    stderr: (l) => stderrLines.push(l),
  });
  assert.equal(printed, false);
  assert.equal(stderrLines.length, 0);

  const reg = await startMockRegistry((_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ version: '9.9.9' }));
  });
  try {
    const r = env.cli(['status', '--project', env.project], {
      FABER_CACHE_NO_UPDATE_CHECK: '',
      CI: '',
      npm_config_registry: reg.url,
    });
    assert.equal(r.code, 0);
    const deadline = Date.now() + 4000;
    while (Date.now() < deadline && readUpdateCheckState(env.home) === null) {
      await new Promise((res) => setTimeout(res, 40));
    }
    assert.equal(readUpdateCheckState(env.home)?.latest, '9.9.9');
  } finally {
    await reg.close();
  }
});

// ============================================================================
// Group E: Terminal notice (FR-05)
// ============================================================================

test('13 AC-36: notice line printed to stderr, stdout unchanged', () => {
  const home = makeTempHome();
  writeUpdateCheckState(home, { latest: '0.13.0', checkedAt: new Date().toISOString() });
  const stderrLines: string[] = [];
  const printed = maybePrintTerminalNotice(home, {}, {
    cmd: 'status',
    stderrIsTTY: true,
    env: {},
    runningVersion: '0.12.0',
    stderr: (l) => stderrLines.push(l),
  });
  assert.equal(printed, true);
  assert.deepEqual(stderrLines, ['faber-cache 0.13.0 is available (you have 0.12.0): run faber-cache update']);
});

test('13 AC-37..AC-41: open, mcp, desktop-base, --version, and update print no terminal notice', () => {
  const home = makeTempHome();
  writeUpdateCheckState(home, { latest: '9.9.9', checkedAt: new Date().toISOString() });
  for (const cmd of ['open', 'mcp', 'desktop-base', 'update', 'handoff', 'statusline']) {
    const lines: string[] = [];
    const printed = maybePrintTerminalNotice(home, {}, {
      cmd,
      stderrIsTTY: true,
      env: {},
      runningVersion: '0.12.0',
      stderr: (l) => lines.push(l),
    });
    assert.equal(printed, false, `${cmd} must not print terminal notice`);
    assert.equal(lines.length, 0);
  }

  // AC-40: --version outputs only the version
  const env = setup();
  writeUpdateCheckState(env.home, { latest: '9.9.9', checkedAt: new Date().toISOString() });
  const ver = env.cli(['--version'], { FABER_CACHE_NO_UPDATE_CHECK: '', CI: '' });
  assert.equal(ver.code, 0);
  assert.equal(ver.stdout.trim(), getPackageVersion());
  assert.equal(ver.stderr, '');
});

test('13 AC-42: terminal notice shown at most once in 24 hours for the same version', () => {
  const home = makeTempHome();
  const t0 = Date.parse('2026-12-19T10:00:00Z');
  writeUpdateCheckState(home, { latest: '0.13.0', checkedAt: new Date(t0).toISOString() });
  const lines: string[] = [];
  assert.equal(
    maybePrintTerminalNotice(home, {}, {
      cmd: 'status',
      stderrIsTTY: true,
      env: {},
      nowMs: t0,
      runningVersion: '0.12.0',
      stderr: (l) => lines.push(l),
    }),
    true,
  );
  // 1 hour later: suppressed
  assert.equal(
    maybePrintTerminalNotice(home, {}, {
      cmd: 'status',
      stderrIsTTY: true,
      env: {},
      nowMs: t0 + 60 * 60_000,
      runningVersion: '0.12.0',
      stderr: (l) => lines.push(l),
    }),
    false,
  );
  assert.equal(lines.length, 1);
  // After 24h: allowed again
  assert.equal(
    maybePrintTerminalNotice(home, {}, {
      cmd: 'status',
      stderrIsTTY: true,
      env: {},
      nowMs: t0 + CHECK_INTERVAL_MS + 1000,
      runningVersion: '0.12.0',
      stderr: (l) => lines.push(l),
    }),
    true,
  );
  assert.equal(lines.length, 2);
});

test('13 AC-43..AC-46: non-TTY, --json, CI, and newer running version print no notice', () => {
  const home = makeTempHome();
  writeUpdateCheckState(home, { latest: '0.13.0', checkedAt: new Date().toISOString() });

  assert.equal(
    maybePrintTerminalNotice(home, {}, { cmd: 'status', stderrIsTTY: false, env: {}, runningVersion: '0.12.0', stderr: () => undefined }),
    false,
    'AC-43: non-TTY',
  );
  assert.equal(
    maybePrintTerminalNotice(home, {}, { cmd: 'stats', json: true, stderrIsTTY: true, env: {}, runningVersion: '0.12.0', stderr: () => undefined }),
    false,
    'AC-44: --json',
  );
  assert.equal(
    maybePrintTerminalNotice(home, {}, { cmd: 'status', stderrIsTTY: true, env: { CI: '1' }, runningVersion: '0.12.0', stderr: () => undefined }),
    false,
    'AC-45: CI',
  );
  assert.equal(
    maybePrintTerminalNotice(home, {}, { cmd: 'status', stderrIsTTY: true, env: {}, runningVersion: '0.14.0-dev', stderr: () => undefined }),
    false,
    'AC-46: running newer than stored',
  );
});

// ============================================================================
// Group F: Turning it off (FR-06)
// ============================================================================

test('13 AC-47..AC-49: env and config opt-outs stop check and terminal notice', () => {
  const home = makeTempHome();
  assert.equal(
    shouldStartDailyCheck(home, {}, { cmd: 'status', env: { FABER_CACHE_NO_UPDATE_CHECK: '1' } }),
    false,
    'AC-47: env opt-out stops check',
  );
  assert.equal(
    shouldStartDailyCheck(home, { updateCheck: false }, { cmd: 'status', env: {} }),
    false,
    'AC-49: config opt-out stops check',
  );

  writeUpdateCheckState(home, { latest: '0.13.0', checkedAt: new Date().toISOString() });
  assert.equal(
    maybePrintTerminalNotice(home, {}, {
      cmd: 'status',
      stderrIsTTY: true,
      env: { FABER_CACHE_NO_UPDATE_CHECK: '1' },
      runningVersion: '0.12.0',
      stderr: () => undefined,
    }),
    false,
    'AC-48: env opt-out stops notice',
  );
});

test('13 AC-50 & AC-51: update --check and update still read the registry when opted out', async () => {
  let hits = 0;
  const outCheck: string[] = [];
  const codeCheck = await runUpdateCommand(
    { check: true },
    {
      runningVersion: '0.12.0',
      env: { FABER_CACHE_NO_UPDATE_CHECK: '1' },
      fetchLatest: async () => {
        hits++;
        return { ok: true, version: '0.13.0', error: null };
      },
      detectPlugin: () => ({ claudeFound: false, installed: null }),
      stdout: (l) => outCheck.push(l),
      stderr: () => undefined,
    },
  );
  assert.equal(codeCheck, 1);
  assert.equal(hits, 1, 'AC-50: update --check still reads registry');
  assert.match(outCheck.join('\n'), /0\.13\.0/);

  const home = makeTempHome();
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ updateCheck: false }));
  const outUpd: string[] = [];
  const codeUpd = await runUpdateCommand(
    {},
    {
      home,
      runningVersion: '0.12.0',
      fetchLatest: async () => {
        hits++;
        return { ok: true, version: '0.13.0', error: null };
      },
      detectInstall: npmGlobalInstall(),
      detectPlugin: () => ({ claudeFound: false, installed: null }),
      runCommand: () => ({ status: 0, stdout: '', stderr: '' }),
      stdout: (l) => outUpd.push(l),
      stderr: () => undefined,
    },
  );
  assert.equal(codeUpd, 0);
  assert.equal(hits, 2, 'AC-51: update still reads registry with config updateCheck: false');
  assert.ok(outUpd.includes('faber-cache 0.12.0 \u2192 0.13.0'));
});

// ============================================================================
// Group G: Desktop app and status line (FR-07)
// ============================================================================

test('13 AC-52, AC-58, AC-61: desktop-base stderr update: note for package, plugin, and opt-out', () => {
  const env = setup();
  const running = getPackageVersion();
  writeUpdateCheckState(env.home, { latest: '9.9.9', checkedAt: new Date().toISOString() });

  // AC-52: package newer -> update: note on stderr, stdout only packet file paths, no terminal notice line
  const r1 = env.cli(['desktop-base', '--project', env.project, '--model', 'sonnet'], {
    FABER_CACHE_NO_UPDATE_CHECK: '',
    CI: '',
    CLAUDE_CODE_SESSION_ID: 'sess-ac52',
  });
  assert.equal(r1.code, 0);
  for (const line of r1.stdout.trim().split('\n').filter(Boolean)) {
    assert.ok(path.isAbsolute(line), `stdout must hold only packet file paths, got: ${line}`);
  }
  assert.match(r1.stderr, /^update: faber-cache 9\.9\.9 available: run faber-cache update$/m);
  assert.doesNotMatch(r1.stderr, /is available \(you have/);

  // AC-58: plugin older than running command -> update: note names plugin
  assert.equal(
    desktopUpdateLine(env.home, {}, { env: {}, runningVersion: '0.13.0', pluginVersion: '0.12.0' }),
    'faber-cache 9.9.9 available: run faber-cache update',
  );
  writeUpdateCheckState(env.home, { latest: running, checkedAt: new Date().toISOString() });
  assert.equal(
    desktopUpdateLine(env.home, {}, { env: {}, runningVersion: '0.13.0', pluginVersion: '0.12.0' }),
    'plugin 0.12.0 is older than faber-cache 0.13.0: run faber-cache update',
  );

  // AC-61: config updateCheck: false removes the update: note from desktop-base
  writeUpdateCheckState(env.home, { latest: '9.9.9', checkedAt: new Date().toISOString() });
  env.writeConfig({
    updateCheck: false,
    projects: { [env.project]: { packet: ['AGENTS.md', 'docs/master-prd.md'] } },
  });
  const rOff = env.cli(['desktop-base', '--project', env.project, '--model', 'sonnet'], {
    FABER_CACHE_NO_UPDATE_CHECK: '',
    CI: '',
    CLAUDE_CODE_SESSION_ID: 'sess-ac61',
  });
  assert.equal(rOff.code, 0);
  assert.doesNotMatch(rOff.stderr, /^update:/m);
});

test('13 AC-53: faber-cache-base skill documents repeating the update: note once in its report', () => {
  const skill = fs.readFileSync(BASE_SKILL_PATH, 'utf8');
  assert.match(skill, /`update: <text>`/);
  assert.match(skill, /Step 6/);
});

test('13 AC-54..AC-57 & AC-60: status band update line, no network, plugin fallback, precedence, and opt-out', async () => {
  const mod = (await import(pathToFileURL(MOD_PATH).href)) as {
    renderStatusBand: (host: unknown, e: unknown, options?: Record<string, unknown>) => Promise<string>;
  };
  const now = Date.parse('2026-12-19T10:30:00Z');
  const basesJson = JSON.stringify({
    cliVersion: '0.12.0',
    bases: [
      {
        id: 'base-1',
        project: '/proj',
        model: 'sonnet',
        startedAt: '2026-12-19T10:00:00Z',
        sessionId: 'sess-1',
        status: 'current',
        keepWarm: { enabled: false, pings: 0, state: 'off' },
        forkSessionIds: [],
      },
    ],
  });

  function makeHost(files: Record<string, string>) {
    return {
      fs: {
        read: async (p: string) => {
          for (const [k, v] of Object.entries(files)) {
            if (p.endsWith(k)) return v;
          }
          throw new Error(`ENOENT: ${p}`);
        },
      },
      env: { get: async (name: string) => (name === 'HOME' ? '/home/dev' : undefined) },
      session: { id: async () => 'sess-1', cwd: async () => '/proj' },
    };
  }

  // AC-54: package update line
  const text54 = await mod.renderStatusBand(
    makeHost({
      'desktop-bases.json': basesJson,
      'update-check.json': JSON.stringify({ latest: '0.13.0', checkedAt: '2026-12-19T10:00:00Z' }),
    }),
    {},
    { now: () => now, pluginVersion: '0.12.0' },
  );
  assert.match(text54, /faber-cache 0\.13\.0 available: run faber-cache update/);

  // AC-55: no stored check -> no network request and no update line
  const origFetch = globalThis.fetch;
  let fetchCalled = false;
  globalThis.fetch = (async () => {
    fetchCalled = true;
    throw new Error('band must not call fetch');
  }) as typeof fetch;
  try {
    const text55 = await mod.renderStatusBand(
      makeHost({ 'desktop-bases.json': basesJson }),
      {},
      { now: () => now, pluginVersion: '0.12.0' },
    );
    assert.equal(fetchCalled, false);
    assert.doesNotMatch(text55, /available: run faber-cache update|older than faber-cache/);
  } finally {
    globalThis.fetch = origFetch;
  }

  // AC-56: plugin older than installed faber-cache
  const bases013 = JSON.stringify({ ...JSON.parse(basesJson), cliVersion: '0.13.0' });
  const text56 = await mod.renderStatusBand(
    makeHost({
      'desktop-bases.json': bases013,
      'update-check.json': JSON.stringify({ latest: '0.13.0', checkedAt: '2026-12-19T10:00:00Z' }),
    }),
    {},
    { now: () => now, pluginVersion: '0.12.0' },
  );
  assert.match(text56, /plugin 0\.12\.0 is older than faber-cache 0\.13\.0: run faber-cache update/);

  // AC-57: both apply -> package line wins
  const text57 = await mod.renderStatusBand(
    makeHost({
      'desktop-bases.json': basesJson,
      'update-check.json': JSON.stringify({ latest: '0.13.0', checkedAt: '2026-12-19T10:00:00Z' }),
    }),
    {},
    { now: () => now, pluginVersion: '0.11.0' },
  );
  assert.match(text57, /faber-cache 0\.13\.0 available: run faber-cache update/);
  assert.doesNotMatch(text57, /plugin 0\.11\.0 is older/);

  // AC-60: config updateCheck: false hides the band line
  const text60 = await mod.renderStatusBand(
    makeHost({
      'desktop-bases.json': basesJson,
      'config.json': JSON.stringify({ updateCheck: false }),
      'update-check.json': JSON.stringify({ latest: '0.13.0', checkedAt: '2026-12-19T10:00:00Z' }),
    }),
    {},
    { now: () => now, pluginVersion: '0.11.0' },
  );
  assert.doesNotMatch(text60, /available: run faber-cache update|older than faber-cache/);
});

test('13 AC-59 & AC-62: statusline shows update segment and hides it on opt-out', () => {
  const env = setup();
  writeUpdateCheckState(env.home, { latest: '9.9.9', checkedAt: new Date().toISOString() });

  const input = JSON.stringify({
    context_window: { current_usage: { input_tokens: 1000, cache_read_input_tokens: 50_000, cache_creation_input_tokens: 500 } },
  });
  const rOn = env.cli(['statusline'], { FABER_CACHE_NO_UPDATE_CHECK: '', CI: '' }, input);
  assert.equal(rOn.code, 0);
  assert.match(rOn.stdout, /update 9\.9\.9/);

  const rOff = env.cli(['statusline'], { FABER_CACHE_NO_UPDATE_CHECK: '1', CI: '' }, input);
  assert.equal(rOff.code, 0);
  assert.doesNotMatch(rOff.stdout, /update 9\.9\.9/);

  // Also verify unit helper directly
  assert.equal(statusLineUpdateSegment(env.home, {}, { env: {}, runningVersion: '0.12.0' }), 'update 9.9.9');
  assert.equal(statusLineUpdateSegment(env.home, { updateCheck: false }, { env: {}, runningVersion: '0.12.0' }), null);
});
