// Hand-off check (feature 12 FR-08): one session grown to the hand-off point, then three forks of it
// that each get the same 20 follow-up messages: stay (go on), compact (`/compact` first) and hand-off
// (`/faber-handoff`, then a new fork of the terminal base with `/faber-continue`). Scripted, on the
// cheapest model, so the hand-off advice rests on a run and not only on the day report's model.
//
//   npm run build && node bench/handoff-check.mjs [--source <project folder>] [--model haiku] [--grow 150000] [--follow-ups 20]
//     [--out bench/results/x.json] [--md bench/results/x.md]
//
// The project is a throwaway copy of `--source` (default: this repository) whose entry file starts with
// a random run marker; the cache home is throwaway too, and `faber-cache` on PATH is this build, so the
// plugin's skills write their hand-off records there. Every call is a headless `claude -p` with the
// terminal base's own flags (`R-01`: `/compact` and the plugin skills run headless; the compaction's
// own request is not in the session file, so it is taken from the run's totals less the parent's).
// Output: neutral labels and token counts only.
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { DEFAULTS } from '../dist/src/config.js';
import { runClaude, sessionFolder } from '../dist/src/engines/claude.js';
import { buildTerminalBase, prepareTerminal, sharedArgs } from '../dist/src/terminal-base.js';
import { parseBenchRequests, dayWindow } from '../dist/src/benchmark-day.js';
import { BASE_READ_BAR, HAIKU_TIER_TOKENS, OPUS_LIST, privateLeaks, requestSize, toUsd } from '../dist/src/benchmark.js';
import { handoffSection, judgeHandoffCheck } from '../dist/src/benchmark-handoff.js';
import { readHandoffRecords } from '../dist/src/records.js';
import { getPackageVersion } from '../dist/src/version.js';

const { values } = parseArgs({
  options: {
    source: { type: 'string' },
    model: { type: 'string', default: 'haiku' },
    grow: { type: 'string', default: '150000' },
    'follow-ups': { type: 'string', default: '20' },
    out: { type: 'string' },
    md: { type: 'string' },
  },
});
const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const source = path.resolve(values.source ?? repo);
const grow = Number(values.grow);
const FOLLOW_UPS = Number(values['follow-ups']);
const w = OPUS_LIST.ratios;
const log = (...a) => console.error(new Date().toISOString().slice(11, 19), ...a);

// ---- Throwaway project, cache home and `faber-cache` on PATH ----
const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'faber-cache-hcheck-')));
const project = path.join(root, `p-${crypto.randomBytes(4).toString('hex')}`);
const skip = new Set(['.git', 'node_modules', 'dist', '.claude', '.faber-atlas', '.faber']);
fs.cpSync(source, project, { recursive: true, filter: (src) => !skip.has(path.basename(src)) });
const marker = crypto.randomUUID();
const entry = ['AGENTS.md', 'CLAUDE.md'].map((f) => path.join(project, f)).find((f) => fs.existsSync(f)) ?? path.join(project, 'AGENTS.md');
fs.writeFileSync(entry, `Benchmark run ${marker}.\n\n${fs.existsSync(entry) ? fs.readFileSync(entry, 'utf8') : ''}`);
const home = path.join(root, 'home');
fs.mkdirSync(home, { recursive: true });
const config = { ...DEFAULTS, model: values.model };
fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify(config, null, 2));
const shim = path.join(root, 'bin');
fs.mkdirSync(shim);
fs.writeFileSync(path.join(shim, 'faber-cache'), `#!/bin/sh\nexec "${process.execPath}" "${path.join(repo, 'dist', 'src', 'cli.js')}" "$@"\n`, { mode: 0o755 });
// The run is a terminal run: no desktop app or calling session leaks into the children.
for (const k of ['CLAUDE_CODE_SESSION_ID', 'CLAUDE_CODE_HOST_SESSION_ID', 'CLAUDE_CODE_DESKTOP_APP_VERSION', 'CLAUDE_CODE_ENTRYPOINT', 'ANTHROPIC_MODEL']) delete process.env[k];
process.env.FABER_CACHE_HOME = home;
process.env.PATH = `${shim}${path.delimiter}${process.env.PATH}`;
const folder = sessionFolder(project);

