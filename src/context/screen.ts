/** FR-05: the interactive screen. The state machine is pure; `runScreen` wires it to a TTY. */
import * as readline from 'node:readline';
import { CacheError } from '../core.js';
import {
  Adapter,
  Discovery,
  Item,
  Pending,
  Plan,
  Row,
  Scope,
  Surface,
  buildRows,
  explain,
  footerTotals,
  planText,
  rowLine,
  verifyText,
} from './model.js';
import { StaleFileError } from './writes.js';

export interface Key {
  name?: string;
  sequence?: string;
  ctrl?: boolean;
}

type Mode = 'list' | 'plan' | 'help' | 'filter' | 'quit' | 'done';

export class ContextScreen {
  pending = new Pending();
  cursor = 0;
  mode: Mode = 'list';
  filter = '';
  message = '';
  plan: Plan | null = null;

  constructor(
    public discovery: Discovery,
    readonly adapter: Adapter,
    readonly project: string,
    readonly scope: Scope,
    public surface: 'all' | Surface = 'all',
    readonly timeoutSec?: number,
  ) {}

  rows(): Row[] {
    const rows = buildRows(this.discovery, this.surface);
    if (!this.filter) return rows;
    const f = this.filter.toLowerCase();
    return rows.filter((r) => r.type !== 'item' || r.item!.name.toLowerCase().includes(f));
  }

  itemRows(): Row[] {
    return this.rows().filter((r) => r.type === 'item');
  }

  current(): Item | undefined {
    return this.itemRows()[this.cursor]?.item;
  }

  find(name: string): number {
    return this.itemRows().findIndex((r) => r.item!.name === name || r.item!.id === name);
  }

  /** Handle one key; returns true when the screen should close. */
  async key(k: Key): Promise<boolean> {
    const ch = k.sequence ?? '';
    if (k.ctrl && k.name === 'c') return true;
    if (this.mode === 'filter') {
      if (k.name === 'return' || k.name === 'escape') this.mode = 'list';
      else if (k.name === 'backspace') this.filter = this.filter.slice(0, -1);
      else if (ch && ch.length === 1 && ch >= ' ') this.filter += ch;
      this.cursor = 0;
      return false;
    }
    if (this.mode === 'help') {
      this.mode = 'list';
      return false;
    }
    if (this.mode === 'quit') {
      if (ch === 'y') return true;
      this.mode = 'list';
      return false;
    }
    if (this.mode === 'plan') {
      if (ch === 'y' && this.plan && !this.plan.refusals.length) await this.save();
      else {
        this.mode = 'list';
        this.message = '';
      }
      return false;
    }
    if (this.mode === 'done') {
      this.mode = 'list';
      return false;
    }
    const n = this.itemRows().length;
    switch (k.name) {
      case 'up':
        this.cursor = Math.max(0, this.cursor - 1);
        return false;
      case 'down':
        this.cursor = Math.min(n - 1, this.cursor + 1);
        return false;
      case 'space': {
        const it = this.current();
        if (it) this.pending.toggle(it);
        return false;
      }
      case 'return':
        if (!this.pending.size) {
          this.message = 'nothing to save';
          return false;
        }
        this.plan = this.adapter.plan(this.pending.changes(), this.scope, this.project);
        this.mode = 'plan';
        return false;
    }
    if (ch === ' ') {
      const it = this.current();
      if (it) this.pending.toggle(it);
    } else if (ch === '/') {
      this.mode = 'filter';
      this.filter = '';
    } else if (ch === '?') this.mode = 'help';
    else if (ch === 'q') {
      if (this.pending.size) this.mode = 'quit';
      else return true;
    }
    return false;
  }

  async save(): Promise<void> {
    const changes = this.pending.changes();
    const opts = this.timeoutSec !== undefined ? { timeoutSec: this.timeoutSec } : undefined;
    try {
      this.adapter.apply(this.plan!);
    } catch (e) {
      if (e instanceof StaleFileError) {
        this.message = e.message;
        this.discovery = await this.adapter.discover(this.project, this.scope, opts);
        this.pending.clear();
        this.mode = 'done';
        return;
      }
      throw e;
    }
    const report = await this.adapter.verify(changes, this.discovery, this.project, this.scope, opts);
    this.message = verifyText(report, this.adapter.capabilities);
    this.discovery = await this.adapter.discover(this.project, this.scope, opts);
    this.pending.clear();
    this.mode = 'done';
  }

