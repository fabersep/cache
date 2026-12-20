# Trust, privacy and cost

Read this before you install FaberSEP Cache or use it on a private repository. It answers six questions: who reads your work, which files change on your machine, what keep-warm sends and costs, what stays after removal, and what teammates get.

**Short answer.** FaberSEP Cache has no server, no account, no API key and no telemetry of its own. It starts Claude Code (`claude`) on your machine under your existing login, so your project files go where Claude Code already sends them, and nowhere else. It does three things a plain session does not: it keeps copies of your packet files and token counts in `~/.faber/cache`, it sends short **keep-warm** requests on a schedule you choose (on by default for 4 hours), and on macOS it keeps the computer awake until then. Check your organization's rules before you send code to any AI provider.

## The modes at a glance

| What you do | Who reads your work | What it changes on your machine | Asks you first | What stays afterwards |
| :--- | :--- | :--- | :--- | :--- |
| **Install** (`npm install -g`, `claude plugin install`) | npm and GitHub serve the package and plugin; none of your project is sent | The global `faber-cache` command; the plugin in Claude Code's plugin folder | Claude Code's plugin install | Both, until you remove them |
| **`faber-cache init`** / **`packet add`** | Runs locally; no model call | `init` writes `~/.faber/cache/config.json` only when you select files; `packet add` updates that project's `packet` list | Interactive `init` asks before saving | The config (when saved) |
| **Desktop base** (`/faber-cache-base`) | Your Claude Code login's provider (Anthropic), as for any file a session reads | Rendered packet parts in `~/.faber/cache/packets/`, the base record in `desktop-bases.json`; a background watcher | The skill reports what it loaded and the keep-warm plan | Packet copies, records; the session in Claude Code |
| **Desktop forks** (the app's **Fork**) | Same provider | Hooks add token counts per turn to `~/.faber/cache` (no message text) | — | Records |
| **Terminal** (`faber-cache open`) | Same provider | Terminal base record, packet copy, records; a background watcher; a loopback telemetry receiver for that session only | `--confirm` asks before a build | Packet copies, records; the base session in Claude Code |
| **Headless runs and MCP** (`faber-cache run`, `faber-cache mcp`) | Same provider; with `--engine agy`, Antigravity's provider (Google) | Records, including the first 120 characters of each task | — | Records; the sessions in the engine |
| **`faber-cache context`** | Runs `claude` locally with no model call | The Claude Code settings file you pick (`user` by default), after a backup | Shows the exact change and waits for your yes | The changed setting and its backup |
| **`faber-cache report`** | Nobody, until you say yes; then GitHub, as a **public** issue | A redacted report in `~/.faber/cache/reports/` | Shows the whole report and asks before sending | The report file |
| **`faber-cache stats`**, `status`, `doctor` | Nobody reads your project; at most once a day a detached background check reads the public npm registry for the latest `@fabersep/cache` version (see [Update checks](#update-checks), opt-out available) | Stores only the check timestamp and latest version in `~/.faber/cache/update-check.json` (`stats --card` prints text and sends nothing) | — | `update-check.json` |
| **`faber-cache update`** / **`update --check`** | Reads the public npm registry (`--check` installs nothing); `update` runs `npm install -g` and `claude plugin update` | Updates the global CLI and installed plugin (`--check` changes nothing) | Only when you run the command | The updated CLI and plugin |

## 1. Who reads my work?

Only the provider of the engine FaberSEP Cache starts, under your login. On Claude Code that is the same provider and account your sessions use without FaberSEP Cache; the packet files are read into a session exactly like a file you open yourself. FaberSEP Cache never calls a model API itself, needs no API key, and sends no usage data anywhere.

- **The packet** is the set of files a base loads. By default Cache looks for the memory index, `AGENTS.md`, `CLAUDE.md`, `docs/master-prd.md` and `docs/architecture.md` when present. `faber-cache init` shows what was found and suggests other local docs without adding them automatically; you can select files interactively or run `faber-cache packet add <file>` (stored in `~/.faber/cache/config.json`). The desktop packet omits instruction files, their imports and the memory index because Cache assumes the app loads them. Whether the app loads `AGENTS.md` alongside `CLAUDE.md` depends on your settings or an `@AGENTS.md` import. In the terminal, `open` passes the packet to Claude Code and excludes those files from automatic loading for that session. Run `faber-cache status` to see the packet list and desktop readiness.
- **File selection.** Cache checks where project files, links and imports resolve before reading them into the packet. It skips destinations outside the project. The default memory index and individual external documents you select directly in the [local packet list](guide.md#choose-what-goes-into-the-packet) can still be included. Review the list with `faber-cache status`. Claude Code handles its own automatic loading separately.
- **Secret scan.** Before any engine starts, packet files are scanned for known secret patterns and home-folder paths; a finding stops the build. A pattern scan can miss values: keep secrets out of packet files.
- **The terminal telemetry receiver.** For each `faber-cache open` session, FaberSEP Cache sets Claude Code's OpenTelemetry export to a receiver on `127.0.0.1` that keeps only token counts and the session ID and drops every other attribute, including your account e-mail. Nothing leaves your machine. If you already export Claude Code telemetry yourself, it does not override your endpoint.
- **Antigravity.** `faber-cache run --engine agy` sends the packet and task to Antigravity's provider instead; it saves nothing there (see [Antigravity and Codex](other-engines.md)).

## 2. Which files change on my computer?

| Step | What changes |
| :--- | :--- |
| `npm install -g @fabersep/cache` | The global npm package and the `faber-cache` command |
| `claude plugin marketplace add fabersep/cache`, `claude plugin install …` | Claude Code's plugin and marketplace lists: the `faber-cache-desktop` plugin with its skills, a `UserPromptSubmit` and a `Stop` hook (both call `faber-cache`), and the optional status band |
| `faber-cache init` and every command after it | Files under `~/.faber/cache` (or `$FABER_CACHE_HOME`), listed below |
| `faber-cache context`, when you confirm a change | One Claude Code settings file: `~/.claude/settings.json` (`--scope user`, default), or in the project `.claude/settings.json` (`project`) or `.claude/settings.local.json` (`local`). A backup goes to `~/.faber/cache/context/backups/` first |

What is in `~/.faber/cache`:

| Path | Holds |
| :--- | :--- |
| `config.json`, `desktop-plugin.json` | Packet lists per project folder, keep-warm and keep-awake settings |
| `packets/` | **Full copies of the packet text**, one file per content version (desktop bases split it into parts). Old versions are not deleted |
| `desktop-bases.json`, `terminal-bases.json`, `registry.json` | Bases, their session IDs, forks and keep-warm state |
| `records/YYYY-MM.jsonl`, `desktop-usage-cache.json`, `health.json` | Token counts, times, models, project folders, session IDs; for `run`, the first 120 characters of each task. No conversation text |
| `handoffs/` | Task summaries written by `/faber-handoff`; removed when `/faber-continue` reads them, or after 7 days |
| `reports/`, `errors.jsonl` | Redacted diagnostic reports and error lines |
| `locks/`, `context/backups/`, `update-check.json` | Lock files; settings backups from `context`; timestamp and latest version from the daily npm registry check |

### Update checks

Interactive commands (`init`, `status`, `stats`, `doctor`, `open`, `run`, `warm`, `keep-warm`, `report`, `context`, `model`, `desktop-base`, when run without `--json` and outside `CI`) start at most one detached background check every 24 hours:

- **What it sends:** one anonymous `GET` request to `${npm_config_registry || https://registry.npmjs.org}/@fabersep%2Fcache/latest` (2-second timeout), the same public metadata read `npm` itself makes. It sends no project name, path, usage data, account or machine identifier.
- **What it stores:** the latest version, check timestamp and last notice time in `~/.faber/cache/update-check.json`. A failed or offline check records its timestamp too so it does not retry on every command.
- **How to turn it off:** set `FABER_CACHE_NO_UPDATE_CHECK=1` in your environment, or set `"updateCheck": false` in `~/.faber/cache/config.json` (the config setting also disables the notice in the desktop status band).
- **Explicit update commands:** `faber-cache update` and `faber-cache update --check` always query the npm registry when you run them, even when the automatic daily check is turned off.

These files use your system's default permissions. Treat `packets/` and `handoffs/` as sensitive as the project itself.

Apart from `context` with `--scope project` or `local`, nothing is written inside your project. `open` and `run` pass their settings (for example which `CLAUDE.md` files to leave out) to each Claude Code process on its command line; they do not change your settings files.

## 3. What does keep-warm send, and what does it cost?

A base only saves money while Claude's prompt cache still holds it, one hour in the setup described here. [Check the actual lifetime](guide.md#cache-lifetime). API billing and usage credits can use five minutes. Cache leaves keep-warm off for explicit five-minute settings and, in the terminal, for builds reporting only five-minute writes. If the lifetime is unknown, Cache assumes one hour. Turn keep-warm off if you see five minutes in `/usage`.

**What it sends.** Nothing new from your project. After **50 minutes** with no new fork:

- **Desktop:** the base's background watcher exits, which wakes the base session; the base replies briefly and restarts the watcher. That is 2 requests that resend the base's existing conversation, read from cache. At the end time, 1 last request.
- **Terminal:** the watcher runs `claude -p --resume <base>` with the fixed message `Keep-warm check: reply with the single word: ok`. 1 request.

Each is a normal request on your Claude login: it counts against your plan's usage limits, or is billed at API prices if you use one.

**What it costs.**

| | Cost | Source |
| :--- | ---: | :--- |
| One desktop ping, 50K-token base, Opus 5.5 list prices | $0.026 | [Cost model](research/2026-12-11-cost-model-base-and-forks.md) (estimate) |
| A full idle span, up to 10 pings | about $0.26 | Same cost model (estimate) |
| One terminal ping, Haiku 5.5 | $0.01 | [Measured](benchmark.md), 2026-12-17 |
| 4 pings and the stop on one real desktop day, Opus 5.5, about 65K base | $0.16 | [Measured](savings.md#one-real-working-day) |
| Writing the base again after it expired, same day | about $0.37 | Same measured day |

When keep-warm starts, the desktop skill reports the estimated cost of one ping and of a fully idle span next to the cost of a rewrite. With keep-warm on all day, a base pays for itself from about 3 sessions a day; with 2, the pings cost more than they save ([details](savings.md#session-starts-in-a-day)).

**Turning it off.** Desktop: `/faber-cache-base no`, or in the base session `faber-cache desktop-keep-warm-plan --until no`. Terminal: `faber-cache open --keep-warm off`, or `faber-cache keep-warm stop` (`--all` for every project). Keep-warm also stops at its end time, and in the terminal when a packet file or your login changes.

**Keep-awake (macOS).** While keep-warm runs, the watcher holds `caffeinate -i` tied to its own process, so the computer does not idle-sleep until the end time. It ends with the watcher. Turn it off with `--no-keep-awake` on `open`, or `"keepAwake": false` in `~/.faber/cache/desktop-plugin.json` for the desktop.

## 4. What else costs money?

- **Building a base** writes the packet to cache once, at twice the input price for the one-hour cache; each fork then reads it at 0.05x the input price on Opus 5.5 and Sonnet 5.5 (0.1x on other models). Measured on the working day of 2026-12-17 (Opus 5.5): a terminal fork's start $0.04 against $0.38 fresh, a desktop fork's $0.04 against $0.35 ([benchmark](benchmark.md)). A fork on another model, or after the base expired, writes the whole base again.
- **One or two sessions a day** with keep-warm on can cost more than no base ([when it does not pay](savings.md#when-it-does-not-pay)).
- **`faber-cache context`** reads Claude Code's `/context` with no model call: no usage.
- All prices are list prices from the [price table](../data/list-prices.json) shipped with the package; your plan or contract may differ. `faber-cache stats --today` reports recorded activity, desktop estimates and headless savings. Interactive terminal savings are unmeasured.

## 5. What remains after removal?

There is no single uninstall command. Remove it in this order:

1. Stop keep-warm: `faber-cache keep-warm stop --all` for the terminal; for a desktop base, `faber-cache desktop-keep-warm-plan --until no` in that session, or let it reach its end time. A running watcher keeps running (and keeping the Mac awake) until it stops.
2. Undo any `faber-cache context` change you no longer want, with `faber-cache context` itself or from the backup in `~/.faber/cache/context/backups/`.
3. `claude plugin uninstall faber-cache-desktop@fabersep-cache` and `claude plugin marketplace remove fabersep-cache`.
4. If you registered the MCP server, remove it from Claude Code (`claude mcp remove <name>`).
5. `npm uninstall -g @fabersep/cache`.

| Item | After those steps |
| :--- | :--- |
| `~/.faber/cache` (packet copies, records, hand-offs, reports, backups) | Stays. Delete that folder yourself. Do not delete all of `~/.faber/`: other FaberSEP tools keep their data there |
| Settings changed by `context` | Stay as you left them |
| Base and fork sessions | Stay in Claude Code's own history (`~/.claude/projects/`), under Claude Code's own clean-up, like any session |
| History at the provider | Governed by your provider and account |

## 6. What do teammates get?

Nothing, unless they install it too. FaberSEP Cache writes nothing into your repository, and the packet list lives in your own `~/.faber/cache/config.json`, per machine and per folder. Two exceptions: `faber-cache context --scope project` writes the project's `.claude/settings.json`, which is usually committed and then applies to everyone who opens the project in Claude Code; and anything you choose to add to `CLAUDE.md` yourself. Each developer's bases, records and savings stay on their own machine.

## Reporting a problem

Open a [public issue](https://github.com/fabersep/cache/issues) for ordinary bugs, or run `faber-cache report`, which shows a redacted report before anything is sent. Remove secrets, private code, real paths and account names before posting; [Contributing](../CONTRIBUTING.md#report-a-bug) has a short template. Report security problems and anything sensitive [privately](https://github.com/fabersep/cache/security/advisories/new), never in a public issue; see the [security policy](../SECURITY.md).

## More detail

- [How it works](how-it-works.md): the base, forks, keep-warm and the watchers in detail.
- [What it saves](savings.md) and [benchmarks](benchmark.md): the cost model and the measured days.
- [User guide](guide.md): every command, the files, updating.
