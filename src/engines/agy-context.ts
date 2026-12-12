/**
 * Antigravity (`agy`) context adapter (feature 04): write-free zero-cost discovery of MCP servers,
 * cached tool schemas (lazy vs eager), installed and built-in plugins, skills, `~/.gemini/GEMINI.md`,
 * and cataloged built-in tools; optional `--live-tools` probe with process-group cleanup; safe
 * direct JSON switches for MCP servers (`user`/`project`) and user plugins (`user`).
 */
import * as fs from 'node:fs';
import { binCommand } from '../bin.js';
import * as os from 'node:os';
import * as path from 'node:path';
import { ChildProcess, spawn } from 'node:child_process';
import { CacheError } from '../core.js';
import catalogJson from '../catalog/agy.json' with { type: 'json' };
import {
  Adapter,
  Capabilities,
  Catalog,
  Change,
  DiscoverOptions,
  Discovery,
  Item,
  Kind,
  LiveItem,
  Plan,
  Scope,
  State,
  Step,
  VerifyReport,
  VerifyRow,
  cacheNotes,
  mergeItems,
  settingItems,
} from '../context/model.js';
import { Json, applyPlan, fileEdit, parseSettings, readRaw, serialize } from '../context/writes.js';
import { agyBin } from './agy.js';

export const AGY_CATALOG = catalogJson as Catalog;

export const AGY_CAPABILITIES: Capabilities = {
  sharedCache: false,
  warmBases: false,
  scopes: ['user', 'project'],
  surfaceLabels: { cli: '(CLI only)', desktop: '(IDE only)' },
  canMeasure: false,
  liveProbe: true,
};

export const AGY_OMITTED_NOTE =
  'estimate; omits system prompt, built-in tool schemas, plugin-bundled rules, and workspace rules/instructions';

export const AGY_NEXT_SESSIONS_NOTE = 'The change applies to future CLI, App, and IDE sessions.';

// ---------------------------------------------------------------------------------------------
// Paths

export function geminiDir(): string {
  return process.env.FABER_CACHE_AGY_GEMINI_DIR || path.join(os.homedir(), '.gemini');
}

export function userMcpFile(): string {
  return path.join(geminiDir(), 'config', 'mcp_config.json');
}

export function projectMcpFile(project: string): string {
  return path.join(project, '.agents', 'mcp_config.json');
}

export function userConfigFile(): string {
  return path.join(geminiDir(), 'config', 'config.json');
}

export function globalGeminiMd(): string {
  return path.join(geminiDir(), 'GEMINI.md');
}

export function cliAppDir(): string {
  return path.join(geminiDir(), 'antigravity-cli');
}

export function desktopAppDir(): string {
  return path.join(geminiDir(), 'antigravity');
}

function tilde(p: string): string {
  const home = os.homedir();
  return p.startsWith(home + path.sep) ? `~${p.slice(home.length)}` : p;
}

function resolveTimeoutMs(timeoutSec?: number): number {
  if (timeoutSec !== undefined) return timeoutSec * 1000;
  const envSec = Number(process.env.FABER_CACHE_CONTEXT_TIMEOUT_SEC);
  return (Number.isFinite(envSec) && envSec > 0 ? envSec : 15) * 1000;
}

function killProcessGroup(child: ChildProcess): void {
  if (child.pid && process.platform !== 'win32') {
    try {
      process.kill(-child.pid, 'SIGKILL');
      return;
    } catch {
      // fall back to killing the child directly
    }
  }
  try {
    child.kill('SIGKILL');
  } catch {
    // already exited
  }
}

// ---------------------------------------------------------------------------------------------
// Zero-cost CLI calls

interface CmdResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

function runAgyCmd(args: string[], cwd: string, timeoutMs: number): Promise<CmdResult> {
  const shown = `agy ${args.join(' ')}`;
  return new Promise((resolve, reject) => {
    const child = spawn(...binCommand(agyBin(), args), {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };
    const timer = setTimeout(() => {
      killProcessGroup(child);
      finish(() => reject(new CacheError(`discovery timed out after ${timeoutMs / 1000} s: ${shown}; nothing written`)));
    }, timeoutMs);
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (d: string) => (stdout += d));
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (d: string) => (stderr += d));
    child.on('error', (e: NodeJS.ErrnoException) => {
      finish(() =>
        reject(new CacheError(e.code === 'ENOENT' ? 'Antigravity CLI not found; nothing written' : `discovery failed: ${e.message}; nothing written`)),
      );
    });
    child.on('close', (code) => {
      finish(() => resolve({ code, stdout, stderr }));
    });
  });
}

