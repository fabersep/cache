import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  DesktopBaseRegistry,
  recordSessionUsage,
  saveDesktopPluginSettings,
  startDesktopBase,
  summarizeTranscriptUsage,
} from '../src/desktop-base.js';
import { planDesktopKeepWarm } from '../src/desktop-watcher.js';
import { setup } from './helpers.js';

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');
const HOOKS_JSON = path.join(REPO_ROOT, 'plugin', 'hooks', 'hooks.json');
const SKILL_FILE = path.join(REPO_ROOT, 'plugin', 'skills', 'faber-cache-base', 'SKILL.md');

function line(sessionId: string, id: string, at: string, read: number, write: number, input = 2): string {
  return JSON.stringify({
    type: 'assistant',
    sessionId,
    timestamp: at,
    message: { id, usage: { input_tokens: input, cache_creation_input_tokens: write, cache_read_input_tokens: read, output_tokens: 10 } },
  });
}

/** A fork transcript: the parent's copied history first, then the fork's own requests (each written twice). */
function forkTranscript(): string {
  return [
    line('base-1', 'm1', '2026-12-12T09:00:00.000Z', 0, 49000),
    line('base-1', 'm2', '2026-12-12T09:01:00.000Z', 49000, 16000),
    JSON.stringify({ type: 'user', sessionId: 'fork-1', message: { content: 'The user forked this session from local_base-1' } }),
    line('fork-1', 'm3', '2026-12-12T09:50:00.000Z', 65139, 2954),
    line('fork-1', 'm3', '2026-12-12T09:50:01.000Z', 65139, 2954),
    'not json',
    line('fork-1', 'm4', '2026-12-12T09:55:00.000Z', 68093, 3482, 4),
  ].join('\n');
}

test('06 AC-47: the Stop hook keeps a fork\'s own usage, and the first request\'s read from the base', () => {
  const u = summarizeTranscriptUsage(forkTranscript(), 'fork-1', Date.parse('2026-12-12T10:00:00.000Z'));
  assert.equal(u.firstRead, 65139);
  assert.equal(u.requests, 2, 'a request written as several lines counts once; parent lines are skipped');
  assert.equal(u.read, 65139 + 68093);
  assert.equal(u.write, 2954 + 3482);
  assert.equal(u.input, 6);
  assert.equal(u.lastRequestAt, '2026-12-12T09:55:00.000Z');

  const e = setup();
  const res = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-opus-5-5',
    sessionId: 'base-1',
    hostSessionId: 'local_base-1',
    now: Date.parse('2026-12-12T09:00:00.000Z'),
  });
  const reg = new DesktopBaseRegistry(e.home);
  reg.recordPromptActivity({ sessionId: 'fork-1', prompt: 'The user forked this session from local_base-1' });
  const transcript = path.join(e.home, 'fork-1.jsonl');
  fs.writeFileSync(transcript, forkTranscript());

  const r = recordSessionUsage(e.home, { sessionId: 'fork-1', transcriptPath: transcript });
  assert.equal(r.kind, 'fork');
  assert.equal(reg.get(res.base.id)?.sessionUsage?.['fork-1']?.firstRead, 65139);

  // A session that is neither the base nor a known fork is ignored.
  const other = recordSessionUsage(e.home, { sessionId: 'new-1', transcriptPath: transcript });
  assert.equal(other.kind, 'ignored');
  assert.equal(reg.get(res.base.id)?.sessionUsage?.['new-1'], undefined);

  const hooks = JSON.parse(fs.readFileSync(HOOKS_JSON, 'utf8')) as {
    hooks: Record<string, Array<{ hooks: Array<{ command: string }> }>>;
  };
  assert.equal(hooks.hooks.Stop?.[0]?.hooks?.[0]?.command, 'faber-cache desktop-hook-stop');
});

test('06 AC-48: keep-warm with no end time runs for the default span, and the setting changes it', () => {
  const e = setup();
  const now = Date.parse('2026-12-12T09:00:00.000Z');
  const res = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-opus-5-5',
    sessionId: 'base-48',
    hostSessionId: 'local_base-48',
    now,
  });
  const plan = planDesktopKeepWarm(e.home, { baseId: res.base.id, until: 'default', now });
  assert.equal(plan.enabled, true);
  assert.equal(plan.until, new Date(now + 4 * 3_600_000).toISOString());

  saveDesktopPluginSettings(e.home, { keepAwake: true, keepWarmHours: 2 });
  const plan2 = planDesktopKeepWarm(e.home, { baseId: res.base.id, until: 'default', now });
  assert.equal(plan2.until, new Date(now + 2 * 3_600_000).toISOString());

  const skill = fs.readFileSync(SKILL_FILE, 'utf8');
  assert.match(skill, /on by default/i);
  assert.match(skill, /--until <default\|HH:MM\|no>/);
  assert.doesNotMatch(skill, /Ask the developer whether/i, 'the skill asks no keep-warm question');
});
