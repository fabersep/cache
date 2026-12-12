# Windows tester checklist

Feature 09 `FR-07.4`. FaberSEP Cache runs on Windows in the automated tests; this checklist covers the parts only a real desktop app session can show (feature 09 `R-03`). It takes about ten minutes. Use PowerShell or the Command Prompt.

Before you start: Node 20 or newer, Claude Code's desktop app signed in, and a project folder with an `AGENTS.md` or `CLAUDE.md`.

1. Install the tool: `npm install -g @fabersep/cache`, then check it: `faber-cache --version` prints a version.
2. Install the desktop plugin from this repository's marketplace (see [plugin/README.md](../plugin/README.md)) and restart the app.
3. In the app, open a new session in the project folder and run `/faber-cache-base` with an end time a few minutes ahead (for example the current time plus 5 minutes). The skill finds the installed version and goes on (feature 09 `AC-39`); it says keep-awake is not available on Windows, and keep-warm still starts (`AC-40`).
4. Fork that session with the app's Fork action and send one short message in the fork; the status band, when shown, names the fork.
5. In a terminal in the project folder, run `faber-cache status`: the base is listed, with its forks and keep-warm state.
6. Wait until the keep-warm end time has passed; `faber-cache status` shows keep-warm ended.
7. Run `faber-cache report --print`. It writes a report file and prints it; send that file to the maintainers, or run `faber-cache report` and answer yes to open an issue.
