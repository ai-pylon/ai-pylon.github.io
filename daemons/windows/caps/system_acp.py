"""capability: cap:system.acp  (kiro-cli agent on this endpoint).

Endpoint-bound because it runs the LOCAL kiro-cli — the executor lives where the
binary + its session/auth live. The OS DAEMON owns execution; apps call this cap
without knowing where kiro runs (the "kiro plugin" in the llm app is a thin cap
CLIENT, not a process manager).

What moved here (from the llm app's kiro backend):
  * the persistent ``kiro-cli acp`` subprocess driver (JSON-RPC over stdio),
  * a warm DRIVER POOL for parallel one-shot prompts,
  * PINNED (sticky) drivers keyed by ``pool_id`` for concurrent stateful
    multi-turn conversations,
  * LIVE TOKEN STREAMING: the ``prompt`` method accepts an ``emit`` callback
    (the daemon's additive bidirectional-streaming hook) and pushes each ACP
    token chunk as a ``stream`` frame (event="delta") BEFORE the final result.

Methods (def fn(args, ctx[, emit]) -> dict):
  version()                      -> {ok, version}
  status()                       -> {ok, available, version, pool_size,
                                     pool_warm, pool_pinned}
  prompt(message, pool_id?, oneshot?, system?, reset?, timeout?, images?, emit?)
        -> {ok, content, pool_id?, pooled?}   (streams delta frames via emit)
        images: [{mimeType, data(base64)}] — appended as ACP image prompt blocks
        (kiro promptCapabilities.image); the vision/OCR input path.
  release(pool_id?)              -> {ok, released:[...]}   (forget conversation(s); free pinned driver(s))
  conversations()                -> {ok, conversations: {pool_id: {session, profile, at}}, folder}

pool_id prompts go to the SESSION POOL (#18): N warm processes (KIRO_SESSION_POOL_SIZE, default 2) serve any
conversation; a conversation is a kiro session id saved in <folder>/conversations.json (resume it in a terminal with
kiro-cli chat --resume-id <session>). profile 'text' = the tool-less pylon-text agent ('text:' pool_id prefix or
profile=text), 'full' = kiro_default with kiro's own tools. KIRO_SESSION_POOL=0 restores pinned drivers.

Single-user today: ctx.user is informational (the local OS user runs kiro-cli).
"""
from __future__ import annotations

import json
import os
import queue as _queue
import shutil
import subprocess
import threading
import time

_INIT_TIMEOUT = 30
_PROMPT_TIMEOUT = 600


def _env_int(name, default, lo=0, hi=None):
    try:
        v = int(os.environ.get(name, str(default)))
    except (ValueError, TypeError):
        v = default
    v = max(lo, v)
    if hi is not None:
        v = min(hi, v)
    return v


# Pool lifecycle budgets (IMPROVEMENTS #31/#32), all env-overridable:
#   * KIRO_POOL_LEASE_TIMEOUT  — max seconds to WAIT for a free pooled slot
#     (a wedged pool can't block a prompt indefinitely).
#   * KIRO_POOL_PROMPT_TIMEOUT — hard per-prompt budget for a POOLED prompt
#     (one-shot/pinned); 0 = fall back to _PROMPT_TIMEOUT.
#   * KIRO_POOL_IDLE_TTL       — evict a PINNED driver idle longer than this many
#     seconds (0 disables idle eviction). One-shot idle drivers are kept warm.
def _lease_timeout():
    return _env_int("KIRO_POOL_LEASE_TIMEOUT", 120, lo=1)


def _pool_prompt_timeout():
    return _env_int("KIRO_POOL_PROMPT_TIMEOUT", 0, lo=0)


def _idle_ttl():
    return _env_int("KIRO_POOL_IDLE_TTL", 900, lo=0)


def _keep_ids():
    """Pinned pool ids kept warm for good - never idle- or LRU-evicted (daemons/windows #kiro-pool-keep): office/mail_chat
    answers in ~1 s from a warm session vs ~15 s cold. KIRO_POOL_KEEP: comma list ('' = none); default mail-chat."""
    raw = os.environ.get("KIRO_POOL_KEEP")
    return {x.strip() for x in ("mail-chat" if raw is None else raw).split(",") if x.strip()}


def _kiro_bin():
    return (os.environ.get("KIRO_BIN") or os.environ.get("KIRO_CLI")
            or shutil.which("kiro") or shutil.which("kiro-cli") or "")


