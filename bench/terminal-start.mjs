// Terminal start check (feature 12 FR-02.1, FR-06): real interactive `faber-cache open` forks of one
// terminal base, against one real fresh interactive session in the same project and model, scripted
// in a pseudo-terminal (bench/pty_session.py) so it does not wait for a working day.
//
//   npm run build && node bench/terminal-start.mjs [--source <project folder>] [--model haiku] [--forks 5]
//     [--out bench/results/x.json] [--md bench/results/x.md]
//
// The project is a throwaway copy of `--source` (default: this repository) whose entry file starts
// with a random run marker, so no earlier cache helps. Steps: one fresh `claude` session (the head,
// FR-06); then `faber-cache open` with keep-warm off, which builds and warms up the base and opens
// fork 1; more forks one after another; before the fork after the middle one, one keep-warm ping (the
// watcher's own headless resume, recorded as the watcher records it), so that fork starts after a
// ping (AC-32). Each interactive session gets one short message and exits after its reply. The start
// figures come from the day report on the throwaway cache home. Output: neutral labels and token
// counts only.
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { DEFAULTS } from '../dist/src/config.js';
import { runClaude, sessionFolder } from '../dist/src/engines/claude.js';
import { pingArgs, prepareTerminal, sharedArgs, TerminalStore, terminalRecord, TERMINAL_PING_MESSAGE } from '../dist/src/terminal-base.js';
import { dayMarkdown, dayReport, daySecrets } from '../dist/src/benchmark-day.js';
import { privateLeaks } from '../dist/src/benchmark.js';

const { values } = parseArgs({
  options: {
    source: { type: 'string' },
    model: { type: 'string', default: 'haiku' },
    forks: { type: 'string', default: '5' },
    out: { type: 'string' },
    md: { type: 'string' },
  },
});
const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const source = path.resolve(values.source ?? repo);
const forks = Number(values.forks);
const message = 'In one sentence, what is this project? Answer from what you already have, without tools.';
const log = (...a) => console.error(new Date().toISOString().slice(11, 19), ...a);

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'faber-cache-tstart-')));
const project = path.join(root, `p-${crypto.randomBytes(4).toString('hex')}`);
const skip = new Set(['.git', 'node_modules', 'dist', '.claude', '.faber-atlas', '.faber']);
fs.cpSync(source, project, { recursive: true, filter: (src) => !skip.has(path.basename(src)) });
const marker = crypto.randomUUID();
// A project with no entry file gets a one-line AGENTS.md holding only the marker.
const entry = ['AGENTS.md', 'CLAUDE.md'].map((f) => path.join(project, f)).find((f) => fs.existsSync(f)) ?? path.join(project, 'AGENTS.md');
fs.writeFileSync(entry, `Benchmark run ${marker}.\n\n${fs.existsSync(entry) ? fs.readFileSync(entry, 'utf8') : ''}`);
const home = path.join(root, 'home');
fs.mkdirSync(home, { recursive: true });
const config = { ...DEFAULTS, model: values.model };
fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify(config, null, 2));
const env = { ...process.env, FABER_CACHE_HOME: home };
const folder = sessionFolder(project);
const pty = path.join(repo, 'bench', 'pty_session.py');
const cli = path.join(repo, 'dist', 'src', 'cli.js');

/** One interactive session in a pseudo-terminal; returns its session ID. */
function interactive(cmd) {
  const out = execFileSync('python3', [pty, folder, '240', '--', ...cmd], { cwd: project, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
  return out.trim().split('\n').pop();
}

log('fresh session');
const fresh = interactive(['claude', '--model', values.model, message]);
const openCmd = ['node', cli, 'open', '--project', project, '--model', values.model, '--keep-warm', 'off', '--no-keep-awake', '--', message];
const pingBefore = Math.ceil(forks / 2) + 1;
for (let i = 1; i <= forks; i++) {
  if (i === pingBefore) {
    // The watcher's ping: a headless resume of the base session, recorded as a ping (feature 11 FR-04).
    const t = prepareTerminal(config, { project, model: values.model });
    const base = new TerminalStore(home).load().bases.find((b) => b.key === t.key && b.status === 'current');
    if (!base) throw new Error('no current terminal base to ping');
    const run = await runClaude({ mode: 'system-prompt', profile: t.profile, model: t.model, cwd: t.projectDir, stdin: TERMINAL_PING_MESSAGE, rawArgs: pingArgs(sharedArgs(t, base.packetFile), base.session) });
    terminalRecord(home, { ...t, packetHash: base.packetHash }, { kind: 'ping', fromSession: base.session, session: run.session, first: run.first, total: run.total, outcome: run.ok ? 'ok' : 'error' }, Date.now());
    log('ping', run.ok ? `read ${run.first?.cacheRead} write ${run.first?.cacheWrite}` : run.error);
  }
  log(`fork ${i}`);
  interactive(openCmd);
}

// The records name the project as `open` resolved it.
const recorded = fs
  .readdirSync(path.join(home, 'records'))
  .flatMap((n) => fs.readFileSync(path.join(home, 'records', n), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)));
const projectKey = recorded.find((r) => r.kind === 'build')?.project ?? project;
const date = new Date().toLocaleDateString('en-CA');
const report = dayReport({ home, date, project: projectKey, fresh: { terminal: fresh } });
report.kind = 'terminal-start';
report.source = values.source ? 'another project (copy)' : 'this repository (copy)';
report.model = values.model;
const json = JSON.stringify(report, null, 2);
const md = dayMarkdown(report).replace(`## Working day ${date}`, `## Terminal start check ${date} (${values.model}, scripted)`);
const secrets = [...daySecrets({ home, project: projectKey, date }), fresh, root, source, os.homedir(), marker];
const leaks = [...privateLeaks(json, secrets), ...privateLeaks(md, secrets)];
if (leaks.length) throw new Error(`the report holds ${leaks.length} private string(s); nothing written`);
for (const [file, text] of [
  [values.out, json],
  [values.md, md],
]) {
  if (!file) continue;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text + '\n');
}
console.log(md);
