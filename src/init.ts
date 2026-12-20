import * as path from 'node:path';
import * as readline from 'node:readline';
import { cacheHome, Config, configPath, DEFAULT_MEMORY_INDEX, loadConfig, resolveProject, saveConfig } from './config.js';
import { agyStatus } from './engines/agy.js';
import { claudeStatus, EngineStatus } from './engines/claude.js';
import {
  addPacketFiles,
  CandidateFile,
  classifyPacket,
  discoverCandidates,
  DiscoveryResult,
  estimateTokens,
  PacketClassification,
  PacketFile,
  PacketOrigin,
} from './packet.js';

export interface InitFileJson {
  label: string;
  bytes: number;
  estimatedTokens: number;
  origin: PacketOrigin;
  autoLoaded: boolean;
}

export interface InitEngineJson {
  engine: string;
  installed: boolean;
  version: string | null;
  status: string;
}

export interface InitJsonOutput {
  project: string;
  configPath: string;
  configWritten: boolean;
  configured: boolean;
  desktopReady: boolean;
  terminalReady: boolean;
  appLoadedFiles: InitFileJson[];
  sharedFiles: InitFileJson[];
  terminalFiles: InitFileJson[];
  skipped: string[];
  excluded: string[];
  desktopBytes: number;
  desktopEstimatedTokens: number;
  terminalBytes: number;
  terminalEstimatedTokens: number;
  candidates: CandidateFile[];
  omittedByChecks: number;
  engines: InitEngineJson[];
  error: string | null;
}

export interface PacketAddJsonOutput {
  project: string;
  added: string[];
  skipped: Array<{ file: string; reason: string }>;
  packet: string[];
  desktopReady: boolean;
  desktopEstimatedTokens: number;
  configWritten: boolean;
  error: string | null;
}

export interface PickerResult {
  status: 'confirmed' | 'skipped' | 'cancelled';
  selected: string[];
}

export interface InteractiveStreams {
  input?: NodeJS.ReadableStream & { isTTY?: boolean; setRawMode?: (mode: boolean) => void };
  output?: NodeJS.WritableStream & { isTTY?: boolean };
}

export interface RunInitOptions extends InteractiveStreams {
  project: string;
  home?: string;
  noInput?: boolean;
  json?: boolean;
  cwd?: string;
  devExcludes?: string[];
  engines?: EngineStatus[];
  writeOut?: (text: string) => void;
  writeErr?: (text: string) => void;
}

export interface RunPacketAddOptions {
  project: string;
  files: string[];
  home?: string;
  json?: boolean;
  cwd?: string;
  devExcludes?: string[];
  writeOut?: (text: string) => void;
  writeErr?: (text: string) => void;
}

function formatTokens(tokens: number): string {
  return `~${tokens.toLocaleString('en-US')} tokens`;
}

function formatAppLoadedLabel(f: PacketFile): string {
  const base = path.basename(f.label);
  if (f.label === DEFAULT_MEMORY_INDEX || base === 'MEMORY.md') {
    return `${base} (FaberSEP Memory index)`;
  }
  if (base === 'AGENTS.md') {
    return f.origin === 'imported'
      ? `${f.label} (imported; check instruction settings)`
      : `${f.label} (check instruction settings)`;
  }
  if (f.origin === 'imported') {
    return `${f.label} (imported)`;
  }
  return f.label;
}

function visibleSkipped(c: PacketClassification): string[] {
  if (c.configured) return c.skipped;
  return c.skipped.filter((s) => s.includes('(outside project)') || s.includes('(not a regular file)'));
}

function formatEngineLine(st: EngineStatus): InitEngineJson {
  if (st.engine === 'agy') {
    return {
      engine: st.engine,
      installed: st.installed,
      version: st.version,
      status: st.installed ? 'prefix mode (no cache guarantee)' : st.message,
    };
  }
  return {
    engine: st.engine,
    installed: st.installed,
    version: st.version,
    status: st.message,
  };
}

function toInitFileJson(f: PacketFile): InitFileJson {
  return {
    label: f.label,
    bytes: f.bytes,
    estimatedTokens: estimateTokens(f.bytes),
    origin: f.origin,
    autoLoaded: f.autoLoaded,
  };
}

