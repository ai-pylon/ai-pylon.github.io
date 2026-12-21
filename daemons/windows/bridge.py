"""bridge.py - a SECOND outbound /agent channel from this PC to a remote framework (AppForge), next to the local one.

It offers ONLY the daemon's BRIDGE_ONLY capabilities (cap:pylon.app: this PC's own pylon), so AppForge reaches this
PC as a backend (a pylon host with transport agent) while the PC accepts nothing inbound. Its identity is its own
enrolled device token (an endpoint id managed-win-<pc>), separate from the local connection's.

State lives in the daemon's data folder (<data>/framework/daemons):
    bridge.json          {"framework_url": "wss://.../agent", "endpoint_id": "managed-win-<pc>", "enabled": false}
    .bridge-agent-token  pylon-device-v1-<64 hex> (owner-only; only its SHA-256 is enrolled on AppForge)

Local-triggered and OFF by default: ``enabled`` is the "Share this PC with AppForge" switch (tray, or
providers/pylon.share_set); the loop notices a change within ~2 s, connects / disconnects, and keeps
reconnecting while on. ``status.json`` beside it reports the live state for the tray and the server op.
"""
from __future__ import annotations

import asyncio
import json
import os
import re
import secrets
import socket
import sys
import time
from pathlib import Path

_DAEMONS = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if _DAEMONS not in sys.path:
    sys.path.append(_DAEMONS)
import serve_mode  # noqa: E402

TOKEN = re.compile(r'^pylon-device-v1-[0-9a-f]{64}$')
ENDPOINT = re.compile(r'^managed-win-[a-z0-9][a-z0-9-]{0,47}$')
WATCH_S = 2.0


def config_path():
    return serve_mode._daemon_state_path('bridge.json')


def token_path():
    return serve_mode._daemon_state_path('.bridge-agent-token')


TOKEN_PURPOSE = 'bridge-device-token'


def read_token():
    """The device token ('' when none). On Windows the file is DPAPI-sealed for this user (APPFORGE_MULTIUSER_NEXT #6);
    a legacy plaintext file is sealed on first read."""
    import secret_file
    try:
        return secret_file.read(token_path(), TOKEN_PURPOSE)
    except (OSError, ValueError):
        return ''


def write_token(tok):
    import secret_file
    secret_file.write(token_path(), tok, TOKEN_PURPOSE)


def status_path():
    return serve_mode._daemon_state_path('bridge-status.json')


def apps_path():
    """The apps this PC offers to the frontend, chosen by its owner (APPFORGE_MULTIUSER_NEXT #21) - the file
    cap:pylon.app reads (pylon_app_core.PylonApp.allow_path: next to the local token - which may still live in the
    legacy host-config/daemons folder, so this follows the token, not the canonical folder)."""
    return serve_mode.local_api_token_path().with_name('pylon-app-allow.json')


APP_ITEM = re.compile(r'^(\*|[a-z0-9_]+/(\*|[a-z0-9_]+))$')


def save_apps(apps):
    """``apps``: a list of <group>/<name> | <group>/* ('*' = every non-denied app), or None = back to the default.
    The bridge notices the change within WATCH_S and registers again, so the frontend shows it in seconds."""
    p = apps_path()
    if apps is None:
        try:
            p.unlink()
        except FileNotFoundError:
            pass
        return None
    bad = [a for a in apps if not isinstance(a, str) or not APP_ITEM.match(a)]
    if bad:
        raise ValueError('not an app id: %s' % ', '.join(map(str, bad)))
    _write(p, {'apps': sorted(set(apps))})
    return sorted(set(apps))


def _apps_sig():
    try:
        return apps_path().read_text(encoding='utf-8')
    except OSError:
        return None


def default_endpoint():
    host = re.sub(r'[^a-z0-9-]+', '-', socket.gethostname().lower()).strip('-')[:40] or 'pc'
    return 'managed-win-' + host


