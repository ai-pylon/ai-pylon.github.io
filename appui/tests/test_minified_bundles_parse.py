"""Regression: AppUI bundles stay parseable after rjsmin minification (a '//' inside a regex literal is read as a comment).

    py -3.10 -m pytest pylon-client/appui/tests/test_minified_bundles_parse.py -q
"""
import pathlib, shutil, subprocess, sys, tempfile
import pytest

ROOT = pathlib.Path(__file__).resolve().parents[1]
FILES = ["ui/components/retrieval-chat.js", "ui/components/chat-view.js"]


@pytest.mark.parametrize("rel", FILES)
def test_minified_component_parses(rel):
    rjsmin = pytest.importorskip("rjsmin")
    node = shutil.which("node")
    if not node:
        pytest.skip("node unavailable")
    src = (ROOT / rel)
    if not src.exists():
        pytest.skip("missing " + rel)
    out = rjsmin.jsmin(src.read_text(encoding="utf-8"))
    with tempfile.TemporaryDirectory() as d:
        f = pathlib.Path(d) / "m.js"
        f.write_text(out, encoding="utf-8")
        r = subprocess.run([node, "--check", str(f)], capture_output=True, text=True)
        assert r.returncode == 0, r.stderr[:500]
