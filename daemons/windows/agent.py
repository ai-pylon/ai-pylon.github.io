"""agent.py — Windows endpoint capability daemon.

Model 2: this daemon DIALS OUT to the framework over a WebSocket and holds it
open, so it works through NAT (the framework never connects back). It registers
the capabilities this machine can provide, then serves `invoke` messages the
framework pushes down the channel, replying with correlated `result` messages.

Capability-agnostic transport here; the actual COM work lives in caps/ (the only
place win32com is imported). A capability call runs on a worker thread (its own
COM apartment) so the socket loop never blocks and concurrent invokes work.

Run:  py -3 daemons/windows/agent.py
Deps: websockets (client), pywin32 (only used inside caps/).
"""
from __future__ import annotations

import asyncio
import importlib
import json
import os
import pkgutil
import sys
import time

_HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, _HERE)
sys.path.append(os.path.dirname(_HERE))
import serve_mode  # noqa: E402  pylon-server: passive runner or bootstrap of a local server
import status_http  # noqa: E402  lightweight loopback daemon status dashboard
import release_identity, update_runtime  # noqa: E402  opt-in local update lifecycle
import cap_rediscover  # noqa: E402  rediscover caps/ modules without a restart
sys.path.append(os.path.dirname(_HERE))
try:  # result frames encoded with orjson when installed (APPFORGE_MULTIUSER_NEXT3 #43)
    from pylon_app_core import jdumps as _jdumps  # noqa: E402
except Exception:  # noqa: BLE001
    _jdumps = json.dumps

# Make stdout/stderr UTF-8 + error-tolerant so a non-ASCII capability name,
# room name, or error message can never crash the daemon on a cp1252 console.
for _s in (sys.stdout, sys.stderr):
    try:
        _s.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass


_LOADED_MTIME = {}          # caps module name -> file mtime when it was (re)loaded (cap_rediscover)
_REREGISTER = {"fn": None}  # set by main(): reconnect soon, so the server gets the fresh capability list


def _discover_capabilities():
    """Auto-discover capability modules in caps/ and build the registry from
    what the CODE actually provides. A capability module declares:
        CAPABILITY : str          e.g. "cap:com.outlook.calendar"
        METHODS    : {name: fn}    the invokable methods
        VARIANT    : str | None    optional
        ATTRS      : dict          optional
    Returns {cap_name: {methods, variant, attrs, module}}.
    """
    import caps as _caps_pkg
    registry = {}
    for mod_info in pkgutil.iter_modules(_caps_pkg.__path__):
        name = mod_info.name
        if name.startswith("_"):
            continue
        try:
            mod = importlib.import_module(f"caps.{name}")
        except Exception as exc:  # a broken cap module must not sink the daemon
            print(f"[agent] WARN: capability module caps.{name} failed to import: {exc}",
                  flush=True)
            continue
        cap = getattr(mod, "CAPABILITY", None)
        methods = getattr(mod, "METHODS", None)
        if not cap or not isinstance(methods, dict):
            continue  # not a capability module
        if getattr(mod, "BRIDGE_ONLY", False):
            # offered only on the bridge channel to a remote framework (bridge.py), never on the local one
            BRIDGE_CAPABILITIES[cap] = {"methods": methods, "variant": getattr(mod, "VARIANT", None),
                                        "attrs": getattr(mod, "ATTRS", {}) or {}, "module": f"caps.{name}"}
            continue
        registry[cap] = {
            "methods": methods,
            "variant": getattr(mod, "VARIANT", None),
            "attrs": getattr(mod, "ATTRS", {}) or {},
            "module": f"caps.{name}",
        }
        _LOADED_MTIME[f"caps.{name}"] = cap_rediscover.mtime(mod)
    # Advertise the synthetic `cap:_daemon` introspection capability so the
    # framework can ROUTE its read-only `versions` probe (which lists each live
    # cap's methods + module mtime). Without this it was handled in _dispatch but
    # never advertised, so `cap("cap:_daemon","versions")` had no endpoint to pick
    # (the /v1/endpoints/caps probe reported "no cap:_daemon"). The MUTATING
    # `reload_cap` stays gated behind PYLON2_CAP_HOTRELOAD in _dispatch — this only
    # makes the daemon's live method inventory VISIBLE (e.g. to confirm a pushed
    # cap method like com.outlook.mail `contacts` is actually live, LEAVE_APPUI #14).
    registry.setdefault("cap:_daemon", {
        "methods": {"versions": True, "list_caps": True, "rediscover": True, "reload_cap": True},  # dispatched specially
        "variant": None,
        "attrs": {"introspection": True, "readonly_default": True},
        "module": "agent._daemon",
    })
    return registry


def _validate_against_manifest(registry, manifest_path):
    """Drift guard: the manifest's provides_capabilities MUST match what the code
    registers. Warn on either direction so the declaration and the running code
    can never silently diverge (the AppForge capabilities-drift lesson)."""
    try:
        with open(manifest_path, encoding="utf-8") as f:
            manifest = json.load(f)
    except (OSError, ValueError):
        print("[agent] WARN: no/invalid manifest.json; skipping drift check", flush=True)
        return
    declared = {c.get("name") for c in (manifest.get("provides_capabilities") or [])}
    provided = set(registry) | set(BRIDGE_CAPABILITIES)
    provided.discard("cap:_daemon")     # synthetic introspection cap, not a caps/ module
    missing_impl = declared - provided   # manifest promises, no code
    undeclared = provided - declared     # code provides, not in manifest
    for cap in sorted(missing_impl):
        print(f"[agent] DRIFT: manifest declares {cap} but NO capability module "
              f"provides it", flush=True)
    for cap in sorted(undeclared):
        print(f"[agent] DRIFT: capability {cap} is provided by code but NOT "
              f"declared in manifest.provides_capabilities", flush=True)
    if not missing_impl and not undeclared:
        print(f"[agent] manifest OK: matches code ({len(provided)} capabilities)",
              flush=True)