  render(height = 40): string {
    const caps = this.adapter.capabilities;
    const d = this.discovery;
    const head = [`faber-cache context: ${d.engine} ${d.engineVersion}, scope ${this.scope}, view ${this.surface}${this.filter ? `, filter "${this.filter}"` : ''}`];
    for (const [file, err] of Object.entries(d.invalidFiles)) head.push(`read-only: ${file}: ${err}`);
    if (this.mode === 'help') return [...head, '', 'up/down move   space toggle   enter save   / filter   ? keys   q quit', '', 'any key: back'].join('\n');
    if (this.mode === 'plan' && this.plan) {
      const tail = this.plan.refusals.length ? 'any key: back' : 'y: save   any other key: back';
      return [...head, '', planText(this.plan), '', tail].join('\n');
    }
    const lines: string[] = [];
    const items = this.itemRows();
    const cur = items[this.cursor]?.item;
    for (const r of this.rows()) {
      if (r.type === 'rule') lines.push('─'.repeat(40));
      else if (r.type === 'heading') lines.push(`${r.text}${r.total !== undefined ? `  ${r.total ?? '?'}` : ''}`);
      else {
        const st = this.pending.stateOf(r.item!);
        const pointer = r.item === cur ? '>' : ' ';
        let text = `${pointer}${'  '.repeat(r.depth)}${rowLine(r.item!, caps, st.state, st.changed)}`;
        if (r.item!.switchable !== true) text = `\x1b[2m${text}\x1b[0m`;
        lines.push(text);
      }
    }
    // Keep the cursor in view.
    const body = Math.max(5, height - 7);
    const curLine = lines.findIndex((l) => l.startsWith('>'));
    const start = Math.max(0, Math.min(curLine - Math.floor(body / 2), lines.length - body));
    const view = lines.slice(start, start + body);
    const f = footerTotals(d, this.pending.changes());
    const prefix = d.baseTotalEstimated ? '~' : '';
    const nowStr = f.now === null ? '?' : `${prefix}${f.now}`;
    const afterStr = f.after === null ? '?' : `${prefix}${f.after}`;
    const footer = `base ${nowStr} now, ${afterStr} after${d.totalNote ? ` (${d.totalNote})` : ''}${f.desktopSaving ? `; desktop-only saving ~${f.desktopSaving}` : ''}${this.pending.size ? `; ${this.pending.size} unsaved` : ''}`;
    const out = [...head, ...view, '', cur ? explain(cur, caps) : '', footer];
    if (this.mode === 'quit') out.push('unsaved changes: quit anyway? y/n');
    if (this.message) out.push(this.message);
    return out.join('\n');
  }
}

/** Run the screen on the process TTY until the developer quits. */
export async function runScreen(screen: ContextScreen): Promise<void> {
  const input = process.stdin;
  if (!input.isTTY) throw new CacheError('context: the interactive screen needs a terminal');
  readline.emitKeypressEvents(input);
  input.setRawMode(true);
  const draw = () => process.stdout.write(`\x1b[2J\x1b[H${screen.render(process.stdout.rows || 40)}\n`);
  draw();
  await new Promise<void>((resolve, reject) => {
    let busy = false;
    const onKey = (_s: string, k: Key) => {
      if (busy) return;
      busy = true;
      screen.key(k).then(
        (close) => {
          busy = false;
          if (close) {
            input.off('keypress', onKey);
            input.setRawMode(false);
            input.pause();
            resolve();
          } else draw();
        },
        (e) => {
          input.off('keypress', onKey);
          input.setRawMode(false);
          input.pause();
          reject(e);
        },
      );
    };
    input.on('keypress', onKey);
  });
}
