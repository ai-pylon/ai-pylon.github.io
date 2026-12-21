#!/usr/bin/env python3
"""Assemble Workspace application, shim, renderer and lazy features from partials.

The application uses src/*.js; the shim uses shim-src/*.js; the buffered document
renderer uses sysdoc-src/*.js; optional modules use git-src/*.js,
preview-settings-src/*.js, maintenance-src/*.js and sso-src/*.js. (The chat's history/inspect
modules went with the legacy chat; the chat is the shared AppUI surface.)
The legacy --split mode only re-slices
app.js and is not needed for normal source edits.

The core retains one shared closure, assembled from ordered src/NN_*.js
partials. Optional features have separate native-module factories with injected
host dependencies. The framework builds/minifies declared page_assets on demand;
this tool keeps disk artifacts current for portable publishing and drift checks.

USAGE:
  python3 build_app_js.py            # concat src/*.js -> app.js (the normal build)
  python3 build_app_js.py --split    # ONE-TIME: slice the CURRENT app.js into
                                      # src/ partials at the ranges below, then
                                      # verify a round-trip (split+concat == orig)
  python3 build_app_js.py --check     # verify app.js == concat(src/*) (CI guard)
  python3 build_app_js.py --precommit # rebuild; if app.js was stale, stage it +
                                      # FAIL so the commit can't ship a stale
                                      # app.js (pre-commit hook; page TODO #3)

The partials simply concatenate in filename order; the cut points are complete
top-level statement boundaries inside the IIFE (section banners), so the joined
output is identical to the original. `standalone.py` calls build() on startup so
a served app.js is never stale vs src/.
"""
from __future__ import annotations

import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "src")
APP = os.path.join(HERE, "app.js")
SHIM_SRC = os.path.join(HERE, "shim-src")
SHIM = os.path.join(HERE, "appui-shim.js")
SYSDOC_SRC = os.path.join(HERE, "sysdoc-src")
SYSDOC = os.path.join(HERE, "sysdoc-html.js")
GIT_SRC = os.path.join(HERE, "git-src")
GIT = os.path.join(HERE, "git-dialogs.js")
# (mcp-src/ -> mcp-dialogs.js was retired 2026-11-19: the MCP/skills dialog is the shared AppUIToolWiring)
PREVIEW_SETTINGS_SRC = os.path.join(HERE, "preview-settings-src")
PREVIEW_SETTINGS = os.path.join(HERE, "preview-settings.js")
MAINTENANCE_SRC = os.path.join(HERE, "maintenance-src")
MAINTENANCE = os.path.join(HERE, "maintenance-dialogs.js")
SSO_SRC = os.path.join(HERE, "sso-src")
SSO = os.path.join(HERE, "sso-dialogs.js")
EXPLAINER_SRC = os.path.join(HERE, "explainer-src")
EXPLAINER = os.path.join(HERE, "explainer.js")
DATABASES_SRC = os.path.join(HERE, "databases-src")
DATABASES = os.path.join(HERE, "databases.js")
CREDENTIALS_SRC = os.path.join(HERE, "credentials-src")
CREDENTIALS = os.path.join(HERE, "credentials-dialogs.js")
SOURCE_LINKS_SRC = os.path.join(HERE, "source-links-src")
SOURCE_LINKS = os.path.join(HERE, "source-links-dialogs.js")
SOURCE_PICKERS_SRC = os.path.join(HERE, "source-pickers-src")
SOURCE_PICKERS = os.path.join(HERE, "source-pickers-dialogs.js")
FPT_VIEW_SRC = os.path.join(HERE, "fpt-view-src")
FPT_VIEW = os.path.join(HERE, "fpt-view.js")
CODE_SERVICES_SRC = os.path.join(HERE, "code-services-src")
CODE_SERVICES = os.path.join(HERE, "code-services.js")
VIS_SRC = os.path.join(HERE, "vis-src")          # NEXT4 #18: on-demand half of 16_vis_endpoints
VIS = os.path.join(HERE, "vis-extras.js")
ARTIFACTS = ((SRC, APP), (SHIM_SRC, SHIM), (SYSDOC_SRC, SYSDOC),
             (GIT_SRC, GIT), (PREVIEW_SETTINGS_SRC, PREVIEW_SETTINGS),
             (MAINTENANCE_SRC, MAINTENANCE), (SSO_SRC, SSO),
             (EXPLAINER_SRC, EXPLAINER), (DATABASES_SRC, DATABASES),
             (CREDENTIALS_SRC, CREDENTIALS), (SOURCE_LINKS_SRC, SOURCE_LINKS),
             (SOURCE_PICKERS_SRC, SOURCE_PICKERS), (FPT_VIEW_SRC, FPT_VIEW),
             (CODE_SERVICES_SRC, CODE_SERVICES), (VIS_SRC, VIS),
             (os.path.join(HERE, 'health-src'), os.path.join(HERE, 'health.js')),
             (os.path.join(HERE, 'source-restore-src'), os.path.join(HERE, 'source-restore.js')))

