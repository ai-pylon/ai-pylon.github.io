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
]

MODULES = """
app_packs apphost daemon_update_history data data_layout fs_safe host_config
hosting/__init__ hosting/app_deployment hosting/app_discovery hosting/app_index
hosting/app_metadata hosting/app_sources hosting/release_index import_warm log
logging/__init__ logging/log_fingerprint logging/log_monthly logging/log_router
logging/log_store op_metrics paths redaction registry
""".split()
HOME = "platform/home"
IMPL = "__init__ core ph_github_sync ph_github_web ph_hub ph_ops ph_secret_scan".split()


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
            copy(server, "fwk/"+mod+".py")
        copy(server, "api/"+HOME+"/manifest.json")
        for mod in IMPL:
            copy(server, "api/"+HOME+"/impl/"+mod+".py")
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
    pack(Path(sys.argv[1]).resolve())
