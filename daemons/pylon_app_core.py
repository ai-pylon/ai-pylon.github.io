"""cap:pylon.app core - THIS host's own pylon-server, offered to a framework the daemon dialled out to.

Shared by the Linux (daemons/linux/caps/pylon_app.py) and Windows (daemons/windows/caps/pylon_app.py) capabilities;
each is a thin wrapper that binds a :class:`PylonApp` to its daemon's data folder and exposes ``METHODS``.

The daemon dials OUT to a framework (e.g. AppForge's wss://.../agent); that framework then reaches this host's apps
through the capability instead of an inbound tunnel - the host keeps every credential, the framework holds none:

    status {}                                    -> {ok, base, token, health, allow}
    call   {app, op, args?, trace?, timeout?}    -> {ok, status, reply, timing}     one op of the local pylon
    batch  {calls: [{app, op, args?}], trace?}   -> {ok, results: [call results]}   several ops, one channel round trip
    stream {path, body?, trace?, timeout?}       -> {ok, status, events, done, timing}; each SSE event of the local
                                                    endpoint is emitted as a `stream` frame (event, data) as it arrives
                                                    (tiny `delta` text events are coalesced: ~30 ms / 2 KB)

Policy, enforced here on the backend host (the framework cannot widen it):
  * the local pylon must be loopback (PYLON_APP_BASE, default http://127.0.0.1:8772);
  * apps that hold or hand out secrets, and deploy control, are always refused (DENY_APPS);
  * PYLON_APP_ALLOW (comma list of <group>/<name> or <group>/*) limits the offered apps; a wrapper may pass a default
    (Windows: default deny except ai/llm_server + knowledge/workspace); '*' = every non-denied app;
  * every forwarded call is audited (time, method, app, op/path, trace, ok, status, ms - never argument values) in an
    owner-only JSON-lines file next to the token.
Stdlib only (Python 3.8+).
"""
from __future__ import annotations

import atexit
import http.client
import json
import os
import re
import subprocess
import sys
import threading
import time
import urllib.parse
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

CAPABILITY = 'cap:pylon.app'
# group/name, or group/folder/name (app packs with group folders, e.g. remote/sim/showcase); streams stay group/name
APP_ID = re.compile(r'^[a-z0-9_]+/[a-z0-9_-]+(?:/[a-z0-9_-]+)?$')
ALLOW_ITEM = re.compile(r'^(\*|[a-z0-9_]+/(\*|[a-z0-9_-]+(?:/(\*|[a-z0-9_-]+))?))$')
OP = re.compile(r'^[A-Za-z0-9_][A-Za-z0-9_.]{0,80}$')
PATH = re.compile(r'^/(apps|v1/apps)/[a-z0-9_]+/[a-z0-9_-]+/[A-Za-z0-9_./-]{1,200}(\?[A-Za-z0-9_.~%=&+,:@/-]{0,2000})?$')
TRACE = re.compile(r'^[A-Za-z0-9_.~-]{1,200}$')
DENY_APPS = frozenset({'platform/credential', 'platform/auth_http', 'platform/auth_ssh', 'platform/auth_ftp',
                       'platform/deploy'})
MAX_REPLY = 64 * 1024 * 1024
SEND_RETRY_WAIT_S = 20.0                    # a request that never arrived whole: wait this long for /health, retry once


class SendFailed(OSError):
    """A FRESH connection to the local pylon broke while the request was being sent: nothing ran there."""


def _retry_safe(raw):
    """A gateway 502 that says the request never reached its app worker ({"retry_safe": true}, pylon-server gateway)."""
    try:
        return bool((json.loads(raw or b'{}') or {}).get('retry_safe') is True)
    except (ValueError, AttributeError):
        return False
HEALTH_OP = ('providers/pylon', 'whoami')
NOTIFY_OP = ('system/notify', 'post')       # a remote host's plain notification: passes the allow-list, cleaned
NOTIFY_TYPES = ('info', 'success', 'warning', 'error')
WRITE_TEST_OP = ('providers/pylon', 'write_test')   # ~/ai-pylon-test.txt: fixed name and content, no caller args
MAX_EVENT = 4 * 1024 * 1024
MAX_BATCH = 32
COALESCE_S = 0.03
COALESCE_BYTES = 2048
AUDIT_MAX = 5 * 1024 * 1024
AUDIT_FLUSH_S = 1.0
LOOPBACK = ('127.0.0.1', 'localhost', '::1')

try:  # optional: ~5-10x faster JSON for big replies (APPFORGE_MULTIUSER_NEXT3 #43); stdlib otherwise
    import orjson as _orjson
    _OJ_OPTS = _orjson.OPT_NON_STR_KEYS
except Exception:  # noqa: BLE001
    _orjson = None


