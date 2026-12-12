/**
 * Claude Code context adapter (feature 03): zero-cost discovery through `/context`, the catalog,
 * deny-rule and plugin switches across the settings scopes, and built-in tool sizes by difference.
 */
import * as fs from 'node:fs';
import { binCommand } from '../bin.js';
import * as os from 'node:os';
import * as path from 'node:path';
import { spawn } from 'node:child_process';
import { cacheHome } from '../config.js';
import { CacheError } from '../core.js';
import catalogJson from '../catalog/claude.json' with { type: 'json' };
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
  NEXT_SESSIONS_NOTE,
  Plan,
  Scope,
  State,
  Step,
  VerifyReport,
  cacheNotes,
  mergeItems,
  settingItems,
} from '../context/model.js';
import { Json, applyPlan, fileEdit, parseSettings, readRaw, serialize } from '../context/writes.js';
import { claudeBin } from './claude.js';

export const CLAUDE_CATALOG = catalogJson as Catalog;

export const CLAUDE_CAPABILITIES: Capabilities = {
  sharedCache: true,
  warmBases: true,
  scopes: ['user', 'project', 'local'],
  surfaceLabels: { cli: '(CLI only)', desktop: '(desktop only)' },
  canMeasure: true,
  liveProbe: false,
};

const SCOPE_ORDER: Scope[] = ['local', 'project', 'user']; // highest precedence first

/** Measured headless defaults for Claude Code fork mode (feature 05 FR-08.2, R-04). */
const FORK_MODE_HEADLESS_DEFAULTS: Record<string, 'on' | 'off'> = {
  '2.1.345': 'on',
};

function envObject(j: Json | null): Record<string, unknown> {
  const e = j?.env;
  return e && typeof e === 'object' && !Array.isArray(e) ? (e as Record<string, unknown>) : {};
}

function isForkDisabledValue(v: unknown): boolean {
  const s = String(v).trim().toLowerCase();
  return s === '0' || s === 'false';
}

function claudeConfigDir(): string {
  return process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
}

export function managedSettingsPath(): string {
  if (process.env.FABER_CACHE_CLAUDE_MANAGED) return process.env.FABER_CACHE_CLAUDE_MANAGED;
  if (process.platform === 'darwin') return '/Library/Application Support/ClaudeCode/managed-settings.json';
  if (process.platform === 'win32') return 'C:\\ProgramData\\ClaudeCode\\managed-settings.json';
  return '/etc/claude-code/managed-settings.json';
}

export function scopeFile(scope: Scope, project: string): string {
  if (scope === 'user') return path.join(claudeConfigDir(), 'settings.json');
  return path.join(project, '.claude', scope === 'project' ? 'settings.json' : 'settings.local.json');
}

function discoveryTimeoutMs(): number {
  const s = Number(process.env.FABER_CACHE_CONTEXT_TIMEOUT_SEC);
  return (Number.isFinite(s) && s > 0 ? s : 60) * 1000;
}

/** A settings key name as a deny rule: `mcp__<server>` with the engine's own normalization. */
export function mcpKey(server: string): string {
  return server.replace(/[^A-Za-z0-9_-]/g, '_');
}

export function kindOfRule(id: string): Kind {
  if (id.startsWith('mcp__')) return id.slice(5).includes('__') ? 'mcp-tool' : 'mcp-server';
  if (id.includes('@')) return 'plugin';
  return 'builtin-tool';
}

function switchableFor(_id: string, kind: Kind): Item['switchable'] {
  if (kind === 'skill') return 'no verified switch';
  if (kind === 'agent' || kind === 'memory-file') return 'shown for its size only';
  return true;
}

function tilde(p: string): string {
  const home = os.homedir();
  return p.startsWith(home + path.sep) ? `~${p.slice(home.length)}` : p;
}

// ---------------------------------------------------------------------------------------------
// Raw discovery

