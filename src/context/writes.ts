/** FR-07: safe two-way writes. Backups live in faber-cache's host-local data folder, never in the project. */
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { spawnSync } from 'node:child_process';
import { cacheHome } from '../config.js';
import { CacheError } from '../core.js';
import { Plan, Step } from './model.js';

export function backupDir(home = cacheHome()): string {
  return path.join(home, 'context', 'backups');
}

/** Copy `file` (if it exists) to the backup folder, named by a hash of its path and the time. */
export function backup(file: string, home = cacheHome()): string | null {
  if (!fs.existsSync(file)) return null;
  const dir = backupDir(home);
  fs.mkdirSync(dir, { recursive: true });
  const hash = crypto.createHash('sha256').update(path.resolve(file)).digest('hex').slice(0, 16);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dest = path.join(dir, `${hash}-${stamp}-${path.basename(file)}`);
  fs.copyFileSync(file, dest);
  return dest;
}

export function readRaw(file: string): string | null {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

export type Json = Record<string, unknown>;

/** Parse a settings file; null content is an empty object. Throws with the parse error. */
export function parseSettings(raw: string | null): Json {
  if (raw === null || !raw.trim()) return {};
  const v = JSON.parse(raw) as unknown;
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('not a JSON object');
  return v as Json;
}

/** Serialize keeping key order; keeps the file's indent and trailing newline when it had them. */
export function serialize(obj: Json, original: string | null): string {
  const indentMatch = original?.match(/^\{\s*\n([ \t]+)"/);
  const indent = indentMatch ? indentMatch[1] : 2;
  const text = JSON.stringify(obj, null, indent);
  return original === null || original.endsWith('\n') ? `${text}\n` : text;
}

/** A small line diff: removed lines with `-`, added with `+`, unchanged context omitted. */
export function lineDiff(before: string | null, after: string): string {
  const a = (before ?? '').split('\n');
  const b = after.split('\n');
  // Longest common subsequence on lines; settings files are small.
  const n = a.length;
  const m = b.length;
  const lcs: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  const out: string[] = [];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      i++;
      j++;
    } else if (j < m && (i >= n || lcs[i][j + 1] >= lcs[i + 1][j])) out.push(`+ ${b[j++]}`);
    else out.push(`- ${a[i++]}`);
  }
  return out.filter((l) => l.trim() !== '+' && l.trim() !== '-').join('\n');
}

export function fileEdit(file: string, before: string | null, after: string): Step {
  return { type: 'file-edit', file, before, after, diff: lineDiff(before, after) };
}

/**
 * FR-07.3, FR-07.5: run each step in order. A file edit is refused when the file changed since it was
 * read; every target is backed up first; a failed command restores its target and stops.
 */
export function applyPlan(plan: Plan, home = cacheHome()): { backups: string[] } {
  if (plan.refusals.length) throw new CacheError(`save refused: ${plan.refusals.join('; ')}`);
  const backups: string[] = [];
  for (const step of plan.steps) {
    if (step.type === 'file-edit') {
      const now = readRaw(step.file);
      if (now !== step.before) throw new StaleFileError(step.file);
      const b = backup(step.file, home);
      if (b) backups.push(b);
      fs.mkdirSync(path.dirname(step.file), { recursive: true });
      const tmp = `${step.file}.${process.pid}.faber-tmp`;
      fs.writeFileSync(tmp, step.after);
      fs.renameSync(tmp, step.file);
      continue;
    }
    const b = backup(step.file, home);
    if (b) backups.push(b);
    const r = spawnSync(step.command[0], step.command.slice(1), { encoding: 'utf8' });
    if (r.error || r.status !== 0) {
      if (b) fs.copyFileSync(b, step.file);
      const msg = (r.stderr || r.stdout || (r.error ? String(r.error) : '')).trim();
      throw new CacheError(`${step.display} failed${msg ? `: ${msg}` : ''}; ${b ? `${step.file} restored from its backup` : 'nothing to restore'}; later steps not run`);
    }
  }
  return { backups };
}

export class StaleFileError extends CacheError {
  constructor(readonly file: string) {
    super(`save refused: ${file} changed since it was read; reloaded`);
  }
}