def load_config():
    # Windows: a reader that meets the writer's os.replace gets PermissionError for a moment - read again instead of
    # seeing 'no config' (which switched the bridge off and on: a needless reconnect)
    for i in range(5):
        try:
            cfg = json.loads(config_path().read_text(encoding='utf-8'))
            return cfg if isinstance(cfg, dict) else {}
        except FileNotFoundError:
            return {}
        except (OSError, ValueError):
            if i == 4:
                return {}
            time.sleep(0.02)
    return {}


def _write(path, obj):
    import atomic_io                          # unique temp + replace with retry (#26 of APPFORGE_MULTIUSER_NEXT)
    atomic_io.write_text(path, json.dumps(obj, indent=2) + '\n')


def save_config(**changes):
    cfg = load_config()
    cfg.update({k: v for k, v in changes.items() if v is not None})
    _write(config_path(), cfg)
    return cfg


_TARGET_URL = re.compile(r'^wss://[A-Za-z0-9.-]+(?::[0-9]{1,5})?(?:/[A-Za-z0-9._~-]+)*/agent$')
_NAMES = {'ai-pylon.duckdns.org': 'AI Pylon (public)'}


def target_name(url):
    """A readable name for a frontend url: AppForge (internal) / AI Pylon (public) / the host."""
    host = (url.split('://', 1)[-1].split('/', 1)[0] or url).lower()
    if host in _NAMES:
        return _NAMES[host]
    return 'AppForge (internal)' if 'application-forge' in host else host


def targets(cfg=None):
    """The frontends this PC can share with, for the tray 'Share target' submenu: bridge.json "targets"
    [{name, framework_url, endpoint_id?}] (configure more with ``bridge.py target add``), else the two presets - the
    configured framework_url (AppForge on the internal network) and the public ai-pylon.duckdns.org. The currently
    configured framework_url is always listed, so the menu can never hide where the bridge points now."""
    cfg = load_config() if cfg is None else cfg
    out, seen = [], set()

    def add(name, url, endpoint=None):
        if not isinstance(url, str) or not _TARGET_URL.match(url) or url in seen:
            return
        seen.add(url)
        t = {'name': str(name or target_name(url))[:60], 'framework_url': url}
        if isinstance(endpoint, str) and ENDPOINT.match(endpoint):
            t['endpoint_id'] = endpoint
        out.append(t)
    raw = cfg.get('targets')
    for t in (raw if isinstance(raw, list) else []):
        if isinstance(t, dict):
            add(t.get('name'), t.get('framework_url'), t.get('endpoint_id'))
    cur = cfg.get('framework_url')
    if not out:
        add(None, cur)
        add(None, serve_mode.DEFAULT_CENTRAL_WS_URL)
    elif cur not in seen:
        add(None, cur)
    return out


def save_targets(items):
    """Replace the configured target list (``[]`` / None = back to the presets). Validated; returns the list."""
    items = items or []
    clean = []
    for t in items:
        url = t.get('framework_url') if isinstance(t, dict) else None
        if not isinstance(url, str) or not _TARGET_URL.match(url):
            raise ValueError('target framework_url must be wss://<host>/.../agent: %r' % (url,))
        ep = t.get('endpoint_id')
        if ep is not None and not ENDPOINT.match(str(ep)):
            raise ValueError('target endpoint_id must be managed-win-<name>: %r' % (ep,))
        e = {'name': str(t.get('name') or target_name(url))[:60], 'framework_url': url}
        if ep:
            e['endpoint_id'] = ep
        clean.append(e)
    cfg = load_config()
    if clean:
        cfg['targets'] = clean
    else:
        cfg.pop('targets', None)
    _write(config_path(), cfg)
    return clean


def ensure_token():
    """-> (token, created). A new random device token when none exists (owner-only file)."""
    tok = read_token()
    if TOKEN.match(tok):
        return tok, False
    tok = 'pylon-device-v1-' + secrets.token_hex(32)
    write_token(tok)
    return tok, True


def fingerprint():
    import hashlib
    tok = read_token()
    return hashlib.sha256(tok.encode('utf-8')).hexdigest() if TOKEN.match(tok) else None


