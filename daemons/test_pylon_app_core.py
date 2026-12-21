"""daemons/pylon_app_core.py: allow-list, audit, keep-alive pool, batch, delta coalescing. Hermetic (a stdlib HTTP
server on 127.0.0.1 plays the local pylon)."""
import json
import os
import socket
import sys
import tempfile
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import pylon_app_core as core  # noqa: E402

CONNS = set()


class _Pylon(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'                 # keep-alive, like the real gateway

    def log_message(self, *a):
        pass

    def do_GET(self):
        self.send_response(200); self.send_header('Content-Length', '2'); self.end_headers(); self.wfile.write(b'ok')

    def do_POST(self):
        CONNS.add(self.client_address)
        body = self.rfile.read(int(self.headers.get('Content-Length') or 0))
        if self.path.endswith('/stream'):
            self.send_response(200); self.send_header('Content-Type', 'text/event-stream')
            self.send_header('Connection', 'close'); self.end_headers()
            parts = ['event: delta\ndata: {"text": "%s"}\n\n' % ch for ch in 'abcdefghij']
            for p in parts:
                self.wfile.write(p.encode()); self.wfile.flush(); time.sleep(0.002)
            self.wfile.write(b'event: tool\ndata: {"name": "x"}\n\n')
            self.wfile.write(b'event: delta\ndata: {"text": "k"}\n\n')
            self.wfile.write(b'event: done\ndata: {"content": "abcdefghijk"}\n\n'); self.wfile.flush()
            self.close_connection = True
            return
        if self.path.endswith('/bigtext'):
            out = json.dumps({'ok': True, 'rows': ['row %d of a listing' % i for i in range(200000)]}).encode()
        elif self.path.endswith('/bigbytes'):
            import base64 as _b
            out = json.dumps({'ok': True, 'data': _b.b64encode(os.urandom(6 * 1024 * 1024)).decode()}).encode()
        else:
            out = json.dumps({'ok': True, 'path': self.path, 'echo': json.loads(body or b'{}')}).encode()
        self.send_response(200); self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(out))); self.end_headers(); self.wfile.write(out)


