"""Rediscover a daemon's capability modules (caps/) without restarting it.

Both agents keep {module name: file mtime when loaded} for their capability modules. scan() compares that with
caps/ on disk now: modules not loaded yet are imported (``new``), loaded modules whose file changed are reported
(``changed``, the agent reloads them through its own reload path so on_unload hooks run), and modules whose file is
gone are reported (``removed``). The agent then reconnects, which registers the fresh capability list with the server
through the normal (enrollment-checked) path.

Limit: a capability module that is a thin wrapper over a shared package (e.g. caps/youtube.py over
youtube_capture/) reloads only the wrapper; changes inside the shared package still need a daemon restart.
"""
from __future__ import annotations

import importlib
import os
import pkgutil
import sys


def mtime(module):
    try:
        return round(os.path.getmtime(module.__file__), 3)
    except (AttributeError, OSError, TypeError):
        return None


def is_capability(module):
    return bool(getattr(module, 'CAPABILITY', None)) and isinstance(getattr(module, 'METHODS', None), dict)


def scan(package, loaded):
    """loaded: {module name: mtime when loaded}. -> {new: [module], changed: [name], removed: [name], errors: [...]}"""
    importlib.invalidate_caches()
    pkg = importlib.import_module(package)
    present = sorted(package + '.' + info.name for info in pkgutil.iter_modules(pkg.__path__)
                     if not info.name.startswith('_'))
    out = {'new': [], 'changed': [], 'removed': sorted(set(loaded) - set(present)), 'errors': []}
    for name in present:
        if name in loaded:
            module = sys.modules.get(name)
            if module is not None and mtime(module) != loaded[name]:
                out['changed'].append(name)
            continue
        try:
            module = importlib.import_module(name)
        except Exception as exc:  # noqa: BLE001 - a broken new module must not sink the daemon
            out['errors'].append({'module': name, 'error': '%s: %s' % (type(exc).__name__, exc)})
            continue
        if is_capability(module):
            out['new'].append(module)
    return out


def unload(name):
    """Run a removed/replaced module's on_unload hook (releases its children); never raises."""
    module = sys.modules.get(name)
    hook = getattr(module, 'on_unload', None)
    if callable(hook):
        try:
            return hook()
        except Exception as exc:  # noqa: BLE001
            return {'ok': False, 'error': 'on_unload failed: %s' % exc}
    return None
