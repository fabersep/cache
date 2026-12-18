import * as readline from 'node:readline';
import { CacheError, Context, defaultContext, runTask, runTasks, status, TaskResult, warm } from './core.js';
import { openCommands } from './terminal-open.js';
import { currentDepth, Mode, Route } from './engines/claude.js';
import { getPackageVersion } from './version.js';

interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

const project = { type: 'string', description: 'The project folder (absolute, or relative to the server working folder).' };
const route = {
  type: 'string',
  enum: ['system-prompt', 'fork'],
  description:
    'fork (feature 01 base + fork) or system-prompt. With neither route nor mode, cache_run and cache_warm use the fork route in default-prompt mode, or the system-prompt route when excludeDynamicSystemPromptSections is off.',
};
const mode = { type: 'string', enum: ['fixed', 'default', 'prefix'], description: 'fixed or default (fork route, with or without route fork), or prefix (for agy).' };
const engine = { type: 'string', enum: ['claude', 'agy'], description: 'claude (default) or agy (prefix mode).' };

export const MCP_TOOLS = [
  {
    name: 'cache_status',
    description: "A project's packet, system-prompt keys, and fork-route base sessions.",
    inputSchema: { type: 'object', properties: { project, route, mode, engine }, required: ['project'] },
  },
  {
    name: 'cache_warm',
    description:
      "Build and warm the read-only fork-route base that cache_run forks by default (no schedule), or send a warm-up request with route system-prompt.",
    inputSchema: { type: 'object', properties: { project, route, mode }, required: ['project'] },
  },
  {
    name: 'cache_run',
    description:
      'Run one task, or a short list, with the read-only profile as forks of a shared base (fork route by default; route system-prompt for the system-prompt route, prefix mode for agy); returns each reply and its run record. Refused inside a fork.',
    inputSchema: {
      type: 'object',
      properties: {
        project,
        route,
        mode,
        engine,
        tasks: { type: 'array', items: { type: 'string' }, description: 'The tasks to run.' },
        model: { type: 'string' },
      },
      required: ['project', 'tasks'],
    },
  },
  {
    name: 'cache_open_command',
    description:
      'The shell commands `faber-cache open --print` prints (feature 11): the base build and its warm-up resume when one is needed, then the interactive fork of the base, all with the read-only profile. Accepts optional effort for the fork only (never free pass-through arguments). Builds, forks and starts nothing.',
    inputSchema: {
      type: 'object',
      properties: {
        project,
        model: { type: 'string' },
        effort: { type: 'string', description: 'Optional reasoning effort passed to the fork command only.' },
      },
      required: ['project'],
    },
  },
];

type ToolResult = { content: Array<{ type: 'text'; text: string }>; isError?: boolean };

function text(value: unknown, isError = false): ToolResult {
  return { content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }], ...(isError ? { isError } : {}) };
}

export class McpServer {
  private readonly controllers = new Set<AbortController>();
  private readonly children = new Set<number>();

  constructor(private readonly ctx: Context) {}

  /** Stop every engine process this server started (cancel, disconnect, timeout). */
  stopAll(): void {
    for (const c of this.controllers) c.abort();
  }

