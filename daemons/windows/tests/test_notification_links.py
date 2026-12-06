"""Hermetic test: the tray pane / toast open a notification link with the SERVER part.

A stored notification link is page-relative ('/apps/platform/log/?...'). The pane (the "notification bubble window")
and the toast passed it straight to os.startfile, which cannot open a bare path. They now resolve it against the
framework URL the daemon talks to.

Run: py -3 daemons/windows/tests/test_notification_links.py
"""
import importlib
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
CAPS = os.path.join(ROOT, "daemons", "windows", "caps")
sys.path.insert(0, CAPS)                       # how the tray host runs them: sibling top-level modules
OPENED = []


def fake_startfile(target):
    OPENED.append(target)


os.startfile = fake_startfile                  # (Windows has it; this keeps the test portable and silent)
u = importlib.import_module("_urlutil")
FW = "http://127.0.0.1:8910"
REL = "/apps/platform/log/?source=file%2Fvfs&level=error%2Ccritical&trace_id=abc"

assert u.absolute(REL, FW) == FW + REL
assert u.absolute(REL, FW + "/") == FW + REL, "no double slash"
assert u.absolute(REL, "http://other-host:9000") == "http://other-host:9000" + REL, "follows the framework the daemon dials"
assert u.absolute("https://e.com/x", FW) == "https://e.com/x" and u.absolute("mailto:a@b", FW) == "mailto:a@b"
assert u.absolute("//cdn.e.com/x", FW) == "//cdn.e.com/x" and u.absolute("", FW) == "" and u.absolute(None, FW) == ""
assert u.absolute(REL, "") == REL, "no framework url known -> unchanged (never invent a host)"

# the pane (the notification bubble window)
pane = importlib.import_module("_tray_pane")
pane.open_link(REL, FW)
assert OPENED[-1] == FW + REL, OPENED
pane.open_link("https://x.example/a", FW)
assert OPENED[-1] == "https://x.example/a"
n = len(OPENED)
pane.open_link("", FW)
assert len(OPENED) == n, "an empty link opens nothing"
assert pane._extract_url({"url": REL, "message": ""}) == REL, "the pane still receives the stored relative link"
assert pane._extract_url({"url": "", "message": "go to https://e.com/p now"}) == "https://e.com/p"

# the toast (body click and custom buttons)
toast = importlib.import_module("_toast")
toast._open_url(REL, FW)
assert OPENED[-1] == FW + REL, OPENED
toast._open_url(FW + REL, FW)
assert OPENED[-1] == FW + REL, "an already-absolute link is not doubled"
toast._open_url("", FW)
assert OPENED[-1] == FW + REL
# the tray host (balloon fallback, pending_url, open=true) shares the same resolution
host_mod = importlib.import_module("_tray_host")
h = host_mod.TrayHost(FW)
h._open_url(REL)
assert OPENED[-1] == FW + REL, OPENED
h._open_url("https://x.example/a")
assert OPENED[-1] == "https://x.example/a"
n = len(OPENED)
h._open_url("")
assert len(OPENED) == n
h2 = host_mod.TrayHost("http://remote-box:9000/")
h2._open_url(REL)
assert OPENED[-1] == "http://remote-box:9000" + REL, "resolves against the framework THIS host dials"
print("PASS: notification links - pane + toast resolve a page-relative link against the framework url (absolute/empty/mailto untouched)")
