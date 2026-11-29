#!/usr/bin/env node
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';

const args = process.argv.slice(2);
const dir = process.env.FAKE_DIR || '.';
fs.mkdirSync(dir, { recursive: true });

if (args.includes('--version')) {
  process.stdout.write(`${process.env.FAKE_AGY_VERSION || '1.5.19'}\n`);
  process.exit(0);
}

const rawStdin = fs.readFileSync(0, 'utf8').trim();
let content = rawStdin;
try {
  const parsed = JSON.parse(rawStdin.split('\n')[0] ?? '{}') as { message?: { content?: string } };
  if (typeof parsed.message?.content === 'string') content = parsed.message.content;
} catch {
  // Keep raw stdin if not JSON.
}

fs.appendFileSync(
  path.join(dir, 'agy-calls.jsonl'),
  JSON.stringify({ args, cwd: process.cwd(), depth: process.env.FABER_CACHE_DEPTH ?? null, content, pid: process.pid }) + '\n',
);

const delay = Number(process.env.FAKE_AGY_DELAY_MS || 0);
const run = () => {
  const convId = `agy-${crypto.randomUUID().slice(0, 8)}`;
  const modelIdx = args.indexOf('--model');
  const model = modelIdx >= 0 ? args[modelIdx + 1] : 'default';

  process.stdout.write(
    JSON.stringify({ event: 'init', conversation_id: convId, init: { model, cwd: process.cwd(), tools: ['view_file', 'grep_search'] } }) + '\n',
  );
  process.stdout.write(
    JSON.stringify({ event: 'step_update', step_update: { conversation_id: convId, step_index: 0, state: 'DONE', step_type: 'user_input' } }) + '\n',
  );

  if (process.env.FAKE_AGY_ERROR) {
    process.stdout.write(
      JSON.stringify({ event: 'result', result: { conversation_id: convId, status: 'ERROR', error: process.env.FAKE_AGY_ERROR, num_turns: 0 } }) + '\n',
    );
    process.exit(1);
  }

  // Approximate token counts from content length (1 token ~ 4 chars, plus fixed system prompt overhead).
  const totalPrompt = Math.max(100, Math.round(content.length / 4) + 1000);
  const splitIdx = content.lastIndexOf('\n\n');
  const prefixText = splitIdx >= 0 ? content.slice(0, splitIdx) : content;
  const prefixHash = crypto.createHash('sha256').update(prefixText).digest('hex').slice(0, 16);
  const prefixFile = path.join(dir, 'agy-prefixes.json');
  let seenPrefixes: Record<string, number> = {};
  try {
    seenPrefixes = JSON.parse(fs.readFileSync(prefixFile, 'utf8')) as Record<string, number>;
  } catch {
    seenPrefixes = {};
  }
  const seenBefore = Boolean(seenPrefixes[prefixHash]);
  seenPrefixes[prefixHash] = (seenPrefixes[prefixHash] ?? 0) + 1;
  fs.writeFileSync(prefixFile, JSON.stringify(seenPrefixes));

  const ratioEnv = process.env.FAKE_AGY_CACHE_RATIO;
  const hitRatio = ratioEnv !== undefined ? Number(ratioEnv) : seenBefore ? 0.95 : 0;
  const firstCacheRead = Math.round(totalPrompt * hitRatio);
  const firstInput = Math.max(0, totalPrompt - firstCacheRead);
  const firstUsage = {
    input_tokens: firstInput,
    output_tokens: 12,
    thinking_tokens: 5,
    cache_read_tokens: firstCacheRead,
    total_tokens: firstInput + 12,
  };

  const turns = Math.max(1, Number(process.env.FAKE_AGY_TURNS || 1));
  let totalInput = firstInput;
  let totalCacheRead = firstCacheRead;
  let totalOutput = 12;

  process.stdout.write(
    JSON.stringify({ event: 'step_update', step_update: { conversation_id: convId, step_index: 1, state: 'ACTIVE', step_type: 'agent_response', text_delta: 'ok' } }) + '\n',
  );
  process.stdout.write(
    JSON.stringify({ event: 'step_update', step_update: { conversation_id: convId, step_index: 1, state: 'DONE', step_type: 'agent_response', text_delta: '', usage: firstUsage } }) + '\n',
  );

  for (let t = 2; t <= turns; t++) {
    const turnCacheRead = totalPrompt + t * 50;
    const turnInput = 25;
    totalInput += turnInput;
    totalCacheRead += turnCacheRead;
    totalOutput += 10;
    process.stdout.write(
      JSON.stringify({
        event: 'step_update',
        step_update: {
          conversation_id: convId,
          step_index: t,
          state: 'DONE',
          step_type: 'agent_response',
          text_delta: '',
          usage: { input_tokens: turnInput, output_tokens: 10, thinking_tokens: 0, cache_read_tokens: turnCacheRead, total_tokens: turnInput + 10 },
        },
      }) + '\n',
    );
  }

  process.stdout.write(
    JSON.stringify({
      event: 'result',
      result: {
        conversation_id: convId,
        status: 'SUCCESS',
        response: 'ok',
        num_turns: turns,
        usage: {
          input_tokens: totalInput,
          output_tokens: totalOutput,
          thinking_tokens: 5,
          cache_read_tokens: totalCacheRead,
          total_tokens: totalInput + totalOutput,
        },
      },
    }) + '\n',
  );
};

if (delay > 0) {
  setTimeout(run, delay);
} else {
  run();
}