  activeChildren(): number[] {
    return [...this.children];
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<ToolResult> {
    const req = {
      project: String(args.project ?? ''),
      route: typeof args.route === 'string' ? (args.route as Route) : undefined,
      mode: args.mode as Mode | undefined,
      engine: typeof args.engine === 'string' ? args.engine : undefined,
    };
    if (!req.project) return text('project is required', true);
    try {
      switch (name) {
        case 'cache_status':
          return text(status(this.ctx, { ...req, forceReadOnly: true }));
        case 'cache_warm': {
          const e = await warm(this.ctx, { ...req, forceReadOnly: true });
          return text({
            route: e.route,
            key: e.key,
            baseSession: e.baseSession,
            warmSession: e.warmSession,
            profile: e.profile,
            mode: e.mode,
            ...(e.packetFile ? { packetFile: e.packetFile } : {}),
          });
        }
        case 'cache_run':
          return await this.cacheRun(req, args);
        case 'cache_open_command': {
          // FR-01.10: the read-only profile on both commands; accepts effort only, never free pass-through args.
          const out = openCommands(this.ctx.home, this.ctx.config, {
            project: req.project,
            model: typeof args.model === 'string' ? args.model : undefined,
            effort: typeof args.effort === 'string' ? args.effort : undefined,
            forceReadOnly: true,
          }, this.ctx.now());
          return text({ commands: out.commands, command: out.commands.join('\n'), key: out.prepared.key, note: out.note });
        }
        default:
          return text(`unknown tool ${name}`, true);
      }
    } catch (err) {
      return text(err instanceof Error ? err.message : String(err), true);
    }
  }

  private async cacheRun(req: { project: string; route?: Route; mode?: Mode; engine?: string }, args: Record<string, unknown>): Promise<ToolResult> {
    // FR-08.3: a fork must not start forks of its own.
    if (currentDepth() >= 1) return text('cache_run is refused inside a fork started by FaberSEP Cache (no nested forks)', true);
    const tasks = Array.isArray(args.tasks) ? args.tasks.map(String) : typeof args.task === 'string' ? [args.task] : [];
    if (!tasks.length) return text('tasks is required: a list of task texts', true);
    const limits = this.ctx.config.limits;
    if (tasks.length > limits.mcpMaxTasks) {
      return text(`cache_run takes at most ${limits.mcpMaxTasks} tasks per call; got ${tasks.length}, nothing started`, true);
    }
    const controller = new AbortController();
    this.controllers.add(controller);
    const timer = setTimeout(() => controller.abort(), limits.mcpTimeoutSec * 1000);
    const pids: number[] = [];
    const full = {
      ...req,
      model: typeof args.model === 'string' ? args.model : undefined,
      forceReadOnly: true,
      maxTurns: limits.mcpMaxTurns,
      signal: controller.signal,
      onSpawn: (pid: number) => {
        pids.push(pid);
        this.children.add(pid);
      },
    };
    try {
      const results: TaskResult[] = tasks.length === 1 ? [await runTask(this.ctx, full, tasks[0])] : await runTasks(this.ctx, full, tasks);
      const stopped = results.filter((r) => r.record.outcome === 'stopped').map((r) => r.task);
      return text({
        results: results.map((r) => ({ task: r.task, ok: r.ok, reply: r.reply, error: r.error, record: r.record })),
        ...(stopped.length ? { stopped, reason: controller.signal.aborted ? `timed out after ${limits.mcpTimeoutSec} s or cancelled` : 'turn limit' } : {}),
      }, results.some((r) => !r.ok) && results.every((r) => !r.ok));
    } catch (err) {
      if (controller.signal.aborted) return text({ stopped: tasks, reason: `timed out after ${limits.mcpTimeoutSec} s or cancelled` }, true);
      throw err;
    } finally {
      clearTimeout(timer);
      this.controllers.delete(controller);
      for (const pid of pids) this.children.delete(pid);
    }
  }

  async handle(req: JsonRpcRequest): Promise<Record<string, unknown> | null> {
    const id = req.id ?? null;
    switch (req.method) {
      case 'initialize':
        return {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: '2024-11-05',
            capabilities: { tools: {} },
            serverInfo: { name: 'faber-cache', version: getPackageVersion() },
          },
        };
      case 'notifications/initialized':
      case 'notifications/cancelled':
        if (req.method === 'notifications/cancelled') this.stopAll();
        return null;
      case 'ping':
        return { jsonrpc: '2.0', id, result: {} };
      case 'tools/list':
        return { jsonrpc: '2.0', id, result: { tools: MCP_TOOLS } };
      case 'tools/call': {
        const params = req.params ?? {};
        const result = await this.callTool(String(params.name ?? ''), (params.arguments as Record<string, unknown>) ?? {});
        return { jsonrpc: '2.0', id, result };
      }
      default:
        if (req.id === undefined) return null;
        return { jsonrpc: '2.0', id, error: { code: -32601, message: `method not found: ${req.method}` } };
    }
  }
}

/** `faber-cache mcp`: stdio JSON-RPC, one message per line (FR-08.1). */
export function serveStdio(ctx: Context = defaultContext({ log: () => undefined })): void {
  const server = new McpServer(ctx);
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  const write = (msg: unknown) => process.stdout.write(JSON.stringify(msg) + '\n');
  rl.on('line', (line) => {
    if (!line.trim()) return;
    let req: JsonRpcRequest;
    try {
      req = JSON.parse(line) as JsonRpcRequest;
    } catch {
      write({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } });
      return;
    }
    server
      .handle(req)
      .then((res) => res && write(res))
      .catch((err) => write({ jsonrpc: '2.0', id: req.id ?? null, error: { code: -32603, message: err instanceof CacheError || err instanceof Error ? err.message : String(err) } }));
  });
  // FR-08.5: the client went away; stop the children it started.
  rl.on('close', () => {
    server.stopAll();
    setTimeout(() => process.exit(0), 2500).unref();
  });
}
