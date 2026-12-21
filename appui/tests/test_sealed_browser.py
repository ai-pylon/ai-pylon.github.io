"""APPFORGE_MULTIUSER_NEXT #7 in a REAL browser (headless Chromium): a page with AppUISealed runs an op sealed end to
end - the fake frontend here routes only the envelope to the device code (daemons/pylon_e2e.py), the op runs there and
its reply comes back sealed. The frontend log proves it never saw the app, op, args or reply.
Run: py -3 pylon-client/appui/tests/test_sealed_browser.py"""
import json
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

APPUI = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APPUI.parent / 'daemons'))
import pylon_e2e as E  # noqa: E402

PAGE = """<!doctype html><meta charset=utf-8><script src="/appui/src/runtime/sealed.js"></script>
<pre id=out>...</pre><script>
window.__PYLON_BASE__ = '/p';
fetch('/p/v1/apps').then(r => r.json()).then(home => {
  const d = home.devices[0];
  return AppUISealed.call({device: d.endpoint, devicePub: d.e2e_pub, app: 'ai/llm_server', op: 'backends',
                           args: {secret: 'hunter2'}});
}).then(r => { document.getElementById('out').textContent = JSON.stringify(r); },
        e => { document.getElementById('out').textContent = 'ERROR ' + e.message; });
</script>"""


def main():
    if not E.available():
        print('SKIP: cryptography not installed'); return 0
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        print('SKIP: playwright not installed'); return 0
    tmp = tempfile.TemporaryDirectory()
    key = Path(tmp.name) / '.e2e-key.pem'
    pub = E.public_key_b64(key)
    seen = []                                       # what the "frontend" saw

    class App:                                      # the device's pylon: the op itself
        def call(self, args, ctx):
            return {'ok': True, 'status': 200, 'reply': {'backends': ['kiro'], 'got': args['args']}}

    class H(BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def _send(self, code, body, ctype='application/json'):
            b = body if isinstance(body, bytes) else body.encode()
            self.send_response(code); self.send_header('Content-Type', ctype); self.send_header('Content-Length', str(len(b)))
            self.end_headers(); self.wfile.write(b)

        def do_GET(self):
            if self.path == '/':
                return self._send(200, PAGE, 'text/html')
            if self.path == '/appui/src/runtime/sealed.js':
                return self._send(200, (APPUI / 'src' / 'runtime' / 'sealed.js').read_bytes(), 'text/javascript')
            if self.path == '/p/v1/apps':
                return self._send(200, json.dumps({'devices': [{'endpoint': 'managed-win-emp01-pc', 'e2e_pub': pub}]}))
            self._send(404, '{}')

        def do_POST(self):
            raw = self.rfile.read(int(self.headers.get('Content-Length') or 0))
            seen.append(raw.decode())
            if self.path != '/p/v1/apps/providers/pylon/sealed_call':
                return self._send(404, '{}')
            body = json.loads(raw)
            r = E.sealed(App(), {'envelope': body['envelope']}, {'user': 'emp01'}, key)   # cap:pylon.app.sealed
            out = json.dumps(r)
            seen.append(out)
            self._send(200, out)
    srv = ThreadingHTTPServer(('127.0.0.1', 0), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    fails = []
    try:
        with sync_playwright() as p:
            b = p.chromium.launch()
            page = b.new_page()
            page.goto('http://127.0.0.1:%d/' % srv.server_port)
            page.wait_for_function("document.getElementById('out').textContent !== '...'", timeout=20000)
            txt = page.inner_text('#out')
            b.close()
        reply = json.loads(txt) if not txt.startswith('ERROR') else {'error': txt}
        if reply != {'backends': ['kiro'], 'got': {'secret': 'hunter2'}}:
            fails.append('reply %r' % txt)
        wire = '\n'.join(seen)
        for secret in ('ai/llm_server', 'backends', 'hunter2', 'kiro'):
            if secret in wire:
                fails.append('the frontend saw %r' % secret)
    finally:
        srv.shutdown()
        tmp.cleanup()
    print('PASS sealed call from a real browser' if not fails else 'FAIL ' + '; '.join(fails))
    return 1 if fails else 0


if __name__ == '__main__':
    sys.exit(main())