def jloads(raw):
    """bytes / str JSON -> object (orjson when installed). Raises ValueError on bad JSON, as json.loads does."""
    if _orjson is not None:
        try:
            return _orjson.loads(raw)
        except _orjson.JSONDecodeError:
            pass                         # NaN / Infinity and other stdlib-only forms: let the stdlib decide
    return json.loads(raw.decode('utf-8') if isinstance(raw, (bytes, bytearray)) else raw)


def jdumps(obj):
    """object -> JSON text for a channel frame (orjson when installed: compact UTF-8). Anything orjson refuses (an
    int beyond 64 bits, an unknown type) takes the stdlib path, so what serialized before still does."""
    if _orjson is not None:
        try:
            return _orjson.dumps(obj, option=_OJ_OPTS).decode('utf-8')
        except (TypeError, ValueError):
            pass
    return json.dumps(obj)


def _ms(t0):
    return int((time.monotonic() - t0) * 1000)


class _Pool:
    """Keep-alive connections to the local pylon (one TCP + HTTP setup reused across calls)."""

    def __init__(self, size=8):
        self.size, self.idle, self.lock, self.key = size, [], threading.Lock(), None

    def get(self, key, factory):
        with self.lock:
            if key != self.key:                  # base changed (tests, reconfiguration): drop the old ones
                for c in self.idle:
                    c.close()
                self.idle, self.key = [], key
            if self.idle:
                return self.idle.pop(), True
        return factory(), False

    def put(self, key, conn):
        with self.lock:
            if key == self.key and len(self.idle) < self.size:
                self.idle.append(conn)
                return
        conn.close()

    def clear(self):
        with self.lock:
            for c in self.idle:
                c.close()
            self.idle = []


def is_test_read(app, op, body, home=None):
    """file/vfs.read of exactly <home>/ai-pylon-test.txt (what providers/pylon.write_test wrote here): the one file an
    end-to-end host test reads back when file/vfs is not offered."""
    if (app, op) != ('file/vfs', 'read') or not isinstance(body, dict) or set(body) - {'url', 'max_bytes'}:
        return False
    want = (Path(home) if home else Path.home()) / 'ai-pylon-test.txt'
    posix = want.as_posix()
    url = 'vfs://' + posix if posix.startswith('/') else 'vfs:///' + posix
    got = body.get('url')
    if not isinstance(got, str):
        return False
    return got.lower() == url.lower() if os.name == 'nt' else got == url


def notify_body(args):
    """What a REMOTE host may put on this PC's screen: a title, a message and a plain type. Buttons (each runs an op
    HERE when clicked), urls, sticky / MFA types and the level / scenario overrides are dropped; the source says it came
    from another host."""
    title = str(args.get('title') or '').strip()[:200]
    message = str(args.get('message') or '').strip()[:2000]
    if not (title or message):
        return None
    kind = str(args.get('type') or 'info').strip().lower()
    return {'title': title or message[:80], 'message': message,
            'type': kind if kind in NOTIFY_TYPES else 'info', 'source': 'pylon-remote'}


