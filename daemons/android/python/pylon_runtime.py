"""Small in-process adapter for explicitly bundled, read-only Pylon apps."""
import asyncio
import json
import sys

import device_app
import pylon_bundles


class Operations:
    def __init__(self):
        self.handlers = {}

    def op(self, name, handler, *, facets, safety, description):
        if safety != "read_only" or "in_process" not in facets or name in self.handlers:
            raise ValueError("Invalid embedded operation")
        self.handlers[name] = handler


def register(module):
    ops = Operations()
    module.register(ops)
    return ops.handlers


APPS = {"android/device": register(device_app)}


def invoke(app, op, arguments, snapshot, root=None):
    if app == "android/device" and op in ("storage", "server"):
        import phone_services
        return json.dumps(phone_services.invoke(op, json.loads(arguments), root))
    if app != "android/packages":
        return dispatch(app, op, json.loads(arguments), snapshot, APPS.get(app, {}).get(op))
    if root is None or len(arguments) > 32768:
        return json.dumps({"ok": False, "error": "Invalid package request"})
    if op == "list":
        return json.dumps(pylon_bundles.inventory(root))
    if op != "call":
        return json.dumps({"ok": False, "error": "Unknown package action"})
    try:
        request = json.loads(arguments)
        target, operation = request["package"], request["operation"]
        params = request.get("params", {})
        if not isinstance(params, dict):
            raise ValueError()
        info, handler = pylon_bundles.resolve(root, target, operation, register)
        result = dispatch(target, operation, params, snapshot, handler, info)
        if len(result) > 65536:
            raise ValueError()
        return result
    except (Exception, SystemExit):
        return json.dumps({"ok": False, "error": "Check installed package, operation and arguments"})


def dispatch(app, op, args, snapshot, handler, info=None):
    if handler is None:
        return json.dumps({"ok": False, "error": "Unknown packaged operation"})
    ctx = {"device": json.loads(snapshot)}
    result = handler(args, ctx)
    if asyncio.iscoroutine(result):
        result = asyncio.run(result)
    if info:
        result["package"] = info
    result["runtime"] = {"engine": sys.implementation.name, "version": sys.version.split()[0],
                         "app": app, "operation": op}
    return json.dumps(result, allow_nan=False)
