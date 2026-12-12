import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runContext } from '../src/context/command.js';
import {
  Adapter,
  Capabilities,
  Catalog,
  Change,
  DiscoverOptions,
  Discovery,
  Item,
  Plan,
  Scope,
  buildRows,
  cacheNotes,
  formatList,
  mergeItems,
  planText,
} from '../src/context/model.js';
import { ContextScreen } from '../src/context/screen.js';
import { applyPlan, backupDir, fileEdit } from '../src/context/writes.js';
import { AGY_CATALOG } from '../src/engines/agy-context.js';
import { CLAUDE_CATALOG, ClaudeContextAdapter, scopeFile } from '../src/engines/claude-context.js';
import { setup } from './helpers.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(here, '../..');

const CAPS: Capabilities = {
  sharedCache: true,
  warmBases: true,
  scopes: ['user', 'project', 'local'],
  surfaceLabels: { cli: '(CLI only)', desktop: '(desktop only)' },
  canMeasure: false,
};

function item(over: Partial<Item> & Pick<Item, 'kind' | 'id'>): Item {
  return {
    engine: 'claude',
    name: over.id,
    surface: 'both',
    state: 'on',
    stateSource: ['default'],
    tokens: null,
    tokensSource: 'unknown',
    switchable: true,
    summary: '',
    ...over,
  };
}

function discovery(items: Item[], over: Partial<Discovery> = {}): Discovery {
  return { engine: 'claude', engineVersion: '2.1.332', baseTotal: 48800, groupTotals: {}, items, at: 'now', invalidFiles: {}, ...over };
}

/** A fake adapter: fixed items, plans recorded, no engine. */
class FakeAdapter implements Adapter {
  engine = 'claude';
  planned: Change[][] = [];
  measured: Array<string | undefined> = [];
  constructor(
    public d: Discovery,
    public capabilities: Capabilities = CAPS,
    public withMeasure = false,
  ) {
    if (withMeasure) {
      this.measure = async (_p: string, id?: string) => {
        this.measured.push(id);
        const items = this.d.items.map((i) => (i.id === id ? { ...i, tokens: 700, tokensSource: 'measured-diff' as const } : i));
        return { ...this.d, items };
      };
    }
  }
  measure?: Adapter['measure'];
  async discover(_project?: string, _scope?: Scope, _opts?: DiscoverOptions): Promise<Discovery> {
    return this.d;
  }
  plan(changes: Change[], scope: Scope): Plan {
    this.planned.push(changes);
    return { scope, steps: [], notes: cacheNotes(this.capabilities), refusals: [] };
  }
  apply(): void {}
  async verify(changes: Change[]): Promise<{ rows: never[]; totalBefore: number; totalAfter: number; note: string }> {
    void changes;
    return { rows: [], totalBefore: 0, totalAfter: 0, note: '' };
  }
}

const collect = () => {
  const lines: string[] = [];
  return { out: (s: string) => lines.push(s), text: () => lines.join('\n') };
};

const SAMPLE = () =>
  discovery([
    item({ kind: 'setting', id: 's1', summary: 'Setting one.', effect: 'Effect one.', docs: 'docs/reference/x.md' }),
    item({ kind: 'setting', id: 's2' }),
    item({ kind: 'builtin-tool', id: 'Big', tokens: 12000, tokensSource: 'measured-diff' }),
    item({ kind: 'builtin-tool', id: 'Mid', tokens: 800, tokensSource: 'measured-diff', deferredTokens: 200 }),
    item({ kind: 'builtin-tool', id: 'Small', tokens: 600, tokensSource: 'measured-diff' }),
    item({ kind: 'builtin-tool', id: 'Artifact', surface: 'desktop', state: 'unknown', tokens: 12400, tokensSource: 'catalog-measured', tokensVersion: '2.1.332' }),
    item({ kind: 'builtin-tool', id: 'CliOnly', surface: 'cli', tokens: 10, tokensSource: 'measured-live' }),
    item({ kind: 'mcp-server', id: 'mcp__srv', name: 'srv', tokens: 500, tokensSource: 'measured-live' }),
    item({ kind: 'mcp-tool', id: 'mcp__srv__a', name: 'a', tokens: 300, tokensSource: 'measured-live', group: 'srv' }),
    item({ kind: 'mcp-tool', id: 'mcp__srv__b', name: 'b', tokens: 200, tokensSource: 'measured-live', group: 'srv' }),
    item({ kind: 'skill', id: 'sk', tokens: 90, tokensSource: 'measured-live', switchable: 'no verified switch' }),
  ], { groupTotals: { 'builtin-tool': 13300 } });

