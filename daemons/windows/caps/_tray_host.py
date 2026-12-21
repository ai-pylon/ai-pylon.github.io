"""_tray_host — the system-tray icon as a STANDALONE process (v1's model).

NOT a capability (``_``-prefixed). The daemon's cap:desktop.tray spawns this and
drives it; the icon itself lives HERE, running ``pystray.Icon.run()`` on this
process's MAIN THREAD — which is the crucial difference from the earlier in-daemon
version. On Windows, pystray's tray message loop only reliably receives CLICKS
when run() owns the main thread (v1's tray.py is a dedicated process for exactly
this reason). Running it on a daemon worker thread painted the icon but dropped
clicks — the bug this fixes.

The daemon controls it over a tiny LOCAL TCP channel (one JSON line per command),
the same robust pattern as the flyout control socket:
    {"cmd":"notify","title":..,"message":..,"level":..,"url":..}
    {"cmd":"level","level":".."}  {"cmd":"state","unread":N}
    {"cmd":"tooltip","text":".."} {"cmd":"status"}  {"cmd":"quit"}
Replies one JSON line. The chosen port is written to <TEMP>/pylon2-tray.port.

Click handling (open the notification pane via os.startfile — verified to work)
lives here in the host, where the message loop delivers it.

Usage: py -3 _tray_host.py <framework_http_url>
"""
from __future__ import annotations

import copy
import json
import os
import re
import socket
import sys
import threading
import webbrowser

try:                                        # imported as a package module (tests, tooling)
    from . import _urlutil
except ImportError:                         # run as a top-level script (the normal way)
    import _urlutil

# pylon-server: one set of sidecar files PER INSTALL (PYLON2_TRAY_PORT_FILE, set
# by a daemon in server mode), so two installs on one desktop never share them.
_BASE = os.path.splitext(os.environ.get("PYLON2_TRAY_PORT_FILE")
                         or os.path.join(os.environ.get("TEMP") or ".", "pylon2-tray.port"))[0]
# The product this tray belongs to (pylon-server sets it in server mode).
NAME = os.environ.get("PYLON2_TRAY_NAME") or "pylon-daemon"
# the tray's "Restart server..." entry (shown only when the script exists): daemons\windows\restart-server.cmd
_RESTART_CMD = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "restart-server.cmd"))
_PORT_FILE = _BASE + ".port"
_PID_FILE = _BASE + ".pid"
# Last-known tray aggregate (level + unread), so a restart restores it instead
# of flashing 'ok'. Small, in TEMP (same dir as the port/pid sidecars).
_STATE_FILE = _BASE + ".state"


def _owner_token():
    """The host's local API token (data dir) for POST ops through the gateway, or ''."""
    data_dir = os.environ.get("PYLON2_DATA_DIR") or ""
    for parts in (("framework", "daemons"), ("host-config", "daemons")):
        path = os.path.join(data_dir, *parts, ".local-api-token") if data_dir else ""
        try:
            if path and os.path.isfile(path):
                with open(path, encoding="utf-8") as fh:
                    return fh.read().strip()
        except OSError:
            pass
    return ""


def _kill_other_tray_hosts(fw=None):
    """SINGLETON enforcement: terminate any OTHER _tray_host.py process before we
    claim the tray. A fresh daemon start spawns a new host without a handle to a
    prior one (different daemon process), which left GHOST tray icons. This runs
    once at host startup: (1) kill the PID recorded by a previous host (fast,
    exact), then (2) sweep any remaining python running _tray_host.py (covers a
    missing/stale PID file). Never kills our own PID."""
    me = os.getpid()
    # (1) exact: the PID a previous host recorded.
    try:
        old = int(open(_PID_FILE, encoding="utf-8").read().strip())
        if old and old != me:
            _terminate(old)
    except Exception:  # noqa: BLE001
        pass
    # (2) sweep: any other python process whose command line runs _tray_host.py.
    try:
        import psutil
        norm_fw = fw.rstrip("/") if fw else ""
        for proc in psutil.process_iter(["pid", "name", "cmdline"]):
            pid = proc.info.get("pid")
            if not pid or pid == me:
                continue
            name = (proc.info.get("name") or "").lower()
            if name not in ("python.exe", "pythonw.exe"):
                continue
            cmd = proc.info.get("cmdline") or []
            if not any("_tray_host.py" in str(a) for a in cmd):
                continue
            if norm_fw and norm_fw not in [str(a).strip('"').rstrip("/") for a in cmd]:
                continue
            _terminate(pid)
    except Exception:  # noqa: BLE001
        pass
    # record our own PID as the current singleton.
    try:
        with open(_PID_FILE, "w", encoding="utf-8") as f:
            f.write(str(me))
    except OSError:
        pass


