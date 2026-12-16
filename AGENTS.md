# AGENTS.md

Entry file for AI coding agents working on `@fabersep/cache` (`fabersep/cache`).

## Project

FaberSEP Cache keeps a project's stable context warm in each engine's prompt cache and starts tasks as forks of a shared base session (CLI `faber-cache`, library, stdio MCP server). Status: feature 01 approved, v0.1 (Claude Code adapter) in progress; features 02 and 03 (context control, Claude Code adapter) approved, v0.3 built. Features 05 (Claude Code usage, terminal and runners) and 06 (desktop base plugin) are drafts. Features 07 (usage stats and share card), 08 (session hand-off) and 09 (cache health and failure reporting) are approved and built (v0.6). Feature 10 (packet files) is a draft. Feature 11 (terminal base route and keep-warm) is approved and built (v0.8). Feature 12 (savings benchmark) is approved, not built yet.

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

## Releases

Releases are automatic (`.github/workflows/release.yml`):

- PR titles and commit subjects are [Conventional Commits](https://www.conventionalcommits.org/): `feat:` for a new capability, `fix:` for a bug fix, `docs:`, `test:`, `ci:` or `chore:` for the rest; a breaking change adds `!` (`feat!:`). Only `feat:` and `fix:` lead to a release.
- After a `feat:` or `fix:` lands on `main`, release-please opens or updates a `chore(main): release x.y.z` PR that bumps the version and writes the `CHANGELOG.md` entry. Do not edit the version or `CHANGELOG.md` by hand.
- Merging that PR publishes the version to npm (Trusted Publishing, with provenance) and creates the `vX.Y.Z` tag and GitHub release.
- If the version in `package.json` is ever not on npm, the next push to `main` publishes it.