def _check_pip_deps(manifest_path):
    """Warn on any pip dependency the manifest declares but that isn't importable
    on this endpoint. The manifest's `pip` map is {pip_name: reason}; we map the
    common pip→import name differences and probe each. A missing dep is only a
    WARNING — the owning capability already degrades to a clean 'unavailable' at
    call time, so the daemon still starts and serves every cap whose deps ARE
    present."""
    try:
        with open(manifest_path, encoding="utf-8") as f:
            manifest = json.load(f)
    except (OSError, ValueError):
        return
    pip = manifest.get("pip") or {}
    if not pip:
        return
    import importlib.util as _ilu
    # pip distribution name -> importable module name (when they differ).
    _IMPORT_NAME = {"Pillow": "PIL", "pywin32": "win32api",
                    "websocket-client": "websocket", "pywebview": "webview",
                    "beautifulsoup4": "bs4", "pyyaml": "yaml"}
    missing = []
    for dist in pip:
        mod = _IMPORT_NAME.get(dist, dist.replace("-", "_"))
        try:
            found = _ilu.find_spec(mod) is not None
        except (ImportError, ValueError):
            found = False
        if not found:
            missing.append(dist)
    if missing:
        print(f"[agent] WARN: missing pip deps {missing} — the capabilities that "
              f"need them will report 'unavailable'. Install: py -3 -m pip install "
              + " ".join(missing), flush=True)
    else:
        print(f"[agent] pip deps OK: all {len(pip)} declared dependencies present",
              flush=True)


# Built once at startup from the caps/ package, validated against the manifest. BRIDGE_ONLY capabilities (cap:pylon.app)
# go to BRIDGE_CAPABILITIES: they are offered on the bridge channel only (bridge.py), never to the local framework.
BRIDGE_CAPABILITIES = {}
CAPABILITIES = _discover_capabilities()
SOURCE_SHA256 = release_identity.startup_identity(os.path.dirname(_HERE), 'windows')
_validate_against_manifest(CAPABILITIES, os.path.join(_HERE, "manifest.json"))
_check_pip_deps(os.path.join(_HERE, "manifest.json"))


def _reload_cap(mod_name):
    """DEV hot-reload (#18): re-import a single caps/<mod> module and rebuild its
    CAPABILITIES entry WITHOUT dropping the WS or restarting the daemon — so a
    system_cdp edit iterates in ~1s instead of a ~15s restart+reconnect.

    Re-imports caps.<mod_name> via importlib.reload and swaps the entry keyed by
    the module's CAPABILITY. Returns {ok, cap, methods} or {ok:False, error}.
    Only reloads the one named module; shared imports it pulls in are refreshed
    only if they too are reloaded (good enough for iterating a single cap)."""
    import importlib as _il
    name = (mod_name or "").strip()
    if not name or name.startswith("_") or "." in name or "/" in name or "\\" in name:
        return {"ok": False, "error": "bad module name %r (use the bare caps module, e.g. 'system_cdp')" % mod_name}
    try:
        mod = _il.import_module("caps.%s" % name)
        unloaded = None
        hook = getattr(mod, "on_unload", None)      # IMPROVEMENTS_NEXT #8: let the OLD module release its children
        if callable(hook):
            try:
                unloaded = hook()
            except Exception as exc:  # noqa: BLE001
                unloaded = {"ok": False, "error": "on_unload failed: %s" % exc}
        mod = _il.reload(mod)
    except Exception as exc:  # noqa: BLE001
        return {"ok": False, "error": "reload failed: %s: %s" % (type(exc).__name__, exc)}
    cap = getattr(mod, "CAPABILITY", None)
    methods = getattr(mod, "METHODS", None)
    if not cap or not isinstance(methods, dict):
        return {"ok": False, "error": "caps.%s is not a capability module "
                "(no CAPABILITY/METHODS)" % name}
    # Drop any stale entry that pointed at the OLD module object for this cap,
    # then install the fresh one.
    for c, prov in list(CAPABILITIES.items()):
        if prov.get("module") == "caps.%s" % name and c != cap:
            CAPABILITIES.pop(c, None)
    CAPABILITIES[cap] = {"methods": methods, "variant": getattr(mod, "VARIANT", None),
                         "attrs": getattr(mod, "ATTRS", {}) or {}, "module": "caps.%s" % name}
    _LOADED_MTIME["caps.%s" % name] = cap_rediscover.mtime(mod)
    print("[agent] hot-reloaded caps.%s -> %s (%d methods)"
          % (name, cap, len(methods)), flush=True)
    return {"ok": True, "cap": cap, "methods": sorted(methods.keys()), "module": "caps.%s" % name,
            **({"unloaded": unloaded} if unloaded is not None else {})}


def _rediscover(force=False):
    """Pick up caps/ changes without a restart: import new capability modules, reload changed ones, drop removed
    ones, then reconnect so the server registers the fresh list (normal enrollment path). In-flight invocations on
    this connection are interrupted by the reconnect; detached work (receipts) is not."""
    found = cap_rediscover.scan("caps", dict(_LOADED_MTIME))
    added, reloaded, removed, errors = [], [], [], list(found["errors"])
    for mod in found["new"]:
        CAPABILITIES[mod.CAPABILITY] = {"methods": mod.METHODS, "variant": getattr(mod, "VARIANT", None),
                                        "attrs": getattr(mod, "ATTRS", {}) or {}, "module": mod.__name__}
        _LOADED_MTIME[mod.__name__] = cap_rediscover.mtime(mod)
        added.append(mod.CAPABILITY)
    for name in found["changed"]:
        r = _reload_cap(name.split(".", 1)[1])
        if r.get("ok"):
            reloaded.append(r["cap"])
        else:
            errors.append({"module": name, "error": r.get("error")})
    for name in found["removed"]:
        cap_rediscover.unload(name)
        _LOADED_MTIME.pop(name, None)
        for c, prov in list(CAPABILITIES.items()):
            if prov.get("module") == name:
                CAPABILITIES.pop(c, None)
                removed.append(c)
    _validate_against_manifest(CAPABILITIES, os.path.join(_HERE, "manifest.json"))
    changed = bool(added or reloaded or removed)
    reregister = "unchanged"
    if (changed or force) and _REREGISTER["fn"] is not None:
        _REREGISTER["fn"]()
        reregister = "scheduled"
    print("[agent] rediscover: added=%s reloaded=%s removed=%s errors=%d -> %s"
          % (added, reloaded, removed, len(errors), reregister), flush=True)
    return {"ok": True, "added": added, "reloaded": reloaded, "removed": removed, "errors": errors,
            "reregister": reregister, "capabilities": sorted(c for c in CAPABILITIES if c != "cap:_daemon")}