# --------------------------------------------------------------------------- #
# One kiro-cli ACP subprocess + session.
# --------------------------------------------------------------------------- #
class _Driver:
    def __init__(self, cwd=None):
        self.cwd = cwd             # the session pool runs its processes in one fixed folder (its agents + sessions)
        self.loaded = set()        # session ids this process holds (created or loaded here)
        self.proc = None
        self.alive = False
        self.session = None
        self.id = 0
        self.lock = threading.Lock()
        self.pending = {}
        self.events = []
        self._prompt_lock = threading.Lock()
        self._system_sent = False
        self.usage = {}           # session id -> kiro's last _kiro.dev/metadata (contextUsagePercentage, ...)
        self.compaction = {}      # session id -> kiro's last _kiro.dev/compaction/status {type, summary}

    def _nid(self):
        self.id += 1
        return self.id

    def _send(self, method, params):
        mid = self._nid()
        self.proc.stdin.write((json.dumps({"jsonrpc": "2.0", "id": mid,
                               "method": method, "params": params}) + "\n").encode())
        self.proc.stdin.flush()
        return mid

    def _reader(self):
        f = self.proc.stdout
        while self.alive:
            line = f.readline()
            if not line:
                break
            line = line.strip()
            if not line:
                continue
            try:
                msg = json.loads(line.decode("utf-8", "replace"))
            except Exception:  # noqa: BLE001
                continue
            with self.lock:
                if "id" in msg and ("result" in msg or "error" in msg):
                    self.pending[msg["id"]] = msg
                else:
                    self.events.append(msg)
        self.alive = False

    def _drain(self):
        with self.lock:
            evs, self.events = self.events, []
        for ev in evs:
            if ev.get("method") == "_kiro.dev/metadata":
                self._note_usage(ev.get("params") or {})
            elif ev.get("method") == "_kiro.dev/compaction/status":
                p = ev.get("params") or {}
                if p.get("sessionId"):
                    self.compaction[p["sessionId"]] = {"type": str((p.get("status") or {}).get("type") or ""),
                                                       "summary": p.get("summary") or ""}
        return evs

    def _note_usage(self, p):
        """Kiro reports each session's context fill (contextUsagePercentage, 0-100) in _kiro.dev/metadata
        notifications - at session start, during and after every turn (probed 2026-12-19)."""
        sid, pct = p.get("sessionId"), p.get("contextUsagePercentage")
        if sid and isinstance(pct, (int, float)):
            self.usage[sid] = round(float(pct), 1)

    def context_pct(self, sid):
        self._drain()
        return self.usage.get(sid)

    def compact(self, sid, timeout=180):
        """Kiro's own /compact on session ``sid`` (same session id; kiro replaces the history with a summary).
        _kiro.dev/commands/execute answers at once ('Compacting conversation...'); the work ends with a
        _kiro.dev/compaction/status 'completed' notification (~3 s, probed 2026-12-19). A prompt sent before that
        gets no answer, so this waits for it. -> {ok, context_pct, summary_chars}."""
        with self._prompt_lock:
            self._drain()
            self.compaction.pop(sid, None)
            before = self.usage.get(sid)
            r = self.call("_kiro.dev/commands/execute",
                          {"sessionId": sid, "command": {"command": "compact", "args": {}}}, timeout=60)
            if r.get("success") is False:
                return {"ok": False, "error": "kiro compact: %s" % str(r.get("message") or r)[:200],
                        "error_category": "application"}
            end = time.time() + timeout
            while time.time() < end and self.alive:
                self._drain()
                st = self.compaction.get(sid) or {}
                if st.get("type") and st["type"] != "started":
                    if st["type"] != "completed":
                        return {"ok": False, "error": "kiro compact %s" % st["type"],
                                "error_category": "application"}
                    # the fill kiro reports right after a compaction is not the new one (31.3 -> 30.8, and 10.7 on the
                    # next turn - probed 2026-12-19): the real value arrives with the next prompt. Kiro keeps the most
                    # recent part verbatim (settings compaction.excludeContextWindowPercent / excludeMessages).
                    self.usage.pop(sid, None)
                    return {"ok": True, "context_pct_before": before, "context_pct": None,
                            "summary_chars": len(st.get("summary") or "")}
                time.sleep(0.1)
            return {"ok": False, "error": "kiro compact: no completion in %d s" % timeout,
                    "error_category": "unavailable"}

    @staticmethod
    def _extract(params):
        """Pull assistant text out of an ACP session/update event."""
        u = params.get("update") or params
        for key in ("content", "text"):
            v = u.get(key)
            if isinstance(v, str) and v:
                return v
        chunk = u.get("agentMessageChunk") or u.get("agent_message_chunk")
        if isinstance(chunk, dict):
            c = chunk.get("content") or chunk.get("text")
            if isinstance(c, dict):
                return c.get("text", "")
            if isinstance(c, str):
                return c
        c = u.get("content")
        if isinstance(c, dict):
            return c.get("text", "")
        return ""

    @classmethod
    def _classify(cls, params):
        """(kind, text) of an ACP session/update event: kind 'message' = the ANSWER text (agent_message_chunk),
        'thought' = the model's THINKING (agent_thought_chunk - kiro streams a first-person summary of it), '' = not
        text for the reply (tool_call / tool_call_update / plan / an echoed user chunk ...). Without a
        ``sessionUpdate`` kind (an older shape) the event is treated as answer text, as before. Mixing the thoughts
        into the answer made a long tool turn's reply read as 'I'm weighing ... I'm about to emit ...'."""
        u = params.get("update") or params
        kind = str(u.get("sessionUpdate") or "")
        if not kind:
            return "message", cls._extract(params)
        k = kind.lower().replace("_", "")
        if "thought" in k or "reasoning" in k:
            label = "thought"
        elif "agentmessage" in k:
            label = "message"
        else:
            return "", ""
        c = u.get("content")
        if isinstance(c, dict):
            text = c.get("text") or ""
        elif isinstance(c, str):
            text = c
        else:
            text = u.get("text") if isinstance(u.get("text"), str) else ""
        return label, text or ""

    def _wait(self, mid, timeout):
        end = time.time() + timeout
        while time.time() < end:
            with self.lock:
                if mid in self.pending:
                    return self.pending.pop(mid)
            time.sleep(0.03)
        return None

    def start(self):
        binp = _kiro_bin()
        if not binp:
            raise RuntimeError("kiro-cli not found on PATH (set KIRO_BIN)")
        cmd = [binp, "acp", "--trust-all-tools"]
        kwargs = {"env": dict(os.environ)}
        if os.name == "nt":
            si = subprocess.STARTUPINFO()
            si.dwFlags |= subprocess.STARTF_USESHOWWINDOW
            kwargs["startupinfo"] = si
            kwargs["creationflags"] = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        if self.cwd:
            kwargs["cwd"] = self.cwd
        self.proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                     stderr=subprocess.DEVNULL if self.cwd else subprocess.PIPE, bufsize=0, **kwargs)
        self.alive = True
        threading.Thread(target=self._reader, daemon=True).start()
        if not self._initialize():
            raise RuntimeError("ACP initialize failed")
        if not self.cwd:                     # the session pool opens sessions on demand (new / load)
            self._open_session()

    def call(self, method, params, timeout=_INIT_TIMEOUT):
        """One JSON-RPC request -> its result; raises on an error or no answer."""
        res = self._wait(self._send(method, params), timeout)
        if res is None:
            raise RuntimeError("%s: no answer" % method)
        if "error" in res:
            raise RuntimeError("%s: %s" % (method, str(res["error"])[:200]))
        return res.get("result") or {}

    def new_session(self, mode=None, cwd=None):
        """A new conversation in this process (in ``mode`` = a kiro agent, e.g. pylon-text) -> its session id. ``cwd``:
        the session's working folder (ACP takes one per session; office/teams_chat #26 - a workspace-bound channel)."""
        r = self.call("session/new", {"cwd": cwd or self.cwd or os.getcwd(), "mcpServers": []})
        sid = r.get("sessionId")
        if isinstance(r.get("models"), dict):
            global _MODELS
            _MODELS = r["models"]                # what kiro offers (availableModels, currentModelId): the models cap
        if not sid:
            raise RuntimeError("session/new: no session id")
        if mode and (r.get("modes") or {}).get("currentModeId") != mode:
            self.set_mode(sid, mode)
        self.loaded.add(sid)
        return sid

    def load_session(self, sid, mode=None, cwd=None):
        """Bring a saved conversation into this process (ACP session/load; kiro saves sessions itself)."""
        self.call("session/load", {"sessionId": sid, "cwd": cwd or self.cwd or os.getcwd(), "mcpServers": []}, timeout=60)
        self._drain()                        # the replayed history arrives as session/update events: not an answer
        if mode:
            self.set_mode(sid, mode)
        self.loaded.add(sid)

    def set_mode(self, sid, mode):
        self.call("session/set_mode", {"sessionId": sid, "modeId": mode})

    def set_model(self, sid, model):
        """The session's model (kiro's availableModels: auto, claude-sonnet-..., ...) - office/teams_chat /model."""
        self.call("session/set_model", {"sessionId": sid, "modelId": model})

    def _initialize(self):
        mid = self._send("initialize", {"protocolVersion": 1,
                         "clientCapabilities": {"fs": {"readTextFile": False,
                                                       "writeTextFile": False}}})
        return self._wait(mid, _INIT_TIMEOUT) is not None

    def _open_session(self):
        mid = self._send("session/new", {"cwd": os.getcwd(), "mcpServers": []})
        res = self._wait(mid, _INIT_TIMEOUT)
        if res and "result" in res:
            self.session = (res["result"] or {}).get("sessionId")

    def prompt(self, text, emit=None, timeout=_PROMPT_TIMEOUT, images=None, session=None):
        """Run one prompt; stream each token chunk via emit('delta', {'text':..})
        if given. Returns {ok, content}. Serialized per driver.

        ``images`` (optional) is a list of {mimeType, data(base64)} blocks
        appended to the ACP prompt as `{"type":"image",...}` content parts —
        kiro-cli advertises promptCapabilities.image, so this is how an image
        reaches the model (e.g. OCR / describe)."""
        with self._prompt_lock:
            sid = session or self.session
            if not sid:
                return {"ok": False, "error": "no kiro session", "error_category": "unavailable"}
            self._drain()
            parts = [{"type": "text", "text": text}]
            for im in (images or []):
                if isinstance(im, dict) and im.get("data"):
                    parts.append({"type": "image",
                                  "mimeType": im.get("mimeType") or "image/png",
                                  "data": im["data"]})
            mid = self._send("session/prompt",
                             {"sessionId": sid, "prompt": parts})
            chunks = []
            thoughts = []
            end = time.time() + timeout

            def collect():
                for ev in self._drain():
                    kind, t = self._classify(ev.get("params", {}) or {})
                    if not t:
                        continue
                    if kind == "thought":
                        # the model's thinking: NOT the answer - streamed as 'reason' (a UI shows it collapsed)
                        thoughts.append(t)
                        if emit:
                            try:
                                emit("reason", {"text": t, "stream": True})
                            except Exception:  # noqa: BLE001
                                pass
                        continue
                    if kind != "message":
                        continue
                    chunks.append(t)
                    if emit:
                        try:
                            emit("delta", {"text": t})
                        except Exception:  # noqa: BLE001
                            pass

            def _result():
                out = {"ok": True, "content": "".join(chunks).strip()}
                if thoughts:
                    out["reasoning"] = "".join(thoughts).strip()
                if self.usage.get(sid) is not None:
                    out["context_pct"] = self.usage[sid]     # how full this session's context is (0-100)
                return out

            while time.time() < end:
                collect()
                with self.lock:
                    done = mid in self.pending
                if done:
                    self.pending.pop(mid, None)
                    grace = time.time() + 1.5
                    last = -1
                    while time.time() < grace:
                        collect()
                        if len(chunks) + len(thoughts) == last:
                            break
                        last = len(chunks) + len(thoughts)
                        time.sleep(0.08)
                    collect()
                    return _result()
                if not self.alive:
                    return _result()
                time.sleep(0.05)
            collect()
            return _result()

    def stop(self):
        self.alive = False
        proc = self.proc
        if not proc:
            return
        try:
            proc.terminate()
        except Exception:  # noqa: BLE001
            return

        def reap():
            # kiro-cli acp did not always exit on SIGTERM: remote had 7 live processes (8 GB) for a pool of 4, the extra
            # ones dropped from the pool but still running (TEAMS_PYLON_NEXT #32) - kill it if it is still there in 5 s
            try:
                proc.wait(timeout=5)
            except Exception:  # noqa: BLE001
                try:
                    proc.kill()
                    proc.wait(timeout=5)
                except Exception:  # noqa: BLE001
                    pass
        threading.Thread(target=reap, name="kiro-reap", daemon=True).start()

    def reset_session(self):
        try:
            self._open_session()
        except Exception:  # noqa: BLE001
            return False
        self._system_sent = False
        with self.lock:
            self.events = []
            self.pending = {}
        return bool(self.session)


