#!/usr/bin/env node
import * as fs from 'node:fs';
import * as path from 'node:path';
import { parseArgs } from 'node:util';
import { DEFAULT_PACKET, MODEL_NAME, projectConfig, expandHome, loadConfig, resolveProject, saveConfig, cacheHome } from './config.js';
import { CacheError, defaultContext, runTask, runTasks, status, TaskRequest, TaskResult, warm } from './core.js';
import { FIVE_MINUTES_MS, SHORT_CACHE_REASON } from './claude-settings.js';
import { lifetimeMs, parseKeepWarm, prepareTerminal, stopTerminalWatchers, TerminalError, TerminalStore, applyKeepWarm, buildTerminalBase, decideOpen, openLine } from './terminal-base.js';
import { defaultOpenDeps, openCommands, openTerminal, refuseOpenRoute } from './terminal-open.js';
import { TerminalKeepWarmWatcher, terminalLockFile } from './terminal-watcher.js';
import { renderTerminalBand } from './terminal-status.js';
import { FORK_ID_ENV, sweepDeadLiveForks } from './terminal-live.js';
import { acquire, unlock } from './lock.js';
import {
  DesktopBaseRegistry,
  desktopBaseGuard,
  displayModelName,
  FORK_TITLE_INSTRUCTION,
  markDesktopBaseStale,
  recordKeepWarmSession,
  recordSessionUsage,
  resolveDesktopBaseId,
  startDesktopBase,
} from './desktop-base.js';
import { DesktopKeepWarmWatcher, planDesktopKeepWarm, recordWatcherError, WATCHER_EXIT_STOP } from './desktop-watcher.js';
import { cleanupHandoffs, findHandoff, planHandoff, removeHandoff } from './handoff.js';
import { formatContextLine, statusLineContext } from './statusline.js';
import { runContext } from './context/command.js';
import { doctor } from './doctor.js';
import { agyStatus, UNVERIFIED_MESSAGE } from './engines/agy.js';
import { Mode, Route, claudeStatus, claudeVersion } from './engines/claude.js';
import { runInit, runPacketCommand } from './init.js';
import { serveStdio } from './mcp.js';
import { PacketError } from './packet.js';
import { computeAllPacketChurn } from './records.js';
import { computeStats, formatStatsRow } from './stats.js';
import { buildCard, CardRefusedError, computeSummary, formatCard, formatDesktopRoute, formatTotals, PeriodConflictError, resolvePeriod } from './summary.js';
import { getPackageVersion } from './version.js';
import { desktopRuntimeVersion, healthLabel, healthWarningLine, logError, REPORT_LINE, unexpectedErrorLine } from './health.js';
import { buildReport, desktopPluginVersion, loadReportFile, sendReport } from './report.js';
import {
  desktopUpdateLine,
  maybePrintTerminalNotice,
  maybeStartDailyCheck,
  runBackgroundUpdateCheck,
  runUpdateCommand,
  statusLineUpdateSegment,
} from './update.js';

const HELP = `faber-cache ${getPackageVersion()}: start every agent task from a warm prompt cache

Usage (--project defaults to the current folder):
  faber-cache init [--project <dir>] [--no-input] [--json]
  faber-cache packet add <file> [<file> ...] [--project <dir>] [--json]
  faber-cache status [--project <dir>] [--profile p] [--route system-prompt|fork] [--mode fixed|default|prefix] [--engine claude|agy] [--json]
  faber-cache warm [--project <dir>] [--profile p] [--route system-prompt|fork] [--mode fixed|default] [--model m]
  faber-cache run [--project <dir>] [--profile p] [--route system-prompt|fork] [--mode fixed|default|prefix] [--engine claude|agy] [--model m]
                  [--uses n] [--json] ("<task>" | --task-file f | --tasks f)
      run and warm fork one shared base (default-prompt mode) unless --route system-prompt is given;
      without excludeDynamicSystemPromptSections they use the system-prompt route and say so
  faber-cache open [--project <dir>] [--model m] [--effort <level>] [--keep-warm <90m|4h|HH:MM|off>] [--no-keep-awake] [--confirm] [--print] [-- <claude-args...>]
  faber-cache keep-warm [--project <dir>] [--model m] [--keep-warm <90m|4h|HH:MM|off>] [--no-keep-awake]
  faber-cache keep-warm stop [--project <dir>] [--model m] [--all]
  faber-cache desktop-base [--project <dir>] [--model m] [--json]
  faber-cache desktop-keep-warm-session [--project <dir>] [--model m] [--json]
  faber-cache desktop-keep-warm-plan [--base <id>] --until <HH:MM|ISO|default|no> [--json]
  faber-cache desktop-watch [--base <id>] [--until <ISO>]
  faber-cache desktop-watcher-error [--base <id>] --code <n>
  faber-cache handoff [--project <dir>] [--latest | --id <name> | --done <name|path>] [--json]
  faber-cache statusline   (Claude Code statusLine command; reads its JSON input)
  faber-cache stats [--project <dir>] [--today | --week | --since YYYY-MM-DD] [--card] [--json]
  faber-cache doctor [--json]
  faber-cache report [--print | --send <report file>]
  faber-cache context [--engine claude|agy] [--scope user|project|local] [--surface all|cli|desktop]
                      [--project <dir>] [--timeout <seconds>] [--live-tools]
                      [--list | --json | --measure [<tool>]]
  faber-cache model [<name>] [--project <dir>] [--unset]
  faber-cache update [--check] [--json]
  faber-cache mcp

Files live in ${'$'}FABER_CACHE_HOME (default ~/.faber/cache).`;

