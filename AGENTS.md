# AGENTS.md

Entry file for AI coding agents working on `@fabersep/cache` (`fabersep/cache`).

## Project

FaberSEP Cache keeps a project's stable context warm in each engine's prompt cache and starts tasks as forks of a shared base session (CLI `faber-cache`, library, stdio MCP server). Status: feature 01 approved; v0.1 (Claude Code adapter) in progress.

## Map

- **Product:** [docs/master-prd.md](docs/master-prd.md)
- **Architecture:** [docs/architecture.md](docs/architecture.md)
- **Specs:** [docs/features/README.md](docs/features/README.md)
- **Facts and measurements:** [docs/research/](docs/research/); design review: [docs/design-review.md](docs/design-review.md)
- **Source:** `src/` (TypeScript, ESM, zero runtime dependencies); **tests:** `test/` (`node:test`)

## Gates

- `npm test` must pass (`tsc` + `node --test`) before any commit or PR.
- Specs first: nothing is built before the feature's PRD and acceptance criteria are approved.
- Every adapter mode passes its measurement (feature 01 `FR-11`) before it is marked done.
- Zero runtime dependencies.

## Working here

- Files, commits and comments in English.
- FaberSEP documentation rules: `fabersep/spec` `rules/documentation-rules.md`.
- Never commit personal data: no names, e-mail addresses, machine names, home-folder paths or private project references.