def _load_config():
    cfg = {}
    p = os.path.join(_HERE, "config.json")
    try:
        with open(p, encoding="utf-8") as f:
            cfg = json.load(f)
    except (OSError, ValueError):
        pass
    # Host-local override, outside source. Environment still takes precedence.
    from pathlib import Path
    repo=Path(_HERE).parents[1]
    default_data=repo/'data' if (repo/'framework').is_dir() else Path.home()/'.pylon2'/'data'
    local=Path(os.environ.get('PYLON2_DATA_DIR') or default_data)/'host-config'/'daemons'/'windows'/'config.json'
    if local.exists():
        try:
            if local.resolve()!=local.absolute() or local.stat().st_size>1024*1024:raise ValueError()
            with local.open(encoding='utf-8') as f:override=json.load(f)
            if not isinstance(override,dict):raise ValueError()
            cfg.update(override)
        except (OSError,ValueError):
            raise ValueError('Invalid Windows daemon host configuration') from None
    cfg["framework_url"] = (os.environ.get("PYLON2_FRAMEWORK_URL")
                            or cfg.get("framework_url") or "ws://127.0.0.1:8900/agent")
    cfg["endpoint_id"] = (os.environ.get("PYLON2_ENDPOINT_ID")
                          or cfg.get("endpoint_id") or "win-local")
    # Edge DevTools debug endpoint for the browser capabilities. Precedence:
    # env CDP_DEBUG_URL (handled inside _cdp_common.configure) > config file >
    # the built-in default. Surface the config value so main() can apply it.
    cfg["cdp_debug_url"] = (os.environ.get("CDP_DEBUG_URL")
                            or cfg.get("cdp_debug_url") or "")
    return cfg


def _register_message(cfg, caps=None):
    return {
        "type": "register",
        "endpoint": cfg["endpoint_id"],
        "platform": "windows",
        "capabilities": [
            {"name": name, "variant": c["variant"], "attrs": c["attrs"]}
            for name, c in (CAPABILITIES if caps is None else caps).items()
        ],
        "meta": dict({"version": "1", "user": os.environ.get("USERNAME", ""), "source_sha256": SOURCE_SHA256},
                     **_offered_apps(caps)),
    }


# the bridge protocol this daemon speaks (APPFORGE_MULTIUSER #56): bump it when the frontend must refuse older PCs
BRIDGE_PROTO = 1


def _offered_apps(caps):
    """The apps this PC's cap:pylon.app offers (its PYLON_APP_ALLOW), told in the registration so a shared frontend
    shows a member what his PC offers without probing it (APPFORGE_MULTIUSER #28). {} when not offered / unknown."""
    prov = (caps or {}).get("cap:pylon.app")
    if not prov:
        return {}
    out = {"proto": BRIDGE_PROTO}               # the compatibility contract with the shared frontend (#56)
    try:                                         # the key a member's page seals calls to (#33)
        import pylon_e2e
        if pylon_e2e.available():
            app = importlib.import_module(prov.get("module") or "caps.pylon_app").APP
            out["e2e_pub"] = pylon_e2e.public_key_b64(app.token_path().with_name(".e2e-key.pem"))
    except Exception:  # noqa: BLE001
        pass
    try:
        import auto_update                       # the release this PC runs (an initiator install), #34
        rel = auto_update.installed_release()
        if isinstance(rel, str) and len(rel) == 64:
            out["release"] = rel
    except Exception:  # noqa: BLE001
        pass
    try:                                         # its last update: updated / rolled back (NEXT #16 #19)
        import auto_update
        last = auto_update.last_result()
        if last:
            out["update"] = {"result": last["result"], "build": str(last.get("build") or "")[:40],
                             "at": last.get("at") if type(last.get("at")) is int else None}
    except Exception:  # noqa: BLE001
        pass
    try:
        allow = importlib.import_module(prov.get("module") or "caps.pylon_app").APP.allow()
    except Exception:  # noqa: BLE001
        return out
    return dict(out, pylon_apps=sorted(allow)[:200]) if allow is not None else out


def _safe_warmup(cap, fn):
    """Run a capability's warmup() on a worker thread; log + swallow errors."""
    try:
        r = fn({}, {})
        if isinstance(r, dict) and r.get("ok"):
            print(f"[agent] warmup OK: {cap}", flush=True)
        else:
            print(f"[agent] warmup skipped: {cap} ({(r or {}).get('error', '?')})",
                  flush=True)
    except Exception as exc:  # noqa: BLE001
        print(f"[agent] warmup failed: {cap} ({exc})", flush=True)


