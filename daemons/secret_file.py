"""Secrets at rest for the daemons (APPFORGE_MULTIUSER_NEXT #6). Stdlib only (ctypes on Windows).

On Windows a secret file holds ``dpapi:v1:<base64>`` - the value sealed with DPAPI in the CURRENT USER's scope
(CryptProtectData, plus a fixed per-purpose entropy): another Windows user, or a copy of the file on another
machine, cannot unseal it. Elsewhere the file is plaintext, owner-only (0600) as before.

    write(path, value, purpose)   seal (Windows) and write atomically, owner-only
    read(path, purpose)           -> the value; a legacy plaintext file is read and re-sealed in place (migration)
"""
import base64
import os
from pathlib import Path

import atomic_io

PREFIX = 'dpapi:v1:'


def available():
    return os.name == 'nt'


def _blob_api():
    import ctypes
    from ctypes import wintypes

    class BLOB(ctypes.Structure):
        _fields_ = [('cbData', wintypes.DWORD), ('pbData', ctypes.POINTER(ctypes.c_char))]
    crypt32, kernel32 = ctypes.windll.crypt32, ctypes.windll.kernel32
    kernel32.LocalFree.argtypes = [ctypes.c_void_p]
    kernel32.LocalFree.restype = ctypes.c_void_p

    def blob(data):
        buf = ctypes.create_string_buffer(data, len(data))
        return BLOB(len(data), ctypes.cast(buf, ctypes.POINTER(ctypes.c_char))), buf

    def take(out):
        try:
            return ctypes.string_at(out.pbData, out.cbData)
        finally:
            kernel32.LocalFree(ctypes.cast(out.pbData, ctypes.c_void_p))
    return ctypes, crypt32, BLOB, blob, take


def protect(data, purpose):
    ctypes, crypt32, BLOB, blob, take = _blob_api()
    src, _k1 = blob(data)
    ent, _k2 = blob(('pylon:' + purpose).encode('utf-8'))
    out = BLOB()
    if not crypt32.CryptProtectData(ctypes.byref(src), None, ctypes.byref(ent), None, None, 0x1, ctypes.byref(out)):
        raise OSError('CryptProtectData failed (%d)' % ctypes.GetLastError())
    return take(out)


def unprotect(data, purpose):
    ctypes, crypt32, BLOB, blob, take = _blob_api()
    src, _k1 = blob(data)
    ent, _k2 = blob(('pylon:' + purpose).encode('utf-8'))
    out = BLOB()
    if not crypt32.CryptUnprotectData(ctypes.byref(src), None, ctypes.byref(ent), None, None, 0x1, ctypes.byref(out)):
        raise OSError('CryptUnprotectData failed (%d): sealed for another user or machine' % ctypes.GetLastError())
    return take(out)


def write(path, value, purpose):
    text = value
    if available():
        text = PREFIX + base64.b64encode(protect(value.encode('utf-8'), purpose)).decode('ascii')
    atomic_io.write_text(Path(path), text + '\n', private=True)


def read(path, purpose, migrate=True):
    """-> the secret (stripped). Raises OSError when missing or (Windows) sealed for someone else."""
    raw = atomic_io.read_text(Path(path)).strip()
    if raw.startswith(PREFIX):
        if not available():
            raise OSError('a DPAPI-sealed secret can only be read on its Windows machine')
        return unprotect(base64.b64decode(raw[len(PREFIX):]), purpose).decode('utf-8').strip()
    if raw and migrate and available():
        try:
            write(path, raw, purpose)            # a legacy plaintext token: sealed from now on
        except OSError:
            pass
    return raw