# --------------------------------------------------------------------------- #
# Singleton (interactive/default) + warm pool (one-shot + pinned).
# --------------------------------------------------------------------------- #
_LOCK = threading.Lock()
_DRIVER = None


def _driver(start=True):
    global _DRIVER
    with _LOCK:
        if _DRIVER is not None and _DRIVER.alive:
            return _DRIVER
        if not start:
            return None
        _DRIVER = _Driver()
    try:
        _DRIVER.start()
    except Exception as exc:  # noqa: BLE001
        print(f"[acp] kiro start failed: {exc}", flush=True)
        with _LOCK:
            _DRIVER = None
        return None
    return _DRIVER


def _pool_size():
    try:
        n = int(os.environ.get("KIRO_POOL_SIZE", "3"))
    except ValueError:
        n = 3
    return max(0, min(n, 8))


_POOL_LOCK = threading.Lock()
_POOL = None


class _Pool:
    """Bounded pool of warm _Driver processes. One-shot (idle queue) + pinned
    (sticky, keyed by pool_id) share one capacity (``size``)."""

    def __init__(self, size):
        self.size = size
        self._idle = _queue.Queue()
        self._pinned = {}
        self._pinned_ts = {}      # pool_id -> last-use epoch (for idle-TTL eviction)
        self._busy = {}           # pool_id -> prompts running on it (never evicted while > 0)
        self._created = 0
        self._cv = threading.Condition()

    def _spawn(self):
        d = _Driver()
        d.start()
        return d

    def lease(self, timeout=None):
        if timeout is None:
            timeout = _lease_timeout()
        try:
            d = self._idle.get_nowait()
            if d.alive and d.session:
                return d
            try:
                d.stop()
            except Exception:  # noqa: BLE001
                pass
            with self._cv:
                self._created -= 1
        except _queue.Empty:
            pass
        with self._cv:
            make = self._created < self.size
            if make:
                self._created += 1
        if make:
            try:
                return self._spawn()
            except Exception as exc:  # noqa: BLE001
                with self._cv:
                    self._created -= 1
                raise exc
        d = self._idle.get(timeout=timeout)
        if not (d.alive and d.session):
            try:
                d.stop()
            except Exception:  # noqa: BLE001
                pass
            with self._cv:
                self._created -= 1
            return self._spawn()
        return d

    def release(self, d, healthy=True):
        if d is None:
            return
        if healthy and d.alive and d.reset_session():
            self._idle.put(d)
            return
        try:
            d.stop()
        except Exception:  # noqa: BLE001
            pass
        with self._cv:
            self._created = max(0, self._created - 1)

    def pinned(self, pool_id, timeout=None):
        if timeout is None:
            timeout = _lease_timeout()
        # Reclaim any pinned driver idle past the TTL before we weigh capacity —
        # a long-idle sticky driver shouldn't hold a slot forever.
        self.evict_idle()
        with self._cv:
            d = self._pinned.get(pool_id)
            if d is not None and d.alive and d.session:
                self._pinned_ts[pool_id] = time.time()
                self._busy[pool_id] = self._busy.get(pool_id, 0) + 1    # released by touch_pinned
                return d
            if d is not None:
                try:
                    d.stop()
                except Exception:  # noqa: BLE001
                    pass
                self._pinned.pop(pool_id, None)
                self._pinned_ts.pop(pool_id, None)
                self._created = max(0, self._created - 1)
            at_cap = self._created >= self.size
            if not at_cap:
                self._created += 1
        if at_cap:
            # IMPROVEMENTS_NEXT #9: a full pool used to refuse a NEW pool_id until someone released one by hand.
            # Free a slot in order: a warm one-shot driver; else the LEAST-recently-used pinned driver that is not
            # mid-prompt and idle >= KIRO_POOL_EVICT_MIN_IDLE (default 30 s); else wait for a one-shot release.
            idle = None
            try:
                idle = self._idle.get_nowait()
            except _queue.Empty:
                if self._evict_lru_pinned(exclude=pool_id):
                    idle = True
            if idle is None:
                try:
                    idle = self._idle.get(timeout=timeout)
                except _queue.Empty:
                    raise RuntimeError("kiro pool at capacity (%d, all pinned drivers busy); no slot for pool_id %r"
                                       % (self.size, pool_id))
            if idle is not True:
                try:
                    idle.stop()
                except Exception:  # noqa: BLE001
                    pass
        try:
            nd = self._spawn()
        except Exception as exc:  # noqa: BLE001
            with self._cv:
                if not at_cap:
                    self._created = max(0, self._created - 1)
            raise exc
        with self._cv:
            self._pinned[pool_id] = nd
            self._pinned_ts[pool_id] = time.time()
            self._busy[pool_id] = self._busy.get(pool_id, 0) + 1        # released by touch_pinned
        return nd

    def _evict_lru_pinned(self, exclude=None):
        """Stop the least-recently-used pinned driver that is not mid-prompt and has been idle at least
        KIRO_POOL_EVICT_MIN_IDLE seconds; its slot passes to the caller (the created count is unchanged).
        -> the evicted pool_id or None."""
        min_idle = _env_int("KIRO_POOL_EVICT_MIN_IDLE", 30, lo=0)
        now = time.time()
        with self._cv:
            keep = _keep_ids()
            cands = sorted((ts, pid) for pid, ts in self._pinned_ts.items()
                           if pid != exclude and pid not in keep and not self._busy.get(pid) and now - ts >= min_idle)
            if not cands:
                return None
            pid = cands[0][1]
            d = self._pinned.pop(pid, None)
            self._pinned_ts.pop(pid, None)
        if d is not None:
            print("[acp] pool full: evicted the idle pinned driver %r (LRU)" % pid, flush=True)
            try:
                d.stop()
            except Exception:  # noqa: BLE001
                pass
        return pid

    def touch_pinned(self, pool_id):
        """The prompt finished: mark the pinned driver as just-used (resets its idle clock) and not busy."""
        with self._cv:
            if self._busy.get(pool_id):
                self._busy[pool_id] -= 1
                if not self._busy[pool_id]:
                    self._busy.pop(pool_id, None)
            if pool_id in self._pinned:
                self._pinned_ts[pool_id] = time.time()

    def evict_idle(self):
        """Stop + drop any PINNED driver idle longer than KIRO_POOL_IDLE_TTL.
        Returns the list of evicted pool_ids. No-op when the TTL is 0."""
        ttl = _idle_ttl()
        if ttl <= 0:
            return []
        now = time.time()
        victims = []
        keep = _keep_ids()
        with self._cv:
            for pid, ts in list(self._pinned_ts.items()):
                if now - ts > ttl and not self._busy.get(pid) and pid not in keep:
                    victims.append(pid)
            for pid in victims:
                d = self._pinned.pop(pid, None)
                self._pinned_ts.pop(pid, None)
                if d is not None:
                    self._created = max(0, self._created - 1)
                    try:
                        d.stop()
                    except Exception:  # noqa: BLE001
                        pass
        return victims

    def release_pinned(self, pool_id):
        with self._cv:
            d = self._pinned.pop(pool_id, None)
            self._pinned_ts.pop(pool_id, None)
            if d is not None:
                self._created = max(0, self._created - 1)
        if d is not None:
            try:
                d.stop()
            except Exception:  # noqa: BLE001
                pass
        return d is not None

    def pinned_ids(self):
        with self._cv:
            return list(self._pinned.keys())

    def drain(self):
        while True:
            try:
                d = self._idle.get_nowait()
            except _queue.Empty:
                break
            try:
                d.stop()
            except Exception:  # noqa: BLE001
                pass
        with self._cv:
            for d in self._pinned.values():
                try:
                    d.stop()
                except Exception:  # noqa: BLE001
                    pass
            self._pinned.clear()
            self._pinned_ts.clear()
            self._busy.clear()
            self._created = 0