class CoreTests(unittest.TestCase):
    def setUp(self):
        CONNS.clear()
        self.srv = ThreadingHTTPServer(('127.0.0.1', 0), _Pylon)
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.addCleanup(self.srv.shutdown)
        tmp = tempfile.TemporaryDirectory(); self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)
        (self.dir / '.pylon-app-token').write_text('tok')
        env = patch.dict(os.environ, PYLON_APP_BASE='http://127.0.0.1:%d' % self.srv.server_address[1])
        env.start(); self.addCleanup(env.stop)
        os.environ.pop('PYLON_APP_ALLOW', None); os.environ.pop('PYLON_APP_TOKEN_FILE', None)
        os.environ.pop('PYLON_APP_AUDIT_FILE', None)
        self.app = core.PylonApp(lambda: self.dir / '.pylon-app-token',
                                 default_allow=['ai/llm_server', 'knowledge/workspace'])

    def test_default_allow_list_denies_everything_else(self):
        self.assertTrue(self.app.call({'app': 'ai/llm_server', 'op': 'backends'}, {})['ok'])
        r = self.app.call({'app': 'office/outlook', 'op': 'list'}, {})
        self.assertEqual((r['ok'], r['error_category']), (False, 'forbidden'))
        self.assertEqual(self.app.stream({'path': '/apps/file/vfs/x/stream'}, {})['error_category'], 'forbidden')

    def test_env_allow_list_and_group_wildcard_and_deny_wins(self):
        with patch.dict(os.environ, PYLON_APP_ALLOW='office/*,platform/*'):
            self.assertTrue(self.app.call({'app': 'office/outlook', 'op': 'list'}, {})['ok'])
            self.assertEqual(self.app.call({'app': 'ai/llm_server', 'op': 'x'}, {})['error_category'], 'forbidden')
            self.assertEqual(self.app.call({'app': 'platform/credential', 'op': 'x'}, {})['error_category'],
                             'forbidden')
        with patch.dict(os.environ, PYLON_APP_ALLOW='*'):
            self.assertIsNone(self.app.allow())

    def test_group_folder_app_ids(self):
        """group/folder/name ids (app packs with group folders, e.g. remote/sim/showcase) pass like group/name ones;
        the deny list also covers a deeper id under a denied app; streams stay group/name."""
        with patch.dict(os.environ, PYLON_APP_ALLOW='remote/*'):
            self.assertTrue(self.app.call({'app': 'remote/sim/showcase', 'op': 'showcases'}, {})['ok'])
        with patch.dict(os.environ, PYLON_APP_ALLOW='remote/sim/*'):
            self.assertTrue(self.app.call({'app': 'remote/sim/showcase', 'op': 'showcases'}, {})['ok'])
            self.assertEqual(self.app.call({'app': 'remote/impl/build', 'op': 'status'}, {})['error_category'],
                             'forbidden')
        with patch.dict(os.environ, PYLON_APP_ALLOW='*'):
            for bad in ('platform/credential/x', 'platform/deploy/upload'):
                self.assertEqual(self.app.call({'app': bad, 'op': 'token'}, {})['error_category'], 'forbidden', bad)
            self.assertEqual(self.app.call({'app': 'a/b/c/d', 'op': 'x'}, {})['error_category'], 'validation')
        self.assertEqual(self.app.call({'app': 'remote/sim/showcase', 'op': 'x'}, {})['error_category'], 'forbidden')

    def test_the_pc_owner_chooses_the_offered_apps(self):
        """APPFORGE_MULTIUSER_NEXT #21: pylon-app-allow.json (bridge.py apps ...) replaces the default list; the env
        still wins; the deny list always wins."""
        f = self.app.allow_path()
        f.write_text(json.dumps({'apps': ['office/*', 'platform/credential']}))
        self.app._chosen = None
        self.assertEqual(self.app.allow(), frozenset({'office/*', 'platform/credential'}))
        self.assertTrue(self.app.call({'app': 'office/outlook', 'op': 'list'}, {})['ok'])
        self.assertEqual(self.app.call({'app': 'ai/llm_server', 'op': 'x'}, {})['error_category'], 'forbidden')
        self.assertEqual(self.app.call({'app': 'platform/credential', 'op': 'x'}, {})['error_category'], 'forbidden')
        with patch.dict(os.environ, PYLON_APP_ALLOW='ai/llm_server'):
            self.assertEqual(self.app.allow(), frozenset({'ai/llm_server'}))
        f.unlink()
        self.app._chosen = None
        self.assertEqual(self.app.allow(), frozenset({'ai/llm_server', 'knowledge/workspace'}))

    def test_a_remote_notification_passes_the_allow_list_cleaned(self):
        """system/notify.post reaches this PC whatever the allow-list, with only title / message / a plain type: no
        buttons (they run ops here), no url, no sticky types; the other notify ops stay refused; PYLON_APP_NOTIFY=off
        refuses it too."""
        r = self.app.call({'app': 'system/notify', 'op': 'post', 'args': {
            'title': 'Backup done', 'message': 'ok', 'type': 'mfa', 'url': 'https://x', 'level': 'urgent',
            'buttons': [{'label': 'Run', 'op': 'platform/credential/get'}]}}, {})
        self.assertTrue(r['ok'])
        self.assertEqual(r['reply']['echo'], {'title': 'Backup done', 'message': 'ok', 'type': 'info', 'source': 'pylon-remote'})
        self.assertEqual(self.app.call({'app': 'system/notify', 'op': 'list'}, {})['error_category'], 'forbidden')
        self.assertEqual(self.app.call({'app': 'system/notify', 'op': 'post', 'args': {}}, {})['error_category'],
                         'validation')
        with patch.dict(os.environ, PYLON_APP_NOTIFY='off'):
            self.assertEqual(self.app.call({'app': 'system/notify', 'op': 'post', 'args': {'title': 't'}}, {})
                             ['error_category'], 'forbidden')

    def test_the_write_test_op_passes_with_no_caller_arguments(self):
        r = self.app.call({'app': 'providers/pylon', 'op': 'write_test', 'args': {'path': '/etc/x', 'text': 'y'}}, {})
        self.assertTrue(r['ok'])
        self.assertEqual(r['reply']['echo'], {'confirm': True})
        self.assertEqual(self.app.call({'app': 'providers/pylon', 'op': 'shell_exec'}, {})['error_category'], 'forbidden')

    def test_only_the_e2e_test_file_is_readable_without_file_vfs(self):
        posix = (Path.home() / 'ai-pylon-test.txt').as_posix()
        url = 'vfs://' + posix if posix.startswith('/') else 'vfs:///' + posix
        self.assertTrue(self.app.call({'app': 'file/vfs', 'op': 'read', 'args': {'url': url}}, {})['ok'])
        for bad in ({'url': url.replace('ai-pylon-test', 'secrets')}, {'url': url, 'path': '/etc/passwd'},
                    {'url': url.replace('ai-pylon-test.txt', 'x/../ai-pylon-test.txt')}):
            self.assertEqual(self.app.call({'app': 'file/vfs', 'op': 'read', 'args': bad}, {})['error_category'],
                             'forbidden')
        self.assertEqual(self.app.call({'app': 'file/vfs', 'op': 'write', 'args': {'url': url}}, {})['error_category'],
                         'forbidden')

    def test_audit_one_line_per_call_without_argument_values(self):
        self.app.call({'app': 'ai/llm_server', 'op': 'chat', 'args': {'secret': 'hunter2'}, 'trace': 't-1'}, {})
        self.app.call({'app': 'office/outlook', 'op': 'list'}, {})
        self.assertFalse((self.dir / 'pylon-app-audit.jsonl').exists())       # #32: no file I/O on the call path
        self.app.audit_flush()
        rows = [json.loads(x) for x in (self.dir / 'pylon-app-audit.jsonl').read_text().splitlines()]
        self.assertEqual([(r['app'], r['what'], r['ok']) for r in rows],
                         [('ai/llm_server', 'chat', True), ('office/outlook', 'list', False)])
        self.assertEqual(rows[0]['trace'], 't-1')
        self.assertNotIn('hunter2', (self.dir / 'pylon-app-audit.jsonl').read_text())
        if os.name != 'nt':
            self.assertEqual(os.stat(self.dir / 'pylon-app-audit.jsonl').st_mode & 0o777, 0o600)

    def test_keep_alive_reuses_one_connection(self):
        rs = [self.app.call({'app': 'ai/llm_server', 'op': 'backends'}, {}) for _ in range(20)]
        self.assertTrue(all(r['ok'] and r['status'] == 200 for r in rs))
        self.assertEqual(len(CONNS), 1)
        self.assertTrue(all(r['timing']['reused'] for r in rs[1:]))

    def test_stale_pooled_connection_is_retried_fresh(self):
        self.assertTrue(self.app.call({'app': 'ai/llm_server', 'op': 'a'}, {})['ok'])
        for c in self.app.pool.idle:              # the server dropped the idle connection
            c.sock.shutdown(socket.SHUT_RDWR)
        r = self.app.call({'app': 'ai/llm_server', 'op': 'b'}, {})
        self.assertEqual((r['ok'], r['reply']['path']), (True, '/v1/apps/ai/llm_server/b'))

    def test_a_send_failure_on_a_fresh_connection_waits_and_retries_once(self):
        """daemons #31: the local pylon restarts - a FRESH connection breaks while the request is sent (nothing ran
        there): wait for /health, retry once. A reply lost AFTER the request arrived is never retried (it may have
        run); a pylon that stays down is reported."""
        from unittest.mock import patch
        real = self.app._new_conn

        class Broken:
            sock, timeout = None, 3

            def __init__(self, on):
                self.on = on

            def request(self, *a, **k):
                if self.on == 'send':
                    raise BrokenPipeError(32, 'Broken pipe')

            def getresponse(self):
                import http.client
                raise http.client.RemoteDisconnected('gone')

            def close(self):
                pass

        def conns(first):
            n = {'i': 0}

            def new_conn(timeout):
                n['i'] += 1
                return Broken(first) if n['i'] == 1 else real(timeout)
            return new_conn
        self.app.pool.clear()
        waits = []
        self.app._ok_at = time.monotonic()          # seen just now: ensure_up does not probe
        with patch.object(self.app, '_new_conn', conns('send')), \
                patch.object(self.app, 'wait_healthy', lambda s: waits.append(s) or True):
            r = self.app.call({'app': 'ai/llm_server', 'op': 'a'}, {})
        self.assertEqual((r['ok'], r['reply']['path'], waits), (True, '/v1/apps/ai/llm_server/a', [core.SEND_RETRY_WAIT_S]))
        self.app.pool.clear()
        self.app._ok_at = time.monotonic()          # seen just now: ensure_up does not probe
        with patch.object(self.app, '_new_conn', conns('reply')), \
                patch.object(self.app, 'wait_healthy', lambda s: waits.append(s) or True):
            r = self.app.call({'app': 'ai/llm_server', 'op': 'b'}, {})
        self.assertEqual((r['ok'], r['error_category']), (False, 'unavailable'))      # may have run: not retried
        self.assertEqual(len(waits), 1)
        self.app.pool.clear()
        self.app._ok_at = time.monotonic()          # seen just now: ensure_up does not probe
        with patch.object(self.app, '_new_conn', conns('send')), patch.object(self.app, 'wait_healthy', lambda s: False):
            r = self.app.call({'app': 'ai/llm_server', 'op': 'c'}, {})
        self.assertFalse(r['ok'])
        self.assertIn('did not answer within', r['error'])

    def test_a_retry_safe_502_waits_for_the_worker_and_retries_once(self):
        """The gateway is up but its app worker is not (restart window): its 502 says retry_safe - wait, retry once.
        A plain 502 (a broken reply: it may have run) is returned as it is."""
        from unittest.mock import patch
        real = self.app._post_json
        replies = {'n': 0}

        def post(path, body, trace, timeout, marked=True):
            replies['n'] += 1
            if replies['n'] == 1:
                return 502, json.dumps({'error': 'Service unavailable', **({'retry_safe': True} if marked else {})}).encode(), False
            return real(path, body, trace, timeout)
        self.app._ok_at = time.monotonic()
        waits = []
        with patch.object(self.app, '_post_json', post), patch.object(self.app, 'wait_healthy', lambda s: waits.append(s) or True):
            r = self.app.call({'app': 'ai/llm_server', 'op': 'a'}, {})
        self.assertEqual((r['ok'], r['reply']['path'], replies['n'], len(waits)), (True, '/v1/apps/ai/llm_server/a', 2, 1))
        replies['n'] = 0
        self.app._ok_at = time.monotonic()
        with patch.object(self.app, '_post_json', lambda *a: post(*a, marked=False)), \
                patch.object(self.app, 'wait_healthy', lambda s: waits.append(s) or True):
            r = self.app.call({'app': 'ai/llm_server', 'op': 'b'}, {})
        self.assertEqual((r['status'], replies['n'], len(waits)), (502, 1, 1))          # not retried

    def test_several_stale_pooled_connections_still_get_a_fresh_retry(self):
        """After an idle spell EVERY pooled connection is stale: the retry must not take the next stale one from the
        pool (it did, and AppForge -> remote calls failed with 'Broken pipe', 2026-12-15)."""
        def burst(n):
            out = []
            ts = [threading.Thread(target=lambda: out.append(self.app.call({'app': 'ai/llm_server', 'op': 'x'}, {})))
                  for _ in range(n)]
            [t.start() for t in ts]
            [t.join() for t in ts]
            return out
        self.assertTrue(all(r['ok'] for r in burst(4)))
        self.assertGreaterEqual(len(self.app.pool.idle), 2)       # several kept-alive connections in the pool
        for c in self.app.pool.idle:                              # the server dropped them all while idle
            c.sock.shutdown(socket.SHUT_RDWR)
        r = self.app.call({'app': 'ai/llm_server', 'op': 'b'}, {})
        self.assertEqual((r['ok'], r['reply']['path']), (True, '/v1/apps/ai/llm_server/b'))

    def test_batch_runs_every_call_and_keeps_order(self):
        r = self.app.batch({'calls': [{'app': 'ai/llm_server', 'op': 'op%d' % i, 'args': {'i': i}} for i in range(5)]
                            + [{'app': 'office/outlook', 'op': 'x'}]}, {})
        self.assertEqual([x['reply']['echo']['i'] for x in r['results'][:5]], [0, 1, 2, 3, 4])
        self.assertEqual(r['results'][5]['error_category'], 'forbidden')
        self.assertEqual(self.app.batch({'calls': []}, {})['error_category'], 'validation')

    def test_stream_coalesces_text_deltas_in_order(self):
        got = []
        r = self.app.stream({'path': '/apps/ai/llm_server/v1/chat/stream'}, {}, lambda e, d: got.append((e, d)))
        self.assertEqual(''.join(d['text'] for e, d in got if e == 'delta'), 'abcdefghijk')
        self.assertEqual(got[0], ('delta', {'text': 'a'}))                     # the first delta is not delayed
        self.assertEqual([e for e, _ in got][-3:], ['tool', 'delta', 'done'])    # order kept around other events
        self.assertLess(len(got), 14)                                           # fewer frames than 12 events
        self.assertEqual((r['events'], r['done']['content'], r['timing']['frames']), (13, 'abcdefghijk', len(got)))

    def test_coalescer_flushes_a_tail_on_its_own(self):
        got = []
        c = core._Coalescer(lambda e, d: got.append(d['text']), window=0.05)
        c.put('delta', {'text': 'a'}); c.put('delta', {'text': 'b'}); c.put('delta', {'text': 'c'})
        time.sleep(0.25)
        self.assertEqual(got, ['a', 'bc'])
        c.close()

    def test_a_big_reply_is_compressed_and_one_over_the_frame_limit_is_chunked(self):
        import base64, zlib
        r = self.app.call({'app': 'ai/llm_server', 'op': 'bigtext'}, {})
        self.assertNotIn('reply', r)
        self.assertLess(r['timing']['wire_bytes'], r['timing']['raw_bytes'] / 4)
        rows = json.loads(zlib.decompress(base64.b64decode(r['reply_z'])))['rows']
        self.assertEqual((len(rows), rows[-1]), (200000, 'row 199999 of a listing'))
        chunks = []
        r = self.app.call({'app': 'ai/llm_server', 'op': 'bigbytes'}, {}, lambda e, d: chunks.append((e, d)))
        self.assertEqual((r['reply_chunks'], r['encoding']), (len(chunks), 'zlib+b64'))
        self.assertTrue(all(e == 'chunk' for e, _ in chunks) and len(chunks) > 3)
        raw = zlib.decompress(base64.b64decode(''.join(d['data'] for _, d in chunks)))
        self.assertEqual(len(base64.b64decode(json.loads(raw)['data'])), 6 * 1024 * 1024)
        # the same without a stream: refused clearly instead of a frame the channel would drop
        r = self.app.call({'app': 'ai/llm_server', 'op': 'bigbytes'}, {})
        self.assertEqual(r.get('error_category'), 'too_large')

    def test_binary_frames_carry_a_file_without_base64(self):
        import base64, zlib
        frames = []

        def emit(e, d):
            frames.append(('text', e))
        emit.bytes = lambda i, payload: frames.append(core.binary_frame('rid-1', i, payload))
        r = self.app.call({'app': 'ai/llm_server', 'op': 'bigbytes'}, {}, emit)
        bins = [f for f in frames if isinstance(f, bytes)]
        self.assertEqual((r['reply_bin'], len(bins), r['encoding']), (len(bins), len(bins), 'zlib'))
        self.assertTrue(all(f[:4] == b'PYB1' and f[5:10] == b'rid-1' for f in bins))
        body = b''.join(f[5 + f[4] + 4:] for f in bins)
        data = base64.b64decode(json.loads(zlib.decompress(body))['data'])
        self.assertEqual(len(data), 6 * 1024 * 1024)
        # on the wire: about the file's own size, i.e. ~25 % below its base64 JSON
        self.assertLess(r['timing']['wire_bytes'], 0.8 * r['timing']['raw_bytes'])

    def test_if_none_match_answers_not_modified_without_payload(self):
        r1 = self.app.call({'app': 'ai/llm_server', 'op': 'list', 'args': {'p': 1}, 'want_etag': True}, {})
        self.assertTrue(r1['etag'] and r1['reply']['ok'])
        r2 = self.app.call({'app': 'ai/llm_server', 'op': 'list', 'args': {'p': 1}, 'if_none_match': r1['etag']}, {})
        self.assertEqual((r2['not_modified'], 'reply' in r2), (True, False))
        r3 = self.app.call({'app': 'ai/llm_server', 'op': 'list', 'args': {'p': 2}, 'if_none_match': r1['etag']}, {})
        self.assertNotIn('not_modified', r3)                    # changed reply: the payload again, new etag
        self.assertNotEqual(r3['etag'], r1['etag'])

    def test_warm_and_stop_on_sleep(self):
        self.assertEqual([(i, ok) for i, ok, _ms in self.app.warm(['ai/llm_server.backends', 'office/x.y'])],
                         [('ai/llm_server.backends', True), ('office/x.y', False)])
        with patch.dict(os.environ, PYLON_APP_STOP_ON_SLEEP='exit 0'):
            self.assertFalse(self.app.stop_started())            # it did not start the pylon: never stops it
            self.app.started_here = True
            self.assertTrue(self.app.stop_started())
            self.assertFalse(self.app.started_here)

    def test_status_reports_policy(self):
        s = self.app.status({}, {})
        self.assertEqual((s['health'], s['token'], s['allow']), (200, True, ['ai/llm_server', 'knowledge/workspace']))