class PylonApp:
    def __init__(self, token_file, default_allow=None, start_shell=None, default_base=None, identity=None):
        """``token_file`` () -> Path of the local gateway token; ``default_allow`` = the allow-list when
        PYLON_APP_ALLOW is unset (None = every non-denied app); ``start_shell`` runs PYLON_APP_START (default: sh/cmd)."""
        self._token_file = token_file
        self.identity = identity                  # () -> (owner, device token) of a self-enrolled device, or None
        self.default_base = default_base          # () -> the local pylon URL when PYLON_APP_BASE is unset
        self.default_allow = default_allow
        self.start_shell = start_shell
        self.pool = _Pool()
        self._start_lock = threading.Lock()
        self._audit_lock = threading.Lock()
        self._audit_flush_lock = threading.Lock()
        self._audit_buf = []
        self._audit_thread = None
        atexit.register(self.audit_flush)
        self._ok_at = 0.0                         # last time the local pylon answered (skips the /health probe)
        self.started_here = False                 # this daemon started the local pylon (ensure_up)

    # ---- configuration -------------------------------------------------------------------------------------
    def base(self):
        env = os.environ.get('PYLON_APP_BASE')
        if not env and self.default_base:
            env = self.default_base()
        return (env or 'http://127.0.0.1:8772').rstrip('/')

    def token_path(self):
        env = os.environ.get('PYLON_APP_TOKEN_FILE')
        return Path(env).expanduser() if env else Path(self._token_file())

    def token(self):
        try:
            return self.token_path().read_text(encoding='utf-8').strip()
        except OSError:
            return ''

    def allow_path(self):
        """The PC owner's own choice of offered apps (APPFORGE_MULTIUSER_NEXT #21): {"apps": [...]} next to the token,
        written by ``bridge.py apps`` / the tray; PYLON_APP_ALLOW (env) still wins over it."""
        return self.token_path().with_name('pylon-app-allow.json')

    def allow(self):
        """-> None (every non-denied app) or the frozenset of allowed entries (<group>/<name>, <group>/*)."""
        raw = os.environ.get('PYLON_APP_ALLOW')
        items = self.default_allow if raw is None else [x.strip() for x in raw.split(',') if x.strip()]
        if raw is None:
            now = time.monotonic()
            hit = getattr(self, '_chosen', None)
            if hit is not None and now - hit[0] < 1.0:      # read at most once a second (a call per op otherwise)
                chosen = hit[1]
            else:
                try:
                    chosen = json.loads(self.allow_path().read_text(encoding='utf-8')).get('apps')
                except (OSError, ValueError, AttributeError):
                    chosen = None
                self._chosen = (now, chosen)
            if isinstance(chosen, list) and all(isinstance(x, str) for x in chosen):
                items = chosen
        if items is None or '*' in items:
            return None
        return frozenset(x for x in items if ALLOW_ITEM.match(x))

    def caller_refused(self, ctx):
        """A SELF-ENROLLED device (APPFORGE_MULTIUSER #11) serves only its owner: the invoke must carry the gateway's
        attest = HMAC(sha256(device token), '<id>:<user>:<role>') - the gateway checked the caller against the
        enrollment and only it knows this device's token digest - and its user must be this device's owner (an
        owner-claimed device of the admin: an admin-role caller). -> None, or the refusal."""
        try:
            ident = self.identity() if self.identity else None
        except Exception:  # noqa: BLE001 - an unreadable bridge config: refuse rather than serve anybody
            ident = ('?', '')
        if not ident:
            return None
        owner, token = ident
        c = ctx if isinstance(ctx, dict) else {}
        import hashlib
        import hmac
        att = c.get('_attest')
        if not isinstance(att, str) or not token:
            return {'ok': False, 'error': 'refused: the invoke carries no attestation of its caller',
                    'error_category': 'forbidden'}
        key = hashlib.sha256(token.encode('utf-8')).hexdigest().encode()
        msg = '%s:%s:%s' % (c.get('_rid') or '', c.get('user') or '', c.get('role') or '')
        if not hmac.compare_digest(att, hmac.new(key, msg.encode(), hashlib.sha256).hexdigest()):
            return {'ok': False, 'error': 'refused: the caller attestation does not match', 'error_category': 'forbidden'}
        if owner in (None, 'owner'):
            ok = c.get('role') in (None, 'admin')
        elif str(owner).startswith('team:'):
            ok = bool(c.get('user'))           # a team's shared device: the gateway vouched for a team member (#31)
        else:
            ok = c.get('user') == owner
        if not ok:
            return {'ok': False, 'error': 'refused: this device serves only its owner', 'error_category': 'forbidden'}
        return None

    def refused(self, app, op=None):
        """-> None when ``app`` may be forwarded, else the error result. ``providers/pylon.whoami`` (a remote
        host_test's tiny probe: build + memory) passes any allow-list; the deny list still applies."""
        try:
            self._target()
        except ValueError as exc:
            return {'ok': False, 'error': str(exc), 'error_category': 'config'}
        if app in DENY_APPS or '/'.join(app.split('/')[:2]) in DENY_APPS:     # never via a deeper id either
            return {'ok': False, 'error': '%s is not offered over cap:pylon.app (secrets / deploy control stay on the '
                    'host)' % app, 'error_category': 'forbidden'}
        allow = self.allow()
        if (app, op) in (HEALTH_OP, WRITE_TEST_OP):
            return None
        if (app, op) == NOTIFY_OP and os.environ.get('PYLON_APP_NOTIFY', '').strip().lower() not in ('0', 'off', 'false', 'no'):
            return None                         # the arguments are cleaned in call() (notify_body)
        parts = app.split('/')
        if allow is not None and app not in allow and parts[0] + '/*' not in allow and not (
                len(parts) == 3 and '/'.join(parts[:2]) + '/*' in allow):
            return {'ok': False, 'error': '%s is not in this host\'s PYLON_APP_ALLOW list' % app,
                    'error_category': 'forbidden'}
        return None

    # ---- audit ---------------------------------------------------------------------------------------------
    def audit_path(self):
        env = os.environ.get('PYLON_APP_AUDIT_FILE')
        return Path(env).expanduser() if env else self.token_path().with_name('pylon-app-audit.jsonl')

    def audit(self, method, app, what, trace, ok, status, ms, error_category=None, in_bytes=None):
        """One line per forwarded call; never argument values (only their size). Owner-only file, rotated at 5 MB."""
        row = {'at': round(time.time(), 3), 'method': method, 'app': app, 'what': what,
               'trace': trace if isinstance(trace, str) and TRACE.match(trace) else None,
               'ok': bool(ok), 'status': status, 'ms': ms}
        if in_bytes is not None:
            row['in_bytes'] = in_bytes
        if error_category:
            row['error_category'] = error_category
        p = self.audit_path()
        with self._audit_lock:
            if len(self._audit_buf) < 50000:      # a stuck disk never grows memory without bound
                self._audit_buf.append((p, json.dumps(row, separators=(',', ':')) + '\n'))
            t = self._audit_thread
            if t is None or not t.is_alive():
                t = self._audit_thread = threading.Thread(target=self._audit_loop, name='pylon-app-audit', daemon=True)
                t.start()

    # One writer thread appends the buffered rows every AUDIT_FLUSH_S (APPFORGE_MULTIUSER_NEXT #32): a forwarded call
    # never opens the audit file itself; rows are on disk within ~1 s (and at exit).
    def _audit_loop(self):
        while True:
            time.sleep(AUDIT_FLUSH_S)
            self.audit_flush()

    def audit_flush(self):
        with self._audit_flush_lock:
            with self._audit_lock:
                rows, self._audit_buf = self._audit_buf, []
            by = {}
            for p, line in rows:
                by.setdefault(p, []).append(line)
            for p, lines in by.items():
                try:
                    p.parent.mkdir(parents=True, exist_ok=True)
                    try:
                        if p.stat().st_size > AUDIT_MAX:
                            os.replace(str(p), str(p) + '.1')
                    except OSError:
                        pass
                    fd = os.open(str(p), os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o600)
                    with os.fdopen(fd, 'a', encoding='utf-8') as f:
                        f.write(''.join(lines))
                except OSError:
                    pass                          # auditing must never fail the call

    # ---- local pylon ---------------------------------------------------------------------------------------
    def _target(self):
        u = urllib.parse.urlsplit(self.base())
        if u.scheme not in ('http', 'https') or u.hostname not in LOOPBACK:
            raise ValueError('PYLON_APP_BASE must be this host (loopback)')
        return u.scheme, u.hostname, u.port or (443 if u.scheme == 'https' else 80), (u.path or '').rstrip('/')

    def _new_conn(self, timeout):
        scheme, host, port, _ = self._target()
        cls = http.client.HTTPSConnection if scheme == 'https' else http.client.HTTPConnection
        return cls(host, port, timeout=timeout)

    def _headers(self, trace, accept):
        h = {'Content-Type': 'application/json', 'Accept': accept}
        tok = self.token()
        if tok:
            h['Authorization'] = 'Bearer ' + tok
        if isinstance(trace, str) and TRACE.match(trace):
            h['X-Trace-Id'] = trace              # the pylon:// hop chain travels on, so loops stay refused
        return h

    def wait_healthy(self, wait_s):
        """Poll /health until the local pylon answers AND (when it reports it) its app worker is up
        (services.pylon - the gateway answers /health at once while the worker still starts), or ``wait_s`` passes."""
        end = time.monotonic() + wait_s
        while True:
            if self.worker_up(3):
                return True
            if time.monotonic() >= end:
                return False
            time.sleep(0.5)

    def worker_up(self, timeout=3):
        try:
            c = self._new_conn(timeout)
            try:
                c.request('GET', self._target()[3] + '/health')
                r = c.getresponse()
                raw = r.read(65536)
            finally:
                c.close()
        except (OSError, http.client.HTTPException, ValueError):
            return False
        if r.status != 200:
            return False
        try:
            services = (json.loads(raw or b'{}') or {}).get('services')
        except ValueError:
            services = None
        return not isinstance(services, dict) or services.get('pylon') is not False

    def healthy(self, timeout=3):
        try:
            c = self._new_conn(timeout)
            try:
                c.request('GET', self._target()[3] + '/health')
                r = c.getresponse()
                r.read(4096)
                if r.status == 200:
                    self._ok_at = time.monotonic()
                return r.status == 200
            finally:
                c.close()
        except (OSError, http.client.HTTPException, ValueError):
            return False

    def ensure_up(self):
        """On demand: when the local pylon does not answer and PYLON_APP_START is set (e.g. its start.sh), start it
        once and wait for /health (PYLON_APP_START_WAIT, default 90 s). -> None, or the error text.
        A pylon that answered in the last 30 s is not probed again (the call itself is the probe; a refused
        connection resets this and the caller retries once through here)."""
        if time.monotonic() - self._ok_at < 30 or self.healthy():
            return None
        cmd = (os.environ.get('PYLON_APP_START') or '').strip()
        if not cmd:
            return 'the local pylon at %s does not answer (no PYLON_APP_START to start it)' % self.base()
        wait = float(os.environ.get('PYLON_APP_START_WAIT') or 90)
        with self._start_lock:                    # concurrent calls: one start, the others wait for the same /health
            if self.healthy():
                return None
            try:
                if self.start_shell:
                    self.start_shell(cmd)
                elif os.name == 'nt':
                    subprocess.Popen(cmd, shell=True, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                     stderr=subprocess.DEVNULL, creationflags=getattr(subprocess, 'DETACHED_PROCESS', 0))
                else:
                    subprocess.run(['/bin/sh', '-c', cmd], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                   stderr=subprocess.DEVNULL, timeout=60, start_new_session=True)
            except (OSError, subprocess.SubprocessError) as exc:
                return 'starting the local pylon failed: %s' % exc
            self.started_here = True
            self.pool.clear()
            end = time.monotonic() + wait
            while time.monotonic() < end:
                if self.healthy():
                    return None
                time.sleep(1)
        return 'the local pylon did not answer within %.0f s after its start' % wait

    def _post_json(self, path, body, trace, timeout):
        """POST on a pooled keep-alive connection; one retry on a fresh connection when a pooled one was stale."""
        key = self.base()
        data = json.dumps(body).encode('utf-8')
        headers = self._headers(trace, 'application/json')
        for attempt in (0, 1):
            c, reused = self.pool.get(key, lambda: self._new_conn(timeout))
            try:
                c.timeout = timeout
                if c.sock is not None:
                    c.sock.settimeout(timeout)
                try:
                    c.request('POST', self._target()[3] + path, body=data, headers=headers)
                except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError) as exc:
                    if reused and attempt == 0:
                        raise
                    # a FRESH connection broke while SENDING: the local pylon never got the whole request, so it
                    # ran nothing - safe to retry once it answers again (daemons #31; a restart window)
                    raise SendFailed(str(exc) or exc.__class__.__name__) from exc
                r = c.getresponse()
                raw = r.read(MAX_REPLY + 1)
            except SendFailed:
                c.close()
                raise
            except (http.client.RemoteDisconnected, http.client.BadStatusLine, BrokenPipeError,
                    ConnectionResetError, ConnectionAbortedError):
                c.close()
                if reused and attempt == 0:
                    # the pylon closed an idle pooled connection: the OTHER idle ones are as old, so drop them all -
                    # the retry then is on a FRESH connection (it took the next stale one from the pool and failed
                    # with 'Broken pipe' too: seen on AppForge -> remote under load, 2026-12-15)
                    self.pool.clear()
                    continue
                raise
            except BaseException:
                c.close()
                raise
            self._ok_at = time.monotonic()
            if r.will_close or len(raw) > MAX_REPLY:
                c.close()
            else:
                self.pool.put(key, c)
            return r.status, raw, reused
        raise OSError('unreachable')              # pragma: no cover

    # ---- methods -------------------------------------------------------------------------------------------
    def status(self, args, ctx):
        health = 'unknown'
        try:
            health = 200 if self.healthy(5) else 'no answer'
        except ValueError as exc:
            health = str(exc)[:200]
        allow = self.allow()
        return {'ok': True, 'base': self.base(), 'token': bool(self.token()), 'health': health,
                'allow': None if allow is None else sorted(allow), 'deny': sorted(DENY_APPS)}

    def _timeout(self, args, default=120):
        try:
            return max(1, min(3600, int(args.get('timeout') or default)))
        except (TypeError, ValueError):
            return default

    def call(self, args, ctx, emit=None):
        t0 = time.monotonic()
        app, op = str(args.get('app') or ''), str(args.get('op') or '')
        trace = args.get('trace')
        if not APP_ID.match(app) or not OP.match(op):
            return {'ok': False, 'error': 'app (<group>/<name>) and op required', 'error_category': 'validation'}
        body = args.get('args') if isinstance(args.get('args'), dict) else {}
        no = self.caller_refused(ctx) or self.refused(app, op)
        if no and no.get('error_category') == 'forbidden' and app not in DENY_APPS and is_test_read(app, op, body):
            no = None                           # the e2e test file only (is_test_read), not file/vfs
        if no:
            self.audit('call', app, op, trace, False, None, _ms(t0), no['error_category'])
            return no
        if (app, op) == WRITE_TEST_OP:
            body = {'confirm': True}            # nothing from the caller reaches it
        if (app, op) == NOTIFY_OP:
            body = notify_body(body)
            if body is None:
                self.audit('call', app, op, trace, False, None, _ms(t0), 'validation')
                return {'ok': False, 'error': 'title or message required', 'error_category': 'validation'}
        down = self.ensure_up()
        if down:
            self.audit('call', app, op, trace, False, None, _ms(t0), 'unavailable')
            return {'ok': False, 'error': down, 'error_category': 'unavailable'}
        t1 = time.monotonic()
        path = '/v1/apps/%s/%s' % (app, op)
        try:
            try:
                status, raw, reused = self._post_json(path, body, trace, self._timeout(args))
            except ConnectionRefusedError:
                self._ok_at = 0.0                 # it went away since the last call: start it (if configured), retry
                down = self.ensure_up()
                if down:
                    raise OSError(down)
                status, raw, reused = self._post_json(path, body, trace, self._timeout(args))
            except SendFailed:
                # nothing ran (the request never arrived whole): wait for the local pylon to answer again, retry once
                self.pool.clear()
                self._ok_at = 0.0
                if not self.wait_healthy(SEND_RETRY_WAIT_S):
                    raise OSError('the local pylon did not answer within %.0f s (restarting?)' % SEND_RETRY_WAIT_S)
                status, raw, reused = self._post_json(path, body, trace, self._timeout(args))
            if status == 502 and _retry_safe(raw):
                # the gateway is up but its app worker is not (yet): it says the request never arrived - wait, retry once
                self.pool.clear()
                self._ok_at = 0.0
                if self.wait_healthy(SEND_RETRY_WAIT_S):
                    status, raw, reused = self._post_json(path, body, trace, self._timeout(args))
        except (OSError, http.client.HTTPException) as exc:
            self.audit('call', app, op, trace, False, None, _ms(t0), 'unavailable')
            return {'ok': False, 'error': 'local pylon: %s' % exc, 'error_category': 'unavailable'}
        if len(raw) > MAX_REPLY:
            self.audit('call', app, op, trace, False, status, _ms(t0), 'too_large')
            return {'ok': False, 'error': 'reply larger than %d MB' % (MAX_REPLY // 1048576),
                    'error_category': 'too_large'}
        timing = {'check_ms': int((t1 - t0) * 1000), 'local_ms': _ms(t1), 'total_ms': _ms(t0), 'reused': reused}
        self.audit('call', app, op, trace, status < 400, status, timing['total_ms'], in_bytes=len(json.dumps(body)))
        etag = None
        if args.get('if_none_match') is not None or args.get('want_etag'):
            import hashlib
            etag = hashlib.sha256(raw).hexdigest()[:32]
            if args.get('if_none_match') == etag and status == 200:
                # the caller holds exactly this reply (a re-list of an unchanged folder): no payload (#39)
                return {'ok': True, 'status': status, 'not_modified': True, 'etag': etag, 'timing': timing}
        if len(raw) > COMPRESS_ABOVE and args.get('compress') is not False:
            packed = pack(raw, emit)
            if packed is not None:
                timing['wire_bytes'], timing['raw_bytes'] = packed.pop('_wire'), len(raw)
                return dict(packed, ok=True, status=status, timing=timing)
            if emit is None and len(raw) > FRAME_SAFE:
                return {'ok': False, 'error': 'reply of %d MB does not fit one channel frame (the caller must stream '
                        'the call)' % (len(raw) // 1048576), 'error_category': 'too_large'}
        try:
            reply = jloads(raw or b'{}')
        except ValueError:
            reply = {'raw': raw[:2000].decode('utf-8', 'replace')}
        return dict({'ok': True, 'status': status, 'reply': reply, 'timing': timing}, **({'etag': etag} if etag else {}))

    def batch(self, args, ctx):
        calls = args.get('calls')
        if not isinstance(calls, list) or not calls or len(calls) > MAX_BATCH:
            return {'ok': False, 'error': 'calls: a list of 1-%d {app, op, args?}' % MAX_BATCH,
                    'error_category': 'validation'}
        trace, timeout = args.get('trace'), args.get('timeout')
        items = [dict(c, trace=c.get('trace') or trace, timeout=c.get('timeout') or timeout)
                 if isinstance(c, dict) else {} for c in calls]
        t0 = time.monotonic()
        with ThreadPoolExecutor(max_workers=min(8, len(items))) as ex:
            results = list(ex.map(lambda c: self.call(c, ctx), items))
        return {'ok': True, 'results': results, 'timing': {'total_ms': _ms(t0)}}

    def stream(self, args, ctx, emit=None):
        t0 = time.monotonic()
        path, trace = args.get('path'), args.get('trace')
        if not isinstance(path, str) or not PATH.match(path) or '..' in path:
            return {'ok': False, 'error': 'path must be /apps/<group>/<name>/... or /v1/apps/<group>/<name>/...',
                    'error_category': 'validation'}
        app = '/'.join(path.split('?')[0].split('/')[2:4] if path.startswith('/apps/') else path.split('/')[3:5])
        method = 'GET' if str(args.get('method') or '').upper() == 'GET' else 'POST'
        no = self.caller_refused(ctx) or self.refused(app)
        if no:
            self.audit('stream', app, path.split('?')[0], trace, False, None, _ms(t0), no['error_category'])
            return no
        body = args.get('body') if isinstance(args.get('body'), dict) else {}
        down = self.ensure_up()
        if down:
            self.audit('stream', app, path, trace, False, None, _ms(t0), 'unavailable')
            return {'ok': False, 'error': down, 'error_category': 'unavailable'}
        t1 = time.monotonic()
        out = {'ok': True, 'status': 0, 'events': 0, 'done': None}
        raw_body = json.dumps(body).encode('utf-8')
        sink = _Coalescer(emit) if emit is not None else None
        first = None
        c = self._new_conn(self._timeout(args, 1800))   # a stream owns its connection (never pooled)
        try:
            try:
                c.connect()
            except ConnectionRefusedError:
                self._ok_at = 0.0
                down = self.ensure_up()
                if down:
                    raise OSError(down)
                c.connect()
            c.request(method, self._target()[3] + path,
                      body=raw_body if method == 'POST' else None,
                      headers=self._headers(trace, 'text/event-stream'))
            r = c.getresponse()
            self._ok_at = time.monotonic()
            out['status'] = r.status
            if r.status != 200:
                raw = r.read(64 * 1024)
                try:
                    j = json.loads(raw.decode('utf-8') or '{}')
                    out['error'] = j.get('error') or j.get('_error') or 'HTTP %s' % r.status
                except ValueError:
                    out['error'] = 'HTTP %s: %s' % (r.status, raw[:200].decode('utf-8', 'replace'))
                return out
            event, data, size = 'message', [], 0
            while True:
                line = r.readline()
                if not line:
                    break
                size += len(line)
                if size > MAX_EVENT:
                    out['error'] = 'an event larger than %d MB' % (MAX_EVENT // 1048576)
                    break
                s = line.decode('utf-8', 'replace').rstrip('\r\n')
                if s.startswith(':'):
                    continue
                if s.startswith('event:'):
                    event = s[6:].strip() or 'message'
                    continue
                if s.startswith('data:'):
                    data.append(s[5:].lstrip(' '))
                    continue
                if s == '' and data:
                    raw = '\n'.join(data)
                    try:
                        payload = json.loads(raw)
                    except ValueError:
                        payload = {'text': raw}
                    out['events'] += 1
                    if first is None:
                        first = _ms(t1)
                    if sink is not None:
                        sink.put(event, payload)
                    if event == 'done':
                        out['done'] = payload if isinstance(payload, dict) else {'content': str(payload)}
                        break
                    if event == 'error':
                        out['error'] = (payload.get('error') if isinstance(payload, dict) else None) or str(payload)[:300]
                        break
                    event, data, size = 'message', [], 0
        except (OSError, http.client.HTTPException) as exc:
            out['error'] = 'local pylon: %s' % exc
        finally:
            if sink is not None:
                sink.close()
            c.close()
            out['timing'] = {'check_ms': int((t1 - t0) * 1000), 'first_event_ms': first, 'total_ms': _ms(t0),
                             'frames': sink.frames if sink is not None else 0}
            self.audit('stream', app, path.split('?')[0], trace, out.get('ok') and not out.get('error'), out['status'],
                       out['timing']['total_ms'], in_bytes=len(raw_body))
        return out

    def methods(self):
        return {'status': self.status, 'call': self.call, 'batch': self.batch, 'stream': self.stream}

    # ---- on-demand wake helpers ----------------------------------------------------------------------------
    def warm(self, ops=None):
        """Right after the daemon registers (a wake): touch the local pylon's slow first-use paths in the background
        so the first relayed turn does not pay them - PYLON_APP_WARM (comma list of <app>.<op>, default
        ai/llm_server.backends: loads the lazy app and its backends' status - ws-kiro / kiro readiness). Best-effort; -> [(app.op, ok, ms)]."""
        raw = os.environ.get('PYLON_APP_WARM')
        items = ops if ops is not None else [x.strip() for x in (raw if raw is not None else 'ai/llm_server.backends')
                                             .split(',') if x.strip()]
        out = []
        for item in items:
            app, _, op = item.rpartition('.')
            t0 = time.monotonic()
            try:
                r = self.call({'app': app, 'op': op, 'args': {}, 'timeout': 120, 'trace': 'pylon-app-warm'}, {})
                ok = bool(r.get('ok')) and int(r.get('status') or 0) < 400
            except Exception:  # noqa: BLE001
                ok = False
            out.append((item, ok, _ms(t0)))
        return out

    def stop_started(self):
        """On sleep: stop the local pylon when THIS daemon started it (ensure_up) and PYLON_APP_STOP_ON_SLEEP is set
        (its command, e.g. <install_dir>/stop.sh). The next request starts it again (PYLON_APP_START). -> bool."""
        cmd = (os.environ.get('PYLON_APP_STOP_ON_SLEEP') or '').strip()
        if not cmd or not self.started_here:
            return False
        try:
            subprocess.run(cmd, shell=True, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                           stderr=subprocess.DEVNULL, timeout=60)
        except (OSError, subprocess.SubprocessError):
            return False
        self.started_here = False
        self.pool.clear()
        self._ok_at = 0.0
        return True


# replies above this go zlib-compressed (JSON and base64 bytes shrink well). Was 64 KB; REMOTE_BACKEND_TODO #33 measured
# pptx_diagrams replies of 30 KB: a run view 4.8x smaller (31 -> 6.5 KB) in 0.9 ms, a run list 9.7x in 0.55 ms - a
# fraction of one channel round trip. PYLON_APP_COMPRESS_ABOVE overrides.
try:
    COMPRESS_ABOVE = int(os.environ.get('PYLON_APP_COMPRESS_ABOVE') or 8 * 1024)
except ValueError:
    COMPRESS_ABOVE = 8 * 1024
CHUNK = 1024 * 1024                 # a packed reply above this goes as `chunk` stream frames (frame limit 4-16 MiB)
FRAME_SAFE = 3 * 1024 * 1024        # what one result frame may carry without streaming
# a packed reply goes as BINARY chunk frames when the channel takes them and it is at least this big (APPFORGE_
# MULTIUSER_NEXT3 #1: it was only above CHUNK; below, a base64 string inside a JSON text frame that the gateway and the
# framework each parsed and the framework decoded again). PYLON_APP_BINARY_ABOVE overrides (an A/B: 1048577)
try:
    BINARY_ABOVE = int(os.environ.get('PYLON_APP_BINARY_ABOVE') or 0)
except ValueError:
    BINARY_ABOVE = 0


def binary_frame(rid, i, payload):
    """b'PYB1' + len(id) + id + 4-byte index + payload: a binary chunk of reply ``rid`` (the gateway passes only this)."""
    rb = str(rid).encode('ascii', 'replace')[:200]
    return b'PYB1' + bytes([len(rb)]) + rb + int(i).to_bytes(4, 'big') + payload


def pack(raw, emit=None):
    """A big JSON reply for the channel -> {reply_z: <b64 zlib>} (one frame), {reply_bin: n, encoding} after n BINARY
    chunk frames (``emit.bytes``, when the framework takes them), {reply_chunks: n, encoding} after n `chunk` frames
    through ``emit`` (a reply larger than one frame), or None (not worth it / cannot stream).
    The framework side (providers/pylon transport.unpack) restores the reply."""
    import base64
    import zlib
    z = zlib.compress(raw, 6)
    send_bytes = getattr(emit, 'bytes', None) if emit is not None else None
    if callable(send_bytes) and len(z) > BINARY_ABOVE:
        # the channel takes BINARY chunk frames (the framework said binary_frames): no base64 at all - a file's
        # base64 inside the JSON reply compresses back to about its own size (APPFORGE_BACKENDS_TODO #38)
        enc, body = ('zlib', z) if len(z) < 0.9 * len(raw) else ('raw', raw)
        n = 0
        for i in range(0, len(body), CHUNK):
            send_bytes(n, body[i:i + CHUNK])
            n += 1
        return {'reply_bin': n, 'encoding': enc, '_wire': len(body)}
    enc, body = ('zlib+b64', z) if len(z) < 0.9 * len(raw) else ('b64', raw)
    b64 = base64.b64encode(body).decode('ascii')
    if len(b64) <= CHUNK and enc == 'zlib+b64':
        return {'reply_z': b64, '_wire': len(b64)}
    if emit is None:
        return {'reply_z': b64, '_wire': len(b64)} if enc == 'zlib+b64' and len(b64) <= FRAME_SAFE else None
    n = 0
    for i in range(0, len(b64), CHUNK):
        emit('chunk', {'i': n, 'data': b64[i:i + CHUNK]})
        n += 1
    return {'reply_chunks': n, 'encoding': enc, '_wire': len(b64)}


class _Coalescer:
    """Forward SSE events to ``emit`` in order; merge consecutive text-only ``delta`` events for up to ~30 ms or 2 KB
    so a token-by-token answer crosses the channel in fewer frames. The first delta goes out at once (no added
    first-delta latency); a background flush bounds the wait of a buffered tail."""

    def __init__(self, emit, window=COALESCE_S, limit=COALESCE_BYTES):
        self.emit, self.window, self.limit = emit, window, limit
        self.buf, self.since, self.frames, self.sent_first = [], 0.0, 0, False
        self.lock = threading.Condition()
        self.closed = False
        self.flusher = threading.Thread(target=self._loop, daemon=True)
        self.flusher.start()

    def _flush(self):
        if self.buf:
            text, self.buf = ''.join(self.buf), []
            self.frames += 1
            self.emit('delta', {'text': text})

    def put(self, event, payload):
        with self.lock:
            text_only = (event == 'delta' and isinstance(payload, dict) and set(payload) == {'text'}
                         and isinstance(payload['text'], str))
            if not text_only:
                self._flush()
                self.frames += 1
                self.emit(event, payload)
                return
            if not self.sent_first:
                self.sent_first = True
                self.frames += 1
                self.emit(event, payload)
                return
            if not self.buf:
                self.since = time.monotonic()
                self.lock.notify()
            self.buf.append(payload['text'])
            if sum(len(x) for x in self.buf) >= self.limit:
                self._flush()

    def _loop(self):
        with self.lock:
            while not self.closed:
                if not self.buf:
                    self.lock.wait(0.5)
                    continue
                left = self.since + self.window - time.monotonic()
                if left > 0:
                    self.lock.wait(left)
                    continue
                self._flush()

    def close(self):
        with self.lock:
            self._flush()
            self.closed = True
            self.lock.notify()
        self.flusher.join(1)


def secure_write(path, text):
    """Write an owner-only (0600 on POSIX) file atomically - used for tokens the daemon creates."""
    import atomic_io                             # retry on a held target, unique temp (APPFORGE_MULTIUSER_NEXT #26)
    atomic_io.write_text(path, text, private=True)