async function readAgyVersion(cwd: string, timeoutMs: number): Promise<string> {
  const r = await runAgyCmd(['--version'], cwd, timeoutMs);
  if (r.code !== 0) {
    const msg = (r.stderr.trim() || r.stdout.trim()).split('\n').slice(-1)[0];
    throw new CacheError(`discovery failed: agy --version: ${msg || `exit ${r.code}`}; nothing written`);
  }
  const m = r.stdout.match(/\d+\.\d+\.\d+/);
  return (m ? m[0] : r.stdout.trim()) || 'unknown';
}

export function parseMcpList(stdout: string, version: string): Map<string, 'enabled' | 'disabled'> {
  const map = new Map<string, 'enabled' | 'disabled'>();
  const lines = stdout
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) return map;
  if (lines.length === 1 && /no mcp servers/i.test(lines[0])) return map;
  const header = lines[0];
  if (!/\bNAME\b/i.test(header) || !/\bSTATUS\b/i.test(header)) {
    throw new CacheError(`discovery: Antigravity ${version} \`agy mcp list\` format changed (unreadable line: "${header}"); nothing written`);
  }
  for (const line of lines.slice(1)) {
    const cols = line.split(/\s+/);
    const name = cols[0];
    const status = cols[2]?.toLowerCase();
    if (!name || (status !== 'enabled' && status !== 'disabled')) {
      throw new CacheError(`discovery: Antigravity ${version} \`agy mcp list\` format changed (unreadable line: "${line}"); nothing written`);
    }
    map.set(name, status);
  }
  return map;
}

export interface RawPluginEntry {
  name: string;
  enabled: boolean;
  version?: string;
  path?: string;
  skills?: string[];
  rules?: string[];
  mcpServers?: string[];
}

export function parsePluginList(stdout: string, version: string): RawPluginEntry[] {
  const text = stdout.trim();
  if (!text) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new CacheError(`discovery: Antigravity ${version} \`agy plugin list --json\` format changed (invalid JSON); nothing written`);
  }
  if (!Array.isArray(parsed)) {
    throw new CacheError(`discovery: Antigravity ${version} \`agy plugin list --json\` format changed (expected array); nothing written`);
  }
  for (const entry of parsed) {
    if (!entry || typeof entry !== 'object' || typeof (entry as RawPluginEntry).name !== 'string' || typeof (entry as RawPluginEntry).enabled !== 'boolean') {
      throw new CacheError(`discovery: Antigravity ${version} \`agy plugin list --json\` format changed (invalid plugin entry); nothing written`);
    }
  }
  return parsed as RawPluginEntry[];
}

function hasNonZeroUsage(obj: unknown): boolean {
  if (!obj || typeof obj !== 'object') return false;
  const u = obj as Record<string, unknown>;
  for (const k of ['input_tokens', 'output_tokens', 'cache_read_tokens', 'cache_creation_tokens', 'thinking_tokens', 'total_tokens', 'total_cost_usd']) {
    if (typeof u[k] === 'number' && u[k] !== 0) return true;
  }
  return false;
}

function isSafeName(name: string): boolean {
  return Boolean(name) && !/[/\\]/.test(name) && name !== '.' && name !== '..';
}

function snapshotProbeConversationIds(): Set<string> {
  const existing = new Set<string>();
  const base = cliAppDir();
  try {
    for (const f of fs.readdirSync(path.join(base, 'conversations'))) {
      if (f.endsWith('.db')) existing.add(f.slice(0, -3));
    }
  } catch {
    // ignore missing
  }
  try {
    for (const f of fs.readdirSync(path.join(base, 'brain'))) {
      existing.add(f);
    }
  } catch {
    // ignore missing
  }
  return existing;
}

function cleanupProbeConversation(conversationId: string, preExistingIds: ReadonlySet<string>): void {
  if (!isSafeName(conversationId) || preExistingIds.has(conversationId)) return;
  const base = cliAppDir();
  try {
    fs.rmSync(path.join(base, 'conversations', `${conversationId}.db`), { force: true });
  } catch {
    // ignore missing
  }
  try {
    fs.rmSync(path.join(base, 'brain', conversationId), { recursive: true, force: true });
  } catch {
    // ignore missing
  }
}