interface RawInit {
  claude_code_version?: string;
  tools?: string[];
  mcp_servers?: Array<{ name: string; status: string; source?: string }>;
  plugins?: Array<{ name: string; path: string; source: string; version?: string }>;
}
interface RawUsage {
  total_tokens?: number;
  categories?: Array<{ name: string; tokens: number; kind: string }>;
  mcp_tools?: Array<{ name: string; server_name: string; tokens: number }>;
  skills?: Array<{ name: string; source: string; plugin_name?: string; tokens: number }>;
  memory_files?: Array<{ path: string; type: string; tokens: number }>;
  agents?: Array<{ agent_type: string; source: string; tokens: number }>;
}
export interface RawDiscovery {
  init: RawInit;
  usage: RawUsage;
}

export function discoveryArgs(extra: string[] = []): string[] {
  return ['-p', '/context', '--output-format', 'stream-json', '--verbose', ...extra];
}

/** FR-01.4: discovery must never cost; FR-01.1: run with a time-out. */
export function parseDiscovery(stdout: string): RawDiscovery {
  let init: RawInit | undefined;
  let usage: RawUsage | undefined;
  let result: { total_cost_usd?: number; usage?: Record<string, unknown> } | undefined;
  for (const line of stdout.split('\n')) {
    if (!line.trim()) continue;
    let m: Record<string, unknown>;
    try {
      m = JSON.parse(line) as Record<string, unknown>;
    } catch {
      continue;
    }
    if (m.type === 'system' && m.subtype === 'init') init = m as RawInit;
    if (m.context_usage) usage = m.context_usage as RawUsage;
    if (m.type === 'result') result = m as typeof result;
  }
  const version = init?.claude_code_version ?? 'unknown version';
  if (!init) throw new CacheError(`discovery: Claude Code ${version} output has no init message; the output format changed, nothing written`);
  if (!usage) throw new CacheError(`discovery: Claude Code ${version} output has no context_usage; the output format changed, nothing written`);
  if (!usage.categories) throw new CacheError(`discovery: Claude Code ${version} context_usage has no categories; the output format changed, nothing written`);
  if (result) {
    const u = result.usage ?? {};
    const tokens = ['input_tokens', 'output_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens'].map((k) => Number(u[k] ?? 0));
    if ((result.total_cost_usd ?? 0) !== 0 || tokens.some((t) => t !== 0)) {
      throw new CacheError(`discovery cost something on Claude Code ${version} (cost ${result.total_cost_usd ?? 0}); the adapter is wrong for this version, stopped`);
    }
  }
  return { init, usage };
}

export function runDiscovery(project: string, extra: string[] = [], timeoutSec?: number): Promise<RawDiscovery> {
  const args = discoveryArgs(extra);
  const shown = `claude ${args.join(' ')}`;
  return new Promise((resolve, reject) => {
    const child = spawn(...binCommand(claudeBin(), args), { cwd: project, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const ms = timeoutSec !== undefined ? timeoutSec * 1000 : discoveryTimeoutMs();
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new CacheError(`discovery timed out after ${ms / 1000} s: ${shown}; nothing written`));
    }, ms);
    child.stdout.on('data', (d: Buffer) => (out += d.toString()));
    child.stderr.on('data', (d: Buffer) => (err += d.toString()));
    child.on('error', (e: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      reject(new CacheError(e.code === 'ENOENT' ? 'Claude Code CLI not found; nothing written' : `discovery failed: ${e.message}`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        const msg = (err.trim() || out.trim()).split('\n').slice(-1)[0];
        reject(new CacheError(`discovery failed: ${msg || `exit ${code}`}; nothing written`));
        return;
      }
      try {
        resolve(parseDiscovery(out));
      } catch (e) {
        reject(e);
      }
    });
  });
}

function category(raw: RawDiscovery, name: string): number | undefined {
  return raw.usage.categories?.find((c) => c.name === name)?.tokens;
}

/** The base total: the `used` categories other than the `/context` call's own messages (research §5.4). */
export function baseTotal(raw: RawDiscovery): number {
  return (raw.usage.categories ?? []).filter((c) => c.kind === 'used' && c.name !== 'Messages').reduce((n, c) => n + c.tokens, 0);
}

// ---------------------------------------------------------------------------------------------
// Settings files

interface ScopeRead {
  scope: Scope | 'managed';
  file: string;
  raw: string | null;
  json: Json | null;
  error?: string;
}

