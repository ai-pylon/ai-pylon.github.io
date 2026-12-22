"""Optional private build. The archive is an APK asset, never provided by a request."""
import asyncio
import base64
import hashlib
import importlib.util
import json
import io
import os
from pathlib import Path
import re
import sys
import tempfile
import zipfile

HOME = "platform/home"
PAGE = "/apps/platform/home/"
STATUS = "/v1/apps/android/device/status"
SUMMARY = "/v1/apps/platform/home/summary"
APP_ID_RE = re.compile(r"^[a-z0-9_]+(?:/[a-z0-9_]+){1,2}$")
_FALLBACK_CATALOG = [
    {
        "app_id": HOME,
        "api_dir": "platform/home",
        "allowed_ops": ["summary"],
        "requires_capabilities": [],
        "optional_dependencies": [],
        "description": "Browse the apps running on this Android server.",
        "pages": [
            {"url": PAGE, "file": "pages/platform/home/index.htm"},
            {"url": PAGE + "index.htm", "file": "pages/platform/home/index.htm"},
            {"url": PAGE + "assets/home.js", "file": "pages/platform/home/assets/home.js"},
        ],
    },
    {
        "app_id": "android/device",
        "api_dir": "android/device",
        "allowed_ops": None,
        "requires_capabilities": [],
        "optional_dependencies": [],
        "pages": [
            {"url": "/apps/android/device/", "file": "pages/android/device/index.htm"},
            {"url": "/apps/android/device/assets/device.js", "file": "pages/android/device/assets/device.js"},
        ],
    },
]
_instance = None


def load(backend, root):
    global _instance
    if _instance is None:
        payload = backend.homePack()
        if payload is not None:
            _instance = Home(base64.b64decode(str(payload), validate=True), Path(root), backend)
    else:
        _instance.backend = backend
    return _instance


