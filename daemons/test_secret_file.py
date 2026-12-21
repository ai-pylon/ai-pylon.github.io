"""daemons/secret_file.py + atomic_io.py (APPFORGE_MULTIUSER_NEXT #6 #26). Hermetic."""
import os
import sys
import tempfile
import threading
import unittest
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import atomic_io  # noqa: E402
import secret_file  # noqa: E402


class SecretFileTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.p = Path(self.tmp.name) / '.tok'

    def test_round_trip_and_sealed_at_rest(self):
        secret_file.write(self.p, 'pylon-device-v1-' + 'a' * 64, 'unit')
        self.assertEqual(secret_file.read(self.p, 'unit'), 'pylon-device-v1-' + 'a' * 64)
        if os.name == 'nt':
            raw = self.p.read_text()
            self.assertTrue(raw.startswith('dpapi:v1:'))
            self.assertNotIn('a' * 64, raw)
            with self.assertRaises(OSError):         # other key material (as for another user / machine): refused
                secret_file.read(self.p, 'other-purpose')
        elif os.name != 'nt':
            self.assertEqual(os.stat(self.p).st_mode & 0o777, 0o600)

    def test_legacy_plaintext_is_sealed_on_first_read(self):
        self.p.write_text('pylon-device-v1-' + 'b' * 64 + '\n')
        self.assertEqual(secret_file.read(self.p, 'unit'), 'pylon-device-v1-' + 'b' * 64)
        if os.name == 'nt':
            self.assertTrue(self.p.read_text().startswith('dpapi:v1:'))
            self.assertEqual(secret_file.read(self.p, 'unit'), 'pylon-device-v1-' + 'b' * 64)

    def test_atomic_writes_under_concurrency_leave_no_temp_files(self):
        target = Path(self.tmp.name) / 'state.json'
        errors = []

        def writer(i):
            try:
                for n in range(25):
                    atomic_io.write_text(target, '{"w":%d,"n":%d}\n' % (i, n))
                    atomic_io.read_text(target)
            except OSError as exc:                       # pragma: no cover - the regression this guards
                errors.append(exc)
        ts = [threading.Thread(target=writer, args=(i,)) for i in range(6)]
        [t.start() for t in ts]
        [t.join() for t in ts]
        self.assertEqual(errors, [])
        self.assertTrue(target.read_text().startswith('{"w":'))
        self.assertEqual([p.name for p in Path(self.tmp.name).iterdir() if p.name.endswith('.tmp')], [])


if __name__ == '__main__':
    unittest.main()
