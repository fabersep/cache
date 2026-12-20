# Changelog

All notable changes to `@fabersep/cache`. Versions follow [Semantic Versioning](https://semver.org/).

## [0.14.0](https://github.com/fabersep/cache/compare/v0.13.0...v0.14.0) (2026-12-20)


### Features

* improve first-run init, doc discovery, packet add and launch docs ([#100](https://github.com/fabersep/cache/issues/100)) ([800a8bc](https://github.com/fabersep/cache/commit/800a8bca6cbd80310b0f591c841221d941b2eac2))

## [0.13.0](https://github.com/fabersep/cache/compare/v0.12.0...v0.13.0) (2026-12-19)


### Features

* add faber-cache update command and daily update notice ([#99](https://github.com/fabersep/cache/issues/99)) ([aedd1ba](https://github.com/fabersep/cache/commit/aedd1ba2db94b2eb597db92f8ee5613cc7e5264a))
* reframe the hand-off around keeping project files, drop the point and warning ([#95](https://github.com/fabersep/cache/issues/95)) ([777cf84](https://github.com/fabersep/cache/commit/777cf84406c61b189a6cdc9e9ecabfb5dcab0a0d))

## [0.12.0](https://github.com/fabersep/cache/compare/v0.11.0...v0.12.0) (2026-12-18)


### Features

* fork route as the default of faber-cache run ([#73](https://github.com/fabersep/cache/issues/73)) ([#87](https://github.com/fabersep/cache/issues/87)) ([ad44623](https://github.com/fabersep/cache/commit/ad4462309d9dbb1e59c76e46aca4561f779b1035))


### Bug Fixes

* constrain packet files, respect five-minute caches and clarify savings ([#90](https://github.com/fabersep/cache/issues/90)) ([664232b](https://github.com/fabersep/cache/commit/664232b2b612777b854fba659b9e2946becb6962))

## [0.11.0](https://github.com/fabersep/cache/compare/v0.10.0...v0.11.0) (2026-12-18)


### Features

* **desktop:** stop a second base prompt before any request ([#78](https://github.com/fabersep/cache/issues/78)) ([b62fc59](https://github.com/fabersep/cache/commit/b62fc5917db463b0c1aa003949f6c04bde6b7759))
* **handoff:** compute the hand-off point for each session from the cost model ([#72](https://github.com/fabersep/cache/issues/72)) ([d001242](https://github.com/fabersep/cache/commit/d001242f4a14228437042d8eef0f6b25b43d3886))


### Bug Fixes

* **bench:** day report counts worktrees and open forks, judges SC-04 per base, excludes compacted-first forks ([#79](https://github.com/fabersep/cache/issues/79)) ([c2ec102](https://github.com/fabersep/cache/commit/c2ec102d55d3885e692a5dd77b5b129f5ff0e7bc))
* **desktop:** do not mark a base broken after a fork's /compact ([#76](https://github.com/fabersep/cache/issues/76)) ([912849a](https://github.com/fabersep/cache/commit/912849afc9c146d72d456241e60002f31b8db894))
* **packet:** retry the packet rename on Windows EPERM, EBUSY and EACCES ([#68](https://github.com/fabersep/cache/issues/68)) ([cceb139](https://github.com/fabersep/cache/commit/cceb1394ba100c27be8937efa26f4ae59717fa87))
* **packet:** tolerate a concurrent writer of the same packet file on Windows ([#77](https://github.com/fabersep/cache/issues/77)) ([272907e](https://github.com/fabersep/cache/commit/272907e387e82a481018ea2ff9145ce26e90908d))

## [0.10.0](https://github.com/fabersep/cache/compare/v0.9.2...v0.10.0) (2026-12-17)


### Features

* **bench:** savings benchmark day report, gap check and headless check ([#66](https://github.com/fabersep/cache/issues/66)) ([4bf57e0](https://github.com/fabersep/cache/commit/4bf57e0135a7e10d0d00714e3527dafc47d3a5c4))

## [0.9.2](https://github.com/fabersep/cache/compare/v0.9.1...v0.9.2) (2026-12-16)


### Bug Fixes

* **terminal:** warm up a new terminal base so the first fork reads all of it ([#62](https://github.com/fabersep/cache/issues/62)) ([b9e0996](https://github.com/fabersep/cache/commit/b9e0996ea0b06e073f13725653f3fd232441e67c))
* **terminal:** write the missing open record for a fork that died without cleanup ([#63](https://github.com/fabersep/cache/issues/63)) ([8f94ecb](https://github.com/fabersep/cache/commit/8f94ecb95337d04ef40889183644e41bddcb8702))

## [0.9.1](https://github.com/fabersep/cache/compare/v0.9.0...v0.9.1) (2026-12-15)


### Bug Fixes

* **desktop:** stop keep-warm when it is turned off and find the base from a shell with no session ID ([#60](https://github.com/fabersep/cache/issues/60)) ([1aa0730](https://github.com/fabersep/cache/commit/1aa073071bf7e98c6d282cebe5c0f9203fa909c6))

## [0.9.0](https://github.com/fabersep/cache/compare/v0.8.0...v0.9.0) (2026-12-14)


### Features

* per-fork CLI flags, fork-centric terminal statusline, and active open stats ([#58](https://github.com/fabersep/cache/issues/58)) ([435e02b](https://github.com/fabersep/cache/commit/435e02b671712b7f13295c6457d2aeb269d36d31))

## [0.8.0](https://github.com/fabersep/cache/compare/v0.7.1...v0.8.0) (2026-12-14)


### ⚠ BREAKING CHANGES

* the library no longer exports planOpen, launchOpen and OpenPlan; faber-cache open uses the terminal base route only.

### Features

* start every terminal open as a fork of one managed base, kept warm by a watcher ([#56](https://github.com/fabersep/cache/issues/56)) ([bcc8171](https://github.com/fabersep/cache/commit/bcc8171cd26a9e9cb3a805d9d56b9bb0bbc3ac25))


### Bug Fixes

* name /faber-continue in the desktop band's hand-off warning ([#55](https://github.com/fabersep/cache/issues/55)) ([5edce0d](https://github.com/fabersep/cache/commit/5edce0d40c7ce197977a079f7b1e32fa4d53ccc6))

## [0.7.1](https://github.com/fabersep/cache/compare/v0.7.0...v0.7.1) (2026-12-13)


### Bug Fixes

* bump the desktop plugin's version with every release ([#50](https://github.com/fabersep/cache/issues/50)) ([8941f0d](https://github.com/fabersep/cache/commit/8941f0d5129d7aa8dacb96208395679d2442925a))

## [0.7.0](https://github.com/fabersep/cache/compare/v0.6.0...v0.7.0) (2026-12-13)


### Features

* desktop start saving against fresh sessions and card format 2 (feature 07) ([#45](https://github.com/fabersep/cache/issues/45)) ([4f1508f](https://github.com/fabersep/cache/commit/4f1508fbcd835f33552ae24e36d91d463362529d))
* live desktop band, clearer base title and fork titles (feature 06) ([#46](https://github.com/fabersep/cache/issues/46)) ([6b30642](https://github.com/fabersep/cache/commit/6b30642793319568551aab5a4b66be8b5cc435ed))
* status band draws red for an expired or broken cache, yellow for advice ([#48](https://github.com/fabersep/cache/issues/48)) ([a010b40](https://github.com/fabersep/cache/commit/a010b4032113f824b6ffcc3eda2312de369b9712))

## [0.6.0](https://github.com/fabersep/cache/compare/v0.5.0...v0.6.0) (2026-12-12)


### Features

* cache health and failure reporting (feature 09) ([#42](https://github.com/fabersep/cache/issues/42)) ([38175a9](https://github.com/fabersep/cache/commit/38175a92eb5e42182d59acab955b6a2b057118c4))
* desktop plugin day one and the v0.6 specs (features 07 to 09) ([#35](https://github.com/fabersep/cache/issues/35)) ([4828bad](https://github.com/fabersep/cache/commit/4828bad6bd8a9b532a5e9c9db5185c4f6c800c0b))
* desktop Stop hook keeps the feature 06 FR-05.4 size fields ([#37](https://github.com/fabersep/cache/issues/37)) ([67a9bd6](https://github.com/fabersep/cache/commit/67a9bd694bdcf7a6a37ff7f5a6a4566395b55561))
* session hand-off, faber-handoff and faber-continue skills, and the 150K context warning (feature 08) ([#41](https://github.com/fabersep/cache/issues/41)) ([b877cdd](https://github.com/fabersep/cache/commit/b877cdde6af3d89d655b3a1064bcd2ee7295e2f6))
* several desktop bases, sub-bases, keep-warm for any session and base titles (feature 06 v0.6) ([#40](https://github.com/fabersep/cache/issues/40)) ([1cdd648](https://github.com/fabersep/cache/commit/1cdd64830a03a35b4998a19a0b605e17a064d5cb))
* usage stats for today and the week, desktop usage and an anonymous share card (feature 07) ([#43](https://github.com/fabersep/cache/issues/43)) ([b26765a](https://github.com/fabersep/cache/commit/b26765af2bfbe411e595bdd98e3f6fbd6e071db9))

## [0.5.0](https://github.com/fabersep/cache/compare/v0.4.0...v0.5.0) (2026-12-11)


### Features

* v0.5 Claude Code usage and desktop base plugin (features 05 and 06) ([#30](https://github.com/fabersep/cache/issues/30)) ([755e402](https://github.com/fabersep/cache/commit/755e40274a0d9629d3eeae2f2386a96bb122785e))


### Bug Fixes

* keep-warm counts only a fork's first prompt, picks up a new end time, and the band redraws ([#33](https://github.com/fabersep/cache/issues/33)) ([c78d162](https://github.com/fabersep/cache/commit/c78d162dbc40050bc12733e474886267c149b66b))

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