function buildInitJson(
  c: PacketClassification,
  discovery: DiscoveryResult,
  engines: InitEngineJson[],
  cfgPath: string,
  configWritten: boolean,
  error: string | null = null,
): InitJsonOutput {
  return {
    project: c.project,
    configPath: cfgPath,
    configWritten,
    configured: c.configured,
    desktopReady: c.desktopReady,
    terminalReady: c.files.length > 0 && !c.sizeExceeded && c.hygieneFindings.length === 0,
    appLoadedFiles: c.appLoadedFiles.map(toInitFileJson),
    sharedFiles: c.sharedFiles.map(toInitFileJson),
    terminalFiles: c.files.map(toInitFileJson),
    skipped: visibleSkipped(c),
    excluded: c.excluded,
    desktopBytes: c.desktopBytes,
    desktopEstimatedTokens: c.desktopEstimatedTokens,
    terminalBytes: c.bytes,
    terminalEstimatedTokens: c.estimatedTokens,
    candidates: discovery.candidates,
    omittedByChecks: discovery.omittedByChecks,
    engines,
    error,
  };
}

function padRight(text: string, width: number): string {
  return text.length >= width ? `${text}  ` : `${text}${' '.repeat(width - text.length)}`;
}

export function formatInitText(
  c: PacketClassification,
  discovery: DiscoveryResult,
  engines: InitEngineJson[],
  cfgPath: string,
  opts: { configWritten?: boolean; interactiveHint?: boolean } = {},
): string {
  const lines: string[] = [];
  const name = path.basename(c.project) || c.project;
  lines.push(`Project context — ${name}`);
  lines.push(`Project folder: ${c.project}`);

  if (c.appLoadedFiles.length > 0) {
    lines.push('');
    lines.push('Assumed loaded by the desktop app');
    for (const f of c.appLoadedFiles) {
      lines.push(`  ${formatAppLoadedLabel(f)}`);
    }
  }

  lines.push('');
  if (c.sharedFiles.length === 0) {
    lines.push('Shared documents selected: none');
  } else {
    lines.push('Shared documents selected');
    const maxLen = Math.min(44, Math.max(24, ...c.sharedFiles.map((f) => f.label.length + 2)));
    for (const f of c.sharedFiles) {
      const tok = formatTokens(estimateTokens(f.bytes));
      lines.push(`  ✓ ${padRight(f.label, maxLen)}${tok}  (${f.origin})`);
    }
  }

  const skipped = visibleSkipped(c);
  if (skipped.length > 0) {
    lines.push('');
    lines.push('Skipped / missing');
    for (const s of skipped) lines.push(`  - ${s}`);
  }

  if (c.excluded.length > 0) {
    lines.push('');
    lines.push('Excluded by developer settings');
    for (const e of c.excluded) lines.push(`  - ${e}`);
  }

  if (discovery.candidates.length > 0) {
    lines.push('');
    lines.push('Other documents you may want to include');
    const maxLen = Math.min(44, Math.max(24, ...discovery.candidates.map((f) => f.label.length + 2)));
    for (const cand of discovery.candidates) {
      lines.push(`  ○ ${padRight(cand.label, maxLen)}${formatTokens(cand.estimatedTokens)}`);
    }
  }

  if (discovery.omittedByChecks > 0) {
    const noun = discovery.omittedByChecks === 1 ? 'document' : 'documents';
    lines.push(
      `  (${discovery.omittedByChecks} ${noun} not suggested (size or secret/machine-path check); run faber-cache packet add <file> to see findings)`,
    );
  }

  lines.push('');
  if (c.sharedFiles.length > 0) {
    lines.push(`Shared desktop documents        ${formatTokens(c.desktopEstimatedTokens)}`);
    if (c.desktopEstimatedTokens < 3000) {
      lines.push('Note: a small shared packet may save little.');
    }
  }
  if (c.files.length > 0) {
    const fileWord = c.files.length === 1 ? 'file' : 'files';
    const terminalNote = c.desktopReady ? '' : '; valid for terminal use';
    lines.push(`Terminal packet                 ${formatTokens(c.estimatedTokens)} (${c.files.length} ${fileWord}${terminalNote})`);
  }

  if (c.desktopReady) {
    lines.push('Desktop base: Ready');
    lines.push('Next: Start /faber-cache-base in a new desktop Code session.');
    lines.push('      Terminal: faber-cache open (or faber-cache status)');
    if (discovery.candidates.length > 0 && !opts.interactiveHint) {
      lines.push(`      Add more: faber-cache packet add ${discovery.candidates[0].label}`);
    }
  } else {
    lines.push('Desktop base: Needs a shared document');
    if (c.files.length === 0) {
      lines.push('No packet files were found in this project.');
    } else if (
      c.appLoadedFiles.length === 1 &&
      (c.appLoadedFiles[0].label === DEFAULT_MEMORY_INDEX || path.basename(c.appLoadedFiles[0].label) === 'MEMORY.md')
    ) {
      lines.push('Only the memory index was found. No project document will be added to the desktop base.');
    } else {
      lines.push('Only files assumed loaded by the desktop app were found. No project document will be added to the desktop base.');
    }

    if (discovery.candidates.length > 0) {
      lines.push(`Next: Choose an existing document that most tasks use: faber-cache packet add ${discovery.candidates[0].label}`);
    } else {
      lines.push(`Next: Add an existing document that most tasks use with faber-cache packet add <file>, or edit this folder's "packet" list in ${cfgPath}.`);
      lines.push('      For small projects with little repeated reading, you can skip desktop base setup (faber-cache context still helps).');
    }
  }

  if (opts.configWritten) {
    lines.push(`Config saved: ${cfgPath}`);
  }

  lines.push('');
  lines.push('Engines');
  for (const e of engines) {
    lines.push(`  ${e.engine}: ${e.installed && e.version ? `${e.version}, ${e.status}` : e.status}`);
  }

  return lines.join('\n');
}