async def _dispatch(msg, ws=None, loop=None, caps=None, binary=False):
    """Run one invoke (on a worker thread for COM) and build the result msg.

    STREAMING (additive): if the invoke set ``stream:true`` AND the target method
    accepts an ``emit`` keyword, we pass ``emit(event, data)`` into it. The method
    (running on a worker thread) calls emit(...) to push interim ``stream`` frames
    for this correlation id over the SAME socket, thread-safely scheduled on the
    event loop. A single terminal ``result`` still follows. Methods that don't
    accept ``emit`` are called exactly as before — no behavior change."""
    rid = msg.get("id")
    cap = msg.get("cap")
    method = msg.get("method")
    args = msg.get("args") or {}
    ctx = msg.get("ctx") or {}
    if isinstance(msg.get("attest"), str):
        # the shared frontend's gateway vouched for this caller (APPFORGE_MULTIUSER #11): cap:pylon.app verifies it
        ctx = dict(ctx, _attest=msg["attest"], _rid=rid)
    if caps is not None and cap not in caps:
        # the bridge channel serves ONLY its own capabilities (no cap:_daemon introspection, no hot reload)
        return {"type": "result", "id": rid, "ok": False,
                "error": f"capability '{cap}' not provided on this channel", "error_category": "unavailable"}
    # DEV meta-capability (#18): hot-reload a caps/ module without a restart.
    #   cap:_daemon reload_cap {module:"system_cdp"}  -> re-import + re-register.
    # Gated by PYLON2_CAP_HOTRELOAD=1 so it's a deliberate dev affordance, never
    # on in a normal endpoint. Returns the fresh method list.
    if cap == "cap:_daemon":
        # READ-ONLY introspection (REMOTE_RUNTIME #8) is allowed WITHOUT the
        # hot-reload gate — it mutates nothing and is exactly what you need to SEE
        # whether the live daemon has the code you just edited (endpoint id +
        # per-cap method list + module file mtime), instead of inferring it from a
        # 'no method' error. The MUTATING methods (reload_cap) stay gated below.
        if method == "versions":
            import os.path as _op
            caps_out = {}
            for c, prov in sorted(CAPABILITIES.items()):
                modname = prov.get("module") or ""
                mtime = None
                path = None
                try:
                    m = sys.modules.get(modname)
                    path = getattr(m, "__file__", None)
                    if path and _op.isfile(path):
                        mtime = round(_op.getmtime(path), 2)
                except Exception:  # noqa: BLE001
                    pass
                caps_out[c] = {"methods": sorted((prov.get("methods") or {}).keys()),
                               "module": modname, "mtime": mtime, "path": path}
            return {"type": "result", "id": rid, "ok": True,
                    "result": {"ok": True,
                               "endpoint": (os.environ.get("PYLON2_ENDPOINT_ID") or "win-local"),
                               "pid": os.getpid(), "caps": caps_out,
                               "count": len(caps_out)}}
        if method == "list_caps":
            return {"type": "result", "id": rid, "ok": True,
                    "result": {"ok": True, "caps": sorted(CAPABILITIES.keys())}}
        if method == "rediscover":       # loads only code already in this daemon's caps/; not dev-gated
            try:
                r = _rediscover(force=bool(args.get("force")))
            except Exception as exc:  # noqa: BLE001
                r = {"ok": False, "error": "rediscover failed: %s: %s" % (type(exc).__name__, exc)}
            return {"type": "result", "id": rid, "ok": bool(r.get("ok")), "result": r,
                    **({} if r.get("ok") else {"error": r["error"], "error_category": "application"})}
        if (os.environ.get("PYLON2_CAP_HOTRELOAD") or "").strip().lower() not in (
                "1", "true", "yes", "on"):
            return {"type": "result", "id": rid, "ok": False,
                    "error": "cap hot-reload disabled (set PYLON2_CAP_HOTRELOAD=1 on the daemon)",
                    "error_category": "unavailable"}
        if method == "reload_cap":
            r = _reload_cap(args.get("module") or args.get("name") or "")
            return {"type": "result", "id": rid, "ok": bool(r.get("ok")),
                    "result": r, **({} if r.get("ok") else
                                    {"error": r.get("error", "reload failed"),
                                     "error_category": "application"})}
        return {"type": "result", "id": rid, "ok": False,
                "error": "no method '%s' on cap:_daemon (have: versions, list_caps, rediscover, reload_cap)" % method,
                "error_category": "application"}
    provider = (CAPABILITIES if caps is None else caps).get(cap)
    if provider is None:
        return {"type": "result", "id": rid, "ok": False,
                "error": f"capability '{cap}' not provided here",
                "error_category": "unavailable"}
    fn = provider["methods"].get(method)
    if fn is None:
        return {"type": "result", "id": rid, "ok": False,
                "error": f"no method '{method}' on '{cap}'",
                "error_category": "application"}
    # Decide whether to run this call in STREAMING mode: the caller asked for it
    # AND the method opts in by accepting an `emit` parameter.
    want_stream = bool(msg.get("stream")) and ws is not None and loop is not None
    emit = None
    if want_stream:
        try:
            import inspect as _inspect
            accepts_emit = "emit" in _inspect.signature(fn).parameters
        except (TypeError, ValueError):
            accepts_emit = False
        if accepts_emit:
            # Bounded BACKPRESSURE for streaming: emit() runs on the cap's worker
            # thread and can produce frames faster than a slow/stalled socket
            # drains them. Each frame is scheduled on the loop via
            # run_coroutine_threadsafe; we track OUTSTANDING sends in `inflight`
            # and, when the backlog exceeds a high-water mark, briefly BLOCK the
            # producer thread (it's a worker thread — safe to sleep) until the
            # socket catches up. This propagates backpressure to the token reader
            # WITHOUT dropping frames or ever blocking the event loop. A bounded
            # total wait avoids wedging forever on a dead socket.
            import threading as _threading
            inflight = {"n": 0}
            inflight_lock = _threading.Lock()
            _HWM = int(os.environ.get("ACP_STREAM_HWM", "64"))      # max queued sends
            _MAX_WAIT_S = float(os.environ.get("ACP_STREAM_MAX_WAIT_S", "5.0"))

            def emit(event, data, _rid=rid):
                """Thread-safe, backpressured: schedule a `stream` frame send on
                the loop; if too many are already queued, wait (bounded) for the
                socket to drain before scheduling more."""
                frame = {"type": "stream", "id": _rid, "event": event, "data": data}

                async def _send():
                    try:
                        await ws.send(json.dumps(frame))
                    except Exception:  # noqa: BLE001
                        pass
                    finally:
                        with inflight_lock:
                            inflight["n"] -= 1

                # backpressure: wait (bounded) while the send backlog is high
                waited = 0.0
                while True:
                    with inflight_lock:
                        if inflight["n"] < _HWM:
                            inflight["n"] += 1
                            break
                    if waited >= _MAX_WAIT_S:
                        # socket is stuck; schedule anyway (don't wedge the cap)
                        with inflight_lock:
                            inflight["n"] += 1
                        break
                    time.sleep(0.01)
                    waited += 0.01
                try:
                    asyncio.run_coroutine_threadsafe(_send(), loop)
                except Exception:  # noqa: BLE001
                    with inflight_lock:
                        inflight["n"] -= 1

            if binary:                            # the framework takes binary reply chunks (registered.binary_frames)
                import pylon_app_core as _pac

                def _bytes(i, payload, _rid=rid):
                    asyncio.run_coroutine_threadsafe(ws.send(_pac.binary_frame(_rid, i, payload)),
                                                     loop).result(timeout=60)
                emit.bytes = _bytes
    try:
        # COM/subprocess is blocking -> run in a thread. Pass emit only when the
        # method supports streaming (else keep the exact legacy call shape).
        if emit is not None:
            result = await asyncio.to_thread(fn, args, ctx, emit)
        else:
            result = await asyncio.to_thread(fn, args, ctx)
        ok = not (isinstance(result, dict) and result.get("ok") is False)
        if ok:
            return {"type": "result", "id": rid, "ok": True, "result": result}
        return {"type": "result", "id": rid, "ok": False,
                "error": result.get("error", "capability error"),
                "error_category": result.get("error_category", "application")}
    except Exception as exc:  # noqa: BLE001
        return {"type": "result", "id": rid, "ok": False,
                "error": f"{type(exc).__name__}: {exc}",
                "error_category": "application"}


