"""cap:pylon.app (the host's own pylon over the outbound /agent channel) + the Linux agent's stream frames and caps filter.

Hermetic: a stdlib HTTP server on 127.0.0.1 plays the local pylon."""
import asyncio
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
from caps import pylon_app  # noqa: E402

SEEN = {}


class _Pylon(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        self.send_response(200); self.end_headers(); self.wfile.write(b'ok')

    def do_POST(self):
        SEEN['auth'] = self.headers.get('Authorization')
        SEEN['trace'] = self.headers.get('X-Trace-Id')
        SEEN['path'] = self.path
        SEEN['body'] = json.loads(self.rfile.read(int(self.headers.get('Content-Length') or 0)) or b'{}')
        if self.path.endswith('/stream'):
            self.send_response(200); self.send_header('Content-Type', 'text/event-stream'); self.end_headers()
            for chunk in (': hi\n\n', 'event: delta\ndata: {"text": "a"}\n\n', 'event: delta\ndata: {"text": "b"}\n\n',
                          'event: done\ndata: {"content": "ab"}\n\n'):
                self.wfile.write(chunk.encode()); self.wfile.flush()
            return
        body = json.dumps({'ok': True, 'echo': SEEN['body']}).encode()
        self.send_response(200); self.send_header('Content-Type', 'application/json'); self.end_headers()
        self.wfile.write(body)


class PylonAppTests(unittest.TestCase):
    def setUp(self):
        self.srv = ThreadingHTTPServer(('127.0.0.1', 0), _Pylon)
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.addCleanup(self.srv.shutdown)
        tmp = tempfile.TemporaryDirectory(); self.addCleanup(tmp.cleanup)
        tok = Path(tmp.name) / '.pylon-app-token'
        tok.write_text('local-tok\n')
        env = patch.dict(os.environ, PYLON_APP_BASE='http://127.0.0.1:%d' % self.srv.server_address[1],
                         PYLON_APP_TOKEN_FILE=str(tok))
        env.start(); self.addCleanup(env.stop)

    def test_call_forwards_with_the_local_token_and_trace(self):
        r = pylon_app.call({'app': 'ai/llm_server', 'op': 'backends', 'args': {'x': 1}, 'trace': 'pylon-via-ab~t1'}, {})
        self.assertEqual((r['ok'], r['status'], r['reply']['echo']), (True, 200, {'x': 1}))
        self.assertEqual((SEEN['auth'], SEEN['trace'], SEEN['path']), ('Bearer local-tok', 'pylon-via-ab~t1',
                                                                         '/v1/apps/ai/llm_server/backends'))

    def test_secret_apps_and_bad_ids_are_refused(self):
        for app in ('platform/credential', 'platform/deploy', 'platform/auth_ssh'):
            self.assertEqual(pylon_app.call({'app': app, 'op': 'list'}, {})['error_category'], 'forbidden')
        self.assertEqual(pylon_app.call({'app': '../x', 'op': 'y'}, {})['error_category'], 'validation')
        self.assertEqual(pylon_app.stream({'path': '/v1/apps/platform/credential/x'}, {})['error_category'], 'forbidden')
        self.assertEqual(pylon_app.stream({'path': '/etc/passwd'}, {})['error_category'], 'validation')

    def test_only_loopback(self):
        with patch.dict(os.environ, PYLON_APP_BASE='http://example.com:80'):
            r = pylon_app.call({'app': 'ai/llm_server', 'op': 'backends'}, {})
        self.assertEqual((r['ok'], r['error_category']), (False, 'config'))

    def test_stream_emits_each_event(self):
        got = []
        r = pylon_app.stream({'path': '/apps/ai/llm_server/v1/chat/stream', 'body': {'m': 1}}, {},
                             lambda e, d: got.append((e, d)))
        self.assertEqual(got, [('delta', {'text': 'a'}), ('delta', {'text': 'b'}), ('done', {'content': 'ab'})])
        self.assertEqual((r['ok'], r['events'], r['done']), (True, 3, {'content': 'ab'}))
        self.assertEqual(SEEN['body'], {'m': 1})

    def test_status(self):
        r = pylon_app.status({}, {})
        self.assertEqual((r['ok'], r['token'], r['health']), (True, True, 200))


class AgentStreamTests(unittest.IsolatedAsyncioTestCase):
    async def test_dispatch_hands_emit_only_to_a_streaming_method_when_asked(self):
        frames = []
        module = SimpleNamespace(METHODS={
            'stream': lambda args, ctx, emit: (emit('delta', {'t': 1}), {'ok': True, 'n': 1})[1],
            'plain': lambda args, ctx: {'ok': True}})
        r = await agent.dispatch({'id': 's1', 'cap': 'c', 'method': 'stream', 'stream': True}, {'c': module}, 'e',
                                 lambda ev, d: frames.append((ev, d)))
        self.assertEqual((r['ok'], frames), (True, [('delta', {'t': 1})]))
        r = await agent.dispatch({'id': 'p1', 'cap': 'c', 'method': 'plain', 'stream': True}, {'c': module}, 'e',
                                 lambda ev, d: frames.append((ev, d)))
        self.assertTrue(r['ok'])
        # without stream: true a streaming method is called without an emitter (it must not fail)
        module2 = SimpleNamespace(METHODS={'stream': lambda args, ctx, emit=None: {'ok': emit is None}})
        r = await agent.dispatch({'id': 's2', 'cap': 'c', 'method': 'stream'}, {'c': module2}, 'e', print)
        self.assertTrue(r['result']['ok'])

    def test_caps_filter(self):
        with patch.dict(os.environ, PYLON2_LINUX_CAPS='pylon_app'):
            self.assertEqual(set(agent.discover()), {'cap:pylon.app'})

    def test_a_cap_that_cannot_import_is_skipped_not_fatal(self):
        """ai-pylon pod 2026-12-14: caps/youtube.py imports youtube_capture (playwright, yt_dlp), absent from the
        minimal deploy package - the ImportError crash-looped the whole daemon. Now that one cap is skipped."""
        real = agent.importlib.import_module

        def fake(name, *a, **k):
            if name == 'caps.pylon_app':
                raise ModuleNotFoundError("No module named 'youtube_capture'")
            return real(name, *a, **k)
        agent.SKIPPED.clear()
        with patch.dict(os.environ, PYLON2_LINUX_CAPS='pylon_app'), patch.object(agent.importlib, 'import_module', fake):
            self.assertEqual(agent.discover(), {})
        self.assertIn('youtube_capture', agent.SKIPPED['pylon_app'])


class LaneTests(unittest.IsolatedAsyncioTestCase):
    async def test_a_short_call_does_not_wait_behind_long_streams(self):
        import time as _t
        done = {}

        class WS:
            def __init__(self, inbound):
                self.inbound = list(inbound)

            async def send(self, raw):
                m = json.loads(raw)
                if m.get('type') == 'result':
                    done[m['id']] = _t.monotonic()

            async def recv(self):
                return json.dumps({'type': 'registered', 'heartbeat_interval': 30})

            def __aiter__(self):
                return self

            async def __anext__(self):
                if self.inbound:
                    return json.dumps(self.inbound.pop(0))
                await asyncio.sleep(2.5)
                raise StopAsyncIteration
        module = SimpleNamespace(CAPABILITY='c', METHODS={
            'stream': lambda args, ctx, emit=None: (_t.sleep(1.0), {'ok': True})[1],
            'call': lambda args, ctx: {'ok': True}})
        inbound = [{'type': 'invoke', 'id': 's%d' % i, 'cap': 'c', 'method': 'stream', 'stream': True} for i in range(4)]
        inbound.append({'type': 'invoke', 'id': 'c1', 'cap': 'c', 'method': 'call'})
        t0 = _t.monotonic()
        with patch.dict(os.environ, PYLON2_CALL_SLOTS='2', PYLON2_STREAM_SLOTS='2'), \
                patch.object(agent, 'Relay', lambda: SimpleNamespace(run=lambda ws: asyncio.sleep(0))):
            await agent.serve(WS(inbound), {'c': module}, 'e')
        self.assertLess(done['c1'] - t0, 0.5)                    # not behind the 2 + 2 streams (2 s)
        self.assertGreater(max(done['s2'], done['s3']) - t0, 1.9)  # the streams share their own 2 slots


class IdleTests(unittest.IsolatedAsyncioTestCase):
    async def test_sleeps_when_idle_and_a_wake_file_touch_extends_it(self):
        tmp = tempfile.TemporaryDirectory(); self.addCleanup(tmp.cleanup)
        wf = Path(tmp.name) / '.wake'
        wf.write_text('')
        stop = asyncio.Event()
        agent.mark_active()
        task = asyncio.create_task(agent.idle_watch(stop, idle_s=0.6, wake_file=str(wf), every=0.1))
        await asyncio.sleep(0.35)
        os.utime(wf, (wf.stat().st_mtime + 5, wf.stat().st_mtime + 5))      # a wake while running
        await asyncio.sleep(0.45)
        self.assertFalse(stop.is_set())                                       # the touch reset the idle clock
        await asyncio.wait_for(task, 3)
        self.assertTrue(stop.is_set())


class StartOnDemandTests(unittest.TestCase):
    def test_no_start_command_is_a_clear_error(self):
        with patch.dict(os.environ, PYLON_APP_BASE='http://127.0.0.1:9', PYLON_APP_START=''):
            r = pylon_app.call({'app': 'ai/llm_server', 'op': 'backends'}, {})
        self.assertEqual(r['error_category'], 'unavailable')
        self.assertIn('does not answer', r['error'])


if __name__ == '__main__':
    unittest.main()