def enroll(frontend, code, name=None, opener=None):
    """Self-service enrollment on a SHARED frontend (APPFORGE_MULTIUSER #3 #5): claim the one-time ``code`` the user
    got on the frontend's devices page with THIS PC's device token digest (the token never leaves the PC). The
    frontend names the device managed-win-<user>-<name> and grants only cap:pylon.app; the answer's agent url,
    endpoint id and owner are stored and the bridge is switched on."""
    import urllib.request
    base = str(frontend or '').strip().rstrip('/')
    if not base.startswith(('https://', 'http://')):
        raise ValueError('frontend: the https://<host>/<root> address of the shared frontend')
    if base.startswith('http://') and not re.match(r'^http://(127\.0\.0\.1|localhost)(:\d+)?(/|$)', base):
        raise ValueError('a remote frontend must be https')
    # a FRESH device credential on every enrollment (#20: enrolling again rotates it); it replaces the stored token
    # only once the frontend accepted its digest, so a refused enrollment keeps the working one
    import hashlib
    new_tok = 'pylon-device-v1-' + secrets.token_hex(32)
    name = name or socket.gethostname()
    body = json.dumps({'code': str(code or '').strip(), 'platform': 'windows', 'name': name,
                       'digest': hashlib.sha256(new_tok.encode('utf-8')).hexdigest()}).encode('utf-8')
    req = urllib.request.Request(base + '/_pylon/devices/claim', data=body, method='POST',
                                 headers={'Content-Type': 'application/json'})
    try:
        with (opener or urllib.request.urlopen)(req, timeout=30) as resp:
            r = json.loads(resp.read().decode('utf-8'))
    except urllib.error.HTTPError as exc:
        try:
            r = json.loads(exc.read().decode('utf-8'))
        except ValueError:
            r = {'ok': False, 'error': 'HTTP %d' % exc.code}
    if not r.get('ok'):
        return {'ok': False, 'error': r.get('error') or 'enrollment refused'}
    if not ENDPOINT.match(str(r.get('endpoint') or '')) or not str(r.get('agent') or '').startswith(('wss://', 'ws://')):
        return {'ok': False, 'error': 'unexpected enrollment answer'}
    write_token(new_tok)
    cfg = save_config(framework_url=serve_mode.normalize_framework_url(r['agent']), endpoint_id=r['endpoint'],
                      owner=r.get('owner'), frontend=base, enabled=True)
    return {'ok': True, 'config': cfg, 'endpoint': r['endpoint'], 'owner': r.get('owner'),
            'capabilities': r.get('capabilities')}


RTT_EVERY_S = 3600
_RTT = {'at': 0.0, 'best': None, 'rtt_ms': {}}


