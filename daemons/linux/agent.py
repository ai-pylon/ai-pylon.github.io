"""Linux endpoint for the existing JSON/WebSocket protocol (docs/PROTOCOL.md)."""
from __future__ import annotations

import asyncio
import getpass
import importlib
import inspect
import json
import logging
import os
import pkgutil
import random
import signal
import socket
import sys
import time
from pathlib import Path

sys.path.append(str(Path(__file__).resolve().parent.parent))
from logging_bridge import Relay
import serve_mode  # pylon-server: passive runner or bootstrap of a local server
import status_http  # lightweight loopback daemon status dashboard
import cap_rediscover  # rediscover caps/ modules without a restart
try:  # result frames encoded with orjson when installed (APPFORGE_MULTIUSER_NEXT3 #43)
    from pylon_app_core import jdumps as _jdumps
except Exception:  # noqa: BLE001
    _jdumps = json.dumps

LOG = logging.getLogger('pylon-linux')
_STARTED = time.monotonic()
_WARMED = {'done': False}


def _warm(module):
    try:
        for item, ok, ms in module.warm() or []:
            LOG.info('warm %s: %s (%d ms)', item, 'ok' if ok else 'failed', ms)
    except Exception as exc:  # noqa: BLE001 - an optimisation only
        LOG.info('warm skipped: %s', exc)
_ACTIVITY = {'last': time.monotonic()}       # the last forwarded invoke / wake (idle exit: PYLON2_IDLE_EXIT_S)


def mark_active():
    _ACTIVITY['last'] = time.monotonic()


async def idle_watch(stop, idle_s, wake_file=None, every=15):
    """On-demand mode: exit (set ``stop``) after ``idle_s`` seconds without an invoke. A wake while running touches
    ``wake_file``; its newer mtime counts as activity, so a wake extends the window instead of starting a second daemon."""
    seen = None
    while not stop.is_set():
        if wake_file:
            try:
                m = os.stat(wake_file).st_mtime
                if seen is not None and m > seen:
                    mark_active()
                seen = m
            except OSError:
                pass
        if time.monotonic() - _ACTIVITY['last'] > idle_s:
            LOG.info('Idle for %ss: going to sleep (the next wake starts it again)', idle_s)
            stop.set()
            return
        await asyncio.sleep(every)


LOADED_MTIME = {}           # caps module name -> file mtime when loaded (cap_rediscover)
SKIPPED = {}                # caps module name -> why it was not loaded (an optional dependency this host lacks)
REREGISTER = {'fn': None}   # set by main(): reconnect soon so the server gets the fresh capability list


def discover():
    """The capability modules under caps/. PYLON2_LINUX_CAPS (comma-separated module names, e.g. "pylon_app") limits
    them: a host that only offers its own pylon (cap:pylon.app) loads nothing else - no terminal, no browser."""
    import caps
    only = {x.strip() for x in (os.environ.get('PYLON2_LINUX_CAPS') or '').split(',') if x.strip()}
    found = {}
    for info in pkgutil.iter_modules(caps.__path__):
        if info.name.startswith('_') or (only and info.name not in only):
            continue
        try:
            module = importlib.import_module('caps.' + info.name)
        except Exception as exc:  # noqa: BLE001 - one cap whose dependencies this host lacks must not stop the daemon
            LOG.warning('capability module caps.%s not loaded (%s: %s)', info.name, type(exc).__name__, exc)
            SKIPPED[info.name] = '%s: %s' % (type(exc).__name__, exc)
            continue
        found[module.CAPABILITY] = module
        LOADED_MTIME[module.__name__] = cap_rediscover.mtime(module)
    return found


def rediscover(providers, force=False):
    """Import new caps/ modules, reload changed ones, drop removed ones (in place), then reconnect to re-register.
    In-flight invocations on this connection are interrupted by the reconnect; detached work is not."""
    found = cap_rediscover.scan('caps', dict(LOADED_MTIME))
    added, reloaded, removed, errors = [], [], [], list(found['errors'])
    for module in found['new']:
        providers[module.CAPABILITY] = module
        LOADED_MTIME[module.__name__] = cap_rediscover.mtime(module)
        added.append(module.CAPABILITY)
    for name in found['changed']:
        cap_rediscover.unload(name)
        try:
            module = importlib.reload(sys.modules[name])
        except Exception as exc:  # noqa: BLE001
            errors.append({'module': name, 'error': '%s: %s' % (type(exc).__name__, exc)})
            continue
        for cap, old in list(providers.items()):
            if getattr(old, '__name__', None) == name:
                providers.pop(cap, None)
        if cap_rediscover.is_capability(module):
            providers[module.CAPABILITY] = module
            reloaded.append(module.CAPABILITY)
        LOADED_MTIME[name] = cap_rediscover.mtime(module)
    for name in found['removed']:
        cap_rediscover.unload(name)
        LOADED_MTIME.pop(name, None)
        for cap, old in list(providers.items()):
            if getattr(old, '__name__', None) == name:
                providers.pop(cap, None)
                removed.append(cap)
    reregister = 'unchanged'
    if (added or reloaded or removed or force) and REREGISTER['fn'] is not None:
        REREGISTER['fn']()
        reregister = 'scheduled'
    LOG.info('rediscover: added=%s reloaded=%s removed=%s errors=%d -> %s', added, reloaded, removed, len(errors), reregister)
    return {'ok': True, 'added': added, 'reloaded': reloaded, 'removed': removed, 'errors': errors,
            'reregister': reregister, 'capabilities': sorted(providers)}


