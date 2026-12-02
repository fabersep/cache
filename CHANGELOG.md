# Changelog

All notable changes to `@fabersep/cache`. Versions follow [Semantic Versioning](https://semver.org/).

## [0.4.0](https://github.com/fabersep/cache/compare/v0.3.0...v0.4.0) (2026-12-02)


### Features

* Antigravity context adapter (feature 04) ([#13](https://github.com/fabersep/cache/issues/13)) ([2269054](https://github.com/fabersep/cache/commit/2269054954231dee8cbdb15eb6bd3ef1fcca8b93))

## [0.3.0](https://github.com/fabersep/cache/compare/v0.2.0...v0.3.0) (2026-12-02)


### Features

* context command to see and toggle what loads into every session (features 02, 03) ([#9](https://github.com/fabersep/cache/issues/9)) ([346f4e1](https://github.com/fabersep/cache/commit/346f4e1c730f988c2d6a369e5964b5f2ca4d439b))

## 0.2.0 (2026-12-02)

### Added
- `faber-cache model`: show, set and unset the global or per-project model (`faber-cache model opus`, `faber-cache model haiku --project .`, `--unset`). The README explains that every model has its own cache.

### Fixed
- The activity of interactive sessions forked from a base now counts as a base read, so a base that such a session kept warm is no longer declared stale and rebuilt at full price. `status` reports `lastReadMinAgo` the same way.

## 0.1.0 (2026-11-29)

- First public release.