# --------------------------------------------------------------------------- #
# Session pool (daemons/windows #18): pool_id conversations are kiro SESSIONS, not processes.
# --------------------------------------------------------------------------- #
_TEXT_AGENT = {"name": "pylon-text", "tools": [], "allowedTools": [], "resources": [], "includeMcpJson": False,
               "prompt": ("You have none of Kiro's own tools (no files, no shell, no web). When the conversation "
                          "describes tools (e.g. Pylon's tool catalog), use only those, exactly as it explains.")}
PROFILES = {"text": "pylon-text", "full": "kiro_default"}


def _session_pool_size():
    return _env_int("KIRO_SESSION_POOL_SIZE", 2, lo=0, hi=8)


def _session_ttl_s():
    return _env_int("KIRO_SESSION_TTL_DAYS", 30, lo=1) * 86400


def _session_root():
    root = os.environ.get("KIRO_SESSION_POOL_DIR") or os.path.join(
        os.environ.get("LOCALAPPDATA") or os.path.expanduser("~"), "pylon", "kiro-session-pool")
    agents = os.path.join(root, ".kiro", "agents")
    os.makedirs(agents, exist_ok=True)
    p = os.path.join(agents, "pylon-text.json")
    try:
        with open(p, encoding="utf-8") as f:
            same = json.load(f) == _TEXT_AGENT
    except (OSError, ValueError):
        same = False
    if not same:
        with open(p, "w", encoding="utf-8") as f:
            json.dump(_TEXT_AGENT, f, indent=2)
    return root


