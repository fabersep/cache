#!/usr/bin/env node
/**
 * A fake `claude` CLI for tests. It keeps sessions in $FAKE_DIR and reports prompt-cache reads from
 * the longest block prefix an earlier request wrote, as the real engine does for identical prefixes.
 *
 * Switches (environment): FAKE_VERSION, FAKE_LOGGED_OUT, FAKE_DELAY_MS, FAKE_FAIL_WARMUPS (first n
 * warm-ups fail), FAKE_BASE_GAP (tokens of a base's own first request a resume does not reuse),
 * FAKE_TURNS (assistant turns per run). A message containing FAIL returns an engine error; one
 * containing `EDIT <file>` writes the file when the Edit tool is allowed.
 */
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';

const dir = process.env.FAKE_DIR ?? '/tmp/fake-claude';
fs.mkdirSync(path.join(dir, 'sessions'), { recursive: true });
const args = process.argv.slice(2);

function log(entry: Record<string, unknown>): void {
  fs.appendFileSync(path.join(dir, 'calls.jsonl'), JSON.stringify(entry) + '\n');
}

function out(ev: unknown): void {
  process.stdout.write(JSON.stringify(ev) + '\n');
}

function opt(name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

function tokens(s: string): number {
  return Math.ceil(s.length / 4);
}

function sha(s: string): string {
  return crypto.createHash('sha256').update(s).digest('hex');
}

function writeAtomic(file: string, data: string): void {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}

function counter(name: string): number {
  const file = path.join(dir, 'counters.json');
  let data: Record<string, number> = {};
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, number>;
  } catch {
    // first use
  }
  data[name] = (data[name] ?? 0) + 1;
  writeAtomic(file, JSON.stringify(data));
  return data[name];
}

if (args[0] === '--version') {
  process.stdout.write(`${process.env.FAKE_VERSION ?? '2.1.330'} (Claude Code)\n`);
  process.exit(0);
}
if (args[0] === 'auth' && args[1] === 'status') {
  process.stdout.write(JSON.stringify({ loggedIn: !process.env.FAKE_LOGGED_OUT }) + '\n');
  process.exit(process.env.FAKE_LOGGED_OUT ? 1 : 0);
}

interface Session {
  blocks: string[];
  isBase: boolean;
}

async function main(): Promise<void> {
  let stdin = '';
  for await (const chunk of process.stdin) stdin += chunk;
  const delay = Number(process.env.FAKE_DELAY_MS ?? 0);
  log({ args, cwd: process.cwd(), depth: process.env.FABER_CACHE_DEPTH ?? null, stdin: stdin.slice(0, 200), pid: process.pid, at: Date.now() });
  if (delay) await new Promise((r) => setTimeout(r, delay));

  const resume = opt('--resume');
  const sig = JSON.stringify(args.filter((a, i) => !['--resume', '--fork-session'].includes(a) && args[i - 1] !== '--resume'));
  let prior: Session = { blocks: [sig], isBase: false };
  if (resume) {
    try {
      prior = JSON.parse(fs.readFileSync(path.join(dir, 'sessions', `${resume}.json`), 'utf8')) as Session;
    } catch {
      process.stdout.write(`No conversation found with session ID: ${resume}\n`);
      out({ type: 'result', subtype: 'error_during_execution', is_error: true, session_id: crypto.randomUUID(), usage: {}, errors: [`No conversation found with session ID: ${resume}`] });
      process.exit(1);
    }
    if (prior.blocks[0] !== sig) prior = { ...prior, blocks: [sig, ...prior.blocks.slice(1)] };
  }
  const session = crypto.randomUUID();
  const blocks = [...prior.blocks, stdin];

  // Cache: block-prefix hashes written by earlier requests.
  const cacheFile = path.join(dir, 'cache.json');
  let cache: Record<string, number> = {};
  try {
    cache = JSON.parse(fs.readFileSync(cacheFile, 'utf8')) as Record<string, number>;
  } catch {
    // empty
  }
  let readUpTo = 0;
  let acc = '';
  for (let i = 0; i < blocks.length; i++) {
    acc += `\u0000${blocks[i]}`;
    if (cache[sha(acc)]) readUpTo = i + 1;
  }
  const total = blocks.reduce((n, b) => n + tokens(b), 0);
  let read = blocks.slice(0, readUpTo).reduce((n, b) => n + tokens(b), 0);
  const gap = Number(process.env.FAKE_BASE_GAP ?? 0);
  if (resume && prior.isBase && gap) read = Math.max(0, read - gap);
  acc = '';
  for (const b of blocks) {
    acc += `\u0000${b}`;
    cache[sha(acc)] = Date.now();
  }
  // Merge with what parallel runs wrote meanwhile.
  try {
    cache = { ...(JSON.parse(fs.readFileSync(cacheFile, 'utf8')) as Record<string, number>), ...cache };
  } catch {
    // none yet
  }
  writeAtomic(cacheFile, JSON.stringify(cache));

  const failWarmups = Number(process.env.FAKE_FAIL_WARMUPS ?? 0);
  const isWarmup = stdin.trim() === 'Reply with the single word: ok';
  if ((isWarmup && counter('warmup') <= failWarmups) || /\bFAIL\b/.test(stdin)) {
    out({ type: 'result', subtype: 'success', is_error: true, result: 'simulated engine error', session_id: session, usage: {} });
    process.exit(1);
  }

  let reply = 'ok';
  const edit = /EDIT (\S+)/.exec(stdin);
  if (edit) {
    const tools = opt('--tools') ?? '';
    if (tools.split(',').includes('Edit')) {
      fs.writeFileSync(path.resolve(process.cwd(), edit[1]), 'edited\n');
      reply = 'edited';
    } else {
      reply = 'I could not edit the file: no edit tool';
    }
  }
  if (stdin.includes('Reply with the single word: ready')) reply = 'ready';

  const turns = Math.max(1, Number(process.env.FAKE_TURNS ?? 1));
  const first = { input_tokens: 3, cache_creation_input_tokens: total - read - 3 > 0 ? total - read - 3 : 0, cache_read_input_tokens: read, output_tokens: 2 };
  out({ type: 'system', subtype: 'init', session_id: session });
  let sumRead = 0;
  let sumWrite = 0;
  for (let t = 0; t < turns; t++) {
    const usage = t === 0 ? first : { input_tokens: 3, cache_creation_input_tokens: 50, cache_read_input_tokens: total + t * 50, output_tokens: 2 };
    sumRead += usage.cache_read_input_tokens;
    sumWrite += usage.cache_creation_input_tokens;
    out({ type: 'assistant', message: { id: `msg_${session}_${t}`, usage }, session_id: session });
    out({ type: 'assistant', message: { id: `msg_${session}_${t}`, usage }, session_id: session });
  }
  const saved: Session = { blocks: [...blocks, reply], isBase: !resume };
  fs.writeFileSync(path.join(dir, 'sessions', `${session}.json`), JSON.stringify(saved));
  out({
    type: 'result',
    subtype: 'success',
    is_error: false,
    result: reply,
    session_id: session,
    num_turns: turns,
    usage: { input_tokens: 3 * turns, cache_creation_input_tokens: sumWrite, cache_read_input_tokens: sumRead, output_tokens: 2 * turns },
  });
}

main().catch((err) => {
  process.stderr.write(String(err));
  process.exit(2);
});
