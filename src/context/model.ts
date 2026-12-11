/**
 * Context control (feature 02): the engine-neutral item model, catalog merge, adapter contract and
 * the pure logic the list, JSON and interactive views share.
 */
import { CacheError } from '../core.js';

export type Kind = 'setting' | 'builtin-tool' | 'mcp-server' | 'mcp-tool' | 'plugin' | 'skill' | 'agent' | 'memory-file';
export type Surface = 'cli' | 'desktop' | 'both';
export type State = 'on' | 'off' | 'inactive' | 'unknown';
export type TokensSource = 'measured-live' | 'measured-diff' | 'catalog-measured' | 'estimated' | 'unknown';
export type NotSwitchable = 'managed policy' | 'built into the engine' | 'no verified switch' | 'shown for its size only';
export type Scope = 'user' | 'project' | 'local';

export const KINDS: Kind[] = ['setting', 'builtin-tool', 'mcp-server', 'mcp-tool', 'plugin', 'skill', 'agent', 'memory-file'];
export const SURFACES: Surface[] = ['cli', 'desktop', 'both'];
export const SCOPES: Scope[] = ['user', 'project', 'local'];
export const NOT_SWITCHABLE: NotSwitchable[] = ['managed policy', 'built into the engine', 'no verified switch', 'shown for its size only'];

/** One thing the engine loads into every session (FR-02). */
export interface Item {
  engine: string;
  kind: Kind;
  id: string;
  name: string;
  surface: Surface;
  state: State;
  /** The files or command that decide the state, or `default`, or `managed`. */
  stateSource: string[];
  tokens: number | null;
  tokensSource: TokensSource;
  /** The engine version a measured or catalog size belongs to. */
  tokensVersion?: string;
  deferredTokens?: number;
  switchable: true | NotSwitchable;
  group?: string;
  summary: string;
  /** Settings only. */
  effect?: string;
  docs?: string;
  /** A switched-off name neither discovery nor the catalog knows. */
  unknownItem?: boolean;
  /** Catalog `verifiedVersion`, when the item came from the catalog. */
  checkedOn?: string;
  /** Extra note on the row (an MCP server still connecting). */
  note?: string;
}

/** A catalog entry (FR-03). */
export interface CatalogEntry {
  id: string;
  name: string;
  kind: Kind;
  surface: Surface;
  summary: string;
  verifiedVersion: string;
  /** How the item is switched; adapter-specific, `none` when it cannot be. */
  switch: string;
  /** Reason when `switch === 'none'`; defaults by kind if omitted. */
  notSwitchableReason?: NotSwitchable;
  /** True when the engine always loads this CLI/both item even without a live probe. */
  alwaysLoaded?: boolean;
  referenceTokens?: number;
  referenceVersion?: string;
  /** Settings only. */
  key?: string;
  type?: string;
  default?: unknown;
  effect?: string;
  docs?: string;
}

export interface Catalog {
  engine: string;
  verifiedVersion: string;
  entries: CatalogEntry[];
}

export interface Capabilities {
  sharedCache: boolean;
  warmBases: boolean;
  scopes: Scope[];
  surfaceLabels: { cli: string; desktop: string };
  canMeasure: boolean;
  liveProbe?: boolean;
}

export interface DiscoverOptions {
  liveTools?: boolean;
  timeoutSec?: number;
}

export interface Discovery {
  engine: string;
  engineVersion: string;
  /** The live base total, or null when the engine gives none. */
  baseTotal: number | null;
  /** True when `baseTotal` is an estimate from readable local files. */
  baseTotalEstimated?: boolean;
  /** Category totals the engine reports, by item kind (FR-02.4). */
  groupTotals: Partial<Record<string, number>>;
  /** A warning on the total (an MCP server still connecting, or omitted kinds). */
  totalNote?: string;
  items: Item[];
  at: string;
  /** Configuration files that could not be parsed: path → error (shown read-only). */
  invalidFiles: Record<string, string>;
}

/** A pending toggle: the item and the state it should have after the save. */
export interface Change {
  item: Item;
  to: 'on' | 'off';
}

export type Step =
  | { type: 'file-edit'; file: string; before: string | null; after: string; diff: string }
  | { type: 'command'; command: string[]; file: string; display: string };

export interface Plan {
  scope: Scope;
  steps: Step[];
  /** Lines shown under the steps (cache and warm-base warnings, FR-08). */
  notes: string[];
  /** Why the save cannot go ahead; non-empty means refused. */
  refusals: string[];
}