def profile_of(pool_id, profile=None):
    """'text' (the tool-less pylon-text agent) or 'full' (kiro_default, kiro's own tools): an explicit profile, else
    a 'text:' prefix on the pool_id, else full (what pinned drivers did before)."""
    if profile in PROFILES:
        return profile
    return "text" if str(pool_id or "").startswith("text:") else "full"


_MODELS = {}          # kiro's model list from the last session/new: {currentModelId, availableModels}
_HOLD_WAIT_S = float(os.environ.get("KIRO_POOL_HOLD_WAIT_S", "20"))   # wait this long for the process holding a session
_SPARE_IDLE_S = 20.0                                                 # a spare session goes only to a process idle this long


class _SessionPool:
    """N warm kiro processes, any of which serves any conversation. A conversation = a pool_id -> a kiro session id
    (saved in conversations.json, so it survives restarts and can be resumed in a terminal with kiro-cli chat
    --resume-id). A prompt takes the process that already holds its session, else any free one (session/load: ~0.2 s
    in the same process, ~3 s in another - probed 2026-12-18), else waits in a FIFO queue. One prompt per
    conversation at a time."""

    def __init__(self, size, root):
        self.size, self.root = size, root
        self._drivers = []
        self._busy = set()
        self._spawning = 0
        self._cv = threading.Condition()
        self._conv_locks = {}
        self._spares = []                # [(driver, session id, mode)]: pre-created sessions (office/teams_chat #34)
        self._reg_path = os.path.join(root, "conversations.json")
        threading.Thread(target=self._idle_loop, name="kiro-pool-idle-stop", daemon=True).start()
        try:
            with open(self._reg_path, encoding="utf-8") as f:
                self._reg = json.load(f)
        except (OSError, ValueError):
            self._reg = {}
        self._expire()

    def _save(self):
        tmp = self._reg_path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(self._reg, f, indent=1)
        os.replace(tmp, self._reg_path)

    def _expire(self):
        now = time.time()
        old = [k for k, v in self._reg.items() if now - float(v.get("at") or 0) > _session_ttl_s()]
        for k in old:
            self._reg.pop(k, None)
        if old:
            self._save()

    def _conv_lock(self, pool_id):
        with self._cv:
            return self._conv_locks.setdefault(pool_id, threading.Lock())

    def _acquire(self, sid, timeout):
        """A free live process (preferring the one that holds ``sid``); spawns up to ``size``; else waits (FIFO by
        the condition's wake order) up to ``timeout``."""
        deadline = time.time() + timeout
        hold_until = time.time() + _HOLD_WAIT_S
        with self._cv:
            while True:
                self._drivers = [d for d in self._drivers if d.alive or d in self._busy]
                free = [d for d in self._drivers if d.alive and d not in self._busy]
                pick = next((d for d in free if sid and sid in d.loaded), None)
                holder_busy = bool(sid) and pick is None and any(d.alive and sid in d.loaded for d in self._busy)
                if pick is None and holder_busy and time.time() < hold_until:
                    # the process that holds this conversation is busy for a moment (another prompt, a spare
                    # session being made): wait for it - kiro locks an open session, so loading it into another
                    # process fails and the conversation would restart empty (seen 2026-12-19 in VIS rounds)
                    self._cv.wait(min(0.5, max(0.05, hold_until - time.time())))
                    continue
                pick = pick or (free[0] if free else None)
                if pick is not None:
                    self._busy.add(pick)
                    pick.last_used = time.time()
                    return pick
                if len(self._drivers) + self._spawning < self.size:
                    self._spawning += 1
                    break
                left = deadline - time.time()
                if left <= 0:
                    raise RuntimeError("kiro session pool busy (%d processes); retry" % self.size)
                self._cv.wait(left)
        try:
            d = _Driver(cwd=self.root)
            d.start()
        finally:
            with self._cv:
                self._spawning -= 1
        with self._cv:
            self._drivers.append(d)
            self._busy.add(d)
        return d

    def _release(self, d):
        with self._cv:
            self._busy.discard(d)
            self._cv.notify()

    # ---- spare sessions (office/teams_chat #34): a new conversation takes a session made in advance, so it does not
    # pay session/new (+ a cold process) inside the answer. KIRO_SPARE_SESSIONS=0 turns it off.
    def _spare_take(self, mode):
        with self._cv:
            for i, (d, sid, m) in enumerate(self._spares):
                if m == mode and d.alive and d not in self._busy:
                    self._spares.pop(i)
                    self._busy.add(d)
                    d.last_used = time.time()
                    return d, sid
            self._spares = [x for x in self._spares if x[0].alive]
        return None

    def _spare_fill(self, mode):
        """Make one spare session for ``mode`` in the background, in a process nobody used for the last
        _SPARE_IDLE_S (or a new one): never in the process a conversation is still talking to."""
        if os.environ.get("KIRO_SPARE_SESSIONS", "1") == "0":
            return

        def run():
            time.sleep(_SPARE_IDLE_S)
            with self._cv:
                if any(m == mode and d.alive for d, _s, m in self._spares):
                    return
                now = time.time()
                idle = [d for d in self._drivers if d.alive and d not in self._busy
                        and now - getattr(d, "last_used", 0) >= _SPARE_IDLE_S]
                if idle:
                    d = min(idle, key=lambda x: getattr(x, "last_used", 0))
                    self._busy.add(d)
                    d.last_used = now
                elif len(self._drivers) + self._spawning < self.size:
                    d = None
                    self._spawning += 1
                else:
                    return
            if d is None:                            # a NEW process for the spare (the pool may still grow)
                try:
                    d = _Driver(cwd=self.root)
                    d.start()
                except Exception:  # noqa: BLE001
                    with self._cv:
                        self._spawning -= 1
                    return
                with self._cv:
                    self._spawning -= 1
                    self._drivers.append(d)
                    self._busy.add(d)
                    d.last_used = time.time()
            try:
                sid = d.new_session(mode)
                with self._cv:
                    self._spares.append((d, sid, mode))
            except Exception:  # noqa: BLE001
                d.stop()
            finally:
                self._release(d)
        threading.Thread(target=run, name="kiro-spare-session", daemon=True).start()

    def prewarm(self, pool_id, profile="full"):
        """Load a conversation's session into a free process before its prompt arrives (office/teams_chat #38), or
        make a spare session for a new one. Never waits for a busy conversation."""
        mode = PROFILES[profile]
        conv = dict(self._reg.get(pool_id) or {})
        if not conv.get("session") or conv.get("profile") != profile:
            self._spare_fill(mode)
            return {"ok": True, "state": "spare"}
        with self._cv:
            if any(conv["session"] in d.loaded for d in self._drivers if d.alive):
                return {"ok": True, "state": "loaded"}
        lock = self._conv_lock(pool_id)
        if not lock.acquire(blocking=False):
            return {"ok": True, "state": "busy"}
        try:
            d = self._acquire(conv["session"], 5)
            try:
                if conv["session"] not in d.loaded:
                    d.load_session(conv["session"], mode, conv.get("cwd"))
            except Exception as exc:  # noqa: BLE001
                d.stop()
                return {"ok": False, "error": "prewarm: %s" % str(exc)[:160]}
            finally:
                self._release(d)
            return {"ok": True, "state": "loaded"}
        except RuntimeError as exc:
            return {"ok": True, "state": "pool busy: %s" % str(exc)[:80]}
        finally:
            lock.release()

    def prompt(self, pool_id, message, profile="full", system="", reset=False, emit=None, timeout=_PROMPT_TIMEOUT,
               images=None, cwd=None, model=None):
        mode = PROFILES[profile]
        cwd = cwd if cwd and os.path.isdir(str(cwd)) else None
        lock = self._conv_lock(pool_id)
        if not lock.acquire(timeout=_lease_timeout()):
            return {"ok": False, "error": "conversation %r is busy with another prompt" % pool_id,
                    "error_category": "unavailable"}
        try:
            conv = dict(self._reg.get(pool_id) or {})
            if reset or conv.get("profile") != profile or (conv.get("cwd") or None) != cwd:
                conv = {}
            spare = self._spare_take(mode) if not conv.get("session") and not cwd else None
            fresh = not conv.get("session")
            if spare is not None:
                d = spare[0]
                conv = {"session": spare[1], "profile": profile, "created": int(time.time()), "spare": True}
            else:
                d = self._acquire(conv.get("session"), _lease_timeout())
            note = None
            try:
                if not conv.get("session"):
                    conv = {"session": d.new_session(mode, cwd), "profile": profile, "created": int(time.time())}
                elif conv["session"] not in d.loaded:
                    try:
                        d.load_session(conv["session"], mode, cwd)
                    except Exception as exc:  # noqa: BLE001 - the saved session is gone: a fresh one (said so)
                        note = "the earlier conversation could not be loaded (%s); a new one started" % str(exc)[:120]
                        conv = {"session": d.new_session(mode, cwd), "profile": profile, "created": int(time.time())}
                if cwd:
                    conv["cwd"] = cwd
                want = model or conv.get("model")
                ids = {x.get("modelId") for x in (_MODELS.get("availableModels") or [])}
                if want and ids and want not in ids:
                    note = "model %r is not one of kiro's models; the session's model is kept" % want
                    want = None
                if want and (want != conv.get("model") or conv["session"] not in getattr(d, "_model_set", set())):
                    try:
                        d.set_model(conv["session"], want)      # a model per conversation (kept across loads)
                        if not hasattr(d, "_model_set"):
                            d._model_set = set()
                        d._model_set.add(conv["session"])
                        conv["model"] = want
                    except Exception as exc:  # noqa: BLE001 - never break the prompt on a model switch
                        note = "the model was not switched (%s)" % str(exc)[:100]
                text = message
                if system and not conv.get("system_sent"):
                    text = system.strip() + "\n\n" + message
                    conv["system_sent"] = True
                r = d.prompt(text, emit=emit, timeout=timeout, images=images, session=conv["session"])
            except Exception as exc:  # noqa: BLE001 - a broken process: drop it, the next prompt spawns another
                d.stop()
                return {"ok": False, "error": "kiro session pool: %s" % str(exc)[:200], "error_category": "application"}
            finally:
                self._release(d)
            if fresh and not cwd:
                self._spare_fill(mode)           # the next new conversation finds one ready
            conv["at"] = int(time.time())
            if isinstance(r, dict) and r.get("context_pct") is not None:
                conv["context_pct"] = r["context_pct"]
            with self._cv:
                self._reg[pool_id] = conv
                self._save()
            if isinstance(r, dict):
                r.update(pool_id=pool_id, session=conv["session"], profile=profile)
                if note:
                    r["note"] = note
            return r
        finally:
            lock.release()

    def compact(self, pool_id):
        """Compact a conversation in place (kiro /compact; the pool_id keeps its session id)."""
        lock = self._conv_lock(pool_id)
        if not lock.acquire(timeout=_lease_timeout()):
            return {"ok": False, "error": "conversation %r is busy with another prompt" % pool_id,
                    "error_category": "unavailable"}
        try:
            conv = dict(self._reg.get(pool_id) or {})
            if not conv.get("session"):
                return {"ok": False, "error": "no conversation %r" % pool_id, "error_category": "application"}
            d = self._acquire(conv["session"], _lease_timeout())
            try:
                if conv["session"] not in d.loaded:
                    d.load_session(conv["session"], PROFILES.get(conv.get("profile") or "full"), conv.get("cwd"))
                r = d.compact(conv["session"])
            except Exception as exc:  # noqa: BLE001 - a broken process: drop it
                d.stop()
                return {"ok": False, "error": "kiro session pool: %s" % str(exc)[:200], "error_category": "application"}
            finally:
                self._release(d)
            if r.get("ok"):
                conv.update(context_pct=r.get("context_pct"), compacted=int(time.time()),
                            compactions=int(conv.get("compactions") or 0) + 1)
                with self._cv:
                    self._reg[pool_id] = conv
                    self._save()
            r.update(pool_id=pool_id, session=conv["session"])
            return r
        finally:
            lock.release()

    def forget(self, pool_id=None):
        with self._cv:
            ids = [pool_id] if pool_id else list(self._reg)
            gone = [i for i in ids if self._reg.pop(i, None) is not None]
            self._save()
        return gone

    def conversations(self):
        with self._cv:
            return {k: {"session": v.get("session"), "profile": v.get("profile"), "at": v.get("at"),
                        "context_pct": v.get("context_pct"), "compacted": v.get("compacted")}
                    for k, v in self._reg.items()}

    def idle_stop(self, idle_s=None, keep=None, now=None):
        """Stop processes idle longer than KIRO_POOL_IDLE_STOP_S (default 1800; 0 = never), keeping the KIRO_POOL_KEEP_WARM
        (default 1) most recently used ones and every process holding a spare session (TEAMS_PYLON_NEXT #32: remote's
        4 processes held 0.3-1.6 GB each all day). A stopped one starts again on demand (_acquire). -> stopped count."""
        idle_s = _env_int("KIRO_POOL_IDLE_STOP_S", 1800, lo=0) if idle_s is None else idle_s
        keep = _env_int("KIRO_POOL_KEEP_WARM", 1, lo=0) if keep is None else keep
        if idle_s <= 0:
            return 0
        now = time.time() if now is None else now
        with self._cv:
            alive = sorted([d for d in self._drivers if d.alive], key=lambda d: -getattr(d, "last_used", 0))
            spare = {id(d) for d, _s, _m in self._spares}
            stop = [d for d in alive[keep:] if d not in self._busy and id(d) not in spare
                    and now - getattr(d, "last_used", 0) > idle_s]
            self._drivers = [d for d in self._drivers if d not in stop]
        for d in stop:
            try:
                d.stop()
            except Exception:  # noqa: BLE001
                pass
        return len(stop)

    def _idle_loop(self):
        while True:
            time.sleep(60)
            try:
                self.idle_stop()
            except Exception:  # noqa: BLE001 - the janitor never dies
                pass

    def drain(self):
        with self._cv:
            ds, self._drivers = list(self._drivers), []
            self._spares = []
        for d in ds:
            try:
                d.stop()
            except Exception:  # noqa: BLE001
                pass
        return len(ds)


