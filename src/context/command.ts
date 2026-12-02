/** FR-01: `faber-cache context`. */
import { CacheError } from '../core.js';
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
  tty?: boolean;
}

export function adapterFor(engine: string): Adapter {
  if (engine === 'claude') return new ClaudeContextAdapter();
  throw noAdapter(engine);
}

export async function runContext(o: ContextOptions, out: (s: string) => void = console.log, adapter?: Adapter): Promise<number> {
  const engine = o.engine ?? 'claude';
  const a = adapter ?? adapterFor(engine);
  const scope = (o.scope ?? 'user') as Scope;
  if (!SCOPES.includes(scope)) throw new CacheError(`--scope must be one of ${SCOPES.join(', ')}`);
  if (!a.capabilities.scopes.includes(scope)) throw new CacheError(`context: ${a.engine} supports only the ${a.capabilities.scopes.join(', ')} scope${a.capabilities.scopes.length > 1 ? 's' : ''}`);
  const surface = (o.surface ?? 'all') as 'all' | Surface;
  if (surface !== 'all' && !SURFACES.includes(surface)) throw new CacheError('--surface must be all, cli or desktop');

  let d;
  if (o.measure !== undefined) {
    if (!a.measure || !a.capabilities.canMeasure) throw new CacheError(`context: ${a.engine} sizes cannot be measured`);
    d = await a.measure(o.project, o.measure === true ? undefined : o.measure);
  } else {
    d = await a.discover(o.project, scope);
  }
  if (o.json) {
    out(JSON.stringify(toJson(d), null, 2));
    return 0;
  }
  if (o.list || !o.tty || o.measure !== undefined) {
    out(formatList(d, a.capabilities, surface, scope));
    return 0;
  }
  await runScreen(new ContextScreen(d, a, o.project, scope, surface));
  return 0;
}