# One-time split BOUNDARIES: each (regex, partial-name) marks where a new partial
# STARTS (the banner line). The first partial starts at line 1. Boundaries are
# matched against the CURRENT app.js (robust to line drift), and the last partial
# runs to EOF. Only used by --split. Each boundary is a complete top-level
# statement seam (a section banner inside the IIFE), so the join is identical.
_BOUNDARIES = [
    (r"^  // ===== Vendored from file_storage", "10_preview.js"),
    (r"^  // ===== PREVIEWER REGISTRY \(framework\)", "15_preview2.js"),
    (r"^  // ===== FOLDER TEXT INDEX", "20_index.js"),
    (r"^  // ===== WORKSPACE SWITCHER", "30_workspace.js"),
    (r"^  // ----- Workspace tab: the user's remote workspace as a WRITABLE FILE TREE", "35_workspace2.js"),
    (r"^  // ---------- Interactive SSO enrollment viewer", "40_sso.js"),
    (r"^  // ===== PURPOSE-GROUPED SOURCE", "50_sources.js"),
    (r"^  // ---------- CONTENT TABS", "60_content.js"),
    (r"^  // ---------- preview RIGHT-CLICK context menu", "65_content2.js"),
    (r"^  // ---------- right sidebar: chat", "70_feedback.js"),
    (r"^  // ---------- right sidebar: AI chat", "72_chat.js"),
    (r"^  function _historyKey\(\)", "74_chat2.js"),
    (r"^  // ---------- content ---------- //", "80_app.js"),
]
_FIRST = "00_head.js"


def _read(path):
    with open(path, "r", encoding="utf-8", newline="") as fh:
        return fh.read()


def _same(a, b):
    """Equal up to line endings: git's eol conversion (core.autocrlf / .gitattributes) decides whether a checkout has
    CRLF or LF, independently for the partials and the artifact - a byte compare then reports a drift that is not
    one (ci_guards appjs, 2026-12-01). Content drift is still caught."""
    return a == b or a.replace("\r\n", "\n") == b.replace("\r\n", "\n")


def split():
    """Slice the CURRENT app.js into src/ partials at the banner boundaries, then
    verify the round-trip (concat(src/*) == original, byte-for-byte).

    We slice the RAW text at line-START offsets (not split/join on \n, which would
    collapse blank-line seams) so the concatenation is identical to the original."""
    import re
    text = _read(APP)
    lines = text.split("\n")
    # Offset (char index) where each 1-based line STARTS in the raw text.
    line_start = [0] * (len(lines) + 2)
    off = 0
    for i, l in enumerate(lines, 1):
        line_start[i] = off
        off += len(l) + 1   # +1 for the '\n' that split removed
    # Find each boundary's 1-based line number (first partial starts at line 1).
    starts = [(1, _FIRST)]
    for pat, name in _BOUNDARIES:
        rx = re.compile(pat)
        ln = next((i for i, l in enumerate(lines, 1) if rx.match(l)), None)
        if ln is None:
            raise SystemExit("split: boundary not found: %s" % pat)
        starts.append((ln, name))
    starts.sort()
    os.makedirs(SRC, exist_ok=True)
    for idx, (lo, name) in enumerate(starts):
        start_off = line_start[lo]
        end_off = line_start[starts[idx + 1][0]] if idx + 1 < len(starts) else len(text)
        with open(os.path.join(SRC, name), "w", encoding="utf-8", newline="") as fh:
            fh.write(text[start_off:end_off])
    built = _concat_text()
    if built != text:
        raise SystemExit("SPLIT ROUND-TRIP MISMATCH (byte) — not overwriting app.js.")
    print("split OK: %d partials in src/, round-trip byte-identical" % len(starts))


def _partials(source=SRC):
    if not os.path.isdir(source):
        return []
    return [os.path.join(source, f) for f in sorted(os.listdir(source)) if f.endswith(".js")]