_SPOOL = None


def _session_pool():
    """The session pool, or None when disabled (KIRO_SESSION_POOL_SIZE=0 or KIRO_SESSION_POOL=0: pinned drivers)."""
    global _SPOOL
    if _session_pool_size() == 0 or os.environ.get("KIRO_SESSION_POOL", "1") == "0":
        return None
    with _POOL_LOCK:
        if _SPOOL is None:
            _SPOOL = _SessionPool(_session_pool_size(), _session_root())
        return _SPOOL


def _pool():
    global _POOL
    if _pool_size() == 0:
        return None
    with _POOL_LOCK:
        if _POOL is None:
            _POOL = _Pool(_pool_size())
        return _POOL


def on_unload():
    """IMPROVEMENTS_NEXT #8: the daemon calls this BEFORE it hot-reloads this module (cap:_daemon reload_cap).
    A reload re-executes the module, so `_POOL` / `_DRIVER` start as None again and every kiro-cli process of the
    old pool + the singleton used to be orphaned (16 kiro processes after one reload). Stop them all cleanly;
    the new module re-warms lazily. -> {stopped_pool, stopped_singleton}."""
    global _POOL, _DRIVER, _SPOOL
    n = 0
    with _POOL_LOCK:
        p, _POOL = _POOL, None
        sp, _SPOOL = _SPOOL, None
    if sp is not None:
        try:
            n += sp.drain()
        except Exception:  # noqa: BLE001
            pass
    if p is not None:
        try:
            n = p._created
            p.drain()
        except Exception:  # noqa: BLE001
            pass
    single = False
    with _LOCK:
        d, _DRIVER = _DRIVER, None
    if d is not None:
        try:
            d.stop()
            single = True
        except Exception:  # noqa: BLE001
            pass
    return {"ok": True, "stopped_pool": n, "stopped_singleton": single}


