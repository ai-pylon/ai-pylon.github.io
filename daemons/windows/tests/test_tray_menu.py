"""Regressions for native-menu lifetime and unchanged menu pushes."""
import threading
import io
import json
import unittest
from unittest.mock import Mock, patch

from daemons.windows.caps._tray_host import TrayHost
from daemons.windows.caps._tray_icon import MenuUpdateGuard


class Backend:
    def __init__(self):
        self.rebuilds = []
        self.posts = 0

    def _update_menu(self):
        self.rebuilds.append(threading.get_ident())


class Guard(MenuUpdateGuard, Backend):
    def _post_menu_update(self):
        self.posts += 1


class TrayMenuTests(unittest.TestCase):
    def test_bridge_changes_preserve_apps_in_either_update_order(self):
        from types import SimpleNamespace
        from daemons.windows.caps import system_tray
        import sys
        from pathlib import Path
        sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
        import agent
        import bridge

        apps = [{'label': 'Personal', 'children': [{'label': 'Music', 'url': '/apps/personal/library/music/', 'confirm': False}]}]
        server = SimpleNamespace(http_url='http://127.0.0.1:8910', port=8910,
                                 extra_env={'PYLON_LOCAL_OWNER': 'owner'})
        for apps_first in (True, False):
            with self.subTest(apps_first=apps_first), patch.object(TrayHost, '_restore_state'):
                host = TrayHost(server.http_url)
                methods = {'set_menu': lambda args, ctx: system_tray.set_menu(args, ctx),
                           'set_tooltip': lambda args, ctx: None}
                with patch.dict(agent.CAPABILITIES, {'cap:desktop.tray': {'methods': methods}}), \
                     patch.object(system_tray, '_pystray_ok', return_value=None), \
                     patch.object(system_tray._TRAY, 'send', side_effect=host.apply), \
                     patch.object(bridge, 'load_config', return_value={}), \
                     patch.object(agent, '_update_menu_item', return_value=None):
                    if apps_first:
                        system_tray.set_menu({'items': apps}, {})
                    for state in ({'enabled': False}, {'enabled': True, 'connected': False},
                                  {'enabled': True, 'connected': True}, {'enabled': False}):
                        agent._pylon_tray_menu(server, state)
                        if not apps_first:
                            system_tray.set_menu({'items': apps}, {})
                        self.assertEqual(host._dyn_items, apps)
                        share = host._server_items[-1]
                        self.assertEqual(share['arg']['enabled'], not state['enabled'])
                        self.assertIn('Share this PC', share['label'])
                    system_tray.set_menu({'items': apps + [{'label': 'Another app', 'url': '/apps/demo/'}]}, {})
                    self.assertEqual(len(host._dyn_items), 2)
                    self.assertIn('Share this PC', host._server_items[-1]['label'])
                    with patch.dict('os.environ', {'PYLON2_DAEMON_MODE': 'server'}):
                        labels = [str(item.text) for item in host._menu().items]
                    self.assertIn('Personal', labels)
                    self.assertTrue(any('Share this PC' in label for label in labels))

    def test_action_sends_target_state_and_reports_json_failure(self):
        with patch.object(TrayHost, '_restore_state'):
            host = TrayHost('http://127.0.0.1:8910')
        host._icon = Mock()
        response = io.BytesIO(json.dumps({'ok': False, 'error': 'Run key access denied'}).encode())
        item = {'op': 'system/resources/autostart_set', 'arg': {'enabled': True}, 'confirm': True}
        with patch('urllib.request.urlopen', return_value=response) as request:
            host._do_invoke(item)
        self.assertEqual(json.loads(request.call_args.args[0].data), {'enabled': True, 'confirm': True})
        host._icon.notify.assert_called_once()
        self.assertIn('Run key access denied', host._icon.notify.call_args.args[0])

    def test_successful_action_does_not_emit_error_notification(self):
        with patch.object(TrayHost, '_restore_state'):
            host = TrayHost('http://127.0.0.1:8910')
        host._icon = Mock()
        with patch('urllib.request.urlopen', return_value=io.BytesIO(b'{"ok":true}')):
            host._do_invoke({'op': 'system/resources/autostart_set', 'confirm': True})
        host._icon.notify.assert_not_called()

    def test_workers_never_rebuild_native_menu(self):
        icon = Guard()
        worker = threading.Thread(target=icon._update_menu)
        worker.start()
        worker.join()
        self.assertEqual(icon.rebuilds, [])
        icon._flush_menu_update()
        self.assertEqual(icon.rebuilds, [threading.get_ident()])

    def test_updates_wait_until_popup_and_selected_callback_finish(self):
        icon = Guard()
        events = []
        def popup():
            worker = threading.Thread(target=icon._update_menu)
            worker.start()
            worker.join()
            # Windows dispatches messages reentrantly inside TrackPopupMenuEx.
            icon._flush_menu_update()
            self.assertEqual(icon.rebuilds, [])
            icon._track_popup(lambda: events.append('nested popup'))
            events.append('original callback')
        icon._track_popup(popup)
        self.assertEqual(events, ['original callback'])
        self.assertEqual(icon.rebuilds, [threading.get_ident()])

    def test_popup_failure_does_not_leave_updates_blocked(self):
        icon = Guard()
        def fail():
            icon._update_menu()
            raise RuntimeError('popup failed')
        with self.assertRaises(RuntimeError):
            icon._track_popup(fail)
        self.assertFalse(icon._menu_tracking)
        self.assertEqual(len(icon.rebuilds), 1)

    def test_identical_push_is_noop_and_snapshot_is_owned(self):
        with patch.object(TrayHost, '_restore_state'):
            host = TrayHost('http://127.0.0.1:8910')
        class FakeIcon:
            assignments = 0
            @property
            def menu(self):
                return None
            @menu.setter
            def menu(self, value):
                self.assignments += 1
        host._icon = FakeIcon()
        items = [{'label': 'Group', 'children': [{'label': 'Open', 'url': '/apps/demo/'}]}]
        with patch.object(host, '_menu', return_value=object()):
            self.assertTrue(host.apply({'cmd': 'set_menu', 'items': items})['ok'])
            self.assertTrue(host.apply({'cmd': 'set_menu', 'items': items})['unchanged'])
        items[0]['children'][0]['label'] = 'mutated'
        self.assertEqual(host._dyn_items[0]['children'][0]['label'], 'Open')
        self.assertEqual(host._icon.assignments, 1)
        self.assertFalse(host.apply({'cmd': 'set_menu', 'items': 'bad'})['ok'])