def _rekey(msg):
    """Rotate the bridge's device key with a one-time code from its frontend (NEXT2 #22); -> enroll()'s answer."""
    try:
        import bridge
        cfg = bridge.load_config()
        code, name = str(msg.get("code") or ""), str(msg.get("name") or "")
        if not cfg.get("frontend") or not code or not name:
            return {"ok": False, "error": "not a self-enrolled bridge"}
        r = bridge.enroll(cfg["frontend"], code, name)
        print("[agent] device key rotated: %s" % (r.get("endpoint") if r.get("ok") else r.get("error")), flush=True)
        return r
    except Exception as exc:  # noqa: BLE001
        print("[agent] device key rotation failed: %s" % exc, flush=True)
        return {"ok": False, "error": str(exc)}


async def _serve(ws, cfg, framework_url=""):
    import websockets
    await ws.send(json.dumps(_register_message(cfg)))
    reg = json.loads(await ws.recv())
    hb = int(reg.get("heartbeat_interval", 30)) if isinstance(reg, dict) else 30
    print(f"[agent] registered as {cfg['endpoint_id']}; heartbeat {hb}s; "
          f"capabilities={list(CAPABILITIES)}", flush=True)

    # Best-effort warmup: pay one-time COM attach / MAPI costs off the first
    # real user call. Each capability may expose a 'warmup' method; run them on
    # worker threads so the socket loop isn't blocked. Failures are ignored
    # (headless box / Outlook not running → the cap degrades at call time).
    for _cap, _prov in CAPABILITIES.items():
        _warm = _prov["methods"].get("warmup")
        if _warm is not None:
            asyncio.create_task(asyncio.to_thread(_safe_warmup, _cap, _warm))

    stop = asyncio.Event()

    async def _heartbeat():
        while not stop.is_set():
            try:
                await asyncio.wait_for(stop.wait(), timeout=hb)
            except asyncio.TimeoutError:
                try:
                    await ws.send(json.dumps({"type": "heartbeat",
                                              "endpoint": cfg["endpoint_id"]}))
                except Exception:
                    return

    async def _reader():
        async for raw in ws:
            try:
                msg = json.loads(raw)
            except ValueError:
                continue
            if msg.get("type") == "rekey":
                # the frontend's gateway asks this PC to rotate its device key (APPFORGE_MULTIUSER_NEXT2 #22): enroll
                # again with the one-time code on the SAME frontend the bridge is enrolled to (a fresh token; the
                # bridge reconnects with it, the old one stops)
                asyncio.create_task(asyncio.to_thread(_rekey, msg))
                continue
            if msg.get("type") == "invoke":
                if not update_runtime.admit():
                    await ws.send(json.dumps(update_runtime.rejected(msg)))
                    continue
                # Handle each invoke concurrently; reply when done. Pass the
                # socket + loop so a streaming method can push interim frames.
                _loop = asyncio.get_event_loop()

                async def _run(m=msg, _ws=ws, _lp=_loop):
                    try:
                        res = await _dispatch(m, ws=_ws, loop=_lp)
                        try:
                            await _ws.send(_jdumps(res))
                        except Exception:
                            pass
                    finally:
                        update_runtime.finish()
                asyncio.create_task(_run())
        stop.set()

    from logging_bridge import Relay
    relay_task = asyncio.create_task(Relay().run(ws))
    hb_task = asyncio.create_task(_heartbeat())
    from tray_sync import refresh_after_registration
    tray_task = asyncio.create_task(refresh_after_registration(framework_url, cfg))
    update_task = asyncio.create_task(update_runtime.monitor(ws, SOURCE_SHA256, list(CAPABILITIES)))
    try:
        await _reader()
    finally:
        stop.set()
        hb_task.cancel()
        relay_task.cancel()
        update_task.cancel()
        tray_task.cancel()
        await asyncio.gather(hb_task, relay_task, update_task, tray_task, return_exceptions=True)
        update_runtime.disconnect()


async def _serve_bridge(ws, cfg, bridge=None, limit=None):
    """The bridge channel (bridge.py): register ONLY the BRIDGE_ONLY capabilities under the bridge's own endpoint id,
    heartbeat, and answer invokes (streaming included) from those capabilities alone. No log relay, tray sync or
    update monitor: the remote framework gets nothing of this PC but cap:pylon.app."""
    await ws.send(json.dumps(_register_message(cfg, BRIDGE_CAPABILITIES)))
    reg = json.loads(await asyncio.wait_for(ws.recv(), 15))
    if not isinstance(reg, dict) or reg.get("type") != "registered":
        raise ValueError("the framework did not accept the bridge registration: %s" % str(reg)[:200])
    # beat faster than the framework's default so a dead bridge is noticed in ~15 s (registry: 3 of ITS beats)
    hb = min(int(reg.get("heartbeat_interval", 30)), int(os.environ.get("PYLON_BRIDGE_HEARTBEAT_S", "5")))
    print(f"[bridge] registered as {cfg['endpoint_id']}; capabilities={list(BRIDGE_CAPABILITIES)}", flush=True)
    # two lanes: a long chat stream never makes short calls (listings, status) wait (APPFORGE_BACKENDS_TODO #43)
    limit = limit or asyncio.Semaphore(int(os.environ.get("PYLON_BRIDGE_CONCURRENCY", "8")))
    stream_limit = asyncio.Semaphore(int(os.environ.get("PYLON_BRIDGE_STREAMS", "4")))
    tasks = set()

    # ADAPTIVE heartbeat (APPFORGE_MULTIUSER #51): every hb s while the PC is in use (a call in the last minute),
    # every idle_hb s when idle; each beat announces the next, so the framework's staleness follows the cadence
    idle_hb = max(hb, int(os.environ.get("PYLON_BRIDGE_IDLE_HEARTBEAT_S", "30")))
    active = {"at": time.monotonic()}

    async def _heartbeat():
        sent = 0.0
        while True:
            await asyncio.sleep(1)
            now = time.monotonic()
            cadence = hb if now - active["at"] < 60 else idle_hb
            if now - sent >= cadence:
                await ws.send(json.dumps({"type": "heartbeat", "endpoint": cfg["endpoint_id"], "next_s": cadence}))
                sent = now

    async def _run(m):
        active["at"] = time.monotonic()
        async with (stream_limit if m.get("method") == "stream" else limit):
            if bridge is not None:
                bridge.note_call()
            res = await _dispatch(m, ws=ws, loop=asyncio.get_running_loop(), caps=BRIDGE_CAPABILITIES,
                                  binary=bool(reg.get("binary_frames")))
            try:
                await ws.send(json.dumps(res))
            except Exception:  # noqa: BLE001
                pass

    hb_task = asyncio.create_task(_heartbeat())
    try:
        async for raw in ws:
            try:
                msg = json.loads(raw)
            except ValueError:
                continue
            if isinstance(msg, dict) and msg.get("type") == "rekey":
                # the frontend's gateway rotates THIS bridge's device key (NEXT2 #22): the bridge channel dropped the
                # frame (only invokes passed), so a self-enrolled PC never rotated (APPFORGE_MULTIUSER_NEXT3 #13).
                # enroll() writes the new token + bridge.json; the bridge loop sees the change and reconnects
                asyncio.create_task(asyncio.to_thread(_rekey, msg))
                continue
            if not isinstance(msg, dict) or msg.get("type") != "invoke":
                continue
            if len(tasks) >= 32:
                await ws.send(json.dumps({"type": "result", "id": msg.get("id"), "ok": False,
                                          "error": "this PC is busy", "error_category": "unavailable"}))
                continue
            t = asyncio.create_task(_run(msg))
            tasks.add(t)
            t.add_done_callback(tasks.discard)
    finally:
        hb_task.cancel()
        for t in list(tasks):
            t.cancel()
        await asyncio.gather(hb_task, *tasks, return_exceptions=True)


