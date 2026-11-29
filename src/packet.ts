import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Config, DEFAULT_PACKET, expandHome, projectConfig } from './config.js';
import { HygieneFinding, scanHygiene } from './hygiene.js';

export const READY_LINE = 'Reply with the single word: ready';

export interface PacketFile {
  /** The name as configured (relative or `~/`), never an absolute machine path. */
  label: string;
  bytes: number;
  sha: string;
  content: string;
}

export interface Packet {
  files: PacketFile[];
  /** The packet as the first message, without the ready line or a task. */
  text: string;
  bytes: number;
}

export class PacketError extends Error {
  constructor(message: string, readonly details: string[] = []) {
    super(details.length ? `${message}\n${details.map((d) => `  ${d}`).join('\n')}` : message);
  }
}

export function sha256(text: string): string {
  return crypto.createHash('sha256').update(text).digest('hex');
}

/**
 * The project's packet: its files in order (FR-01.1), refused when over the size limit or when a
 * file holds a secret or a machine path (FR-01.5, FR-10.1). Nothing is sent before this passes.
 */
export function buildPacket(config: Config, projectDir: string): Packet {
  const configured = projectConfig(config, projectDir).packet;
  const names = configured ?? DEFAULT_PACKET;
  const files: PacketFile[] = [];
  for (const label of names) {
    const full = path.resolve(projectDir, expandHome(label));
    let content: string;
    try {
      content = fs.readFileSync(full, 'utf8');
    } catch {
      if (configured) throw new PacketError(`packet file not found: ${label}`);
      continue;
    }
    files.push({ label, bytes: Buffer.byteLength(content), sha: sha256(content), content });
  }
  if (files.length === 0) throw new PacketError('the packet is empty: no packet file was found');

  const bytes = files.reduce((n, f) => n + f.bytes, 0);
  if (bytes > config.limits.maxPacketBytes) {
    throw new PacketError(
      `packet is ${bytes} bytes, over the limit of ${config.limits.maxPacketBytes}`,
      files.map((f) => `${f.label}: ${f.bytes} bytes`),
    );
  }

  const findings: string[] = [];
  for (const f of files) {
    for (const h of scanHygiene(f.content)) findings.push(formatFinding(f.label, h));
  }
  if (findings.length) throw new PacketError('packet refused by the secret and machine-path scan', findings);

  const text = files.map((f) => `===== ${f.label} =====\n${f.content.trimEnd()}\n`).join('\n');
  return { files, text, bytes };
}

function formatFinding(label: string, h: HygieneFinding): string {
  return `${label} line ${h.line} [${h.category}/${h.pattern}]: ${h.redactedSnippet}`;
}

/** The base's first message: the packet, then the fixed ready line. */
export function baseMessage(packet: Packet): string {
  return `${packet.text}\n${READY_LINE}`;
}

/** A run with no base: the packet in front of the task, in one message. */
export function packetInFront(packet: Packet, task: string): string {
  return `${packet.text}\n${task}`;
}