def measure_rtt(agent_url, tries=3, opener=None):
    """Median round trip (ms) of GET <frontend>/health for a wss://.../agent url, or None."""
    import urllib.request
    base = 'https://' + agent_url.split('://', 1)[1][:-len('/agent')]
    out = []
    for _ in range(tries):
        t = time.perf_counter()
        try:
            with (opener or urllib.request.urlopen)(base + '/health', timeout=10) as r:
                r.read(256)
            out.append((time.perf_counter() - t) * 1000)
        except Exception:  # noqa: BLE001
            pass
    return round(sorted(out)[len(out) // 2]) if out else None


def nearest(cfg, state=None, opener=None, now=None):
    """With several frontends (bridge.json "frontends": [wss://.../agent, ...], APPFORGE_MULTIUSER #35): the one with
    the lowest measured round trip, re-measured hourly; the per-region RTT goes into the status. None = one frontend."""
    urls = [u for u in (cfg.get('frontends') or []) if isinstance(u, str) and u.startswith('wss://') and u.endswith('/agent')]
    if len(urls) < 2:
        return None
    now = time.time() if now is None else now
    if _RTT['best'] in urls and now - _RTT['at'] < RTT_EVERY_S:
        return _RTT['best']
    rtt = {u: measure_rtt(u, opener=opener) for u in urls}
    ok = {u: v for u, v in rtt.items() if v is not None}
    _RTT.update(at=now, rtt_ms=rtt, best=min(ok, key=ok.get) if ok else urls[0])
    if isinstance(state, dict):
        state['rtt_ms'] = rtt
    return _RTT['best']


def read_status():
    try:
        return json.loads(status_path().read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return {}


class Bridge:
    """The bridge loop. ``serve(ws, cfg)`` is the agent's channel handler for the bridge capabilities."""

    def __init__(self, serve, connect=None, on_change=None, log=print):
        self.serve, self.connect, self.on_change, self.log = serve, connect, on_change, log
        self.state = {'enabled': False, 'connected': False, 'endpoint': None, 'framework_url': None,
                      'since': None, 'last_error': '', 'calls': 0, 'last_call_at': None}
        self._ws = None
        self._noted = 0.0
        self._tsig = None

    def _publish(self, **kw):
        changed = any(self.state.get(k) != v for k, v in kw.items())
        self.state.update(kw)
        if not changed:
            return
        try:
            _write(status_path(), dict(self.state, at=time.time()))
        except OSError:
            pass
        if self.on_change is not None:
            try:
                self.on_change(dict(self.state))
            except Exception:  # noqa: BLE001
                pass

    def note_call(self):
        self.state['calls'] += 1
        self.state['last_call_at'] = now = time.time()
        if now - self._noted > 10:                     # throttled: the status file is for people, not a log
            self._noted = now
            try:
                _write(status_path(), dict(self.state, at=now))
            except OSError:
                pass

    def _target(self):
        cfg = load_config()
        url = nearest(cfg, self.state) or str(cfg.get('framework_url') or '').strip()
        endpoint = str(cfg.get('endpoint_id') or '').strip()
        enabled = cfg.get('enabled') is True
        if not enabled:
            return None, 'off'
        if not url.startswith('wss://') or not url.endswith('/agent'):
            return None, 'bridge.json framework_url must be wss://.../agent'
        if not ENDPOINT.match(endpoint):
            return None, 'bridge.json endpoint_id must be managed-win-<name>'
        tok = read_token()
        if not TOKEN.match(tok):
            return None, 'no device token (.bridge-agent-token)'
        # the owner's app choice is part of the target: a change re-registers with the new list (#21 of NEXT)
        return {'url': url, 'endpoint': endpoint, 'headers': serve_mode.auth_headers(tok),
                'key': (url, endpoint, tok, _apps_sig())}, ''

    def _targets_changed(self):
        """The 'Share target' list is edited outside this loop (the Sharing section of providers/pylon, bridge.py target): tell
        the tray to rebuild its menu when it changed."""
        try:
            sig = json.dumps(load_config().get('targets'), sort_keys=True)
        except (TypeError, ValueError):
            return
        old, self._tsig = self._tsig, sig
        if old is not None and old != sig and self.on_change is not None:
            try:
                self.on_change(dict(self.state))
            except Exception:  # noqa: BLE001
                pass

    async def _watch(self, key, stop):
        """Close the channel when the switch goes off or the target changes."""
        while not stop.is_set():
            await asyncio.sleep(WATCH_S)
            self._targets_changed()
            t, _ = self._target()
            if t is None or t['key'] != key:
                ws = self._ws
                if ws is not None:
                    await ws.close()
                return

    async def run(self):
        import websockets
        connect = self.connect or websockets.connect
        backoff = 1.0
        while True:
            t, why = self._target()
            self._targets_changed()
            if t is None:
                self._publish(enabled=why != 'off' and load_config().get('enabled') is True, connected=False,
                              last_error='' if why == 'off' else why, since=None)
                await asyncio.sleep(WATCH_S)
                backoff = 1.0
                continue
            self._publish(enabled=True, endpoint=t['endpoint'], framework_url=t['url'])
            started = time.monotonic()
            stop = asyncio.Event()
            try:
                # pings every 10 s (5 s timeout): a dead network is noticed here in ~15 s, then reconnect
                async with serve_mode.ws_connect(connect, t['url'], t['headers'], max_size=16 * 1024 * 1024,
                                                 open_timeout=15, ping_interval=10, ping_timeout=5) as ws:
                    self._ws = ws
                    watch = asyncio.create_task(self._watch(t['key'], stop))
                    try:
                        self._publish(connected=True, since=time.time(), last_error='')
                        await self.serve(ws, {'endpoint_id': t['endpoint']})
                    finally:
                        stop.set()
                        watch.cancel()
                        await asyncio.gather(watch, return_exceptions=True)
                self._publish(connected=False, since=None)
                self.log('[bridge] channel to %s closed' % t['url'])
            except asyncio.CancelledError:
                self._publish(connected=False, since=None)
                raise
            except Exception as exc:  # noqa: BLE001
                self._publish(connected=False, since=None, last_error='%s: %s' % (type(exc).__name__, str(exc)[:200]))
                self.log('[bridge] connect to %s failed: %s' % (t['url'], exc))
            finally:
                self._ws = None
            backoff = 1.0 if time.monotonic() - started > 15 else min(backoff * 2, 30.0)
            end = time.monotonic() + backoff
            while time.monotonic() < end:              # an "off" during the backoff is honoured at once
                await asyncio.sleep(min(WATCH_S, max(0.05, end - time.monotonic())))
                if load_config().get('enabled') is not True:
                    break


def main():
    """CLI: py -3 bridge.py init <wss url> [endpoint] | enroll <https frontend> <code> [name] | on | off | status
    (init prints the token's fingerprint for an admin to enroll; enroll self-enrolls with a code from the frontend)."""
    a = sys.argv[1:]
    if a[:1] == ['enroll'] and len(a) >= 3:
        try:
            r = enroll(a[1], a[2], a[3] if len(a) > 3 else None)
        except (ValueError, OSError) as exc:
            r = {'ok': False, 'error': str(exc)}
        print(json.dumps(r))
        sys.exit(0 if r.get('ok') else 1)
    if a[:1] == ['init'] and len(a) >= 2:
        _, created = ensure_token()
        cfg = save_config(framework_url=serve_mode.normalize_framework_url(a[1]),
                          endpoint_id=a[2] if len(a) > 2 else (load_config().get('endpoint_id') or default_endpoint()),
                          enabled=load_config().get('enabled') is True)
        print(json.dumps({'ok': True, 'config': cfg, 'token_created': created, 'fingerprint': fingerprint()}))
    elif a[:1] == ['apps']:
        # bridge.py apps                 -> the current choice
        # bridge.py apps ai/llm_server,office/*   -> offer only these;  apps '*' -> all;  apps default -> the default
        if len(a) > 1:
            try:
                save_apps(None if a[1] == 'default' else [x.strip() for x in a[1].split(',') if x.strip()])
            except ValueError as exc:
                print(json.dumps({'ok': False, 'error': str(exc)}))
                sys.exit(1)
        sig = _apps_sig()
        print(json.dumps({'ok': True, 'apps': json.loads(sig).get('apps') if sig else 'default'}))
    elif a[:1] == ['target']:
        # bridge.py target                         -> the targets in the tray 'Share target' submenu
        # bridge.py target add <name> <wss url> [endpoint]   |   target rm <name|url>   |   target reset (= presets)
        cur = [t for t in load_config().get('targets') or [] if isinstance(t, dict)] or targets()
        try:
            if a[1:2] == ['add'] and len(a) >= 4:
                url = serve_mode.normalize_framework_url(a[3])
                cur = [t for t in cur if t.get('framework_url') != url] + [
                    {'name': a[2], 'framework_url': url, **({'endpoint_id': a[4]} if len(a) > 4 else {})}]
                save_targets(cur)
            elif a[1:2] == ['rm'] and len(a) >= 3:
                save_targets([t for t in cur if a[2] not in (t.get('name'), t.get('framework_url'))])
            elif a[1:2] == ['reset']:
                save_targets(None)
        except ValueError as exc:
            print(json.dumps({'ok': False, 'error': str(exc)}))
            sys.exit(1)
        print(json.dumps({'ok': True, 'targets': targets()}))
    elif a[:1] in (['on'], ['off']):
        print(json.dumps({'ok': True, 'config': save_config(enabled=a[0] == 'on')}))
    else:
        print(json.dumps({'ok': True, 'config': load_config(), 'fingerprint': fingerprint(), 'status': read_status()}))


if __name__ == '__main__':
    main()