export interface VerifyRow {
  item: Item;
  to: 'on' | 'off';
  result: 'now on' | 'now off' | 'not changed' | 'written, not verifiable from the CLI' | 'written, not confirmed';
}

export interface VerifyReport {
  rows: VerifyRow[];
  totalBefore: number | null;
  totalAfter: number | null;
  note: string;
}

/** The contract every engine adapter implements (FR-04). */
export interface Adapter {
  engine: string;
  capabilities: Capabilities;
  discover(project: string, scope: Scope, opts?: DiscoverOptions): Promise<Discovery>;
  plan(changes: Change[], scope: Scope, project: string): Plan;
  apply(plan: Plan): void;
  verify(changes: Change[], before: Discovery, project: string, scope: Scope, opts?: Pick<DiscoverOptions, 'timeoutSec'>): Promise<VerifyReport>;
  measure?(project: string, itemId?: string, opts?: Pick<DiscoverOptions, 'timeoutSec'>): Promise<Discovery>;
}

export const PLANNED_ENGINES: Record<string, string> = {
  codex: 'a spec of its own, after Codex is installed',
};

export const NEXT_SESSIONS_NOTE = 'The change applies to sessions started from now on.';

/** FR-08: the cache and warm-base lines of a save screen. */
export function cacheNotes(caps: Capabilities): string[] {
  if (!caps.sharedCache) return [];
  const notes = ['Every change alters the base: the next session writes it to cache once.'];
  if (caps.warmBases) notes.push('Default-prompt warm bases of this engine no longer match and rebuild on their next use; fixed-prompt bases are not affected.');
  return notes;
}

export function badge(item: Item, caps: Capabilities): string {
  if (item.surface === 'desktop') return ` ${caps.surfaceLabels.desktop}`;
  if (item.surface === 'cli') return ` ${caps.surfaceLabels.cli}`;
  return '';
}

export function marker(state: State, switchable: Item['switchable']): string {
  if (state === 'inactive') return '[.]';
  if (switchable !== true) return '[-]';
  return state === 'on' ? '[x]' : state === 'off' ? '[ ]' : '[?]';
}

export function fmtTokens(n: number | null | undefined, source: TokensSource, version?: string): string {
  if (n === null || n === undefined || source === 'unknown') return '?';
  const s = n >= 1000 ? `${(n / 1000).toFixed(1)}K` : String(n);
  if (source === 'estimated') return `~${s}`;
  if (source === 'catalog-measured') return `~${s}${version ? ` (${version})` : ''}`;
  return s;
}

/** Compare dotted versions; negative when a < b. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

/** What the adapter's discovery and configuration reading found, before the catalog merge. */
export interface LiveItem extends Omit<Item, 'engine' | 'summary' | 'surface' | 'switchable'> {
  surface?: Surface;
  summary?: string;
  switchable?: Item['switchable'];
}

export interface MergeInput {
  engine: string;
  engineVersion: string;
  catalog: Catalog;
  live: LiveItem[];
  /** Switched-off ids from the configuration, with the files that switch each off. */
  off: Map<string, string[]>;
  /** Ids fixed by managed policy. */
  managed: Set<string>;
  /** Adapter's switchability for an id and kind. */
  switchableFor: (id: string, kind: Kind) => Item['switchable'];
  /** Kind of a switched-off id known to nothing. */
  kindOf: (id: string) => Kind;
  /** True when live built-in tool discovery ran, so omitted `alwaysLoaded` CLI entries become `inactive`. */
  liveProbeRan?: boolean;
}

