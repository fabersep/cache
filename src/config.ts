import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

/** A tool profile: the tools, permission mode and settings a run gets (FR-01.2). */
export interface Profile {
  /** Built-in tool names; null means the engine's own default tool set. */
  tools: string[] | null;
  /** The engine's permission mode; null leaves it to the engine. */
  permissionMode: string | null;
}

export interface ProjectConfig {
  /** Packet files in order, relative to the project folder or starting with `~/`. */
  packet?: string[];
  /** The profile headless CLI runs use when none is given. */
  profile?: string;
  /** Extra profiles; only these may name a permission-bypass mode (FR-10.2). */
  profiles?: Record<string, Profile>;
  model?: string;
}

export interface Limits {
  maxPacketBytes: number;
  lockWaitSec: number;
  parallel: number;
  mcpMaxTasks: number;
  mcpMaxTurns: number;
  mcpTimeoutSec: number;
}

export interface Config {
  model: string;
  lifetimeMin: number;
  marginMin: number;
  bar: number;
  /** Daily update check and notices (feature 13 FR-06.2); true by default. */
  updateCheck?: boolean;
  limits: Limits;
  projects: Record<string, ProjectConfig>;
}

export const READ_ONLY = 'read-only';
export const BYPASS_MODE = 'bypassPermissions';

export const BUILTIN_PROFILES: Record<string, Profile> = {
  [READ_ONLY]: { tools: ['Read', 'Glob', 'Grep'], permissionMode: 'dontAsk' },
  card: { tools: ['Read', 'Glob', 'Grep', 'Edit', 'Write', 'Bash'], permissionMode: 'acceptEdits' },
  interactive: { tools: null, permissionMode: null },
};

/** A model alias or full ID; nothing a shell or a config reader could misread. */
export const MODEL_NAME = /^[A-Za-z0-9._\-\[\]]{1,64}$/;

export const DEFAULTS: Config = {
  model: 'sonnet',
  lifetimeMin: 60,
  marginMin: 5,
  bar: 0.9,
  limits: {
    maxPacketBytes: 200_000,
    lockWaitSec: 300,
    parallel: 4,
    mcpMaxTasks: 5,
    mcpMaxTurns: 20,
    mcpTimeoutSec: 600,
  },
  projects: {},
};

export const DEFAULT_MEMORY_INDEX = '~/.config/faber-memory/state/MEMORY.md';

/** Default packet: the memory index, the entry file, master PRD and architecture, when present. */
export const DEFAULT_PACKET = [
  DEFAULT_MEMORY_INDEX,
  'AGENTS.md',
  'CLAUDE.md',
  'docs/master-prd.md',
  'docs/architecture.md',
];

export function cacheHome(): string {
  return process.env.FABER_CACHE_HOME || path.join(os.homedir(), '.faber', 'cache');
}

export function configPath(home = cacheHome()): string {
  return path.join(home, 'config.json');
}

export function loadConfig(home = cacheHome()): Config {
  let raw: Partial<Config> = {};
  try {
    raw = JSON.parse(fs.readFileSync(configPath(home), 'utf8')) as Partial<Config>;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw new Error(`cannot read ${configPath(home)}: ${(err as Error).message}`);
    }
  }
  return {
    ...DEFAULTS,
    ...raw,
    limits: { ...DEFAULTS.limits, ...(raw.limits ?? {}) },
    projects: raw.projects ?? {},
  };
}

export function saveConfig(config: Config, home = cacheHome()): void {
  fs.mkdirSync(home, { recursive: true });
  const file = configPath(home);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(config, null, 2) + '\n');
  fs.renameSync(tmp, file);
}

export function expandHome(p: string): string {
  return p === '~' || p.startsWith('~/') ? path.join(os.homedir(), p.slice(1)) : p;
}

/**
 * The main checkout of a git worktree (the folder holding the repository's `.git` folder); for a
 * folder that is not a worktree, the nearest folder with `.git`; else the folder itself.
 */
export function gitMainCheckoutRoot(projectDir: string): string {
  let dir = projectDir;
  for (;;) {
    const dotGit = path.join(dir, '.git');
    try {
      const st = fs.statSync(dotGit);
      if (st.isDirectory()) return dir;
      const m = /^gitdir:\s*(.+?)\s*$/m.exec(fs.readFileSync(dotGit, 'utf8'));
      const wt = m ? /^(.*)[\\/]\.git[\\/]worktrees[\\/][^\\/]+$/.exec(path.resolve(dir, m[1])) : null;
      return wt ? wt[1] : dir;
    } catch {
      // No .git here: look one folder up.
    }
    const up = path.dirname(dir);
    if (up === dir) return projectDir;
    dir = up;
  }
}

/** A project is named by its folder; the config is keyed by the absolute path. */
export function resolveProject(project: string): string {
  return path.resolve(expandHome(project));
}

export function projectConfig(config: Config, projectDir: string): ProjectConfig {
  return config.projects[projectDir] ?? {};
}

/**
 * The profile for a run. Built-in profiles never bypass permissions; a project profile may only
 * when the project's config names it (FR-10.2). `forceReadOnly` is the MCP path (FR-08.4).
 */
export function resolveProfile(
  config: Config,
  projectDir: string,
  name: string | undefined,
  forceReadOnly = false,
): { name: string; profile: Profile } {
  if (forceReadOnly) return { name: READ_ONLY, profile: BUILTIN_PROFILES[READ_ONLY] };
  const pc = projectConfig(config, projectDir);
  const chosen = name ?? pc.profile ?? READ_ONLY;
  const own = pc.profiles?.[chosen];
  if (own) return { name: chosen, profile: own };
  const builtin = BUILTIN_PROFILES[chosen];
  if (!builtin) throw new Error(`unknown profile "${chosen}"`);
  return { name: chosen, profile: builtin };
}
