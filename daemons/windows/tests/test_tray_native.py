"""Exercise real HMENUs and the message loop without displaying a tray icon."""
import os
import threading
import unittest
from unittest.mock import patch


@unittest.skipUnless(os.name == 'nt', 'Windows native menu handles')
class NativeTrayTests(unittest.TestCase):
    def test_nested_popup_labels_before_hover(self):
        self._check_nested_popup()

    def test_mouse_submenu_rows_and_selection(self):
        self._check_nested_popup(mouse=True)

    def test_shutdown_while_popup_open(self):
        self._check_nested_popup(cancel=True)

    def _check_nested_popup(self, mouse=False, cancel=False):
        import ctypes
        import time
        import win32gui
        from ctypes import wintypes
        from collections import Counter
        from PIL import Image, ImageGrab
        import pystray
        from pystray._util import win32
        from daemons.windows.caps._tray_icon import icon_class
        from daemons.windows.caps._tray_popup import OpaquePopupMenus

        user = ctypes.WinDLL('user32')
        fade_before = wintypes.BOOL()
        self.assertTrue(user.SystemParametersInfoW(0x1012, 0, ctypes.byref(fade_before), 0))
        scopes = []
        native_exit = OpaquePopupMenus.__exit__
        def close_scope(scope, *exception):
            native_exit(scope, *exception)
            scopes.append(scope)
        user.GetWindowRect.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.RECT)]
        user.SendMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
        user.SendMessageW.restype = wintypes.LPARAM
        ui_thread = threading.get_native_id()
        callback = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
        user.EnumThreadWindows.argtypes = [wintypes.DWORD, callback, wintypes.LPARAM]
        def popups():
            result = set()
            @callback
            def visit(hwnd, _param):
                name = ctypes.create_unicode_buffer(32)
                user.GetClassNameW(hwnd, name, 32)
                if name.value == '#32768' and user.IsWindowVisible(hwnd):
                    result.add(hwnd)
                return True
            user.EnumThreadWindows(ui_thread, visit, 0)
            return result
        levels, errors, captured = [], [], set()
        backend = icon_class()
        selected = threading.Event()
        leaves = pystray.Menu(
            pystray.MenuItem('Leaf label before hover', selected.set),
            pystray.MenuItem('Checked leaf label', lambda: None, checked=lambda _: True),
            pystray.MenuItem('Disabled leaf label', lambda: None, enabled=False))
        nested = pystray.Menu(
            pystray.MenuItem('Nested menu label', leaves),
            pystray.MenuItem('Shortcut label\tCtrl+K', lambda: None),
            pystray.MenuItem('Unicode \ud55c\uae00 label', lambda: None))
        icon = backend('pylon-submenu-test', Image.new('RGBA', (16, 16)), menu=pystray.Menu(
            pystray.MenuItem('Parent menu label', nested),
            pystray.MenuItem('Another root label', lambda: None),
            pystray.MenuItem('Disabled root label', lambda: None, enabled=False)))
        def setup(instance):
            cursor = wintypes.POINT()
            user.GetCursorPos(ctypes.byref(cursor))
            user.SetThreadDpiAwarenessContext.argtypes = [ctypes.c_void_p]
            user.SetThreadDpiAwarenessContext.restype = ctypes.c_void_p
            previous_dpi = user.SetThreadDpiAwarenessContext(ctypes.c_void_p(-4))
            try:
                if mouse:
                    user.SetCursorPos(0, 0)
                win32.PostMessage(instance._hwnd, win32.WM_NOTIFY, 0, win32.WM_RBUTTONUP)
                for count in range(1, 4):
                    deadline = time.monotonic() + 3
                    while len(popups()) < count and time.monotonic() < deadline:
                        time.sleep(0.01)
                    current = popups()
                    self.assertEqual(len(current), count)
                    new = current - captured
                    self.assertEqual(len(new), 1)
                    hwnd = next(iter(new))
                    # Capture on the worker, after native painting completes.
                    time.sleep(0.3)
                    ctypes.WinDLL('dwmapi').DwmFlush()
                    self.assertEqual(instance._menu_opacity_updates, count)
                    paints = instance._menu_paints
                    time.sleep(0.15)
                    self.assertEqual(instance._menu_paints, paints,
                                     'stationary open menu was repeatedly repainted')
                    rect = wintypes.RECT()
                    user.GetWindowRect(hwnd, ctypes.byref(rect))
                    frame = ImageGrab.grab(bbox=(rect.left, rect.top, rect.right, rect.bottom),
                                           all_screens=True)
                    # Check EVERY row, including those never selected/hovered.
                    # Border/gutter exclusion prevents arrows counting as text.
                    row_height = (frame.height - 6) / 3
                    for row in range(3):
                        inner = frame.crop((48, int(3 + row * row_height + 3), frame.width - 40,
                                            int(3 + (row + 1) * row_height - 3))).convert('RGB')
                        pixels = list(inner.get_flattened_data() if hasattr(inner, 'get_flattened_data') else inner.getdata())
                        background = Counter(pixels).most_common(1)[0][0]
                        contrast = sum(sum(abs(a-b) for a, b in zip(pixel, background)) > 100
                                       for pixel in pixels)
                        self.assertGreater(contrast, 40, 'missing label at depth/row ' + str((count, row)))
                    levels.append(count)
                    captured.update(current)
                    if count < 3:
                        if mouse:
                            user.SetCursorPos(rect.left + 35, int(rect.top + 3 + row_height / 2))
                        else:
                            if count == 1:
                                win32.PostMessage(instance._hwnd, 0x0100, 0x28, 0)  # Down
                            win32.PostMessage(instance._hwnd, 0x0100, 0x27, 0)  # Right
                if cancel:
                    instance.stop()
                else:
                    if mouse:
                        win32.PostMessage(instance._hwnd, 0x0100, 0x28, 0)
                    win32.PostMessage(instance._hwnd, 0x0100, 0x0D, 0)  # Enter
                    self.assertTrue(selected.wait(2), 'nested leaf callback did not run')
            except BaseException as exc:
                errors.append(exc)
            finally:
                user.SetThreadDpiAwarenessContext(previous_dpi)
                win32.PostMessage(instance._hwnd, 0x001F, 0, 0)
                if mouse:
                    user.SetCursorPos(cursor.x, cursor.y)
                instance.stop()
        # Unit navigation uses posted messages; check_live_tray_menu --physical
        # separately validates Explorer activation without mocking foreground.
        with patch.object(win32gui, 'GetCursorPos', return_value=(500, 300)), \
             patch.object(OpaquePopupMenus, '__exit__', close_scope), \
             patch.object(win32gui, 'SetForegroundWindow', lambda *_: True):
            icon.run(setup=setup)
        if errors:
            raise errors[0]
        self.assertEqual(len(levels), 3)
        self.assertEqual(icon._menu_opacity_updates, 3)
        self.assertEqual(len(scopes), 1)
        self.assertIsNone(scopes[0].hook_handle)
        self.assertFalse(scopes[0].windows)
        fade_after = wintypes.BOOL()
        self.assertTrue(user.SystemParametersInfoW(0x1012, 0, ctypes.byref(fade_after), 0))
        self.assertEqual(fade_after.value, fade_before.value, 'global Windows effects changed')
        self.assertNotIn(0x0113, icon._message_handlers, 'artificial menu timer is installed')
        self.assertEqual(icon._popup_paints, 0, 'menu paint workaround is active')
        self.assertNotIn(0x002B, icon._message_handlers, 'custom WM_DRAWITEM renderer is installed')
        self.assertNotIn(0x002C, icon._message_handlers, 'custom WM_MEASUREITEM renderer is installed')

    def test_pointer_sized_window_results_and_default_handling(self):
        import win32gui
        from PIL import Image
        import pystray
        from pystray._util import win32
        from daemons.windows.caps._tray_icon import icon_class

        errors = []
        expected = 0x1234567887654321
        icon = icon_class()('pylon-abi-test', Image.new('RGBA', (16, 16)),
                            menu=pystray.Menu(pystray.MenuItem('Label', lambda: None)))
        probe = win32.WM_USER + 200
        icon._message_handlers[probe] = lambda *_: expected
        default_proc = win32gui.DefWindowProc
        forwarded = []
        def default(hwnd, message, wparam, lparam):
            if message == probe + 1:
                forwarded.append((hwnd, wparam, lparam))
                return 73
            return default_proc(hwnd, message, wparam, lparam)
        def setup(instance):
            try:
                self.assertEqual(win32gui.SendMessage(instance._hwnd, probe, 7, 8), expected)
                self.assertEqual(win32gui.SendMessage(instance._hwnd, probe + 1, 9, 10), 73)
                self.assertEqual(forwarded, [(instance._hwnd, 9, 10)])
            except BaseException as exc:
                errors.append(exc)
            finally:
                instance.stop()
        with patch.object(win32gui, 'DefWindowProc', default):
            icon.run(setup=setup)
        if errors:
            raise errors[0]

    def test_popup_handle_survives_concurrent_menu_push(self):
        import ctypes
        import win32gui
        from ctypes import wintypes
        from PIL import Image
        import pystray
        from pystray._util import win32
        from daemons.windows.caps._tray_icon import icon_class

        is_menu = ctypes.windll.user32.IsMenu
        is_menu.argtypes = [wintypes.HMENU]
        is_menu.restype = wintypes.BOOL
        owner = threading.get_ident()
        rebuild_threads, errors, tracked = [], [], []
        icon = icon_class()('pylon-menu-test', Image.new('RGBA', (16, 16)),
                            menu=pystray.Menu(pystray.MenuItem('Initial', lambda: None)))
        native_update = pystray._win32.Icon._update_menu
        def update(instance):
            rebuild_threads.append(threading.get_ident())
            return native_update(instance)
        def track(handle, *_args):
            try:
                self.assertTrue(is_menu(handle))
                def push():
                    for index in range(20):
                        icon.menu = pystray.Menu(pystray.MenuItem('Updated ' + str(index), lambda: None))
                worker = threading.Thread(target=push)
                worker.start()
                worker.join(timeout=3)
                self.assertFalse(worker.is_alive())
                icon._flush_menu_update()  # reentrant UI dispatch during popup
                self.assertTrue(is_menu(handle), 'active popup handle destroyed')
                tracked.append(handle)
            except BaseException as exc:
                errors.append(exc)
            win32.PostMessage(icon._hwnd, win32.WM_USER + 101, 0, 0)
            return 0
        def verify(*_args):
            try:
                self.assertEqual(len(tracked), 1)
                # Destroyed handles can be reused by Windows; compare rebuilds
                # and the validity of the currently published handle instead.
                self.assertGreaterEqual(len(rebuild_threads), 2)
                self.assertTrue(is_menu(icon._menu_handle[0]))
                self.assertTrue(all(thread == owner for thread in rebuild_threads))
            except BaseException as exc:
                errors.append(exc)
            icon.stop()
        icon._message_handlers[win32.WM_USER + 101] = verify
        def setup(instance):
            # Explicit setup keeps the icon invisible throughout the test.
            win32.PostMessage(instance._hwnd, win32.WM_NOTIFY, 0, win32.WM_RBUTTONUP)
        timer = threading.Timer(10, icon.stop)
        timer.daemon = True
        with patch.object(win32gui, 'TrackPopupMenu', track), \
             patch.object(win32gui, 'SetForegroundWindow', lambda *_: True), \
             patch.object(pystray._win32.Icon, '_update_menu', update):
            timer.start()
            try:
                icon.run(setup=setup)
            finally:
                timer.cancel()
        self.assertTrue(tracked, 'popup callback not reached')
        if errors:
            raise errors[0]


if __name__ == '__main__':
    unittest.main()