// ---- Messages (fixed, so a later run sends the same ones) ----
const files = fs
  .readdirSync(path.join(project, 'src'))
  .filter((f) => f.endsWith('.ts'))
  .sort();
const growMessage = (f, i) =>
  `Module guide, step ${i + 1}: read src/${f} in full with the Read tool and add it to the guide we are writing for this project: ` +
  'its role in two sentences, its exported names, and the modules it imports. Reply in at most 10 lines.';
const followMessage = (f, j) =>
  `Follow-up ${j + 1}: from the module guide so far, what does src/${f} export, and which modules does it import? ` +
  'Answer from what you found earlier; read the file again only if you must. At most 6 lines.';

// ---- One headless call with the terminal base's flags ----
let shared = [];
const PERMS = ['--allowedTools', 'Bash(faber-cache:*)', 'Write', 'Read'];
function claude(extra, prompt) {
  const started = Date.now();
  const out = execFileSync('claude', ['-p', '--output-format', 'json', ...shared, ...PERMS, ...extra, prompt], {
    cwd: project,
    env: process.env,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: 15 * 60_000,
  });
  const res = JSON.parse(out);
  if (res.is_error) throw new Error(`claude call failed: ${res.subtype}`);
  return { session: res.session_id, started, modelUsage: res.modelUsage ?? {} };
}
const allRequests = (session) => {
  const file = path.join(folder, `${session}.jsonl`);
  return fs.existsSync(file) ? parseBenchRequests(fs.readFileSync(file, 'utf8'), session) : [];
};
/** The requests a call added to its session: those at or after its start (a fork's copied history is older). */
const newRequests = (call) => allRequests(call.session).filter((r) => r.at !== null && r.at >= call.started - 1000);
const lastContext = (session) => {
  const rs = allRequests(session);
  return rs.length ? requestSize(rs[rs.length - 1]) : 0;
};

/** A compaction's own request, which the session file does not hold: the run's totals less the parent's requests. */
function compactionRequest(call, parent) {
  const sum = { input: 0, write: 0, write1h: 0, read: 0, output: 0 };
  for (const u of Object.values(call.modelUsage)) {
    sum.input += u.inputTokens ?? 0;
    sum.write += u.cacheCreationInputTokens ?? 0;
    sum.write1h += u.cacheCreationEphemeral1hInputTokens ?? u.cacheCreationInputTokens ?? 0;
    sum.read += u.cacheReadInputTokens ?? 0;
    sum.output += u.outputTokens ?? 0;
  }
  for (const r of allRequests(parent)) {
    sum.input -= r.input;
    sum.write -= r.write;
    sum.write1h -= r.write1h ?? r.write;
    sum.read -= r.read;
    sum.output -= r.output;
  }
  const n = (x) => Math.max(0, x);
  return { at: call.started, input: n(sum.input), write: n(sum.write), write1h: n(sum.write1h), read: n(sum.read), output: n(sum.output) };
}

// ---- 1. The terminal base, built as `open` builds it ----
log('base');
const t = prepareTerminal(config, { project, model: values.model });
const built = await buildTerminalBase(home, t, runClaude, Date.now);
if ('error' in built) throw new Error(`base build failed: ${built.error}`);
const base = built.base;
shared = sharedArgs(t, base.packetFile);
const basePrefix = base.build ? base.build.input + base.build.cacheWrite + base.build.cacheRead : 0;