/**
 * Zero-dependency interactive checkbox picker (↑/↓ move, Space toggle, Enter confirm, Esc skip, Ctrl-C cancel).
 */
export async function pickCandidatesInteractive(
  candidates: CandidateFile[],
  streams: InteractiveStreams = {},
): Promise<PickerResult> {
  if (candidates.length === 0) return { status: 'skipped', selected: [] };

  const input: NodeJS.ReadableStream & { isTTY?: boolean; setRawMode?: (mode: boolean) => void } =
    streams.input ?? process.stdin;
  const output: NodeJS.WritableStream & { isTTY?: boolean } = streams.output ?? process.stdout;
  const maxLen = Math.min(44, Math.max(24, ...candidates.map((c) => c.label.length + 2)));

  let cursor = 0;
  const checked = new Set<number>();
  let renderedLines = 0;

  const render = (first: boolean): void => {
    if (!first && renderedLines > 0) {
      output.write(`\x1b[${renderedLines}A\x1b[J`);
    }
    const lines = [
      'Select documents to add (↑/↓ move, Space toggle, Enter confirm, Esc skip):',
      ...candidates.map((c, idx) => {
        const pointer = idx === cursor ? '❯' : ' ';
        const box = checked.has(idx) ? '[x]' : '[ ]';
        return `${pointer} ${box} ${padRight(c.label, maxLen)}${formatTokens(c.estimatedTokens)}`;
      }),
    ];
    renderedLines = lines.length;
    output.write(`${lines.join('\n')}\n`);
  };

  readline.emitKeypressEvents(input);
  const hadRaw = typeof input.setRawMode === 'function';
  if (hadRaw) input.setRawMode?.(true);
  if (typeof (input as NodeJS.ReadStream).resume === 'function') {
    (input as NodeJS.ReadStream).resume();
  }

  render(true);

  return new Promise<PickerResult>((resolve) => {
    let settled = false;

    const finish = (result: PickerResult): void => {
      if (settled) return;
      settled = true;
      input.removeListener('keypress', onKeypress);
      input.removeListener('end', onEnd);
      input.removeListener('close', onEnd);
      if (hadRaw) input.setRawMode?.(false);
      if (typeof (input as NodeJS.ReadStream).pause === 'function') {
        (input as NodeJS.ReadStream).pause();
      }
      resolve(result);
    };

    const onEnd = (): void => {
      finish({ status: 'skipped', selected: [] });
    };

    const onKeypress = (_str: string, key: readline.Key | undefined): void => {
      if (!key) return;
      if (key.ctrl && key.name === 'c') {
        finish({ status: 'cancelled', selected: [] });
        return;
      }
      if (key.name === 'escape') {
        finish({ status: 'skipped', selected: [] });
        return;
      }
      if (key.name === 'up' || key.name === 'k') {
        cursor = (cursor - 1 + candidates.length) % candidates.length;
        render(false);
        return;
      }
      if (key.name === 'down' || key.name === 'j') {
        cursor = (cursor + 1) % candidates.length;
        render(false);
        return;
      }
      if (key.name === 'space') {
        if (checked.has(cursor)) checked.delete(cursor);
        else checked.add(cursor);
        render(false);
        return;
      }
      if (key.name === 'return' || key.name === 'enter') {
        const selected = candidates
          .filter((_, idx) => checked.has(idx))
          .map((c) => c.label);
        finish({
          status: selected.length > 0 ? 'confirmed' : 'skipped',
          selected,
        });
      }
    };

    input.on('keypress', onKeypress);
    input.on('end', onEnd);
    input.on('close', onEnd);
  });
}

