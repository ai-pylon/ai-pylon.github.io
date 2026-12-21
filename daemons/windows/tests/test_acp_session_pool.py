"""daemons/windows #18: the kiro SESSION pool - pool_id conversations are kiro sessions any warm process serves; the
registry survives a restart (session/load); profile text = the tool-less pylon-text agent; a busy pool queues."""
import os
import sys
import tempfile
import threading
import time

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
sys.path.insert(0, os.path.join(ROOT, "daemons", "windows"))
from caps import system_acp as A  # noqa: E402

fails = []


def ck(name, cond, info=""):
    print(("  PASS " if cond else "  FAIL ") + name + ("" if cond else "  %r" % (info,)))
    if not cond:
        fails.append(name)


class FakeDriver:
    n, sessions, loads = 0, 0, []

    def __init__(self, cwd=None):
        FakeDriver.n += 1
        self.cwd, self.alive, self.session, self.loaded, self.modes = cwd, True, None, set(), {}
        self.delay = 0.0

    def start(self):
        pass

    def stop(self):
        self.alive = False

    def new_session(self, mode=None, cwd=None):
        FakeDriver.sessions += 1
        sid = "sess-%d" % FakeDriver.sessions
        self.loaded.add(sid)
        self.modes[sid] = mode
        return sid

    def load_session(self, sid, mode=None, cwd=None):
        FakeDriver.loads.append((sid, mode))
        self.loaded.add(sid)
        self.modes[sid] = mode

    def prompt(self, text, emit=None, timeout=0, images=None, session=None):
        time.sleep(self.delay)
        return {"ok": True, "content": "%s|%s|%s" % (session, self.modes.get(session), text)}


def main():
    del fails[:]
    A._Driver = FakeDriver
    root = tempfile.mkdtemp(prefix="spool-")
    ck("profile: text prefix / explicit / default full",
       (A.profile_of("text:mail-chat"), A.profile_of("x", "text"), A.profile_of("sidebar")) == ("text", "text", "full"))
    p = A._SessionPool(1, root)
    a1 = p.prompt("text:a", "hi", profile="text", system="SYS")
    b1 = p.prompt("b", "yo", profile="full")
    a2 = p.prompt("text:a", "again", profile="text", system="SYS")
    ck("each conversation keeps its own session", a1["session"] == a2["session"] != b1["session"], (a1, a2, b1))
    ck("the text profile runs the pylon-text agent, full kiro_default",
       "|pylon-text|" in a1["content"] and "|kiro_default|" in b1["content"], (a1["content"], b1["content"]))
    ck("the system text goes in once per conversation",
       a1["content"].endswith("SYS\n\nhi") and a2["content"].endswith("|again"), (a1["content"], a2["content"]))
    ck("one process served both (no extra spawn)", len(p._drivers) == 1, len(p._drivers))
    # a restart: a new pool reads the registry and LOADS the saved session (no new one)
    before = FakeDriver.sessions
    q = A._SessionPool(1, root)
    a3 = q.prompt("text:a", "after restart", profile="text")
    ck("after a restart the conversation is loaded, not new",
       a3["session"] == a1["session"] and FakeDriver.sessions == before and FakeDriver.loads[-1] == (a1["session"], "pylon-text"),
       (a3, FakeDriver.loads[-1:]))
    ck("reset starts a new session", q.prompt("text:a", "x", profile="text", reset=True)["session"] != a1["session"])
    ck("conversations lists session ids", q.conversations()["b"]["session"] == b1["session"], q.conversations())
    # a busy pool queues the next conversation instead of failing
    r = A._SessionPool(1, tempfile.mkdtemp(prefix="spool-"))
    r.prompt("c", "warm")
    r._drivers[0].delay = 0.4
    out = {}
    t = threading.Thread(target=lambda: out.setdefault("c", r.prompt("c", "slow")))
    t.start()
    time.sleep(0.05)
    t0 = time.time()
    out["d"] = r.prompt("d", "queued")
    t.join()
    ck("a second conversation waits for the busy process (queued, not refused)",
       out["d"]["ok"] and time.time() - t0 >= 0.3 and out["c"]["ok"], (out, time.time() - t0))
    # the same conversation never runs twice at once
    r._drivers[0].delay = 0.3
    res, t0 = [], time.time()
    th = [threading.Thread(target=lambda: res.append(r.prompt("c", "parallel"))) for _ in range(2)]
    [x.start() for x in th]
    [x.join() for x in th]
    ck("one prompt per conversation at a time", len(res) == 2 and time.time() - t0 >= 0.55, time.time() - t0)
    ck("forget drops a conversation", q.forget("b") == ["b"] and "b" not in q.conversations())
    print("\nALL PASS" if not fails else "\n%d FAIL" % len(fails))
    return len(fails)


def test_acp_session_pool():
    assert main() == 0, fails


if __name__ == "__main__":
    sys.exit(1 if main() else 0)
