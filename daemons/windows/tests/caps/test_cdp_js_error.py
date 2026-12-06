"""_cdp_common.js_error: a script error from cdp.eval carries the thrown error, its first stack frames and the tab's page
url instead of CDP's bare "Uncaught" (CODE_EXPLAINERS_NEXT2 #5).

    py -3.10 -m pytest daemons/windows/tests/caps/test_cdp_js_error.py -q
"""
import importlib.util
import os
import sys
import types

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "..", ".."))
CAPS = os.path.join(ROOT, "daemons", "windows", "caps")
sys.modules.setdefault("websocket", types.ModuleType("websocket"))      # the module imports it; not needed here
spec = importlib.util.spec_from_file_location("cdp_common_jserr", os.path.join(CAPS, "_cdp_common.py"))
cdp = importlib.util.module_from_spec(spec)
sys.path.insert(0, CAPS)
spec.loader.exec_module(cdp)

PAGE = {"url": "http://127.0.0.1/apps/media/video/"}


def test_bare_uncaught_gets_description_stack_and_page():
    det = {"text": "Uncaught", "lineNumber": 0, "columnNumber": 4,
           "exception": {"description": "TypeError: Cannot read properties of null (reading 'sidebars')\n"
                                        "    at activate (http://x/ai.js:12:9)\n    at <anonymous>:1:5"}}
    s = cdp.js_error(det, PAGE)
    assert s.startswith("Uncaught TypeError: Cannot read properties of null (reading 'sidebars')")
    assert "at activate (http://x/ai.js:12:9) | at <anonymous>:1:5" in s
    assert s.endswith("[page http://127.0.0.1/apps/media/video/]")


def test_text_already_has_message_no_stack_gives_location():
    det = {"text": "Uncaught (in promise) ReferenceError: AppUIAssets is not defined", "lineNumber": 2,
           "columnNumber": 0, "url": "", "exception": {"description": "ReferenceError: AppUIAssets is not defined"}}
    s = cdp.js_error(det)
    assert s == "Uncaught (in promise) ReferenceError: AppUIAssets is not defined (at <eval>:3:1)"


def test_thrown_value_and_empty():
    assert cdp.js_error({"text": "Uncaught", "exception": {"value": "boom"}}) == "Uncaught boom"
    assert cdp.js_error({}) == "JS error"
    assert len(cdp.js_error({"text": "x" * 5000})) == 2000