// ---------------------------------------------------------------------------------------------
// Feature 02

test('02 AC-01, AC-42: --list prints settings then context and writes nothing; no terminal behaves as --list', async () => {
  const a = new FakeAdapter(SAMPLE());
  const c1 = collect();
  await runContext({ project: '.', list: true }, c1.out, a);
  const t = c1.text();
  assert.ok(t.indexOf('Settings') < t.indexOf('s1') && t.indexOf('s2') < t.indexOf('Context'));
  assert.ok(t.indexOf('Context') < t.indexOf('Big'));
  const c2 = collect();
  await runContext({ project: '.', tty: false }, c2.out, a);
  assert.equal(c2.text(), t);
  assert.equal(a.planned.length, 0);
});

test('02 AC-02: --json prints every item with the model fields', async () => {
  const c = collect();
  await runContext({ project: '.', json: true }, c.out, new FakeAdapter(SAMPLE()));
  const j = JSON.parse(c.text()) as { items: Array<Record<string, unknown>> };
  for (const i of j.items) for (const k of ['engine', 'kind', 'id', 'name', 'surface', 'state', 'stateSource', 'tokens', 'tokensSource', 'switchable', 'group', 'summary']) assert.ok(k in i, `${i.id} lacks ${k}`);
  assert.equal(j.items.find((i) => i.id === 'mcp__srv__a')!.group, 'srv');
  const s = j.items.find((i) => i.id === 's1')!;
  assert.equal(s.effect, 'Effect one.');
  assert.equal(s.docs, 'docs/reference/x.md');
});

test('02 AC-03: an engine with no adapter exits with a plain line', async () => {
  const e = setup();
  const r = e.cli(['context', '--engine', 'codex', '--list', '--project', e.project]);
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /no adapter for codex yet; it is planned/);
});

test('02 AC-04, AC-05: both surfaces shown and badged; a surface filter hides, never changes writes', async () => {
  const d = SAMPLE();
  const all = formatList(d, CAPS);
  assert.match(all, /Artifact \(desktop only\)/);
  assert.match(all, /CliOnly \(CLI only\)/);
  assert.match(all, /\] Big {2}/);
  const a = new FakeAdapter(d);
  const s = new ContextScreen(d, a, '.', 'user');
  s.cursor = s.find('Artifact');
  await s.key({ name: 'space', sequence: ' ' });
  s.surface = 'cli';
  assert.equal(s.find('Artifact'), -1);
  await s.key({ name: 'return' });
  assert.equal(a.planned[0][0].item.id, 'Artifact');
});

test('02 AC-06, AC-07: --measure goes through the adapter; an engine without a measure step says so', async () => {
  const a = new FakeAdapter(discovery([item({ kind: 'builtin-tool', id: 'T' })]), { ...CAPS, canMeasure: true }, true);
  const c = collect();
  await runContext({ project: '.', measure: 'T' }, c.out, a);
  assert.deepEqual(a.measured, ['T']);
  assert.match(c.text(), /\] T {2}700/);
  await assert.rejects(runContext({ project: '.', measure: true }, () => undefined, new FakeAdapter(SAMPLE())), /sizes cannot be measured/);
});

test('02 AC-08: a scope the adapter does not support is refused', async () => {
  const a = new FakeAdapter(SAMPLE(), { ...CAPS, scopes: ['user'] });
  await assert.rejects(runContext({ project: '.', scope: 'project', list: true }, () => undefined, a), /supports only the user scope/);
});

const CAT: Catalog = {
  engine: 'claude',
  verifiedVersion: '2.1.332',
  entries: [
    { id: 'Tool', name: 'Tool', kind: 'builtin-tool', surface: 'both', summary: 'A tool.', switch: 'deny', verifiedVersion: '2.1.332' },
    { id: 'Desk', name: 'Desk', kind: 'builtin-tool', surface: 'desktop', summary: 'Desktop tool.', switch: 'deny', verifiedVersion: '2.1.332', referenceTokens: 12400, referenceVersion: '2.1.332' },
    { id: 'Cli', name: 'Cli', kind: 'builtin-tool', surface: 'cli', summary: 'CLI tool.', switch: 'deny', verifiedVersion: '2.1.332' },
  ],
};
const merge = (over: { live?: Parameters<typeof mergeItems>[0]['live']; off?: Map<string, string[]>; version?: string }) =>
  mergeItems({
    engine: 'claude',
    engineVersion: over.version ?? '2.1.332',
    catalog: CAT,
    live: over.live ?? [],
    off: over.off ?? new Map(),
    managed: new Set(),
    switchableFor: () => true,
    kindOf: () => 'builtin-tool',
  });

