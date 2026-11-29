# FaberSEP Cache

Start every agent task from a warm cache. FaberSEP Cache sends a project's stable context (memory, rules, project documents) once into a base session and starts each task, test, review round or interactive session as a fork of it, so the stable part is paid for about once an hour instead of once per session.

Status: v0.1 in progress. The Claude Code adapter works; the Antigravity and Codex adapters come in v0.2. See [docs/master-prd.md](docs/master-prd.md) and [docs/architecture.md](docs/architecture.md).

## Use

```bash
npm install -g @fabersep/cache      # once published; until then: npm install && npm run build
faber-cache init --project .        # find engines, write the packet list for this project
faber-cache run --project . "Summarize the open questions in the PRD"
faber-cache run --project . --tasks tasks.txt   # several tasks on one warm base
faber-cache open --project .        # an interactive Claude Code session forked from the warm base
faber-cache stats                   # read share and tokens read from cache
faber-cache doctor                  # engines, measured modes, why a run missed the cache
```

Every run prints how much of its first request came from cache. Runs are read-only unless the project's config names another profile.

## As an MCP server

```bash
claude mcp add faber-cache -- faber-cache mcp
```

Tools: `cache_status`, `cache_warm`, `cache_run` (read-only forks, with task, turn and time limits), `cache_open_command`.

## Files

Everything lives in `~/.faber/cache` (or `$FABER_CACHE_HOME`): `config.json`, `registry.json`, `locks/`, `records/`. Nothing is written inside your project, and nothing deletes engine sessions.

## License

Apache-2.0
