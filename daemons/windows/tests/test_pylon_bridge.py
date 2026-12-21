"""The Windows bridge: cap:pylon.app is BRIDGE_ONLY (never on the local channel), the bridge channel serves only it and
streams its frames in order, and the bridge loop is local-triggered (bridge.json enabled on/off). Hermetic: a stdlib
HTTP server plays the local pylon, a fake WebSocket plays AppForge."""
import asyncio
import json
import os
import sys
import tempfile
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch

WIN = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(WIN))
sys.path.insert(0, str(WIN.parent))
import agent  # noqa: E402
import bridge  # noqa: E402


class _Pylon(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        self.send_response(200); self.end_headers(); self.wfile.write(b'ok')

    def do_POST(self):
        self.rfile.read(int(self.headers.get('Content-Length') or 0))
        self.send_response(200); self.send_header('Content-Type', 'text/event-stream'); self.end_headers()
        for i in range(5):
            self.wfile.write(('event: delta\ndata: {"text": "%d"}\n\n' % i).encode()); self.wfile.flush()
            time.sleep(0.05)                       # slower than the coalescing window: every delta is its own frame
        self.wfile.write(b'event: done\ndata: {"content": "01234"}\n\n'); self.wfile.flush()


class FakeWS:
    def __init__(self, inbound):
        self.inbound, self.sent = list(inbound), []
        self.closed = asyncio.Event()

    async def send(self, raw):
        self.sent.append(json.loads(raw))

    async def recv(self):
        return json.dumps({'type': 'registered', 'heartbeat_interval': 30})

    def __aiter__(self):
        return self

    async def __anext__(self):
        if self.inbound:
            return json.dumps(self.inbound.pop(0))
        await asyncio.sleep(1.0)                   # let the running invokes finish, then the channel closes
        raise StopAsyncIteration

    async def close(self):
        self.closed.set()


class BridgeChannelTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.srv = ThreadingHTTPServer(('127.0.0.1', 0), _Pylon)
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.addCleanup(self.srv.shutdown)
        tmp = tempfile.TemporaryDirectory(); self.addCleanup(tmp.cleanup)
        env = patch.dict(os.environ, PYLON_APP_BASE='http://127.0.0.1:%d' % self.srv.server_address[1],
                         PYLON_APP_TOKEN_FILE=str(Path(tmp.name) / 'tok'), PYLON_APP_AUDIT_FILE=str(Path(tmp.name) / 'a'))
        env.start(); self.addCleanup(env.stop)

    def test_pylon_app_is_bridge_only(self):
        self.assertIn('cap:pylon.app', agent.BRIDGE_CAPABILITIES)
        self.assertNotIn('cap:pylon.app', agent.CAPABILITIES)
        self.assertEqual([c['name'] for c in agent._register_message({'endpoint_id': 'x'})['capabilities']
                          if c['name'] == 'cap:pylon.app'], [])

    async def test_bridge_registers_one_capability_and_streams_in_order(self):
        ws = FakeWS([{'type': 'invoke', 'id': 'r1', 'cap': 'cap:pylon.app', 'method': 'stream', 'stream': True,
                      'args': {'path': '/apps/ai/llm_server/v1/chat/stream', 'body': {}}},
                     {'type': 'invoke', 'id': 'r2', 'cap': 'cap:system.terminal', 'method': 'run', 'args': {}},
                     {'type': 'invoke', 'id': 'r3', 'cap': 'cap:_daemon', 'method': 'versions'}])
        await agent._serve_bridge(ws, {'endpoint_id': 'managed-win-test'})
        reg = ws.sent[0]
        self.assertEqual((reg['endpoint'], [c['name'] for c in reg['capabilities']]),
                         ('managed-win-test', ['cap:pylon.app']))
        frames = [m for m in ws.sent if m.get('id') == 'r1']
        self.assertEqual([m['data'].get('text') for m in frames if m['type'] == 'stream' and m['event'] == 'delta'],
                         ['0', '1', '2', '3', '4'])
        self.assertEqual(frames[-1]['type'], 'result')
        self.assertTrue(frames[-1]['ok'])
        others = {m['id']: m for m in ws.sent if m.get('type') == 'result' and m['id'] in ('r2', 'r3')}
        self.assertEqual({k: v['error_category'] for k, v in others.items()}, {'r2': 'unavailable', 'r3': 'unavailable'})


class BridgeLoopTests(unittest.IsolatedAsyncioTestCase):
    async def test_off_by_default_then_on_connects_and_off_disconnects(self):
        tmp = tempfile.TemporaryDirectory(); self.addCleanup(tmp.cleanup)
        with patch.dict(os.environ, PYLON2_DATA_DIR=tmp.name), patch.object(bridge, 'WATCH_S', 0.05):
            served = []

            class Conn:
                def __init__(self, url, **kw):
                    self.url, self.kw = url, kw

                async def __aenter__(self):
                    self.ws = FakeWS([])
                    return self.ws

                async def __aexit__(self, *a):
                    return False

            async def serve(ws, cfg):
                served.append(cfg['endpoint_id'])
                await ws.closed.wait()

            changes = []
            b = bridge.Bridge(serve, connect=lambda url, **kw: Conn(url, **kw), on_change=changes.append,
                              log=lambda m: None)
            task = asyncio.create_task(b.run())
            await asyncio.sleep(0.2)
            self.assertEqual((served, b.state['connected']), ([], False))        # off by default (no bridge.json)
            bridge.ensure_token()
            bridge.save_config(framework_url='wss://forge.example/x/agent', endpoint_id='managed-win-t', enabled=True)
            for _ in range(40):
                if b.state['connected']:
                    break
                await asyncio.sleep(0.05)
            self.assertEqual((served, b.state['connected']), (['managed-win-t'], True))
            self.assertTrue(bridge.read_status()['connected'])
            bridge.save_config(enabled=False)
            for _ in range(40):
                if not b.state['connected']:
                    break
                await asyncio.sleep(0.05)
            self.assertFalse(b.state['connected'])
            self.assertTrue(any(c['connected'] for c in changes))
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)
            self.assertRegex(bridge.fingerprint(), r'^[0-9a-f]{64}$')

    def test_target_submenu_switches_between_presets(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        with patch.dict('os.environ', {'PYLON2_DATA_DIR': tmp.name}):
            forge = 'wss://remote/u/pylon-server/agent'
            bridge.save_config(framework_url=forge, endpoint_id='managed-win-t', enabled=True)
            names = [t['name'] for t in bridge.targets()]
            self.assertEqual(names, ['AppForge (internal)', 'AI Pylon (public)'])
            m = agent._bridge_target_menu({'framework_url': forge})
            self.assertEqual(m['label'], 'Share target: AppForge (internal)')
            self.assertTrue(m['children'][0]['label'].startswith('*'))
            self.assertEqual(m['children'][1]['arg'],
                             {'enabled': True, 'framework_url': 'wss://ai-pylon.duckdns.org/agent'})
            bridge.save_targets([{'name': 'Lab', 'framework_url': 'wss://lab.example/agent', 'endpoint_id': 'managed-win-lab'}])
            self.assertEqual([t['name'] for t in bridge.targets()], ['Lab', 'AppForge (internal)'])  # current one never hidden
            with self.assertRaises(ValueError):
                bridge.save_targets([{'framework_url': 'http://x/agent'}])
            bridge.save_targets(None)
            self.assertEqual(len(bridge.targets()), 2)
            self.assertEqual(m['children'][-1], {'label': 'Manage targets...', 'url': '/apps/providers/pylon/'})

    def test_the_loop_tells_the_tray_when_the_target_list_changes(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        with patch.dict('os.environ', {'PYLON2_DATA_DIR': tmp.name}):
            forge = 'wss://remote/u/pylon-server/agent'
            bridge.save_config(framework_url=forge, endpoint_id='managed-win-t')
            seen = []
            b = bridge.Bridge(serve=None, on_change=seen.append)
            b._targets_changed()                                   # baseline, no refresh
            self.assertEqual(seen, [])
            # what the Pylon page's Sharing section saves (providers/pylon share_set targets=[...]) lands in bridge.json
            bridge.save_targets(bridge.targets() + [{'name': 'Home', 'framework_url': 'wss://my-vm.example.org/agent',
                                                      'endpoint_id': 'managed-win-home'}])
            self.assertEqual([t['name'] for t in bridge.targets()], ['AppForge (internal)', 'AI Pylon (public)', 'Home'])
            b._targets_changed()
            self.assertEqual(len(seen), 1)                          # -> the tray rebuilds its menu
            b._targets_changed()
            self.assertEqual(len(seen), 1)

    def test_tray_item_label_and_action(self):
        self.assertEqual(agent._bridge_menu_item({'enabled': False})['arg'], {'enabled': True})
        on = agent._bridge_menu_item({'enabled': True, 'connected': True})
        self.assertEqual((on['label'].endswith('(connected)'), on['arg']), (True, {'enabled': False}))


if __name__ == '__main__':
    unittest.main()


class DeviceCheckTests(unittest.TestCase):
    """APPFORGE_MULTIUSER #11: a self-enrolled PC serves only its owner, and only invokes the gateway attested."""
    def test_forged_user_refused_on_the_pc(self):
        import hashlib
        import hmac
        import pylon_app_core as core
        tok = 'pylon-device-v1-' + '7' * 64
        tmp = tempfile.TemporaryDirectory(); self.addCleanup(tmp.cleanup)
        env = patch.dict(os.environ, PYLON_APP_AUDIT_FILE=str(Path(tmp.name) / 'audit.jsonl')); env.start(); self.addCleanup(env.stop)
        app = core.PylonApp(lambda: Path('nope'), identity=lambda: ('emp01', tok))
        key = hashlib.sha256(tok.encode()).hexdigest().encode()

        def stamp(rid, user, role):
            return {'user': user, 'role': role, '_rid': rid,
                    '_attest': hmac.new(key, ('%s:%s:%s' % (rid, user, role)).encode(), hashlib.sha256).hexdigest()}
        self.assertIsNone(app.caller_refused(stamp('r1', 'emp01', 'member')))
        self.assertIn('no attestation', app.caller_refused({'user': 'emp01', 'role': 'member'})['error'])
        forged = dict(stamp('r1', 'emp01', 'member'), user='emp02')            # user changed after the gateway
        self.assertIn('does not match', app.caller_refused(forged)['error'])
        self.assertIn('only its owner', app.caller_refused(stamp('r2', 'emp02', 'member'))['error'])
        r = app.call({'app': 'ai/llm_server', 'op': 'backends'}, forged)
        self.assertEqual(r['error_category'], 'forbidden')                     # refused before anything is sent
        plain = core.PylonApp(lambda: Path('nope'))                            # admin-enrolled: no owner check
        self.assertIsNone(plain.caller_refused({}))


class NearestFrontendTests(unittest.TestCase):
    """APPFORGE_MULTIUSER #35: with several frontends the bridge takes the lowest round trip and records each."""
    def test_picks_the_fastest_and_records_rtt(self):
        import io
        delays = {'eu': 0.06, 'kr': 0.005}

        class R(io.BytesIO):
            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

        def opener(url, timeout=None):
            time.sleep(delays['eu' if '//eu.' in url else 'kr'])
            return R(b'{"ok": true}')
        bridge._RTT.update(at=0.0, best=None, rtt_ms={})
        cfg = {'frontends': ['wss://eu.example/p/agent', 'wss://kr.example/p/agent']}
        state = {}
        self.assertEqual(bridge.nearest(cfg, state, opener=opener), 'wss://kr.example/p/agent')
        self.assertLess(state['rtt_ms']['wss://kr.example/p/agent'], state['rtt_ms']['wss://eu.example/p/agent'])
        self.assertIsNone(bridge.nearest({'frontends': ['wss://eu.example/p/agent']}))     # one frontend: as configured


class BridgeEnrollTests(unittest.TestCase):
    """APPFORGE_MULTIUSER #3 #5: bridge.py enroll claims a one-time code with this PC's token digest only."""
    def test_enroll_sends_digest_not_token_and_stores_the_answer(self):
        import io
        tmp = tempfile.TemporaryDirectory(); self.addCleanup(tmp.cleanup)
        seen = {}

        class Resp(io.BytesIO):
            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

        def opener(req, timeout=None):
            seen['url'], seen['body'] = req.full_url, json.loads(req.data)
            return Resp(json.dumps({'ok': True, 'endpoint': 'managed-win-emp01-pc1', 'owner': 'emp01',
                                    'capabilities': ['cap:pylon.app'],
                                    'agent': 'wss://af.example/u/pylon/agent'}).encode())
        with patch.dict(os.environ, PYLON2_DATA_DIR=tmp.name):
            r = bridge.enroll('https://af.example/u/pylon/', 'ABCDE-FGHJK', 'pc1', opener=opener)
            self.assertTrue(r['ok'], r)
            tok = bridge.read_token()
            if os.name == 'nt':                  # #6 of NEXT: sealed with DPAPI at rest, never the plain token
                self.assertNotIn(tok, bridge.token_path().read_text())
                self.assertTrue(bridge.token_path().read_text().startswith('dpapi:v1:'))
            self.assertEqual(seen['url'], 'https://af.example/u/pylon/_pylon/devices/claim')
            self.assertEqual(seen['body']['digest'], bridge.fingerprint())
            self.assertNotIn(tok, json.dumps(seen['body']))                    # the token never leaves the PC
            cfg = bridge.load_config()
            self.assertEqual((cfg['endpoint_id'], cfg['owner'], cfg['enabled']), ('managed-win-emp01-pc1', 'emp01', True))
            self.assertTrue(cfg['framework_url'].startswith('wss://af.example/u/pylon/agent'))
            first = seen['body']['digest']
            bridge.enroll('https://af.example/u/pylon/', 'ABCDE-FGHJ2', 'pc1', opener=opener)
            self.assertNotEqual(seen['body']['digest'], first)                  # enrolling again rotates the token
            self.assertEqual(seen['body']['digest'], bridge.fingerprint())
            before = bridge.fingerprint()
            bad = bridge.enroll('https://af.example', 'X', opener=lambda req, timeout=None: Resp(
                json.dumps({'ok': False, 'error': 'nope'}).encode()))
            self.assertFalse(bad['ok'])
            self.assertEqual(bridge.fingerprint(), before)                     # a refused enrollment keeps the token
            with self.assertRaises(ValueError):
                bridge.enroll('http://evil.example', 'X', opener=opener)          # a remote frontend must be https
            bad = bridge.enroll('https://af.example', 'X', opener=lambda req, timeout=None: Resp(
                json.dumps({'ok': True, 'endpoint': 'managed-linux-x', 'agent': 'wss://x'}).encode()))
            self.assertFalse(bad['ok'])
