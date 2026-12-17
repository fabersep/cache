// Day report (feature 12 FR-01, FR-02, FR-03, FR-06, FR-07): what one working day's starts and the
// whole day cost with a base and forks, against fresh starts and one long session.
//
//   npm run build && node bench/day-report.mjs --date 2026-12-18 --project <project folder> \
//     [--fresh-terminal auto|<session id>] [--fresh-desktop auto|<session id>] \
//     [--out bench/results/2026-12-18-day.json] [--md bench/results/2026-12-18-day.md]
//
// It reads only what `faber-cache` recorded (FABER_CACHE_HOME, default ~/.faber/cache) and the token
// counts in Claude Code's own session files. `--fresh-*` names one plain session per surface, started
// that day in the same project and model (FR-06): `auto` takes the day's latest such session. The
// written files hold neutral labels ("desktop fork 3") and token counts only; a file that would hold
// a path, session ID or project name is not written (AC-24).
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { parseArgs } from 'node:util';
import { cacheHome } from '../dist/src/config.js';
import { dayMarkdown, dayReport, daySecrets, findFreshSession } from '../dist/src/benchmark-day.js';
import { privateLeaks } from '../dist/src/benchmark.js';

const { values } = parseArgs({
  options: {
    date: { type: 'string' },
    project: { type: 'string' },
    'fresh-terminal': { type: 'string' },
    'fresh-desktop': { type: 'string' },
    out: { type: 'string' },
    md: { type: 'string' },
  },
});
if (!values.date || !values.project) {
  console.error('usage: node bench/day-report.mjs --date YYYY-MM-DD --project <folder> [--fresh-terminal auto|<id>] [--fresh-desktop auto|<id>] [--out x.json] [--md x.md]');
  process.exit(2);
}
const home = cacheHome();
const project = path.resolve(values.project);
const base = { home, project, date: values.date };
const fresh = {};
for (const surface of ['terminal', 'desktop']) {
  const v = values[`fresh-${surface}`];
  if (!v) continue;
  fresh[surface] = v === 'auto' ? findFreshSession(base, surface) ?? undefined : v;
  if (!fresh[surface]) console.error(`no fresh ${surface} session found on ${values.date}; the ${surface} head stays assumed`);
}

// AC-22: the previous reference's head per surface, from the latest earlier day result.
const resultsDir = path.join(path.dirname(new URL(import.meta.url).pathname), 'results');
const previousHead = {};
const earlier = fs.existsSync(resultsDir)
  ? fs.readdirSync(resultsDir).filter((n) => n.endsWith('-day.json') && n < `${values.date}-day.json`).sort()
  : [];
for (const n of earlier) {
  const r = JSON.parse(fs.readFileSync(path.join(resultsDir, n), 'utf8'));
  for (const s of r.surfaces ?? []) if (s.head?.source === 'measured') previousHead[s.surface] = s.head.tokens;
}

const report = dayReport({ ...base, fresh, previousHead });
const json = JSON.stringify(report, null, 2);
const md = dayMarkdown(report);
const secrets = [...daySecrets(base), ...Object.values(fresh), home, os.homedir()];
const leaks = [...privateLeaks(json, secrets), ...privateLeaks(md, secrets)];
if (leaks.length) {
  console.error(`the report holds ${leaks.length} private string(s); nothing written`);
  process.exit(1);
}
for (const [file, text] of [
  [values.out, json],
  [values.md, md],
]) {
  if (!file) continue;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text + '\n');
}
console.log(md);
