"""The kiro ACP driver keeps the model's THINKING out of the answer: an agent_thought_chunk is streamed as a
'reason' frame (and returned as `reasoning`), only agent_message_chunk text is the answer (delta frames + content);
tool calls / plans / echoed user chunks are no reply text; an update without a sessionUpdate kind is answer text as
before. (A long tool turn's reply used to read 'I'm weighing ... I'm about to emit ...'.)

Run: py -3 pylon-client/daemons/windows/tests/test_acp_thoughts.py
"""
import os
import sys
import threading

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
sys.path.insert(0, os.path.join(ROOT, "daemons", "windows"))
from caps import system_acp as A  # noqa: E402

fails = []


def ck(name, cond, info=""):
    print(("  PASS " if cond else "  FAIL ") + name + ("" if cond else "  %r" % (info,)))
    if not cond:
        fails.append(name)


def upd(kind, text):
    return {"sessionId": "s", "update": {"sessionUpdate": kind, "content": {"type": "text", "text": text}}}


C = A._Driver._classify
ck("answer chunk", C(upd("agent_message_chunk", "Hello")) == ("message", "Hello"))
ck("thought chunk", C(upd("agent_thought_chunk", "I'm weighing X")) == ("thought", "I'm weighing X"))
ck("tool call is not reply text", C({"update": {"sessionUpdate": "tool_call", "title": "read", "content": "x"}}) == ("", ""))
ck("plan is not reply text", C({"update": {"sessionUpdate": "plan", "entries": []}}) == ("", ""))
ck("echoed user chunk is not reply text", C(upd("user_message_chunk", "the prompt")) == ("", ""))
ck("legacy shape (no kind) stays answer text", C({"update": {"content": {"type": "text", "text": "old"}}}) == ("message", "old"))


class FakeDriver(A._Driver):
    """prompt() over a scripted event stream (no kiro-cli process)."""

    def __init__(self, events):
        self.session, self.alive, self.lock, self._prompt_lock = "s", True, threading.Lock(), threading.Lock()
        self.pending, self._events, self._mid, self._sent = {}, list(events), 7, False
        self.usage, self.loaded = {}, set()

    def _send(self, method, params):
        self._sent = True
        return self._mid

    def _drain(self):
        if not self._sent:                  # prompt() first clears stale events, before it sends
            return []
        out, self._events = self._events, []
        with self.lock:
            self.pending[self._mid] = {"result": {}}
        return out


frames = []
d = FakeDriver([{"params": upd("agent_thought_chunk", "I'm about to emit the action. ")},
                {"params": upd("agent_message_chunk", "Draft ")},
                {"params": {"update": {"sessionUpdate": "tool_call", "title": "fs_read"}}},
                {"params": upd("agent_thought_chunk", "I'm weighing the DoD.")},
                {"params": upd("agent_message_chunk", "is ready.")}])
r = d.prompt("x", emit=lambda ev, data: frames.append((ev, data.get("text"))), timeout=5)
ck("answer has only the message text", r.get("content") == "Draft is ready.", r)
ck("thinking returned apart", r.get("reasoning") == "I'm about to emit the action. I'm weighing the DoD.", r)
ck("delta frames = the answer", [t for e, t in frames if e == "delta"] == ["Draft ", "is ready."], frames)
ck("reason frames = the thinking", [t for e, t in frames if e == "reason"] == ["I'm about to emit the action. ", "I'm weighing the DoD."], frames)

print("\n%d failed" % len(fails) if fails else "\nall passed")
sys.exit(1 if fails else 0)
