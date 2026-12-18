# Contributing to FaberSEP Cache

Thanks for helping. Bug reports, measurements, doc fixes and pull requests are all welcome.

## Report a bug

Issues are public. Before you post, remove secrets, private code, real file paths, user and account names, session IDs, and full records, packets or reports. Reproduce the problem with a small made-up project where you can.

[Open an issue](https://github.com/fabersep/cache/issues) with:

```text
Version:        (output of `faber-cache --version` and `claude --version`)
Surface and OS: (for example: desktop app on macOS 15, or terminal `open` on Ubuntu 24.04, Node.js 22)
What I ran:     (the command or skill, with private details replaced)
Expected:
What happened:  (the relevant lines only, with paths and names replaced)
```

Paste only the lines of `faber-cache status` or `faber-cache doctor` that show the problem, not the whole output. `faber-cache report` writes a redacted report and shows it in full before it offers to open an issue; read it before you say yes, since the issue is public.

**Security problems and anything sensitive:** do not post them in a public issue or through `faber-cache report`. [Report them privately](https://github.com/fabersep/cache/security/advisories/new) instead; see the [security policy](SECURITY.md).

## Make a change

```bash
git clone https://github.com/fabersep/cache.git
cd cache
npm ci
npm test
```

`npm test` builds and runs the tests against a fake `claude` and `agy`, each test in its own temporary `HOME` and `FABER_CACHE_HOME`; it starts no real engine and spends no usage.

Trying the real CLI from a checkout is different: it uses your Claude Code login and spends usage, and by default it writes to your real `~/.faber/cache` and starts a keep-warm watcher that keeps a Mac awake for 4 hours. Use a throwaway cache home and turn keep-warm off:

```bash
npm run build
export FABER_CACHE_HOME="$(mktemp -d)"
node dist/src/cli.js init
node dist/src/cli.js open --keep-warm off --no-keep-awake
```

Claude Code still keeps the sessions it starts in its own history (`~/.claude/projects/`). Other commands with effects outside the checkout:

- **`npm link`** replaces any globally installed `faber-cache` command for every project, including the one the plugin's hooks call.
- **`claude plugin marketplace add ./`** and installing the plugin from the checkout change Claude Code's real plugin setup; undo with `claude plugin uninstall` and `claude plugin marketplace remove`.
- **`faber-cache context`** writes a Claude Code settings file after you confirm (the user file by default); try it with `--list` first.
- **`npm run bench`** and the scripts in `bench/` run the real `claude` and spend usage.

Rules for changes:

- **Specs come first.** Behavior is defined in `docs/features/<NN>-<slug>/prd.md` and `acceptance_criteria.md`. A change in behavior updates its spec in the same pull request; a new capability gets a new feature folder.
- **Zero runtime dependencies.** Only Node.js built-ins at run time.
- **Measured, not assumed.** A new engine mode passes its measurement before it is marked done; numbers in the docs come from records or the cost model, and estimates say so.
- **No personal data** in code, tests, docs or commits: no names, e-mail addresses, machine names, home-folder paths or private project references.
- **Tests:** add a test for every fix or scenario, named after its `AC-XX` where there is one.

## Releases

Releases are automatic (`.github/workflows/release.yml`):

- PR titles and commit subjects are [Conventional Commits](https://www.conventionalcommits.org/): `feat:` for a new capability, `fix:` for a bug fix, `docs:`, `test:`, `ci:` or `chore:` for the rest; a breaking change adds `!` (`feat!:`). Only `feat:` and `fix:` lead to a release.
- After a `feat:` or `fix:` lands on `main`, release-please opens or updates a `chore(main): release x.y.z` PR that bumps the version and writes the `CHANGELOG.md` entry. Do not edit the version or `CHANGELOG.md` by hand.
- Merging that PR publishes the version to npm (Trusted Publishing, with provenance) and creates the `vX.Y.Z` tag and GitHub release.

## License

By contributing you agree that your contribution is licensed under [Apache-2.0](LICENSE).