test('02 AC-09 to AC-13, AC-41: discovery, configuration and catalog merge per item', () => {
  const items = merge({
    live: [
      { kind: 'builtin-tool', id: 'Tool', name: 'Tool', state: 'on', stateSource: ['default'], tokens: 800, tokensSource: 'measured-live' },
      { kind: 'builtin-tool', id: 'New', name: 'New', state: 'on', stateSource: ['default'], tokens: 50, tokensSource: 'measured-live' },
    ],
    off: new Map([['Gone', ['/u/settings.json']]]),
  });
  const by = (id: string) => items.find((i) => i.id === id)!;
  assert.deepEqual([by('Tool').tokens, by('Tool').tokensSource, by('Tool').surface, by('Tool').summary], [800, 'measured-live', 'both', 'A tool.']);
  assert.equal(by('Desk').state, 'unknown');
  assert.equal(by('Desk').switchable, true);
  assert.equal(by('Cli').state, 'inactive');
  assert.equal(by('New').summary, '');
  assert.equal(by('Gone').state, 'off');
  assert.equal(by('Gone').unknownItem, true);
  const off = merge({ off: new Map([['Desk', ['/u/settings.json']]]) });
  assert.equal(off.find((i) => i.id === 'Desk')!.state, 'off');
  assert.deepEqual(off.find((i) => i.id === 'Desk')!.stateSource, ['/u/settings.json']);
  assert.ok(!off.find((i) => i.id === 'Desk')!.unknownItem);
});

test('02 AC-14: a catalog older than the engine says so and keeps desktop sizes versioned', () => {
  const items = merge({ version: '2.1.400' });
  const desk = items.find((i) => i.id === 'Desk')!;
  const text = formatList(discovery(items, { engineVersion: '2.1.400' }), CAPS);
  assert.match(text, /checked on 2\.1\.332/);
  assert.match(text, /Desk \(desktop only\) {2}~12\.4K \(2\.1\.332\)/);
  assert.equal(desk.switchable, true);
});

