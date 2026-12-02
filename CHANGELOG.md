# Changelog

All notable changes to `@fabersep/cache`. Versions follow [Semantic Versioning](https://semver.org/).

## 0.2.0 (2026-12-02)

### Added
- `faber-cache model`: show, set and unset the global or per-project model (`faber-cache model opus`, `faber-cache model haiku --project .`, `--unset`). The README explains that every model has its own cache.

### Fixed
- The activity of interactive sessions forked from a base now counts as a base read, so a base that such a session kept warm is no longer declared stale and rebuilt at full price. `status` reports `lastReadMinAgo` the same way.

## 0.1.0 (2026-11-29)

- First public release.