class SelfPopulateTests(unittest.TestCase):
    """daemons/windows #16: at start the tray asks the server for its menu; while apps still load the answer has
    Notifications but no app groups - the tray keeps asking instead of keeping that bare list."""

    TREE = [{'label': 'ai (4)', 'children': [{'label': 'Chat', 'url': '/apps/ai/llm_server/'}]},
            {'label': 'file (6)', 'children': [{'label': 'Files', 'url': '/apps/file/vfs/'}]}]

    def _host(self):
        with patch.object(TrayHost, '_restore_state'):
            host = TrayHost('http://127.0.0.1:8910')
        host._icon = Mock()
        return host

    def test_self_populate_waits_for_the_app_tree(self):
        host = self._host()
        bare = {'assembled': [{'label': 'Notifications', 'url': '/apps/system/notify/'}]}    # apps still loading
        full = {'assembled': [{'label': 'Notifications', 'url': '/apps/system/notify/'}] + self.TREE}
        replies = [bare, bare, full]
        applied = []

        def fake_open(req, timeout=0):
            return io.BytesIO(json.dumps(replies.pop(0)).encode())
        with patch('urllib.request.urlopen', fake_open), patch('time.sleep', lambda s: None), \
                patch.object(host, 'apply', side_effect=lambda m: applied.append(m) or {'ok': True}):
            host._self_populate_menu()
        self.assertEqual(len(applied), 1)
        self.assertEqual(len(applied[0]['items']), 3)                                          # not the bare list


if __name__ == '__main__':
    unittest.main()
