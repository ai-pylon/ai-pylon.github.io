"""APPFORGE_MULTIUSER_NEXT2 #35 in a REAL browser (headless Chromium): 5 open tabs of one member subscribe to
AppUIPresence - ONE /v1/me/presence stream is opened (the Web Locks leader) and every tab gets each event over the
BroadcastChannel; when the leader tab closes another tab takes over with one new stream.
Run: py -3 pylon-client/appui/tests/test_presence_browser.py"""
import json
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

APPUI = Path(__file__).resolve().parents[1]
PAGE = """<!doctype html><meta charset=utf-8><script src="/appui/src/runtime/presence.js"></script>
<pre id=out>[]</pre><script>
var seen = [];
AppUIPresence.subscribe(function (ev) { seen.push(ev); document.getElementById('out').textContent = JSON.stringify(seen); });
</script>"""
STATE = {'streams': 0, 'open': [], 'lock': threading.Lock()}


class H(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def log_message(self, *a):
        pass

    def _send(self, code, body, ctype):
        b = body if isinstance(body, bytes) else body.encode()
        self.send_response(code); self.send_header('Content-Type', ctype); self.send_header('Content-Length', str(len(b)))
        self.end_headers(); self.wfile.write(b)

    def do_GET(self):
        if self.path.startswith('/page'):
            return self._send(200, PAGE, 'text/html')
        if self.path == '/appui/src/runtime/presence.js':
            return self._send(200, (APPUI / 'src' / 'runtime' / 'presence.js').read_bytes(), 'text/javascript')
        if self.path.startswith('/v1/me/presence'):
            with STATE['lock']:
                STATE['streams'] += 1
                n = STATE['streams']
            self.send_response(200)
            self.send_header('Content-Type', 'text/event-stream'); self.send_header('Cache-Control', 'no-cache')
            self.end_headers()
            try:
                k = 0
                while True:
                    k += 1
                    msg = 'event: presence\ndata: %s\n\n' % json.dumps({'stream': n, 'k': k, 'devices': []})
                    self.wfile.write(msg.encode()); self.wfile.flush()
                    time.sleep(0.3)
            except (BrokenPipeError, ConnectionError, OSError):
                return
        self._send(404, '{}', 'application/json')


def main():
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        print('SKIP: playwright not installed'); return 0
    srv = ThreadingHTTPServer(('127.0.0.1', 0), H)
    srv.daemon_threads = True
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base = 'http://127.0.0.1:%d/page' % srv.server_port
    fails = []
    try:
        with sync_playwright() as p:
            b = p.chromium.launch()
            ctx = b.new_context()
            pages = []
            for i in range(5):
                pg = ctx.new_page()
                pg.goto(base + '?tab=%d' % i)
                pages.append(pg)
            time.sleep(2.5)
            got = [json.loads(pg.inner_text('#out')) for pg in pages]
            if STATE['streams'] != 1:
                fails.append('5 tabs opened %d streams' % STATE['streams'])
            if not all(any(e.get('type') == 'presence' for e in g) for g in got):
                fails.append('a tab got no presence event: %r' % [len(g) for g in got])
            leader = next((pg for pg, g in zip(pages, got) if g), pages[0])
            # close the tab that opened the stream (the first one acquires the lock)
            pages[0].close()
            pages = pages[1:]
            time.sleep(2.5)
            if STATE['streams'] != 2:
                fails.append('after the leader closed: %d streams opened in total (want 2)' % STATE['streams'])
            later = [json.loads(pg.inner_text('#out')) for pg in pages]
            if not all(any((e.get('data') or {}).get('stream') == 2 for e in g) for g in later):
                fails.append('the other tabs did not get the new leader\'s events')
            del leader
            b.close()
    finally:
        srv.shutdown()
    print('PASS 5 tabs share 1 presence stream; a new leader takes over' if not fails else 'FAIL ' + '; '.join(fails))
    return 1 if fails else 0


if __name__ == '__main__':
    sys.exit(main())
