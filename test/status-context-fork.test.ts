import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { runTask, runTasks, status, warm } from '../src/core.js';
import { ClaudeContextAdapter } from '../src/engines/claude-context.js';
import { formatList, toJson } from '../src/context/model.js';
import { ContextScreen } from '../src/context/screen.js';
import { extractApiRequestEvents } from '../src/telemetry.js';
import { setup } from './helpers.js';

// Group F: Status (FR-06) & Interactive Usage (FR-02.5)

test('05 AC-34: status shows a key runs and an unconfirmed likely-warm time', async () => {
  const e = setup();
  const t0900 = Date.parse('2026-12-11T09:00:00.000Z');
  const t0920 = Date.parse('2026-12-11T09:20:00.000Z');
  const t0950 = Date.parse('2026-12-11T09:50:00.000Z');
  const t1000 = Date.parse('2026-12-11T10:00:00.000Z');

  await runTask(e.ctx({ now: () => t0900 }), { project: e.project, route: 'system-prompt' }, 'first');
  await runTask(e.ctx({ now: () => t0920 }), { project: e.project, route: 'system-prompt' }, 'second');
  await runTask(e.ctx({ now: () => t0950 }), { project: e.project, route: 'system-prompt' }, 'third');

  const st = status(e.ctx({ now: () => t1000 }), { project: e.project });
  assert.equal(st.systemPromptKeys.length, 1);
  const key = st.systemPromptKeys[0];
  assert.equal(key.runCount, 3);
  assert.equal(key.runs.length, 3);
  assert.equal(key.likelyExpired, false);
  assert.equal(key.likelyWarmUntil, '2026-12-11T10:50:00.000Z');
  for (const r of key.runs) {
    assert.equal(typeof r.cacheRead, 'number');
    assert.equal(typeof r.cacheWrite, 'number');
  }

  // Also verify CLI output with relative timestamps (CLI uses real Date.now()) shows runs, likely warm until, and not confirmed.
  const eCli = setup();
  const now = Date.now();
  await runTask(eCli.ctx({ now: () => now - 60 * 60_000 }), { project: eCli.project, route: 'system-prompt' }, 'first');
  await runTask(eCli.ctx({ now: () => now - 40 * 60_000 }), { project: eCli.project, route: 'system-prompt' }, 'second');
  await runTask(eCli.ctx({ now: () => now - 10 * 60_000 }), { project: eCli.project, route: 'system-prompt' }, 'third');

  const cliRes = eCli.cli(['status', '--project', eCli.project]);
  assert.equal(cliRes.code, 0, cliRes.stderr);
  assert.match(cliRes.stdout, /read, .*written/);
  assert.match(cliRes.stdout, /likely warm until/i);
  assert.match(cliRes.stdout, /not confirmed/i);

  // Verify warm-up cost line (FR-06.4) appears when warm-ups exist.
  await runTasks(e.ctx({ now: () => t0950 }), { project: e.project, route: 'system-prompt' }, ['w1', 'w2']);
  const stWithWarmup = status(e.ctx({ now: () => t1000 }), { project: e.project });
  assert.equal(stWithWarmup.systemPromptKeys[0].warmupCount, 1);
  assert.ok(stWithWarmup.systemPromptKeys[0].warmupCostEquivalents > 0);
  assert.ok(stWithWarmup.systemPromptKeys[0].packetRewriteEquivalents > 0);
});

test('05 AC-37: status shows a key with no run in the lifetime as likely expired', async () => {
  const e = setup();
  const now = Date.now();
  const ninetyMinAgo = now - 90 * 60_000;

  await runTask(e.ctx({ now: () => ninetyMinAgo }), { project: e.project, route: 'system-prompt' }, 'old run');

  const st = status(e.ctx({ now: () => now }), { project: e.project });
  assert.equal(st.systemPromptKeys.length, 1);
  assert.equal(st.systemPromptKeys[0].likelyExpired, true);
  assert.equal(st.systemPromptKeys[0].likelyWarmUntil, null);

  const cliRes = e.cli(['status', '--project', e.project]);
  assert.equal(cliRes.code, 0, cliRes.stderr);
  assert.match(cliRes.stdout, /likely expired/i);
  assert.match(cliRes.stdout, /next session writes the packet once/i);
  assert.doesNotMatch(cliRes.stdout, /likely warm until/i);
});