function readScope(scope: Scope | 'managed', file: string): ScopeRead {
  const raw = readRaw(file);
  try {
    return { scope, file, raw, json: parseSettings(raw) };
  } catch (e) {
    return { scope, file, raw, json: null, error: (e as Error).message };
  }
}

function denyList(j: Json | null): string[] {
  const p = j?.permissions as { deny?: unknown } | undefined;
  return Array.isArray(p?.deny) ? (p!.deny as unknown[]).filter((x): x is string => typeof x === 'string') : [];
}

/** A deny entry that removes a whole tool: a bare name, no `Tool(pattern)` rule. */
function bareRule(r: string): boolean {
  return /^[A-Za-z0-9_.:@-]+$/.test(r);
}

function plugins(j: Json | null): Record<string, unknown> {
  const p = j?.enabledPlugins;
  return p && typeof p === 'object' && !Array.isArray(p) ? (p as Record<string, unknown>) : {};
}

// ---------------------------------------------------------------------------------------------
// Sizes by difference (FR-06)

interface SizeStore {
  version: string;
  tools: Record<string, { tokens: number; deferred: number }>;
}

function sizesFile(): string {
  return path.join(cacheHome(), 'context', 'claude-sizes.json');
}

export function loadSizes(version: string): SizeStore {
  try {
    const s = JSON.parse(fs.readFileSync(sizesFile(), 'utf8')) as SizeStore;
    if (s.version === version) return s;
  } catch {
    // none yet
  }
  return { version, tools: {} };
}

function saveSizes(s: SizeStore): void {
  fs.mkdirSync(path.dirname(sizesFile()), { recursive: true });
  fs.writeFileSync(sizesFile(), JSON.stringify(s, null, 2) + '\n');
}

// ---------------------------------------------------------------------------------------------

export class ClaudeContextAdapter implements Adapter {
  readonly engine = 'claude';
  readonly capabilities = CLAUDE_CAPABILITIES;
  private reads: ScopeRead[] = [];

  constructor(private readonly catalog: Catalog = CLAUDE_CATALOG) {}

  private readAll(project: string): ScopeRead[] {
    this.reads = [
      ...SCOPE_ORDER.map((s) => readScope(s, scopeFile(s, project))),
      readScope('managed', managedSettingsPath()),
    ];
    return this.reads;
  }

  private read(scope: Scope | 'managed'): ScopeRead {
    return this.reads.find((r) => r.scope === scope)!;
  }

  async discover(project: string, scope: Scope, opts?: DiscoverOptions): Promise<Discovery> {
    this.checkScope(scope);
    const raw = await runDiscovery(project, [], opts?.timeoutSec);
    return this.build(project, raw);
  }

  checkScope(scope: Scope): void {
    if (!this.capabilities.scopes.includes(scope)) throw new CacheError(`context: claude supports the ${this.capabilities.scopes.join(', ')} scopes`);
  }