function emptyErrorJson(projectDir: string, cfgPath: string, engines: InitEngineJson[], error: string): InitJsonOutput {
  return {
    project: projectDir,
    configPath: cfgPath,
    configWritten: false,
    configured: false,
    desktopReady: false,
    terminalReady: false,
    appLoadedFiles: [],
    sharedFiles: [],
    terminalFiles: [],
    skipped: [],
    excluded: [],
    desktopBytes: 0,
    desktopEstimatedTokens: 0,
    terminalBytes: 0,
    terminalEstimatedTokens: 0,
    candidates: [],
    omittedByChecks: 0,
    engines,
    error,
  };
}

export async function runInit(opts: RunInitOptions): Promise<number> {
  const home = opts.home ?? cacheHome();
  const cfgPath = configPath(home);
  const projectDir = resolveProject(opts.project);
  const writeOut = opts.writeOut ?? ((s: string) => console.log(s));
  const writeErr = opts.writeErr ?? ((s: string) => console.error(s));
  const engineStatuses = opts.engines ?? [claudeStatus(), agyStatus()];
  const engines = engineStatuses.map(formatEngineLine);

  let config: Config;
  try {
    config = loadConfig(home);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (opts.json) {
      writeOut(JSON.stringify(emptyErrorJson(projectDir, cfgPath, engines, msg), null, 2));
    } else {
      writeErr(`error: ${msg}`);
    }
    return 1;
  }

  const classification = classifyPacket(config, projectDir, { devExcludes: opts.devExcludes });
  if (classification.error) {
    if (opts.json) {
      writeOut(JSON.stringify(emptyErrorJson(projectDir, cfgPath, engines, classification.error), null, 2));
    } else {
      writeErr(`error: ${classification.error}`);
    }
    return 1;
  }

  if (classification.sizeExceeded || classification.hygieneFindings.length > 0) {
    const reasons: string[] = [];
    if (classification.sizeExceeded) {
      reasons.push(
        `packet is ${classification.bytes} bytes, over the limit of ${classification.maxPacketBytes}`,
        ...classification.files.map((f) => `${f.label}: ${f.bytes} bytes`),
      );
    }
    if (classification.hygieneFindings.length > 0) {
      reasons.push('packet refused by the secret and machine-path scan', ...classification.hygieneFindings);
    }
    const msg = reasons.join('\n');
    const discovery: DiscoveryResult = { candidates: [], totalEligible: 0, omittedByChecks: 0, truncated: false };
    if (opts.json) {
      writeOut(JSON.stringify(buildInitJson(classification, discovery, engines, cfgPath, false, msg), null, 2));
    } else {
      writeErr(`error: ${reasons[0]}`);
      for (const detail of reasons.slice(1)) writeErr(`  ${detail}`);
    }
    return 1;
  }

  const discovery = discoverCandidates(config, projectDir, classification, { devExcludes: opts.devExcludes });

  if (opts.json) {
    writeOut(JSON.stringify(buildInitJson(classification, discovery, engines, cfgPath, false, null), null, 2));
    return 0;
  }

  const input = opts.input ?? process.stdin;
  const output = opts.output ?? process.stdout;
  const interactive =
    !opts.noInput &&
    !process.env.CI &&
    Boolean(input.isTTY) &&
    Boolean(output.isTTY) &&
    discovery.candidates.length > 0;

  writeOut(formatInitText(classification, discovery, engines, cfgPath, { interactiveHint: interactive }));

  if (!interactive) return 0;

  writeOut('');
  const picked = await pickCandidatesInteractive(discovery.candidates, { input, output });
  if (picked.status === 'cancelled') {
    return 130;
  }
  if (picked.status === 'skipped' || picked.selected.length === 0) {
    return 0;
  }

  const addRes = addPacketFiles(config, projectDir, picked.selected, {
    cwd: projectDir,
    devExcludes: opts.devExcludes,
    save: (next) => saveConfig(next, home),
  });

  if (!addRes.ok || !addRes.classification) {
    writeErr(`error: ${addRes.errors[0] ?? 'could not save selected documents'}`);
    for (const detail of addRes.errors.slice(1)) writeErr(`  ${detail}`);
    return 1;
  }

  const updatedDiscovery = discoverCandidates(
    loadConfig(home),
    projectDir,
    addRes.classification,
    { devExcludes: opts.devExcludes },
  );
  writeOut('');
  writeOut(
    formatInitText(addRes.classification, updatedDiscovery, engines, cfgPath, {
      configWritten: addRes.configWritten,
      interactiveHint: true,
    }),
  );
  return 0;
}