const PERSONAL = [/\/Users\/[^/\s]+/, /\/home\/[^/\s]+/, /~\//, /[\w.+-]+@[\w-]+\.[\w.]+/, /[A-Z]:\\Users\\/];
export function catalogProblems(cat: Catalog, root: string): string[] {
  const problems: string[] = [];
  const seenIds = new Set<string>();
  for (const e of cat.entries) {
    if (e.id) {
      if (seenIds.has(e.id)) problems.push(`${e.id}: duplicate id`);
      seenIds.add(e.id);
    }
    for (const f of ['id', 'name', 'kind', 'surface', 'summary', 'switch', 'verifiedVersion'] as const) if (!e[f]) problems.push(`${e.id ?? '?'}: missing ${f}`);
    for (const [k, v] of Object.entries(e)) {
      if (typeof v !== 'string') continue;
      for (const re of PERSONAL) if (re.test(v)) problems.push(`${e.id}: ${k} has personal data "${v.match(re)![0]}"`);
    }
    if (e.kind === 'setting') {
      for (const f of ['key', 'effect', 'docs'] as const) if (!e[f]) problems.push(`${e.id}: missing ${f}`);
      if (e.docs && !fs.existsSync(path.join(root, e.docs))) problems.push(`${e.id}: reference page ${e.docs} does not exist`);
    }
  }
  return problems;
}

test('02 AC-15, AC-16, AC-36: the shipped catalogs are valid; bad entries and duplicate IDs are named', () => {
  assert.deepEqual(catalogProblems(CLAUDE_CATALOG, REPO), []);
  assert.deepEqual(catalogProblems(AGY_CATALOG, REPO), []);
  assert.equal(AGY_CATALOG.verifiedVersion, '1.5.22');
  assert.equal(AGY_CATALOG.entries.filter((e) => e.kind === 'builtin-tool' && e.surface === 'cli' && e.alwaysLoaded).length, 60);
  assert.equal(AGY_CATALOG.entries.filter((e) => e.kind === 'builtin-tool' && e.surface === 'desktop' && !e.alwaysLoaded).length, 6);
  assert.ok(AGY_CATALOG.entries.some((e) => e.id === 'tool:swarm' && e.surface === 'desktop'));
  assert.ok(AGY_CATALOG.entries.some((e) => e.id === 'plugin:swarm' && e.kind === 'plugin'));
  const bad: Catalog = {
    engine: 'claude',
    verifiedVersion: '1',
    entries: [
      { id: 'A', name: 'A', kind: 'builtin-tool', surface: 'both', summary: 'reads /Users/someone/x', switch: 'deny', verifiedVersion: '1' },
      { id: 'A', name: 'A2', kind: 'plugin', surface: 'both', summary: 'dup', switch: 'none', verifiedVersion: '1' },
      { id: 'B', name: 'B', kind: 'builtin-tool', surface: undefined as never, summary: 'b', switch: 'deny', verifiedVersion: '1' },
      { id: 'C', name: 'C', kind: 'setting', surface: 'both', summary: 'c', switch: 'setting', verifiedVersion: '1', key: 'c', effect: 'e', docs: 'docs/reference/none.md' },
    ],
  };
  const p = catalogProblems(bad, REPO);
  assert.ok(p.some((x) => x.startsWith('A:') && x.includes('/Users/someone')));
  assert.ok(p.includes('A: duplicate id'));
  assert.ok(p.includes('B: missing surface'));
  assert.ok(p.some((x) => x.startsWith('C: reference page')));
});

test('02 AC-43: a catalog-only always-loaded item shows on and [-], never inactive', () => {
  const cat: Catalog = {
    engine: 'agy',
    verifiedVersion: '1.5.22',
    entries: [
      {
        id: 'tool:view_file',
        name: 'view_file',
        kind: 'builtin-tool',
        surface: 'cli',
        alwaysLoaded: true,
        summary: 'Reads a file.',
        switch: 'none',
        notSwitchableReason: 'built into the engine',
        verifiedVersion: '1.5.22',
      },
    ],
  };
  const items = mergeItems({
    engine: 'agy',
    engineVersion: '1.5.22',
    catalog: cat,
    live: [],
    off: new Map(),
    managed: new Set(),
    switchableFor: () => 'built into the engine',
    kindOf: () => 'builtin-tool',
  });
  const t = items.find((i) => i.id === 'tool:view_file')!;
  assert.equal(t.state, 'on');
  assert.deepEqual(t.stateSource, ['catalog (verifiedVersion 1.5.22)']);
  assert.equal(t.switchable, 'built into the engine');
  const list = formatList(discovery(items, { engine: 'agy', engineVersion: '1.5.22' }), { ...CAPS, surfaceLabels: { cli: '(CLI only)', desktop: '(IDE only)' } });
  assert.match(list, /\[-\] view_file \(CLI only\)/);
  assert.doesNotMatch(list, /\[\.\] view_file/);
});

test('02 AC-44: --live-tools on an engine without a live probe exits with a plain line', async () => {
  const a = new FakeAdapter(SAMPLE(), { ...CAPS, liveProbe: false });
  await assert.rejects(runContext({ project: '.', liveTools: true, list: true }, () => undefined, a), /live tool probing is not supported for claude/);
});

test('02 AC-45: --timeout applies to a fake adapter engine CLI call', async () => {
  let seenTimeout: number | undefined;
  const a = new FakeAdapter(SAMPLE());
  a.discover = async (_p, _s, opts) => {
    seenTimeout = opts?.timeoutSec;
    throw new Error(`discovery timed out after ${opts?.timeoutSec} s: fake-cli --slow; nothing written`);
  };
  await assert.rejects(runContext({ project: '.', timeoutSec: 1, list: true }, () => undefined, a), /timed out after 1 s: fake-cli --slow/);
  assert.equal(seenTimeout, 1);
});

test('02 AC-17 to AC-20: sections, size order, category and summed totals, deferred apart', () => {
  const rows = buildRows(SAMPLE());
  const text = rows.map((r) => (r.type === 'item' ? r.item!.id : r.type === 'rule' ? '---' : `#${r.text}:${r.total ?? ''}`));
  const rule = text.indexOf('---');
  assert.ok(text.indexOf('s1') < rule && text.indexOf('s2') < rule);
  assert.ok(text.slice(rule).every((t) => t !== 's1' && t !== 's2'));
  assert.ok(text.includes('#Built-in tools:13300'));
  const tools = text.filter((t) => ['Big', 'Mid', 'Small'].includes(t));
  assert.deepEqual(tools, ['Big', 'Mid', 'Small']);
  assert.ok(text.includes('#MCP servers:500'));
  assert.deepEqual(text.slice(text.indexOf('mcp__srv'), text.indexOf('mcp__srv') + 3), ['mcp__srv', 'mcp__srv__a', 'mcp__srv__b']);
  const list = formatList(SAMPLE(), CAPS);
  assert.match(list, /Mid {2}800 \(\+200 deferred\)/);
  assert.match(list, /base 48800 tokens/);
});

test('02 AC-21 to AC-25, AC-35: the cursor explains, space toggles, footer totals, desktop saving apart', async () => {
  const s = new ContextScreen(SAMPLE(), new FakeAdapter(SAMPLE()), '.', 'user');
  s.cursor = s.find('s1');
  assert.match(s.render(), /Setting one\. Effect one\. See docs\/reference\/x\.md/);
  s.cursor = s.find('Mid');
  await s.key({ name: 'space', sequence: ' ' });
  let r = s.render(80);
  assert.match(r, />\s+\[ \] Mid .*\*/);
  assert.match(r, /base 48800 now, 48000 after/);
  await s.key({ name: 'space', sequence: ' ' });
  r = s.render(80);
  assert.match(r, />\s+\[x\] Mid {2}800 \(\+200 deferred\)$/m);
  const inactive = new ContextScreen(discovery([item({ kind: 'builtin-tool', id: 'Idle', state: 'inactive' })]), new FakeAdapter(SAMPLE()), '.', 'user');
  await inactive.key({ name: 'space', sequence: ' ' });
  assert.match(inactive.render(), /\[ \] Idle.*\*/);
  s.cursor = s.find('Artifact');
  await s.key({ name: 'space', sequence: ' ' });
  r = s.render(80);
  assert.match(r, /base 48800 now, 48800 after; desktop-only saving ~12400/);
  assert.match(r, /no effect on CLI sessions/);
  s.cursor = s.find('sk');
  await s.key({ name: 'space', sequence: ' ' });
  assert.equal(s.pending.size, 1);
  assert.match(s.render(80), /Not switchable: no verified switch/);
});

test('02 AC-26: a file edit writes only the changed key, backed up outside the project', () => {
  const e = setup();
  const file = path.join(e.project, 'conf.json');
  const before = JSON.stringify({ e: 1, d: 2, c: 3, b: { x: 1 }, a: [1] }, null, 2) + '\n';
  fs.writeFileSync(file, before);
  const obj = JSON.parse(before);
  obj.c = 4;
  const after = JSON.stringify(obj, null, 2) + '\n';
  applyPlan({ scope: 'project', steps: [fileEdit(file, before, after)], notes: [], refusals: [] }, e.home);
  assert.deepEqual(fs.readdirSync(e.project).sort(), ['AGENTS.md', 'conf.json', 'docs']);
  const backups = fs.readdirSync(backupDir(e.home));
  assert.equal(backups.length, 1);
  assert.equal(fs.readFileSync(path.join(backupDir(e.home), backups[0]), 'utf8'), before);
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(file, 'utf8'))), ['e', 'd', 'c', 'b', 'a']);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).c, 4);
});