  /** Turn a raw discovery and the settings files into the merged item list. */
  build(project: string, raw: RawDiscovery): Discovery {
    const reads = this.readAll(project);
    const version = raw.init.claude_code_version ?? 'unknown';
    const invalidFiles: Record<string, string> = {};
    for (const r of reads) if (r.error && r.raw !== null) invalidFiles[r.file] = r.error;

    // Switched off: every bare deny rule in every scope applies together (FR-04.2).
    const off = new Map<string, string[]>();
    const managed = new Set<string>();
    for (const r of reads) {
      for (const rule of denyList(r.json).filter(bareRule)) {
        off.set(rule, [...(off.get(rule) ?? []), r.file]);
        if (r.scope === 'managed') managed.add(rule);
      }
    }
    // Plugins: the highest scope that sets a plugin decides (FR-04.4).
    const pluginDecider = new Map<string, { value: boolean; file: string }>();
    for (const r of [this.read('managed'), ...SCOPE_ORDER.map((s) => this.read(s))]) {
      for (const [k, v] of Object.entries(plugins(r.json))) {
        if (!pluginDecider.has(k)) pluginDecider.set(k, { value: v !== false, file: r.file });
        if (r.scope === 'managed') managed.add(k);
      }
    }
    for (const [k, d] of pluginDecider) if (!d.value) off.set(k, [d.file]);

    const sizes = loadSizes(version);
    const live: LiveItem[] = [];
    const skillsByPlugin = new Map<string, number>();
    for (const s of raw.usage.skills ?? []) if (s.plugin_name) skillsByPlugin.set(s.plugin_name, (skillsByPlugin.get(s.plugin_name) ?? 0) + s.tokens);

    for (const t of (raw.init.tools ?? []).filter((t) => !t.startsWith('mcp__'))) {
      const m = sizes.tools[t];
      live.push({
        kind: 'builtin-tool',
        id: t,
        name: t,
        state: 'on',
        stateSource: ['default'],
        tokens: m ? m.tokens : null,
        tokensSource: m ? 'measured-diff' : 'unknown',
        tokensVersion: m ? version : undefined,
        deferredTokens: m?.deferred || undefined,
      });
    }
    const toolsByServer = new Map<string, Array<{ name: string; tokens: number }>>();
    for (const t of raw.usage.mcp_tools ?? []) toolsByServer.set(t.server_name, [...(toolsByServer.get(t.server_name) ?? []), t]);
    let connecting = false;
    for (const s of raw.init.mcp_servers ?? []) {
      const key = mcpKey(s.name);
      const id = `mcp__${key}`;
      const tools = toolsByServer.get(key) ?? [];
      const isOn = !off.has(id);
      const pending = s.status !== 'connected';
      if (pending && isOn) connecting = true;
      live.push({
        kind: 'mcp-server',
        id,
        name: key,
        state: isOn ? 'on' : 'off',
        stateSource: isOn ? ['default'] : off.get(id)!,
        tokens: isOn && tools.length ? tools.reduce((n, t) => n + t.tokens, 0) : isOn && !pending ? 0 : null,
        tokensSource: isOn && !pending ? 'measured-live' : 'unknown',
        summary: s.source ? `MCP server (${s.source})` : '',
        note: pending && isOn ? s.status : undefined,
      });
      for (const t of tools) {
        live.push({ kind: 'mcp-tool', id: t.name, name: t.name.slice(id.length + 2) || t.name, state: 'on', stateSource: ['default'], tokens: t.tokens, tokensSource: 'measured-live', group: key });
      }
    }
    for (const p of raw.init.plugins ?? []) {
      const t = skillsByPlugin.get(p.name);
      live.push({
        kind: 'plugin',
        id: p.source,
        name: p.name,
        state: 'on',
        stateSource: pluginDecider.get(p.source) ? [pluginDecider.get(p.source)!.file] : ['default'],
        tokens: t ?? 0,
        tokensSource: 'measured-live',
        switchable: p.path === 'builtin' ? 'built into the engine' : undefined,
      });
    }
    for (const s of raw.usage.skills ?? []) {
      live.push({ kind: 'skill', id: s.name, name: s.name, state: 'on', stateSource: ['default'], tokens: s.tokens, tokensSource: 'measured-live', group: s.plugin_name });
    }
    for (const a of raw.usage.agents ?? []) {
      live.push({ kind: 'agent', id: a.agent_type, name: a.agent_type, state: 'on', stateSource: ['default'], tokens: a.tokens, tokensSource: 'measured-live' });
    }
    for (const f of raw.usage.memory_files ?? []) {
      const p = tilde(f.path);
      live.push({ kind: 'memory-file', id: p, name: p, state: 'on', stateSource: ['default'], tokens: f.tokens, tokensSource: 'measured-live', summary: `${f.type} memory file` });
    }
    // A live item can still be switched off (an MCP server whose tools a deny rule removed).
    const liveIds = new Set(live.map((l) => l.id));
    const offForMerge = new Map([...off].filter(([id]) => !liveIds.has(id)));

    const items = [
      ...settingItems(this.engine, this.catalog, (e) => this.settingState(e.key ?? e.id, version)),
      ...mergeItems({
        engine: this.engine,
        engineVersion: version,
        catalog: this.catalog,
        live,
        off: offForMerge,
        managed,
        switchableFor,
        kindOf: kindOfRule,
      }),
    ];
    const deferred = category(raw, 'System tools (deferred)');
    return {
      engine: this.engine,
      engineVersion: version,
      baseTotal: baseTotal(raw),
      groupTotals: { 'builtin-tool': category(raw, 'System tools') },
      totalNote: connecting ? 'an MCP server is still connecting; the total may be low' : deferred ? `${deferred} deferred system tool tokens not counted` : undefined,
      items,
      at: new Date().toISOString(),
      invalidFiles,
    };
  }

