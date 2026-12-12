import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  DesktopBaseRegistry,
  recordSessionUsage,
  saveDesktopPluginSettings,
  sessionSizeFields,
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

function prompt(sessionId: string, at: string, content: unknown = 'do the task'): string {
  return JSON.stringify({ type: 'user', sessionId, timestamp: at, message: { content } });
}

function modelLine(sessionId: string, id: string, at: string, read: number, write: number, input: number, model: string): string {
  return JSON.stringify({
    type: 'assistant',
    sessionId,
    timestamp: at,
    message: { id, model, usage: { input_tokens: input, cache_creation_input_tokens: write, cache_read_input_tokens: read, output_tokens: 5 } },
  });
}

test('06 AC-67: the Stop hook keeps the size fields, and older records count as unknown', () => {
  const e = setup();
  // A base recorded before these fields existed: its usage has only the old fields.
  const old = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-sonnet-5-5',
    sessionId: 'old-base',
    hostSessionId: 'local_old-base',
    now: Date.parse('2026-12-11T09:00:00.000Z'),
  });
  const reg = new DesktopBaseRegistry(e.home);
  reg.update(old.base.id, (b) => {
    b.sessionUsage = {
      'old-base': { firstRead: 0, read: 10, write: 20, input: 3, output: 1, requests: 1, lastRequestAt: null, updatedAt: '2026-12-11T09:05:00.000Z' },
    };
  });
  const before = sessionSizeFields(reg.get(old.base.id)?.sessionUsage?.['old-base']);
  for (const k of ['transcriptPath', 'firstInput', 'firstWrite', 'firstModel', 'lastRequestAt', 'lastRequestSize', 'skillTurnSize', 'skillTurnFirst'] as const) {
    assert.equal(before[k], null, `${k} is unknown on an older record`);
  }

  // A new base: the skill's turn is the session's first and ends at 70,000 tokens.
  const res = startDesktopBase(e.home, e.ctx().config, {
    project: e.project,
    model: 'claude-opus-5-5',
    sessionId: 'base-67',
    hostSessionId: 'local_base-67',
    now: Date.parse('2026-12-12T09:00:30.000Z'),
  });
  const baseLines = [
    prompt('base-67', '2026-12-12T09:00:00.000Z', '<command-name>/faber-cache-desktop:faber-cache-base</command-name>'),
    JSON.stringify({ type: 'user', sessionId: 'base-67', timestamp: '2026-12-12T09:00:00.500Z', isMeta: true, message: { content: 'skill body' } }),
    modelLine('base-67', 'b1', '2026-12-12T09:00:10.000Z', 20000, 27000, 3, 'claude-opus-5-5'),
    prompt('base-67', '2026-12-12T09:00:20.000Z', [{ type: 'tool_result', content: 'ok' }]),
    modelLine('base-67', 'b2', '2026-12-12T09:00:40.000Z', 47000, 22998, 2, 'claude-opus-5-5'),
    modelLine('base-67', 'b2', '2026-12-12T09:00:41.000Z', 47000, 22998, 2, 'claude-opus-5-5'),
    prompt('base-67', '2026-12-12T09:30:00.000Z', '18:00'),
    modelLine('base-67', 'b3', '2026-12-12T09:30:05.000Z', 70000, 900, 4, 'claude-opus-5-5'),
  ];
  const baseTranscript = path.join(e.home, 'base-67.jsonl');
  fs.writeFileSync(baseTranscript, baseLines.join('\n'));
  const rb = recordSessionUsage(e.home, { sessionId: 'base-67', transcriptPath: baseTranscript });
  assert.equal(rb.kind, 'base');
  const b = sessionSizeFields(reg.get(res.base.id)?.sessionUsage?.['base-67']);
  assert.equal(b.transcriptPath, baseTranscript);
  assert.equal(b.firstRead, 20000);
  assert.equal(b.firstInput, 3);
  assert.equal(b.firstWrite, 27000);
  assert.equal(b.firstModel, 'claude-opus-5-5');
  assert.equal(b.lastRequestAt, '2026-12-12T09:30:05.000Z');
  assert.equal(b.lastRequestSize, 70904);
  assert.equal(b.skillTurnSize, 70000, 'tool results and meta lines do not start a new turn');
  assert.equal(b.skillTurnFirst, true);

  // The skill-turn size is kept once found, even if the transcript later loses that turn.
  fs.writeFileSync(baseTranscript, baseLines.slice(6).join('\n'));
  recordSessionUsage(e.home, { sessionId: 'base-67', transcriptPath: baseTranscript });
  const kept = sessionSizeFields(reg.get(res.base.id)?.sessionUsage?.['base-67']);
  assert.equal(kept.skillTurnSize, 70000);
  assert.equal(kept.skillTurnFirst, true);

  // A fork: its first request's read, input, write and model; no skill-turn fields.
  reg.recordPromptActivity({ sessionId: 'fork-67', prompt: 'The user forked this session from local_base-67' });
  const forkTranscript67 = path.join(e.home, 'fork-67.jsonl');
  fs.writeFileSync(
    forkTranscript67,
    [
      ...baseLines.slice(0, 3),
      prompt('fork-67', '2026-12-12T09:40:00.000Z', 'The user forked this session from local_base-67'),
      modelLine('fork-67', 'f1', '2026-12-12T09:40:05.000Z', 70000, 2500, 3, 'claude-opus-5-5'),
      modelLine('fork-67', 'f2', '2026-12-12T09:41:00.000Z', 72500, 1200, 5, 'claude-opus-5-5'),
    ].join('\n'),
  );
  const rf = recordSessionUsage(e.home, { sessionId: 'fork-67', transcriptPath: forkTranscript67 });
  assert.equal(rf.kind, 'fork');
  const f = sessionSizeFields(reg.get(res.base.id)?.sessionUsage?.['fork-67']);
  assert.equal(f.transcriptPath, forkTranscript67);
  assert.deepEqual([f.firstRead, f.firstInput, f.firstWrite, f.firstModel], [70000, 3, 2500, 'claude-opus-5-5']);
  assert.equal(f.lastRequestAt, '2026-12-12T09:41:00.000Z');
  assert.equal(f.lastRequestSize, 73705);
  assert.equal(f.skillTurnSize, null);
  assert.equal(f.skillTurnFirst, null);

  // The older base gets the fields at its next turn's hook.
  const oldTranscript = path.join(e.home, 'old-base.jsonl');
  fs.writeFileSync(
    oldTranscript,
    [prompt('old-base', '2026-12-11T08:59:00.000Z'), modelLine('old-base', 'o1', '2026-12-11T09:10:00.000Z', 40000, 500, 2, 'claude-sonnet-5-5')].join('\n'),
  );
  recordSessionUsage(e.home, { sessionId: 'old-base', transcriptPath: oldTranscript });
  const after = sessionSizeFields(reg.get(old.base.id)?.sessionUsage?.['old-base']);
  assert.equal(after.lastRequestSize, 40502);
  assert.equal(after.firstModel, 'claude-sonnet-5-5');
});
