#!/usr/bin/env python3
"""bump_version — safely bump the app.js?v=N cache-buster in index.html.

WHY: hand-editing index.html to bump ``<script src="app.js?v=N">`` with
PowerShell ``Set-Content -Encoding utf8`` injects a UTF-8 BOM, and a .NET
``ReadAllText``/``WriteAllText`` round-trip has mojibake-corrupted every em-dash
and arrow in the file. Both have bitten this page (see the page TODO). This
helper does the ONE safe thing: read index.html as UTF-8 WITHOUT a BOM, rewrite
only the version number, and write it back byte-for-byte (same encoding, same
line endings, NO BOM) so nothing else in the file can change.

USAGE (run from anywhere; paths resolve beside this script):
  python3 bump_version.py              # bump N -> N+1
  python3 bump_version.py --set 800    # set an explicit version
  python3 bump_version.py --check      # print the current version, change nothing

Exit codes: 0 ok / 1 on error (no app.js?v= tag found, bad --set value, etc.).
Prints the old -> new version on a successful bump.
"""
from __future__ import annotations

import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
INDEX = os.path.join(HERE, "index.html")

# Matches the cache-buster in: <script src="app.js?v=749"></script>
# Group 1 = everything up to the number, group 2 = the digits, group 3 = the tail.
_VER_RE = re.compile(r'(<script\s+src="app\.js\?v=)(\d+)(")')


def _read(path: str) -> str:
    # newline="" preserves the file's existing line endings verbatim; utf-8
    # (NOT utf-8-sig) never writes a BOM and tolerates a stray leading BOM on read.
    with open(path, "r", encoding="utf-8-sig", newline="") as fh:
        return fh.read()


def _write(path: str, text: str) -> None:
    with open(path, "w", encoding="utf-8", newline="") as fh:
        fh.write(text)


def _current(text: str) -> int:
    m = _VER_RE.search(text)
    if not m:
        raise SystemExit('bump_version: no <script src="app.js?v=N"> tag in index.html')
    return int(m.group(2))


def main(argv):
    arg = argv[1] if len(argv) > 1 else "--bump"
    text = _read(INDEX)
    cur = _current(text)

    if arg == "--check":
        print(cur)
        return 0

    if arg == "--set":
        if len(argv) < 3 or not argv[2].isdigit():
            raise SystemExit("bump_version: --set needs a non-negative integer, e.g. --set 800")
        new = int(argv[2])
    elif arg in ("--bump", "build", ""):
        new = cur + 1
    else:
        raise SystemExit("bump_version: unknown arg %r (use --bump | --set N | --check)" % arg)

    if new == cur:
        print("app.js?v=%d (unchanged)" % cur)
        return 0

    new_text, n = _VER_RE.subn(lambda m: m.group(1) + str(new) + m.group(3), text, count=1)
    if n != 1:
        raise SystemExit("bump_version: failed to rewrite the version tag")
    _write(INDEX, new_text)
    print("app.js?v=%d -> %d" % (cur, new))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
