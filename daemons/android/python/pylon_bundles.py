"""Trusted, USB-installed Pylon packages. The network cannot modify this directory."""
import hashlib
import io
import json
from pathlib import Path
import re
from types import ModuleType
import zipfile

LIMIT = 256 * 1024
MEMBERS = {"manifest.json", "impl/core.py"}
ID = re.compile(r"[a-z][a-z0-9_]{0,39}(?:/[a-z][a-z0-9_]{0,39}){1,2}")
OP = re.compile(r"[a-z][a-z0-9_]{0,48}")


def filename(app):
    if not isinstance(app, str) or not ID.fullmatch(app) or app.startswith(("android/", "providers/")) or app == "personal/library/music":
        raise ValueError("Invalid or reserved package ID")
    return app.replace("/", "-") + ".pylon"


def inspect_bundle(raw):
    if len(raw) > LIMIT:
        raise ValueError("Package exceeds 256 KiB")
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        if len(z.infolist()) != 2 or set(z.namelist()) != MEMBERS or sum(i.file_size for i in z.infolist()) > LIMIT:
            raise ValueError("Expected manifest.json and impl/core.py only")
        manifest = json.loads(z.read("manifest.json"))
        source = z.read("impl/core.py")
    filename(manifest["id"])
    ops = manifest["operations"]
    if not isinstance(ops, dict) or not 1 <= len(ops) <= 32 or any(
            not OP.fullmatch(k) or not isinstance(v, dict) or v.get("safety") != "read_only" for k, v in ops.items()):
        raise ValueError("Only read-only operations are supported")
    if type(manifest["version"]) is not int or manifest["version"] < 1:
        raise ValueError("Use a positive integer version")
    info = {"id": manifest["id"], "version": manifest["version"], "operations": sorted(ops),
            "sha256": hashlib.sha256(raw).hexdigest()}
    return info, source


def read(path):
    if path.is_symlink() or not path.is_file():
        raise ValueError("Package unavailable")
    with path.open("rb") as f:
        info, source = inspect_bundle(f.read(LIMIT + 1))
    if path.name != filename(info["id"]):
        raise ValueError("Package ID mismatch")
    return info, source


def inventory(root):
    entries = []
    invalid = 0
    for path in sorted(Path(root).glob("*.pylon"))[:64]:
        try:
            entries.append(read(path)[0])
        except Exception:
            invalid += 1
    return {"ok": True, "packages": entries, "invalid": invalid}


def resolve(root, app, op, register):
    path = Path(root) / filename(app)
    info, source = read(path)
    if op not in info["operations"]:
        raise ValueError("Unknown operation")
    # Only the owner-installed, private artifact supplies code. No request text is compiled.
    module = ModuleType("pylon_app_" + info["sha256"])
    exec(compile(source, info["id"] + "/impl/core.py", "exec"), module.__dict__)
    handlers = register(module)
    if sorted(handlers) != info["operations"]:
        raise ValueError("Manifest does not match registration")
    return info, handlers[op]

def review(root, encoded, install=False):
    """Only called by the native verifier and the local approval dialog."""
    import base64
    import os
    import tempfile
    raw = base64.b64decode(encoded, validate=True)
    info, source = inspect_bundle(raw)
    compile(source, info["id"] + "/impl/core.py", "exec")
    directory = Path(root)
    path = directory / filename(info["id"])
    previous = path.read_bytes() if path.exists() else None
    current = inspect_bundle(previous)[0]["version"] if previous else 0
    if info["version"] <= current:
        raise ValueError("Version must increase")
    if install:
        directory.mkdir(exist_ok=True)
        for dest, data in [(path.with_suffix(".pylon.previous"), previous), (path, raw)]:
            if data is None:
                continue
            with tempfile.NamedTemporaryFile(dir=directory, delete=False) as f:
                tmp = Path(f.name)
                f.write(data)
                f.flush()
                os.fsync(f.fileno())
            try:
                os.replace(tmp, dest)
            finally:
                tmp.unlink(missing_ok=True)
    return json.dumps(info)

