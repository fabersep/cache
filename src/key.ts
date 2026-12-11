import { sha256, Packet } from './packet.js';

/** Everything that changes the engine's prefix on the fork/prefix route (FR-01.4). Any change gives a new key. */
export interface KeyParts {
  engine: string;
  engineVersion: string;
  model: string;
  mode: string;
  profile: string;
  tools: string[] | null;
  permissionMode: string | null;
  settingSources: string;
  excludeDynamic: boolean;
  systemPromptSha: string | null;
}

/** Cache key fields for the system-prompt route (feature 05 FR-09.1). */
export interface SystemPromptKeyParts {
  route: 'system-prompt';
  engine: string;
  engineVersion: string;
  model: string;
  packetHash: string;
  profile: string;
  tools: string[] | null;
  permissionMode: string | null;
  settingsFingerprint: string;
  /** Hashed active login when reported by Claude Code, else null (R-08). */
  login: string | null;
}

export function keyParts(parts: KeyParts, packet: Packet): Record<string, unknown> {
  return { ...parts, packet: packet.files.map((f) => `${f.label}:${f.sha}`) };
}

export function keyOf(parts: KeyParts, packet: Packet): string {
  return sha256(JSON.stringify(keyParts(parts, packet))).slice(0, 20);
}

export function systemPromptKeyOf(parts: SystemPromptKeyParts): string {
  return sha256(JSON.stringify(parts)).slice(0, 20);
}

/** Name which key parts changed between two consecutive system-prompt keys (FR-02.6, FR-09.1). */
export function diffSystemPromptKeyParts(
  prev: Partial<SystemPromptKeyParts>,
  curr: Partial<SystemPromptKeyParts>,
): string[] {
  const changed: string[] = [];
  if (prev.model !== curr.model) changed.push('model');
  if (prev.engineVersion !== curr.engineVersion) changed.push('version');
  if (prev.packetHash !== curr.packetHash) changed.push('packet');
  const prevTools = JSON.stringify([prev.tools ?? null, prev.permissionMode ?? null]);
  const currTools = JSON.stringify([curr.tools ?? null, curr.permissionMode ?? null]);
  if (prevTools !== currTools) changed.push('tools');
  if (prev.settingsFingerprint !== curr.settingsFingerprint) changed.push('settings');
  if (prev.login !== curr.login) changed.push('login');
  return changed;
}