# --------------------------------------------------------------------------- #
# Capability methods.
# --------------------------------------------------------------------------- #
def version(args, ctx):
    binp = _kiro_bin()
    if not binp:
        return {"ok": False, "error": "kiro-cli not found", "error_category": "unavailable"}
    try:
        p = subprocess.run([binp, "--version"], capture_output=True, timeout=15)
        return {"ok": True, "version": (p.stdout or p.stderr).decode("utf-8", "replace").strip()}
    except Exception as exc:  # noqa: BLE001
        return {"ok": False, "error": str(exc), "error_category": "unavailable"}


def status(args, ctx):
    binp = _kiro_bin()
    st = {"ok": True, "available": bool(binp), "bin": binp or None,
          "pool_size": _pool_size(),
          "idle_ttl": _idle_ttl(), "lease_timeout": _lease_timeout(),
          "prompt_timeout": _pool_prompt_timeout() or _PROMPT_TIMEOUT}
    if _POOL is not None:
        # Opportunistically reclaim idle-expired pins so the reported counts are
        # live, then surface warm (idle+pinned created) + the pinned id list.
        try:
            _POOL.evict_idle()
        except Exception:  # noqa: BLE001
            pass
        st["pool_warm"] = _POOL._created
        st["pool_idle"] = _POOL._idle.qsize()
        st["pool_pinned"] = _POOL.pinned_ids()
    else:
        # No pool instantiated yet — report zeros (not null) so callers can render
        # the pool panel without a live lease first.
        st["pool_warm"] = 0
        st["pool_idle"] = 0
        st["pool_pinned"] = []
    with _LOCK:
        st["singleton_ready"] = bool(_DRIVER and _DRIVER.alive and _DRIVER.session)
    sp = _SPOOL
    st["session_pool"] = ({"size": sp.size, "warm": len([d for d in sp._drivers if d.alive]), "busy": len(sp._busy),
                           "conversations": len(sp._reg)} if sp is not None else
                          {"size": _session_pool_size(), "warm": 0, "busy": 0, "conversations": None})
    return st