def _terminate(pid):
    try:
        import subprocess
        subprocess.run(["taskkill", "/F", "/PID", str(pid)],
                       capture_output=True, timeout=6,
                       creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    except Exception:  # noqa: BLE001
        pass


def _extract_code(msg):
    """Pull a device/sign-in code out of a message ('... code: ABC123' / 'enter
    ABC123'), for the toast 'Copy code' button. '' if none."""
    m = (re.search(r"code:?\s*([A-Z0-9]{6,})", msg or "")
         or re.search(r"enter\s+([A-Z0-9]{6,})", msg or ""))
    return m.group(1) if m else ""

LEVELS = ("ok", "pending", "ongoing", "bad")
DEFAULT_LEVEL = "ok"
_SEVERITY = {lv: i for i, lv in enumerate(LEVELS)}
LEVEL_COLORS = {"ok": "#4caf50", "pending": "#f5c518",
                "ongoing": "#2f81f7", "bad": "#d92d3a"}


def _norm_level(level):
    c = str(level or "").strip().lower()
    return c if c in _SEVERITY else DEFAULT_LEVEL


class _ConnClosed(Exception):
    """Raised internally when a control-channel client closes its socket, to
    break out of the per-connection multi-frame read loop (#13)."""


class TrayHost:
    def __init__(self, fw_url):
        self.fw_url = (fw_url or "http://127.0.0.1:8900").rstrip("/")
        self.level = DEFAULT_LEVEL
        self.unread = 0
        self.mute_toasts = False
        self._last_menu_sig = None
        self.tooltip = NAME
        self.pending_url = ""
        self._icon = None
        self._img_cache = {}          # (level, unread_bucket) -> PIL.Image
        # Dynamic "controllable apps" menu items pushed by the daemon via the
        # set_menu command (v1 tray-control revival): each is
        # {label, op, confirm?} where op is a framework op path like
        # 'system/wakeup/pause'. Clicking POSTs to fw_url + /v1/apps/<op>.
        self._pane_lock = threading.Lock()
        self._pane_proc = None
        self._menu_lock = threading.RLock()
        self._dyn_items = []
        self._server_items = []  # daemon shortcuts, independent of the app tree
        self._restore_state()         # survive restarts: don't flash to 'ok'

    # --- persisted level/unread (survive a daemon/tray restart) ------------
    def _restore_state(self):
        """Read the last persisted (level, unread) so a restart shows the real
        aggregate immediately instead of flashing 'ok' then re-colouring. Purely
        cosmetic + avoids a needless icon re-render on the next notify."""
        try:
            with open(_STATE_FILE, encoding="utf-8") as f:
                st = json.load(f)
            self.level = _norm_level(st.get("level"))
            self.unread = max(0, int(st.get("unread", 0)))
            self.mute_toasts = bool(st.get("mute_toasts", False))
        except Exception:  # noqa: BLE001
            pass

    def _persist_state(self):
        try:
            with open(_STATE_FILE, "w", encoding="utf-8") as f:
                json.dump({"level": self.level, "unread": self.unread, "mute_toasts": self.mute_toasts}, f)
        except Exception:  # noqa: BLE001
            pass

    # --- icon image (brand "P" disc + unread badge) ------------------------
    def _image(self):
        """Rendered tray icon for the current (level, unread) — CACHED. The disc+
        glyph+badge render is pure in (level, unread-bucket); only a handful of
        combinations ever occur (4 levels × {0,1..9,9+}), so cache by that key
        and avoid re-rendering on every _refresh (level/badge change)."""
        bucket = 0 if self.unread <= 0 else (self.unread if self.unread <= 9 else 10)
        key = (self.level, bucket)
        img = self._img_cache.get(key)
        if img is None:
            img = self._render_image()
            self._img_cache[key] = img
        return img

    def _render_image(self):
        from PIL import Image, ImageDraw, ImageFont
        color = LEVEL_COLORS.get(self.level, LEVEL_COLORS[DEFAULT_LEVEL])
        size = 64
        img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        d = ImageDraw.Draw(img)
        m = 4
        d.ellipse([m, m, size - 1 - m, size - 1 - m], fill=color)
        font = None
        for name in ("arialbd.ttf", "segoeuib.ttf", "seguisb.ttf"):
            try:
                font = ImageFont.truetype(name, 40)
                break
            except OSError:
                continue
        if font is None:
            font = ImageFont.load_default()
        tb = d.textbbox((0, 0), "P", font=font)
        d.text((size / 2 - (tb[2] - tb[0]) / 2 - tb[0], size / 2 - (tb[3] - tb[1]) / 2 - tb[1]),
               "P", fill="white", font=font)
        if self.unread > 0:
            r = 22
            bx = [size - r - 2, 0, size - 2, r]
            d.ellipse(bx, fill="#d92d3a", outline="white", width=2)
            btxt = "9+" if self.unread > 9 else str(self.unread)
            bf = font.font_variant(size=16) if hasattr(font, "font_variant") else font
            tb2 = d.textbbox((0, 0), btxt, font=bf)
            d.text(((bx[0] + bx[2]) / 2 - (tb2[2] - tb2[0]) / 2 - tb2[0],
                    (bx[1] + bx[3]) / 2 - (tb2[3] - tb2[1]) / 2 - tb2[1]),
                   btxt, fill="white", font=bf)
        return img

    # --- menu + click actions (run where the message loop delivers them) ---
    def _menu(self):
        import pystray
        is_client = (os.environ.get("PYLON2_DAEMON_MODE") or "").strip().lower() in ("client", "passive", "standalone")
        mode_header = "%s (%s)" % (NAME, "Client Mode" if is_client else "Server Mode")
        items = [
            pystray.MenuItem(mode_header, lambda: None, enabled=False),
            pystray.Menu.SEPARATOR,
        ]
        if is_client:
            # Client mode: only show working dynamic items (e.g. Daemon Status) + Quit.
            if self._dyn_items:
                rendered = self._render_items(self._dyn_items, make_first_default=True)
                items.extend(rendered)
            else:
                items.append(pystray.MenuItem("Open " + NAME, self._click(self._do_open_dashboard), default=True))
        else:
            items.append(pystray.MenuItem("Open " + NAME, self._click(self._do_open_dashboard), default=True))
            items.append(pystray.MenuItem(
                lambda _i: ("Notifications (%d)%s" % (self.unread, " [Muted]" if self.mute_toasts else "")),
                self._click(self._do_open_notifications),
            ))
            items.append(pystray.MenuItem(
                "Mute Tray Notifications",
                self._click(self._do_toggle_mute),
                checked=lambda _i: self.mute_toasts,
            ))
            for section in (self._server_items, self._dyn_items):
                if section:
                    items.append(pystray.Menu.SEPARATOR)
                    items.extend(self._render_items(section))
        items.append(pystray.Menu.SEPARATOR)
        if not is_client:
            items.append(pystray.MenuItem("Copy Local API Token", self._click(self._copy_local_api_token)))
        items.append(pystray.MenuItem("Restart", self._click(self._restart)))
        if not is_client and os.path.isfile(_RESTART_CMD):
            items.append(pystray.MenuItem("Restart server...", self._click(self._do_restart_server)))
        items.append(pystray.MenuItem("Quit", self._quit))
        return pystray.Menu(*items)

    def _do_restart_server(self):
        """Restart the whole local stack (daemons\\windows\\restart-server.cmd) after a Yes/No confirm. The script stops
        this daemon too, so it runs DETACHED (its own console, not a child that dies with us)."""
        try:
            import ctypes
            # MB_YESNO | MB_ICONQUESTION | MB_TOPMOST; IDYES = 6
            if ctypes.windll.user32.MessageBoxW(None, "Restart pylon-server (daemon, gateway and framework)?\n"
                                                "Running jobs and open chats are interrupted.",
                                                NAME, 0x04 | 0x20 | 0x40000) != 6:
                return
            import subprocess
            flags = getattr(subprocess, "CREATE_NEW_CONSOLE", 0x10) | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0x200)
            subprocess.Popen(["cmd.exe", "/c", _RESTART_CMD], cwd=os.path.dirname(_RESTART_CMD),
                             creationflags=flags, close_fds=True)
        except Exception as exc:  # noqa: BLE001
            try:
                self._icon.notify("could not restart: %s" % str(exc)[:80], NAME)
            except Exception:  # noqa: BLE001
                pass

    def _render_items(self, defs, make_first_default=False):
        """Recursively turn [{label, children|op|url, confirm?}] into pystray
        MenuItems. A `children` list -> a nested submenu (v1 folder nesting); an
        op/url -> a clickable leaf."""
        import pystray
        out = []
        for idx, it in enumerate(defs or []):
            if not isinstance(it, dict):
                continue
            if it.get("separator") is True:
                if out and out[-1] is not pystray.Menu.SEPARATOR:
                    out.append(pystray.Menu.SEPARATOR)
                continue
            label = str(it.get("label") or it.get("op") or it.get("url") or "?")
            kids = it.get("children")
            if isinstance(kids, list) and kids:
                sub = self._render_items(kids)
                if sub:
                    out.append(pystray.MenuItem(label, pystray.Menu(*sub)))
            elif it.get("op") or it.get("url"):
                out.append(pystray.MenuItem(
                    label,
                    self._click(lambda _i=it: self._do_invoke(_i)),
                    default=(make_first_default and idx == 0),
                ))
        while out and out[-1] is pystray.Menu.SEPARATOR:
            out.pop()
        return out

    def _fw_is_local(self):
        """#5: is the framework URL a loopback address? The tray op back-channel
        POSTs with no auth beyond the item's confirm flag, so it is only safe
        against a localhost framework. A non-loopback host means a remote
        endpoint tray, which must add real auth before firing ops — refuse until
        then. Resolves the hostname so '127.0.0.1', 'localhost', and '::1' all
        pass while a real remote host does not."""
        try:
            from urllib.parse import urlparse
            host = (urlparse(self.fw_url).hostname or "").strip().lower()
        except Exception:  # noqa: BLE001
            return False
        if host in ("127.0.0.1", "localhost", "::1", ""):
            return True
        # resolve: accept only if every resolved address is loopback
        try:
            import socket
            infos = socket.getaddrinfo(host, None)
            addrs = {ai[4][0] for ai in infos}
            return bool(addrs) and all(
                a == "::1" or a.startswith("127.") for a in addrs)
        except Exception:  # noqa: BLE001
            return False

    def _do_invoke(self, item):
        """A controllable-app menu click. Two item kinds:
          {label, url}  -> OPEN the url (navigate to the app's page) in the browser
          {label, op}   -> POST the framework op (e.g. system/wakeup/pause)
        Runs on a worker thread (via _click). Best-effort; balloon on failure."""
        url = str(item.get("url") or "").strip()
        if url:
            # app-page open: absolute, or relative to the framework URL
            target = url if "://" in url else (self.fw_url + "/" + url.lstrip("/"))
            self._open_url(target)
            return
        op = str(item.get("op") or "").strip().strip("/")
        if not op:
            return
        # #5: the op back-channel is TRUSTED-LOCALHOST-ONLY. A tray click POSTs
        # the op with no auth beyond the item's confirm flag, so it must only
        # ever reach a loopback framework. Refuse to fire an op at a non-loopback
        # fw_url (a future remote-endpoint tray must add real auth before this).
        if not self._fw_is_local():
            try:
                self._icon.notify("blocked %s: tray ops are localhost-only" % op, NAME)
            except Exception:  # noqa: BLE001
                pass
            return
        op_url = "%s/v1/apps/%s" % (self.fw_url, op)
        # body: an explicit `arg` dict (e.g. {app, enabled}) merged with confirm;
        # else just confirm when requested.
        body = {}
        if isinstance(item.get("arg"), dict):
            body.update(item["arg"])
        if item.get("confirm"):
            body["confirm"] = True
        try:
            import urllib.request
            hdrs = {"Content-Type": "application/json"}
            tok = _owner_token()
            if tok:
                hdrs["Authorization"] = "Bearer " + tok
            req = urllib.request.Request(
                op_url, data=json.dumps(body).encode("utf-8"),
                headers=hdrs, method="POST")
            with urllib.request.urlopen(req, timeout=15) as response:
                result = json.loads(response.read().decode("utf-8"))
            if isinstance(result, dict) and result.get("ok") is False:
                raise RuntimeError(result.get("error") or result.get("_error") or "operation failed")
            if isinstance(result, dict) and result.get("warning"):
                self._icon.notify(str(result["warning"]), NAME)
        except Exception as exc:  # noqa: BLE001
            try:
                self._icon.notify("could not run %s: %s" % (op, str(exc)[:80]), NAME)
            except Exception:  # noqa: BLE001
                pass

    def _click(self, fn):
        """Wrap a click action so it runs on a SHORT-LIVED THREAD — the pystray
        message loop (main thread) must return immediately or the tray icon
        FREEZES (clicks/menu stop responding). This is the fix for the frozen
        icon: no click handler does blocking work (subprocess spawn, terminate,
        os.startfile) on the loop thread."""
        def _handler(*_a):
            threading.Thread(target=fn, daemon=True).start()
        return _handler

    def _open_url(self, target):
        # a page-relative link ("/apps/...") has no server part: resolve it against the framework URL we dial
        target = _urlutil.absolute(target, self.fw_url)
        if not target:
            return
        # os.startfile is the reliable default-browser launch on Windows
        # (verified working from this session context); fall back to webbrowser.
        try:
            os.startfile(target)   # noqa: S606 — our own localhost URL
            return
        except Exception:  # noqa: BLE001
            pass
        try:
            webbrowser.open(target)
        except Exception:  # noqa: BLE001
            pass

    def _ensure_pane(self, *, hidden=False):
        """Start once, then show the warm pane through its private stdin pipe."""
        import subprocess
        pane = os.path.join(os.path.dirname(os.path.abspath(__file__)), '_tray_pane.py')
        if not os.path.isfile(pane):
            return False
        with self._pane_lock:
            previous = self._pane_proc
            if previous is not None and previous.poll() is None:
                if hidden:
                    return True
                try:
                    previous.stdin.write(json.dumps({'cmd': 'show'}) + '\n')
                    previous.stdin.flush()
                    return True
                except (OSError, ValueError, AttributeError):
                    try:
                        previous.terminate()
                        previous.wait(timeout=1)
                    except Exception:
                        pass
            try:
                py = sys.executable or 'py'
                pyw = py.lower().replace('python.exe', 'pythonw.exe')
                if pyw.endswith('pythonw.exe') and os.path.isfile(pyw):
                    py = pyw
                args = [py, pane, self.fw_url, '--managed']
                if hidden:
                    args.append('--hidden')
                # pythonw hides the console; do not hide the Tk window itself.
                self._pane_proc = subprocess.Popen(
                    args, stdin=subprocess.PIPE, text=True, encoding='utf-8',
                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, close_fds=True)
                return True
            except Exception:
                self._pane_proc = None
                return False

    def _stop_pane(self):
        with self._pane_lock:
            proc, self._pane_proc = self._pane_proc, None
            if proc is None:
                return
            try:
                proc.stdin.close()  # EOF closes the child on its Tk loop.
                proc.wait(timeout=2)
            except Exception:
                try:
                    proc.terminate()
                except Exception:
                    pass

    def _open_pane(self, target_url):
        if not self._ensure_pane():
            self._open_url(target_url)

    def _do_open_notifications(self):
        # Tray-icon click ALWAYS shows the notification pane. It does NOT hijack
        # to a pending URL — the actionable URL (e.g. a device-auth sign-in) is
        # handled by the TOAST's "Open" button, not by clicking the tray icon.
        self._open_pane(self.fw_url + "/apps/system/notify/")

    def _do_open_dashboard(self):
        self._open_url(self.fw_url + "/")

    def _do_toggle_mute(self):
        self.mute_toasts = not self.mute_toasts
        self._refresh()

    def _do_clear(self):
        self.level = DEFAULT_LEVEL
        self.unread = 0
        self.pending_url = ""
        self._refresh()

    def _stop_icon_only(self):
        try:
            self._icon.stop()
        except Exception:  # noqa: BLE001
            pass

    def _copy_local_api_token(self):
        import subprocess
        data_dir = (os.environ.get("PYLON2_DATA_DIR") or "").strip()
        candidates = []
        if data_dir:
            candidates.append(os.path.join(data_dir, "framework", "daemons", ".local-api-token"))
            candidates.append(os.path.join(data_dir, "host-config", "daemons", ".local-api-token"))
        candidates.append(os.path.join(os.path.expanduser("~"), "ai-pylon", "data", "framework", "daemons", ".local-api-token"))
        candidates.append(os.path.join(os.path.expanduser("~"), "ai-pylon", "data", "host-config", "daemons", ".local-api-token"))
        tok = ""
        for p in candidates:
            if os.path.isfile(p):
                try:
                    tok = open(p, encoding="utf-8").read().strip()
                    if tok:
                        break
                except OSError:
                    pass
        if not tok:
            try:
                self._icon.notify("Local API token not found yet — restart server once.", NAME)
            except Exception:  # noqa: BLE001
                pass
            return
        try:
            subprocess.run(
                ["clip.exe"],
                input=tok.encode("utf-8"),
                check=True,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
            self._icon.notify("Copied local API token to clipboard. Paste into 🔓 on ai-pylon.github.io.", NAME)
        except Exception as exc:  # noqa: BLE001
            try:
                self._icon.notify("Could not copy token: %s" % str(exc)[:60], NAME)
            except Exception:  # noqa: BLE001
                pass

    def _restart(self, *_a):
        import subprocess
        self._stop_pane()
        self._stop_icon_only()
        raw_pid = (os.environ.get("PYLON2_DAEMON_PID") or "").strip()
        dpid = int(raw_pid) if raw_pid.isdigit() else 0
        restart_cmd = (os.environ.get("PYLON2_RESTART_CMD") or "").strip()
        restart_script = (os.environ.get("PYLON2_RESTART_SCRIPT") or "").strip()
        restart_cwd = (os.environ.get("PYLON2_RESTART_CWD") or os.getcwd()).strip()
        py = sys.executable or "python"
        pyw = py.lower().replace("python.exe", "pythonw.exe")
        if pyw.endswith("pythonw.exe") and os.path.isfile(pyw):
            py = pyw
        # Note: CREATE_NO_WINDOW and DETACHED_PROCESS are mutually exclusive on Windows.
        flags = getattr(subprocess, "CREATE_NO_WINDOW", 0) | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
        helper = (
            "import os, subprocess, time\n"
            f"dpid={dpid}; mypid={os.getpid()}\n"
            "no_win=getattr(subprocess,'CREATE_NO_WINDOW',0)\n"
            "if dpid and dpid!=mypid:\n"
            "  subprocess.run(['taskkill','/F','/PID',str(dpid)],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,creationflags=no_win)\n"
            "time.sleep(2.0)\n"
            f"rcmd={restart_cmd!r}; rscr={restart_script!r}; rcwd={restart_cwd!r}; py={py!r}\n"
            "if rcmd and os.path.isfile(rcmd):\n"
            "  subprocess.Popen(['cmd.exe','/c',rcmd],cwd=os.path.dirname(rcmd) or rcwd,stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,creationflags=no_win|getattr(subprocess,'CREATE_NEW_PROCESS_GROUP',0))\n"
            "elif rscr and os.path.isfile(rscr):\n"
            "  subprocess.Popen([py,rscr],cwd=rcwd,stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,creationflags=no_win|getattr(subprocess,'CREATE_NEW_PROCESS_GROUP',0))\n"
        )
        try:
            subprocess.Popen(
                [py, "-c", helper],
                cwd=restart_cwd,
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                close_fds=True,
                creationflags=flags,
            )
        except Exception:  # noqa: BLE001
            pass

    def _quit(self, *_a):
        self._stop_icon_only()
        raw_pid = (os.environ.get("PYLON2_DAEMON_PID") or "").strip()
        if raw_pid.isdigit():
            dpid = int(raw_pid)
            if dpid and dpid != os.getpid():
                try:
                    import subprocess
                    subprocess.Popen(
                        ["taskkill", "/F", "/T", "/PID", str(dpid)],
                        stdin=subprocess.DEVNULL,
                        stdout=subprocess.DEVNULL,
                        stderr=subprocess.DEVNULL,
                        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
                    )
                except Exception:  # noqa: BLE001
                    pass

    # --- apply state to the live icon --------------------------------------
    def _refresh(self):
        self._persist_state()         # record level/unread/mute_toasts for restart restore
        if self._icon is not None:
            try:
                self._icon.icon = self._image()
                self._icon.title = self.tooltip + (" [Muted]" if self.mute_toasts else "")
                sig = (self.unread, self.mute_toasts)
                if sig != self._last_menu_sig:
                    self._last_menu_sig = sig
                    self._icon.update_menu()
            except Exception:  # noqa: BLE001
                pass

    def apply(self, msg):
        cmd = (msg.get("cmd") or "").lower()
        if cmd == "notify":
            lvl = _norm_level(msg.get("level"))
            self.unread += 1
            if _SEVERITY.get(lvl, 0) >= _SEVERITY.get(self.level, 0):
                self.level = lvl
            url = str(msg.get("url") or "")
            title = str(msg.get("title", NAME))
            body = str(msg.get("message", ""))
            if url:
                self.pending_url = url
            self._refresh()
            if self.mute_toasts:
                return {"ok": True, "level": self.level, "unread": self.unread,
                        "toast": False, "muted": True, "toast_err": ""}
            # Prefer a REAL Windows toast with buttons for actionable
            # notifications; fall back to pystray's (button-less, non-clickable)
            # balloon when windows-toasts isn't available. buttons/scenario come
            # from the notification type (system/notify) — custom action buttons
            # (Windows-Update style) + a sticky 'reminder'/'urgent' scenario.
            shown = False
            toast_err = ""
            code = _extract_code(body)
            buttons = msg.get("buttons") if isinstance(msg.get("buttons"), list) else None
            scenario = str(msg.get("scenario") or "")
            tag = str(msg.get("tag") or "")
            # Always prefer windows-toasts when available so every notification
            # appears under the single "AI Pylon" Windows Action Center app
            # identity instead of splitting between pystray ("Python") and toast.
            try:
                import _toast   # sibling module (host runs as a top-level script)
                if _toast.available():
                    shown = _toast.show(title, body, url=url, code=code,
                                        buttons=buttons, scenario=scenario,
                                        fw_url=self.fw_url, tag=tag)
                    if not shown:
                        toast_err = "show returned False"
            except Exception as _te:  # noqa: BLE001
                toast_err = repr(_te)
            if not shown:
                try:
                    self._icon.notify(body, title)
                except Exception:  # noqa: BLE001
                    pass
            if url and msg.get("open") and not shown:
                threading.Thread(target=self._open_url, args=(url,), daemon=True).start()
            return {"ok": True, "level": self.level, "unread": self.unread,
                    "toast": shown, "toast_err": toast_err}
        if cmd == "level":
            self.level = _norm_level(msg.get("level"))
            self._refresh()
            return {"ok": True, "level": self.level}
        if cmd == "state":
            if "unread" in msg:
                self.unread = max(0, int(msg["unread"]))
            if "level" in msg:
                self.level = _norm_level(msg["level"])
            self._refresh()
            return {"ok": True, "level": self.level, "unread": self.unread}
        if cmd == "tooltip":
            self.tooltip = str(msg.get("text") or NAME)[:120]
            self._refresh()
            return {"ok": True}
        if cmd == "set_menu":
            items = msg.get("items")
            if not isinstance(items, list):
                return {"ok": False, "error": "items must be a list"}
            snapshot = copy.deepcopy([i for i in items
                if isinstance(i, dict) and (i.get("op") or i.get("url") or i.get("children"))])
            section = msg.get("section", "apps")
            if section not in ("apps", "server"):
                return {"ok": False, "error": "unknown menu section"}
            attr = "_server_items" if section == "server" else "_dyn_items"
            with self._menu_lock:
                if snapshot == getattr(self, attr):
                    return {"ok": True, "items": len(snapshot), "unchanged": True}
                previous = getattr(self, attr)
                setattr(self, attr, snapshot)
                try:
                    if self._icon is not None:
                        # The setter requests one UI-thread update. Calling
                        # update_menu again would rebuild the same menu twice.
                        self._icon.menu = self._menu()
                except Exception as exc:
                    setattr(self, attr, previous)
                    return {"ok": False, "error": str(exc)}
            return {"ok": True, "items": len(snapshot)}
        if cmd == "clear":
            self._do_clear()
            return {"ok": True}
        if cmd == "open_local":
            raw_p = str(msg.get("path") or "").strip()
            act = str(msg.get("action") or "play").strip().lower()
            if not raw_p or not os.path.exists(raw_p):
                return {"ok": False, "error": "File not found: %s" % raw_p}
            def _do_open_local():
                try:
                    _attach_default_desktop()
                    if act == "folder":
                        import subprocess
                        safe_p = raw_p.replace('"', "")
                        subprocess.Popen('explorer.exe /select,"%s"' % safe_p)
                    else:
                        os.startfile(raw_p)   # noqa: S606 — local file verified by avideo DB
                except Exception:  # noqa: BLE001
                    pass
            threading.Thread(target=_do_open_local, name="tray-open-local", daemon=True).start()
            return {"ok": True, "action": act, "path": raw_p}
        if cmd == "mute":
            if "muted" in msg:
                self.mute_toasts = bool(msg["muted"])
            else:
                self.mute_toasts = not self.mute_toasts
            self._refresh()
            return {"ok": True, "mute_toasts": self.mute_toasts}
        if cmd == "status":
            pane = self._pane_proc
            return {"ok": True, "running": True, "level": self.level,
                    "unread": self.unread, "mute_toasts": self.mute_toasts, "tooltip": self.tooltip,
                    "menu_items": len(self._dyn_items),
                    "server_menu_items": len(self._server_items),
                    "menu_tracking": bool(getattr(self._icon, '_menu_tracking', False)),
                    "menu_paints": getattr(self._icon, '_menu_paints', 0),
                    "menu_renderer": getattr(self._icon, 'menu_renderer', 'native'),
                    "popup_paints": getattr(self._icon, '_popup_paints', 0),
                    "menu_opacity_updates": getattr(self._icon, '_menu_opacity_updates', 0),
                    "menu_error": getattr(self._icon, '_last_menu_error', ''),
                    "pane_running": pane is not None and pane.poll() is None,
                    "pane_pid": getattr(pane, 'pid', None)}
        if cmd == "quit":
            threading.Timer(0.1, self._stop_icon_only).start()
            return {"ok": True, "quitting": True}
        return {"ok": False, "error": "unknown cmd %r" % cmd}

    # --- TCP control server (daemon → host) --------------------------------
    def _serve(self):
        _attach_default_desktop()
        srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        srv.bind(("127.0.0.1", 0))
        srv.listen(8)
        port = srv.getsockname()[1]
        try:
            with open(_PORT_FILE, "w", encoding="utf-8") as f:
                f.write(str(port))
        except OSError:
            pass
        def _handle(conn):
            try:
                conn.settimeout(300)   # idle-close a stale persistent client
                buf = b""
                while True:
                    while b"\n" not in buf:
                        if len(buf) >= 65536:
                            buf = b""   # overlong frame w/o newline: drop + resync
                        chunk = conn.recv(1024)
                        if not chunk:
                            raise _ConnClosed()
                        buf += chunk
                    line, buf = buf.split(b"\n", 1)
                    try:
                        msg = json.loads(line.decode("utf-8", "replace").strip() or "{}")
                    except ValueError:
                        msg = {}
                    reply = self.apply(msg) if isinstance(msg, dict) else {"ok": False}
                    conn.sendall((json.dumps(reply) + "\n").encode("utf-8"))
            except Exception:  # noqa: BLE001 — client closed / idle timeout / error
                pass
            finally:
                try:
                    conn.close()
                except Exception:  # noqa: BLE001
                    pass

        while True:
            try:
                conn, _ = srv.accept()
            except Exception:  # noqa: BLE001
                return
            threading.Thread(target=_handle, args=(conn,), name="tray-ctl-conn", daemon=True).start()

    def _self_populate_menu(self):
        """On (re)start, PULL the per-app menu from the framework so the context
        menu is populated reliably — never left empty if the server warms slowly
        or if the tray HWND isn't created yet. Runs on a background daemon thread."""
        import json as _json
        import time as _time
        import urllib.request
        # Wait briefly for the main thread's Win32 tray window (_hwnd) so
        # PostMessage menu updates are never dropped during startup.
        for _ in range(100):
            if getattr(self._icon, "_hwnd", None):
                break
            _time.sleep(0.1)
        url = self.fw_url + "/v1/apps/system/tray/menu"
        headers = {"Content-Type": "application/json"}
        data_dir = os.environ.get("PYLON2_DATA_DIR") or ""
        if data_dir:
            tok_path = os.path.join(data_dir, "framework", "daemons", ".local-api-token")
            if not os.path.isfile(tok_path):
                tok_path = os.path.join(data_dir, "host-config", "daemons", ".local-api-token")
            try:
                tok = open(tok_path, encoding="utf-8").read().strip()
                if tok:
                    headers["Authorization"] = "Bearer " + tok
            except OSError:
                pass
        _backoff = [1, 2, 3, 3, 5, 5]
        attempt = 0
        while True:
            try:
                req = urllib.request.Request(url, data=b"{}", headers=headers, method="POST")
                raw = urllib.request.urlopen(req, timeout=8).read()
                data = _json.loads(raw.decode("utf-8", "replace") or "{}")
                items = data.get("assembled")
                # the assembled menu always starts with Notifications: apps still loading give a list WITHOUT groups -
                # keep asking (for about 5 minutes) until the app tree is in, or accept it as the server's answer
                tree_in = isinstance(items, list) and any(isinstance(i, dict) and i.get("children") for i in items)
                if isinstance(items, list) and items and (tree_in or attempt >= 30):
                    self.apply({"cmd": "set_menu", "items": items})
                    return
            except Exception:  # noqa: BLE001 — framework still warming; retry
                pass
            delay = _backoff[attempt] if attempt < len(_backoff) else 10
            attempt += 1
            _time.sleep(delay)

    def run(self):
        # Pre-warm the Windows toaster in the background so the FIRST actionable
        # toast (often the sign-in prompt) isn't slowed by WinRT cold init.
        try:
            import _toast
            _toast.prewarm()
        except Exception:  # noqa: BLE001
            pass
        from _tray_icon import icon_class
        is_client = (os.environ.get("PYLON2_DAEMON_MODE") or "").strip().lower() in ("client", "passive", "standalone")
        self._icon = icon_class()(NAME, self._image(), self.tooltip, menu=self._menu())
        if not is_client:
            threading.Thread(target=lambda: self._ensure_pane(hidden=True),
                             name="tray-pane-warm", daemon=True).start()
        threading.Thread(target=self._serve, name="tray-ctl", daemon=True).start()
        if not is_client:
            threading.Thread(target=self._self_populate_menu, name="tray-menu-populate",
                             daemon=True).start()
        def _setup(icon):
            _attach_default_desktop()
            icon.visible = True
        try:
            self._icon.run(setup=_setup)      # main thread
        finally:
            self._stop_pane()
        for f in (_PORT_FILE, _PID_FILE):
            try:
                os.remove(f)
            except OSError:
                pass


def _attach_default_desktop():
    """Ensure the UI thread is bound to WinSta0\\Default even when spawned from an isolated desktop."""
    if os.name != "nt":
        return
    try:
        import ctypes
        from ctypes import wintypes as _w
        user32 = ctypes.windll.user32
        user32.OpenDesktopW.argtypes = [_w.LPCWSTR, _w.DWORD, _w.BOOL, _w.DWORD]
        user32.OpenDesktopW.restype = _w.HANDLE
        user32.SetThreadDesktop.argtypes = [_w.HANDLE]
        user32.SetThreadDesktop.restype = _w.BOOL
        user32.CloseDesktop.argtypes = [_w.HANDLE]
        # DESKTOP_READOBJECTS | CREATEWINDOW | CREATEMENU | HOOKCONTROL | WRITEOBJECTS | SWITCHDESKTOP
        hdesk = user32.OpenDesktopW("Default", 0, False, 0x01FF)
        if hdesk:
            user32.SetThreadDesktop(hdesk)
            user32.CloseDesktop(hdesk)
    except Exception:  # noqa: BLE001
        pass


def main():
    _attach_default_desktop()
    fw = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8900"
    _kill_other_tray_hosts(fw)    # singleton per install: never leave ghost tray icons
    TrayHost(fw).run()
    return 0


if __name__ == "__main__":
    sys.exit(main())