/** FR-03.4: merge discovery, configuration and catalog per item. */
export function mergeItems(m: MergeInput): Item[] {
  const byId = new Map(m.catalog.entries.map((e) => [e.id, e]));
  const out: Item[] = [];
  const seen = new Set<string>();
  const older = compareVersions(m.catalog.verifiedVersion, m.engineVersion) < 0;
  const finish = (it: Item, cat: CatalogEntry | undefined): Item => {
    if (cat && older) it.checkedOn = cat.verifiedVersion;
    if (m.managed.has(it.id)) it.switchable = 'managed policy';
    return it;
  };
  for (const l of m.live) {
    seen.add(l.id);
    const cat = byId.get(l.id);
    const it: Item = {
      engine: m.engine,
      ...l,
      surface: cat?.surface ?? l.surface ?? 'both',
      summary: cat?.summary ?? l.summary ?? '',
      switchable: l.switchable ?? m.switchableFor(l.id, l.kind),
    };
    if (cat?.effect) it.effect = cat.effect;
    if (cat?.docs) it.docs = cat.docs;
    out.push(finish(it, cat));
  }
  for (const cat of m.catalog.entries) {
    if (seen.has(cat.id) || cat.kind === 'setting') continue;
    seen.add(cat.id);
    const offIn = m.off.get(cat.id);
    let state: State;
    let stateSource: string[];
    if (offIn) {
      state = 'off';
      stateSource = offIn;
    } else if (cat.surface === 'desktop') {
      state = 'unknown';
      stateSource = ['default'];
    } else if (cat.alwaysLoaded && !m.liveProbeRan) {
      state = 'on';
      stateSource = [`catalog (verifiedVersion ${cat.verifiedVersion})`];
    } else {
      state = 'inactive';
      stateSource = ['default'];
    }
    const sized = cat.referenceTokens !== undefined;
    const noSwitchReason: NotSwitchable = cat.notSwitchableReason ?? (cat.kind === 'builtin-tool' ? 'built into the engine' : 'no verified switch');
    const it: Item = {
      engine: m.engine,
      kind: cat.kind,
      id: cat.id,
      name: cat.name,
      surface: cat.surface,
      state,
      stateSource,
      tokens: sized ? cat.referenceTokens! : null,
      tokensSource: sized ? 'catalog-measured' : 'unknown',
      tokensVersion: sized ? cat.referenceVersion : undefined,
      switchable: cat.switch === 'none' ? noSwitchReason : m.switchableFor(cat.id, cat.kind),
      summary: cat.summary,
    };
    out.push(finish(it, cat));
  }
  for (const [id, files] of m.off) {
    if (seen.has(id)) continue;
    const kind = m.kindOf(id);
    out.push(
      finish(
        {
          engine: m.engine,
          kind,
          id,
          name: id,
          surface: 'both',
          state: 'off',
          stateSource: files,
          tokens: null,
          tokensSource: 'unknown',
          switchable: m.switchableFor(id, kind),
          summary: '',
          unknownItem: true,
        },
        undefined,
      ),
    );
  }
  return out;
}

/** Settings entries of a catalog as items, with their state read by the adapter. */
export function settingItems(
  engine: string,
  catalog: Catalog,
  stateOf: (e: CatalogEntry) => { state: State; source: string[]; note?: string },
): Item[] {
  return catalog.entries
    .filter((e) => e.kind === 'setting')
    .map((e) => {
      const s = stateOf(e);
      return {
        engine,
        kind: 'setting' as const,
        id: e.id,
        name: e.name,
        surface: e.surface,
        state: s.state,
        stateSource: s.source,
        tokens: null,
        tokensSource: 'unknown' as const,
        switchable: e.switch === 'none' ? ('no verified switch' as const) : (true as const),
        summary: e.summary,
        effect: e.effect,
        docs: e.docs,
        ...(s.note ? { note: s.note } : {}),
      };
    });
}

// ---------------------------------------------------------------------------------------------
// Views

export const GROUP_ORDER: Array<{ kind: Kind; title: string }> = [
  { kind: 'builtin-tool', title: 'Built-in tools' },
  { kind: 'mcp-server', title: 'MCP servers' },
  { kind: 'plugin', title: 'Plugins' },
  { kind: 'skill', title: 'Skills' },
  { kind: 'agent', title: 'Agents' },
  { kind: 'memory-file', title: 'Memory files' },
];

export interface Row {
  /** `heading` rows are group titles; `item` rows can hold the cursor. */
  type: 'heading' | 'item' | 'rule';
  text?: string;
  item?: Item;
  depth: number;
  total?: number | null;
}

function bySize(a: Item, b: Item): number {
  return (b.tokens ?? -1) - (a.tokens ?? -1) || a.name.localeCompare(b.name);
}

/** FR-02.4: a group total is the engine's category total when it reports one, else the sum of live sizes. */
export function groupTotal(d: Discovery, kind: Kind, items: Item[]): number | null {
  const reported = d.groupTotals[kind];
  if (reported !== undefined) return reported;
  const live = items.filter((i) => i.tokensSource === 'measured-live' && i.tokens !== null);
  return live.length ? live.reduce((n, i) => n + (i.tokens ?? 0), 0) : null;
}

