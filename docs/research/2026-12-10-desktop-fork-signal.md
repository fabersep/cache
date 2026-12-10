---
id: project.faber-cache.research.desktop-fork-signal
type: research
status: verified
last_updated: 2026-12-10
---

# Desktop app: can a hook or a command tell a fork from its base? (2026-12-10)

> **Purpose:** answer feature 06 `R-02` (can the keep-warm command tell a fork from the base) and `R-04` (is there a signal that a fork of the base sent a request, without reading internal files). Setup: Claude desktop app (Code tab), model `claude-haiku-5-5`, an empty scratch folder with project hooks on `SessionStart`, `UserPromptSubmit`, `Stop` and `SessionEnd` that append their stdin JSON and the `CLAUDE*` environment to a log, a skill `/base-ready` that runs a logging command and reads one 34 KB note. Sessions: **B** base (`/base-ready`), **F1** and **F2** forks of B made with the app's Fork action, **N** a new session in the same folder without Fork, then one more message in B. Cache numbers come from the session files (read by the measurer, not by the product).

---

## 1. Summary

| Question | Answer | Evidence |
| :--- | :--- | :--- |
| Does a command inside a session know its own session? | **Yes** | `CLAUDE_CODE_SESSION_ID` and `CLAUDE_CODE_HOST_SESSION_ID` are set for commands and hooks |
| Does a fork get a new session ID? | **Yes** | F1 and F2 each have their own `session_id`; the host ID is `local_<session id>` |
| Does a hook see that a session is a fork? | **Yes** | `SessionStart` has `source: "resume"` for a fork and `"startup"` for a new session |
| Does a hook see **which** session was forked? | **Yes, in text** | The fork's first `UserPromptSubmit` prompt starts with an app note naming the parent's host session ID; it equals the base's `CLAUDE_CODE_HOST_SESSION_ID` |
| Do forks read the base? | **Yes** | F1 read 63,934, wrote 508; F2 read 63,934, wrote 629 |
| Does a new session without Fork read the base? | **No** | N read 29,453 (shared head), wrote 17,663 |

## 2. Hook inputs

1. **Fork `SessionStart`:** `source: "resume"`, a new `session_id`, `session_title` copied from the base, and fields about the inherited context: `seconds_since_last_response`, `context_tokens` (63,957), `prompt_cache_likely_expired` (`false`) and `estimated_cache_write_usd`. A new session's `SessionStart` has `source: "startup"` and none of these.
2. **Fork's first `UserPromptSubmit`:** the `prompt` begins with a `<system-reminder>` from the app: "The user forked this session from another session … the original session this conversation was forked from" with the parent's host session ID (`local_…`). Later prompts of the fork do not repeat it.
3. **Base after a fork:** the base's next prompt begins with an app note that names the fork's session and, after the fork's turn, quotes the fork's last reply. These notes add a few hundred tokens to the base each time it is used.
4. **`Stop`:** includes `session_crons` (scheduled jobs of the session) and `effort`.
5. The fork link is text the app puts into the prompt, not a separate field; its wording can change with an app version. `source: "resume"` alone does not name the parent, and reopening a session also resumes it.

## 3. Cache numbers

| Session | Request | in | write | read |
| :--- | :--- | ---: | ---: | ---: |
| B | first | 2 | 47,239 | 0 |
| B | skill, command and file read | 2 | 15,972 | 47,239 |
| B | reply | 2 | 723 | 63,211 |
| F1 | first own request | 2 | 508 | 63,934 |
| F2 | first own request | 2 | 629 | 63,934 |
| N | first | 2 | 17,663 | 29,453 |
| B | message after the forks | 2 | 890 | 63,934 |

1. The forks read the whole base. N read only the app's shared head and wrote the rest of its start (the auto-loaded memory and rule files) again; it did not read the note the base had loaded.
2. B's own later message read the whole base three minutes after the forks.

## 4. What this means for feature 06

1. **`R-02` (fork or base):** the keep-warm command can take `CLAUDE_CODE_SESSION_ID` from its environment and compare it with the base's recorded ID; a fork has another ID, so the command answers "stop" there. Requests per ping and per stop are still to be measured.
2. **`R-04` (fork activity):** a plugin `UserPromptSubmit` hook can read the fork note in a session's first prompt, record that session as a fork of the base whose host ID it names, and record every later prompt from that session. A ping can be skipped when a fork of the base submitted a prompt within the last 45 minutes. The hook reads only its documented input, no internal file.
3. Because the link is app text, the hook must treat a missing or changed note as "unknown" and keep pinging; it is rechecked on each app version.
4. `SessionStart`'s `prompt_cache_likely_expired` and `estimated_cache_write_usd` could feed the status line (feature 06 `R-03`); not yet checked for a base session or an expired cache.
