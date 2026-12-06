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


if __name__ == '__main__':
    unittest.main()