/** FR-05.1–2: settings, a rule, then the context items grouped by kind, largest first. */
export function buildRows(d: Discovery, surface: 'all' | Surface = 'all'): Row[] {
  const visible = d.items.filter((i) => surface === 'all' || i.surface === 'both' || i.surface === surface);
  const rows: Row[] = [{ type: 'heading', text: 'Settings', depth: 0 }];
  for (const s of visible.filter((i) => i.kind === 'setting')) rows.push({ type: 'item', item: s, depth: 1 });
  rows.push({ type: 'rule', depth: 0 });
  rows.push({ type: 'heading', text: 'Context', depth: 0, total: d.baseTotal });
  const pluginNames = new Set(visible.filter((i) => i.kind === 'plugin').map((i) => i.name));
  for (const g of GROUP_ORDER) {
    const own = visible.filter((i) => i.kind === g.kind);
    let children: Item[] = [];
    if (g.kind === 'mcp-server') {
      children = visible.filter((i) => i.kind === 'mcp-tool');
      own.splice(0, own.length, ...own.filter((i) => !i.group || !pluginNames.has(i.group)));
    }
    if (g.kind === 'plugin') children = visible.filter((i) => (i.kind === 'skill' || i.kind === 'mcp-server') && i.group);
    if (g.kind === 'skill') {
      own.splice(0, own.length, ...own.filter((i) => !i.group || !pluginNames.has(i.group)));
    }
    if (!own.length) continue;
    rows.push({ type: 'heading', text: g.title, depth: 0, total: groupTotal(d, g.kind, own) });
    for (const it of own.sort(bySize)) {
      rows.push({ type: 'item', item: it, depth: 1 });
      const kids = children.filter((c) => c.group === it.name).sort(bySize);
      for (const k of kids) rows.push({ type: 'item', item: k, depth: 2 });
    }
  }
  return rows;
}

export function rowLine(item: Item, caps: Capabilities, state: State = item.state, changed = false): string {
  const size = fmtTokens(item.tokens, item.tokensSource, item.tokensVersion);
  const deferred = item.deferredTokens ? ` (+${fmtTokens(item.deferredTokens, 'measured-live')} deferred)` : '';
  const flags = [
    item.unknownItem ? 'unknown item' : '',
    item.checkedOn ? `checked on ${item.checkedOn}` : '',
    item.note ?? '',
    item.switchable !== true ? item.switchable : '',
  ].filter(Boolean);
  return `${marker(state, item.switchable)} ${item.name}${badge(item, caps)}  ${item.kind === 'setting' ? '' : size}${deferred}${flags.length ? `  (${flags.join(', ')})` : ''}${changed ? '  *' : ''}`.trimEnd();
}

/** The `--list` table (FR-01.2). */
export function formatList(d: Discovery, caps: Capabilities, surface: 'all' | Surface = 'all', scope?: Scope): string {
  const baseStr = d.baseTotal === null ? '?' : `${d.baseTotalEstimated ? '~' : ''}${d.baseTotal}`;
  const lines = [`${d.engine} ${d.engineVersion}${scope ? `, scope ${scope}` : ''}, base ${baseStr} tokens${d.totalNote ? ` (${d.totalNote})` : ''}`];
  for (const [file, err] of Object.entries(d.invalidFiles)) lines.push(`read-only: ${file}: ${err}`);
  for (const r of buildRows(d, surface)) {
    if (r.type === 'rule') lines.push('─'.repeat(40));
    else if (r.type === 'heading') lines.push(`${r.text}${r.total !== undefined ? `  ${r.total ?? '?'}` : ''}`);
    else lines.push(`${'  '.repeat(r.depth)}${rowLine(r.item!, caps)}`);
  }
  return lines.join('\n');
}