/** Opt-in `--live-tools` probe (FR-02.3): detached process group, auth abort, cost guard, exact record cleanup. */
export function runLiveToolsProbe(cwd: string, timeoutMs: number, version: string): Promise<string[]> {
  const args = ['--input-format', 'stream-json', '--output-format', 'stream-json'];
  const shown = `agy ${args.join(' ')}`;
  const preExistingIds = snapshotProbeConversationIds();
  return new Promise((resolve, reject) => {
    const child = spawn(...binCommand(agyBin(), args), {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
    });
    let stdoutBuf = '';
    let stderrBuf = '';
    let conversationId: string | null = null;
    let tools: string[] | null = null;
    let settled = false;

    const abort = (err: CacheError) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      killProcessGroup(child);
      if (conversationId) cleanupProbeConversation(conversationId, preExistingIds);
      reject(err);
    };

    const timer = setTimeout(() => {
      abort(new CacheError(`discovery timed out after ${timeoutMs / 1000} s: ${shown}; nothing written`));
    }, timeoutMs);

    const checkAuthLine = (line: string): boolean => {
      if (/Authentication required/i.test(line)) {
        abort(new CacheError('Antigravity CLI not logged in; nothing written'));
        return true;
      }
      return false;
    };

    const onStdoutLine = (line: string) => {
      if (settled || !line.trim()) return;
      if (checkAuthLine(line)) return;
      let ev: Record<string, unknown>;
      try {
        ev = JSON.parse(line) as Record<string, unknown>;
      } catch {
        return;
      }
      const res = ev.result as Record<string, unknown> | undefined;
      const su = ev.step_update as Record<string, unknown> | undefined;
      if (hasNonZeroUsage(ev) || hasNonZeroUsage(ev.usage) || hasNonZeroUsage(res) || hasNonZeroUsage(res?.usage) || hasNonZeroUsage(su?.usage)) {
        abort(new CacheError(`discovery cost something on Antigravity ${version}; stopped, nothing written`));
        return;
      }
      if (ev.event === 'init') {
        const initObj = ev.init as { conversation_id?: string; tools?: unknown } | undefined;
        const cid = typeof ev.conversation_id === 'string' ? ev.conversation_id : typeof initObj?.conversation_id === 'string' ? initObj.conversation_id : null;
        if (cid) conversationId = cid;
        const rawTools = Array.isArray(initObj?.tools) ? initObj.tools : Array.isArray(ev.tools) ? ev.tools : null;
        if (rawTools) tools = rawTools.filter((t): t is string => typeof t === 'string');
      }
    };

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdoutBuf += chunk;
      let idx: number;
      while ((idx = stdoutBuf.indexOf('\n')) >= 0) {
        onStdoutLine(stdoutBuf.slice(0, idx));
        stdoutBuf = stdoutBuf.slice(idx + 1);
      }
    });

    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      stderrBuf += chunk;
      let idx: number;
      while ((idx = stderrBuf.indexOf('\n')) >= 0) {
        checkAuthLine(stderrBuf.slice(0, idx));
        stderrBuf = stderrBuf.slice(idx + 1);
      }
      if (!settled && /Authentication required/i.test(stderrBuf)) {
        abort(new CacheError('Antigravity CLI not logged in; nothing written'));
      }
    });

    child.on('error', (e: NodeJS.ErrnoException) => {
      abort(new CacheError(e.code === 'ENOENT' ? 'Antigravity CLI not found; nothing written' : `discovery failed: ${e.message}; nothing written`));
    });

    child.on('close', (code) => {
      if (settled) return;
      onStdoutLine(stdoutBuf);
      checkAuthLine(stderrBuf);
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      killProcessGroup(child);
      if (conversationId) cleanupProbeConversation(conversationId, preExistingIds);
      if (code !== 0) {
        const msg = (stderrBuf.trim() || stdoutBuf.trim()).split('\n').slice(-1)[0];
        reject(new CacheError(`discovery failed: ${shown}: ${msg || `exit ${code}`}; nothing written`));
        return;
      }
      if (!tools) {
        reject(new CacheError(`discovery: Antigravity ${version} stream-json output had no init tools; nothing written`));
        return;
      }
      resolve(tools);
    });
  });
}

// ---------------------------------------------------------------------------------------------
// Local file readers

interface FileRead {
  file: string;
  raw: string | null;
  json: Json | null;
  error?: string;
}

function readJsonFile(file: string): FileRead {
  const raw = readRaw(file);
  try {
    return { file, raw, json: parseSettings(raw) };
  } catch (e) {
    return { file, raw, json: null, error: (e as Error).message };
  }
}

function mcpServersOf(json: Json | null): Record<string, Json> {
  const m = json?.mcpServers;
  if (!m || typeof m !== 'object' || Array.isArray(m)) return {};
  const out: Record<string, Json> = {};
  for (const [k, v] of Object.entries(m as Record<string, unknown>)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) out[k] = v as Json;
  }
  return out;
}

function pluginsConfigOf(json: Json | null): Record<string, Json> {
  const p = json?.plugins;
  if (!p || typeof p !== 'object' || Array.isArray(p)) return {};
  const out: Record<string, Json> = {};
  for (const [k, v] of Object.entries(p as Record<string, unknown>)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) out[k] = v as Json;
  }
  return out;
}

