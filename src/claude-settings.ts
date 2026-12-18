import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

function claudeSettingsFiles(projectDir: string): string[] {
  const configDir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  const files = [
    path.join(configDir, 'settings.json'),
    path.join(projectDir, '.claude', 'settings.json'),
    path.join(projectDir, '.claude', 'settings.local.json'),
  ];
  if (process.env.FABER_CACHE_CLAUDE_MANAGED) {
    files.push(process.env.FABER_CACHE_CLAUDE_MANAGED);
  }
  return files;
}

// Lowest priority first. Read only the settings layers available to this process.
export function* claudeSettings(projectDir: string): Generator<Record<string, unknown>> {
  for (const file of claudeSettingsFiles(projectDir)) {
    let raw: unknown;
    try {
      raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      continue;
    }
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) yield raw as Record<string, unknown>;
  }
}

export const SHORT_CACHE_REASON = 'a five-minute cache expires before the 50-minute ping';
export const FIVE_MINUTES_MS = 5 * 60_000;

/** Detect explicit overrides only. Billing and the provider's effective default can be unknown. */
export function promptCacheTtl(projectDir: string, env: NodeJS.ProcessEnv = process.env): '5m' | '1h' | null {
  let ttl: unknown;
  let envTtl: unknown;
  let force: unknown;
  for (const layer of claudeSettings(projectDir)) {
    if (layer.promptCacheTtl !== undefined) ttl = layer.promptCacheTtl;
    if (layer.env && typeof layer.env === 'object') {
      const layerEnv = layer.env as Record<string, unknown>;
      envTtl = layerEnv.CLAUDE_CODE_PROMPT_CACHE_TTL ?? envTtl;
      force = layerEnv.FORCE_PROMPT_CACHING_5M ?? force;
    }
  }
  if ((env.FORCE_PROMPT_CACHING_5M ?? force) === '1') return '5m';
  const override = env.CLAUDE_CODE_PROMPT_CACHE_TTL ?? envTtl;
  if (override === '1h' || override === '5m') return override;
  return ttl === '1h' || ttl === '5m' ? ttl : null;
}

export function fiveMinuteCache(projectDir: string): boolean {
  return promptCacheTtl(projectDir) === '5m';
}
