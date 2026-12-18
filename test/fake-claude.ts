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
  // On Windows a rename over a file another run has open fails with EPERM/EBUSY/EACCES: retry briefly.
  for (let attempt = 0; ; attempt++) {
    try {
      fs.renameSync(tmp, file);
      return;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (attempt >= 50 || !['EPERM', 'EBUSY', 'EACCES'].includes(code ?? '')) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
    }
  }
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

async function emitFakeTelemetry(): Promise<void> {
  const endpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
  if (!endpoint || !process.env.FAKE_OPEN_TELEMETRY) return;
  const payload = {
    resourceLogs: [
      {
        scopeLogs: [
          {
            logRecords: [
              {
                body: { stringValue: 'claude_code.api_request' },
                attributes: [
                  { key: 'event.name', value: { stringValue: 'claude_code.api_request' } },
                  { key: 'query_source', value: { stringValue: 'title' } },
                  { key: 'input_tokens', value: { intValue: '50' } },
                  { key: 'cache_creation_tokens', value: { intValue: '0' } },
                  { key: 'cache_read_tokens', value: { intValue: '0' } },
                  { key: 'user.email', value: { stringValue: 'secret@example.invalid' } },
                ],
              },
              {
                body: { stringValue: 'claude_code.api_request' },
                attributes: [
                  { key: 'event.name', value: { stringValue: 'claude_code.api_request' } },
                  { key: 'query_source', value: { stringValue: 'repl_main_thread' } },
                  { key: 'session.id', value: { stringValue: 'interactive-sess-1' } },
                  { key: 'input_tokens', value: { intValue: '12' } },
                  { key: 'cache_creation_tokens', value: { intValue: '30858' } },
                  { key: 'cache_read_tokens', value: { intValue: '10852' } },
                  { key: 'output_tokens', value: { intValue: '40' } },
                  { key: 'user.email', value: { stringValue: 'secret@example.invalid' } },
                ],
              },
            ],
          },
        ],
      },
    ],
  };
  try {
    await fetch(`${endpoint}/v1/logs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch {
    // Telemetry export failure never crashes Claude Code (e.g. sandboxed loopback).
  }
}

interface Session {
  blocks: string[];
  isBase: boolean;
}

async function main(): Promise<void> {
  if (!args.includes('-p')) {
    if (process.env.FAKE_OPEN_TELEMETRY) await emitFakeTelemetry();
    log({ args, cwd: process.cwd(), depth: process.env.FABER_CACHE_DEPTH ?? null, stdin: '', pid: process.pid, at: Date.now() });
    return;
  }
  let stdin = '';
  for await (const chunk of process.stdin) stdin += chunk;
  const delay = Number(process.env.FAKE_DELAY_MS ?? 0);
  log({ args, cwd: process.cwd(), depth: process.env.FABER_CACHE_DEPTH ?? null, stdin: stdin.slice(0, 200), pid: process.pid, at: Date.now() });
  if (delay) await new Promise((r) => setTimeout(r, delay));

  const resume = opt('--resume');
  const appendFile = opt('--append-system-prompt-file');
  const appendContent = appendFile ? fs.readFileSync(appendFile, 'utf8') : '';
  const sig = JSON.stringify(args.filter((a, i) => !['--resume', '--fork-session'].includes(a) && args[i - 1] !== '--resume'));
  let prior: Session = { blocks: appendContent ? [sig, appendContent] : [sig], isBase: false };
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
  const overrideRead = process.env.FAKE_FIRST_READ !== undefined ? Number(process.env.FAKE_FIRST_READ) : null;
  const overrideWrite = process.env.FAKE_FIRST_WRITE !== undefined ? Number(process.env.FAKE_FIRST_WRITE) : null;
  const first = {
    input_tokens: 3,
    cache_creation_input_tokens: overrideWrite !== null ? overrideWrite : (total - read - 3 > 0 ? total - read - 3 : 0),
    ...(process.env.FAKE_SHORT_WRITE ? { cache_creation: { ephemeral_1h_input_tokens: 0 } } : {}),
    cache_read_input_tokens: overrideRead !== null ? overrideRead : read,
    output_tokens: 2,
  };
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

/**
 * `/context` discovery (feature 03): a fixed setup filtered by the settings files' bare deny rules,
 * `enabledPlugins: false` and `--disallowedTools=<name>`, as Claude Code 2.1.332 does (research §5).
 * Switches: FAKE_CTX_COST (report a cost), FAKE_CTX_CONNECTING (the MCP server is still connecting).
 */
async function contextMode(): Promise<void> {
  log({ args, cwd: process.cwd(), depth: null, stdin: '', pid: process.pid, at: Date.now() });
  const delay = Number(process.env.FAKE_DELAY_MS ?? 0);
  if (delay) await new Promise((r) => setTimeout(r, delay));
  const configDir = process.env.CLAUDE_CONFIG_DIR ?? '';
  const files = [
    process.env.FABER_CACHE_CLAUDE_MANAGED ?? '',
    path.join(process.cwd(), '.claude', 'settings.local.json'),
    path.join(process.cwd(), '.claude', 'settings.json'),
    path.join(configDir, 'settings.json'),
  ];
  const deny = new Set<string>();
  const plugins = new Map<string, boolean>();
  for (const f of files) {
    let j: { permissions?: { deny?: string[] }; enabledPlugins?: Record<string, boolean> } = {};
    try {
      j = JSON.parse(fs.readFileSync(f, 'utf8'));
    } catch {
      continue;
    }
    for (const r of j.permissions?.deny ?? []) if (/^[A-Za-z0-9_.:@-]+$/.test(r)) deny.add(r);
    for (const [k, v] of Object.entries(j.enabledPlugins ?? {})) if (!plugins.has(k)) plugins.set(k, v !== false);
  }
  for (const a of args) if (a.startsWith('--disallowedTools=')) deny.add(a.slice('--disallowedTools='.length));
  const builtins: Record<string, [number, number]> = { Bash: [800, 0], Read: [600, 0], WebSearch: [0, 235] };
  const tools = Object.keys(builtins).filter((t) => !deny.has(t));
  const mcp = [
    { name: 'mcp__docs__read', server_name: 'docs', tokens: 300 },
    { name: 'mcp__docs__write', server_name: 'docs', tokens: 200 },
  ].filter((t) => !deny.has(t.name) && !deny.has('mcp__docs'));
  const allPlugins = [
    { name: 'kit', path: '/plugins/kit', source: 'kit@market', version: '1.0.0' },
    { name: 'core', path: 'builtin', source: 'core@builtin' },
  ].filter((p) => plugins.get(p.source) !== false);
  const skills = [
    { name: 'kit:plan', source: 'plugin', plugin_name: 'kit', tokens: 150 },
    { name: 'solo', source: 'userSettings', tokens: 90 },
  ].filter((s) => !s.plugin_name || allPlugins.some((p) => p.name === s.plugin_name));
  const sys = tools.reduce((n, t) => n + builtins[t][0], 0);
  const def = tools.reduce((n, t) => n + builtins[t][1], 0);
  const mcpTokens = mcp.reduce((n, t) => n + t.tokens, 0);
  const skillTokens = skills.reduce((n, t) => n + t.tokens, 0);
  const categories = [
    { name: 'System prompt', tokens: 2000, kind: 'used' },
    { name: 'System tools', tokens: sys, kind: 'used' },
    { name: 'MCP tools', tokens: mcpTokens, kind: 'used' },
    { name: 'System tools (deferred)', tokens: def, kind: 'deferred' },
    { name: 'Custom agents', tokens: 40, kind: 'used' },
    { name: 'Memory files', tokens: 100, kind: 'used' },
    { name: 'Skills', tokens: skillTokens, kind: 'used' },
    { name: 'Messages', tokens: 50, kind: 'used' },
    { name: 'Free space', tokens: 100000, kind: 'free' },
  ];
  const version = process.env.FAKE_VERSION ?? '2.1.332';
  out({
    type: 'system',
    subtype: 'init',
    claude_code_version: version,
    tools: [...tools, ...mcp.map((t) => t.name)],
    mcp_servers: [{ name: 'docs', status: process.env.FAKE_CTX_CONNECTING ? 'pending' : 'connected', source: 'user' }],
    plugins: allPlugins,
    skills: skills.map((s) => s.name),
    agents: ['helper'],
  });
  out({
    type: 'assistant',
    context_usage: {
      total_tokens: categories.filter((c) => c.kind === 'used').reduce((n, c) => n + c.tokens, 0),
      categories,
      mcp_tools: process.env.FAKE_CTX_CONNECTING ? [] : mcp,
      skills,
      memory_files: [{ path: path.join(configDir, 'CLAUDE.md'), type: 'User', tokens: 100 }],
      agents: [{ agent_type: 'helper', source: 'userSettings', tokens: 40 }],
    },
  });
  const cost = process.env.FAKE_CTX_COST ? 0.01 : 0;
  out({ type: 'result', subtype: 'success', is_error: false, total_cost_usd: cost, usage: { input_tokens: cost ? 10 : 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } });
}

if (args.includes('/context')) {
  contextMode().then(
    () => process.exit(0),
    (err) => {
      process.stderr.write(String(err));
      process.exit(2);
    },
  );
} else {
main().catch((err) => {
  process.stderr.write(String(err));
  process.exit(2);
});
}