class FastJsonTests(unittest.TestCase):
    """APPFORGE_MULTIUSER_NEXT3 #43: jloads / jdumps (orjson when installed) read and write what the stdlib does."""

    def test_a_mid_size_packed_reply_goes_binary_when_the_channel_takes_it(self):
        """NEXT3 #1: binary chunks for every packed reply (was: only above 1 MB compressed; below, base64 in JSON)."""
        import zlib
        raw = json.dumps({'items': [{'n': 'file_%05d' % i, 'x': os.urandom(8).hex()} for i in range(3000)]}).encode()
        sent = []
        emit = lambda ev, data: sent.append(('ev', ev))
        emit.bytes = lambda i, p: sent.append(('bin', i, p))
        out = core.pack(raw, emit)
        self.assertEqual((out['reply_bin'], out['encoding']), (1, 'zlib'))
        self.assertEqual(zlib.decompress(sent[0][2]), raw)
        no_binary = core.pack(raw, lambda ev, data: None)                 # an older channel: base64 as before
        self.assertIn('reply_z', no_binary)

    def test_round_trip_matches_the_stdlib(self):
        obj = {'ok': True, 'items': [{'name': 'Résumé 결과', 'n': 3, 'f': 1.5, 'none': None}], 'k': [1, 2]}
        self.assertEqual(json.loads(core.jdumps(obj)), obj)
        self.assertEqual(core.jloads(json.dumps(obj).encode()), obj)
        self.assertEqual(core.jloads(json.dumps(obj)), obj)

    def test_what_orjson_refuses_takes_the_stdlib_path(self):
        self.assertEqual(json.loads(core.jdumps({'big': 2 ** 70})), {'big': 2 ** 70})   # beyond 64 bits
        self.assertEqual(core.jdumps({1: 'a'}), '{"1":"a"}' if core._orjson else '{"1": "a"}')
        self.assertTrue(core.jloads(b'{"x": NaN}')['x'] != core.jloads(b'{"x": NaN}')['x'])   # stdlib-only form
        with self.assertRaises(ValueError):
            core.jloads(b'{not json')
        with self.assertRaises(ValueError):
            core.jloads(b'\xff\xfe')

    def test_without_orjson(self):
        with patch.object(core, '_orjson', None):
            self.assertEqual(core.jdumps({'a': 1}), '{"a": 1}')
            self.assertEqual(core.jloads(b'{"a": 1}'), {'a': 1})


if __name__ == '__main__':
    unittest.main()
