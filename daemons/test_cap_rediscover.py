"""cap_rediscover.scan: new / changed / removed capability modules in a caps package, against what was loaded."""
import importlib
import os
import sys
import tempfile
import time
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import cap_rediscover  # noqa: E402

CAP = 'CAPABILITY = "cap:test.%s"\nMETHODS = {"ping": lambda a, c: {"ok": True, "v": %d}}\n'


class ScanTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.pkg = 'rediscover_fixture_%d' % int(time.time() * 1000)
        self.dir = Path(self.tmp.name) / self.pkg
        self.dir.mkdir()
        (self.dir / '__init__.py').write_text('', encoding='utf-8')
        sys.path.insert(0, self.tmp.name)
        self.addCleanup(lambda: sys.path.remove(self.tmp.name))
        self.addCleanup(lambda: [sys.modules.pop(k) for k in list(sys.modules) if k.startswith(self.pkg)])

    def write(self, name, version):
        (self.dir / (name + '.py')).write_text(CAP % (name, version), encoding='utf-8')

    def test_new_changed_removed(self):
        self.write('alpha', 1)
        self.write('gone', 1)
        (self.dir / '_private.py').write_text('X = 1\n', encoding='utf-8')
        first = cap_rediscover.scan(self.pkg, {})
        self.assertEqual(sorted(m.CAPABILITY for m in first['new']), ['cap:test.alpha', 'cap:test.gone'])
        loaded = {m.__name__: cap_rediscover.mtime(m) for m in first['new']}
        self.write('beta', 1)                                   # new
        self.write('alpha', 2)                                  # changed
        later = time.time() + 5
        os.utime(self.dir / 'alpha.py', (later, later))
        (self.dir / 'gone.py').unlink()                         # removed
        second = cap_rediscover.scan(self.pkg, loaded)
        self.assertEqual([m.CAPABILITY for m in second['new']], ['cap:test.beta'])
        self.assertEqual(second['changed'], [self.pkg + '.alpha'])
        self.assertEqual(second['removed'], [self.pkg + '.gone'])
        reloaded = importlib.reload(sys.modules[self.pkg + '.alpha'])
        self.assertEqual(reloaded.METHODS['ping']({}, {})['v'], 2)

    def test_broken_new_module_is_reported_not_raised(self):
        (self.dir / 'broken.py').write_text('raise RuntimeError("boom")\n', encoding='utf-8')
        out = cap_rediscover.scan(self.pkg, {})
        self.assertEqual(out['new'], [])
        self.assertIn('boom', out['errors'][0]['error'])

    def test_unload_hook_runs_and_never_raises(self):
        (self.dir / 'hooked.py').write_text(CAP % ('hooked', 1) + 'def on_unload():\n    raise ValueError("x")\n', encoding='utf-8')
        cap_rediscover.scan(self.pkg, {})
        self.assertFalse(cap_rediscover.unload(self.pkg + '.hooked')['ok'])


if __name__ == '__main__':
    unittest.main()
