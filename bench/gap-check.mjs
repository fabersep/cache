// Gap check (feature 12 FR-04): does a fork still read its terminal base 10, 55 and 65 minutes after
// the base's last read, with keep-warm off and on?
//
//   npm run build && node bench/gap-check.mjs [--model haiku] [--gaps 10,55,65] [--series off,on] [--out bench/results/x.json]
//
// Each series builds its own terminal base (build + warm-up resume, as `faber-cache open` does) in a
// throwaway project whose entry file starts with a random run marker, so no earlier cache can help,
// then starts one headless fork of the base after each gap. A gap is measured from the base's last
// read: its build, the previous fork's first request, or a ping. With keep-warm on, a ping (the
// terminal watcher's own resume) is sent whenever the next fork is due more than the watcher's idle
// gap after the last read. The two series run at the same time on separate bases.
// The output holds token counts, times and versions only: no paths, session IDs or message text.
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { parseArgs } from 'node:util';
import { DEFAULTS } from '../dist/src/config.js';
import { claudeVersion, runClaude } from '../dist/src/engines/claude.js';
import { buildTerminalBase, forkArgs, pingArgs, prepareTerminal, sharedArgs, TERMINAL_IDLE_GAP_MIN, TERMINAL_PING_MESSAGE } from '../dist/src/terminal-base.js';
import { BASE_READ_BAR, HAIKU_TIER_TOKENS, inputSideCost, OPUS_LIST, privateLeaks, requestSize, toUsd } from '../dist/src/benchmark.js';
import { getPackageVersion } from '../dist/src/version.js';

const { values } = parseArgs({
  options: {
    model: { type: 'string', default: 'haiku' },
    gaps: { type: 'string', default: '10,55,65' },
    series: { type: 'string', default: 'off,on' },
    out: { type: 'string' },
  },
});
const gaps = values.gaps.split(',').map(Number);
const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const sourceFiles = ['AGENTS.md', 'docs/master-prd.md', 'docs/architecture.md', 'docs/features/01-shared-base-sessions/prd.md'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const minutes = (ms) => Math.round(ms / 6000) / 10;
const log = (...a) => console.error(new Date().toISOString().slice(11, 19), ...a);

/** A throwaway project: the packet files copied, the entry file headed by a run marker. */
function throwawayProject(root, marker) {
  const dir = path.join(root, `project-${marker.slice(0, 8)}`);
  for (const f of sourceFiles) {
    const to = path.join(dir, f);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    const text = fs.readFileSync(path.join(repo, f), 'utf8');
    fs.writeFileSync(to, f === 'AGENTS.md' ? `Benchmark run ${marker}.\n\n${text}` : text);
  }
  return dir;
}

function usageRow(u) {
  if (!u) return null;
  const req = { input: u.input, write: u.cacheWrite, write1h: u.cacheWrite1h ?? null, read: u.cacheRead };
  return { input: u.input, write: u.cacheWrite, read: u.cacheRead, output: u.output, size: requestSize(req), opusUsd: toUsd(inputSideCost(req, OPUS_LIST.ratios)) };
}

async function series(name, root) {
  const marker = crypto.randomUUID();
  const project = throwawayProject(root, marker);
  const home = path.join(root, `home-${name}`);
  fs.mkdirSync(home, { recursive: true });
  const config = { ...DEFAULTS, model: values.model, projects: { [project]: { packet: sourceFiles } } };
  const t = prepareTerminal(config, { project, model: values.model });
  const startVersion = t.engineVersion;
  log(name, 'building base');
  const built = await buildTerminalBase(home, t, runClaude, Date.now);
  if ('error' in built) throw new Error(`series ${name}: build failed: ${built.error}`);
  const base = built.base;
  const shared = sharedArgs(t, base.packetFile);
  const basePrefix = base.build ? base.build.input + base.build.cacheWrite + base.build.cacheRead : 0;
  let lastRead = Date.now();
  const steps = [{ step: 'build', at: new Date(lastRead).toISOString(), ...usageRow(base.build) }];
  if (base.warmup) steps.push({ step: 'warm-up', ...usageRow(base.warmup) });
  for (const gap of gaps) {
    const due = lastRead + gap * 60_000;
    const pings = [];
    if (name === 'on') {
      // The watcher pings once the base has been idle for its idle gap (feature 11 FR-04).
      while (due - lastRead > TERMINAL_IDLE_GAP_MIN * 60_000) {
        await sleep(Math.max(0, lastRead + TERMINAL_IDLE_GAP_MIN * 60_000 - Date.now()));
        const p = await runClaude({ mode: 'system-prompt', profile: t.profile, model: t.model, cwd: project, stdin: TERMINAL_PING_MESSAGE, rawArgs: pingArgs(shared, base.session) });
        lastRead = Date.now();
        pings.push({ at: new Date(lastRead).toISOString(), ok: p.ok, ...usageRow(p.first) });
        log(name, 'ping', p.ok ? `read ${p.first?.cacheRead} write ${p.first?.cacheWrite}` : p.error);
      }
    }
    await sleep(Math.max(0, due - Date.now()));
    const sinceRead = Date.now() - lastRead;
    const version = claudeVersion();
    const f = await runClaude({
      mode: 'system-prompt',
      profile: t.profile,
      model: t.model,
      cwd: project,
      stdin: 'Gap check: reply with the single word: ok',
      rawArgs: forkArgs(shared, base.session),
    });
    const row = usageRow(f.first);
    const share = row && basePrefix ? Math.min(1, row.read / basePrefix) : null;
    const engineUpdate = version !== startVersion && (share ?? 0) < BASE_READ_BAR;
    steps.push({
      step: `fork after ${gap} min`,
      at: new Date().toISOString(),
      minutesSinceLastRead: minutes(sinceRead),
      pings,
      ok: f.ok,
      ...row,
      baseReadShare: share,
      miss: share === null ? null : share < BASE_READ_BAR,
      engineUpdate,
      engineVersion: version,
      aboveHaikuTier: row ? row.size > HAIKU_TIER_TOKENS : null,
    });
    log(name, `fork after ${gap} min`, f.ok ? `read ${row?.read} write ${row?.write} share ${share}` : f.error);
    if (f.ok) lastRead = Date.now();
  }
  return { series: `keep-warm ${name}`, model: t.model, basePrefix, engineVersion: startVersion, steps };
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'faber-cache-gap-'));
const names = values.series.split(',');
const results = await Promise.all(names.map((n) => series(n, root)));
const result = {
  kind: 'gap-check',
  at: new Date().toISOString(),
  faberCacheVersion: getPackageVersion(),
  engineVersions: [...new Set(results.flatMap((r) => [r.engineVersion, ...r.steps.map((s) => s.engineVersion).filter(Boolean)]))],
  model: values.model,
  gapsMinutes: gaps,
  pingAfterIdleMinutes: TERMINAL_IDLE_GAP_MIN,
  prices: { family: OPUS_LIST.family, usdPerMTokInput: OPUS_LIST.usdPerMTokInput, note: 'opusUsd: the input side priced at Claude Opus 5.5 list prices (NG-05); the run itself was on the model above.' },
  results,
};
const text = JSON.stringify(result, null, 2);
const leaks = privateLeaks(text, [root, os.homedir()]);
if (leaks.length) throw new Error(`the result holds private strings (${leaks.length}); not written`);
if (values.out) {
  fs.mkdirSync(path.dirname(values.out), { recursive: true });
  fs.writeFileSync(values.out, text + '\n');
}
console.log(text);
