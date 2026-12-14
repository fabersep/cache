/**
 * Local OTLP/HTTP JSON telemetry receiver for interactive `open` sessions (feature 05 FR-02.5, R-07).
 * Captures only token usage and session id from `claude_code.api_request` events (`repl_main_thread`),
 * dropping account e-mail and all other personal attributes (SEC-05).
 */
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import { Usage } from './records.js';

const MAX_BODY_BYTES = 2 * 1024 * 1024;

const TELEMETRY_ENV_KEYS = [
  'CLAUDE_CODE_ENABLE_TELEMETRY',
  'OTEL_LOGS_EXPORTER',
  'OTEL_EXPORTER_OTLP_ENDPOINT',
  'OTEL_EXPORTER_OTLP_LOGS_ENDPOINT',
] as const;

function isTelemetryEnabledValue(key: string, val: unknown): boolean {
  if (typeof val !== 'string' && typeof val !== 'number' && typeof val !== 'boolean') return false;
  const s = String(val).trim().toLowerCase();
  if (!s) return false;
  if (key === 'CLAUDE_CODE_ENABLE_TELEMETRY') return s !== '0' && s !== 'false';
  return true;
}

function claudeSettingsFiles(projectDir: string): string[] {
  const configDir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  const files = [
    path.join(configDir, 'settings.json'),
    path.join(projectDir, '.claude', 'settings.json'),
    path.join(projectDir, '.claude', 'settings.local.json'),
  ];
  if (process.env.FABER_CACHE_CLAUDE_MANAGED) files.push(process.env.FABER_CACHE_CLAUDE_MANAGED);
  return files;
}

/**
 * True when the developer already exports Claude Code telemetry (in process env or Claude settings).
 * In that case we must not override their telemetry endpoint; interactive usage stays unknown (R-07).
 */
export function developerExportsTelemetry(projectDir: string, env: NodeJS.ProcessEnv = process.env): boolean {
  for (const key of TELEMETRY_ENV_KEYS) {
    if (isTelemetryEnabledValue(key, env[key])) return true;
  }
  for (const file of claudeSettingsFiles(projectDir)) {
    let raw: unknown;
    try {
      raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      continue;
    }
    if (!raw || typeof raw !== 'object') continue;
    const settingsEnv = (raw as Record<string, unknown>).env;
    if (!settingsEnv || typeof settingsEnv !== 'object' || Array.isArray(settingsEnv)) continue;
    const envObj = settingsEnv as Record<string, unknown>;
    for (const key of TELEMETRY_ENV_KEYS) {
      if (isTelemetryEnabledValue(key, envObj[key])) return true;
    }
  }
  return false;
}

export interface CapturedTelemetry {
  first: Usage | null;
  last: Usage | null;
  total: Usage | null;
  sessionId: string | null;
  lastRequestAt: number | null;
  requests: number;
}

export interface TelemetryReceiver {
  env: Record<string, string>;
  snapshot: () => CapturedTelemetry;
  close: () => Promise<void>;
}

interface OtlpAttr {
  key?: string;
  value?: {
    stringValue?: string;
    intValue?: string | number;
    doubleValue?: number;
  };
}

function attrMap(attrs: unknown): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  if (!Array.isArray(attrs)) return out;
  for (const raw of attrs) {
    if (!raw || typeof raw !== 'object') continue;
    const a = raw as OtlpAttr;
    if (typeof a.key !== 'string' || !a.value || typeof a.value !== 'object') continue;
    if (typeof a.value.stringValue === 'string') out[a.key] = a.value.stringValue;
    else if (typeof a.value.intValue === 'number') out[a.key] = a.value.intValue;
    else if (typeof a.value.intValue === 'string' && a.value.intValue.trim() !== '') {
      const n = Number(a.value.intValue);
      if (Number.isFinite(n)) out[a.key] = n;
    } else if (typeof a.value.doubleValue === 'number' && Number.isFinite(a.value.doubleValue)) {
      out[a.key] = a.value.doubleValue;
    }
  }
  return out;
}

function numAttr(attrs: Record<string, string | number>, ...keys: string[]): number {
  for (const k of keys) {
    const v = attrs[k];
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (typeof v === 'string' && v.trim() !== '') {
      const n = Number(v);
      if (Number.isFinite(n)) return n;
    }
  }
  return 0;
}

/**
 * Parse an OTLP HTTP/JSON logs payload and return only token usage + session id from
 * `claude_code.api_request` events on the main thread (drops email and all other account fields).
 */
