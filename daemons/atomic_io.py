"""Windows-safe atomic file writes and reads for the daemons (APPFORGE_MULTIUSER_NEXT #26). Stdlib only.

On Windows a virus scanner, the indexer or a reader that has the target open makes ``os.replace`` fail with
PermissionError for a moment, and a reader that meets the writer's replace gets PermissionError too. Every daemon
state file (bridge.json, tokens, status files) goes through these three helpers instead of its own retry loop:

    write_text(path, text, private=False)   unique temp file + fsync + replace with retry (0600 when private, POSIX)
    replace(src, dst)                       os.replace with a bounded retry on PermissionError
    read_text(path)                         read with a bounded retry on PermissionError (FileNotFoundError is raised)
"""
import os
import time
import uuid
from pathlib import Path

ATTEMPTS = 20
PAUSE_S = 0.05


def replace(src, dst, attempts=ATTEMPTS):
    for i in range(attempts):
        try:
            os.replace(str(src), str(dst))
            return
        except PermissionError:
            if i == attempts - 1:
                raise
            time.sleep(PAUSE_S)


def write_text(path, text, private=False, encoding='utf-8'):
    """Atomically replace ``path`` with ``text``. A unique temp name per write, so two writers never share one."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name('.%s.%s.tmp' % (path.name, uuid.uuid4().hex[:12]))
    fd = os.open(str(tmp), os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600 if private else 0o644)
    try:
        with os.fdopen(fd, 'w', encoding=encoding) as f:
            f.write(text)
            f.flush()
            os.fsync(f.fileno())
        replace(tmp, path)
    finally:
        try:
            tmp.unlink()
        except OSError:
            pass
    if private and os.name != 'nt':
        os.chmod(str(path), 0o600)


def read_text(path, attempts=5, encoding='utf-8'):
    for i in range(attempts):
        try:
            return Path(path).read_text(encoding=encoding)
        except FileNotFoundError:
            raise
        except PermissionError:
            if i == attempts - 1:
                raise
            time.sleep(0.02)
    raise OSError('unreadable: %s' % path)