def _start_bridge(on_change=None):
    """Run the bridge loop (off until bridge.json enables it) when this daemon has bridge capabilities."""
    if not BRIDGE_CAPABILITIES or (os.environ.get("PYLON2_BRIDGE") or "").strip().lower() in ("0", "off", "no"):
        return None, None
    import bridge as _bridge
    holder = {}
    b = _bridge.Bridge(lambda ws, cfg: _serve_bridge(ws, cfg, holder.get("b")), on_change=on_change,
                       log=lambda m: print(m, flush=True))
    holder["b"] = b
    try:                                         # an initiator install follows its frontend's latest release (#34)
        import auto_update
        holder["update"] = asyncio.create_task(auto_update.loop(log=lambda m: print(m, flush=True)))
    except Exception as exc:  # noqa: BLE001
        print("[auto-update] not started: %s" % exc, flush=True)
    return b, asyncio.create_task(b.run())


def _configure_cdp(cfg):
    """Choose the endpoint without starting, probing or seeding a browser."""
    from caps import _cdp_common as cdp
    cfg_url = (cfg.get("cdp_debug_url") or "").strip()
    if os.environ.get("CDP_DEBUG_URL"):
        cdp.configure(None, managed=False)
        print(f"[agent] cdp debug endpoint (env): {cdp.DEBUG_URL}", flush=True)
    elif cfg_url and cfg_url.lower() not in ("auto", "managed"):
        cdp.configure(cfg_url, managed=False)
        print(f"[agent] cdp debug endpoint (config): {cdp.DEBUG_URL}", flush=True)
    else:
        from caps import _edge_profile as edge
        recorded_url = "http://127.0.0.1:9222"
        try:
            with open(edge.PORT_FILE, encoding="utf-8") as fh:
                port = int(fh.read().strip())
            if 1 <= port <= 65535:
                recorded_url = f"http://127.0.0.1:{port}"
        except (OSError, ValueError):
            pass
        cdp.configure(recorded_url, managed=True, headless=cfg.get("edge_headless", True))
        print("[agent] managed CDP browser: on demand", flush=True)