/** The `--json` item list (FR-01.2, FR-02). */
export function toJson(d: Discovery): unknown {
  return {
    engine: d.engine,
    engineVersion: d.engineVersion,
    baseTotal: d.baseTotal,
    ...(d.baseTotalEstimated ? { baseTotalEstimated: true } : {}),
    ...(d.totalNote ? { totalNote: d.totalNote } : {}),
    at: d.at,
    items: d.items.map((i) => ({
      engine: i.engine,
      kind: i.kind,
      id: i.id,
      name: i.name,
      surface: i.surface,
      state: i.state,
      stateSource: i.stateSource,
      tokens: i.tokens,
      tokensSource: i.tokensSource,
      ...(i.tokensVersion ? { tokensVersion: i.tokensVersion } : {}),
      ...(i.deferredTokens ? { deferredTokens: i.deferredTokens } : {}),
      switchable: i.switchable === true ? 'yes' : 'no',
      ...(i.switchable !== true ? { reason: i.switchable } : {}),
      group: i.group ?? null,
      summary: i.summary,
      ...(i.kind === 'setting' ? { effect: i.effect ?? '', docs: i.docs ?? '' } : {}),
      ...(i.note ? { note: i.note } : {}),
      ...(i.unknownItem ? { unknownItem: true } : {}),
    })),
  };
}

// ---------------------------------------------------------------------------------------------
// Pending toggles (FR-05.5, FR-05.7)

export class Pending {
  private readonly map = new Map<string, Change>();

  /** Space on a row. Returns false when the row is not switchable. */
  toggle(item: Item): boolean {
    if (item.switchable !== true) return false;
    const key = `${item.kind}:${item.id}`;
    if (this.map.has(key)) {
      this.map.delete(key);
      return true;
    }
    this.map.set(key, { item, to: item.state === 'off' || (item.kind === 'setting' && item.state === 'unknown') ? 'on' : 'off' });
    return true;
  }

  stateOf(item: Item): { state: State; changed: boolean } {
    const c = this.map.get(`${item.kind}:${item.id}`);
    return c ? { state: c.to, changed: true } : { state: item.state, changed: false };
  }

  changes(): Change[] {
    return [...this.map.values()];
  }

  get size(): number {
    return this.map.size;
  }

  clear(): void {
    this.map.clear();
  }
}

/** FR-05.7: live total now, estimated total after the pending changes, and the desktop-only saving apart. */
export function footerTotals(d: Discovery, changes: Change[]): { now: number | null; after: number | null; desktopSaving: number } {
  let after = d.baseTotal;
  let desktopSaving = 0;
  for (const c of changes) {
    const t = c.item.tokens ?? 0;
    if (c.item.surface === 'desktop') {
      desktopSaving += c.to === 'off' ? t : -t;
      continue;
    }
    if (after === null || c.item.kind === 'setting') continue;
    if (c.to === 'off' && c.item.state === 'on') after -= t;
    if (c.to === 'on' && c.item.state === 'off') after += t;
  }
  return { now: d.baseTotal, after, desktopSaving };
}

/** FR-05.4: the line under the list for the row under the cursor. */
export function explain(item: Item, caps: Capabilities): string {
  const parts: string[] = [];
  if (item.summary) parts.push(item.summary);
  if (item.kind === 'setting') {
    if (item.effect) parts.push(item.effect);
    if (item.docs) parts.push(`See ${item.docs}`);
  }
  if (item.surface === 'desktop') parts.push(`Turning it off has no effect on CLI sessions.`);
  if (item.switchable !== true) parts.push(`Not switchable: ${item.switchable}.`);
  if (item.note) parts.push(item.note);
  if (item.unknownItem) parts.push('Switched off, but known to neither the engine nor the catalog: a stale rule you may remove.');
  if (!parts.length) parts.push(`${item.kind} ${item.id}`);
  void caps;
  return parts.join(' ');
}

export function planText(plan: Plan): string {
  const lines: string[] = [`Plan (${plan.scope} scope):`];
  for (const s of plan.steps) {
    if (s.type === 'file-edit') lines.push(`edit ${s.file}`, s.diff);
    else lines.push(`run ${s.display}`, `  changes ${s.file}`);
  }
  for (const r of plan.refusals) lines.push(`refused: ${r}`);
  for (const n of plan.notes) lines.push(n);
  return lines.join('\n');
}

export function verifyText(v: VerifyReport, caps: Capabilities): string {
  const lines = v.rows.map((r) => `${r.item.name}${badge(r.item, caps)}: ${r.result}`);
  lines.push(`base total: ${v.totalBefore ?? '?'} before, ${v.totalAfter ?? '?'} after`);
  lines.push(v.note);
  return lines.join('\n');
}

export function noAdapter(engine: string): CacheError {
  const spec = PLANNED_ENGINES[engine];
  return new CacheError(spec ? `context: no adapter for ${engine} yet; it is planned (${spec})` : `context: unknown engine "${engine}"`);
}
