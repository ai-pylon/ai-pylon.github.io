"""Deploy a trusted app directory over authorized ADB to the debug bridge."""
import argparse
import base64
import hashlib
import io
import json
from pathlib import Path
import shlex
import subprocess
import sys
import uuid
import zipfile

sys.path.insert(0, str(Path(__file__).resolve().parent / "python"))
from pylon_bundles import MEMBERS, filename, inspect_bundle


def pack(folder):
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as archive:
        for name in sorted(MEMBERS):
            data = (folder / name).read_bytes()
            archive.writestr(zipfile.ZipInfo(name), data)
    raw = out.getvalue()
    info, source = inspect_bundle(raw)
    compile(source, "impl/core.py", "exec")
    return info, raw


def deploy(serial, command, source):
    def shell(script, data=None):
        cmd = "run-as org.pylon.bridge sh -c " + shlex.quote(
            "set -eu; umask 077; mkdir -p files/packages; cd files/packages; " + script)
        r = subprocess.run(["adb", "-s", serial, "shell", "-T", cmd], input=data,
                           stdout=subprocess.PIPE, timeout=30, check=True)
        return r.stdout.decode().strip()

    if command == "install":
        info, raw = pack(Path(source))
        name = filename(info["id"])
    else:
        name = filename(source)
    tmp = "stage-" + uuid.uuid4().hex
    # Only validated package names and generated values enter shell commands.
    if command == "remove":
        shell(f"rm -f {name} {name}.previous")
        return {"removed": source}
    if command == "rollback":
        shell(f"mv {name}.previous {name}")
        return {"restored": source}
    try:
        digest = shell(f"base64 -d > {tmp}; sha256sum {tmp}", base64.b64encode(raw) + b"\n")
        if digest.split()[0] != hashlib.sha256(raw).hexdigest():
            raise RuntimeError("Package transfer failed verification")
        shell(f"if test -f {name} && ! cmp -s {tmp} {name}; then "
              f"cp {name} {tmp}.backup; mv {tmp}.backup {name}.previous; fi; mv {tmp} {name}")
    finally:
        shell(f"rm -f {tmp} {tmp}.backup")
    return info


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--serial", required=True)
    parser.add_argument("command", choices=["install", "rollback", "remove"])
    parser.add_argument("source", help="App directory to install, or app ID for rollback/remove")
    options = parser.parse_args()
    print(json.dumps(deploy(options.serial, options.command, options.source), indent=2))