test('02 AC-28, AC-29: an engine command step is shown and backed up; a failure restores and stops', () => {
  const e = setup();
  const file = path.join(e.root, 'engine.json');
  fs.writeFileSync(file, '{"v":1}');
  const marker = path.join(e.root, 'second-ran');
  const plan: Plan = {
    scope: 'user',
    steps: [
      { type: 'command', command: ['sh', '-c', `echo '{"v":2}' > ${file}; echo boom >&2; exit 3`], file, display: 'engine disable x' },
      { type: 'command', command: ['sh', '-c', `touch ${marker}`], file, display: 'engine disable y' },
    ],
    notes: [],
    refusals: [],
  };
  assert.match(planText(plan), /run engine disable x\n {2}changes .*engine\.json/);
  assert.throws(() => applyPlan(plan, e.home), /engine disable x failed: boom; .* restored from its backup; later steps not run/);
  assert.equal(fs.readFileSync(file, 'utf8'), '{"v":1}');
  assert.ok(!fs.existsSync(marker));
  assert.equal(fs.readdirSync(backupDir(e.home)).length, 1);
});

test('02 AC-37, AC-38: the plan warns about cache and warm bases only on a shared-cache engine', () => {
  assert.match(cacheNotes(CAPS).join('\n'), /writes it to cache once[\s\S]*rebuild on their next use/);
  assert.deepEqual(cacheNotes({ ...CAPS, sharedCache: false }), []);
});

// ---------------------------------------------------------------------------------------------
// Feature 03, through the fake `claude` CLI

const userFile = () => scopeFile('user', process.env.HOME!);

function writeJson(file: string, v: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(v, null, 2) + '\n');
}

