"""Thread-affine, bounded PowerPoint snapshot sessions shared by layout/export."""
import os
import shutil
import tempfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor


class Sessions:
    def __init__(self, idle_s=120, capacity=4):
        self.idle_s, self.capacity = idle_s, capacity
        self.executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix='office-ppt')
        self.entries = {}
        self.app = None
        self.owned = False
        self.timer = None

    def _application(self):
        if self.app is None:
            import pythoncom
            import win32com.client
            pythoncom.CoInitialize()
            try:
                win32com.client.GetActiveObject('PowerPoint.Application')
                self.owned = False
            except Exception:
                self.owned = True
            try:
                self.app = win32com.client.DispatchEx('PowerPoint.Application')
            except Exception:
                pythoncom.CoUninitialize()
                raise
        return self.app

    def _close(self, key):
        entry = self.entries.pop(key, None)
        if entry:
            try:
                entry['deck'].Close()
            except Exception:
                pass
            finally:
                shutil.rmtree(entry['folder'], ignore_errors=True)

    def _sweep(self):
        self.timer = None
        now = time.monotonic()
        for key, entry in list(self.entries.items()):
            if now - entry['used'] >= self.idle_s:
                self._close(key)
        if not self.entries and self.app is not None:
            try:
                # A user may have opened another deck while ours was warm.
                if self.owned and int(self.app.Presentations.Count) == 0:
                    self.app.Quit()
            finally:
                self.app = None
                import pythoncom
                pythoncom.CoUninitialize()
        if self.entries:
            self._schedule()

    def _schedule(self):
        if self.timer is None:
            self.timer = threading.Timer(self.idle_s, lambda: self.executor.submit(self._sweep))
            self.timer.daemon = True
            self.timer.start()

    def _run(self, path, action):
        path = os.path.abspath(path)
        stat = os.stat(path)
        stamp = (stat.st_mtime_ns, stat.st_size, stat.st_ino)
        key = os.path.normcase(path)
        entry = self.entries.get(key)
        if entry and entry['stamp'] != stamp:
            self._close(key)
            entry = None
        if entry is None:
            if len(self.entries) >= self.capacity:
                self._close(min(self.entries, key=lambda k: self.entries[k]['used']))
            folder = tempfile.mkdtemp(prefix='pylon_ppt_session_')
            snapshot = os.path.join(folder, os.path.basename(path))
            try:
                # Never hold the user's source open: fit/edit may atomically
                # replace it between calls. Re-open a snapshot when it changes.
                shutil.copy2(path, snapshot)
                app = self._application()
                try:
                    deck = app.Presentations.Open(snapshot, ReadOnly=True, WithWindow=False)
                except Exception:
                    deck = app.Presentations.Open(snapshot, ReadOnly=True)
                entry = {'stamp': stamp, 'deck': deck, 'folder': folder, 'used': time.monotonic()}
                self.entries[key] = entry
            except Exception:
                shutil.rmtree(folder, ignore_errors=True)
                self._schedule()
                raise
        entry['used'] = time.monotonic()
        self._schedule()
        try:
            result = action(self.app, entry['deck'])
            entry['used'] = time.monotonic()
            if isinstance(result, dict) and result.get('ok') is False:
                self._close(key)
            return result
        except Exception:
            self._close(key)
            raise

    def run(self, path, action):
        return self.executor.submit(self._run, path, action).result()


POOL = Sessions()