function listSubdirs(dir: string): string[] {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();
  } catch {
    return [];
  }
}

/** Extract frontmatter `description` from SKILL.md (single-line, quoted, or block scalar). */
export function parseSkillDescription(content: string): string | null {
  const lines = content.split(/\r?\n/);
  if (lines[0]?.trim() !== '---') return null;
  let end = -1;
  for (let i = 1; i < lines.length; i++) {
    if (lines[i].trim() === '---') {
      end = i;
      break;
    }
  }
  if (end < 0) return null;
  const fm = lines.slice(1, end);
  for (let i = 0; i < fm.length; i++) {
    const m = fm[i].match(/^description\s*:\s*(.*)$/);
    if (!m) continue;
    const rest = m[1].trim();
    if (rest === '|' || rest === '|-' || rest === '>' || rest === '>-') {
      const block: string[] = [];
      for (let j = i + 1; j < fm.length; j++) {
        if (/^[ \t]+/.test(fm[j])) block.push(fm[j].trim());
        else if (fm[j].trim() === '') block.push('');
        else break;
      }
      const joined = block.join(' ').trim();
      return joined || null;
    }
    if ((rest.startsWith('"') && rest.endsWith('"')) || (rest.startsWith("'") && rest.endsWith("'"))) {
      const unquoted = rest.slice(1, -1).trim();
      return unquoted || null;
    }
    return rest || null;
  }
  return null;
}

function estimateSkillTokens(skillDir: string): { tokens: number | null; tokensSource: 'estimated' | 'unknown' } {
  const raw = readRaw(path.join(skillDir, 'SKILL.md'));
  if (!raw) return { tokens: null, tokensSource: 'unknown' };
  const desc = parseSkillDescription(raw);
  if (!desc) return { tokens: null, tokensSource: 'unknown' };
  return { tokens: Math.ceil(desc.length / 4), tokensSource: 'estimated' };
}

function isEagerTool(serverEntry: Json, toolName: string): boolean {
  const tools = serverEntry.tools as Record<string, unknown> | undefined;
  if (!tools || typeof tools !== 'object' || Array.isArray(tools)) return false;
  const t = tools[toolName] as Record<string, unknown> | undefined;
  return Boolean(t && typeof t === 'object' && t.eager === true);
}

interface CachedSchemas {
  cacheDir: string;
  instructionsTokens: number;
  tools: Array<{ name: string; tokens: number; deferredTokens?: number }>;
  totalTokens: number;
  totalDeferred: number;
}

function readCachedSchemas(serverName: string, serverEntry: Json): CachedSchemas | null {
  if (!isSafeName(serverName)) return null;
  const cliCache = path.join(cliAppDir(), 'mcp', serverName);
  const appCache = path.join(desktopAppDir(), 'mcp', serverName);
  const cacheDir = fs.existsSync(cliCache) && fs.statSync(cliCache).isDirectory()
    ? cliCache
    : fs.existsSync(appCache) && fs.statSync(appCache).isDirectory()
      ? appCache
      : null;
  if (!cacheDir) return null;

  let instructionsTokens = 0;
  const instr = readRaw(path.join(cacheDir, 'instructions.md'));
  if (instr !== null) instructionsTokens = Math.ceil(instr.length / 4);

  let files: string[] = [];
  try {
    files = fs
      .readdirSync(cacheDir)
      .filter((f) => f.endsWith('.json'))
      .sort();
  } catch {
    files = [];
  }
  if (instr === null && !files.length) return null;

  const tools: CachedSchemas['tools'] = [];
  let totalTokens = instructionsTokens;
  let totalDeferred = 0;
  for (const file of files) {
    const raw = readRaw(path.join(cacheDir, file));
    if (raw === null) continue;
    const toolName = file.slice(0, -5);
    const schemaTokens = Math.ceil(raw.length / 4);
    if (isEagerTool(serverEntry, toolName)) {
      tools.push({ name: toolName, tokens: schemaTokens });
      totalTokens += schemaTokens;
    } else {
      const nameLineTokens = Math.ceil((serverName.length + toolName.length) / 4);
      tools.push({ name: toolName, tokens: nameLineTokens, deferredTokens: schemaTokens });
      totalTokens += nameLineTokens;
      totalDeferred += schemaTokens;
    }
  }
  return { cacheDir, instructionsTokens, tools, totalTokens, totalDeferred };
}

// ---------------------------------------------------------------------------------------------
// Adapter

export class AgyContextAdapter implements Adapter {
  readonly engine = 'agy';
  readonly capabilities = AGY_CAPABILITIES;