test('03 AC-01, AC-20: a recorded /context run gives every live item with its size; capabilities', async () => {
  const e = setup();
  const a = new ClaudeContextAdapter();
  const d = await a.discover(e.project, 'user');
  const by = (id: string) => d.items.find((i) => i.id === id);
  assert.equal(d.engineVersion, '2.1.332');
  assert.equal(d.baseTotal, 2000 + 1400 + 500 + 40 + 100 + 240);
  assert.equal(d.groupTotals['builtin-tool'], 1400);
  assert.equal(by('mcp__docs')!.tokens, 500);
  assert.equal(by('mcp__docs__read')!.group, 'docs');
  assert.equal(by('kit@market')!.tokens, 150);
  assert.equal(by('core@builtin')!.switchable, 'built into the engine');
  assert.equal(by('kit:plan')!.switchable, 'no verified switch');
  assert.equal(by('helper')!.switchable, 'shown for its size only');
  assert.equal(by('Bash')!.summary, 'Runs shell commands.');
  assert.equal(by('excludeDynamicSystemPromptSections')!.state, 'on');
  assert.deepEqual(a.capabilities.scopes, ['user', 'project', 'local']);
  assert.equal(a.capabilities.sharedCache, true);
  assert.deepEqual(a.capabilities.surfaceLabels, { cli: '(CLI only)', desktop: '(desktop only)' });
});

test('03 AC-02: a discovery run that cost anything stops the command', async () => {
  const e = setup();
  const r = e.cli(['context', '--list', '--project', e.project], { FAKE_CTX_COST: '1' });
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /discovery cost something on Claude Code 2\.1\.332/);
});

test('02 AC-40: a discovery time-out exits without writing', async () => {
  const e = setup();
  const r = e.cli(['context', '--list', '--project', e.project], { FAKE_DELAY_MS: '3000', FABER_CACHE_CONTEXT_TIMEOUT_SEC: '0.5' });
  assert.notEqual(r.code, 0);
  assert.match(r.stderr, /timed out after 0\.5 s: claude -p \/context/);
});

test('03 AC-03, AC-05, AC-17: deny rules from every scope; desktop catalog tool is not unknown; unknown rule is', async () => {
  const e = setup();
  writeJson(userFile(), { excludeDynamicSystemPromptSections: true, permissions: { deny: ['WebSearch', 'Artifact', 'Ghost', 'Bash(rm:*)'] } });
  writeJson(scopeFile('local', e.project), { permissions: { deny: ['WebSearch'] } });
  const d = await new ClaudeContextAdapter().discover(e.project, 'user');
  const by = (id: string) => d.items.find((i) => i.id === id)!;
  assert.equal(by('WebSearch').state, 'off');
  assert.deepEqual(by('WebSearch').stateSource.sort(), [userFile(), scopeFile('local', e.project)].sort());
  assert.equal(by('Artifact').state, 'off');
  assert.ok(!by('Artifact').unknownItem);
  assert.equal(by('Ghost').unknownItem, true);
  assert.ok(!d.items.some((i) => i.id.startsWith('Bash(')));
  assert.equal(by('Bash').state, 'on');
});

test('03 AC-04, AC-14: a desktop-only tool comes from the catalog and is never measured by a CLI run', async () => {
  const e = setup();
  const a = new ClaudeContextAdapter();
  const d = await a.discover(e.project, 'user');
  const art = d.items.find((i) => i.id === 'Artifact')!;
  assert.deepEqual([art.surface, art.state, art.tokens, art.tokensSource, art.tokensVersion], ['desktop', 'unknown', 12400, 'catalog-measured', '2.1.332']);
  assert.match(formatList(d, a.capabilities), /\[\?\] Artifact \(desktop only\) {2}~12\.4K \(2\.1\.332\)/);
  await assert.rejects(a.measure(e.project, 'Artifact'), /desktop only/);
});

