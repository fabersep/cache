import { sha256, Packet } from './packet.js';

/** Everything that changes the engine's prefix (FR-01.4). Any change gives a new key. */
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

export function keyParts(parts: KeyParts, packet: Packet): Record<string, unknown> {
  return { ...parts, packet: packet.files.map((f) => `${f.label}:${f.sha}`) };
}

export function keyOf(parts: KeyParts, packet: Packet): string {
  return sha256(JSON.stringify(keyParts(parts, packet))).slice(0, 20);
}