def registration(endpoint, providers):
    meta = {'version': '1', 'user': getpass.getuser(), 'hostname': socket.gethostname()}
    # PYLON2_ENDPOINT_SCOPE=personal declares a RESERVED endpoint: the framework never picks it implicitly for a cap
    # call (only with an explicit hint), whatever its id is - a renamed VM stays reserved (framework/registry._reserved).
    scope = (os.environ.get('PYLON2_ENDPOINT_SCOPE') or '').strip()
    if scope:
        meta['scope'] = scope
        if scope != 'shared':
            meta['reserved'] = True
    return {'type': 'register', 'endpoint': endpoint, 'platform': 'linux',
            'capabilities': [{'name': name, 'variant': 'linux', 'attrs': {'linux': True}}
                             for name in providers] + [{'name': 'cap:_daemon', 'attrs': {'introspection': True}}],
            'meta': meta}


def _takes_emit(fn):
    """A capability method that streams takes a third parameter: fn(args, ctx, emit)."""
    try:
        return len(inspect.signature(fn).parameters) >= 3
    except (TypeError, ValueError):
        return False


async def dispatch(message, providers, endpoint, emit=None):
    """Answer one invoke. ``emit(event, data)`` (thread-safe) is handed to a method that takes it when the framework
    asked for a stream (``stream: true``): it sends `stream` frames for this id before the single `result`."""
    response = {'type': 'result', 'id': message.get('id')}
    if isinstance(message.get('attest'), str):
        # the shared frontend's gateway vouched for this caller (APPFORGE_MULTIUSER #11): cap:pylon.app verifies it
        # on a self-enrolled host (APPFORGE_MULTIUSER_NEXT #18) - as the Windows agent does
        message = dict(message, ctx=dict(message.get('ctx') or {}, _attest=message['attest'], _rid=message.get('id')))
    try:
        cap, method = message.get('cap'), message.get('method')
        if cap == 'cap:_daemon' and method == 'rediscover':
            result = rediscover(providers, force=bool((message.get('args') or {}).get('force')))
        elif cap == 'cap:_daemon' and method in ('versions', 'list_caps'):
            result = {'ok': True, 'endpoint': endpoint, 'pid': os.getpid(),
                      'caps': {name: {'methods': sorted(module.METHODS),
                                      'mtime': Path(module.__file__).stat().st_mtime}
                               for name, module in providers.items()}}
        else:
            provider = providers.get(cap)
            if provider is None or method not in provider.METHODS:
                raise ValueError('Capability or method not provided on this Linux endpoint')
            fn = provider.METHODS[method]
            if emit is not None and message.get('stream') and _takes_emit(fn):
                result = await asyncio.to_thread(fn, message.get('args') or {}, message.get('ctx') or {}, emit)
            else:
                result = await asyncio.to_thread(fn, message.get('args') or {}, message.get('ctx') or {})
        if isinstance(result, dict) and result.get('ok') is False:
            return dict(response, ok=False, error=result.get('error', 'Capability failed'),
                        error_category=result.get('error_category', 'application'))
        return dict(response, ok=True, result=result)
    except Exception as exc:
        return dict(response, ok=False, error=str(exc), error_category='application')


