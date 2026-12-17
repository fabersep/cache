"""Run one interactive Claude Code session in a pseudo-terminal until its first reply, then exit it.

    python3 bench/pty_session.py <session-folder> <timeout-seconds> -- <command> [args...]

Used by bench/terminal-start.mjs (feature 12 FR-02, FR-06): the command is `claude <prompt>` or
`faber-cache open ... -- <prompt>`. The helper accepts the folder-trust prompt if it appears, waits
until a new session file in <session-folder> holds a finished assistant reply, then types /exit and
waits for the command to end (killing it after a grace period). It prints the new session's ID.
Nothing of the session's text is printed.
"""
import json
import os
import pty
import re
import select
import signal
import sys
import time

ANSI = re.compile(rb"\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*\x07")


def finished_sessions(folder, before, since):
    """Interactive sessions (entrypoint cli) with an own assistant reply that ended after `since`.

    A fork's file starts with its parent's requests copied under the fork's own ID; a reply counts
    only when its message ID appears in no other session file of the folder.
    """
    try:
        names = [n for n in os.listdir(folder) if n.endswith(".jsonl")]
    except FileNotFoundError:
        return []
    texts = {}
    for n in names:
        try:
            with open(os.path.join(folder, n), "rb") as f:
                texts[n] = f.read()
        except OSError:
            continue
    ids_by_file = {}
    for n, text in texts.items():
        ids = set()
        for line in text.splitlines():
            try:
                e = json.loads(line)
            except ValueError:
                continue
            mid = (e.get("message") or {}).get("id") if e.get("type") == "assistant" else None
            if mid:
                ids.add(mid)
        ids_by_file[n] = ids
    found = []
    for n, text in texts.items():
        if n in before or b'"entrypoint":"cli"' not in text:
            continue
        sid = n[: -len(".jsonl")]
        others = set().union(*(v for k, v in ids_by_file.items() if k != n))
        for line in text.splitlines():
            try:
                e = json.loads(line)
            except ValueError:
                continue
            msg = e.get("message") or {}
            if (
                e.get("type") == "assistant"
                and e.get("sessionId") == sid
                and msg.get("stop_reason") == "end_turn"
                and msg.get("id") not in others
                and str(e.get("timestamp", "")) >= since
            ):
                found.append(sid)
                break
    return found


def debug(msg):
    if os.environ.get("PTY_DEBUG"):
        sys.stderr.write(f"[pty {time.strftime('%H:%M:%S')}] {msg}\n")
        sys.stderr.flush()


def main():
    folder, timeout = sys.argv[1], float(sys.argv[2])
    cmd = sys.argv[sys.argv.index("--") + 1 :]
    before = set(os.listdir(folder)) if os.path.isdir(folder) else set()
    since = time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime())
    pid, fd = pty.fork()
    if pid == 0:
        os.execvp(cmd[0], cmd)
    deadline = time.time() + timeout
    seen = b""
    trusted = False
    last_answer = 0.0
    pending = b""
    done = None
    exit_sent = None
    while True:
        r, _, _ = select.select([fd], [], [], 0.5)
        if r:
            try:
                chunk = os.read(fd, 65536)
            except OSError:
                break
            if not chunk:
                break
            seen = (seen + ANSI.sub(b"", chunk))[-8000:]
            pending = (pending + re.sub(rb"\s+", b"", ANSI.sub(b"", chunk)))[-6000:]
        # Start-up dialogs: the throwaway folder is our own copy, so move from "No, exit" to "Yes,
        # I trust this folder"; any other dialog (browser tools, notices) keeps its default answer.
        flat = pending
        if re.search(rb"entertoconfirm", flat, re.I) and time.time() - last_answer > 2:
            time.sleep(0.5)
            if not trusted and re.search(rb"trustthisfolder", flat, re.I):
                os.write(fd, b"\x1b[B")
                time.sleep(0.3)
                trusted = True
                debug("trust prompt answered")
            else:
                debug("dialog answered with its default")
            os.write(fd, b"\r")
            last_answer = time.time()
            pending = b""
        if done is None:
            ids = finished_sessions(folder, before, since)
            if ids:
                done = ids[0]
                debug("reply finished")
                time.sleep(2)
                os.write(fd, b"/exit\r")
                exit_sent = time.time()
        if exit_sent and time.time() - exit_sent > 20:
            os.kill(pid, signal.SIGKILL)
            exit_sent = None
        if time.time() > deadline:
            debug("deadline; screen tail: " + seen.decode("utf8", "replace")[-1500:])
            os.kill(pid, signal.SIGTERM)
            time.sleep(3)
            try:
                os.kill(pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            break
        wpid, _ = os.waitpid(pid, os.WNOHANG)
        if wpid:
            break
    for _ in range(50):
        try:
            if os.waitpid(pid, os.WNOHANG)[0]:
                break
        except ChildProcessError:
            break
        time.sleep(0.1)
    if not done:
        sys.stderr.write("no finished session found before the timeout\n")
        if os.environ.get("PTY_DEBUG"):
            sys.stderr.write(seen.decode("utf8", "replace")[-3000:] + "\n")
        sys.exit(1)
    print(done)


if __name__ == "__main__":
    main()
