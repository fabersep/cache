# FaberSEP Cache

Start every agent task from a warm cache. FaberSEP Cache sends a project's stable context (memory, rules, project documents) once into a base session and starts each task, test, review round or interactive session as a fork of it, so the stable part is paid for about once an hour instead of once per session. Claude Code, Codex and Antigravity.

Status: specs only, not built. Start with [docs/master-prd.md](docs/master-prd.md).
