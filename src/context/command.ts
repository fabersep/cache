/** FR-01: `faber-cache context`. */
import { CacheError } from '../core.js';
import { AgyContextAdapter } from '../engines/agy-context.js';
import { ClaudeContextAdapter } from '../engines/claude-context.js';
import { Adapter, SCOPES, SURFACES, Scope, Surface, formatList, noAdapter, toJson } from './model.js';
import { ContextScreen, runScreen } from './screen.js';

export interface ContextOptions {
  engine?: string;
  scope?: string;
  surface?: string;
  project: string;
  list?: boolean;
  json?: boolean;
  /** `true` for every unknown size, or an item name. */
  measure?: string | true;
  liveTools?: boolean;
  timeoutSec?: number;
  tty?: boolean;
}

export function adapterFor(engine: string): Adapter {
  if (engine === 'claude') return new ClaudeContextAdapter();
  if (engine === 'agy') return new AgyContextAdapter();
  throw noAdapter(engine);
}

export async function runContext(o: ContextOptions, out: (s: string) => void = console.log, adapter?: Adapter): Promise<number> {
  const engine = o.engine ?? 'claude';
  const a = adapter ?? adapterFor(engine);
  const scope = (o.scope ?? 'user') as Scope;
  if (!SCOPES.includes(scope)) throw new CacheError(`--scope must be one of ${SCOPES.join(', ')}`);
  if (!a.capabilities.scopes.includes(scope)) {
    const label = a.engine === 'agy' ? 'Antigravity' : a.engine;
    throw new CacheError(`context: ${scope} scope is not supported for ${label} (supports only the ${a.capabilities.scopes.join(', ')} scope${a.capabilities.scopes.length > 1 ? 's' : ''})`);
  }
  const surface = (o.surface ?? 'all') as 'all' | Surface;
  if (surface !== 'all' && !SURFACES.includes(surface)) throw new CacheError('--surface must be all, cli or desktop');
  if (o.timeoutSec !== undefined && (!Number.isFinite(o.timeoutSec) || o.timeoutSec <= 0)) {
    throw new CacheError('--timeout must be a positive number of seconds');
  }
  if (o.liveTools && !a.capabilities.liveProbe) {
    throw new CacheError(`context: live tool probing is not supported for ${a.engine}`);
  }

  let d;
  if (o.measure !== undefined) {
    if (!a.measure || !a.capabilities.canMeasure) throw new CacheError(`context: ${a.engine} sizes cannot be measured`);
    d = await a.measure(o.project, o.measure === true ? undefined : o.measure, { timeoutSec: o.timeoutSec });
  } else {
    d = await a.discover(o.project, scope, { liveTools: o.liveTools, timeoutSec: o.timeoutSec });
  }
  if (o.json) {
    out(JSON.stringify(toJson(d), null, 2));
    return 0;
  }
  if (o.list || !o.tty || o.measure !== undefined) {
    out(formatList(d, a.capabilities, surface, scope));
    return 0;
  }
  await runScreen(new ContextScreen(d, a, o.project, scope, surface, o.timeoutSec));
  return 0;
}