export function extractApiRequestEvents(payload: unknown): Array<{ usage: Usage; sessionId: string | null }> {
  if (!payload || typeof payload !== 'object') return [];
  const resourceLogs = (payload as Record<string, unknown>).resourceLogs;
  if (!Array.isArray(resourceLogs)) return [];
  const out: Array<{ usage: Usage; sessionId: string | null }> = [];
  for (const rl of resourceLogs) {
    if (!rl || typeof rl !== 'object') continue;
    const scopeLogs = (rl as Record<string, unknown>).scopeLogs;
    if (!Array.isArray(scopeLogs)) continue;
    for (const sl of scopeLogs) {
      if (!sl || typeof sl !== 'object') continue;
      const logRecords = (sl as Record<string, unknown>).logRecords;
      if (!Array.isArray(logRecords)) continue;
      for (const lr of logRecords) {
        if (!lr || typeof lr !== 'object') continue;
        const rec = lr as Record<string, unknown>;
        const attrs = attrMap(rec.attributes);
        const body = rec.body && typeof rec.body === 'object' ? (rec.body as Record<string, unknown>).stringValue : undefined;
        const eventName = typeof attrs['event.name'] === 'string' ? attrs['event.name'] : typeof body === 'string' ? body : '';
        if (eventName !== 'claude_code.api_request') continue;
        const querySource = typeof attrs.query_source === 'string' ? attrs.query_source : undefined;
        if (querySource !== undefined && querySource !== 'repl_main_thread') continue;
        const usage: Usage = {
          input: numAttr(attrs, 'input_tokens'),
          cacheWrite: numAttr(attrs, 'cache_creation_tokens', 'cache_creation_input_tokens'),
          cacheRead: numAttr(attrs, 'cache_read_tokens', 'cache_read_input_tokens'),
          output: numAttr(attrs, 'output_tokens'),
        };
        const sessionId = typeof attrs['session.id'] === 'string' ? attrs['session.id'] : null;
        out.push({ usage, sessionId });
      }
    }
  }
  return out;
}

/** Start a loopback OTLP HTTP/JSON receiver bound to 127.0.0.1:0. */
export async function startTelemetryReceiver(
  now: () => number = () => Date.now(),
  onUpdate?: (snap: CapturedTelemetry) => void,
): Promise<TelemetryReceiver> {
  let first: Usage | null = null;
  let last: Usage | null = null;
  let total: Usage | null = null;
  let sessionId: string | null = null;
  let lastRequestAt: number | null = null;
  let requests = 0;

  const makeSnapshot = (): CapturedTelemetry => ({
    first: first ? { ...first } : null,
    last: last ? { ...last } : null,
    total: total ? { ...total } : null,
    sessionId,
    lastRequestAt,
    requests,
  });

  const server = http.createServer((req, res) => {
    if (req.method !== 'POST') {
      res.writeHead(405).end();
      return;
    }
    let bytes = 0;
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes <= MAX_BODY_BYTES) chunks.push(chunk);
    });
    req.on('end', () => {
      if (bytes <= MAX_BODY_BYTES) {
        try {
          const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
          const events = extractApiRequestEvents(parsed);
          for (const ev of events) {
            requests += 1;
            lastRequestAt = now();
            if (!first) first = { ...ev.usage };
            last = { ...ev.usage };
            if (!total) total = { ...ev.usage };
            else {
              total.input += ev.usage.input;
              total.cacheWrite += ev.usage.cacheWrite;
              total.cacheRead += ev.usage.cacheRead;
              total.output += ev.usage.output;
            }
            if (ev.sessionId) sessionId = ev.sessionId;
          }
          if (events.length > 0 && onUpdate) {
            try {
              onUpdate(makeSnapshot());
            } catch {
              // Never fail the telemetry response if a listener throws.
            }
          }
        } catch {
          // Ignore malformed telemetry payload.
        }
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{}');
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });

  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const env: Record<string, string> = {
    CLAUDE_CODE_ENABLE_TELEMETRY: '1',
    OTEL_LOGS_EXPORTER: 'otlp',
    OTEL_EXPORTER_OTLP_PROTOCOL: 'http/json',
    OTEL_EXPORTER_OTLP_ENDPOINT: `http://127.0.0.1:${port}`,
  };

  return {
    env,
    snapshot: makeSnapshot,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
      }),
  };
}