const OPTIONS = {
  project: { type: 'string' },
  profile: { type: 'string' },
  route: { type: 'string' },
  mode: { type: 'string' },
  engine: { type: 'string' },
  model: { type: 'string' },
  effort: { type: 'string' },
  uses: { type: 'string' },
  tasks: { type: 'string' },
  'task-file': { type: 'string' },
  base: { type: 'string' },
  until: { type: 'string' },
  code: { type: 'string' },
  id: { type: 'string' },
  done: { type: 'string' },
  latest: { type: 'boolean' },
  since: { type: 'string' },
  today: { type: 'boolean' },
  week: { type: 'boolean' },
  card: { type: 'boolean' },
  print: { type: 'boolean' },
  send: { type: 'string' },
  unset: { type: 'boolean' },
  check: { type: 'boolean' },
  json: { type: 'boolean' },
  list: { type: 'boolean' },
  measure: { type: 'boolean' },
  scope: { type: 'string' },
  surface: { type: 'string' },
  timeout: { type: 'string' },
  'live-tools': { type: 'boolean' },
  confirm: { type: 'boolean' },
  'keep-warm': { type: 'string' },
  'no-keep-awake': { type: 'boolean' },
  'no-input': { type: 'boolean' },
  all: { type: 'boolean' },
  key: { type: 'string' },
  owner: { type: 'string' },
  'terminal-key': { type: 'string' },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'v' },
} as const;

/** A task file: a JSON array, or tasks separated by lines of `---`, else one task per line. */
export function parseTasks(content: string, file: string): string[] {
  if (file.endsWith('.json')) {
    const raw = JSON.parse(content) as unknown;
    if (!Array.isArray(raw)) throw new CacheError(`${file}: expected a JSON array of task strings`);
    return raw.map(String).filter((t) => t.trim());
  }
  if (/^---\s*$/m.test(content)) return content.split(/^---\s*$/m).map((t) => t.trim()).filter(Boolean);
  return content.split('\n').map((t) => t.trim()).filter(Boolean);
}