test('03 AC-06, AC-07, AC-15, 02 AC-33: off adds one deny entry, verify sees it leave, on removes it with no allow rule', async () => {
  const e = setup();
  const a = new ClaudeContextAdapter();
  const before = fs.readFileSync(userFile(), 'utf8');
  const d = await a.discover(e.project, 'user');
  const read = d.items.find((i) => i.id === 'Read')!;
  const plan = a.plan([{ item: read, to: 'off' }], 'user', e.project);
  assert.equal(plan.steps.length, 1);
  assert.match(planText(plan), /\+ .*"Read"/);
  a.apply(plan);
  const j = JSON.parse(fs.readFileSync(userFile(), 'utf8'));
  assert.deepEqual(j.permissions, { deny: ['Read'] });
  assert.equal(j.excludeDynamicSystemPromptSections, true);
  const v = await a.verify([{ item: read, to: 'off' }], d, e.project, 'user');
  assert.equal(v.rows[0].result, 'now off');
  assert.equal(v.totalBefore! - v.totalAfter!, 600);
  assert.match(v.note, /sessions started from now on/);
  const d2 = await a.discover(e.project, 'user');
  const back = a.plan([{ item: d2.items.find((i) => i.id === 'Read')!, to: 'on' }], 'user', e.project);
  a.apply(back);
  const j2 = JSON.parse(fs.readFileSync(userFile(), 'utf8'));
  assert.deepEqual(j2.permissions, { deny: [] });
  assert.ok(!('allow' in j2.permissions));
  assert.notEqual(before, fs.readFileSync(userFile(), 'utf8'));
});

test('03 AC-08: built-in plugins and skills are not switchable', async () => {
  const e = setup();
  const a = new ClaudeContextAdapter();
  const d = await a.discover(e.project, 'user');
  const s = new ContextScreen(d, a, e.project, 'user');
  for (const id of ['core', 'kit:plan']) {
    s.cursor = s.find(id);
    await s.key({ name: 'space', sequence: ' ' });
  }
  assert.equal(s.pending.size, 0);
});

test('03 AC-09, 02 AC-31: turning a tool on is refused while another scope denies it', async () => {
  const e = setup();
  writeJson(userFile(), { permissions: { deny: ['Read'] } });
  writeJson(scopeFile('local', e.project), { permissions: { deny: ['Read'] } });
  writeJson(scopeFile('project', e.project), { permissions: { deny: ['Read'] } });
  const a = new ClaudeContextAdapter();
  const d = await a.discover(e.project, 'project');
  const plan = a.plan([{ item: d.items.find((i) => i.id === 'Read')!, to: 'on' }], 'project', e.project);
  assert.equal(plan.steps.length, 0);
  assert.match(plan.refusals[0], new RegExp(`still switched off in .*${path.basename(userFile())}`));
  assert.ok(plan.refusals[0].includes(scopeFile('local', e.project)));
  assert.throws(() => a.apply(plan), /save refused/);
});

test('03 AC-19, 02 AC-32: a plugin switch below the deciding scope is refused; a plugin can be turned off', async () => {
  const e = setup();
  writeJson(scopeFile('project', e.project), { enabledPlugins: { 'kit@market': true } });
  const a = new ClaudeContextAdapter();
  const d = await a.discover(e.project, 'user');
  const kit = d.items.find((i) => i.id === 'kit@market')!;
  const refused = a.plan([{ item: kit, to: 'off' }], 'user', e.project);
  assert.match(refused.refusals[0], /decided by .*\.claude[\\/]settings\.json/);
  const ok = a.plan([{ item: kit, to: 'off' }], 'local', e.project);
  a.apply(ok);
  const d2 = await a.discover(e.project, 'local');
  assert.equal(d2.items.find((i) => i.id === 'kit@market')!.state, 'off');
  assert.ok(!d2.items.some((i) => i.id === 'kit:plan'));
});

test('02 AC-27: a project-scope save adds only the switch entry', async () => {
  const e = setup();
  const a = new ClaudeContextAdapter();
  const d = await a.discover(e.project, 'project');
  const listing = () => fs.readdirSync(e.project, { recursive: true }).map(String).sort();
  const before = listing();
  a.apply(a.plan([{ item: d.items.find((i) => i.id === 'mcp__docs')!, to: 'off' }], 'project', e.project));
  assert.deepEqual(listing(), [...before, '.claude', path.join('.claude', 'settings.json')].sort());
  assert.deepEqual(JSON.parse(fs.readFileSync(scopeFile('project', e.project), 'utf8')), { permissions: { deny: ['mcp__docs'] } });
  const d2 = await a.discover(e.project, 'project');
  assert.equal(d2.items.find((i) => i.id === 'mcp__docs')!.state, 'off');
  assert.ok(!d2.items.some((i) => i.id === 'mcp__docs__read'));
});