export function runPacketCommand(sub: string | undefined, rest: string[], opts: Omit<RunPacketAddOptions, 'files'>): number {
  const writeOut = opts.writeOut ?? ((s: string) => console.log(s));
  const writeErr = opts.writeErr ?? ((s: string) => console.error(s));

  if (sub !== 'add') {
    writeErr('packet subcommands available: add');
    return 2;
  }

  if (rest.length === 0) {
    const msg = 'usage: faber-cache packet add <file> [<file> ...] [--project <dir>] [--json]';
    if (opts.json) {
      const out: PacketAddJsonOutput = {
        project: resolveProject(opts.project),
        added: [],
        skipped: [],
        packet: [],
        desktopReady: false,
        desktopEstimatedTokens: 0,
        configWritten: false,
        error: msg,
      };
      writeOut(JSON.stringify(out, null, 2));
    } else {
      writeErr(msg);
    }
    return 1;
  }

  const home = opts.home ?? cacheHome();
  const projectDir = resolveProject(opts.project);
  let config: Config;
  try {
    config = loadConfig(home);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (opts.json) {
      const out: PacketAddJsonOutput = {
        project: projectDir,
        added: [],
        skipped: [],
        packet: [],
        desktopReady: false,
        desktopEstimatedTokens: 0,
        configWritten: false,
        error: msg,
      };
      writeOut(JSON.stringify(out, null, 2));
    } else {
      writeErr(`error: ${msg}`);
    }
    return 1;
  }

  const res = addPacketFiles(config, projectDir, rest, {
    cwd: opts.cwd ?? process.cwd(),
    devExcludes: opts.devExcludes,
    save: (next) => saveConfig(next, home),
  });

  if (opts.json) {
    const out: PacketAddJsonOutput = {
      project: res.project,
      added: res.added,
      skipped: res.skipped,
      packet: res.packet,
      desktopReady: res.desktopReady,
      desktopEstimatedTokens: res.desktopEstimatedTokens,
      configWritten: res.configWritten,
      error: res.ok ? null : res.errors.join('\n'),
    };
    writeOut(JSON.stringify(out, null, 2));
    return res.ok ? 0 : 1;
  }

  if (!res.ok) {
    writeErr(`error: ${res.errors[0]}`);
    for (const detail of res.errors.slice(1)) writeErr(`  ${detail}`);
    return 1;
  }

  for (const s of res.skipped) {
    writeOut(`already included: ${s.file} (${s.reason})`);
  }
  if (res.added.length > 0) {
    writeOut(`added: ${res.added.join(', ')}`);
    writeOut(`config saved: ${configPath(home)}`);
  }
  if (res.classification) {
    const c = res.classification;
    if (c.sharedFiles.length > 0) {
      writeOut(`Shared desktop documents: ${c.sharedFiles.map((f) => f.label).join(', ')} (${formatTokens(c.desktopEstimatedTokens)})`);
    }
    writeOut(`Desktop base: ${c.desktopReady ? 'Ready' : 'Needs a shared document'}`);
    if (c.desktopReady) {
      writeOut('Next: Run faber-cache status to verify, or start /faber-cache-base in a new desktop Code session.');
    }
  }
  return 0;
}
