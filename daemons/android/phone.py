"""Control a registered Android host via the local Pylon gateway."""
import argparse
import base64
import json
from pathlib import Path
import sys
import urllib.request

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "pylon-server" / "install"))
import work_cli


HOST = "android"


def invoke(app, op, **args):
    call = dict(host=HOST, app=app, op=op, args=args, confirm=True)
    if app == "providers/pylon" and op == "android_wake":
        call = dict(host=HOST, confirm=True)
        route = dict(host="vm", app=app, op=op, args=call, confirm=True)
    else:
        route = dict(host="vm", app="providers/pylon", op="call", args=call, confirm=True)
    req = urllib.request.Request(work_cli._gateway_url() + "/v1/apps/providers/pylon/call",
        json.dumps(route).encode(), {"Content-Type": "application/json",
                                    "Authorization": "Bearer " + work_cli._api_token()})
    with urllib.request.urlopen(req, timeout=30) as response:
        result = json.load(response)
    if result.get("offline") or result.get("stale"):
        raise RuntimeError("Phone is offline")
    if not result.get("ok"):
        raise RuntimeError(result.get("error") or "Phone command failed")
    return result


def download(dest):
    files = invoke("android/files", "list")["files"]
    if len(files) != 1:
        raise RuntimeError("Choose Share one file in Pylon Bridge first")
    item = files[0]
    if not 0 <= item["size"] <= 1048576:
        raise RuntimeError("Invalid snapshot size")
    data = bytearray()
    while True:
        part = invoke("android/files", "read", id=item["id"], offset=len(data))
        chunk = base64.b64decode(part["data"], validate=True)
        data.extend(chunk)
        if part["next"] != len(data) or len(data) > item["size"]:
            raise RuntimeError("Unexpected file range")
        if part["eof"] and len(data) == item["size"]:
            break
        if not chunk or part["eof"]:
            raise RuntimeError("Incomplete file")
    with dest.open("xb") as out:
        out.write(data)
    return {"saved": str(dest), "bytes": len(data)}


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    global HOST
    cli.add_argument("--host", default="android")
    commands = cli.add_subparsers(dest="action", required=True)
    status = commands.add_parser("status")
    status.add_argument("--low-battery-pct", type=int, default=20)
    status.add_argument("--low-storage-pct", type=int, default=10)
    for name in ["apps", "files", "packages", "wake"]:
        commands.add_parser(name)
    call = commands.add_parser("call")
    call.add_argument("package")
    call.add_argument("operation")
    call.add_argument("--params", type=json.loads, default={})
    commands.add_parser("notify").add_argument("message")
    commands.add_parser("open").add_argument("package")
    commands.add_parser("vibrate").add_argument("ms", type=int, nargs="?", default=250)
    commands.add_parser("get").add_argument("destination", type=Path)
    service = commands.add_parser("service")
    service.add_argument("operation",choices=["request","result","storage","tasks","backup","link","server"])
    service.add_argument("params",type=json.loads,nargs="?",default={})
    params = vars(cli.parse_args())
    HOST = params.pop("host")
    op = params.pop("action")
    if op == "service":
        return invoke("android/device", params["operation"], confirm=True, **params["params"])
    if op == "wake":
        return invoke("providers/pylon", "android_wake")
    if op == "packages":
        return invoke("android/packages", "list")
    if op == "call":
        return invoke("android/packages", "call", **params)
    if op == "get":
        return download(params["destination"])
    if op == "apps":
        return invoke("providers/pylon", "whoami")
    if op == "files":
        return invoke("android/files", "list")
    return invoke("android/device", "open_app" if op == "open" else op,
                  confirm=op != "status", **params)


if __name__ == "__main__":
    try:
        print(json.dumps(main(), indent=2))
    except (RuntimeError, OSError, ValueError, KeyError) as error:
        sys.exit(str(error))