test('02 AC-30: a file changed since it was read is not overwritten', async () => {
  const e = setup();
  const a = new ClaudeContextAdapter();
  const d = await a.discover(e.project, 'user');
  const s = new ContextScreen(d, a, e.project, 'user');
  s.cursor = s.find('Read');
  await s.key({ name: 'space', sequence: ' ' });
  await s.key({ name: 'return' });
  writeJson(userFile(), { excludeDynamicSystemPromptSections: true, theirs: 1 });
  await s.key({ sequence: 'y' });
  assert.match(s.message, /changed since it was read/);
  assert.equal(JSON.parse(fs.readFileSync(userFile(), 'utf8')).theirs, 1);
  assert.equal(s.pending.size, 0);
});

test('02 AC-34: a desktop-only change is reported as not verifiable from the CLI', async () => {
  const e = setup();
  const a = new ClaudeContextAdapter();
  const d = await a.discover(e.project, 'user');
  const art = d.items.find((i) => i.id === 'Artifact')!;
  a.apply(a.plan([{ item: art, to: 'off' }], 'user', e.project));
  const v = await a.verify([{ item: art, to: 'off' }], d, e.project, 'user');
  assert.equal(v.rows[0].result, 'written, not verifiable from the CLI');
});

test('02 AC-39: an invalid configuration file is shown read-only', async () => {
  const e = setup();
  fs.mkdirSync(path.join(e.project, '.claude'), { recursive: true });
  fs.writeFileSync(scopeFile('project', e.project), '{ not json');
  const a = new ClaudeContextAdapter();
  const d = await a.discover(e.project, 'project');
  assert.match(formatList(d, a.capabilities), /read-only: .*settings\.json: /);
  const plan = a.plan([{ item: d.items.find((i) => i.id === 'Read')!, to: 'off' }], 'project', e.project);
  assert.match(plan.refusals[0], /is not valid .*read-only/);
  assert.equal(plan.steps.length, 0);
});

test('03 AC-10: excludeDynamicSystemPromptSections is in the settings section with its page', async () => {
  const e = setup();
  const a = new ClaudeContextAdapter();
  const d = await a.discover(e.project, 'user');
  const rows = buildRows(d);
  const rule = rows.findIndex((r) => r.type === 'rule');
  const idx = rows.findIndex((r) => r.item?.id === 'excludeDynamicSystemPromptSections');
  assert.ok(idx >= 0 && idx < rule);
  const it = rows[idx].item!;
  assert.match(it.summary, /per-machine parts of the system prompt/);
  assert.match(it.effect!, /default-prompt mode/);
  assert.ok(fs.existsSync(path.join(REPO, it.docs!)));
});

test('03 AC-11, AC-13: a CLI tool is sized by both category drops and kept per version', async () => {
  const e = setup();
  const a = new ClaudeContextAdapter();
  const d = await a.measure(e.project);
  const ws = d.items.find((i) => i.id === 'WebSearch')!;
  const bash = d.items.find((i) => i.id === 'Bash')!;
  assert.deepEqual([bash.tokens, bash.tokensSource, ws.tokens, ws.deferredTokens], [800, 'measured-diff', 0, 235]);
  const runs = e.calls().filter((c) => c.args.some((x) => x.startsWith('--disallowedTools=')));
  assert.equal(runs.length, 3);
  const again = await a.discover(e.project, 'user');
  assert.equal(again.items.find((i) => i.id === 'Bash')!.tokens, 800);
  process.env.FAKE_VERSION = '2.1.400';
  try {
    const newer = await a.discover(e.project, 'user');
    assert.equal(newer.items.find((i) => i.id === 'Bash')!.tokensSource, 'unknown');
  } finally {
    delete process.env.FAKE_VERSION;
  }
});

test('03 AC-16: a connecting MCP server is marked and the total flagged', async () => {
  const e = setup();
  process.env.FAKE_CTX_CONNECTING = '1';
  try {
    const d = await new ClaudeContextAdapter().discover(e.project, 'user');
    const srv = d.items.find((i) => i.id === 'mcp__docs')!;
    assert.equal(srv.note, 'pending');
    assert.equal(srv.tokens, null);
    assert.match(d.totalNote!, /still connecting; the total may be low/);
  } finally {
    delete process.env.FAKE_CTX_CONNECTING;
  }
});

test('02 AC-01 via the CLI: --list against the fake engine writes nothing', () => {
  const e = setup();
  const before = fs.readFileSync(userFile(), 'utf8');
  const r = e.cli(['context', '--list', '--project', e.project]);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /^claude 2\.1\.332, scope user/);
  assert.match(r.stdout, /Settings\n {2}\[x\] excludeDynamicSystemPromptSections/);
  assert.equal(fs.readFileSync(userFile(), 'utf8'), before);
  assert.ok(!fs.existsSync(path.join(e.project, '.claude')));
});