def _concat_text(source=SRC, artifact=APP):
    parts = _partials(source)
    if not parts:
        return _read(artifact)   # no src yet → unchanged
    # Verbatim concatenation — each partial already carries its exact trailing
    # newline (the slices are raw substrings of the original), so the join is
    # byte-identical to the source. Do NOT inject extra newlines at seams.
    text = "".join(_read(p) for p in parts)
    if source == SHIM_SRC:
        # Portable pages receive the SAME renderer as hosted AppUI pages. Keep
        # its implementation in the library, not copied into shim-src.
        renderer = os.path.abspath(os.path.join(
            HERE, "..", "..", "..", "appui", "ui",   # pylon-client/appui (this page is pylon-client/pages/<g>/<n>)
            "components", "rag-results.js"))
        text += "\n" + _read(renderer)
        styles = os.path.abspath(os.path.join(
            HERE, "..", "..", "..", "appui", "src",   # pylon-client/appui (this page is pylon-client/pages/<g>/<n>)
            "runtime", "document-styles.js"))
        text += "\n" + _read(styles)
        layout = os.path.join(os.path.dirname(styles), "document-layout.js")
        text += "\n" + _read(layout)
        lazy_feature = os.path.join(os.path.dirname(styles), "lazy-feature.js")
        text += "\n" + _read(lazy_feature)
        # Narrow-screen sidebar drawers + the status-bar sidebar toggles (used by shim-src/35_compact.js).
        drawers = os.path.abspath(os.path.join(os.path.dirname(renderer), "..", "shell", "sidebar-drawers.js"))
        text += "\n" + _read(drawers)
    return text


def precommit():
    """Pre-commit guard: rebuild app.js from src/, and if that CHANGED app.js,
    re-stage it and FAIL — so a staged src edit can never be committed with a
    stale generated app.js (the "concurrent edit silently clobbers app.js" / the
    "hand-edited app.js vanishes on next rebuild" traps, page TODO #3).

    Pattern: standard generated-file pre-commit behavior — if the artifact was
    out of date we fix it, stage the fix, and exit non-zero asking for a re-commit
    so the author SEES the regenerated app.js land in the same commit."""
    import subprocess
    changed = build()
    if not changed:
        return 0
    # app.js was stale vs src/ — stage the freshly built artifact so the author's
    # next `git commit` includes the correct app.js, then block THIS commit.
    try:
        subprocess.run(["git", "add", "--", *(artifact for _, artifact in ARTIFACTS)], cwd=HERE, check=False)
    except Exception:
        pass
    print("Workspace JavaScript artifacts were OUT OF SYNC — rebuilt + staged them.")
    print("Re-run your commit so the regenerated artifacts are included.")
    return 1


def build():
    """Assemble all generated scripts; return whether any changed."""
    changed = False
    for source, artifact in ARTIFACTS:
        if not _partials(source):
            continue
        built = _concat_text(source, artifact)
        cur = _read(artifact) if os.path.isfile(artifact) else ""
        if not _same(built, cur):
            with open(artifact, "w", encoding="utf-8", newline="") as fh:
                fh.write(built)
            changed = True
    return changed


def check():
    """CI guard for all generated artifacts. Exit 1 on drift."""
    drift = bool(check_dialog_forms())
    for source, artifact in ARTIFACTS:
        if not _partials(source):
            continue
        built = _concat_text(source, artifact)
        cur = _read(artifact) if os.path.isfile(artifact) else ""
        if not _same(built, cur):
            print("DRIFT: %s differs from its partials. Run build_app_js.py." % os.path.basename(artifact))
            drift = True
        else:
            print("%s is in sync with its partials" % os.path.basename(artifact))
    return int(drift)


def check_dialog_forms():
    """Reject HTML form strings in page sources: AppUIDialog owns the form.

    DOM-built forms (the connection view) are safe; parsing an HTML form string
    inside a dialog's existing form silently discards the nested opening tag.
    Skip comments so documentation mentioning <form> remains valid.
    """
    import re
    tokens = re.compile(r"//[^\n]*|/\*[\s\S]*?\*/|'(?:\\.|[^'\\])*'|\"(?:\\.|[^\"\\])*\"|`(?:\\.|[^`\\])*`")
    errors = []
    for source, _ in ARTIFACTS:
        if source in (SHIM_SRC, SYSDOC_SRC):
            continue
        for path in _partials(source):
            text = _read(path)
            for match in tokens.finditer(text):
                literal = match.group()
                if literal.startswith(("//", "/*")):
                    continue
                if re.search(r"<form\b", literal, re.I):
                    line = text.count("\n", 0, match.start()) + 1
                    error = "%s:%d: HTML <form> string can nest inside AppUIDialog; use a <div> body" % (path if os.path.splitdrive(path)[0].lower() != os.path.splitdrive(HERE)[0].lower() else os.path.relpath(path, HERE), line)
                    print(error)
                    errors.append(error)
    return errors


if __name__ == "__main__":
    arg = sys.argv[1] if len(sys.argv) > 1 else "build"
    if arg == "--split":
        split()
    elif arg == "--check":
        raise SystemExit(check())
    elif arg == "--precommit":
        raise SystemExit(precommit())
    else:
        changed = build()
        print("Workspace JavaScript artifacts rebuilt" if changed else "Workspace JavaScript artifacts already current")