test('05 AC-38: status with no record says so', () => {
  const e = setup();
  const st = status(e.ctx(), { project: e.project });
  assert.equal(st.hasRecords, false);
  assert.ok(st.packet.files.length > 0);

  const cliRes = e.cli(['status', '--project', e.project]);
  assert.equal(cliRes.code, 0, cliRes.stderr);
  assert.match(cliRes.stdout, /packet \(/);
  assert.match(cliRes.stdout, /no record yet/i);
});

test('05 AC-39: status says once that sessions it did not start are not seen', async () => {
  const e = setup();
  await runTask(e.ctx(), { project: e.project, route: 'system-prompt' }, 'task 1');
  await runTask(e.ctx(), { project: e.project, route: 'system-prompt' }, 'task 2');

  const cliRes = e.cli(['status', '--project', e.project]);
  assert.equal(cliRes.code, 0, cliRes.stderr);
  const matches = cliRes.stdout.match(/sessions not started by this tool are not counted/gi) ?? [];
  assert.equal(matches.length, 1, 'unseen-sessions note must appear exactly once');
});

test('05 AC-40: fork-route bases still appear in status', async () => {
  const e = setup();
  await warm(e.ctx(), { project: e.project, route: 'fork', mode: 'fixed' });
  await runTask(e.ctx(), { project: e.project, route: 'fork', mode: 'fixed' }, 'fork task');

  const st = status(e.ctx(), { project: e.project });
  assert.equal(st.rows.length, 1);
  assert.equal(st.rows[0].fresh, true);
  assert.equal(st.rows[0].uses, 1);

  const cliRes = e.cli(['status', '--project', e.project]);
  assert.equal(cliRes.code, 0, cliRes.stderr);
  assert.match(cliRes.stdout, /fixed\/read-only.*fresh.*uses 1/);
});

test('05 AC-57: telemetry events keep only main-thread usage and drop the e-mail', () => {
  // Unit check of extractApiRequestEvents: filters out side requests and strips email.
  const parsed = extractApiRequestEvents({
    resourceLogs: [
      {
        scopeLogs: [
          {
            logRecords: [
              {
                attributes: [
                  { key: 'event.name', value: { stringValue: 'claude_code.api_request' } },
                  { key: 'query_source', value: { stringValue: 'title' } },
                  { key: 'cache_read_tokens', value: { intValue: '999' } },
                ],
              },
              {
                attributes: [
                  { key: 'event.name', value: { stringValue: 'claude_code.api_request' } },
                  { key: 'query_source', value: { stringValue: 'repl_main_thread' } },
                  { key: 'input_tokens', value: { intValue: '5' } },
                  { key: 'cache_creation_tokens', value: { intValue: '20000' } },
                  { key: 'cache_read_tokens', value: { intValue: '10000' } },
                  { key: 'user.email', value: { stringValue: 'drop-me@example.invalid' } },
                ],
              },
            ],
          },
        ],
      },
    ],
  });
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].usage.cacheWrite, 20000);
  assert.equal(parsed[0].usage.cacheRead, 10000);
  assert.ok(!JSON.stringify(parsed).includes('drop-me@example.invalid'));
});

// 05 AC-65 (fresh-session open) is replaced by feature 11; see test/terminal-base.test.ts.

// Group H: Fork mode in context control (FR-08)

test('05 AC-42: context control shows fork mode measured default state', async () => {
  const e = setup();
  // Ensure no settings file sets fork mode.
  const userSettings = path.join(e.env.CLAUDE_CONFIG_DIR, 'settings.json');
  fs.writeFileSync(userSettings, JSON.stringify({ excludeDynamicSystemPromptSections: true }, null, 2));

  process.env.FAKE_VERSION = '2.1.345';
  try {
    const adapter = new ClaudeContextAdapter();
    const d = await adapter.discover(e.project, 'user');
    const settings = d.items.filter((i) => i.kind === 'setting');
    assert.equal(settings[0].id, 'excludeDynamicSystemPromptSections');
    assert.equal(settings[1].id, 'CLAUDE_CODE_FORK_SUBAGENT');
    assert.equal(settings[1].state, 'on');
    assert.deepEqual(settings[1].stateSource, ['not set']);
    assert.match(settings[1].summary, /forks inside one session read the parent from cache/i);

    const listOut = formatList(d, adapter.capabilities, 'all', 'user');
    assert.match(listOut, /excludeDynamicSystemPromptSections\n {2}\[x\] fork mode \(CLAUDE_CODE_FORK_SUBAGENT\)/);
  } finally {
    delete process.env.FAKE_VERSION;
  }
});