  private settingState(key: string, engineVersion: string): { state: State; source: string[]; note?: string } {
    if (key === 'CLAUDE_CODE_FORK_SUBAGENT') {
      for (const r of [this.read('managed'), ...SCOPE_ORDER.map((s) => this.read(s))]) {
        const env = envObject(r.json);
        if (key in env) {
          return { state: isForkDisabledValue(env[key]) ? 'off' : 'on', source: [r.file] };
        }
        if (denyList(r.json).includes('Agent(fork)')) {
          return { state: 'off', source: [r.file] };
        }
      }
      const measured = FORK_MODE_HEADLESS_DEFAULTS[engineVersion];
      if (measured) {
        return { state: measured, source: ['not set'], note: `measured default on ${engineVersion}` };
      }
      return { state: 'unknown', source: ['not set'], note: 'headless default: unknown' };
    }
    for (const r of [this.read('managed'), ...SCOPE_ORDER.map((s) => this.read(s))]) {
      if (r.json && key in r.json) return { state: r.json[key] === true ? 'on' : 'off', source: [r.file] };
    }
    return { state: 'off', source: ['default'] };
  }

  plan(changes: Change[], scope: Scope, project: string): Plan {
    this.checkScope(scope);
    if (!this.reads.length) this.readAll(project);
    const target = this.read(scope);
    const refusals: string[] = [];
    if (target.error && target.raw !== null) refusals.push(`${target.file} is not valid (${target.error}); it is read-only`);
    const json: Json = structuredClone(target.json ?? {});
    const others = (s: Scope | 'managed') => s !== scope;
    for (const c of changes) {
      const it = c.item;
      if (it.switchable !== true) {
        refusals.push(`${it.name} is not switchable: ${it.switchable}`);
        continue;
      }
      if (it.kind === 'setting') {
        const key = this.catalog.entries.find((e) => e.id === it.id)?.key ?? it.id;
        if (key === 'CLAUDE_CODE_FORK_SUBAGENT') {
          const higher = SCOPE_ORDER.slice(0, SCOPE_ORDER.indexOf(scope));
          const deciding = [this.read('managed'), ...higher.map((s) => this.read(s))].find(
            (r) => key in envObject(r.json) || denyList(r.json).includes('Agent(fork)'),
          );
          if (deciding) {
            refusals.push(`${it.name} is decided by ${deciding.file}, which has a higher precedence than the ${scope} scope`);
            continue;
          }
          const env = { ...envObject(json) };
          env[key] = c.to === 'on' ? '1' : '0';
          json.env = env;
          if (c.to === 'on' && denyList(json).includes('Agent(fork)')) {
            const perms = { ...((json.permissions as Json | undefined) ?? {}) };
            perms.deny = denyList(json).filter((d) => d !== 'Agent(fork)');
            json.permissions = perms;
          }
          continue;
        }
        if (c.to === 'on') json[key] = true;
        else {
          delete json[key];
          const still = this.reads.filter((r) => others(r.scope) && r.json?.[key] === true).map((r) => r.file);
          if (still.length) refusals.push(`${it.name} is still turned on in ${still.join(', ')}`);
        }
        continue;
      }
      if (it.kind === 'plugin') {
        const higher = SCOPE_ORDER.slice(0, SCOPE_ORDER.indexOf(scope));
        const deciding = [this.read('managed'), ...higher.map((s) => this.read(s))].find((r) => it.id in plugins(r.json));
        if (deciding) {
          refusals.push(`${it.name} is decided by ${deciding.file}, which has a higher precedence than the ${scope} scope`);
          continue;
        }
        const enabled = { ...plugins(json) };
        if (c.to === 'off') enabled[it.id] = false;
        else {
          delete enabled[it.id];
          const lower = SCOPE_ORDER.slice(SCOPE_ORDER.indexOf(scope) + 1).map((s) => this.read(s));
          const below = lower.find((r) => it.id in plugins(r.json));
          if (!below || plugins(below.json)[it.id] === false) enabled[it.id] = true;
        }
        json.enabledPlugins = enabled;
        continue;
      }
      // Deny-rule kinds: built-in tools (CLI or desktop), MCP servers and tools.
      const perms = { ...((json.permissions as Json | undefined) ?? {}) };
      const deny = Array.isArray(perms.deny) ? [...(perms.deny as string[])] : [];
      if (c.to === 'off') {
        if (!deny.includes(it.id)) deny.push(it.id);
      } else {
        const idx = deny.indexOf(it.id);
        if (idx >= 0) deny.splice(idx, 1);
        const still = this.reads.filter((r) => others(r.scope) && denyList(r.json).includes(it.id)).map((r) => r.file);
        if (still.length) refusals.push(`${it.name} is still switched off in ${still.join(', ')}`);
      }
      perms.deny = deny;
      json.permissions = perms;
    }
    const steps: Step[] = [];
    if (!refusals.length) {
      const after = serialize(json, target.raw);
      if (after !== target.raw) steps.push(fileEdit(target.file, target.raw, after));
    }
    return { scope, steps, notes: cacheNotes(this.capabilities), refusals };
  }