// ---- 2. The grown session ----
let grown = null;
let grownCount = 0;
for (let i = 0; i < files.length; i++) {
  const call = grown ? claude(['--resume', grown], growMessage(files[i], i)) : claude(['--resume', base.session, '--fork-session'], growMessage(files[i], i));
  grown = call.session;
  grownCount = i + 1;
  const ctx = lastContext(grown);
  log(`grow ${i + 1}: ${Math.round(ctx / 1000)}K`);
  if (ctx >= grow) break;
}
const grownContext = lastContext(grown);
if (grownContext < grow) log(`the source ran out at ${grownContext} tokens, below --grow ${grow}`);
const readFiles = files.slice(0, grownCount);
const followFiles = Array.from({ length: FOLLOW_UPS }, (_, j) => readFiles[Math.floor((j * readFiles.length) / FOLLOW_UPS)]);

// ---- 3. The three arms' starts, right after the growth, so each forks a warm grown session ----
const cold = (read, of) => of > 0 && read / of < BASE_READ_BAR;
log('stay start');
const stayFirst = claude(['--resume', grown, '--fork-session'], followMessage(followFiles[0], 0));
const stay = { arm: 'stay', session: stayFirst.session, switchRequests: [], messages: [{ requests: newRequests(stayFirst) }] };
stay.coldStart = cold(stay.messages[0].requests[0]?.read ?? 0, grownContext);

log('compact start');
const compactCall = claude(['--resume', grown, '--fork-session'], '/compact');
const compaction = compactionRequest(compactCall, grown);
const compact = { arm: 'compact', session: compactCall.session, switchRequests: [compaction, ...newRequests(compactCall)], messages: [] };
// R-01: a compaction request reads only the base prefix from cache and sends the conversation as new input,
// so its warm-cache check is against the base prefix, not the grown context.
compact.coldStart = cold(compaction.read, basePrefix);

log('hand-off start');
const summaryCall = claude(['--resume', grown, '--fork-session'], '/faber-cache-desktop:faber-handoff');
const summaryTurn = newRequests(summaryCall);
const continueCall = claude(['--resume', base.session, '--fork-session'], '/faber-cache-desktop:faber-continue');
const continueTurn = newRequests(continueCall);
const hand = { arm: 'hand-off', session: continueCall.session, switchRequests: [...summaryTurn, ...continueTurn], messages: [] };
hand.coldStart = cold(summaryTurn[0]?.read ?? 0, grownContext) || cold(continueTurn[0]?.read ?? 0, basePrefix);

// ---- 4. The follow-up messages, arm by arm in turn ----
for (let j = 0; j < FOLLOW_UPS; j++) {
  for (const arm of [stay, compact, hand]) {
    if (arm === stay && j === 0) continue;
    const call = claude(['--resume', arm.session], followMessage(followFiles[j], j));
    arm.messages.push({ requests: newRequests(call) });
  }
  log(`follow-up ${j + 1} of ${FOLLOW_UPS}`);
}

// ---- 5. Result ----
const result = judgeHandoffCheck([stay, compact, hand], w, HAIKU_TIER_TOKENS);
const date = new Date().toLocaleDateString('en-CA');
// FR-08.6: what the day report's model gives for the same hand-off, from its records.
const reader = {
  requests: (id) => (id ? allRequests(id) : null),
  ownRequests: (id, parent) => {
    const all = id ? allRequests(id) : [];
    const p = parent ?? (id === continueCall.session ? base.session : null);
    const inherited = new Set((p ? allRequests(p) : []).map((r) => r.id).filter(Boolean));
    const own = all.filter((r) => !r.id || !inherited.has(r.id));
    return own.length ? own : null;
  },
};
const model = handoffSection({ home, project, win: dayWindow(date) }, reader, w);
const records = readHandoffRecords(home);
const report = {
  kind: 'handoff-check',
  date,
  faberCacheVersion: getPackageVersion(),
  engineVersion: t.engineVersion,
  model: values.model,
  source: values.source ? 'another project (copy)' : 'this repository (copy)',
  prices: { family: OPUS_LIST.family, usdPerMTokInput: OPUS_LIST.usdPerMTokInput, ratios: w, note: 'Every dollar figure at Claude Opus 5.5 list prices (feature 12 NG-05).' },
  grow,
  grownContext,
  grownMessages: grownCount,
  basePrefix,
  followUps: FOLLOW_UPS,
  handoffRecords: { written: records.filter((r) => r.event === 'written').length, continued: records.filter((r) => r.event === 'continued').length },
  compactionSource: 'run totals less the parent session (not in the session file, R-01)',
  compaction: { input: compaction.input, write: compaction.write, read: compaction.read, output: compaction.output },
  starts: { stayFirstRead: stay.messages[0].requests[0]?.read ?? null, summaryFirstRead: summaryTurn[0]?.read ?? null, continueFirstRead: continueTurn[0]?.read ?? null },
  arms: result.arms,
  sc08: result.sc08,
  note: result.note,
  dayReportModel: model?.pairs[0] ?? null,
};