async def main():
    import websockets
    cfg = _load_config()
    # Server mode starts (and supervises) pylon-server BEFORE the tray, so the
    # tray opens this server's pages and keeps its own helper (port file).
    url, headers, server = serve_mode.setup(cfg, serve_mode.DEFAULT_CENTRAL_WS_URL,
                                            log=lambda m: print(m, flush=True))
    os.environ["PYLON2_DAEMON_PID"] = str(os.getpid())
    os.environ.setdefault("PYLON2_RESTART_SCRIPT", os.path.abspath(__file__))
    os.environ.setdefault("PYLON2_RESTART_CWD", os.getcwd())
    if server:
        os.environ["PYLON2_FRAMEWORK_HTTP"] = server.http_url
        os.environ.setdefault("PYLON2_TRAY_NAME", "pylon-server")
        os.environ.setdefault("PYLON2_TRAY_PORT_FILE", os.path.join(
            os.environ.get("TEMP") or ".", "pylon-server-tray-%d.port" % server.port))
    else:
        os.environ.setdefault("PYLON2_TRAY_NAME", "pylon-daemon")
        os.environ.setdefault("PYLON2_TRAY_PORT_FILE", os.path.join(
            os.environ.get("TEMP") or ".", "pylon-daemon-client-tray.port"))
    try:
        _configure_cdp(cfg)
    except Exception as exc:  # noqa: BLE001
        print(f"[agent] WARN: could not configure cdp endpoint: {exc}", flush=True)

    # Start keep-awake independently of any page visit or capability invocation.
    if "cap:desktop.wakeup" in CAPABILITIES:
        import caps.desktop_wakeup as wakeup
        wakeup.start_background()

    # Auto-start the system-tray icon (cap:desktop.tray) so the platform mark is
    # present the moment the daemon is up — no manual `show` call, and it comes
    # back on every daemon restart. Gated by config/env (default ON); a headless
    # / no-desktop session (or missing pystray) just logs and carries on.
    _tray_auto = cfg.get("tray_autostart", True)
    if os.environ.get("PYLON2_TRAY_AUTOSTART", "").strip().lower() in ("0", "false", "no"):
        _tray_auto = False
    if _tray_auto and "cap:desktop.tray" in CAPABILITIES:
        try:
            r = CAPABILITIES["cap:desktop.tray"]["methods"]["show"]({}, {})
            if isinstance(r, dict) and r.get("ok"):
                print("[agent] tray icon started (cap:desktop.tray)", flush=True)
            else:
                print(f"[agent] tray not started: {(r or {}).get('error', '?')}",
                      flush=True)
        except Exception as exc:  # noqa: BLE001
            print(f"[agent] WARN: tray autostart failed: {exc}", flush=True)

    _tray_on = _tray_auto and "cap:desktop.tray" in CAPABILITIES
    bridge_obj, bridge_task = _start_bridge(
        on_change=(lambda st: _pylon_tray_menu(server, st)) if (server and _tray_on) else None)
    if server and _tray_on:
        _pylon_tray_menu(server, bridge_obj.state if bridge_obj else None)
    backoff_min = float(cfg.get("reconnect_min_s", 1))
    backoff_max = float(cfg.get("reconnect_max_s", 30))
    # A connection must STAY UP at least this long to count as "stable" and reset
    # the backoff. Without this, a reconnect storm (the host immediately supersedes
    # / drops each freshly-accepted channel) resets backoff to the 1s floor on every
    # cycle, producing a fixed ~1s retry hammer. Treating a sub-stable session as a
    # failure keeps the exponential backoff growing until the storm subsides.
    stable_after_s = float(cfg.get("reconnect_stable_s", 15))
    backoff = backoff_min
    daemon_mode = serve_mode.mode(cfg)
    saved_client = serve_mode.load_client_config() if daemon_mode == "client" else {}
    if saved_client.get("endpoint_id") and not os.environ.get("PYLON2_ENDPOINT_ID"):
        cfg["endpoint"] = saved_client["endpoint_id"]
    conn_target = {"url": url, "headers": headers}
    loop = asyncio.get_running_loop()
    reconnect_ev = asyncio.Event()
    active_ws = {"ws": None}

    def _reregister_soon():
        """Reconnect ~1 s from now (after the current reply is sent): registration carries CAPABILITIES as they are."""
        def _go():
            reconnect_ev.set()
            ws = active_ws.get("ws")
            if ws is not None:
                asyncio.create_task(ws.close())
        loop.call_soon_threadsafe(lambda: loop.call_later(1.0, _go))
    _REREGISTER["fn"] = _reregister_soon

    def _on_client_update(new_url, new_headers, new_endpoint):
        conn_target["url"] = new_url
        conn_target["headers"] = new_headers
        if new_endpoint:
            cfg["endpoint"] = new_endpoint
        if _tray_auto and "cap:desktop.tray" in CAPABILITIES and status_srv.url:
            _client_tray_menu(status_srv.url, cfg.get("endpoint", "win-local"), new_url)
        print(f"[agent] central server updated -> {new_url}; reconnecting …", flush=True)
        def _trigger():
            reconnect_ev.set()
            ws = active_ws.get("ws")
            if ws is not None:
                asyncio.create_task(ws.close())
        loop.call_soon_threadsafe(_trigger)

    status_state = status_http.DaemonStatusState(
        endpoint=cfg.get("endpoint", "win-local"),
        platform="windows",
        mode=daemon_mode,
        framework_url=url,
    )
    status_srv = status_http.DaemonStatusServer(
        status_state,
        capabilities_fn=lambda: [
            {"name": name, "methods": sorted(info["methods"].keys())}
            for name, info in sorted(CAPABILITIES.items())
            if name != "cap:_daemon"
        ],
        server=server,
        port=status_http.resolve_status_port(cfg, daemon_mode=daemon_mode, default_port=18772),
        on_client_config_update=_on_client_update if daemon_mode == "client" else None,
        log=lambda m: print(m, flush=True),
    ).start()
    if _tray_auto and "cap:desktop.tray" in CAPABILITIES and not server and status_srv.url:
        _client_tray_menu(status_srv.url, cfg.get("endpoint", "win-local"), url)
    print(f"[agent] connecting to {url} …", flush=True)
    try:
        await _connect_loop(conn_target, cfg, backoff_min, backoff_max, stable_after_s, status_state, reconnect_ev, active_ws)
    finally:
        if bridge_task is not None:
            bridge_task.cancel()
            await asyncio.gather(bridge_task, return_exceptions=True)
        status_srv.stop()
        if _tray_auto and "cap:desktop.tray" in CAPABILITIES:
            try:
                CAPABILITIES["cap:desktop.tray"]["methods"]["stop"]({}, {})
            except Exception:
                pass
        if server:
            server.stop()


def _bridge_menu_item(state):
    """The tray switch for the bridge: label shows on / connected / off; a click flips it (providers/pylon share_set)."""
    if state is None:
        return None
    if state.get("connected"):
        label = "Share this PC with AppForge: on (connected)"
    elif state.get("enabled"):
        label = "Share this PC with AppForge: on (connecting%s)" % (
            " - " + state["last_error"][:40] if state.get("last_error") else "")
    else:
        label = "Share this PC with AppForge: off"
    return {"label": label, "op": "providers/pylon/share_set",
            "arg": {"enabled": not state.get("enabled")}, "confirm": True}


def _bridge_target_menu(state, cfg=None):
    """'Share target' submenu: one entry per bridge.targets() (the current one marked); picking one points the bridge
    there and switches sharing on (confirmed first), so an internal-network PC and a public-network PC differ only
    by this choice. More targets: ``bridge.py target add`` / providers/pylon.share_set targets=[...]."""
    if state is None:
        return None
    import bridge as _bridge
    cfg = _bridge.load_config() if cfg is None else cfg
    ts = _bridge.targets(cfg)
    if not ts:
        return None
    cur = state.get("framework_url") or cfg.get("framework_url")
    kids = []
    for t in ts:
        arg = {"enabled": True, "framework_url": t["framework_url"]}
        if t.get("endpoint_id"):
            arg["endpoint_id"] = t["endpoint_id"]
        kids.append({"label": ("* " if t["framework_url"] == cur else "   ") + t["name"],
                     "op": "providers/pylon/share_set", "arg": arg, "confirm": True})
    now = next((t["name"] for t in ts if t["framework_url"] == cur), "none")
    kids.append({"separator": True})
    kids.append({"label": "Manage targets...", "url": "/apps/providers/pylon/"})
    return {"label": "Share target: " + now, "children": kids}


def _update_menu_item(frontend=None):
    """The tray line for the last ai-pylon update (APPFORGE_MULTIUSER_NEXT #19): 'updated to <build>' or 'update to
    <build> failed - rolled back'; opens the frontend's Devices page."""
    try:
        import auto_update
        last = auto_update.last_result()
    except Exception:  # noqa: BLE001
        return None
    if not last or not frontend:
        return None
    when = time.strftime("%m-%d %H:%M", time.localtime(last["at"])) if type(last.get("at")) is int else ""
    label = ("ai-pylon updated to %s %s" if last["result"] == "updated" else
             "ai-pylon update to %s failed - rolled back %s") % (str(last.get("build") or "?")[:20], when)
    return {"label": label.strip(), "url": frontend.rstrip("/") + "/_pylon/devices"}


