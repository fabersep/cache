# Benchmark: with and without FaberSEP Cache

`bench/ab.mjs` runs the same six short tasks twice on Claude Code:

- **plain:** every task is a fresh `claude -p` session with the project context (the packet) in front of the task: what you would do without this tool.
- **cache:** `faber-cache` builds one base session from the same packet and forks it for every task.

Both arms use the same system prompt, tools, model and packet. A random run ID goes at the head of the packet, so cache left behind by an earlier run cannot help either arm. Each mode runs twice, once with each arm first.

```bash
npm run build
node bench/ab.mjs --mode fixed --order cache-first --out bench/results/my-run.json
```

## Results (2026-11-29, Claude Code 2.1.330, Haiku 5.5, packet of about 20K tokens)

| Mode | Order | Plain, 6 tasks | With cache, 6 tasks | Saved |
|---|---|---|---|---|
| fixed | cache first | $0.0221 | $0.0067 | **70%** |
| fixed | plain first | $0.0222 | $0.0067 | **70%** |
| default | cache first | $0.0271 | $0.0099 | **63%** |
| default | plain first | $0.0271 | $0.0076 | **72%** |

Raw numbers: [`results/`](results/).

**Why.** Claude Code already caches the fixed head of every session (system prompt and tools: 2.6K tokens in fixed mode, 10.7K in default mode), and every plain session read exactly that much from cache. The project context comes after it, in the first message, so each plain session wrote it to cache again at twice the input price (about 17.7K tokens per task). A fork of the base reads the context from cache (97 to 100% of it) and writes only its own task, about 1K tokens.

**When it pays.** Building the base costs about one plain run. In these runs one task alone cost about 10 to 60% more with the cache, two tasks already cost less, and six tasks cost 63 to 72% less. Every current Claude model uses the same price ratios (cache write 2x for one hour, cache read 0.1x, output 5x of the input price), so the shares carry over to other models. The dollar amounts scale with the model's price.

**How the costs are counted.** Claude Code reports `total_cost_usd` for a session. For a fresh session that is its own cost (the bench checks that pricing its tokens gives the same number, `plainPricedMinusReported`). For a forked session the report also includes the parent session's cost, so the bench prices every step from its own tokens at the rate the fresh sessions' reports give.

**Not measured here.** Forks 10 and 55 minutes after the build, and the cache's expiry (spec `FR-11.2`). Interactive `faber-cache open` (`OQ-04`). Long, multi-turn tasks: their later turns are cached by Claude Code either way, so the share saved shrinks as a task grows. The amount saved per task stays about the same.
