"""capability: cap:desktop.autostart  (Windows — run the stack at user login).

Endpoint-bound: toggles whether the ai-pylon2 stack (supervisor = framework +
daemon) starts automatically when the user logs into Windows, via the standard
per-user HKCU ...\\CurrentVersion\\Run registry value (no admin needed; the v1
tray's "Autostart at Login" equivalent). The command selects the durable installation run_server.cmd; legacy standalone
launchers remain supported. It never prefers a generated runtime over that home.

Methods:
  status()   -> {ok, enabled, command, repo_root}
  enable()   -> register the Run value; {ok, enabled:true, command}
  disable()  -> remove the Run value;   {ok, enabled:false}
  toggle()   -> flip + return the new state

Degrades to {ok:False, error} off-Windows / if the registry isn't reachable.
"""
from __future__ import annotations

import os

try:
    import winreg
    _WIN = True
except Exception:  # noqa: BLE001
    _WIN = False

_RUN_KEY = r"SOFTWARE\Microsoft\Windows\CurrentVersion\Run"
# Same value name as ai-pylon2 on purpose: enabling pylon-server REPLACES an
# ai-pylon2 login entry instead of starting both at login.
_VALUE_NAME = "ai-pylon2"
# pylon-server's Windows launcher (daemon in server mode); ai-pylon2 uses start.bat.
_LAUNCHER = os.path.join("daemons", "windows", "run-server.cmd")


def _repo_root():
    """Prefer the durable installation entrypoint over generated runtime launchers."""
    from pathlib import Path
    parents = list(Path(__file__).resolve().parents)
    for p in parents:
        if any((p / name).is_file() for name in ('run_server.cmd', 'cli/run_server.cmd')) and (p / 'pylon-server' / 'install').is_dir():
            return str(p)
    for p in parents:
        if (p / _LAUNCHER).is_file() or (p / 'start.bat').is_file():
            return str(p)
    return os.getcwd()


def _command():
    root = _repo_root()
    for relative in ('run_server.cmd', os.path.join('cli', 'run_server.cmd'), _LAUNCHER, 'start.bat'):
        launcher = os.path.join(root, relative)
        if os.path.isfile(launcher):
            suffix = ' --quiet' if relative == 'start.bat' else ''
            return 'cmd /c start "" /min "%s"%s' % (launcher, suffix)
    raise FileNotFoundError('No installed server launcher; run workspace setup first')


def _read():
    """Return the current Run value for our key, or None if absent."""
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, _RUN_KEY, 0, winreg.KEY_READ) as k:
            val, _typ = winreg.QueryValueEx(k, _VALUE_NAME)
            return val
    except FileNotFoundError:
        return None
    except OSError:
        return None


def status(args, ctx):
    if not _WIN:
        return {"ok": False, "error": "autostart is Windows-only", "error_category": "unavailable"}
    cur = _read()
    try:
        command = cur or _command()
    except OSError:
        return {"ok": False, "enabled": cur is not None, "error": "Installed server launcher unavailable; run setup", "error_category": "unavailable"}
    return {"ok": True, "enabled": cur is not None, "command": command,
            "repo_root": _repo_root()}


def enable(args, ctx):
    if not _WIN:
        return {"ok": False, "error": "autostart is Windows-only", "error_category": "unavailable"}
    try:
        cmd = _command()
        with winreg.CreateKey(winreg.HKEY_CURRENT_USER, _RUN_KEY) as k:
            winreg.SetValueEx(k, _VALUE_NAME, 0, winreg.REG_SZ, cmd)
    except OSError as exc:
        return {"ok": False, "error": "could not write Run key: %s" % exc,
                "error_category": "application"}
    return {"ok": True, "enabled": True, "command": cmd}


def disable(args, ctx):
    if not _WIN:
        return {"ok": False, "error": "autostart is Windows-only", "error_category": "unavailable"}
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, _RUN_KEY, 0, winreg.KEY_SET_VALUE) as k:
            winreg.DeleteValue(k, _VALUE_NAME)
    except FileNotFoundError:
        pass   # already absent → idempotent success
    except OSError as exc:
        # DeleteValue raises FileNotFoundError when the VALUE is missing too;
        # any other OSError is a real failure.
        if getattr(exc, "winerror", None) not in (2,):
            return {"ok": False, "error": "could not remove Run key: %s" % exc,
                    "error_category": "application"}
    return {"ok": True, "enabled": False}


def toggle(args, ctx):
    if not _WIN:
        return {"ok": False, "error": "autostart is Windows-only", "error_category": "unavailable"}
    return disable(args, ctx) if _read() is not None else enable(args, ctx)


METHODS = {"status": status, "enable": enable, "disable": disable, "toggle": toggle}
CAPABILITY = "cap:desktop.autostart"
VARIANT = None
ATTRS = {"desktop": True, "windows": True}
