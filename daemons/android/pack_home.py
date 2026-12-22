"""Build the optional, private Pylon Home payload from reviewed source paths."""
import ast
import json
import os
from pathlib import Path
import re
import sys
import zipfile

APP_ID_RE = re.compile(r"^[a-z0-9_]+(?:/[a-z0-9_]+){1,2}$")
DEFAULT_CATALOG = [
    {
        "app_id": "platform/home",
        "api_dir": "platform/home",
        "allowed_ops": ["summary"],
        "requires_capabilities": [],
        "optional_dependencies": [],
        "description": "Browse the apps running on this Android server.",
        "pages": [
            {"url": "/apps/platform/home/", "file": "pages/platform/home/index.htm"},
            {"url": "/apps/platform/home/index.htm", "file": "pages/platform/home/index.htm"},
            {"url": "/apps/platform/home/assets/home.js", "file": "pages/platform/home/assets/home.js"},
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
    {
        "app_id": "android/packages",
        "native": True,
        "title": "Android Packages",
        "description": "List, run, and review signed Python packages installed on this Android phone.",
        "url": "/apps/platform/app_manager/",
        "group": "android",
        "ops": ["list", "call", "stage"],
        "requires_capabilities": [],
        "optional_dependencies": [],
        "pages": [],
    },
    {
        "app_id": "android/files",
        "native": True,
        "title": "Android Shared Files",
        "description": "List and download read-only files (up to 1 MiB) shared from this Android phone.",
        "url": "/apps/android/files/",
        "group": "android",
        "ops": ["list", "read"],
        "requires_capabilities": [],
        "optional_dependencies": [],
        "pages": [],
    },
    {
        "app_id": "android/automation",
        "native": True,
        "title": "Android Automation",
        "description": "Record and run Android UI automation cases with live screen capture, filmstrip runs, and wireless Bridge actions.",
        "url": "/apps/android/automation/",
        "group": "android",
        "ops": ["list", "set", "run", "runs", "adb_devices", "adb_screenshot", "adb_action"],
        "requires_capabilities": [],
        "optional_dependencies": [],
        "pages": [],
    },
    {
        "app_id": "file/vfs",
        "native": True,
        "title": "Android Folders (VFS)",
        "description": "Browse connected Android folders over the owner-only VFS bridge.",
        "url": "/apps/file/vfs/",
        "group": "file",
        "ops": ["locations", "list", "stat", "read", "read_bytes", "write", "mkdir"],
        "requires_capabilities": [],
        "optional_dependencies": [],
        "pages": [],
    },
    {
        "app_id": "personal/library/music",
        "native": True,
        "title": "Music Player",
        "description": "Play tracks on this Android phone via Direct Google Drive or Pylon relay.",
        "url": "/apps/personal/library/music/",
        "group": "personal",
        "ops": ["load", "range", "play", "pause", "status"],
        "requires_capabilities": [],
        "optional_dependencies": [],
        "pages": [],
    },
    {
        "app_id": "platform/feedback",
        "api_dir": "platform/feedback",
        "allowed_ops": None,
        "requires_capabilities": [],
        "optional_dependencies": [],
        "description": "File and review feedback or issue reports directly on this Android server.",
        "pages": [],
    },
    {
        "app_id": "tools/tool_catalog",
        "api_dir": "tools/tool_catalog",
        "allowed_ops": None,
        "requires_capabilities": [],
        "optional_dependencies": [],
        "description": "Inspect the catalog of Pylon tools and operations loaded on this Android server.",
        "pages": [],
    },
    {
        "app_id": "file/zip",
        "api_dir": "file/zip",
        "allowed_ops": None,
        "requires_capabilities": [],
        "optional_dependencies": [],
        "description": "Inspect and extract ZIP archives using embedded Python.",
        "pages": [],
    },
    *[
        {
            "app_id": _aid,
            "api_dir": _aid,
            "allowed_ops": None,
            "requires_capabilities": [],
            "optional_dependencies": [],
            "description": _desc,
            "pages": [],
        }
        for _aid, _desc in [
            ("ai/vrs", "Virtual Retrieval Service — query grounded document collections."),
            ("analytics/csv_viewer", "Inspect and query CSV files using pure Python."),
            ("analytics/xlsx_viewer", "Inspect Excel spreadsheets using pure Python."),
            ("file/disk", "Inspect disk usage and storage layout."),
            ("google/drive_dupes", "Inspect Google Drive duplicate scan reports."),
            ("google/drive_index", "Browse indexed Google Drive metadata."),
            ("knowledge/federation", "Federated search across connected knowledge sources."),
            ("knowledge/spec_analyzer", "Analyze specification documents and references."),
            ("platform/layers", "Browse VFS, VIS, and VRS workspace layers."),
            ("platform/log", "Inspect structured Pylon server logs."),
            ("platform/ops", "Inspect Pylon operations and diagnostics."),
            ("platform/appui_guide", "Browse AppUI components and sidebar registry."),
            ("platform/backend_manager", "Inspect and manage connected Pylon backends."),
            ("platform/work_queue", "Inspect queued background work items."),
            ("sync/file_sync", "Compare and sync workspace files with peers."),
            ("system/endpoints", "Inspect registered Pylon endpoints and capabilities."),
            ("system/wakeup", "Wake sleeping hosts on demand."),
            ("tools/tool_feedback", "Inspect and file tool feedback items."),
        ]
    ],
]

MODULES = """
app_packs appcall apphost daemon_update_history data data_layout fs_safe host_config
hosting/__init__ hosting/app_deployment hosting/app_discovery hosting/app_index
hosting/app_metadata hosting/app_sources hosting/release_index import_warm log
logging/__init__ logging/log_fingerprint logging/log_monthly logging/log_router
logging/log_store op_metrics paths redaction registry tool_sources
""".split()
HOME = "platform/home"
IMPL = "__init__ core ph_github_sync ph_github_web ph_hub ph_ops ph_secret_scan".split()
DESKTOP_CAPS = frozenset({"cap:system.cdp", "cap:system.browser.cookie", "cap:system.shell", "cap:system.ocr", "cap:system.win32"})
DENIED_AUTO_APPS = frozenset({
    "system/terminal", "platform/auth_ssh", "platform/deploy",
    "platform/work_runner", "platform/credential", "platform/home", "android/device",
})


def _resolve_api_dir(workspace, app_id, api_dir=None, include_personal=False):
    """Locate an app's api directory in pylon-server/api or optional pylon-apps-personal."""
    server_api = workspace / "pylon-server" / "api" / (api_dir or app_id)
    if server_api.is_dir() and (server_api / "manifest.json").is_file():
        return server_api
    if include_personal and app_id.startswith("personal/"):
        sub = app_id[len("personal/"):]
        personal_api = workspace / "pylon-apps-personal" / sub / "api"
        if personal_api.is_dir() and (personal_api / "manifest.json").is_file():
            return personal_api
    return None


def discover_pure_python_apps(workspace, include_personal=False):
    """Return catalog entries for pure-Python stdlib apps compatible with Android embedded AppHost."""
    stdlib = set(sys.stdlib_module_names) | {"framework", "fwk", "impl", "interfaces", "apps"}
    roots = [workspace / "pylon-server" / "api"]
    if include_personal and (workspace / "pylon-apps-personal").is_dir():
        roots.append(workspace / "pylon-apps-personal")
    found = []
    seen = set()
    for base in roots:
        if not base.is_dir():
            continue
        for mpath in sorted(base.rglob("manifest.json")):
            try:
                manifest = json.loads(mpath.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                continue
            app_id = str(manifest.get("id") or "")
            if not app_id or app_id in seen or app_id in DENIED_AUTO_APPS or not APP_ID_RE.fullmatch(app_id):
                continue
            caps = [c.get("name") if isinstance(c, dict) else c
                    for c in (manifest.get("needs_capabilities") or [])
                    if not (isinstance(c, dict) and c.get("optional"))]
            if any(c in DESKTOP_CAPS for c in caps):
                continue
            impl_dir = mpath.parent / "impl"
            if not impl_dir.is_dir():
                continue
            py_files = [p for p in impl_dir.rglob("*.py") if "tests" not in p.parts and "__pycache__" not in p.parts]
            if not py_files:
                continue
            local_mods = {p.stem for p in py_files}
            ext = set()
            ok = True
            for pf in py_files:
                try:
                    tree = ast.parse(pf.read_text(encoding="utf-8", errors="ignore"))
                except SyntaxError:
                    ok = False
                    break
                for node in ast.walk(tree):
                    if isinstance(node, ast.Import):
                        for a in node.names:
                            top = a.name.split(".")[0]
                            if top not in stdlib and top not in local_mods:
                                ext.add(top)
                    elif isinstance(node, ast.ImportFrom) and node.level == 0 and node.module:
                        top = node.module.split(".")[0]
                        if top not in stdlib and top not in local_mods:
                            ext.add(top)
            if not ok or ext:
                continue
            seen.add(app_id)
            found.append({
                "app_id": app_id,
                "api_dir": app_id,
                "include_personal": app_id.startswith("personal/"),
                "allowed_ops": None,
                "requires_capabilities": list(caps),
                "optional_dependencies": [],
                "description": str(manifest.get("description") or "")[:240],
                "pages": [],
            })
    return found


def mobile_home(source):
    """Adjust desktop shortcuts only in the Android payload. Fail if the upstream layout changes."""
    def replace_block(start, end, replacement):
        nonlocal source
        left = source.index(start)
        right = source.index(end, left)
        source = source[:left] + replacement + source[right:]

    replace_block("    var mgr = esc(", "  function miniEl(", """
    box.innerHTML =
      '<span class="hp-stat"><b>' + S.apps.length + '</b> apps</span>' +
      '<span class="hp-stat"><b>' + live + '</b> connected phones</span>' +
      '<a class="hp-stat" href="/v1/apps/platform/home/summary">View summary JSON</a>';
    $('#hp-sub').textContent = 'Running locally on Android with the embedded Python runtime.';
  }

""")
    replace_block("    var heroButtons = ANDROID_MODE", "    el.innerHTML =", """    var heroButtons = '<a class="hp-btn primary" href="/apps/android/device/">Device status</a>';
""")
    replace_block("          (ANDROID_MODE ? '' : '<a class=\"meta\" href=", "        '<div class=\"hp-bar\"", "        '</div>' +\n")
    replace_block("    // a SHARED frontend", "    renderStrip();", "")
    replace_block(", { id: 'manager'", "] },", "")
    replace_block("        else if (id === 'manager')", "      },\n      content:", "")
    return source.replace("'pylon-server'", "'Pylon Server'")


def pack(destination, catalog=None):
    entries = list(DEFAULT_CATALOG if catalog is None else catalog)
    for entry in entries:
        if not APP_ID_RE.fullmatch(str(entry.get("app_id", ""))):
            raise ValueError("Invalid app_id in catalog: " + str(entry.get("app_id")))
    workspace = Path(__file__).resolve().parents[3]
    server, client = workspace / "pylon-server", workspace / "pylon-client"
    sys.path.insert(0, str(server))
    sys.dont_write_bytecode = True
    os.environ["PYLON2_DATA_DIR"] = str(destination.parent / "host-build-data")
    from framework import bundler, paths
    if Path(paths.APPUI_DIR).resolve() != (client / "appui").resolve():
        raise RuntimeError("Expected workspace AppUI sources")
    source = (client / "appui/loader.js").read_text(encoding="utf8")

    def definitions(name):
        return ast.literal_eval(re.search(r"var _"+name+r" = (.*?);", source, re.S)[1])

    deps = definitions("bundleDeps")
    names = set()

    def include(name):
        if name in names:
            return
        names.add(name)
        for dep in deps.get(name, []):
            include(dep)

    for bundle in ("foundation", "shell"):
        include(bundle)
    with zipfile.ZipFile(destination, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        def copy(base, rel):
            path = base / rel
            if not path.resolve().is_relative_to(base.resolve()) or not path.is_file():
                raise RuntimeError("Missing or invalid source: "+rel)
            archive.write(path, base.name+"/"+rel)

        copy(server, "framework/__init__.py")
        for mod in MODULES:
            if (server / ("fwk/" + mod + ".py")).is_file():
                copy(server, "fwk/" + mod + ".py")
        copy(server, "api/"+HOME+"/manifest.json")
        for mod in IMPL:
            copy(server, "api/"+HOME+"/impl/"+mod+".py")
        # Pack any additional non-native pure-Python apps declared in the catalog with an explicit api_dir
        for entry in entries:
            aid = str(entry.get("app_id") or "")
            if entry.get("native") or aid in (HOME, "android/device") or not entry.get("api_dir"):
                continue
            src_api = _resolve_api_dir(workspace, aid, entry.get("api_dir"), include_personal=bool(entry.get("include_personal")))
            if src_api is None:
                continue
            target_prefix = "pylon-server/api/" + str(entry.get("api_dir") or aid)
            archive.write(src_api / "manifest.json", target_prefix + "/manifest.json")
            impl_root = src_api / "impl"
            if impl_root.is_dir():
                for py_file in sorted(impl_root.rglob("*.py")):
                    if "tests" in py_file.parts or "__pycache__" in py_file.parts:
                        continue
                    rel = py_file.relative_to(src_api).as_posix()
                    archive.write(py_file, target_prefix + "/" + rel)
        mobile = Path(__file__).resolve().parent
        home = client/"pages/platform/home"
        # AppUI has no desktop session here. Suppress desktop-only logging and routing probes.
        page = (home/"index.htm").read_text(encoding="utf8").replace("<head>",
            "<head>\n  <script>window.__PYLON_ANONYMOUS__=true;</script>")
        archive.writestr("pylon-client/pages/platform/home/index.htm",page)
        archive.writestr("pylon-client/pages/platform/home/assets/home.js",
                         mobile_home((home/"assets/home.js").read_text(encoding="utf8")))
        archive.write(mobile/"device_core.py", "pylon-server/api/android/device/impl/core.py")
        archive.writestr("pylon-server/api/android/device/manifest.json",
            '{"title":"Device status","description":"View the host phone battery, storage, uptime and embedded Python version."}')
        archive.write(mobile/"device.js","pylon-client/pages/android/device/assets/device.js")
        page = page.replace("platform-home","android-device")
        page = re.sub(r'assets/home\.js[^"]*', "assets/device.js",page).replace("pylon-server \u2014 home","Android device")
        style = """
        .phone-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr));gap:16px}
        .phone-stats article{display:grid;gap:8px;border:1px solid var(--border);border-radius:14px;padding:20px}
        .phone-stats strong{font-size:26px}.phone-stats span,#stamp{color:var(--text-secondary)}
        #check{margin:12px 10px 0 0;cursor:pointer}#alerts{color:var(--text-secondary)}
        """
        archive.writestr("pylon-client/pages/android/device/index.htm",page.replace("</style>",style+"</style>"))
        archive.writestr("catalog.json", json.dumps({"version": 1, "apps": entries}, indent=2))
        copy(client, "appui/loader.js")
        for url in definitions("cssDefs"):
            copy(client, url.lstrip("/"))
        for name in sorted(names):
            for member in bundler._load_bundle_defs()[name]:
                if not Path(bundler._appui_path(member)).is_file():
                    raise RuntimeError("Missing bundle input: "+member)
            archive.writestr("pylon-client/appui/bundle/"+name+".js", bundler.build(name))


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description="Build private Android embedded-home.zip payload.")
    parser.add_argument("destination", help="Output zip path")
    parser.add_argument("--apps", default="", help="Comma-separated extra app IDs to pack from workspace")
    parser.add_argument("--auto-pure-python", action="store_true", help="Auto-include discovered pure-Python common apps")
    parser.add_argument("--include-personal", action="store_true", help="Also scan pylon-apps-personal when using --auto-pure-python")
    ns = parser.parse_args()
    cat = list(DEFAULT_CATALOG)
    existing = {e["app_id"] for e in cat}
    workspace = Path(__file__).resolve().parents[3]
    if ns.auto_pure_python:
        for e in discover_pure_python_apps(workspace, include_personal=ns.include_personal):
            if e["app_id"] not in existing:
                cat.append(e)
                existing.add(e["app_id"])
    for raw_id in [s.strip() for s in ns.apps.split(",") if s.strip()]:
        if raw_id not in existing and APP_ID_RE.fullmatch(raw_id):
            cat.append({
                "app_id": raw_id, "api_dir": raw_id, "include_personal": raw_id.startswith("personal/"),
                "allowed_ops": None,
                "requires_capabilities": [], "optional_dependencies": [], "pages": [],
            })
            existing.add(raw_id)
    pack(Path(ns.destination).resolve(), catalog=cat)