  apply(plan: Plan): void {
    applyPlan(plan);
  }

  async verify(changes: Change[], before: Discovery, project: string, scope: Scope, opts?: Pick<DiscoverOptions, 'timeoutSec'>): Promise<VerifyReport> {
    const after = await this.discover(project, scope, opts);
    const rows = changes.map((c) => {
      if (c.item.surface === 'desktop') return { item: c.item, to: c.to, result: 'written, not verifiable from the CLI' as const };
      const now = after.items.find((i) => i.kind === c.item.kind && i.id === c.item.id);
      const state = now?.state ?? (c.to === 'off' ? 'off' : 'inactive');
      const ok = c.to === 'off' ? state === 'off' || !now : state === 'on';
      return { item: c.item, to: c.to, result: ok ? (c.to === 'off' ? ('now off' as const) : ('now on' as const)) : ('not changed' as const) };
    });
    return { rows, totalBefore: before.baseTotal, totalAfter: after.baseTotal, note: NEXT_SESSIONS_NOTE };
  }

  /** FR-06: size CLI-visible built-in tools by the drop a `--disallowedTools` run shows. */
  async measure(project: string, itemId?: string, opts?: Pick<DiscoverOptions, 'timeoutSec'>): Promise<Discovery> {
    const base = await runDiscovery(project, [], opts?.timeoutSec);
    const d = this.build(project, base);
    const version = d.engineVersion;
    let targets: Item[];
    if (itemId) {
      const it = d.items.find((i) => i.id === itemId || i.name === itemId);
      if (!it) throw new CacheError(`measure: no item "${itemId}"`);
      if (it.surface === 'desktop') throw new CacheError(`measure: ${it.name} is desktop only; a CLI run cannot see it, so its size stays the catalog's`);
      if (it.kind !== 'builtin-tool') throw new CacheError(`measure: ${it.name} is a ${it.kind}; its size is reported live`);
      if (it.state !== 'on') throw new CacheError(`measure: ${it.name} is not loaded now, so it cannot be measured by difference`);
      targets = [it];
    } else {
      targets = d.items.filter((i) => i.kind === 'builtin-tool' && i.state === 'on' && i.surface !== 'desktop' && i.tokensSource === 'unknown');
    }
    const sys = category(base, 'System tools') ?? 0;
    const def = category(base, 'System tools (deferred)') ?? 0;
    const store = loadSizes(version);
    const queue = [...targets];
    const worker = async () => {
      for (let t = queue.shift(); t; t = queue.shift()) {
        const r = await runDiscovery(project, [`--disallowedTools=${t.id}`], opts?.timeoutSec);
        store.tools[t.id] = { tokens: Math.max(0, sys - (category(r, 'System tools') ?? 0)), deferred: Math.max(0, def - (category(r, 'System tools (deferred)') ?? 0)) };
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, queue.length) }, worker));
    saveSizes(store);
    return this.build(project, base);
  }
}
