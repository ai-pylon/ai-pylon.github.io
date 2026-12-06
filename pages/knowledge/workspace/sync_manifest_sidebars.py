#!/usr/bin/env python3
"""sync_manifest_sidebars.py — keep manifest.json `sidebars` DERIVED from the JS.

The JS `WS_SIDEBARS` list in src/84_shell.js is the SINGLE SOURCE OF TRUTH for the
workspace's sidebar panels (it owns id/label/icon + the render fn + left/right
side). The manifest's `sidebars` array only needs the SUBSET the gallery
advertises — the entries marked ``manifest: true`` in the JS — as
{type,label,icon,local,description}. Hand-maintaining both drifts; this writes
the manifest array FROM the JS so the JS stays authoritative.

  * default  — rewrite manifest.json `sidebars` from src/84_shell.js (preserving
               each entry's existing `description`).
  * --check  — exit 1 if the manifest is out of sync (for a commit guard), 0 if
               in sync. Does not write.

Only the `sidebars` array is touched; the rest of manifest.json is byte-stable
(json.dump with indent=2, ensure_ascii=False, keys in original order).
"""
from __future__ import annotations

import json
import os
import re
import sys

_HERE = os.path.dirname(os.path.abspath(__file__))
_APP = os.path.dirname(_HERE)
_SRC = os.path.join(_HERE, "src", "84_shell.js")
_MANIFEST = os.path.join(_APP, "manifest.json")


def _decode_js_str(s: str) -> str:
    r"""Decode a JS string literal body: \uXXXX escapes (incl. surrogate pairs)
    and common \x / \n. Good enough for the label/icon fields used here."""
    def _u(m):
        return chr(int(m.group(1), 16))
    s = re.sub(r"\\u([0-9a-fA-F]{4})", _u, s)
    s = re.sub(r"\\x([0-9a-fA-F]{2})", _u, s)
    # Combine surrogate pairs that chr() left as lone surrogates.
    try:
        s = s.encode("utf-16", "surrogatepass").decode("utf-16")
    except Exception:
        pass
    return s


def _parse_ws_sidebars(js: str):
    """Extract the entries marked `manifest: true` from the WS_SIDEBARS array.
    Returns [{type,label,icon}] in declaration order."""
    m = re.search(r"var\s+WS_SIDEBARS\s*=\s*\[(.*?)\];", js, re.S)
    if not m:
        raise SystemExit("WS_SIDEBARS array not found in src/84_shell.js")
    body = m.group(1)
    out = []
    # Each entry is a { ... } object literal on (usually) one line.
    for obj in re.findall(r"\{[^{}]*\}", body):
        if not re.search(r"\bmanifest\s*:\s*true\b", obj):
            continue
        def field(name):
            fm = re.search(r"\b" + name + r"\s*:\s*\"((?:[^\"\\]|\\.)*)\"", obj)
            return _decode_js_str(fm.group(1)) if fm else ""
        entry = {"type": field("id"), "label": field("label")}
        icon = field("icon")
        if icon:
            entry["icon"] = icon
        out.append(entry)
    return out


def _build_sidebars(js_entries, existing):
    """Merge: type/label/icon from the JS; `local:true` + `description` kept from
    the existing manifest entry (description is prose owned in the manifest)."""
    by_type = {e.get("type"): e for e in (existing or [])}
    out = []
    for je in js_entries:
        prev = by_type.get(je["type"], {})
        entry = {"type": je["type"], "label": je["label"]}
        if je.get("icon"):
            entry["icon"] = je["icon"]
        entry["local"] = True
        desc = prev.get("description")
        if desc:
            entry["description"] = desc
        out.append(entry)
    return out


def main(argv):
    check = "--check" in argv
    with open(_SRC, encoding="utf-8") as f:
        js = f.read()
    with open(_MANIFEST, encoding="utf-8") as f:
        raw = f.read()
    manifest = json.loads(raw)

    js_entries = _parse_ws_sidebars(js)
    desired = _build_sidebars(js_entries, manifest.get("sidebars"))
    current = manifest.get("sidebars")

    if current == desired:
        print("manifest sidebars in sync with WS_SIDEBARS (%d)" % len(desired))
        return 0

    if check:
        print("DRIFT: manifest.json `sidebars` differs from WS_SIDEBARS (src/80_app.js).")
        print("  manifest: %s" % [e.get("type") for e in (current or [])])
        print("  js      : %s" % [e.get("type") for e in desired])
        print("  run: py -3 sync_manifest_sidebars.py")
        return 1

    # SURGICAL splice: replace ONLY the "sidebars": [ ... ] array text in the raw
    # file so every other byte (incl. the em-dash in `description`) is untouched.
    m = re.search(r'("sidebars"\s*:\s*)\[.*?\]', raw, re.S)
    if not m:
        raise SystemExit('could not locate the "sidebars": [...] array in manifest.json')
    arr_text = json.dumps(desired, indent=2, ensure_ascii=False)
    arr_text = arr_text.replace("\n", "\n  ")   # one extra level (array sits under a 2-sp key)
    new_raw = raw[:m.start()] + m.group(1) + arr_text + raw[m.end():]
    if json.loads(new_raw).get("sidebars") != desired:
        raise SystemExit("internal: spliced manifest did not round-trip; aborting (no write)")
    with open(_MANIFEST, "w", encoding="utf-8", newline="") as f:
        f.write(new_raw)
    print("manifest `sidebars` rewritten from WS_SIDEBARS (%d entries)" % len(desired))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