  private lastUserMcp: FileRead | null = null;
  private lastProjectMcp: FileRead | null = null;
  private lastUserConfig: FileRead | null = null;
  private lastMcpList: Map<string, 'enabled' | 'disabled'> = new Map();
  private lastPluginList: RawPluginEntry[] = [];
  private pluginDirById: Map<string, string> = new Map();

  constructor(private readonly catalog: Catalog = AGY_CATALOG) {}

  private checkScope(scope: Scope): void {
    if (!this.capabilities.scopes.includes(scope)) {
      throw new CacheError(`context: ${scope} scope is not supported for Antigravity (supported: ${this.capabilities.scopes.join(', ')})`);
    }
  }

  private readConfigs(project: string): { userMcp: FileRead; projectMcp: FileRead; userConfig: FileRead } {
    this.lastUserMcp = readJsonFile(userMcpFile());
    this.lastProjectMcp = readJsonFile(projectMcpFile(project));
    this.lastUserConfig = readJsonFile(userConfigFile());
    return { userMcp: this.lastUserMcp, projectMcp: this.lastProjectMcp, userConfig: this.lastUserConfig };
  }

  async discover(project: string, scope: Scope, opts?: DiscoverOptions): Promise<Discovery> {
    this.checkScope(scope);
    const ms = resolveTimeoutMs(opts?.timeoutSec);
    const version = await readAgyVersion(project, ms);
    const { userMcp, projectMcp, userConfig } = this.readConfigs(project);

    const invalidFiles: Record<string, string> = {};
    for (const r of [userMcp, projectMcp, userConfig]) {
      if (r.error && r.raw !== null) invalidFiles[r.file] = r.error;
    }

    // Cross-check with `agy mcp list` when user mcp_config.json is valid (or absent).
    this.lastMcpList = new Map();
    if (!userMcp.error) {
      const mcpRes = await runAgyCmd(['mcp', 'list'], project, ms);
      if (mcpRes.code !== 0) {
        const msg = (mcpRes.stderr.trim() || mcpRes.stdout.trim()).split('\n').slice(-1)[0];
        throw new CacheError(`discovery failed: agy mcp list: ${msg || `exit ${mcpRes.code}`}; nothing written`);
      }
      this.lastMcpList = parseMcpList(mcpRes.stdout, version);
    }

    // Read installed user plugins via `agy plugin list --json`; plugins stay read-only if config.json is invalid.
    this.lastPluginList = [];
    {
      const plugRes = await runAgyCmd(['plugin', 'list', '--json'], project, ms);
      if (plugRes.code !== 0) {
        const msg = (plugRes.stderr.trim() || plugRes.stdout.trim()).split('\n').slice(-1)[0];
        throw new CacheError(`discovery failed: agy plugin list --json: ${msg || `exit ${plugRes.code}`}; nothing written`);
      }
      this.lastPluginList = parsePluginList(plugRes.stdout, version);
    }

    // Optional live built-in tool probe (opt-in only via --live-tools).
    let liveTools: string[] | null = null;
    if (opts?.liveTools) {
      liveTools = await runLiveToolsProbe(project, ms, version);
    }

    const live: LiveItem[] = [];

    // 1. Live built-in CLI tools (when --live-tools ran).
    if (liveTools) {
      for (const toolName of liveTools) {
        live.push({
          kind: 'builtin-tool',
          id: `tool:${toolName}`,
          name: toolName,
          surface: 'cli',
          state: 'on',
          stateSource: ['agy stream-json init'],
          tokens: null,
          tokensSource: 'unknown',
          switchable: 'built into the engine',
        });
      }
    }

    // 2. MCP servers from both user and project config files (FR-02.4, FR-02.5).
    const userServers = mcpServersOf(userMcp.json);
    const projectServers = mcpServersOf(projectMcp.json);
    const allServerNames = [...new Set([...Object.keys(userServers), ...Object.keys(projectServers)])].sort();

    for (const name of allServerNames) {
      const inUser = Object.prototype.hasOwnProperty.call(userServers, name);
      const inProject = Object.prototype.hasOwnProperty.call(projectServers, name);
      const duplicate = inUser && inProject;
      const definingScope: Scope = inUser ? 'user' : 'project';
      const definingFile = inUser ? userMcp.file : projectMcp.file;
      const entry = inUser ? userServers[name] : projectServers[name];

      let state: State;
      let stateSource: string[];
      let switchable: Item['switchable'];
      let note: string | undefined;

      if (duplicate) {
        const uOff = userServers[name].disabled === true;
        const pOff = projectServers[name].disabled === true;
        state = uOff === pOff ? (uOff ? 'off' : 'on') : 'unknown';
        stateSource = [userMcp.file, projectMcp.file];
        switchable = 'no verified switch';
        note = `defined in both ${tilde(userMcp.file)} and ${tilde(projectMcp.file)}`;
      } else {
        state = entry.disabled === true ? 'off' : 'on';
        stateSource = [definingFile];
        if (scope === definingScope) {
          switchable = true;
        } else {
          switchable = 'no verified switch';
          note = `defined in ${tilde(definingFile)}; use --scope ${definingScope} to switch`;
        }
      }

      const cached = readCachedSchemas(name, entry);
      if (cached) stateSource = [...stateSource, cached.cacheDir];

      live.push({
        kind: 'mcp-server',
        id: `mcp:${name}`,
        name,
        surface: 'both',
        state,
        stateSource,
        tokens: cached ? cached.totalTokens : null,
        tokensSource: cached ? 'estimated' : 'unknown',
        deferredTokens: cached && cached.totalDeferred > 0 ? cached.totalDeferred : undefined,
        switchable,
        note,
      });

      if (cached) {
        for (const t of cached.tools) {
          live.push({
            kind: 'mcp-tool',
            id: `mcp-tool:${name}:${t.name}`,
            name: t.name,
            group: name,
            surface: 'both',
            state,
            stateSource: [cached.cacheDir],
            tokens: t.tokens,
            tokensSource: 'estimated',
            deferredTokens: t.deferredTokens,
            switchable: 'no verified switch',
          });
        }
      }
    }

    // 3. Installed user plugins + plugin-bundled skills and MCP servers (FR-02.6).
    this.pluginDirById.clear();
    const cfgPlugins = pluginsConfigOf(userConfig.json);
    for (const p of this.lastPluginList) {
      const dirName = p.path ? path.basename(p.path) : p.name;
      const id = `plugin:${dirName}`;
      this.pluginDirById.set(id, dirName);
      const cfgEntry = cfgPlugins[dirName];
      const cfgEnabled = typeof cfgEntry?.enabled === 'boolean' ? (cfgEntry.enabled as boolean) : undefined;
      const isEnabled = cfgEnabled !== undefined ? cfgEnabled : p.enabled;
      const pluginState: State = isEnabled ? 'on' : 'off';
      const switchable: Item['switchable'] = scope === 'user' && !userConfig.error ? true : 'no verified switch';
      const note =
        scope === 'project'
          ? `defined in ${tilde(userConfig.file)}; use --scope user to switch`
          : userConfig.error
            ? `${tilde(userConfig.file)} is not valid (${userConfig.error}); read-only`
            : undefined;

      live.push({
        kind: 'plugin',
        id,
        name: p.name,
        surface: 'both',
        state: pluginState,
        stateSource: cfgEnabled !== undefined ? [userConfig.file] : ['agy plugin list --json'],
        tokens: null,
        tokensSource: 'unknown',
        switchable,
        note,
      });

      for (const skillName of p.skills ?? []) {
        const est = p.path ? estimateSkillTokens(path.join(p.path, 'skills', skillName)) : { tokens: null, tokensSource: 'unknown' as const };
        live.push({
          kind: 'skill',
          id: `plugin-skill:${dirName}:${skillName}`,
          name: skillName,
          group: p.name,
          surface: 'both',
          state: pluginState,
          stateSource: ['agy plugin list --json'],
          tokens: est.tokens,
          tokensSource: est.tokensSource,
          switchable: 'no verified switch',
        });
      }

      for (const srvName of p.mcpServers ?? []) {
        live.push({
          kind: 'mcp-server',
          id: `plugin-mcp:${dirName}:${srvName}`,
          name: srvName,
          group: p.name,
          surface: 'both',
          state: pluginState,
          stateSource: ['agy plugin list --json'],
          tokens: null,
          tokensSource: 'unknown',
          switchable: 'no verified switch',
        });
      }
    }

    // 4. Built-in plugins from ~/.gemini/antigravity-cli/builtin/plugins/ (FR-02.6).
    const builtinPluginsRoot = path.join(cliAppDir(), 'builtin', 'plugins');
    for (const dirName of listSubdirs(builtinPluginsRoot)) {
      const id = `plugin:${dirName}`;
      if (live.some((i) => i.id === id)) continue;
      live.push({
        kind: 'plugin',
        id,
        name: dirName,
        surface: 'both',
        state: 'on',
        stateSource: [path.join(builtinPluginsRoot, dirName)],
        tokens: null,
        tokensSource: 'unknown',
        switchable: 'no verified switch',
      });
    }

    // 5. Built-in, user, and workspace skills (FR-02.8).
    const skillRoots: Array<{ tag: string; dir: string }> = [
      { tag: 'builtin', dir: path.join(cliAppDir(), 'builtin', 'skills') },
      { tag: 'user', dir: path.join(geminiDir(), 'config', 'skills') },
      { tag: 'workspace', dir: path.join(project, '.agents', 'skills') },
    ];
    for (const root of skillRoots) {
      for (const dirName of listSubdirs(root.dir)) {
        const fullDir = path.join(root.dir, dirName);
        const est = estimateSkillTokens(fullDir);
        live.push({
          kind: 'skill',
          id: `skill:${root.tag}:${dirName}`,
          name: dirName,
          surface: 'both',
          state: 'on',
          stateSource: [fullDir],
          tokens: est.tokens,
          tokensSource: est.tokensSource,
          switchable: 'no verified switch',
        });
      }
    }

    // 6. Global instruction file ~/.gemini/GEMINI.md (FR-02.7).
    const geminiMdPath = globalGeminiMd();
    const geminiMdRaw = readRaw(geminiMdPath);
    if (geminiMdRaw !== null) {
      live.push({
        kind: 'memory-file',
        id: 'memory:GEMINI.md',
        name: '~/.gemini/GEMINI.md',
        surface: 'both',
        state: 'on',
        stateSource: [geminiMdPath],
        tokens: Math.ceil(geminiMdRaw.length / 4),
        tokensSource: 'estimated',
        switchable: 'shown for its size only',
        summary: 'Global instruction file loaded into every Antigravity session.',
      });
    }

    const items = [
      ...settingItems(this.engine, this.catalog, () => ({ state: 'off', source: ['default'] })),
      ...mergeItems({
        engine: this.engine,
        engineVersion: version,
        catalog: this.catalog,
        live,
        off: new Map(),
        managed: new Set(),
        switchableFor: (_id: string, kind: Kind) =>
          kind === 'builtin-tool' ? 'built into the engine' : kind === 'memory-file' ? 'shown for its size only' : 'no verified switch',
        kindOf: () => 'builtin-tool',
        liveProbeRan: Boolean(opts?.liveTools),
      }),
    ];

    // Base total: sum of estimated base tokens for active non-desktop items (excluding mcp-tool, already in mcp-server).
    let total = 0;
    for (const it of items) {
      if (it.state !== 'on' || it.surface === 'desktop' || it.kind === 'mcp-tool' || it.tokens === null) continue;
      total += it.tokens;
    }

    return {
      engine: this.engine,
      engineVersion: version,
      baseTotal: total,
      baseTotalEstimated: true,
      groupTotals: {},
      totalNote: AGY_OMITTED_NOTE,
      items,
      at: new Date().toISOString(),
      invalidFiles,
    };
  }

