"""IMPROVEMENTS_NEXT #8/#9: the kiro ACP pool evicts the LRU idle pinned driver for a new pool_id instead of
refusing ('kiro pool at capacity'), never a driver mid-prompt; on_unload stops every driver before a hot reload."""
import os
import sys
import time

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
sys.path.insert(0, os.path.join(ROOT, "daemons", "windows"))
os.environ["KIRO_POOL_EVICT_MIN_IDLE"] = "0"
from caps import system_acp as A  # noqa: E402

fails = []


def ck(name, cond, info=""):
    print(("  PASS " if cond else "  FAIL ") + name + ("" if cond else "  %r" % (info,)))
    if not cond:
        fails.append(name)


class FakeDriver:
    n = 0

    def __init__(self):
        FakeDriver.n += 1
        self.id, self.alive, self.session, self.stopped = FakeDriver.n, True, "s%d" % FakeDriver.n, False

    def start(self):
        pass

    def stop(self):
        self.stopped, self.alive = True, False

    def reset_session(self):
        return True


def main():
    """The original checks (APPFORGE_MULTIUSER_NEXT #27: run from main(), not at import, so pytest collects the
    folder instead of stopping at this module's sys.exit)."""
    del fails[:]
    A._Driver = FakeDriver
    p = A._Pool(2)
    a = p.pinned("a")
    p.touch_pinned("a")
    time.sleep(0.01)
    b = p.pinned("b")
    p.touch_pinned("b")
    c = p.pinned("c")                                  # full: evicts the least recently used idle one (a)
    ck("a full pool evicts the LRU idle pinned driver", a.stopped and not b.stopped and set(p.pinned_ids()) == {"b", "c"},
       p.pinned_ids())
    ck("the slot count is unchanged", p._created == 2, p._created)
    # c is still mid-prompt (no touch yet), b idle -> d evicts b, then e finds every driver busy
    d = p.pinned("d")
    ck("the busy driver is kept, the idle one goes", b.stopped and not c.stopped, p.pinned_ids())
    try:
        p.pinned("e", timeout=0.1)
        ck("all busy -> a clean capacity error", False)
    except RuntimeError as exc:
        ck("all busy -> a clean capacity error", "busy" in str(exc), exc)
    p.touch_pinned("c")
    p.touch_pinned("d")
    A._POOL = p
    r = A.on_unload()
    ck("on_unload stops every pool driver", c.stopped and d.stopped and A._POOL is None and r["stopped_pool"] == 2, r)
    print("\nALL PASS" if not fails else "\n%d FAIL" % len(fails))
    return len(fails)


def test_acp_pool_evict():
    assert main() == 0, fails


if __name__ == "__main__":
    sys.exit(1 if main() else 0)
