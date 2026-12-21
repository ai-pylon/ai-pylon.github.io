"""cap:system.acp on a Linux endpoint (owner 2026-12-19: remote's Kiro session pool for office/teams_chat).

The SAME module as the Windows daemon's (``daemons/windows/caps/system_acp.py``: stdlib only, its Windows-only bits
guarded by ``os.name``), loaded from there so there is ONE implementation of the session pool (sessions by id,
context %, compact). Configure with KIRO_BIN (the kiro-cli binary), KIRO_SESSION_POOL_DIR, KIRO_SESSION_POOL_SIZE.
"""
import importlib.util
import os
import sys

_SRC = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))),
                    "windows", "caps", "system_acp.py")
_NAME = "_pylon_system_acp_shared"
_spec = importlib.util.spec_from_file_location(_NAME, _SRC)
_mod = importlib.util.module_from_spec(_spec)
sys.modules[_NAME] = _mod
_spec.loader.exec_module(_mod)

METHODS = _mod.METHODS
CAPABILITY = _mod.CAPABILITY
for _hook in ("on_unload", "shutdown", "warm", "on_sleep"):
    if hasattr(_mod, _hook):
        globals()[_hook] = getattr(_mod, _hook)