  plan(changes: Change[], scope: Scope, project: string): Plan {
    this.checkScope(scope);
    if (!this.lastUserMcp || !this.lastProjectMcp || !this.lastUserConfig) this.readConfigs(project);

    const refusals: string[] = [];
    const steps: Step[] = [];

    const mcpTarget = scope === 'user' ? this.lastUserMcp! : this.lastProjectMcp!;
    const pluginTarget = this.lastUserConfig!;

    const mcpChanges: Change[] = [];
    const pluginChanges: Change[] = [];

    for (const c of changes) {
      if (c.item.kind === 'mcp-server' && mcpTarget.error && mcpTarget.raw !== null) {
        refusals.push(`${mcpTarget.file} is not valid (${mcpTarget.error}); it is read-only`);
        continue;
      }
      if (c.item.kind === 'plugin' && scope === 'user' && pluginTarget.error && pluginTarget.raw !== null) {
        refusals.push(`${pluginTarget.file} is not valid (${pluginTarget.error}); it is read-only`);
        continue;
      }
      if (c.item.switchable !== true) {
        refusals.push(`${c.item.name} is not switchable: ${c.item.switchable}`);
        continue;
      }
      if (c.item.kind === 'mcp-server') mcpChanges.push(c);
      else if (c.item.kind === 'plugin') {
        if (scope !== 'user') refusals.push(`${c.item.name} is not switchable in ${scope} scope`);
        else pluginChanges.push(c);
      } else {
        refusals.push(`${c.item.name} is not switchable: ${c.item.switchable}`);
      }
    }

    if (mcpChanges.length) {
      if (mcpTarget.error && mcpTarget.raw !== null) {
        refusals.push(`${mcpTarget.file} is not valid (${mcpTarget.error}); it is read-only`);
      } else if (mcpTarget.raw === null) {
        refusals.push(`${mcpTarget.file} does not exist; never creating a missing MCP config file`);
      } else {
        const json: Json = structuredClone(mcpTarget.json ?? {});
        const servers = (json.mcpServers ?? {}) as Record<string, Json>;
        let changed = false;
        for (const c of mcpChanges) {
          const entry = servers[c.item.name];
          if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
            refusals.push(`${c.item.name} is not defined in ${mcpTarget.file}`);
            continue;
          }
          if (c.to === 'off') {
            entry.disabled = true;
            changed = true;
          } else {
            delete entry.disabled;
            changed = true;
          }
        }
        if (changed && !refusals.length) {
          const after = serialize(json, mcpTarget.raw);
          if (after !== mcpTarget.raw) steps.push(fileEdit(mcpTarget.file, mcpTarget.raw, after));
        }
      }
    }

