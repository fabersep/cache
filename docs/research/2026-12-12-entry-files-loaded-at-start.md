---
id: project.faber-cache.research.entry-files-loaded-at-start
type: research
status: draft
last_updated: 2026-12-12
---

# Which entry files Claude Code loads at session start (feature 10 `R-01`)

**Question:** does Claude Code load `AGENTS.md` without an import from `CLAUDE.md`, a `CLAUDE.md` in a folder above the project, and a `CLAUDE.md` in a subfolder, when a session starts?

**Setup:** Claude Code 2.1.346, terminal, `claude -p --model haiku --tools ""`, one run (no model cost beyond one short request). A throwaway folder under the home folder, removed afterwards:

```text
<parent>/CLAUDE.md                 marker PARENT
<parent>/proj/  (git init)
<parent>/proj/CLAUDE.md            marker PROJ-CLAUDE (no imports)
<parent>/proj/CLAUDE.local.md      marker LOCAL
<parent>/proj/AGENTS.md            marker PROJ-AGENTS
<parent>/proj/sub/CLAUDE.md        marker SUB
```

The session started in `<parent>/proj` was asked, with no tools, to print the path and first line of every "Contents of" block in its context.

**Result:**

| File | Loaded at start |
| :--- | :--- |
| the user's own `~/.claude/CLAUDE.md` and its imports (here the memory index) | yes |
| `CLAUDE.md` in the folder above the project | yes |
| the project's `CLAUDE.md` | yes |
| the project's `CLAUDE.local.md` | yes |
| the project's `AGENTS.md`, not imported | **no** |
| `sub/CLAUDE.md` | no (loaded on demand, not at start) |

**Side observation:** the same layout under the system temp folder (`/private/tmp/...`) loaded no project or parent file at all, only the user's own files. Not investigated; tests that need project files at start use a folder under the home folder.

**What it means:**

- A file named `AGENTS.md` is in the app's start only when an entry file imports it (as FaberSEP projects do with `@AGENTS.md`). Today the packet counts every `AGENTS.md` as loaded by the app, so in a project whose `CLAUDE.md` does not import it, the desktop packet leaves it out and nothing loads it. Feature 10 `FR-05` fixes this.
- Entry files of the folders above the project are loaded, so they count as loaded by the app.
- A `CLAUDE.md` in a subfolder is not in the start, so it can be an ordinary packet file.

**Not checked:** the desktop app (same Claude Code engine, version 2.1.345 at the time of the other desktop notes). One run on one model; the listing came from the model, which can miss a block, but every file it named matched a marker.