def prompt(args, ctx, emit=None):
    """Run a kiro prompt. Streams token chunks via emit('delta',{'text':..}).

    Routing:
      * pool_id   -> a PINNED warm driver, STATEFUL across calls (multi-turn).
      * oneshot   -> a POOLED warm driver, fresh session, recycled after (sweeps).
      * else      -> the stateful SINGLETON (interactive default).
    ``system`` is prepended once per driver; ``reset`` starts a fresh session."""
    message = (args.get("message") or args.get("text") or "").strip()
    if not message:
        return {"ok": False, "error": "message required", "error_category": "application"}
    system = args.get("system") or ""
    reset = bool(args.get("reset"))
    pool_id = args.get("pool_id")
    oneshot = bool(args.get("oneshot"))
    images = args.get("images") or None
    replay = str(args.get("replay") or "")
    expect_session = args.get("expect_session") or None
    _caller_timeout = args.get("timeout")
    timeout = int(_caller_timeout or _PROMPT_TIMEOUT)
    # For POOLED prompts (pinned/oneshot), an explicit caller timeout wins; else
    # the pool's hard per-prompt budget (KIRO_POOL_PROMPT_TIMEOUT) applies when
    # set, otherwise the default. Keeps a wedged pooled prompt from hanging the
    # slot indefinitely without affecting the interactive singleton.
    _pooled_budget = _pool_prompt_timeout()
    pooled_timeout = int(_caller_timeout or _pooled_budget or _PROMPT_TIMEOUT)

    def _with_system(d, text):
        if system and not getattr(d, "_system_sent", False):
            d._system_sent = True
            return system.strip() + "\n\n" + text
        return text

    # SESSION POOL (#18): a pool_id conversation is a kiro session any warm process can serve
    if pool_id:
        sp = _session_pool()
        if sp is not None:
            prof = profile_of(pool_id, args.get("profile"))
            r = sp.prompt(str(pool_id), message, profile=prof, system=system, reset=reset, emit=emit,
                          timeout=pooled_timeout, images=images, cwd=args.get("cwd") or None,
                          model=(str(args.get("model") or "").strip() or None))
            if isinstance(r, dict) and replay and r.get("session") != expect_session and not reset:
                r["note"] = (r.get("note") or "") + " (the caller's replay was not needed: the session keeps the conversation)"
            return r

    # PINNED (sticky) stateful driver - the earlier mode (KIRO_SESSION_POOL=0)
    if pool_id:
        pool = _pool()
        if pool is not None:
            try:
                d = pool.pinned(str(pool_id))
            except Exception as exc:  # noqa: BLE001
                return {"ok": False, "error": "kiro pool: %s" % exc, "error_category": "unavailable"}
            try:
                if reset:
                    d.reset_session()
                r = d.prompt(_with_system(d, _maybe_replay(d, message, replay, expect_session)), emit=emit,
                             timeout=pooled_timeout, images=images)
            finally:
                try:
                    pool.touch_pinned(str(pool_id))            # also clears its busy mark
                except Exception:  # noqa: BLE001
                    pass
            if r.get("ok"):
                r["pool_id"] = str(pool_id)
            if isinstance(r, dict):
                r["session"] = getattr(d, "session", None)
            return _replay_note(d, r)

    # ONE-SHOT pooled driver (parallel, clean context)
    if oneshot:
        pool = _pool()
        if pool is not None:
            d = None
            try:
                d = pool.lease()
            except Exception as exc:  # noqa: BLE001
                print(f"[acp] pool lease failed, using singleton: {exc}", flush=True)
                d = None
            if d is not None:
                text = (system.strip() + "\n\n" + message) if system else message
                healthy = True
                try:
                    r = d.prompt(text, emit=emit, timeout=pooled_timeout, images=images)
                except Exception as exc:  # noqa: BLE001
                    healthy = False
                    r = {"ok": False, "error": str(exc), "error_category": "application"}
                finally:
                    pool.release(d, healthy=healthy and bool(r.get("ok")))
                if r.get("ok"):
                    r["pooled"] = True
                return r

    # SINGLETON (interactive default)
    if reset:
        _stop_singleton()
    d = _driver(start=True)
    if d is None:
        return {"ok": False, "error": "kiro-cli unavailable", "error_category": "unavailable"}
    r = d.prompt(_with_system(d, _maybe_replay(d, message, replay, expect_session)), emit=emit, timeout=timeout,
                 images=images)
    if isinstance(r, dict):
        r["session"] = d.session
    return _replay_note(d, r)


def _maybe_replay(d, message, replay, expect_session):
    """CONDITIONAL conversation replay (IMPROVEMENTS_NEXT #2): the caller (llm_server's kiro backend) believes this
    driver holds the chat - it was the session ``expect_session`` - and sends the earlier turns as ``replay`` in
    case it does not. They go in front of the message only when the driver's session is not that one (a daemon /
    driver restart, a recycled pin, a host restart the caller survived from its persisted state)."""
    if not replay:
        return message
    have = getattr(d, "session", None)
    if expect_session and have and have == expect_session:
        return message
    d._replayed_chars = len(replay)                # reported back with the result (llm_server telemetry)
    return replay + message


def _replay_note(d, r):
    n = getattr(d, "_replayed_chars", 0)
    if n and isinstance(r, dict):
        r["replayed_chars"] = n
    try:
        d._replayed_chars = 0
    except Exception:  # noqa: BLE001
        pass
    return r


def conversations(args, ctx):
    """The session pool's conversations: pool_id -> {session (resume it: kiro-cli chat --resume-id), profile, at}."""
    sp = _session_pool()
    return {"ok": True, "conversations": sp.conversations() if sp is not None else {},
            "folder": sp.root if sp is not None else None}


def compact(args, ctx):
    """Compact a session-pool conversation in place (kiro's /compact): {pool_id} -> {ok, context_pct_before,
    context_pct (None: kiro reports the new fill with the next prompt), session}. The pool_id keeps its kiro
    session id."""
    pid = str(args.get("pool_id") or "").strip()
    if not pid:
        return {"ok": False, "error": "pool_id required", "error_category": "application"}
    sp = _session_pool()
    if sp is None:
        return {"ok": False, "error": "the kiro session pool is off", "error_category": "unavailable"}
    return sp.compact(pid)


def models(args, ctx):
    """Kiro's models (from the last session/new of the session pool): {current, models: [{id, description}]}."""
    m = _MODELS or {}
    if not m:
        sp = _session_pool()
        if sp is not None:
            try:
                d = sp._acquire(None, 10)
                try:
                    d.new_session(PROFILES["text"])
                finally:
                    sp._release(d)
            except Exception as exc:  # noqa: BLE001
                return {"ok": False, "error": str(exc)[:160]}
        m = _MODELS or {}
    return {"ok": True, "current": m.get("currentModelId"),
            "models": [{"id": x.get("modelId"), "description": x.get("description")} for x in m.get("availableModels") or []]}


def prewarm(args, ctx):
    """Load a conversation's kiro session into a free process ahead of its prompt (or make a spare session for a new
    one): {pool_id, profile?} -> {ok, state: loaded | spare | busy}. office/teams_chat #34 / #38."""
    pid = str(args.get("pool_id") or "").strip()
    sp = _session_pool()
    if sp is None or not pid:
        return {"ok": False, "error": "pool_id required (and the session pool on)", "error_category": "application"}
    return sp.prewarm(pid, profile_of(pid, args.get("profile")))


def release(args, ctx):
    """Forget a session-pool conversation by pool_id (ALL with none), and release PINNED drivers (earlier mode)."""
    pid = (args.get("pool_id") or "").strip() or None
    forgotten = []
    sp = _SPOOL
    if sp is not None:
        forgotten = sp.forget(pid)
    if _POOL is None:
        return {"ok": True, "released": forgotten}
    if pid:
        ok = _POOL.release_pinned(str(pid))
        return {"ok": True, "released": sorted(set(forgotten + ([str(pid)] if ok else [])))}
    ids = _POOL.pinned_ids()
    for p in ids:
        _POOL.release_pinned(p)
    return {"ok": True, "released": sorted(set(forgotten + ids))}


def _stop_singleton():
    global _DRIVER
    with _LOCK:
        d = _DRIVER
        _DRIVER = None
    if d:
        d.stop()


METHODS = {"version": version, "status": status, "prompt": prompt, "release": release, "conversations": conversations,
           "compact": compact, "prewarm": prewarm, "models": models}
CAPABILITY = "cap:system.acp"
VARIANT = None
ATTRS = {}