    if (pluginChanges.length) {
      if (pluginTarget.error && pluginTarget.raw !== null) {
        refusals.push(`${pluginTarget.file} is not valid (${pluginTarget.error}); it is read-only`);
      } else {
        const json: Json = structuredClone(pluginTarget.json ?? {});
        const pluginsObj: Json =
          json.plugins && typeof json.plugins === 'object' && !Array.isArray(json.plugins) ? (json.plugins as Json) : {};
        json.plugins = pluginsObj;
        for (const c of pluginChanges) {
          const dirName = this.pluginDirById.get(c.item.id) ?? c.item.id.replace(/^plugin:/, '');
          const entry: Json =
            pluginsObj[dirName] && typeof pluginsObj[dirName] === 'object' && !Array.isArray(pluginsObj[dirName])
              ? (pluginsObj[dirName] as Json)
              : {};
          entry.enabled = c.to === 'on';
          pluginsObj[dirName] = entry;
        }
        if (!refusals.length) {
          const after = serialize(json, pluginTarget.raw);
          if (after !== pluginTarget.raw) steps.push(fileEdit(pluginTarget.file, pluginTarget.raw, after));
        }
      }
    }

    return { scope, steps, notes: cacheNotes(this.capabilities), refusals };
  }

  apply(plan: Plan): void {
    applyPlan(plan);
  }

  async verify(changes: Change[], before: Discovery, project: string, scope: Scope, opts?: Pick<DiscoverOptions, 'timeoutSec'>): Promise<VerifyReport> {
    const after = await this.discover(project, scope, { liveTools: false, timeoutSec: opts?.timeoutSec });
    const userServers = mcpServersOf(this.lastUserMcp?.json ?? null);
    const projectServers = mcpServersOf(this.lastProjectMcp?.json ?? null);
    const cfgPlugins = pluginsConfigOf(this.lastUserConfig?.json ?? null);

    const rows: VerifyRow[] = changes.map((c) => {
      if (c.item.kind === 'mcp-server') {
        const servers = scope === 'user' ? userServers : projectServers;
        const entry = servers[c.item.name];
        const fileState: State = entry ? (entry.disabled === true ? 'off' : 'on') : 'off';
        if (fileState !== c.to) return { item: c.item, to: c.to, result: 'not changed' };
        if (scope === 'user') {
          const cliStatus = this.lastMcpList.get(c.item.name);
          const cliState: State | undefined = cliStatus === 'enabled' ? 'on' : cliStatus === 'disabled' ? 'off' : undefined;
          if (cliState !== undefined && cliState !== c.to) return { item: c.item, to: c.to, result: 'written, not confirmed' };
        }
        return { item: c.item, to: c.to, result: c.to === 'off' ? 'now off' : 'now on' };
      }

      if (c.item.kind === 'plugin') {
        const dirName = this.pluginDirById.get(c.item.id) ?? c.item.id.replace(/^plugin:/, '');
        const cfgEntry = cfgPlugins[dirName];
        const fileState: State | undefined = typeof cfgEntry?.enabled === 'boolean' ? (cfgEntry.enabled ? 'on' : 'off') : undefined;
        if (fileState !== c.to) return { item: c.item, to: c.to, result: 'not changed' };
        const cliEntry = this.lastPluginList.find((p) => (p.path ? path.basename(p.path) : p.name) === dirName || p.name === c.item.name);
        const cliState: State | undefined = cliEntry ? (cliEntry.enabled ? 'on' : 'off') : undefined;
        if (cliState !== undefined && cliState !== c.to) return { item: c.item, to: c.to, result: 'written, not confirmed' };
        return { item: c.item, to: c.to, result: c.to === 'off' ? 'now off' : 'now on' };
      }

      const now = after.items.find((i) => i.kind === c.item.kind && i.id === c.item.id);
      const ok = now?.state === c.to;
      return { item: c.item, to: c.to, result: ok ? (c.to === 'off' ? 'now off' : 'now on') : 'not changed' };
    });

    return { rows, totalBefore: before.baseTotal, totalAfter: after.baseTotal, note: AGY_NEXT_SESSIONS_NOTE };
  }
}
