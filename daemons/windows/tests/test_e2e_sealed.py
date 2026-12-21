"""APPFORGE_MULTIUSER #33 (prototype): a sealed call - the browser's part done here with the same primitives WebCrypto
offers (ECDH P-256, HKDF-SHA256, AES-GCM) - opens only on the PC, runs with the plain-call checks, and its reply is
sealed back; the frontend in between sees ciphertext only."""
import base64
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

WIN = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(WIN.parent))
import pylon_e2e as E  # noqa: E402


class _App:
    def __init__(self):
        self.calls = []

    def call(self, args, ctx):
        self.calls.append((args['app'], args['op'], args['args']))
        if args['app'] == 'platform/credential':
            return {'ok': False, 'error': 'not offered', 'error_category': 'forbidden'}
        return {'ok': True, 'status': 200, 'reply': {'ok': True, 'backends': ['kiro'], 'echo': args['args']}}


def browser_seal(pc_pub_b64, req):
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import ec
    eph = ec.generate_private_key(ec.SECP256R1())
    key = E._derive(eph, base64.b64decode(pc_pub_b64))
    env = E.seal(req, key)
    env['eph'] = base64.b64encode(eph.public_key().public_bytes(serialization.Encoding.X962,
                                                                serialization.PublicFormat.UncompressedPoint)).decode()
    return env, key


@unittest.skipUnless(E.available(), 'cryptography not installed')
class SealedTests(unittest.TestCase):
    def test_one_op_end_to_end(self):
        with tempfile.TemporaryDirectory() as td:
            kp = Path(td) / '.e2e-key.pem'
            pub = E.public_key_b64(kp)
            self.assertEqual(pub, E.public_key_b64(kp))                         # stable once created
            env, key = browser_seal(pub, {'app': 'ai/llm_server', 'op': 'backends', 'args': {'secret': 'x'}})
            wire = json.dumps(env)
            self.assertNotIn('ai/llm_server', wire)
            self.assertNotIn('secret', wire)                                    # the frontend sees no app, op or args
            app = _App()
            r = E.sealed(app, {'envelope': env}, {'user': 'emp01'}, kp)
            self.assertTrue(r['ok'])
            self.assertNotIn('kiro', json.dumps(r))                             # nor the reply
            reply = E.unseal(r['sealed'], key)
            self.assertEqual(reply['reply']['backends'], ['kiro'])
            self.assertEqual(app.calls, [('ai/llm_server', 'backends', {'secret': 'x'})])
            # the PC's own refusals still apply inside the envelope
            env2, key2 = browser_seal(pub, {'app': 'platform/credential', 'op': 'list'})
            self.assertEqual(E.unseal(E.sealed(app, {'envelope': env2}, {}, kp)['sealed'], key2)['error_category'], 'forbidden')
            # a tampered envelope does not open
            bad = dict(env, ct=base64.b64encode(b'x' + base64.b64decode(env['ct'])[1:]).decode())
            self.assertEqual(E.sealed(app, {'envelope': bad}, {}, kp)['error_category'], 'validation')
            if os.name != 'nt':
                self.assertEqual(kp.stat().st_mode & 0o077, 0)


if __name__ == '__main__':
    unittest.main()
