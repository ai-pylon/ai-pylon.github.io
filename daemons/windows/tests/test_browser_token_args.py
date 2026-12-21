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
        self.assertEqual(T._stage_url({}), "")
        self.assertEqual(T._stage_url({"stage_url": "https://app.example.com/x"}), "https://app.example.com/x")
        self.assertEqual(T._stage_url({"stage_url": "javascript:alert(1)"}), "")
        self.assertEqual(T._stage_url({"stage_url": "http://app.example.com/"}), "")

    def test_token_miss_never_opens_an_implicit_teams_page(self):
        with patch.object(T, '_ensure_endpoint', return_value=None), \
             patch.object(T, '_scan_for_audience', return_value=(None, '')), \
             patch.object(T.cdp, 'open_tab') as open_tab:
            for audience in ('graph', 'outlook', 'teams'):
                result = T.get({'audience': audience, 'no_cache': True, 'no_nudge': True}, {})
                self.assertFalse(result['ok'])
            open_tab.assert_not_called()

    def test_passive_token_checks_do_not_start_or_nudge_browser(self):
        from caps import _edge_profile as edge
        with patch.object(T.cdp, 'http_json', side_effect=OSError('not running')), \
             patch.object(T.cdp, '_AVAIL_OK_UNTIL', 0.0), \
             patch.object(edge, 'ensure_running') as launch, \
             patch.object(T, '_nudge_and_rescan') as nudge:
            for args in ({'audience': 'graph', 'no_cache': True},
                         {'audience': 'graph', 'no_cache': True, 'stage': False, 'stage_url': 'https://app.example.com/'}):
                self.assertFalse(T.get(args, {})['ok'])
            self.assertFalse(T.list_tokens({}, {})['ok'])
            launch.assert_not_called()
            nudge.assert_not_called()

    def test_explicit_staging_request_allows_on_demand_launch(self):
        with patch.object(T.cdp, 'ensure_available', return_value={'ok': False}) as ensure:
            T.get({'audience': 'teams', 'stage_url': 'https://teams.microsoft.com/v2/', 'no_cache': True}, {})
        ensure.assert_called_once_with(launch=True)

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


class CdpStartup(unittest.TestCase):
    def setUp(self):
        import os
        from caps import _cdp_common as cdp
        self.cdp = cdp
        self.patches = [patch.dict(os.environ, {'CDP_DEBUG_URL': '', 'PYLON2_EDGE_PREWARM_NONHEADLESS': '1'}),
                        patch.multiple(cdp, DEBUG_URL='http://127.0.0.1:9222', _MANAGED_AUTO_LAUNCH=True,
                                       _MANAGED_HEADLESS=True, _AVAIL_OK_UNTIL=0.0, _AVAIL_OK_URL=None)]
        for item in self.patches:
            item.start()
            self.addCleanup(item.stop)

    def test_initialization_only_configures_even_with_legacy_prewarm(self):
        import agent
        from caps import _edge_profile as edge
        import tempfile
        with tempfile.TemporaryDirectory() as td, \
             patch.object(edge, 'PORT_FILE', str(Path(td) / 'edge.port')), \
             patch.object(edge, 'ensure_running') as launch, \
             patch.object(edge, 'seed') as seed, \
             patch.object(self.cdp, 'http_json') as probe:
            Path(edge.PORT_FILE).write_text('12345')
            agent._configure_cdp({'edge_prewarm_nonheadless': True, 'edge_headless': False})
            self.assertEqual(self.cdp.DEBUG_URL, 'http://127.0.0.1:12345')
            self.assertFalse(self.cdp._MANAGED_HEADLESS)
            launch.assert_not_called()
            seed.assert_not_called()
            probe.assert_not_called()

    def test_status_is_passive_but_first_real_operation_starts_browser(self):
        from caps import _edge_profile as edge, system_cdp
        with patch.object(self.cdp, 'http_json', side_effect=OSError('not running')), \
             patch.object(edge, 'ensure_running') as launch:
            self.assertFalse(system_cdp.status({}, {})['available'])
            launch.assert_not_called()
        self.cdp.configure('http://127.0.0.1:9222', managed=True, headless=False)
        with patch.object(self.cdp, 'http_json', side_effect=[OSError('not running'), {}, []]), \
             patch.object(edge, 'ensure_running', return_value='http://127.0.0.1:12345') as launch:
            self.assertEqual(system_cdp.tabs({}, {}), {'ok': True, 'tabs': []})
            launch.assert_called_once_with(headless=False)
            self.assertEqual(self.cdp.DEBUG_URL, 'http://127.0.0.1:12345')

    def test_explicit_endpoint_failure_never_launches_managed_browser(self):
        import agent
        import os
        from caps import _edge_profile as edge
        for env_url, config_url, expected in [('', 'http://127.0.0.1:23456', 'http://127.0.0.1:23456'),
                                               ('http://127.0.0.1:34567', 'http://127.0.0.1:23456', 'http://127.0.0.1:34567')]:
            with self.subTest(env_url=env_url), patch.dict(os.environ, {'CDP_DEBUG_URL': env_url}), \
                 patch.object(self.cdp, 'http_json', side_effect=OSError('not running')), \
                 patch.object(edge, 'ensure_running') as launch:
                agent._configure_cdp({'cdp_debug_url': config_url})
                self.assertEqual(self.cdp.DEBUG_URL, expected)
                self.assertFalse(self.cdp.ensure_available()['ok'])
                launch.assert_not_called()


class BackgroundConsoleTests(unittest.TestCase):
    def test_managed_browser_shutdown_hides_all_console_helpers(self):
        from caps import _edge_profile as edge
        from types import SimpleNamespace
        import subprocess
        import tempfile
        with tempfile.TemporaryDirectory() as td, \
             patch.object(edge, '_PROC', SimpleNamespace(pid=100)), \
             patch.object(edge, 'PORT_FILE', str(Path(td) / 'port')), \
             patch.object(edge, 'MODE_FILE', str(Path(td) / 'mode')), \
             patch.object(subprocess, 'run', return_value=SimpleNamespace(stdout='101\n102\n')) as run:
            edge.stop()
            self.assertEqual(run.call_count, 4)
            for call in run.call_args_list:
                self.assertTrue(call.kwargs['creationflags'] & subprocess.CREATE_NO_WINDOW)
            self.assertEqual(run.call_args_list[1].args[0][0], 'powershell')

    def test_startup_power_probe_hides_its_console(self):
        from caps import desktop_wakeup as wakeup
        from types import SimpleNamespace
        import subprocess
        with patch.object(wakeup, '_WIN', True), \
             patch.object(subprocess, 'run', return_value=SimpleNamespace(stdout='S0 Low Power Idle')) as run:
            self.assertTrue(wakeup._detect_modern_standby())
            self.assertTrue(run.call_args.kwargs['creationflags'] & subprocess.CREATE_NO_WINDOW)


if __name__ == "__main__":
    unittest.main()