/** A stored UTC time as the developer's local HH:MM; records keep the full UTC ISO time. */
function localHHMM(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function pct(x: number | null): string {
  return x === null ? '-' : `${Math.round(x * 1000) / 10}%`;
}

function summary(r: TaskResult): string {
  const rec = r.record;
  const read = rec.first ? `${rec.first.cacheRead} read, ${rec.first.cacheWrite} written` : 'no usage';
  if (rec.route === 'system-prompt' || rec.mode === 'system-prompt') {
    const note = rec.note ? `, ${rec.note}` : '';
    return `system-prompt/${rec.profile}, first request ${read}${note}`;
  }
  const miss = rec.cacheMiss ? ', CACHE MISS' : '';
  const unverified = rec.unverified ? `, ${rec.note ?? UNVERIFIED_MESSAGE}` : '';
  return `${rec.base}, ${rec.mode}/${rec.profile}, first request ${read}, read share ${pct(rec.readShare)}${miss}${unverified}`;
}

async function main(argv: string[]): Promise<number> {
  const [cmd, ...rest] = argv;
  if (!cmd || cmd === '--help' || cmd === '-h' || cmd === 'help') {
    console.log(HELP);
    return 0;
  }
  if (cmd === '--version' || cmd === '-v') {
    console.log(getPackageVersion());
    return 0;
  }
  if (cmd === 'mcp') {
    serveStdio();
    return -1;
  }
  if (cmd === '_update-check-bg') {
    await runBackgroundUpdateCheck(cacheHome());
    return 0;
  }
  // Split at the first `--` for `open` so per-fork Claude Code args stay separate from `faber-cache` options (FR-01.4).
  const dashIdx = cmd === 'open' ? rest.indexOf('--') : -1;
  const parseInput = dashIdx >= 0 ? rest.slice(0, dashIdx) : rest;
  const extraOpenArgs = dashIdx >= 0 ? rest.slice(dashIdx + 1) : [];
  const { values, positionals } = parseArgs({ args: parseInput, options: OPTIONS, allowPositionals: true });
  // `<command> --help` prints the usage and starts nothing (an `open` that built a base on --help, 2026-12-17).
  if (values.help) {
    console.log(HELP);
    return 0;
  }
  if (cmd === 'init') {
    const exitCode = await runInit({
      project: values.project ?? process.cwd(),
      noInput: Boolean(values['no-input']),
      json: Boolean(values.json),
    });
    try {
      const cfg = loadConfig();
      const home = cacheHome();
      maybePrintTerminalNotice(home, cfg, { cmd, json: values.json });
      maybeStartDailyCheck(home, cfg, { cmd, json: values.json });
    } catch {
      // Malformed config already reported by runInit.
    }
    return exitCode;
  }
  if (cmd === 'packet') {
    return runPacketCommand(positionals[0], positionals.slice(1), {
      project: values.project ?? process.cwd(),
      json: Boolean(values.json),
    });
  }
  const ctx = defaultContext();
  const req: TaskRequest = {
    project: values.project ?? process.cwd(),
    profile: values.profile,
    route: values.route as Route | undefined,
    mode: values.mode as Mode | undefined,
    engine: values.engine,
    model: values.model,
    uses: values.uses !== undefined ? Number(values.uses) : undefined,
  };
  if (req.uses !== undefined && (!Number.isInteger(req.uses) || req.uses < 1)) throw new CacheError('--uses must be a whole number of at least 1');

  if (cmd === 'open') {
    // Start the daily check before interactive open blocks for the session (FR-04.3).
    maybeStartDailyCheck(ctx.home, ctx.config, { cmd, json: values.json });
  }

  const exitCode = await dispatchCommand(cmd, positionals, extraOpenArgs, values, ctx, req);
  maybePrintTerminalNotice(ctx.home, ctx.config, { cmd, json: values.json });
  if (cmd !== 'open') {
    maybeStartDailyCheck(ctx.home, ctx.config, { cmd, json: values.json });
  }
  return exitCode;
}

async function dispatchCommand(
  cmd: string,
  positionals: string[],
  extraOpenArgs: string[],
  values: ReturnType<typeof parseArgs<{ options: typeof OPTIONS; allowPositionals: true }>>['values'],
  ctx: ReturnType<typeof defaultContext>,
  req: TaskRequest,
): Promise<number> {
  switch (cmd) {
    case 'status': {
      const s = status(ctx, req);
      if (values.json) {
        console.log(JSON.stringify(s, null, 2));
        return 0;
      }
      console.log(`${s.project}\ncurrent key: ${s.currentKey}`);
      const lastChange = s.packet.lastChangedAt ? `, last change ${s.packet.lastChangedAt}` : '';
      console.log(`packet (${s.packet.hash}, ~${s.packet.estimatedTokens} tokens${lastChange}): ${s.packet.files.join(', ')}`);
      if (s.packet.desktopReady) {
        console.log(
          `desktop base: Ready (${s.packet.desktopFiles.join(', ')}, ~${s.packet.desktopEstimatedTokens.toLocaleString('en-US')} tokens)`,
        );
      } else {
        const assumed = s.packet.appLoadedFiles.length ? ` (assumed loaded by app: ${s.packet.appLoadedFiles.join(', ')})` : '';
        console.log(`desktop base: Needs a shared document${assumed}`);
        console.log('  next: run faber-cache packet add <file> in this folder');
      }
      if (s.packet.skipped.length) console.log(`  skipped: ${s.packet.skipped.join(', ')}`);
      if (s.packet.excluded.length) console.log(`  excluded by developer: ${s.packet.excluded.join(', ')}`);
      if (s.printedWarning?.outdated) console.log(`warning: ${s.printedWarning.message}`);
      if (s.churnWarning) console.log(`warning: ${s.churnWarning.message}`);
      for (const k of s.systemPromptKeys) {
        const span = k.firstRunAt && k.lastRunAt ? `, ${localHHMM(k.firstRunAt)}–${localHHMM(k.lastRunAt)} local` : '';
        console.log(
          `${k.key === s.currentKey ? '*' : ' '} ${k.key}  system-prompt/${k.profile}  ${k.model}  claude ${k.engineVersion}  (${k.runCount} ${k.runCount === 1 ? 'run' : 'runs'}${span})`,
        );
        for (const run of k.runs) {
          const usage = run.cacheRead !== null && run.cacheWrite !== null
            ? `${run.cacheRead} read, ${run.cacheWrite} written`
            : run.kind === 'open'
              ? 'launched, usage unknown'
              : 'usage unknown';
          const badge = run.newKey && run.changedParts.length ? `  [new key: ${run.changedParts.join(', ')} changed]` : '';
          console.log(`    ${run.at}  ${run.kind}  ${usage}${badge}`);
        }
        if (k.health) {
          console.log(`  ${healthLabel(k.health.state)}: ${k.health.cause}; ${k.health.advice}`);
        } else if (k.likelyExpired) {
          console.log('  likely expired (next session writes the packet once)');
        } else if (k.likelyWarmUntil) {
          const hhmm = localHHMM(k.likelyWarmUntil);
          console.log(`  likely warm until ${hhmm} local (${k.likelyWarmUntil}, not confirmed${k.loginScoped ? '' : '; not scoped to the login'})`);
        }
        if (k.warmupCount > 0) {
          console.log(
            `  warm-up cost: ${k.warmupCount} warm-up${k.warmupCount === 1 ? '' : 's'}, ${k.warmupCostEquivalents} input-token equivalents (vs ~${k.packetRewriteEquivalents} to write the packet again)`,
          );
        }
      }
      if (!s.loginScoped && !s.systemPromptKeys.some((k) => k.likelyWarmUntil)) {
        console.log('likely-warm time: not scoped to the login');
      }
      if (!s.hasRecords) console.log('no record yet');
      // Bases as a tree: a sub-base is listed under its parent (FR-02.7).
      const ids = new Set(s.desktopBases.map((b) => b.id));
      const ordered: { db: (typeof s.desktopBases)[number]; depth: number }[] = [];
      const visit = (parentId: string | null, depth: number): void => {
        for (const db of s.desktopBases) {
          const p = db.parentId && ids.has(db.parentId) ? db.parentId : null;
          if (p !== parentId) continue;
          ordered.push({ db, depth });
          visit(db.id, depth + 1);
        }
      };
      visit(null, 0);
      for (const { db, depth } of ordered) {
        const indent = '  '.repeat(depth);
        const kw = db.keepWarm;
        const marker = db.status === 'current' ? '*' : ' ';
        const modelLabel = db.modelSource === 'session' ? `${db.model} (reported by session)` : db.model;
        const stateLabel =
          db.status === 'replaced'
            ? `replaced${db.replacedAt ? ` at ${db.replacedAt}` : ''}`
            : 'current, started (not confirmed)';
        const staleLabel = db.status === 'current' && db.stale ? '  [stale: packet changed, start a new base]' : '';
        const packetLabel = db.packet === false ? 'no packet' : `packet ${db.packetHash}`;
        const parentLabel = db.parentId ? `  (child of base ${db.parentId})` : '';
        console.log(
          `${indent}${marker} ${db.id}  desktop-base  ${modelLabel}  ${packetLabel}  started ${db.startedAt}  [${stateLabel}]${staleLabel}${parentLabel}`,
        );
        if (db.status === 'current') {
          if (db.health) {
            console.log(`    ${healthLabel(db.health.state)}: ${db.health.cause}; ${db.health.advice}`);
          } else if (db.warmState === 'likely-warm' && db.likelyWarmUntil) {
            const hhmm = localHHMM(db.likelyWarmUntil);
            console.log(`    likely warm until ${hhmm} local (${db.likelyWarmUntil}, not confirmed)`);
          } else {
            console.log('    state: unknown (forks may have kept it warm)');
          }
          if (kw && (kw.enabled || kw.state !== 'off')) {
            const untilPart = kw.until ? `until ${kw.until}` : 'off';
            const stopPart = kw.stoppedAt ? `, stopped ${kw.stoppedAt}` : '';
            const lapsePart = kw.lapsedAt ? `, lapsed ${kw.lapsedAt}` : '';
            const errPart = kw.state === 'error' ? `, error (exit ${kw.errorCode ?? '?'})` : '';
            console.log(
              `    keep-warm: ${untilPart}, watcher ${db.watcherStatus}, ${kw.pings} ping attempts, keep-awake ${db.keepAwakeStatus}${stopPart}${lapsePart}${errPart}`,
            );
          }
          for (const w of db.warnings) console.log(`    warning: ${w}`);
          if (db.lastBasePromptAt) console.log(`    last base prompt: ${db.lastBasePromptAt}`);
          if (db.lastForkStartAt) console.log(`    last new fork: ${db.lastForkStartAt}`);
          if (db.lastForkPromptAt) console.log(`    last fork prompt: ${db.lastForkPromptAt}`);
          if (db.costEstimate.recordedPings > 0 || db.costEstimate.recordedStops > 0) {
            console.log(
              `    keep-warm cost (estimated): ${db.costEstimate.recordedPings} pings, ${db.costEstimate.recordedStops} stops (~${db.costEstimate.recordedEquivalents} input-token equivalents vs ~${db.costEstimate.rewriteEquivalents} to write the base again)`,
            );
          }
        }
      }
      // Feature 11 FR-07.1: terminal bases of `open`, in their own section.
      for (const tb of s.terminalBases) {
        console.log(
          `  ${tb.session}  terminal base  ${tb.model}  key ${tb.key}  built ${localHHMM(tb.builtAt)} local  packet ${tb.packet}  [${tb.status}${tb.cause ? `: ${tb.cause}` : ''}]`,
        );
        console.log(`    last read ${localHHMM(tb.lastReadAt)} local by ${tb.lastReadBy === 'fork' ? "a fork's first request" : `its ${tb.lastReadBy}`}; ${tb.forks} fork${tb.forks === 1 ? '' : 's'} launched; health ${tb.health}`);
        if (tb.likelyWarmUntil) console.log(`    likely warm until ${localHHMM(tb.likelyWarmUntil)} local (${tb.likelyWarmUntil}, not confirmed)`);
        if (tb.watcher) {
          const w = tb.watcher;
          console.log(
            `    keep-warm: watcher ${w.state}${w.error ? ` (${w.error})` : ''}, until ${localHHMM(w.until)} local, ${w.pings} ping${w.pings === 1 ? '' : 's'}, keep-awake ${w.keepAwake}; one ping ${w.pingCost} vs rebuild ${w.rebuildCost} (estimated)`,
          );
        }
      }
      for (const r of s.rows) {
        console.log(
          `${r.current ? '*' : ' '} ${r.key}  ${r.mode}/${r.profile}  ${r.model}  ${r.engine} ${r.engineVersion}  ${r.health ? healthLabel(r.health.state) : r.fresh ? 'fresh' : 'expired'}  uses ${r.uses}  read ${r.lastReadMinAgo} min ago${r.warm ? '  warm' : ''}`,
        );
        if (r.health) console.log(`  ${r.health.cause}; ${r.health.advice}`);
      }
      console.log(`note: ${s.unseenSessionsNote}`);
      // Feature 09 FR-05.2: the output ends with the report line when any entry is not ok.
      if (s.notOk) console.log(REPORT_LINE);
      return 0;
    }
    case 'handoff': {
      // Feature 08 FR-01: path and leave-out list, newest or named hand-off, or remove a used one.
      const picks = [values.latest, values.id !== undefined, values.done !== undefined].filter(Boolean).length;
      if (picks > 1) throw new CacheError('give only one of --latest, --id and --done');
      if (values.done !== undefined) {
        const file = removeHandoff(ctx.home, { project: req.project, target: values.done, now: ctx.now() });
        console.log(values.json ? JSON.stringify({ removed: file }) : `removed ${file}`);
        return 0;
      }
      if (values.latest || values.id !== undefined) {
        const h = findHandoff(ctx.home, { project: req.project, id: values.id, now: ctx.now() });
        console.log(values.json ? JSON.stringify(h) : h.path);
        return 0;
      }
      const plan = planHandoff(ctx.home, ctx.config, { project: req.project, now: ctx.now() });
      if (values.json) {
        console.log(JSON.stringify(plan, null, 2));
      } else {
        console.log(`path: ${plan.path}`);
        console.log(`id: ${plan.id}`);
        console.log(`leave out: ${plan.leaveOut.join(', ') || '(none)'}`);
        console.log(`next step: ${plan.nextStep}`);
        console.log(`removed: by /faber-continue once read, else after ${plan.removedAfterDays} days`);
      }
      return 0;
    }
    case 'statusline': {
      let raw = '';
      if (!process.stdin.isTTY) {
        for await (const chunk of process.stdin) raw += String(chunk);
      }
      let input: unknown = null;
      try {
        input = raw.trim() ? JSON.parse(raw) : null;
      } catch {
        input = null;
      }
      const ctxLine = formatContextLine(statusLineContext(input));
      let line = '';
      if (values['terminal-key']) {
        // Feature 11 FR-07.2 + R-04: before 1st message, current_usage echoes the base's usage, so show context only after 1st message.
        const band = renderTerminalBand(ctx.home, ctx.config, values['terminal-key'], ctx.now(), {
          forkId: process.env[FORK_ID_ENV] ?? null,
          input,
        });
        line = [band.line, band.hasFirstMessage ? ctxLine : ''].filter(Boolean).join(' · ');
      } else {
        line = ctxLine;
      }
      const updateSeg = statusLineUpdateSegment(ctx.home, ctx.config);
      if (updateSeg) line = [line, updateSeg].filter(Boolean).join(' · ');
      if (line) console.log(line);
      return 0;
    }
    case 'desktop-base': {
      cleanupHandoffs(ctx.home, ctx.now());
      const res = startDesktopBase(ctx.home, ctx.config, {
        project: req.project,
        model: values.model,
        now: ctx.now(),
      });
      if (values.json) {
        console.log(JSON.stringify(res, null, 2));
      } else {
        // Standard output is only the packet files to read (AC-30); notes for the skill go to stderr.
        for (const f of res.chunkFiles) console.log(f);
        if (res.parentBaseId) {
          const parent = new DesktopBaseRegistry(ctx.home).get(res.parentBaseId);
          const at = parent ? ` (started ${localHHMM(parent.startedAt)})` : '';
          console.error(`sub-base of base ${res.parentBaseId}${at}: the packet is already in this session; read no file`);
        }
        if (res.activeBase) {
          console.error(
            `warning: a base of this project on ${res.activeBase.model} was already active (base ${res.activeBase.id}, started ${localHHMM(res.activeBase.startedAt)}); forking it gives the same start`,
          );
        }
        console.error(`title: ${res.title}`);
        const updateNote = desktopUpdateLine(ctx.home, ctx.config, { pluginVersion: desktopPluginVersion() });
        if (updateNote) console.error(`update: ${updateNote}`);
      }
      return 0;
    }
    case 'desktop-keep-warm-session': {
      const res = recordKeepWarmSession(ctx.home, { project: req.project, model: values.model, now: ctx.now() });
      if (values.json) {
        console.log(JSON.stringify(res, null, 2));
      } else if (res.existing) {
        console.log(`this session is already base ${res.base.id}; only its keep-warm end time changes`);
      } else {
        console.log(`recorded this session as base ${res.base.id} with no packet`);
      }
      return 0;
    }
    case 'desktop-keep-warm-plan': {
      if (!values.until) throw new CacheError('--until <HH:MM|ISO|default|no> is required');
      const plan = planDesktopKeepWarm(ctx.home, {
        baseId: resolveDesktopBaseId(ctx.home, values.base),
        until: values.until,
        lifetimeMs: ctx.config.lifetimeMin * 60_000,
        now: ctx.now(),
      });
      if (values.json) {
        console.log(JSON.stringify(plan, null, 2));
      } else if (!plan.enabled) {
        console.log(`keep-warm off for base ${plan.baseId}${plan.offReason ? ` because ${plan.offReason}` : ''}`);
      } else if (plan.cost) {
        console.log(`keep-warm until ${plan.until ? localHHMM(plan.until) : '?'} local (${plan.until}) (estimated):`);
        console.log(
          `  one ping: ~${plan.cost.onePingEquivalents} input-token equivalents; idle span (${plan.cost.idleSpanPings} pings): ~${plan.cost.idleSpanEquivalents} (vs ~${plan.cost.rewriteEquivalents} to write the base again)`,
        );
        console.log(`  keep-awake: ${plan.keepAwakeNote}`);
      }
      return 0;
    }
    case 'desktop-watch': {
      const baseId = resolveDesktopBaseId(ctx.home, values.base);
      // Default to the end time the keep-warm plan recorded for this base.
      const keepWarm = new DesktopBaseRegistry(ctx.home).get(baseId)?.keepWarm;
      const until = values.until ?? keepWarm?.until ?? undefined;
      // Keep-warm turned off: the watcher has nothing to do and stops, not fails (AC-69).
      if (!until && keepWarm?.enabled === false && keepWarm.state === 'off') {
        console.log(`keep-warm is off for base ${baseId}; no watcher started`);
        return WATCHER_EXIT_STOP;
      }
      if (!until) throw new CacheError('--until <ISO> is required: no keep-warm end time is recorded for this base');
      const watcher = new DesktopKeepWarmWatcher({ home: ctx.home, baseId, until });
      return await watcher.run();
    }
    case 'desktop-watcher-error': {
      const baseId = resolveDesktopBaseId(ctx.home, values.base);
      const code = Number(values.code ?? 1);
      recordWatcherError(ctx.home, baseId, Number.isFinite(code) ? code : 1, ctx.now());
      console.log(`keep-warm stopped with an error (exit ${code})`);
      return 0;
    }
    case 'desktop-hook-prompt': {
      let raw = '';
      if (!process.stdin.isTTY) {
        for await (const chunk of process.stdin) raw += String(chunk);
      }
      let sessionId: string | null = process.env.CLAUDE_CODE_SESSION_ID?.trim() || null;
      const hostSessionId = process.env.CLAUDE_CODE_HOST_SESSION_ID?.trim() || null;
      let prompt = '';
      let cwd = process.cwd();
      if (raw.trim()) {
        try {
          const parsed = JSON.parse(raw) as Record<string, unknown>;
          if (typeof parsed.session_id === 'string' && parsed.session_id.trim()) sessionId = parsed.session_id.trim();
          if (typeof parsed.prompt === 'string') prompt = parsed.prompt;
          if (typeof parsed.cwd === 'string' && parsed.cwd.trim()) cwd = parsed.cwd.trim();
        } catch {
          // Ignore malformed hook input; never block the prompt.
        }
      }
      // FR-02.6 (R-09): stop a second base prompt before any request while a base of the project is active.
      let active: ReturnType<typeof desktopBaseGuard> = null;
      try {
        active = desktopBaseGuard(ctx.home, {
          sessionId,
          prompt,
          cwd,
          now: ctx.now(),
          lifetimeMs: ctx.config.lifetimeMin * 60_000,
        });
      } catch {
        active = null; // The guard never fails the prompt.
      }
      if (active) {
        const names = active.map((b) => `${displayModelName(b.model)}, started ${localHHMM(b.startedAt)}`).join('; ');
        const one = active.length === 1;
        console.log(
          JSON.stringify({
            decision: 'block',
            reason:
              `FaberSEP Cache: ${one ? 'a base' : 'bases'} of this project ${one ? 'is' : 'are'} already active (${names}). ` +
              `Fork ${one ? 'it' : 'one'} for this task, or run /faber-cache-base new to start a base anyway.`,
          }),
        );
        return 0;
      }
      const act = new DesktopBaseRegistry(ctx.home).recordPromptActivity({
        sessionId,
        prompt,
        hostSessionId,
        now: ctx.now(),
        runtimeVersion: desktopRuntimeVersion(),
        lifetimeMs: ctx.config.lifetimeMin * 60_000,
      });
      if (act.baseId) markDesktopBaseStale(ctx.home, ctx.config, act.baseId);
      // FR-07.3: only a fork's first prompt asks the model to name the session after its task.
      if (act.kind === 'fork' && act.firstPrompt) {
        console.log(
          JSON.stringify({
            hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: FORK_TITLE_INSTRUCTION },
          }),
        );
      }
      return 0;
    }
    case 'desktop-hook-stop': {
      let raw = '';
      if (!process.stdin.isTTY) {
        for await (const chunk of process.stdin) raw += String(chunk);
      }
      let sessionId: string | null = process.env.CLAUDE_CODE_SESSION_ID?.trim() || null;
      let transcriptPath: string | null = null;
      if (raw.trim()) {
        try {
          const parsed = JSON.parse(raw) as Record<string, unknown>;
          if (typeof parsed.session_id === 'string' && parsed.session_id.trim()) sessionId = parsed.session_id.trim();
          if (typeof parsed.transcript_path === 'string' && parsed.transcript_path.trim()) {
            transcriptPath = parsed.transcript_path.trim();
          }
        } catch {
          // Ignore malformed hook input; never block the session.
        }
      }
      recordSessionUsage(ctx.home, { sessionId, transcriptPath, now: ctx.now() });
      return 0;
    }
    case 'warm': {
      const e = await warm(ctx, req);
      if (e.route === 'system-prompt') {
        console.log(`warm-up sent (system-prompt/${e.profile}, key ${e.key}, packet ${e.packetFile})`);
      } else {
        console.log(`base ${e.baseSession}${e.warmSession ? `, warm ${e.warmSession}` : ''} (${e.mode}/${e.profile}, key ${e.key})`);
      }
      return 0;
    }
    case 'run': {
      let results: TaskResult[];
      if (values.tasks) {
        const file = values.tasks;
        results = await runTasks(ctx, req, parseTasks(fs.readFileSync(file, 'utf8'), file));
      } else {
        const task = values['task-file'] ? fs.readFileSync(values['task-file'], 'utf8') : positionals.join(' ');
        if (!task.trim()) throw new CacheError('give a task: "<task>", --task-file or --tasks');
        results = [await runTask(ctx, req, task)];
      }
      if (values.json) {
        console.log(
          JSON.stringify(
            results.map((r) => ({ task: r.task, ok: r.ok, reply: r.reply, error: r.error, record: r.record, health: r.health?.state ?? 'ok' })),
            null,
            2,
          ),
        );
      } else {
        for (const r of results) {
          if (results.length > 1) console.log(`### ${r.task.split('\n')[0].slice(0, 80)}`);
          console.log(r.ok ? r.reply : `error: ${r.error}`);
          process.stderr.write(`faber-cache: ${summary(r)}\n`);
        }
      }
      // Feature 09 FR-05.1: one warning line per entry not ok, on standard error after the output.
      const warned = new Set<string>();
      for (const r of results) {
        if (!r.health) continue;
        const line = healthWarningLine(r.record.route === 'fork' ? `fork-route base ${r.record.key}` : `cache key ${r.record.key}`, r.health);
        if (warned.has(line)) continue;
        warned.add(line);
        process.stderr.write(`faber-cache: ${line}\n`);
      }
      return results.every((r) => r.ok) ? 0 : 1;
    }
    case 'open': {
      // Feature 11: the terminal base route is the only route for open (FR-01.1).
      const oreq = {
        project: req.project,
        model: req.model,
        profile: req.profile,
        route: values.route,
        engine: req.engine,
        effort: values.effort,
        extraArgs: extraOpenArgs.length ? extraOpenArgs : undefined,
      };
      if (values.print) {
        const out = openCommands(ctx.home, ctx.config, oreq, ctx.now());
        for (const w of out.warnings) process.stderr.write(`faber-cache: ${w}\n`);
        for (const c of out.commands) console.log(c);
        process.stderr.write(`faber-cache: ${out.note}\n`);
        return 0;
      }
      const res = await openTerminal(
        oreq,
        { confirm: values.confirm, keepWarm: values['keep-warm'], noKeepAwake: values['no-keep-awake'] },
        defaultOpenDeps({ home: ctx.home, config: ctx.config, now: ctx.now, runner: ctx.runner }),
      );
      if (res.base) {
        const b = new TerminalStore(ctx.home).base(res.base.session);
        if (b && b.status === 'broken') process.stderr.write(`faber-cache: base ${b.session} broken: ${b.cause}; the next open rebuilds it\n`);
      }
      return res.code;
    }
    case 'keep-warm': {
      // Feature 11 FR-04.4: start, update or stop the watcher of the key open would use.
      if (positionals[0] === 'stop') {
        let key: string | undefined;
        if (!values.all) key = prepareTerminal(ctx.config, { project: req.project, model: req.model }).key;
        const n = stopTerminalWatchers(ctx.home, { key, all: values.all, nowMs: ctx.now() });
        console.log(n ? `stopped ${n} terminal keep-warm watcher${n === 1 ? '' : 's'}` : 'no terminal keep-warm watcher was running');
        return 0;
      }
      if (positionals.length) throw new CacheError(`keep-warm: unknown argument "${positionals[0]}"; use keep-warm or keep-warm stop`);
      refuseOpenRoute(values.route, req.engine);
      const choice = parseKeepWarm(values['keep-warm'], ctx.now());
      const t = prepareTerminal(ctx.config, { project: req.project, model: req.model, profile: req.profile });
      const store = new TerminalStore(ctx.home);
      const current = store.load().bases.find((b) => b.key === t.key && b.status === 'current');
      const short = lifetimeMs(ctx.config, current ?? { project: t.projectDir }) <= FIVE_MINUTES_MS;
      if (choice.kind === 'off' || short) {
        // An off or unsupported schedule must not build a base just to turn the watcher off.
        const n = stopTerminalWatchers(ctx.home, { key: t.key, nowMs: ctx.now() });
        console.log(short ? `keep-warm off because ${SHORT_CACHE_REASON}` : n ? 'keep-warm: stopped for this base' : 'no terminal keep-warm watcher was running');
        return 0;
      }
      const lockFile = terminalLockFile(ctx.home, t.key);
      if (!(await acquire(lockFile, ctx.config.limits.lockWaitSec * 1000))) throw new CacheError('another open or ping of this key held its lock too long; try again');
      let base;
      try {
        const d = decideOpen(ctx.config, store.load().bases, t, ctx.now());
        if (d.case === 'warm' && d.base) {
          base = d.base;
        } else {
          process.stderr.write(`faber-cache: ${openLine(d, store.load().bases, t)}\n`);
          const built = await buildTerminalBase(ctx.home, t, ctx.runner, ctx.now);
          if ('error' in built) {
            console.error(`faber-cache: the base build failed twice: ${built.error}`);
            return 1;
          }
          base = built.base;
        }
      } finally {
        unlock(lockFile);
      }
      const act = applyKeepWarm(ctx.home, ctx.config, base, choice, { nowMs: ctx.now(), noKeepAwake: values['no-keep-awake'] });
      console.log(act.line ?? 'keep-warm: the watcher of this base is already running (give --keep-warm to change its end time)');
      return 0;
    }
    case 'terminal-watch': {
      // The detached watcher of one key (feature 11 FR-04.3); started by open and keep-warm only.
      if (!values.key || !values.owner) throw new CacheError('terminal-watch needs --key and --owner');
      const w = new TerminalKeepWarmWatcher({ home: ctx.home, config: ctx.config, key: values.key, owner: values.owner, runner: ctx.runner });
      const stop = () => {
        w.releaseHold();
        process.exit(0);
      };
      process.on('SIGTERM', stop);
      process.on('SIGINT', stop);
      await w.run();
      return 0;
    }
    case 'report': {
      // Feature 09 FR-06: written and shown in full; only a yes sends it.
      if (values.send !== undefined) {
        const r = loadReportFile(ctx.home, values.send);
        const sent = sendReport(r);
        console.log(sent.note);
        return sent.via === 'none' ? 1 : 0;
      }
      const r = buildReport(ctx.home, { now: ctx.now() });
      console.log(r.text);
      console.log(`report file: ${r.file}`);
      if (values.print) return 0;
      if (!r.sendable) {
        console.log('nothing was sent: the secret scan could not run, so the report is not offered for sending; attach the file by hand after checking it');
        return 0;
      }
      const answer = await ask(`Open a GitHub issue with this report on fabersep/cache? [y/N] `);
      if (!/^y(es)?$/i.test(answer.trim())) {
        console.log('nothing was sent; the report file stays in the cache home');
        return 0;
      }
      const sent = sendReport(r);
      console.log(sent.note);
      return 0;
    }
    case 'stats': {
      let period;
      try {
        period = resolvePeriod(
          { today: values.today, week: values.week || (values.card && !values.today && values.since === undefined), since: values.since },
          ctx.now(),
        );
      } catch (e) {
        if (!(e instanceof PeriodConflictError)) throw e;
        console.error(`faber-cache: ${e.message}`);
        return 2;
      }
      const project = values.project ? resolveProject(values.project) : undefined;
      // Feature 11 FR-01.8: a fork that died without cleanup gets its open record before counting.
      sweepDeadLiveForks(ctx.home);
      const summary = computeSummary(ctx.home, period, { project, includeActive: !values.card });
      if (values.card) {
        if (summary.empty) {
          console.log('nothing to share yet: no activity in this period');
          return 0;
        }
        try {
          const card = buildCard(summary, { faberCache: getPackageVersion(), claudeCode: claudeVersion() });
          console.log(formatCard(card, summary.totals.terminal.opens));
        } catch (e) {
          if (!(e instanceof CardRefusedError)) throw e;
          console.error(`faber-cache: ${e.message}`);
          return 1;
        }
        return 0;
      }
      if (period.kind === 'all') {
        // Plain stats keeps its output and adds each project's desktop route (FR-01.6).
        const rows = computeStats(ctx.home, { project: values.project, since: values.since });
        if (values.json) {
          console.log(JSON.stringify(rows, null, 2));
          return 0;
        }
        const desktop = summary.projects.flatMap((p) => (p.desktop ? [p.desktop] : []));
        if (!rows.length && !desktop.length) console.log('no records');
        const blocks = [...rows.map(formatStatsRow), ...desktop.map((d) => formatDesktopRoute(d))];
        if (blocks.length) console.log(blocks.join('\n\n'));
        const shownProjects = new Set(rows.filter((r) => r.churnWarning).map((r) => r.project));
        const extraChurn = computeAllPacketChurn(ctx.home, ctx.now(), project).filter((w) => !shownProjects.has(w.project));
        for (const w of extraChurn) console.log(`warning (${w.project}): ${w.message}`);
        return 0;
      }
      if (values.json) {
        console.log(JSON.stringify(summary, null, 2));
        return 0;
      }
      if (summary.empty) {
        console.log('no activity in this period');
        return 0;
      }
      const parts = [formatTotals(summary)];
      for (const p of summary.projects) {
        for (const r of p.terminal) parts.push(formatStatsRow(r));
        if (p.desktop) parts.push(formatDesktopRoute(p.desktop));
      }
      console.log(parts.join('\n\n'));
      return 0;
    }
    case 'model': {
      const config = loadConfig();
      const dir = resolveProject(values.project ?? process.cwd());
      const name = positionals[0];
      if (values.unset) {
        if (!values.project) throw new CacheError('--unset needs --project <dir>');
        if (name) throw new CacheError('--unset takes no model name');
        if (config.projects[dir]) delete config.projects[dir].model;
        saveConfig(config);
      } else if (name) {
        if (!MODEL_NAME.test(name)) throw new CacheError(`"${name}" is not a model name (letters, digits, . - _ [ ] only)`);
        if (values.project) config.projects[dir] = { ...config.projects[dir], model: name };
        else config.model = name;
        saveConfig(config);
      }
      const own = projectConfig(config, dir).model;
      console.log(`global: ${config.model}`);
      console.log(`project ${dir}: ${own ?? '(not set)'}`);
      console.log(`in effect: ${own ?? config.model}`);
      if (name || values.unset) console.log('Each model has its own base: the first open or run with a new model builds a new base, at full price.');
      return 0;
    }
    case 'context':
      return runContext({
        engine: values.engine,
        scope: values.scope,
        surface: values.surface,
        project: resolveProject(req.project),
        list: values.list,
        json: values.json,
        measure: values.measure ? (positionals[0] ?? true) : undefined,
        liveTools: values['live-tools'],
        timeoutSec: values.timeout !== undefined ? Number(values.timeout) : undefined,
        tty: Boolean(process.stdout.isTTY && process.stdin.isTTY),
      });
    case 'doctor': {
      const d = doctor(ctx.home);
      if (values.json) {
        console.log(JSON.stringify(d, null, 2));
        return 0;
      }
      for (const e of d.engines) console.log(`${e.engine}: ${e.installed ? e.version : 'not installed'}${e.installed ? `, ${e.message}` : ''}`);
      console.log(`excludeDynamicSystemPromptSections: ${d.settings.excludeDynamicSystemPromptSections ? 'on' : 'off (default-prompt mode refused)'}`);
      for (const m of d.modes) {
        const flags = m.needsWarmup === null ? '' : `, needs warm-up: ${m.needsWarmup ? 'yes' : 'no'}, break-even: ${m.breakEven}`;
        console.log(`mode ${m.engine}/${m.mode}: ${m.state}${flags}${m.measuredOn ? ` (${m.measuredOn})` : ''}; ${m.note}`);
      }
      for (const miss of d.misses) console.log(`cache miss ${miss.at} ${miss.key} read ${pct(miss.readShare)}: ${miss.differs.join('; ')}`);
      for (const limit of d.limits) console.log(`limit: ${limit}`);
      for (const w of d.churnWarnings) console.log(`warning (${w.project}): ${w.message}`);
      for (const f of d.sessionFormat) console.log(`session file format (${f.project}, base ${f.key}): ${f.result}`);
      for (const b of d.desktopBases) console.log(`desktop base ${b.id} (${b.project}): ${b.forksToday} fork${b.forksToday === 1 ? '' : 's'} counted today`);
      for (const n of d.platformNotes) console.log(`note: ${n}`);
      if (d.desktopUsage.message) console.log(`desktop usage: ${d.desktopUsage.message}`);
      return 0;
    }
    case 'update':
      return runUpdateCommand({ check: values.check, json: values.json }, { home: ctx.home });
    default:
      console.error(`unknown command "${cmd}"\n\n${HELP}`);
      return 2;
  }
}

