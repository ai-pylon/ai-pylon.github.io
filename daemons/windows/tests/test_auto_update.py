"""APPFORGE_MULTIUSER #34: an initiator-installed PC follows its frontend's latest release - only when idle."""
import io
import json
import os
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

WIN = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(WIN))
sys.path.insert(0, str(WIN.parent))
import auto_update as A  # noqa: E402
import bridge  # noqa: E402


class _Resp(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


class AutoUpdateTests(unittest.TestCase):
    def test_conditional_check_reuses_the_kept_meta_on_304(self):
        """NEXT2 #34: the second check sends If-None-Match and a 304 reuses the meta of the first."""
        import urllib.error
        A._LAST_META.clear()
        seen = []

        class R(_Resp):
            headers = {'ETag': '"e1"'}

        def opener(req, timeout=None):
            seen.append(req.get_header('If-none-match'))
            if len(seen) > 1:
                raise urllib.error.HTTPError(req.full_url, 304, 'Not Modified', {}, None)
            return R(json.dumps({'ok': True, 'archive_sha256': 'c' * 64}).encode())
        first = A.latest_release('https://af.example/p', 't', opener)
        again = A.latest_release('https://af.example/p', 't', opener)
        self.assertEqual(seen, [None, '"e1"'])
        self.assertEqual(again, first)

    def test_due_only_when_behind_and_idle(self):
        cfg = {'frontend': 'https://af.example/p'}
        new = {'archive_sha256': 'b' * 64}
        now = time.time()
        self.assertEqual(A.due(cfg, {}, 'a' * 64, {'archive_sha256': 'a' * 64}, now)[1], 'up to date')
        self.assertFalse(A.due(cfg, {'last_call_at': now - 30}, 'a' * 64, new, now)[0])        # in use
        self.assertTrue(A.due(cfg, {'last_call_at': now - 3600}, 'a' * 64, new, now)[0])
        self.assertFalse(A.due({}, {}, 'a' * 64, new, now)[0])                                  # not self-enrolled
        self.assertFalse(A.due(cfg, {}, None, new, now)[0])                                     # not an initiator install
        with patch.dict(os.environ, PYLON_AUTO_UPDATE='0'):
            self.assertFalse(A.due(cfg, {}, 'a' * 64, new, now)[0])

    def test_check_once_starts_the_frontends_initiator_with_the_device_token(self):
        with tempfile.TemporaryDirectory() as td, patch.dict(os.environ, PYLON2_DATA_DIR=str(Path(td) / 'data'),
                                                             PYLON_SERVER_ROOT=str(Path(td) / 'pylon-server')):
            (Path(td) / 'release.json').write_text(json.dumps({'archive_sha256': 'a' * 64}))
            bridge.save_config(frontend='https://af.example/p', endpoint_id='managed-win-emp01-pc', enabled=True)
            import pylon_app_core
            pylon_app_core.secure_write(bridge.token_path(), 'pylon-device-v1-' + '1' * 64 + '\n')
            seen, started = {}, []

            def opener(req, timeout=None):
                seen['auth'] = req.get_header('Authorization')
                seen['url'] = req.full_url
                return _Resp(json.dumps({'ok': True, 'archive_sha256': 'c' * 64}).encode())
            go, why = A.check_once(log=lambda m: None, opener=opener, popen=lambda cmd, **kw: started.append(cmd))
            self.assertTrue(go, why)
            self.assertEqual(seen['url'], 'https://af.example/p/_pylon/release')
            self.assertEqual(seen['auth'], 'Bearer pylon-device-v1-' + '1' * 64)
            self.assertIn("Invoke-RestMethod 'https://af.example/p/_pylon/init.ps1'", started[0][-1])
            self.assertIn("-InstallDir '%s'" % str(Path(td).resolve()), started[0][-1])
            self.assertEqual(A.installed_release(), 'a' * 64)


class SignedReleaseTest(unittest.TestCase):
    """APPFORGE_MULTIUSER_NEXT #5: with a pinned key, an unsigned or wrongly signed release is refused; a valid one
    starts the INSTALLED initiator."""
    def test_pinned_key_refuses_a_tampered_release(self):
        try:
            from cryptography.hazmat.primitives import hashes, serialization
            from cryptography.hazmat.primitives.asymmetric import padding, rsa
        except ImportError:
            self.skipTest('cryptography is needed to sign the fixture')
        import base64
        k = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        sign = lambda sha: base64.b64encode(k.sign(('ai-pylon-release:v1:' + sha).encode(), padding.PKCS1v15(),
                                                   hashes.SHA256())).decode()
        with tempfile.TemporaryDirectory() as td, patch.dict(os.environ, PYLON2_DATA_DIR=str(Path(td) / 'data'),
                                                             PYLON_SERVER_ROOT=str(Path(td) / 'pylon-server')):
            (Path(td) / 'release.json').write_text(json.dumps({'archive_sha256': 'a' * 64}))
            (Path(td) / 'pylon-client' / 'daemons').mkdir(parents=True)
            (Path(td) / 'pylon-client' / 'daemons' / 'release_signing.pub.pem').write_bytes(k.public_key().public_bytes(
                serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo))
            (Path(td) / 'pylon-server' / 'http' / 'aiweb').mkdir(parents=True)
            (Path(td) / 'pylon-server' / 'http' / 'aiweb' / 'init_template.ps1').write_text('# installed initiator')
            bridge.save_config(frontend='https://af.example/p', endpoint_id='managed-win-emp01-pc', enabled=True)
            import pylon_app_core
            pylon_app_core.secure_write(bridge.token_path(), 'pylon-device-v1-' + '1' * 64 + '\n')
            for meta, want in (({'ok': True, 'archive_sha256': 'c' * 64}, False),                       # unsigned
                               ({'ok': True, 'archive_sha256': 'c' * 64, 'signature': sign('d' * 64)}, False),  # tampered
                               ({'ok': True, 'archive_sha256': 'c' * 64, 'signature': sign('c' * 64)}, True)):
                started = []
                go, why = A.check_once(log=lambda m: None, opener=lambda req, timeout=None: _Resp(json.dumps(meta).encode()),
                                       popen=lambda cmd, **kw: started.append(cmd))
                self.assertEqual((go, bool(started)), (want, want), why)
            self.assertIn('init_template.ps1', started[0][-1])                  # the installed copy, not the frontend's
            self.assertNotIn('Invoke-RestMethod', started[0][-1])


class UpdateResultTest(unittest.TestCase):
    """APPFORGE_MULTIUSER_NEXT #16 #19: the initiator's result reaches the registration and the tray; the update
    restarts on the server's port."""
    def test_result_registration_tray_and_port(self):
        import agent
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        h = Path(tmp.name)
        (h / 'data' / 'logs').mkdir(parents=True)
        (h / 'data' / 'logs' / 'update-result.json').write_text(json.dumps({'result': 'rolled_back', 'build': 'abc-123', 'at': 1800000000}))
        auto_update = A
        with patch.object(auto_update, 'home', lambda: h):
            self.assertEqual(auto_update.last_result()['result'], 'rolled_back')
            item = agent._update_menu_item('https://af.example/p')
            self.assertIn('rolled back', item['label'])
            self.assertEqual(item['url'], 'https://af.example/p/_pylon/devices')
        seen = {}
        with patch.dict(os.environ, PYLON2_SERVER_PORT='8999'):
            auto_update.start('https://af.example/p', h=h, popen=lambda args, **kw: seen.update(args=args))
        self.assertIn('-Port 8999', seen['args'][-1])


if __name__ == '__main__':
    unittest.main()
