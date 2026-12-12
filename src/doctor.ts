import { spawnSync } from 'node:child_process';
import { binCommand } from './bin.js';
import { agyStatus, agyVersion, UNVERIFIED_MESSAGE } from './engines/agy.js';
import { claudeStatus, claudeVersion, EngineStatus, excludeDynamicOn, scanForkActivity } from './engines/claude.js';
import { DesktopBaseRegistry } from './desktop-base.js';
import { Registry } from './registry.js';
import { loadConfig } from './config.js';
import { breakEven, loadMeasured, major } from './measured.js';
import { ChurnWarning, computeAllPacketChurn, readRecords, RunRecord } from './records.js';
import { desktopReadability } from './desktop-usage.js';

export interface ModeReport {
  engine: string;
  mode: string;
  state: 'measured' | 'partly measured' | 'unmeasured' | 're-check' | 'no cache guarantee';
  needsWarmup: boolean | null;
  breakEven: number | null;
  measuredOn: string | null;
  note: string;
}

export interface MissReport {
  at: string;
  project: string;
  key: string;
  readShare: number | null;
  differs: string[];
}

export interface DoctorReport {
  engines: EngineStatus[];
  settings: { excludeDynamicSystemPromptSections: boolean };
  modes: ModeReport[];
  misses: MissReport[];
  limits: string[];
  churnWarnings: ChurnWarning[];
  /** Feature 09 FR-03.3: the session file format check per fork-route base. */
  sessionFormat: Array<{ project: string; key: string; result: string }>;
  /** Feature 09 FR-04.5: forks counted today per current desktop base. */
  desktopBases: Array<{ id: string; project: string; forksToday: number }>;
  /** Feature 09 FR-07.3: features not available on this system. */
  platformNotes: string[];
  /** Desktop sessions of the last 7 days and how many session files could be read (feature 07 FR-03.9). */
  desktopUsage: { sessions: number; readable: number; message: string | null };
}

/** Feature 09 FR-03.3: what the session file check found, for the installed Claude Code version. */
export function sessionFormatResult(format: string, version: string | null): string {
  const v = version ?? 'unknown version';
  if (format === 'ok') return `recognized for Claude Code ${v}`;
  if (format === 'unrecognized') return `not recognized for Claude Code ${v} (no session file names its parent)`;
  if (format === 'empty') return 'no session files yet';
  return 'no session folder yet';
}

/** Engine adapters and their modes; Codex is planned for a later release. */
const MODES: Array<{ engine: string; mode: string; note: string }> = [
  { engine: 'claude', mode: 'fixed', note: 'headless runs' },
  { engine: 'claude', mode: 'default', note: 'headless runs with --mode default' },
  { engine: 'claude', mode: 'open', note: 'interactive open (OQ-04)' },
  { engine: 'agy', mode: 'prefix', note: UNVERIFIED_MESSAGE },
  { engine: 'codex', mode: 'fork', note: 'adapter planned for a later release' },
];

function otherEngine(engine: string, bin: string): EngineStatus {
  const out = spawnSync(...binCommand(bin, ['--version']), { encoding: 'utf8' });
  if (out.error || out.status !== 0) {
    return { engine, installed: false, version: null, loggedIn: null, message: 'not installed' };
  }
  const version = (out.stdout.match(/\d+\.\d+\.\d+/) ?? [out.stdout.trim()])[0];
  return { engine, installed: true, version, loggedIn: null, message: 'installed; its adapter is planned for a later release' };
}

/** Compare a flagged run with the build of the base it forked (FR-09.4). */
function explainMiss(miss: RunRecord, all: RunRecord[]): string[] {
  let baseSession = miss.fromSession;
  const warm = all.find((r) => r.kind === 'warmup' && r.session === miss.fromSession);
  if (warm) baseSession = warm.fromSession;
  const build = all.find((r) => r.kind === 'build' && r.session === baseSession);
  if (!build) return ['the base build record is missing, so nothing could be compared'];
  const differs: string[] = [];
  const fields: Array<[keyof RunRecord, string]> = [
    ['tools', 'tool set'],
    ['model', 'model'],
    ['engineVersion', 'engine version'],
    ['mode', 'mode'],
    ['profile', 'profile'],
    ['key', 'base key'],
  ];
  for (const [field, label] of fields) {
    if (miss[field] !== build[field]) differs.push(`${label}: base ${String(build[field])}, run ${String(miss[field])}`);
  }
  if (!differs.length) {
    differs.push(
      'no recorded setting differs; look for a session-start hook or other text that lands before the base ends, or a base past its lifetime',
    );
  }
  return differs;
}