def _pylon_tray_menu(server, bridge_state=None):
    """Server (full) mode: pylon-server entries in the tray."""
    tray = CAPABILITIES["cap:desktop.tray"]["methods"]
    base = server.http_url
    try:
        items = [
            {"label": "Notifications", "url": base + "/apps/system/notify/"},
            {"label": "Daemon Manager", "url": base + "/apps/platform/daemon_manager/"},
            {"label": "File Sync (HTTP)", "url": base + "/apps/sync/file_sync/"},
            {"label": "Server Connectivity", "url": base + "/apps/system/server_conn/"},
            {"label": "SSH Client", "url": base + "/apps/system/ssh_client/"},
        ]
        if not server.extra_env.get("PYLON_LOCAL_OWNER"):
            items.insert(0, {"label": "Sign in", "url": base + "/_pylon/login"})
        try:
            tgt = _bridge_target_menu(bridge_state)
        except Exception:  # noqa: BLE001
            tgt = None
        if tgt is not None:
            items.append(tgt)
        share = _bridge_menu_item(bridge_state)
        if share is not None:
            items.append(share)
        try:
            import bridge as _bridge
            upd = _update_menu_item(_bridge.load_config().get("frontend"))
        except Exception:  # noqa: BLE001
            upd = None
        if upd is not None:
            items.append(upd)                    # 'ai-pylon updated to <build>' (NEXT #19)
        tray["set_menu"]({"items": items, "section": "server"}, {})  # preserve the app tree
        tray["set_tooltip"]({"text": "pylon-daemon (server, port %d)" % server.port}, {})
        print("[agent] tray: pylon-server menu for %s" % base, flush=True)
    except Exception as exc:  # noqa: BLE001
        print(f"[agent] WARN: tray menu failed: {exc}", flush=True)


def _client_tray_menu(status_url, endpoint, framework_url=""):
    """Client mode: tray points to the daemon's own status page (+ central server if configured)."""
    tray = CAPABILITIES["cap:desktop.tray"]["methods"]
    try:
        items = [{"label": "Daemon Status (Client)", "url": status_url + "/"}]
        if framework_url:
            from urllib.parse import urlsplit
            p = urlsplit(framework_url)
            if p.hostname:
                scheme = "https" if p.scheme == "wss" else "http"
                items.append({"label": f"Central Server ({p.netloc})", "url": f"{scheme}://{p.netloc}/"})
        tray["set_menu"]({"items": items}, {})
        tray["set_tooltip"]({"text": "pylon-daemon (Client Mode: %s)" % endpoint}, {})
        print("[agent] tray: client menu for %s" % status_url, flush=True)
    except Exception as exc:  # noqa: BLE001
        print(f"[agent] WARN: client tray menu failed: {exc}", flush=True)


def _next_backoff(backoff, uptime, since_stable_end, backoff_min, backoff_max, stable_after_s, fast_s=0.5, fast_window_s=60.0):
    """The wait before the next connect. IMPROVE #30: right after a STABLE session ended (the host restarts:
    a framework restart answers again in ~5 s) retry every ``fast_s`` for ``fast_window_s`` instead of the
    exponential 1-2-4-8 s backoff that re-registered the caps several seconds after the host was back;
    a reconnect storm (short sessions, no recent stable one) still backs off exponentially."""
    if since_stable_end <= fast_window_s:
        return min(fast_s, backoff_max)
    if uptime >= stable_after_s:
        return backoff_min
    return min(backoff_max, max(backoff, backoff_min) * 2)


async def _connect_loop(conn_target, cfg, backoff_min, backoff_max, stable_after_s, status_state=None, reconnect_ev=None, active_ws=None):
    import websockets
    backoff = backoff_min
    stable_end = float("-inf")
    while True:
        if reconnect_ev is not None:
            reconnect_ev.clear()
        url = conn_target["url"]
        headers = conn_target["headers"]
        session_start = time.time()
        accepted = False
        try:
            async with serve_mode.ws_connect(websockets.connect, url, headers, max_size=16 * 1024 * 1024) as ws:
                accepted = True
                if active_ws is not None:
                    active_ws["ws"] = ws
                if status_state is not None:
                    status_state.set_connected(url)
                await _serve(ws, cfg, framework_url=url)
            if status_state is not None:
                status_state.set_disconnected()
            print("[agent] channel closed; reconnecting …", flush=True)
        except Exception as exc:  # noqa: BLE001
            if status_state is not None:
                status_state.set_disconnected(f"{type(exc).__name__}: {exc}")
            print(f"[agent] connect failed: {exc}; retrying", flush=True)
        finally:
            if active_ws is not None:
                active_ws["ws"] = None
        if update_runtime.exiting:
            break
        if reconnect_ev is not None and reconnect_ev.is_set():
            backoff = backoff_min
            continue
        uptime = time.time() - session_start
        if uptime >= stable_after_s:
            stable_end = time.time()
        # an ACCEPTED-then-dropped short session (a storm) never takes the fast lane
        backoff = _next_backoff(backoff, uptime, float("inf") if accepted else time.time() - stable_end, backoff_min, backoff_max, stable_after_s,
                                float(cfg.get("reconnect_fast_s", 0.5)), float(cfg.get("reconnect_fast_window_s", 60)))
        if reconnect_ev is not None:
            try:
                await asyncio.wait_for(reconnect_ev.wait(), timeout=backoff)
                backoff = backoff_min
            except asyncio.TimeoutError:
                pass
        else:
            await asyncio.sleep(backoff)


if __name__ == "__main__":
    _stop_edge_on_exit = False
    try:
        # Decide now whether to reap the managed Edge on exit (default: keep it,
        # so a daemon restart reuses it fast; opt in via config/env to reap).
        try:
            _cfg0 = _load_config()
            _stop_edge_on_exit = bool(_cfg0.get("edge_stop_on_exit")) or \
                os.environ.get("PYLON2_EDGE_STOP_ON_EXIT", "").strip().lower() in ("1", "true", "yes")
        except Exception:  # noqa: BLE001
            pass
        asyncio.run(main())
    except KeyboardInterrupt:
        print("[agent] stopped", flush=True)
    finally:
        if _stop_edge_on_exit:
            try:
                import caps._edge_profile as _edge
                _edge.stop()
                print("[agent] managed Edge stopped (edge_stop_on_exit)", flush=True)
            except Exception as exc:  # noqa: BLE001
                print(f"[agent] WARN: could not stop managed Edge: {exc}", flush=True)
