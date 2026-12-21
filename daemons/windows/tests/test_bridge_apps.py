"""APPFORGE_MULTIUSER_NEXT #21: the PC owner chooses which apps his PC offers (bridge.py apps ...); the choice is part
of the bridge target, so a change re-registers with the new list within WATCH_S."""
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

WIN = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(WIN))
sys.path.insert(0, str(WIN.parent))
import bridge  # noqa: E402


class BridgeAppsTest(unittest.TestCase):
    def test_choice_is_validated_and_changes_the_target(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        with patch.dict(os.environ, PYLON2_DATA_DIR=tmp.name):
            bridge.ensure_token()
            bridge.save_config(framework_url='wss://forge.example/x/agent', endpoint_id='managed-win-t', enabled=True)
            b = bridge.Bridge(serve=None)
            k1 = b._target()[0]['key']
            self.assertEqual(bridge.save_apps(['office/*', 'ai/llm_server']), ['ai/llm_server', 'office/*'])
            k2 = b._target()[0]['key']
            self.assertNotEqual(k1, k2)                          # -> the bridge reconnects and registers again
            with self.assertRaises(ValueError):
                bridge.save_apps(['../etc'])
            import pylon_app_core
            app = pylon_app_core.PylonApp(lambda: bridge.serve_mode.local_api_token_path(), default_allow=['x/y'])
            self.assertEqual(app.allow(), frozenset({'ai/llm_server', 'office/*'}))   # what the registration reports
            bridge.save_apps(None)
            self.assertEqual(b._target()[0]['key'], k1)

    def test_the_choice_follows_a_token_in_the_legacy_folder(self):
        """The daemon reads the choice next to its local token; a token still in host-config/daemons must not leave
        the tray's choice in framework/daemons, where nothing reads it."""
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        legacy = Path(tmp.name) / 'host-config' / 'daemons'
        legacy.mkdir(parents=True)
        (legacy / '.local-api-token').write_text('tok')
        with patch.dict(os.environ, PYLON2_DATA_DIR=tmp.name):
            bridge.save_apps(['*'])
            import pylon_app_core
            app = pylon_app_core.PylonApp(lambda: bridge.serve_mode.local_api_token_path(), default_allow=['x/y'])
            self.assertEqual(bridge.apps_path(), app.allow_path())
            self.assertIsNone(app.allow())                       # '*' took effect


if __name__ == '__main__':
    unittest.main()
