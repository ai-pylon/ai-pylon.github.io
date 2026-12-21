"""APPFORGE_MULTIUSER_NEXT3 #12: the Linux bridge re-keys on the gateway's rekey frame - it claims the one-time code
on the frontend it is enrolled to (linux-bridge.json, never a frontend from the frame) with a fresh token, rewrites
the 0600 token file and reconnects with it."""
import asyncio
import hashlib
import json
import os
from pathlib import Path
import sys
import tempfile
import threading
from types import SimpleNamespace
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from unittest.mock import patch

DAEMON = Path(os.environ.get('PYLON_TEST_DAEMON', str(Path(__file__).resolve().parents[3] / 'daemons/linux')))
sys.path.insert(0, str(DAEMON))
import agent  # noqa: E402

CLAIMS = []


class _Frontend(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers.get('Content-Length') or 0)))
        CLAIMS.append((self.path, body))
        ok = body.get('code') == 'GOODC-ODE22'
        self.send_response(200 if ok else 400)
        self.send_header('Content-Type', 'application/json'); self.end_headers()
        self.wfile.write(json.dumps({'endpoint': 'managed-linux-emp01-remote', 'owner': 'emp01', 'agent': 'wss://f/agent'}
                                    if ok else {'ok': False, 'error': 'bad code'}).encode())


class RekeyTests(unittest.TestCase):
    def setUp(self):
        CLAIMS.clear()
        self.srv = ThreadingHTTPServer(('127.0.0.1', 0), _Frontend)
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.addCleanup(self.srv.shutdown)
        tmp = tempfile.TemporaryDirectory(); self.addCleanup(tmp.cleanup)
        self.tok = Path(tmp.name) / '.bridge-agent-token'
        self.tok.write_text('pylon-device-v1-old\n')
        self.cfg = Path(tmp.name) / 'linux-bridge.json'
        self.cfg.write_text(json.dumps({'framework_url': 'wss://f/agent', 'endpoint_id': 'managed-linux-emp01-remote',
                                        'owner': 'emp01', 'frontend': 'http://127.0.0.1:%d' % self.srv.server_address[1]}))
        env = patch.dict(os.environ, PYLON2_AGENT_TOKEN_FILE=str(self.tok)); env.start(); self.addCleanup(env.stop)

    def test_rekey_claims_on_its_own_frontend_and_rewrites_the_token(self):
        r = agent.rekey({'type': 'rekey', 'code': 'GOODC-ODE22', 'name': 'remote', 'frontend': 'https://evil.example'})
        self.assertEqual(r, {'ok': True, 'endpoint': 'managed-linux-emp01-remote'})
        path, body = CLAIMS[0]
        self.assertEqual((path, body['platform'], body['name']), ('/_pylon/devices/claim', 'linux', 'remote'))
        new = self.tok.read_text().strip()
        self.assertNotEqual(new, 'pylon-device-v1-old')
        self.assertEqual(hashlib.sha256(new.encode()).hexdigest(), body['digest'])   # only the digest left the host
        if os.name != 'nt':
            self.assertEqual(self.tok.stat().st_mode & 0o777, 0o600)
        self.assertEqual(json.loads(self.cfg.read_text())['endpoint_id'], 'managed-linux-emp01-remote')

    def test_a_refused_claim_keeps_the_old_token(self):
        r = agent.rekey({'type': 'rekey', 'code': 'BADCO-DE333', 'name': 'remote'})
        self.assertFalse(r['ok'])
        self.assertEqual(self.tok.read_text().strip(), 'pylon-device-v1-old')

    def test_refused_without_a_self_enrolled_bridge(self):
        self.cfg.unlink()
        self.assertFalse(agent.rekey({'type': 'rekey', 'code': 'GOODC-ODE22', 'name': 'remote'})['ok'])
        self.assertEqual(CLAIMS, [])


class ServeRekeyTests(unittest.IsolatedAsyncioTestCase):
    async def test_serve_rekeys_then_closes_to_reconnect(self):
        closed = asyncio.Event()

        class WS:
            def __init__(self):
                self.inbound = [{'type': 'rekey', 'code': 'C', 'name': 'n'}]

            async def send(self, raw):
                pass

            async def recv(self):
                return json.dumps({'type': 'registered', 'heartbeat_interval': 30})

            async def close(self):
                closed.set()

            def __aiter__(self):
                return self

            async def __anext__(self):
                if self.inbound:
                    return json.dumps(self.inbound.pop(0))
                await asyncio.wait_for(closed.wait(), 3)
                raise StopAsyncIteration
        seen = []
        with patch.object(agent, 'rekey', lambda m: seen.append(m) or {'ok': True, 'endpoint': 'e'}), \
                patch.object(agent, 'Relay', lambda: SimpleNamespace(run=lambda ws: asyncio.sleep(0))):
            await agent.serve(WS(), {}, 'e')
        self.assertEqual(seen[0]['code'], 'C')
        self.assertTrue(closed.is_set())


if __name__ == '__main__':
    unittest.main()
