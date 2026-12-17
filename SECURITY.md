# Security policy

## Reporting a vulnerability

Please report security problems privately through [GitHub private vulnerability reporting](https://github.com/fabersep/cache/security/advisories/new) (the **Report a vulnerability** button on the repository's Security tab). Do not open a public issue for them, and do not send them with `faber-cache report`, which files a public issue.

Include the version (`faber-cache --version`), your Claude Code version and operating system, and the smallest steps that show the problem. Use made-up data: leave out real secrets, private code, file paths, account names, session IDs and full records or reports.

## Supported versions

Fixes go into the latest release on npm. Update the CLI and the plugin together:

```bash
npm install -g @fabersep/cache@latest
claude plugin marketplace update fabersep-cache
claude plugin update faber-cache-desktop@fabersep-cache
```

## What is in scope

The `faber-cache` CLI, library and MCP server, the `faber-cache-desktop` plugin (its skills, hooks and status band), and the documents in this repository. Problems in Claude Code, Antigravity or the model providers belong with those projects. What each mode sends where, and what it changes on your machine, is described in [Trust, privacy and cost](docs/trust-privacy-cost.md).
