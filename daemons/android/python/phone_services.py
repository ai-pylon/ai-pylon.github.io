"""Private, bounded SQLite records and a short-lived loopback HTTP app endpoint."""
import json
import os
import secrets
import sqlite3
import threading
import time
from contextlib import closing
from http.server import BaseHTTPRequestHandler, HTTPServer

_lock = threading.RLock()
_server = None


def storage(root, args):
    action = args.get("action", "get")
    key = args.get("key")
    if not isinstance(key, str) or not 1 <= len(key) <= 128:
        raise ValueError()
    path = os.path.join(os.path.dirname(root), "pylon-records.sqlite3")
    with closing(sqlite3.connect(path, timeout=2)) as db, db:
        db.execute("CREATE TABLE IF NOT EXISTS records (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
        if action == "put":
            value = json.dumps(args["value"], allow_nan=False)
            if len(value) > 32768:
                raise ValueError()
            db.execute("INSERT OR REPLACE INTO records VALUES (?,?)", (key, value))
        elif action != "get":
            raise ValueError()
        row = db.execute("SELECT value FROM records WHERE key=?", (key,)).fetchone()
        return {"ok": True, "found": bool(row), "value": json.loads(row[0]) if row else None}


class Handler(BaseHTTPRequestHandler):
    def setup(self):
        self.request.settimeout(4)
        super().setup()

    def log_message(self, *args):
        pass

    def do_POST(self):
        if self.path != "/call" or time.monotonic() >= self.server.until or not secrets.compare_digest(
                self.headers.get("Authorization", "").encode(), self.server.auth):
            self.send_error(403)
            return
        try:
            size = int(self.headers["Content-Length"])
            if not 0 < size <= 32768:
                raise ValueError()
            import pylon_runtime
            request = json.loads(self.rfile.read(size))
            if not isinstance(request, dict):
                raise ValueError()
            data = pylon_runtime.invoke("android/packages", "call", json.dumps(request), "{}", self.server.root).encode()
        except Exception:
            self.send_error(400)
            return
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


def stop(expected=None):
    global _server
    with _lock:
        if _server and (expected is None or expected is _server):
            target, _server = _server, None
            target.until = 0
            target.shutdown()
            target.server_close()


def invoke(op, args, root):
    global _server
    try:
        if args.get("confirm") is not True:
            raise ValueError()
        if op == "storage":
            return storage(root, args)
        if op != "server":
            raise ValueError()
        action = args.get("action", "status")
        with _lock:
            if action == "stop":
                stop()
            elif action == "start":
                if _server:
                    return {"ok": False, "error": "Stop the current server first"}
                token = secrets.token_urlsafe(32)
                srv = HTTPServer(("127.0.0.1", 0), Handler)
                srv.root, srv.until = root, time.monotonic() + 600
                srv.auth = ("Bearer " + token).encode()
                _server = srv
                threading.Thread(target=srv.serve_forever, daemon=True).start()
                timer = threading.Timer(600, stop, args=(srv,))
                timer.daemon = True
                timer.start()
                return {"ok": True, "url": "http://127.0.0.1:%d/call" % srv.server_port,
                        "token": token, "expires_in": 600}
            elif action != "status":
                raise ValueError()
            return {"ok": True, "running": _server is not None}
    except (ValueError, KeyError, TypeError, OSError, sqlite3.Error):
        return {"ok": False, "error": "Check action, confirmation, key and record size"}
