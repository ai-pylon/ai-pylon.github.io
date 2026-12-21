"""APPFORGE_MULTIUSER_NEXT #22 in a REAL browser (headless Chromium): a member's chat list is answered once, then the
"pod" restarts and his device is offline (503 offline): the reloaded page still shows the list from IndexedDB,
marked offline_cached; another member on the same browser profile does not get it.
Run: py -3 pylon-client/appui/tests/test_offline_cache_browser.py"""
import json
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

APPUI = Path(__file__).resolve().parents[1]
PAGE = """<!doctype html><meta charset=utf-8><script src="/appui/src/runtime/offline-cache.js"></script>
<pre id=out>...</pre><script>
const user = new URLSearchParams(location.search).get('u');
const fetchJSON = (url, body) => fetch(url, {method: 'POST', body: JSON.stringify(body || {})})
  .then(r => r.json().then(json => ({status: r.status, json})));
AppUIOffline.call(fetchJSON, '/v1/apps/ai/llm_server/chats', {limit: 20}, {user})
  .then(r => { document.getElementById('out').textContent = JSON.stringify(r); },
        e => { document.getElementById('out').textContent = 'ERROR ' + JSON.stringify(e); });
</script>"""
STATE = {'up': True}


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def _send(self, code, body, ctype='application/json'):
        b = body if isinstance(body, bytes) else body.encode()
        self.send_response(code); self.send_header('Content-Type', ctype); self.send_header('Content-Length', str(len(b)))
        self.end_headers(); self.wfile.write(b)

    def do_GET(self):
        if self.path.startswith('/?'):
            return self._send(200, PAGE, 'text/html')
        if self.path == '/appui/src/runtime/offline-cache.js':
            return self._send(200, (APPUI / 'src' / 'runtime' / 'offline-cache.js').read_bytes(), 'text/javascript')
        self._send(404, '{}')

    def do_POST(self):
        self.rfile.read(int(self.headers.get('Content-Length') or 0))
        if not STATE['up']:
            return self._send(503, json.dumps({'ok': False, 'offline': True, 'no_device': True, 'error': 'device offline'}))
        self._send(200, json.dumps({'ok': True, 'chats': [{'id': 'c1', 'title': 'Hello'}]}))


def main():
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        print('SKIP: playwright not installed'); return 0
    srv = ThreadingHTTPServer(('127.0.0.1', 0), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base = 'http://127.0.0.1:%d/' % srv.server_port
    fails = []

    def show(ctx, user):
        page = ctx.new_page()
        page.goto(base + '?u=' + user)
        page.wait_for_function("document.getElementById('out').textContent !== '...'", timeout=20000)
        txt = page.inner_text('#out')
        page.close()
        return txt
    try:
        with sync_playwright() as p:
            b = p.chromium.launch()
            ctx = b.new_context()
            first = json.loads(show(ctx, 'emp01'))
            if first.get('chats') != [{'id': 'c1', 'title': 'Hello'}] or first.get('offline_cached'):
                fails.append('online answer %r' % first)
            STATE['up'] = False                        # the pod restarted, the device is offline
            again = show(ctx, 'emp01')
            r = json.loads(again) if not again.startswith('ERROR') else {}
            if r.get('chats') != [{'id': 'c1', 'title': 'Hello'}] or r.get('offline_cached') is not True:
                fails.append('offline answer %r' % again)
            other = show(ctx, 'emp02')
            if 'Hello' in other:
                fails.append('another member got the cached list: %r' % other)
            b.close()
    finally:
        srv.shutdown()
    print('PASS the chat list opens offline from the browser' if not fails else 'FAIL ' + '; '.join(fails))
    return 1 if fails else 0


if __name__ == '__main__':
    sys.exit(main())