test('05 AC-43: an unmeasured version shows fork mode default as unknown', async () => {
  const e = setup();
  const userSettings = path.join(e.env.CLAUDE_CONFIG_DIR, 'settings.json');
  fs.writeFileSync(userSettings, JSON.stringify({ excludeDynamicSystemPromptSections: true }, null, 2));

  process.env.FAKE_VERSION = '2.1.332';
  try {
    const adapter = new ClaudeContextAdapter();
    const d = await adapter.discover(e.project, 'user');
    const forkItem = d.items.find((i) => i.id === 'CLAUDE_CODE_FORK_SUBAGENT');
    assert.ok(forkItem);
    assert.equal(forkItem.state, 'unknown');
    assert.deepEqual(forkItem.stateSource, ['not set']);

    const json = toJson(d) as { items: Array<Record<string, unknown>> };
    const jsonFork = json.items.find((i) => i.id === 'CLAUDE_CODE_FORK_SUBAGENT');
    assert.equal(jsonFork?.state, 'unknown');

    const listOut = formatList(d, adapter.capabilities, 'all', 'user');
    assert.match(listOut, /\[\?\] fork mode \(CLAUDE_CODE_FORK_SUBAGENT\).*unknown/i);
  } finally {
    delete process.env.FAKE_VERSION;
  }
});

test('05 AC-44: turning fork mode on changes only that setting', async () => {
  const e = setup();
  const userSettings = path.join(e.env.CLAUDE_CONFIG_DIR, 'settings.json');
  fs.writeFileSync(
    userSettings,
    JSON.stringify(
      {
        excludeDynamicSystemPromptSections: true,
        customKey: 'keep-me',
        env: {
          CLAUDE_CODE_FORK_SUBAGENT: '0',
          OTHER_FLAG: 'stay',
        },
      },
      null,
      2,
    ),
  );

  const adapter = new ClaudeContextAdapter();
  const d = await adapter.discover(e.project, 'user');
  const forkItem = d.items.find((i) => i.id === 'CLAUDE_CODE_FORK_SUBAGENT')!;
  assert.equal(forkItem.state, 'off');
  assert.deepEqual(forkItem.stateSource, [userSettings]);

  const plan = adapter.plan([{ item: forkItem, to: 'on' }], 'user', e.project);
  assert.equal(plan.refusals.length, 0);
  assert.equal(plan.steps.length, 1);
  adapter.apply(plan);

  const after = JSON.parse(fs.readFileSync(userSettings, 'utf8')) as Record<string, unknown>;
  assert.equal(after.excludeDynamicSystemPromptSections, true);
  assert.equal(after.customKey, 'keep-me');
  assert.deepEqual(after.env, {
    CLAUDE_CODE_FORK_SUBAGENT: '1',
    OTHER_FLAG: 'stay',
  });
});

test('05 AC-45: the screen confirms fork mode new state after the save', async () => {
  const e = setup();
  const userSettings = path.join(e.env.CLAUDE_CONFIG_DIR, 'settings.json');
  fs.writeFileSync(
    userSettings,
    JSON.stringify({ excludeDynamicSystemPromptSections: true, env: { CLAUDE_CODE_FORK_SUBAGENT: '0' } }, null, 2),
  );

  const adapter = new ClaudeContextAdapter();
  const initial = await adapter.discover(e.project, 'user');
  const screen = new ContextScreen(initial, adapter, e.project, 'user', 'all');

  const idx = screen.find('CLAUDE_CODE_FORK_SUBAGENT');
  assert.ok(idx >= 0, 'fork mode setting must be in screen rows');
  for (let i = 0; i < idx; i++) await screen.key({ name: 'down' });
  assert.equal(screen.current()?.id, 'CLAUDE_CODE_FORK_SUBAGENT');
  assert.equal(screen.current()?.state, 'off');

  // Toggle on, open plan, confirm save.
  await screen.key({ name: 'space' });
  await screen.key({ name: 'return' });
  await screen.key({ sequence: 'y' });

  const afterItem = screen.current();
  assert.ok(afterItem);
  assert.equal(afterItem.id, 'CLAUDE_CODE_FORK_SUBAGENT');
  assert.equal(afterItem.state, 'on');
  assert.deepEqual(afterItem.stateSource, [userSettings]);
});
