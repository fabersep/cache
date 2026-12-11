---
name: faber-base
description: Start a Claude desktop morning base session that loads the project packet for FaberSEP Cache.
---

# faber-base — Claude Desktop Morning Base

Load the project's desktop packet into this session so every fork made from it reads the whole prefix from cache.

## Step 1: Check `faber-cache`

Run:

```bash
command -v faber-cache && faber-cache --version
```

If `faber-cache` is not installed, or if its version is older than `0.5.0` (or `faber-cache desktop-base --help` is not supported):
- Print:
  `faber-cache is not installed or is too old for this plugin. Install or update it with: npm install -g @fabersep/cache`
- **Stop immediately.** Do not record a base or read any packet files.

## Step 2: Render the desktop packet and record the base

Run one command in the project folder, passing the model ID you are running on (the desktop `SessionStart` hook does not report the model, so this session reports it):

```bash
faber-cache desktop-base --project . --model <your-model-id>
```

`faber-cache` reads `CLAUDE_CODE_SESSION_ID` and `CLAUDE_CODE_HOST_SESSION_ID` from the command environment, records the base (replacing any earlier base for this same project and model, while keeping bases on other models separate), and prints **only** the list of rendered packet file paths, one per line.

## Step 3: Read every listed packet file

Call `Read` on **every** file path printed by `faber-cache desktop-base`, in order, so the packet content becomes part of this session.

The first file's header lists:
- `Packet files:` — the files loaded from the desktop packet
- `Loaded by the app (not duplicated here):` — the entry files (`CLAUDE.md`, `AGENTS.md`, imports, memory index) that the desktop app already loaded automatically

## Step 4: Report files and usage

Reply concisely with:
1. Which files were loaded by the app and which files came from the desktop packet (taken from the first file's header).
2. This exact one-line usage note:
   `Fork this base for each task (keep forks on this base's model and effort); a fork inside the hour keeps it warm; a new session without Fork does not use it.`