export function doctor(home: string, bar = loadConfig(home).bar, now = Date.now()): DoctorReport {
  const claude = claudeStatus();
  const agy = agyStatus();
  const engines = [claude, agy, otherEngine('codex', process.env.FABER_CACHE_CODEX_BIN || 'codex')];
  const measured = loadMeasured();
  const records = readRecords(home);
  const currentByEngine: Record<string, string | null> = {
    claude: claude.installed ? claudeVersion() : null,
    agy: agy.installed ? agyVersion() : null,
  };
  const modes: ModeReport[] = MODES.map(({ engine, mode, note }) => {
    const m = measured[engine]?.[mode];
    if (!m) return { engine, mode, state: 'unmeasured', needsWarmup: null, breakEven: null, measuredOn: null, note };
    let state: ModeReport['state'] = m.complete ? (m.readShare < bar ? 'no cache guarantee' : 'measured') : 'partly measured';
    let why = m.note ?? note;
    const current = currentByEngine[engine] ?? null;
    const missOnNewVersion = records.some(
      (r) => r.engine === engine && r.mode === mode && r.cacheMiss && r.engineVersion !== m.engineVersion,
    );
    if (current && major(current) !== major(m.engineVersion)) {
      state = 're-check';
      why = `measured on ${m.engineVersion}, now ${current} (new major version)`;
    } else if (missOnNewVersion) {
      const v = records.filter((r) => r.engine === engine && r.mode === mode && r.cacheMiss && r.engineVersion !== m.engineVersion).pop();
      state = 're-check';
      why = `runs on ${v?.engineVersion} read under the bar; measured on ${m.engineVersion}`;
    }
    return { engine, mode, state, needsWarmup: m.needsWarmup, breakEven: breakEven(m), measuredOn: `${m.date}, ${m.engineVersion}`, note: why };
  });
  const misses = records
    .filter((r) => r.cacheMiss && r.route !== 'system-prompt' && r.mode !== 'system-prompt')
    .slice(-20)
    .map((r) => ({ at: r.at, project: r.project, key: r.key, readShare: r.readShare, differs: explainMiss(r, records) }));
  const limits: string[] = [];
  if (claude.installed && !claude.loginId) {
    limits.push('the likely-warm time in status is not scoped to the login (no documented Claude Code output identifies the active login)');
  }
  const churnWarnings = computeAllPacketChurn(home, now);
  const read = desktopReadability(home, now);
  const desktopUsage = {
    ...read,
    message:
      read.sessions > 0 && read.readable === 0
        ? `desktop usage could not be read: none of the ${read.sessions} desktop session files of the last 7 days could be read (Claude Code ${currentByEngine.claude ?? 'version unknown'}); its session file format may have changed`
        : null,
  };
  const version = claude.installed ? claudeVersion() : null;
  const sessionFormat = Object.values(new Registry(home).load().bases)
    .filter((b) => b.engine === 'claude')
    .map((b) => {
      const scan = scanForkActivity(b.project, [b.warmSession, b.baseSession].filter((x): x is string => !!x));
      return { project: b.project, key: b.key, result: sessionFormatResult(scan.format, version) };
    });
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const desktopBases = new DesktopBaseRegistry(home)
    .load()
    .filter((b) => b.status === 'current')
    .map((b) => ({
      id: b.id,
      project: b.project,
      forksToday: Object.values(b.forkStarts ?? {}).filter((f) => Date.parse(f.at) >= today.getTime()).length,
    }));
  const platformNotes = process.platform === 'darwin' ? [] : ['keep-awake is not available on this system (macOS only); keep-warm still runs'];
  return {
    engines,
    settings: { excludeDynamicSystemPromptSections: excludeDynamicOn() },
    modes,
    misses,
    limits,
    churnWarnings,
    sessionFormat,
    desktopBases,
    platformNotes,
    desktopUsage,
  };
}
