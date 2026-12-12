---
summary: "Every change, new feature or investigation considers both the Claude desktop app and the terminal; their behavior differs"
type: rule
tags: [desktop, terminal, claude-code, surfaces]
aliases:
  - "desktop and terminal both"
  - "two surfaces differ"
  - "desktop vs terminal behavior"
l0: none
---

For any change, new capability or investigation in this project, cover both Claude Code surfaces: the desktop app (morning base session, Fork action, plugin hooks and status band, feature 06) and the terminal and runners (packet in the system prompt via `run`/`open`, feature 05). Their mechanisms differ, so a behavior, failure mode or fix found on one does not carry over to the other by default.

**Why:** owner, 2026-12-12: the two surfaces behave differently (for example, the desktop app accepts no system-prompt addition, so its cache rests on a forked base, while the terminal reuses the packet in the system prompt).

**How to apply:** in specs, designs, error handling and answers, state the effect on desktop and on terminal separately; when one surface is out of scope, say so explicitly.
