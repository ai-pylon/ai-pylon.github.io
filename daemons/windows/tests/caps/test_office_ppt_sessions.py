"""PowerPoint objects remain thread-affine; sources stay replaceable; sessions expire."""
import importlib.util
from pathlib import Path
import sys
import tempfile
import threading
from types import SimpleNamespace

path = Path(__file__).resolve().parents[4] / 'daemons/windows/caps/office_ppt_sessions.py'
spec = importlib.util.spec_from_file_location('ppt_sessions_fixture', path)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
threads, opened, closed = [], [], []
class Deck:
    def __init__(self, path):
        self.text = Path(path).read_text()
    def Close(self):
        closed.append(self.text)
        threads.append(threading.get_ident())
class Presentations:
    Count = 0
    def Open(self, path, **kw):
        threads.append(threading.get_ident())
        opened.append(path)
        return Deck(path)
pool = module.Sessions(idle_s=1000, capacity=1)
app = SimpleNamespace(Presentations=Presentations(), Quit=lambda: None)
def application():
    pool.app = app
    return app
pool._application = application
sys.modules.setdefault('pythoncom', SimpleNamespace(CoUninitialize=lambda: None))
try:
    with tempfile.TemporaryDirectory() as folder:
        source = Path(folder) / 'deck.pptx'
        source.write_text('first')
        read = lambda app, deck: (threads.append(threading.get_ident()), deck.text)[1]
        assert pool.run(str(source), read) == 'first'
        assert pool.run(str(source), read) == 'first' and len(opened) == 1
        source.write_text('changed source')
        assert pool.run(str(source), read) == 'changed source'
        assert len(opened) == 2 and closed == ['first']
        assert all(Path(p).parent != source.parent for p in opened)
        pool.run(str(source), lambda app, deck: {'ok': False})
        assert not pool.entries and closed[-1] == 'changed source'
        pool.run(str(source), read)
        def expire():
            for entry in pool.entries.values():
                entry['used'] = 0
            pool._sweep()
        pool.executor.submit(expire).result()
        assert not pool.entries
        assert len(set(threads)) == 1 and threads[0] != threading.get_ident()
finally:
    if pool.timer:
        pool.timer.cancel()
    pool.executor.shutdown()
print('PASS: thread affinity, warm reuse, file changes, snapshots, errors and expiry')