const k = (n) => (n === null || n === undefined ? 'n/a' : `${(n / 1000).toFixed(1)}K`);
const usd = (eq) => (eq === null || eq === undefined ? 'n/a' : `$${toUsd(eq).toFixed(3)}`);
const md = [];
md.push(`## Hand-off check ${date} (${values.model}, scripted)`, '');
md.push(`FaberSEP Cache ${report.faberCacheVersion}, Claude Code ${report.engineVersion}. ${report.prices.note} One run.`, '');
md.push(`Grown session: ${k(grownContext)} after ${grownCount} messages (target ${k(grow)}); base prefix ${k(basePrefix)}; ${FOLLOW_UPS} follow-up messages per arm.`, '');
md.push('| Arm | Switch | Follow-up | Total | Peak context | Requests above 100K | Pays back | Note |', '| :--- | ---: | ---: | ---: | ---: | ---: | :--- | :--- |');
for (const a of result.arms) {
  const pays = a.arm === 'stay' ? '' : a.coldStart ? '' : a.payback === null ? `not within ${FOLLOW_UPS}` : `after message ${a.payback}`;
  md.push(`| ${a.arm} | ${usd(a.switchCost)} | ${usd(a.followUpCost)} | ${usd(a.total)} | ${k(a.peakContext)} | ${a.aboveHaikuStep} | ${pays} | ${a.coldStart ? 'cold start' : ''} |`);
}
md.push('');
md.push(`SC-08 (hand-off total below stay and compact): ${result.sc08 === null ? `not judged (${result.note})` : result.sc08 ? 'met' : 'not met'}.`, '');
md.push('| Message | ' + result.arms.map((a) => `${a.arm} context / cost`).join(' | ') + ' |', '| ---: | ' + result.arms.map(() => '---:').join(' | ') + ' |');
for (let j = 0; j < FOLLOW_UPS; j++) md.push(`| ${j + 1} | ` + result.arms.map((a) => (a.messages[j] ? `${k(a.messages[j].context)} / ${usd(a.messages[j].cost)}` : 'n/a')).join(' | ') + ' |');
md.push('');
const m = report.dayReportModel;
md.push(
  m && m.status === 'paired'
    ? `The day report's model for the same hand-off (FR-09): old context ${k(m.oldContext)}, new start ${k(m.newStart)}, switch ${usd(m.switchCost)}, ${m.followUps} follow-up requests, avoided ${usd(m.avoided)}, net ${usd(m.net)}, ${m.payback === null ? 'not paid back' : `paid back at request ${m.payback}`}. Its compact comparison: switch ${usd(m.compact?.cost)}, context after ${k(m.compact?.context)}.`
    : `The day report's model found no paired hand-off (${m ? m.status : 'no hand-off record'}).`,
  '',
);
const mdText = md.join('\n');
const json = JSON.stringify(report, null, 2);
const secrets = [grown, base.session, stay.session, compact.session, hand.session, summaryCall.session, ...records.map((r) => r.handoffId), root, source, os.homedir(), marker, project];
const leaks = [...privateLeaks(json, secrets), ...privateLeaks(mdText, secrets)];
if (leaks.length) throw new Error(`the report holds ${leaks.length} private string(s); nothing written`);
for (const [file, text] of [
  [values.out, json],
  [values.md, mdText],
]) {
  if (!file) continue;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text + '\n');
}
console.log(mdText);