class Home:
    def __init__(self, payload, root, backend):
        self.backend = backend
        folder = root / ("home-" + hashlib.sha256(payload).hexdigest())
        if not folder.is_dir():
            with tempfile.TemporaryDirectory(dir=root) as tmp:
                target = Path(tmp) / "home"
                with zipfile.ZipFile(io.BytesIO(payload)) as archive:
                    archive.extractall(target)
                target.rename(folder)
        server = folder / "pylon-server"
        self.client = folder / "pylon-client"
        os.environ["PYLON2_DATA_DIR"] = str(root / "framework-data")
        if str(server) not in sys.path:
            sys.path.insert(0, str(server))
        from framework import apphost, registry
        self.host = apphost.HOST
        self.registry = registry.REGISTRY
        manifest_path = folder / "catalog.json"
        if manifest_path.is_file():
            entries = json.loads(manifest_path.read_text(encoding="utf-8")).get("apps") or []
        else:
            entries = _FALLBACK_CATALOG
        self.catalog = {}
        self.files = {}
        for entry in entries:
            app_id = str(entry.get("app_id") or "")
            if not APP_ID_RE.fullmatch(app_id):
                raise ValueError("Invalid app_id in catalog: " + app_id)
            missing = []
            for dep in entry.get("optional_dependencies") or []:
                if importlib.util.find_spec(str(dep)) is None:
                    missing.append("python:" + str(dep))
            loaded = False
            if entry.get("native"):
                loaded = not missing
            else:
                api_dir = server / "api" / str(entry.get("api_dir") or app_id)
                if not missing and api_dir.is_dir():
                    try:
                        app = self.host.load(str(api_dir))
                        if app.app_id != app_id:
                            raise ValueError("Unexpected app_id: " + app.app_id)
                        allowed = entry.get("allowed_ops")
                        if isinstance(allowed, list):
                            if app_id == HOME and app.ops.table["summary"]["safety"] != "read_only":
                                raise ValueError("Unexpected Home contract")
                            app.ops.table = {k: app.ops.table[k] for k in allowed if k in app.ops.table}
                        loaded = True
                    except Exception as exc:
                        if app_id == HOME:
                            raise
                        missing.append("module:" + type(exc).__name__)
                elif not api_dir.is_dir():
                    missing.append("package:" + app_id)
            self.catalog[app_id] = {
                "entry": entry,
                "loaded": loaded,
                "needs_capabilities": list(entry.get("requires_capabilities") or []),
                "missing_prerequisites": missing,
            }
            for page in entry.get("pages") or []:
                url = str(page.get("url") or "")
                rel = str(page.get("file") or "")
                target = (self.client / rel).resolve()
                if url.startswith("/apps/") and target.is_relative_to(self.client.resolve()) and target.is_file():
                    self.files[url] = target
        for file in (self.client / "appui").rglob("*"):
            if file.is_file() and file.suffix in (".js", ".css"):
                self.files["/" + file.relative_to(self.client).as_posix()] = file

    async def summary(self):
        return await self.host.invoke(HOME, "summary", {}, {}, require_facet="http")

    def loaded_apps(self):
        """Return {app_id: sorted_ops} for every non-native Python app loaded in AppHost."""
        out = {}
        for app_id, meta in self.catalog.items():
            if not meta.get("loaded") or meta["entry"].get("native"):
                continue
            app = (getattr(self.host, "_apps", {}) or {}).get(app_id)
            if app is not None and hasattr(app, "ops") and isinstance(app.ops.table, dict):
                out[app_id] = sorted(app.ops.table.keys())
        return out

    async def invoke_app(self, app_id, op, args=None, ctx=None):
        """Invoke an op on a loaded non-native embedded_home app through AppHost."""
        if not isinstance(app_id, str) or not APP_ID_RE.fullmatch(app_id):
            return {"ok": False, "error": "Invalid app_id"}
        if not isinstance(op, str) or not re.fullmatch(r"[a-z0-9_.-]{1,80}", op):
            return {"ok": False, "error": "Invalid operation"}
        meta = self.catalog.get(app_id)
        if not meta or not meta.get("loaded") or meta["entry"].get("native"):
            return None
        app = (getattr(self.host, "_apps", {}) or {}).get(app_id)
        if app is None or op not in getattr(app.ops, "table", {}):
            return {"ok": False, "error": f"Unknown operation {app_id}.{op}"}
        call_ctx = dict(ctx) if isinstance(ctx, dict) else {"user": "owner", "role": "admin"}
        if app_id == "android/device" and op == "status" and "device" not in call_ctx:
            call_ctx["device"] = json.loads(str(await asyncio.to_thread(self.backend.invoke, "android/device/status", "{}")))
        result = await self.host.invoke(app_id, op, args if isinstance(args, dict) else {}, call_ctx, require_facet="http")
        return result if isinstance(result, dict) else {"ok": True, "result": result}

    async def read(self, path):
        if path == "/v1/apps":
            by_id = {app["app_id"]: app for app in self.host.view()}
            apps = []
            for app_id, meta in self.catalog.items():
                entry = meta["entry"]
                raw = by_id.get(app_id)
                if raw is not None:
                    item = {key: raw[key] for key in ("app_id", "title", "description", "url", "group", "ops") if key in raw}
                    if entry.get("description"):
                        item["description"] = entry["description"]
                else:
                    item = {
                        "app_id": app_id,
                        "title": entry.get("title") or app_id.split("/")[-1].replace("_", " ").title(),
                        "description": entry.get("description") or "Unavailable on this phone until prerequisites are met.",
                        "url": entry.get("url") or "",
                        "group": entry.get("group") or app_id.split("/")[0],
                        "ops": list(entry.get("ops") or []),
                    }
                if meta["needs_capabilities"]:
                    item["needs_capabilities"] = list(meta["needs_capabilities"])
                if meta["missing_prerequisites"]:
                    item["missing_prerequisites"] = list(meta["missing_prerequisites"])
                apps.append(item)
            return {"ok": True, "apps": apps}, "application/json"
        if path == "/v1/endpoints":
            return {"ok": True, "endpoints": self.registry.endpoints_view()}, "application/json"
        if path == STATUS:
            device = json.loads(str(await asyncio.to_thread(self.backend.invoke, "android/device/status", "{}")))
            return await self.host.invoke("android/device", "status", {}, {"device": device}, require_facet="http"), "application/json"
        if path == SUMMARY:
            return await self.summary(), "application/json"
        file = self.files[path]
        mime = {".htm": "text/html; charset=utf-8", ".js": "application/javascript", ".css": "text/css"}
        return await asyncio.to_thread(file.read_bytes), mime[file.suffix]
