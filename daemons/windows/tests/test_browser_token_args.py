"""cap:system.browser.token: no company web app is built in - the caller's stage_url (https only) and origins decide
which extra tabs are scanned and which page is staged; Microsoft defaults otherwise."""
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from caps import system_browser_token as T  # noqa: E402


class BrowserTokenArgs(unittest.TestCase):
    def test_nothing_company_specific_built_in(self):
        self.assertFalse(hasattr(T, "_STAGE_URL"))
        self.assertEqual(set(T._AUD), {"graph", "teams", "outlook"})
        self.assertTrue(all("microsoft" in h or h.endswith(".com") for h in T._MS_HOSTS))

    def test_stage_url_is_https_only(self):
        self.assertEqual(T._stage_url({}), T._TEAMS_URL)
        self.assertEqual(T._stage_url({"stage_url": "https://app.example.com/x"}), "https://app.example.com/x")
        self.assertEqual(T._stage_url({"stage_url": "javascript:alert(1)"}), T._TEAMS_URL)
        self.assertEqual(T._stage_url({"stage_url": "http://app.example.com/"}), T._TEAMS_URL)

    def test_origins_bounded_and_normalised(self):
        self.assertEqual(T._origins({}), ())
        self.assertEqual(T._origins({"origins": "App.Example.com"}), ("app.example.com",))
        self.assertEqual(len(T._origins({"origins": ["h%d.example.com" % i for i in range(20)]})), 8)

    def test_extra_origins_widen_the_tab_scan(self):
        tabs = [{"url": "https://teams.microsoft.com/v2/", "webSocketDebuggerUrl": "ws://a"},
                {"url": "https://app.example.com/", "webSocketDebuggerUrl": "ws://b"},
                {"url": "https://other.example.org/", "webSocketDebuggerUrl": "ws://c"}]
        with patch.object(T.cdp, "page_tabs", return_value=tabs):
            self.assertEqual([t["webSocketDebuggerUrl"] for t in T._ms_tabs()], ["ws://a"])
            self.assertEqual([t["webSocketDebuggerUrl"] for t in T._ms_tabs(("app.example.com",))], ["ws://a", "ws://b"])


if __name__ == "__main__":
    unittest.main()
