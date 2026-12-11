import * as fs from 'node:fs';
import * as path from 'node:path';
import { withLockSync } from './lock.js';

export interface BaseEntry {
  key: string;
  project: string;
  profile: string;
  mode: string;
  engine: string;
  engineVersion: string;
  model: string;
  baseSession: string;
  /** The session tasks fork: the warm-up when the mode needs one, else null (fork the base). */
  warmSession: string | null;
  created: number;
  lastRead: number;
  uses: number;
  /** The reference first-request prefix for the read share (FR-09.2). */
  refPrefix: number;
  /** What the key was made of, for `doctor` (FR-09.4). */
  parts: Record<string, unknown>;
}

export interface PrintedOpenRecord {
  packetHash: string;
  packetFile: string;
  at: number;
}

interface RegistryFile {
  bases: Record<string, BaseEntry>;
  /** First no-base call per key, for the second-call rule (FR-04.4). */
  seen: Record<string, number>;
  /** Last `open --print` packet hash per project, so `status` can flag outdated printed commands (FR-02.4). */
  printed: Record<string, PrintedOpenRecord>;
}

/** The host-local registry (FR-03.1), written atomically under its own lock. */
export class Registry {
  readonly file: string;
  readonly lockFile: string;

  constructor(readonly home: string) {
    this.file = path.join(home, 'registry.json');
    this.lockFile = path.join(home, 'locks', 'registry.lock');
  }

  keyLock(key: string): string {
    return path.join(this.home, 'locks', `${key}.lock`);
  }

  load(): RegistryFile {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8')) as Partial<RegistryFile>;
      return { bases: raw.bases ?? {}, seen: raw.seen ?? {}, printed: raw.printed ?? {} };
    } catch {
      return { bases: {}, seen: {}, printed: {} };
    }
  }

  get(key: string): BaseEntry | undefined {
    return this.load().bases[key];
  }

  private update(change: (data: RegistryFile) => void): void {
    withLockSync(this.lockFile, () => {
      const data = this.load();
      change(data);
      fs.mkdirSync(this.home, { recursive: true });
      const tmp = `${this.file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(data, null, 1) + '\n');
      fs.renameSync(tmp, this.file);
    });
  }

  put(entry: BaseEntry): void {
    this.update((d) => {
      d.bases[entry.key] = entry;
      delete d.seen[entry.key];
    });
  }

  touch(key: string, now: number, used = true): void {
    this.update((d) => {
      const e = d.bases[key];
      if (!e) return;
      e.lastRead = now;
      if (used) e.uses += 1;
    });
  }

  /** Replace an entry the engine can no longer resume; the next build overwrites it. */
  forget(key: string): void {
    this.update((d) => {
      delete d.bases[key];
    });
  }

  markSeen(key: string, now: number): void {
    this.update((d) => {
      d.seen[key] = now;
    });
  }

  seenAt(key: string): number | undefined {
    return this.load().seen[key];
  }

  recordPrinted(project: string, entry: PrintedOpenRecord): void {
    this.update((d) => {
      d.printed[project] = entry;
    });
  }

  lastPrinted(project: string): PrintedOpenRecord | undefined {
    return this.load().printed[project];
  }
}