/** Read one answer line from standard input. */
async function ask(question: string): Promise<string> {
  process.stdout.write(question);
  const { createInterface } = await import('node:readline');
  const rl = createInterface({ input: process.stdin });
  return new Promise((resolve) => {
    let done = false;
    rl.once('line', (line) => {
      done = true;
      rl.close();
      resolve(line);
    });
    rl.once('close', () => {
      if (!done) resolve('');
    });
  });
}

/** Hooks of the desktop plugin never block the prompt (feature 09 FR-05.4, AC-26). */
const HOOKS = new Set(['desktop-hook-prompt', 'desktop-hook-stop']);

const command = process.argv[2] ?? '';
main(process.argv.slice(2)).then(
  (code) => {
    if (code >= 0) process.exitCode = code;
  },
  (err) => {
    const known = err instanceof CacheError || err instanceof PacketError || err instanceof TerminalError;
    if (known) {
      console.error(`faber-cache: ${err.message}`);
      process.exitCode = 1;
      return;
    }
    // Feature 09 FR-05.4: one line with what failed and the report line; the full error goes to the log.
    const name = /^[a-z][a-z-]*$/.test(command) ? command : 'command';
    const logged = logError(cacheHome(), name, err);
    console.error(unexpectedErrorLine(name, err) + (logged ? '' : ' (the error log could not be written)'));
    process.exitCode = HOOKS.has(command) ? 0 : 1;
  },
);