def rekey(message):
    """Rotate this SELF-ENROLLED host's device key (APPFORGE_MULTIUSER_NEXT3 #12, as the Windows agent does, NEXT2 #22):
    the gateway sends a one-time code; claim it on the frontend the host is enrolled to (linux-bridge.json beside the
    token file - never a frontend from the frame) with a fresh token's digest, then rewrite the 0600 token file.
    -> the claim's answer ({'ok': True, 'endpoint': ...}) or {'ok': False, 'error': ...}."""
    import hashlib
    import secrets
    import urllib.error
    import urllib.request
    tok_file = (os.environ.get('PYLON2_AGENT_TOKEN_FILE') or '').strip()
    code, name = str(message.get('code') or ''), str(message.get('name') or '')
    if not tok_file or not code or not name:
        return {'ok': False, 'error': 'not a self-enrolled bridge'}
    tok_path = Path(tok_file).expanduser()
    cfg_path = tok_path.parent / 'linux-bridge.json'
    try:
        cfg = json.loads(cfg_path.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return {'ok': False, 'error': 'not a self-enrolled bridge'}
    frontend = str(cfg.get('frontend') or '').rstrip('/')
    if not frontend.startswith(('https://', 'http://')):
        return {'ok': False, 'error': 'not a self-enrolled bridge'}
    tok = 'pylon-device-v1-' + secrets.token_hex(32)
    body = json.dumps({'code': code, 'platform': 'linux', 'name': name,
                       'digest': hashlib.sha256(tok.encode()).hexdigest()}).encode()
    req = urllib.request.Request(frontend + '/_pylon/devices/claim', data=body, method='POST',
                                 headers={'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            ans = json.loads(r.read().decode())
    except urllib.error.HTTPError as exc:
        return {'ok': False, 'error': 'claim refused: HTTP %d' % exc.code}
    except (OSError, ValueError) as exc:
        return {'ok': False, 'error': 'claim failed: %s' % exc}
    if not isinstance(ans, dict) or not ans.get('ok', True) or not ans.get('endpoint'):
        return {'ok': False, 'error': 'claim refused'}
    tmp = str(tok_path) + '.tmp'
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, 'w') as f:
        f.write(tok + '\n')
    os.replace(tmp, str(tok_path))
    cfg.update({k: v for k, v in (('framework_url', ans.get('agent')), ('endpoint_id', ans.get('endpoint')),
                                  ('owner', ans.get('owner'))) if v})
    cfg_tmp = cfg_path.with_suffix('.json.tmp')
    cfg_tmp.write_text(json.dumps(cfg, indent=2), encoding='utf-8')
    os.replace(cfg_tmp, cfg_path)
    return {'ok': True, 'endpoint': ans['endpoint']}


async def serve(ws, providers, endpoint):
    await ws.send(json.dumps(registration(endpoint, providers)))
    ack = json.loads(await asyncio.wait_for(ws.recv(), 15))
    if ack.get('type') != 'registered':
        raise ValueError('Framework did not accept registration')
    LOG.info('Registered %s (%s capabilities, %d ms after start)', endpoint, len(providers),
             (time.monotonic() - _STARTED) * 1000)
    tasks = set()
    # two lanes (APPFORGE_BACKENDS_TODO #43): long streams (a chat turn holds its slot for its whole answer) never
    # starve short calls (listings, status): PYLON2_CALL_SLOTS short calls + PYLON2_STREAM_SLOTS streams at once
    limit = asyncio.Semaphore(int(os.environ.get('PYLON2_CALL_SLOTS') or 8))
    stream_limit = asyncio.Semaphore(int(os.environ.get('PYLON2_STREAM_SLOTS') or 4))
    if not _WARMED['done']:
        _WARMED['done'] = True                # once per process: after the FIRST registration (a wake), not before it
        for module in providers.values():
            if callable(getattr(module, 'warm', None)):
                asyncio.create_task(asyncio.to_thread(_warm, module))

    # PYLON2_HEARTBEAT_S (e.g. 5 for a backend bridge): beat faster than the framework's default, so the framework
    # notices a dead channel after 3 of these beats (registry.stale_after) instead of 90 s
    beat = int(ack.get('heartbeat_interval', 30))
    if (os.environ.get('PYLON2_HEARTBEAT_S') or '').isdigit():
        beat = min(beat, int(os.environ['PYLON2_HEARTBEAT_S']))

    async def heartbeat():
        while True:
            await asyncio.sleep(max(1, beat))
            await ws.send(json.dumps({'type': 'heartbeat', 'endpoint': endpoint}))

    async def invoke(message):
        mark_active()
        lane = stream_limit if message.get('method') == 'stream' else limit
        async with lane:
            loop = asyncio.get_running_loop()
            rid = message.get('id')

            def emit(event, data):
                # called from the method's worker thread: send in order, and wait so a fast producer cannot flood
                # the socket (the result frame is only sent after the method returned, so it always comes last)
                frame = json.dumps({'type': 'stream', 'id': rid, 'event': str(event), 'data': data})
                asyncio.run_coroutine_threadsafe(ws.send(frame), loop).result(timeout=60)
            if ack.get('binary_frames'):          # the framework (and its gateway) take binary reply chunks
                import pylon_app_core

                def _bytes(i, payload):
                    asyncio.run_coroutine_threadsafe(ws.send(pylon_app_core.binary_frame(rid, i, payload)),
                                                     loop).result(timeout=60)
                emit.bytes = _bytes
            await ws.send(_jdumps(await dispatch(message, providers, endpoint, emit)))

    relay = asyncio.create_task(Relay().run(ws))
    hb = asyncio.create_task(heartbeat())
    try:
        async for raw in ws:
            try:
                message = json.loads(raw)
            except (ValueError, TypeError):
                continue
            if not isinstance(message, dict):
                continue
            if message.get('type') == 'rekey':
                # only the gateway sends it (it never relays one from a framework): re-key, then reconnect with the
                # new token (main() re-reads the token file); the old token is refused from now on
                async def _rekey(m=message):
                    r = await asyncio.to_thread(rekey, m)
                    LOG.info('device key rotation: %s', r.get('endpoint') if r.get('ok') else r.get('error'))
                    if r.get('ok'):
                        await ws.close()
                asyncio.create_task(_rekey())
                continue
            if message.get('type') != 'invoke':
                continue
            if len(tasks) >= 32:
                await ws.send(json.dumps({'type': 'result', 'id': message.get('id'), 'ok': False,
                                          'error': 'Linux endpoint is busy', 'error_category': 'unavailable'}))
                continue
            task = asyncio.create_task(invoke(message))
            tasks.add(task)
            def finished(done):
                tasks.discard(done)
                if not done.cancelled():
                    done.exception()
            task.add_done_callback(finished)
    finally:
        hb.cancel()
        relay.cancel()
        for task in list(tasks):
            task.cancel()
        await asyncio.gather(hb, relay, *tasks, return_exceptions=True)


async def main():
    from websockets.asyncio.client import connect
    cfg = {}
    cfg_path = Path(__file__).resolve().parent / 'config.json'
    if cfg_path.is_file():
        cfg = json.loads(cfg_path.read_text(encoding='utf-8'))
    url, headers, server = serve_mode.setup(cfg, serve_mode.DEFAULT_CENTRAL_WS_URL, log=LOG.info)
    daemon_mode = serve_mode.mode(cfg)
    saved_client = serve_mode.load_client_config() if daemon_mode == 'client' else {}
    endpoint = os.environ.get('PYLON2_ENDPOINT_ID') or saved_client.get('endpoint_id') or ('linux-' + socket.gethostname())
    providers = discover()
    conn_target = {'url': url, 'headers': headers, 'endpoint': endpoint}
    loop = asyncio.get_running_loop()
    reconnect_ev = asyncio.Event()
    active_ws = {'ws': None}

    def _reregister_soon():
        def _go():
            reconnect_ev.set()
            ws = active_ws.get('ws')
            if ws is not None:
                asyncio.create_task(ws.close())
        loop.call_soon_threadsafe(lambda: loop.call_later(1.0, _go))
    REREGISTER['fn'] = _reregister_soon

    def _on_client_update(new_url, new_headers, new_endpoint):
        conn_target['url'] = new_url
        conn_target['headers'] = new_headers
        if new_endpoint:
            conn_target['endpoint'] = new_endpoint
        LOG.info('Central server updated -> %s; reconnecting', new_url)
        def _trigger():
            reconnect_ev.set()
            ws = active_ws.get('ws')
            if ws is not None:
                asyncio.create_task(ws.close())
        loop.call_soon_threadsafe(_trigger)

    status_state = status_http.DaemonStatusState(
        endpoint=endpoint,
        platform='linux',
        mode=daemon_mode,
        framework_url=url,
    )
    on_demand = int(os.environ.get('PYLON2_IDLE_EXIT_S') or 0) > 0
    status_srv = status_http.DaemonStatusServer(
        status_state,
        capabilities_fn=lambda: [
            {'name': name, 'methods': sorted(mod.METHODS)}
            for name, mod in sorted(providers.items())
        ],
        server=server,
        # on demand (a wake): no status page - nobody looks at it, and binding it cost the wake path time
        port=None if on_demand else status_http.resolve_status_port(cfg, daemon_mode=daemon_mode, default_port=18772),
        on_client_config_update=_on_client_update if daemon_mode == 'client' else None,
        log=LOG.info,
    ).start()
    stop = asyncio.Event()
    for sig in (signal.SIGTERM, signal.SIGINT):
        loop.add_signal_handler(sig, stop.set)
    idle_s = int(os.environ.get('PYLON2_IDLE_EXIT_S') or 0)
    idle_task = asyncio.create_task(idle_watch(stop, idle_s, os.environ.get('PYLON2_WAKE_FILE'))) if idle_s > 0 else None
    delay = 1
    def _client_cfg_mtime():
        try:
            return serve_mode.client_config_path().stat().st_mtime_ns
        except OSError:
            return None
    cfg_seen = {'mtime': _client_cfg_mtime()}

    def _follow_client_config():
        """A running daemon follows client.json (the frontend it dials moved - 2026-12-14: REMOTE kept dialing the deleted
        /remote/pylon-server/agent because a wake only extends a running daemon). PYLON2_FRAMEWORK_URL still wins."""
        if daemon_mode != 'client' or (os.environ.get('PYLON2_FRAMEWORK_URL') or '').strip():
            return
        m = _client_cfg_mtime()
        if m == cfg_seen['mtime']:
            return
        cfg_seen['mtime'] = m
        try:
            new = serve_mode.normalize_framework_url(serve_mode.load_client_config().get('framework_url') or '')
        except Exception as exc:  # noqa: BLE001 - a half-written file: try again next round
            LOG.warning('client.json changed but could not be read (%s)', exc)
            return
        if new and new != conn_target['url']:
            LOG.info('client.json: frontend %s -> %s', conn_target['url'], new)
            conn_target['url'] = new
    try:
        while not stop.is_set():
            reconnect_ev.clear()
            _follow_client_config()
            started = time.monotonic()
            cur_url = conn_target['url']
            cur_headers = conn_target['headers']
            if (os.environ.get('PYLON2_AGENT_TOKEN_FILE') or '').strip():
                # the token file may have been rewritten by a re-key (NEXT3 #12): connect with what it holds now
                tok = serve_mode.env_token()
                if tok:
                    cur_headers = dict(cur_headers or {}, **serve_mode.auth_headers(tok))
                    conn_target['headers'] = cur_headers
            cur_ep = conn_target['endpoint']
            try:
                ping = {'ping_interval': 10, 'ping_timeout': 5} if os.environ.get('PYLON2_HEARTBEAT_S') else {}
                async with serve_mode.ws_connect(connect, cur_url, cur_headers, proxy=None, open_timeout=10,
                                                 max_size=4 * 1024 * 1024, **ping) as ws:
                    active_ws['ws'] = ws
                    status_state.set_connected(cur_url)
                    channel = asyncio.create_task(serve(ws, providers, cur_ep))
                    stopping = asyncio.create_task(stop.wait())
                    try:
                        await asyncio.wait([channel, stopping], return_when=asyncio.FIRST_COMPLETED)
                        if channel.done():
                            await channel
                    finally:
                        active_ws['ws'] = None
                        status_state.set_disconnected()
                        channel.cancel(); stopping.cancel()
                        await asyncio.gather(channel, stopping, return_exceptions=True)
            except Exception as exc:
                active_ws['ws'] = None
                status_state.set_disconnected(f'{type(exc).__name__}: {exc}')
                LOG.warning('Channel unavailable (%s); reconnecting', type(exc).__name__)
            if reconnect_ev.is_set():
                delay = 1
                continue
            delay = 1 if time.monotonic() - started > 15 else min(delay * 2, 30)
            wait_stop = asyncio.create_task(stop.wait())
            wait_reconn = asyncio.create_task(reconnect_ev.wait())
            try:
                await asyncio.wait([wait_stop, wait_reconn], timeout=delay + random.random(), return_when=asyncio.FIRST_COMPLETED)
            finally:
                wait_stop.cancel(); wait_reconn.cancel()
                await asyncio.gather(wait_stop, wait_reconn, return_exceptions=True)
    finally:
        if idle_task is not None:
            idle_task.cancel()
        status_srv.stop()
        for provider in providers.values():
            if hasattr(provider, 'shutdown'):
                await asyncio.to_thread(provider.shutdown)
            if idle_task is not None and idle_task.done() and callable(getattr(provider, 'on_sleep', None)):
                try:                          # going to sleep: e.g. stop the local pylon this daemon started
                    if await asyncio.to_thread(provider.on_sleep):
                        LOG.info('on sleep: %s stopped what it started', provider.CAPABILITY)
                except Exception as exc:  # noqa: BLE001
                    LOG.info('on sleep failed: %s', exc)
        if server:
            await asyncio.to_thread(server.stop)


if __name__ == '__main__':
    logging.basicConfig(level=logging.INFO, format='%(asctime)s %(levelname)s %(message)s')
    asyncio.run(main())
