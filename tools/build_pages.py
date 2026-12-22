#!/usr/bin/env python3
"""Static GitHub Pages builder for ai-pylon.github.io (pylon-client).

Assembles:
  - /catalogs/     <- declarative app catalog, config, profiles
  - /appui/        <- AppUI runtime + pre-built bundles from appui/loader.js
  - /dependencies/ <- browser vendor libs (e.g. marked.min.js)
  - /pages/        <- static app pages (<group>/<name>/index.html)
  - /daemons/      <- install.ps1, install.sh, pylon-daemon.zip, latest.json
  - /index.html    <- launcher UI backed by /catalogs/catalog.json
  - /pylon-config.js, /release.json, /.nojekyll

Includes a strict secret-scan gate so credentials or private keys can never
be published to GitHub Pages.
"""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import http.server
import json
import os
import re
import shutil
import socketserver
import subprocess
import zipfile
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]

ASSET_EXT = {
    ".js", ".mjs", ".css", ".svg", ".png", ".jpg", ".jpeg", ".gif", ".webp",
    ".woff", ".woff2", ".ttf", ".eot", ".ico", ".map", ".json", ".htm", ".html",
    ".txt", ".md", ".wasm",
}

SKIP_DIRS = {".git", "__pycache__", ".venv", ".venvs", "node_modules", "_site", "dist", "tests"}

SECRET_PATTERNS = [
    re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----\r?\n[A-Za-z0-9+/=]{20,}"),
    re.compile(r"\bgh[pousr]_[A-Za-z0-9]{20,}\b"),
    re.compile(r"\bAIza[0-9A-Za-z\-_]{30,}\b"),
    re.compile(r"\bsk-[A-Za-z0-9]{20,}\b"),
    re.compile(r"PYLON_GATEWAY_SECRET\s*=\s*['\"][^'\"]{8,}['\"]"),
]


def _git_sha(repo_dir: Path) -> str:
    try:
        out = subprocess.check_output(
            ["git", "rev-parse", "--short", "HEAD"], cwd=repo_dir, stderr=subprocess.DEVNULL
        )
        return out.decode("utf-8").strip()
    except Exception:
        return "dev"


def _copy_safe(src: Path, dst: Path) -> None:
    if not src.is_file() or src.is_symlink() or not src.resolve().is_relative_to(ROOT):
        raise ValueError(f"Missing or unsafe asset: {src}")
    dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(src, dst)


def _build_appui_bundles(out: Path) -> list[str]:
    loader_path = ROOT / "appui" / "loader.js"
    loader = loader_path.read_text(encoding="utf-8")
    m = re.search(r"var _bundleDefs\s*=\s*\{(.*?)\n\s*\};", loader, re.S)
    if not m:
        raise ValueError("Cannot locate AppUI _bundleDefs in appui/loader.js")
    bundles = {
        name: re.findall(r"'([^']+)'", body)
        for name, body in re.findall(r"'([A-Za-z0-9_]+)'\s*:\s*\[(.*?)\]", m.group(1), re.S)
    }
    built: list[str] = []
    for name, paths in bundles.items():
        parts: list[bytes] = []
        for value in paths:
            if (not value.startswith("/appui/") and not value.startswith("/dependencies/")) or ".." in value.split("/"):
                raise ValueError(f"Invalid bundle input: {value}")
            src = ROOT / value.lstrip("/")
            if not src.is_file() or src.is_symlink():
                raise ValueError(f"Missing bundle input: {value}")
            parts.append(src.read_bytes())
        dest = out / "appui" / "bundle" / f"{name}.js"
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(b"\n;\n".join(parts))
        built.append(name)
    return sorted(built)


def _package_daemons(out: Path, base_path: str, version: str) -> dict:
    daemons_src = ROOT / "daemons"
    daemons_out = out / "daemons"
    daemons_out.mkdir(parents=True, exist_ok=True)

    for installer in ("install.ps1", "install.sh"):
        p = daemons_src / installer
        if p.is_file():
            _copy_safe(p, daemons_out / installer)

    zip_path = daemons_out / "pylon-daemon.zip"
    included = 0
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for dirpath, dirnames, filenames in os.walk(daemons_src):
            dirnames[:] = sorted(d for d in dirnames if d not in SKIP_DIRS)
            dp = Path(dirpath)
            for fname in sorted(filenames):
                if fname.endswith((".pyc", ".pyo", ".tmp", ".log")) or fname in ("install.ps1", "install.sh", "latest.json"):
                    continue
                fp = dp / fname
                if fp.is_symlink():
                    continue
                rel = fp.relative_to(ROOT).as_posix()
                zf.write(fp, arcname=rel)
                included += 1

    zip_bytes = zip_path.read_bytes()
    sha256 = hashlib.sha256(zip_bytes).hexdigest()
    latest = {
        "schema_version": 1,
        "version": version,
        "file": "pylon-daemon.zip",
        "url": f"{base_path}/daemons/pylon-daemon.zip",
        "sha256": sha256,
        "size": len(zip_bytes),
        "files": included,
        "built_at": dt.datetime.now(dt.timezone.utc).isoformat(),
    }
    (daemons_out / "latest.json").write_text(json.dumps(latest, indent=2) + "\n", encoding="utf-8")
    return latest


def _secret_scan(out: Path) -> None:
    findings: list[str] = []
    for p in sorted(out.rglob("*")):
        if not p.is_file():
            continue
        if p.name in (".gateway-secret", ".env") or "host-config" in p.parts:
            findings.append(f"Forbidden file: {p.relative_to(out).as_posix()}")
            continue
        if p.suffix.lower() in {".png", ".jpg", ".jpeg", ".gif", ".webp", ".woff", ".woff2", ".ttf", ".ico", ".zip", ".wasm"}:
            continue
        try:
            text = p.read_text(encoding="utf-8", errors="ignore")
        except Exception:
            continue
        for pat in SECRET_PATTERNS:
            if pat.search(text):
                findings.append(f"Secret pattern {pat.pattern!r} matched in {p.relative_to(out).as_posix()}")
    if findings:
        raise RuntimeError("Secret scan failed:\n  - " + "\n  - ".join(findings))


def _render_launcher_html(base_path: str, api_origin: str) -> str:
    return f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>AI Pylon</title>
  <style>
    :root {{
      color-scheme: dark light;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      --bg: #0f1117;
      --panel: #161922;
      --border: #2a2f3e;
      --text: #e6e9f2;
      --muted: #939bb0;
      --accent: #3b82f6;
      --hover: #1f2433;
      --active: #1d2c49;
      --ok: #22c55e;
      --warn: #f59e0b;
    }}
    @media (prefers-color-scheme: light) {{
      :root {{
        --bg: #f6f7fb;
        --panel: #ffffff;
        --border: #dfe3ec;
        --text: #181c26;
        --muted: #5d667a;
        --accent: #2563eb;
        --hover: #eef2fa;
        --active: #dbeafe;
      }}
    }}
    * {{ box-sizing: border-box; }}
    html, body {{ height: 100%; margin: 0; background: var(--bg); color: var(--text); }}
    .layout {{ display: flex; height: 100vh; overflow: hidden; }}
    .sidebar {{
      width: 320px; min-width: 240px; max-width: 45vw;
      background: var(--panel); border-right: 1px solid var(--border);
      display: flex; flex-direction: column; overflow: hidden;
    }}
    .sb-head {{ padding: 12px 14px; border-bottom: 1px solid var(--border); }}
    .brand-row {{ display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; }}
    .brand {{ font-weight: 700; font-size: 1.05rem; letter-spacing: -0.01em; }}
    .dot {{ display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: var(--muted); flex-shrink: 0; }}
    .dot.ok {{ background: var(--ok); }}
    .dot.warn {{ background: var(--warn); }}
    .server-form {{ display: flex; gap: 6px; margin-bottom: 6px; }}
    .server-form input {{
      flex: 1; min-width: 0; padding: 6px 8px; border-radius: 6px;
      border: 1px solid var(--border); background: var(--bg); color: var(--text); font-size: 0.82rem;
    }}
    .btn {{
      padding: 5px 10px; border-radius: 6px; border: 1px solid var(--border);
      background: var(--accent); color: #fff; font-weight: 600; cursor: pointer; font-size: 0.8rem;
      white-space: nowrap;
    }}
    .btn.sec {{ background: transparent; color: var(--text); font-weight: 500; }}
    .btn.sec:hover {{ background: var(--hover); }}
    .icon-btn {{
      border: 0; background: transparent; color: var(--muted); cursor: pointer;
      padding: 1px 4px; border-radius: 4px; font-size: 0.78rem; line-height: 1;
    }}
    .icon-btn:hover {{ background: var(--hover); color: var(--text); }}
    .presets {{ display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }}
    .sb-search {{
      padding: 8px 12px; border-bottom: 1px solid var(--border);
      display: flex; gap: 6px; align-items: center;
    }}
    .sb-search input {{
      flex: 1; min-width: 0; padding: 6px 9px; border-radius: 6px;
      border: 1px solid var(--border); background: var(--bg); color: var(--text); font-size: 0.84rem;
    }}
    .tree-wrap {{ flex: 1; overflow-y: auto; padding: 8px 6px 16px; }}
    .tree-group {{ margin-bottom: 2px; }}
    .tree-node {{
      display: flex; align-items: center; gap: 6px; padding: 5px 8px; border-radius: 6px;
      cursor: pointer; user-select: none; font-size: 0.86rem; color: var(--text);
    }}
    .tree-node:hover {{ background: var(--hover); }}
    .tree-node.server-root {{ font-weight: 700; font-size: 0.88rem; margin-top: 4px; }}
    .tree-node.folder {{ font-weight: 600; }}
    .tree-node.sub {{ font-weight: 500; color: var(--muted); font-size: 0.82rem; }}
    .tree-node.leaf {{ text-decoration: none; font-weight: 400; padding-left: 8px; }}
    .tree-node.leaf.active {{ background: var(--active); color: var(--accent); font-weight: 600; }}
    .server-sub {{ font-size: 0.72rem; color: var(--muted); padding: 0 8px 4px 26px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }}
    .chev {{ width: 14px; text-align: center; font-size: 0.7rem; color: var(--muted); transition: transform .12s; flex-shrink: 0; }}
    .tree-group.collapsed > .tree-node .chev {{ transform: rotate(-90deg); }}
    .tree-children {{ padding-left: 14px; border-left: 1px solid var(--border); margin-left: 13px; }}
    .tree-group.collapsed > .tree-children,
    .tree-group.collapsed > .server-sub {{ display: none; }}
    .badge {{ margin-left: auto; font-size: 0.72rem; color: var(--muted); background: var(--bg); padding: 1px 6px; border-radius: 10px; border: 1px solid var(--border); }}
    .leaf-title {{ overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }}
    .server-pill {{ font-size: 0.75rem; color: var(--accent); background: var(--active); padding: 2px 8px; border-radius: 999px; white-space: nowrap; }}
    .sb-foot {{
      border-top: 1px solid var(--border); padding: 8px 12px; font-size: 0.78rem; color: var(--muted);
    }}
    .sb-foot details summary {{
      cursor: pointer; font-weight: 600; color: var(--text);
      display: flex; align-items: center; justify-content: space-between; gap: 8px; list-style: none;
    }}
    .sb-foot details summary::-webkit-details-marker {{ display: none; }}
    .daemon-sum-left {{ display: flex; align-items: center; gap: 6px; }}
    .daemon-sum-right {{ display: flex; align-items: center; gap: 5px; font-size: 0.74rem; font-weight: 500; color: var(--muted); }}
    .daemon-sum-right.ok {{ color: var(--ok); }}
    .daemon-sum-right.warn {{ color: var(--warn); }}
    .daemon-meta {{ margin-top: 6px; font-size: 0.74rem; color: var(--muted); }}
    .daemon-meta a {{ color: var(--accent); text-decoration: none; }}
    .daemon-meta a:hover {{ text-decoration: underline; }}
    .sb-foot code {{ display: block; background: var(--bg); border: 1px solid var(--border); padding: 5px 7px; border-radius: 6px; margin-top: 5px; font-size: 0.74rem; word-break: break-all; color: var(--text); }}

    .main {{ flex: 1; display: flex; flex-direction: column; min-width: 0; background: var(--bg); }}
    .topbar {{
      height: 44px; padding: 0 14px; border-bottom: 1px solid var(--border); background: var(--panel);
      display: flex; align-items: center; justify-content: space-between; gap: 12px;
    }}
    .topbar-left {{ display: flex; align-items: baseline; gap: 10px; min-width: 0; }}
    .app-title {{ font-weight: 600; font-size: 0.95rem; white-space: nowrap; }}
    .app-id {{ font-size: 0.8rem; color: var(--muted); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }}
    .app-desc {{ font-size: 0.82rem; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }}
    .topbar-actions {{ display: flex; gap: 6px; flex-shrink: 0; }}
    .frame-wrap {{ flex: 1; position: relative; }}
    iframe#app-frame {{ width: 100%; height: 100%; border: 0; background: var(--bg); display: none; }}
    .welcome {{
      position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center;
      text-align: center; padding: 32px; color: var(--muted);
    }}
    .welcome h2 {{ margin: 0 0 8px; color: var(--text); font-size: 1.25rem; }}
    .welcome p {{ margin: 4px 0; max-width: 480px; font-size: 0.9rem; }}
    .auth-gate {{
      position: fixed; inset: 0; z-index: 999; background: var(--bg);
      display: flex; align-items: center; justify-content: center; padding: 20px;
    }}
    .auth-gate.hidden {{ display: none; }}
    .auth-card {{
      width: 100%; max-width: 400px; background: var(--panel); border: 1px solid var(--border);
      border-radius: 14px; padding: 24px; box-shadow: 0 12px 32px #0004;
    }}
    .auth-card h1 {{ margin: 0 0 4px; font-size: 1.35rem; }}
    .auth-sub {{ font-size: 0.84rem; color: var(--muted); margin-bottom: 16px; }}
    .auth-tabs {{ display: flex; gap: 6px; margin-bottom: 14px; }}
    .auth-tab {{
      flex: 1; padding: 7px 10px; border-radius: 8px; border: 1px solid var(--border);
      background: transparent; color: var(--muted); cursor: pointer; font-size: 0.84rem; font-weight: 600;
    }}
    .auth-tab.active {{ background: var(--active); color: var(--accent); border-color: var(--accent); }}
    .auth-field {{ margin-bottom: 10px; }}
    .auth-field label {{ display: block; font-size: 0.78rem; color: var(--muted); margin-bottom: 4px; }}
    .auth-field input {{
      width: 100%; padding: 8px 10px; border-radius: 8px; border: 1px solid var(--border);
      background: var(--bg); color: var(--text); font-size: 0.9rem;
    }}
    .auth-err {{ font-size: 0.82rem; color: #ef4444; margin: 8px 0; min-height: 18px; }}
    .auth-submit {{ width: 100%; padding: 9px 14px; font-size: 0.92rem; }}
    .auth-div {{ text-align: center; font-size: 0.76rem; color: var(--muted); margin: 12px 0; }}
    .auth-alt {{ display: flex; flex-direction: column; gap: 8px; }}
    .auth-skip {{ margin-top: 12px; text-align: center; font-size: 0.78rem; }}
    .auth-skip a {{ color: var(--muted); text-decoration: none; }}
    .auth-skip a:hover {{ color: var(--accent); text-decoration: underline; }}
    .user-pill {{ font-size: 0.75rem; color: var(--ok); border: 1px solid var(--border); padding: 2px 8px; border-radius: 999px; }}
    @media (max-width: 760px) {{
      .layout {{ flex-direction: column; }}
      .sidebar {{ width: 100%; max-width: none; height: 48vh; border-right: 0; border-bottom: 1px solid var(--border); }}
      .app-desc {{ display: none; }}
    }}
  </style>
</head>
<body>
  <div id="auth-gate" class="auth-gate">
    <div class="auth-card">
      <h1>AI Pylon Sign In</h1>
      <div class="auth-sub">Enter any Pylon server URL or pick a saved server below.</div>
      <div id="auth-saved-pills" class="presets" style="margin-bottom:10px"></div>
      <div class="auth-field">
        <label for="auth-server">Server URL</label>
        <div style="display:flex;gap:6px">
          <input id="auth-server" type="text" placeholder="https://your-server.example or http://127.0.0.1:8910" required>
          <button type="button" class="btn sec" id="auth-save-url" title="Save server URL in browser">Save</button>
        </div>
      </div>
      <div class="auth-tabs">
        <button type="button" class="auth-tab active" id="tab-pw">ID / Password</button>
        <button type="button" class="auth-tab" id="tab-tok">API Token</button>
      </div>
      <form id="auth-form">
        <div id="fields-pw">
          <div class="auth-field">
            <label for="auth-user">Username</label>
            <input id="auth-user" type="text" autocomplete="username" placeholder="admin">
          </div>
          <div class="auth-field">
            <label for="auth-pass">Password</label>
            <input id="auth-pass" type="password" autocomplete="current-password" placeholder="••••••••">
          </div>
        </div>
        <div id="fields-tok" style="display:none">
          <div class="auth-field">
            <label for="auth-token">Bearer / Local API Token</label>
            <input id="auth-token" type="password" placeholder="Paste token (from tray Copy Local API Token)">
          </div>
        </div>
        <div class="auth-field" style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:4px">
          <label style="display:inline-flex;align-items:center;gap:6px;margin:0;cursor:pointer;color:var(--text);font-size:0.82rem">
            <input id="auth-remember" type="checkbox" checked style="width:auto;margin:0">
            Save credentials
          </label>
          <button type="button" id="auth-reset-btn" class="btn sec" style="padding:3px 8px;font-size:0.75rem" title="Clear saved servers, tokens, and local browser state">Reset</button>
        </div>
        <div id="auth-err" class="auth-err"></div>
        <button type="submit" class="btn auth-submit" id="auth-submit-btn">Sign In</button>
      </form>
      <div class="auth-div">or</div>
      <div class="auth-alt">
        <a id="auth-google-btn" class="btn sec" href="https://ai-pylon.duckdns.org/_pylon/login" target="_blank" style="text-align:center;text-decoration:none">Sign in with VM / Google OAuth ↗</a>
      </div>
      <div class="auth-skip"><a href="#" id="auth-guest-link">Continue without signing in (read-only catalog)</a></div>
    </div>
  </div>

  <div class="layout">
    <aside class="sidebar">
      <div class="sb-head">
        <div class="brand-row">
          <div class="brand">AI Pylon</div>
          <div style="display:flex;align-items:center;gap:6px">
            <span id="signed-user" class="user-pill" style="display:none"></span>
            <button type="button" id="btn-auth-action" class="btn sec" style="padding:2px 8px;font-size:0.74rem">Sign In</button>
          </div>
        </div>
        <span id="server-count" style="display:none">0 servers</span>
        <form id="server-form" class="server-form">
          <input id="server-url" type="url" placeholder="Add server (https://... or http://127.0.0.1:8910)" required>
          <button type="submit" class="btn">+ Add</button>
        </form>
        <div class="presets">
          <button type="button" class="btn sec" id="preset-vm">+ VM</button>
          <button type="button" class="btn sec" id="preset-local">+ Local (8910)</button>
          <button type="button" class="btn sec" id="btn-android-home" title="Open Android Home">📱 Android</button>
          <button type="button" class="btn sec" id="btn-refresh-all">Refresh</button>
          <button type="button" class="btn sec" id="toggle-all">Collapse</button>
        </div>
      </div>

      <div class="sb-search">
        <input id="q" type="search" placeholder="Filter apps across all servers...">
      </div>

      <div id="tree" class="tree-wrap">Loading servers...</div>

      <div class="sb-foot">
        <details>
          <summary>
            <span class="daemon-sum-left"><span class="chev">▸</span>Daemon Client</span>
            <span id="daemon-status-badge" class="daemon-sum-right"><span id="daemon-dot" class="dot"></span><span id="daemon-status-text">Checking...</span></span>
          </summary>
          <div id="daemon-meta" class="daemon-meta"></div>
          <code>irm https://ai-pylon.github.io/daemons/install.ps1 | iex</code>
          <code>curl -fsSL https://ai-pylon.github.io/daemons/install.sh | sh</code>
        </details>
      </div>
    </aside>

    <main class="main">
      <div class="topbar">
        <div class="topbar-left">
          <span id="cur-server" class="server-pill" style="display:none"></span>
          <span id="cur-title" class="app-title">Select an app</span>
          <span id="cur-id" class="app-id"></span>
          <span id="cur-desc" class="app-desc"></span>
        </div>
        <div class="topbar-actions">
          <button type="button" class="btn sec" id="btn-reload" style="display:none">Reload</button>
          <a id="btn-open" class="btn" href="#" target="_blank" style="display:none;text-decoration:none">Open Tab ↗</a>
        </div>
      </div>
      <div class="frame-wrap">
        <div id="welcome" class="welcome">
          <h2>AI Pylon Multi-Server Workspace</h2>
          <p>Add one or more Pylon servers (VM, Local, or LAN) on the left. Each server appears as a root node in the tree with its own catalog and apps.</p>
        </div>
        <iframe id="app-frame" title="Pylon App"></iframe>
      </div>
    </main>
  </div>

  <script>
    const BASE = {json.dumps(base_path)};
    const DEFAULT_VM = {json.dumps(api_origin)};
    const DEFAULT_LOCAL = 'http://127.0.0.1:8910';
    const SERVERS_KEY = 'pylon.servers';
    const TOKENS_KEY = 'pylon.server_tokens';
    const LEGACY_SERVER_KEY = 'pylon.server_origin';
    const COLLAPSED_KEY = 'pylon.tree.collapsed';
    const LAST_SEL_KEY = 'pylon.last_selection';

    let servers = [];
    function getTokens() {{
      let localMap = {{}}, sessMap = {{}};
      try {{ localMap = JSON.parse(localStorage.getItem(TOKENS_KEY) || '{{}}') || {{}}; }} catch (_) {{}}
      try {{ sessMap = JSON.parse(sessionStorage.getItem(TOKENS_KEY) || '{{}}') || {{}}; }} catch (_) {{}}
      return Object.assign({{}}, localMap, sessMap);
    }}
    function setToken(origin, token, persist) {{
      const keep = persist !== false;
      try {{
        const lmap = JSON.parse(localStorage.getItem(TOKENS_KEY) || '{{}}') || {{}};
        const smap = JSON.parse(sessionStorage.getItem(TOKENS_KEY) || '{{}}') || {{}};
        if (token && token.trim()) {{
          if (keep) {{ lmap[origin] = token.trim(); delete smap[origin]; }}
          else {{ smap[origin] = token.trim(); delete lmap[origin]; }}
        }} else {{
          delete lmap[origin];
          delete smap[origin];
        }}
        localStorage.setItem(TOKENS_KEY, JSON.stringify(lmap));
        sessionStorage.setItem(TOKENS_KEY, JSON.stringify(smap));
      }} catch (_) {{}}
    }}
    // origin -> {{ origin, name, status: 'loading'|'ok'|'warn', detail, catalogUrl, apps: [], enabledSet: Set|null }}
    const serverState = new Map();
    let activeKey = ''; // origin + '::' + app.id
    let collapsedSet = new Set();
    try {{
      const raw = JSON.parse(localStorage.getItem(COLLAPSED_KEY) || '[]');
      if (Array.isArray(raw)) collapsedSet = new Set(raw);
    }} catch (_) {{}}

    function saveCollapsed() {{
      try {{ localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...collapsedSet])); }} catch (_) {{}}
    }}

    function normalizeOrigin(raw) {{
      let s = (raw || '').trim();
      if (!s) return '';
      if (!/^https?:\/\//i.test(s)) {{
        const isLocal = /^(?:127\.|localhost|\[::1\]|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/i.test(s);
        s = (isLocal ? 'http://' : 'https://') + s;
      }}
      try {{
        const u = new URL(s);
        if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
        if (u.hostname.toLowerCase() === 'pylon-server.duckdns.org') return DEFAULT_VM;
        return u.origin;
      }} catch (_) {{
        return '';
      }}
    }}

    function loadSavedServers() {{
      let list = [];
      try {{
        const raw = JSON.parse(localStorage.getItem(SERVERS_KEY) || '[]');
        if (Array.isArray(raw)) list = raw.map(normalizeOrigin).filter(Boolean);
      }} catch (_) {{}}
      if (!list.length) {{
        const legacy = normalizeOrigin(localStorage.getItem(LEGACY_SERVER_KEY) || '');
        if (legacy) list.push(legacy);
        if (!list.includes(DEFAULT_LOCAL)) list.push(DEFAULT_LOCAL);
        if (!list.includes(DEFAULT_VM)) list.push(DEFAULT_VM);
      }}
      const qp = normalizeOrigin(new URLSearchParams(location.search).get('server') || '');
      if (qp && !list.includes(qp)) list.unshift(qp);
      return [...new Set(list)];
    }}

    function saveServers() {{
      try {{ localStorage.setItem(SERVERS_KEY, JSON.stringify(servers)); }} catch (_) {{}}
    }}

    function appUrlFor(origin, app) {{
      if (app.hosting === 'server' && app.page) {{
        return app.page.startsWith('http') ? app.page : (origin + app.page);
      }}
      if (origin && origin !== DEFAULT_VM && /^http:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::|$)/i.test(origin)) {{
        return origin + '/apps/' + app.id + '/';
      }}
      return BASE + app.page + '?server=' + encodeURIComponent(origin);
    }}

    function openTabUrlFor(origin, app) {{
      if (app.hosting === 'server' && app.page) {{
        return app.page.startsWith('http') ? app.page : (origin + app.page);
      }}
      if (origin === DEFAULT_VM) {{
        return BASE + app.page + '?server=' + encodeURIComponent(origin);
      }}
      return origin + '/apps/' + app.id + '/';
    }}

    function parseTreeRoute() {{
      const qs = new URLSearchParams(location.search);
      let server = normalizeOrigin(qs.get('server') || '');
      let appId = (qs.get('tree') || '').trim();
      if (!appId && location.hash && location.hash.length > 1) {{
        // Backwards-compatible fallback for legacy #<encoded-origin>/<group>/<app> links
        const raw = location.hash.slice(1);
        const idx = raw.indexOf('/');
        if (idx > 0) {{
          const candOrigin = normalizeOrigin(decodeURIComponent(raw.slice(0, idx)));
          if (candOrigin) {{
            if (!server) server = candOrigin;
            appId = raw.slice(idx + 1).trim();
          }} else {{
            appId = raw.replace(/^\/+/, '').trim();
          }}
        }}
      }}
      return {{ server, appId }};
    }}

    function syncTreeRouteUrl(origin, appId, replace) {{
      const treeEl = document.getElementById('tree');
      const param = (treeEl && (treeEl.dataset.urlParam || treeEl.id)) || 'tree';
      const qs = new URLSearchParams(location.search);
      if (origin && origin !== DEFAULT_VM) qs.set('server', origin);
      else qs.delete('server');
      if (appId) qs.set(param, appId);
      else qs.delete(param);
      const qstr = qs.toString();
      const next = location.pathname + (qstr ? '?' + qstr : '');
      const cur = location.pathname + location.search + location.hash;
      if (next !== cur) {{
        try {{ history[replace ? 'replaceState' : 'pushState'](null, '', next); }} catch (_) {{}}
      }}
    }}

    function selectApp(origin, app, pushRoute) {{
      if (!origin || !app || !app.page) return;
      activeKey = origin + '::' + app.id;
      try {{
        localStorage.setItem(LAST_SEL_KEY, JSON.stringify({{ origin, id: app.id }}));
        localStorage.setItem(LEGACY_SERVER_KEY, origin);
      }} catch (_) {{}}
      if (pushRoute) syncTreeRouteUrl(origin, app.id, false);

      const url = appUrlFor(origin, app);
      const st = serverState.get(origin);
      const pill = document.getElementById('cur-server');
      pill.textContent = (st && st.name) ? st.name : origin;
      pill.title = origin;
      pill.style.display = 'inline-block';

      document.getElementById('cur-title').textContent = app.title;
      document.getElementById('cur-id').textContent = app.id;
      document.getElementById('cur-desc').textContent = app.description || '';
      const openBtn = document.getElementById('btn-open');
      openBtn.href = openTabUrlFor(origin, app);
      openBtn.style.display = 'inline-block';
      document.getElementById('btn-reload').style.display = 'inline-block';
      document.getElementById('welcome').style.display = 'none';
      const frame = document.getElementById('app-frame');
      frame.style.display = 'block';
      frame.src = url;

      document.querySelectorAll('.tree-node.leaf').forEach(el => {{
        el.classList.toggle('active', el.dataset.key === activeKey);
      }});
    }}

    function buildTreeData(items) {{
      const groups = new Map();
      for (const a of items) {{
        const cat = (a.category || a.group || 'other').trim();
        let g = a.group || 'other';
        let sub = '';
        if (cat === 'provider' || cat.startsWith('provider/')) {{
          g = 'provider';
          sub = cat.includes('/') ? cat.split('/').slice(1).join('/') : '';
        }} else if (cat.includes('/')) {{
          const parts = cat.split('/');
          if (parts[1] && parts[1] !== g) sub = parts.slice(1).join('/');
        }} else if (cat !== g) {{
          sub = cat;
        }}
        if (!groups.has(g)) groups.set(g, new Map());
        const subMap = groups.get(g);
        if (!subMap.has(sub)) subMap.set(sub, []);
        subMap.get(sub).push(a);
      }}
      return groups;
    }}

    function makeLeaf(origin, app) {{
      const key = origin + '::' + app.id;
      const a = document.createElement('a');
      a.className = 'tree-node leaf' + (key === activeKey ? ' active' : '');
      a.href = openTabUrlFor(origin, app);
      a.dataset.key = key;
      a.title = '[' + origin + '] ' + app.id + (app.description ? ' — ' + app.description : '');
      const span = document.createElement('span');
      span.className = 'leaf-title';
      span.textContent = app.title;
      a.appendChild(span);
      if (app.pack && /^pylon-apps-/.test(app.pack)) {{
        const pb = document.createElement('span');
        pb.className = 'badge';
        pb.textContent = app.pack.replace(/^pylon-apps-/, '');
        a.appendChild(pb);
      }}
      a.addEventListener('click', e => {{
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return;
        e.preventDefault();
        selectApp(origin, app, true);
      }});
      return a;
    }}

    function renderTree() {{
      const q = (document.getElementById('q').value || '').trim().toLowerCase();
      const root = document.getElementById('tree');
      document.getElementById('server-count').textContent = servers.length + (servers.length === 1 ? ' server' : ' servers');
      root.innerHTML = '';

      if (!servers.length) {{
        root.textContent = 'No servers added. Add a server URL above.';
        return;
      }}

      for (const origin of servers) {{
        const st = serverState.get(origin) || {{ origin, name: origin, status: 'loading', detail: 'Connecting...', apps: [], enabledSet: null }};
        const items = (st.apps || []).filter(a => {{
          if (!a.has_page) return false;
          if (st.enabledSet && !st.enabledSet.has(a.id)) return false;
          return !q || (a.id + ' ' + a.title + ' ' + (a.category || '') + ' ' + (a.description || '') + ' ' + origin + ' ' + st.name).toLowerCase().includes(q);
        }});

        const srvKey = 'srv:' + origin;
        const srvWrap = document.createElement('div');
        srvWrap.className = 'tree-group' + (!q && collapsedSet.has(srvKey) ? ' collapsed' : '');

        const srvRow = document.createElement('div');
        srvRow.className = 'tree-node server-root';
        srvRow.innerHTML = '<span class="chev">▼</span><span class="dot"></span><span class="leaf-title"></span><span class="badge"></span>';
        srvRow.children[1].className = 'dot ' + (st.status === 'ok' ? 'ok' : st.status === 'warn' ? 'warn' : '');
        srvRow.children[2].textContent = st.name || origin;
        srvRow.children[2].title = origin;
        srvRow.children[3].textContent = String(items.length);

        const keyBtn = document.createElement('button');
        keyBtn.type = 'button';
        keyBtn.className = 'icon-btn';
        const hasTok = Boolean(getTokens()[origin]);
        keyBtn.title = hasTok ? 'Auth token set (click to edit/clear)' : 'Set Bearer auth token for this server';
        keyBtn.textContent = hasTok ? '🔑' : '🔓';
        keyBtn.addEventListener('click', e => {{
          e.stopPropagation();
          openAuthGate(origin);
        }});
        srvRow.appendChild(keyBtn);

        const refreshBtn = document.createElement('button');
        refreshBtn.type = 'button';
        refreshBtn.className = 'icon-btn';
        refreshBtn.title = 'Refresh server';
        refreshBtn.textContent = '↻';
        refreshBtn.addEventListener('click', e => {{
          e.stopPropagation();
          loadServer(origin);
        }});
        srvRow.appendChild(refreshBtn);

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'icon-btn';
        delBtn.title = 'Remove server';
        delBtn.textContent = '×';
        delBtn.addEventListener('click', e => {{
          e.stopPropagation();
          servers = servers.filter(s => s !== origin);
          serverState.delete(origin);
          saveServers();
          renderTree();
        }});
        srvRow.appendChild(delBtn);

        srvRow.addEventListener('click', () => {{
          srvWrap.classList.toggle('collapsed');
          if (srvWrap.classList.contains('collapsed')) collapsedSet.add(srvKey);
          else collapsedSet.delete(srvKey);
          saveCollapsed();
        }});
        srvWrap.appendChild(srvRow);

        const subInfo = document.createElement('div');
        subInfo.className = 'server-sub';
        subInfo.textContent = origin + (st.detail ? ' · ' + st.detail : '');
        subInfo.title = subInfo.textContent;
        srvWrap.appendChild(subInfo);

        const srvChildren = document.createElement('div');
        srvChildren.className = 'tree-children';

        if (!items.length) {{
          const empty = document.createElement('div');
          empty.className = 'server-sub';
          empty.style.paddingLeft = '8px';
          empty.textContent = st.status === 'loading' ? 'Loading...' : 'No matching apps.';
          srvChildren.appendChild(empty);
        }} else {{
          const tree = buildTreeData(items);
          for (const [groupName, subMap] of [...tree.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {{
            const groupKey = 'g:' + origin + ':' + groupName;
            const totalInGroup = [...subMap.values()].reduce((s, arr) => s + arr.length, 0);
            const gWrap = document.createElement('div');
            gWrap.className = 'tree-group' + (!q && collapsedSet.has(groupKey) ? ' collapsed' : '');

            const gRow = document.createElement('div');
            gRow.className = 'tree-node folder';
            gRow.innerHTML = '<span class="chev">▼</span><span></span><span class="badge"></span>';
            gRow.children[1].textContent = groupName;
            gRow.children[2].textContent = String(totalInGroup);
            gRow.addEventListener('click', () => {{
              gWrap.classList.toggle('collapsed');
              if (gWrap.classList.contains('collapsed')) collapsedSet.add(groupKey);
              else collapsedSet.delete(groupKey);
              saveCollapsed();
            }});
            gWrap.appendChild(gRow);

            const gChildren = document.createElement('div');
            gChildren.className = 'tree-children';

            const subKeys = [...subMap.keys()].sort((a, b) => a.localeCompare(b));
            const useSubFolders = subKeys.length > 1 || (subKeys.length === 1 && subKeys[0] !== '');
            for (const subName of subKeys) {{
              const apps = subMap.get(subName).slice().sort((a, b) => a.title.localeCompare(b.title));
              if (!useSubFolders || !subName) {{
                for (const app of apps) gChildren.appendChild(makeLeaf(origin, app));
              }} else {{
                const subKey = 's:' + origin + ':' + groupName + '/' + subName;
                const sWrap = document.createElement('div');
                sWrap.className = 'tree-group' + (!q && collapsedSet.has(subKey) ? ' collapsed' : '');

                const sRow = document.createElement('div');
                sRow.className = 'tree-node sub';
                sRow.innerHTML = '<span class="chev">▼</span><span></span><span class="badge"></span>';
                sRow.children[1].textContent = subName;
                sRow.children[2].textContent = String(apps.length);
                sRow.addEventListener('click', () => {{
                  sWrap.classList.toggle('collapsed');
                  if (sWrap.classList.contains('collapsed')) collapsedSet.add(subKey);
                  else collapsedSet.delete(subKey);
                  saveCollapsed();
                }});
                sWrap.appendChild(sRow);

                const sChildren = document.createElement('div');
                sChildren.className = 'tree-children';
                for (const app of apps) sChildren.appendChild(makeLeaf(origin, app));
                sWrap.appendChild(sChildren);
                gChildren.appendChild(sWrap);
              }}
            }}
            gWrap.appendChild(gChildren);
            srvChildren.appendChild(gWrap);
          }}
        }}
        srvWrap.appendChild(srvChildren);
        root.appendChild(srvWrap);
      }}
    }}

    async function loadServer(origin) {{
      const prev = serverState.get(origin) || {{}};
      serverState.set(origin, {{
        origin,
        name: prev.name || new URL(origin).host,
        status: 'loading',
        detail: 'Connecting...',
        catalogUrl: BASE + '/catalogs/catalog.json',
        apps: prev.apps || [],
        enabledSet: null,
      }});
      renderTree();

      let name = new URL(origin).host;
      let status = 'warn';
      let detail = 'offline (default catalog)';
      let catalogUrl = BASE + '/catalogs/catalog.json';
      let enabledSet = null;

      try {{
        const res = await fetch(origin + '/_pylon/bootstrap', {{ mode: 'cors' }});
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const boot = await res.json();
        name = boot.server_name || name;
        status = 'ok';
        detail = boot.mode || 'connected';
        if (boot.catalog_url) catalogUrl = boot.catalog_url;
        if (Array.isArray(boot.enabled_apps) && boot.enabled_apps.length) {{
          enabledSet = new Set(boot.enabled_apps);
        }}
      }} catch (err) {{
        detail = 'offline (' + err.message + ')';
      }}

      let apps = [];
      try {{
        const catRes = await fetch(catalogUrl);
        if (!catRes.ok) throw new Error('HTTP ' + catRes.status);
        const cat = await catRes.json();
        if (!Array.isArray(cat.apps)) throw new Error('Invalid catalog payload');
        apps = cat.apps;
      }} catch (_) {{
        try {{
          const fbRes = await fetch(BASE + '/catalogs/catalog.json');
          if (fbRes.ok) {{
            const fb = await fbRes.json();
            apps = Array.isArray(fb.apps) ? fb.apps : [];
          }}
        }} catch (_) {{}}
      }}

      // Merge private server app packs (pylon-apps-*) when authenticated
      try {{
        const tok = (getTokens()[origin] || '');
        if (tok) {{
          const hdrs = {{ 'Authorization': 'Bearer ' + tok }};
          const pkRes = await fetch(origin + '/catalogs/packs.json', {{ mode: 'cors', headers: hdrs }});
          if (pkRes.ok) {{
            const pk = await pkRes.json();
            if (Array.isArray(pk.apps) && pk.apps.length) {{
              const byId = new Map(apps.map(a => [a.id, a]));
              for (const a of pk.apps) {{
                if (!a || !a.id) continue;
                const prev = byId.get(a.id);
                if (prev && prev.has_page && prev.page && prev.page.startsWith('/pages/') && prev.hosting !== 'server') {{
                  byId.set(a.id, Object.assign({{}}, a, {{ page: prev.page, has_page: true, hosting: undefined }}));
                }} else {{
                  byId.set(a.id, a);
                }}
              }}
              apps = [...byId.values()].sort((x, y) => String(x.id).localeCompare(String(y.id)));
            }}
          }} else if (pkRes.status === 401) {{
            // Clear stale/expired token so subsequent loads do not keep 401-looping
            setToken(origin, '', true);
            updateAuthBar();
          }}
        }}
      }} catch (_) {{}}

      serverState.set(origin, {{ origin, name, status, detail, catalogUrl, apps, enabledSet }});
      renderTree();
      tryRestoreSelection(origin, apps);
    }}

    function tryRestoreSelection(origin, apps) {{
      if (activeKey) return;
      const route = parseTreeRoute();
      if (route.appId) {{
        const targetOrigin = route.server || DEFAULT_VM;
        if (origin === targetOrigin) {{
          const hit = apps.find(a => a.id === route.appId && a.has_page);
          if (hit) {{
            selectApp(origin, hit, false);
            syncTreeRouteUrl(origin, hit.id, true);
            return;
          }}
        }}
        return;
      }}
      try {{
        const saved = JSON.parse(localStorage.getItem(LAST_SEL_KEY) || 'null');
        if (saved && saved.origin === origin) {{
          const found = apps.find(a => a.id === saved.id && a.has_page);
          if (found) {{
            selectApp(origin, found, false);
            syncTreeRouteUrl(origin, found.id, true);
          }}
        }}
      }} catch (_) {{}}
    }}

    window.addEventListener('popstate', () => {{
      const route = parseTreeRoute();
      if (!route.appId) return;
      const targetOrigin = route.server || DEFAULT_VM;
      const st = serverState.get(targetOrigin);
      if (st && Array.isArray(st.apps)) {{
        const hit = st.apps.find(a => a.id === route.appId && a.has_page);
        if (hit) selectApp(targetOrigin, hit, false);
      }}
    }});

    function addServer(rawOrigin) {{
      const norm = normalizeOrigin(rawOrigin);
      if (!norm) return;
      if (!servers.includes(norm)) {{
        servers.unshift(norm);
        saveServers();
      }}
      collapsedSet.delete('srv:' + norm);
      saveCollapsed();
      loadServer(norm);
    }}

    document.getElementById('server-form').addEventListener('submit', e => {{
      e.preventDefault();
      const input = document.getElementById('server-url');
      addServer(input.value);
      input.value = '';
    }});
    document.getElementById('preset-vm').addEventListener('click', () => addServer(DEFAULT_VM));
    document.getElementById('preset-local').addEventListener('click', () => addServer(DEFAULT_LOCAL));
    document.getElementById('btn-android-home').addEventListener('click', () => {{
      const origin = (servers.find(s => s === DEFAULT_VM) || servers[0] || DEFAULT_VM || DEFAULT_LOCAL).replace(/\/+$/, '');
      const qs = new URLSearchParams({{ android_host: 'android', server: origin }});
      if (origin === DEFAULT_LOCAL) qs.set('android_via', 'vm');
      const url = BASE + 'pages/platform/home/index.html?' + qs.toString();
      document.getElementById('welcome').style.display = 'none';
      const frame = document.getElementById('app-frame');
      frame.style.display = 'block';
      frame.src = url;
      document.getElementById('cur-server').textContent = 'android';
      document.getElementById('cur-server').style.display = 'inline-block';
      document.getElementById('cur-title').textContent = 'Android Home';
      document.getElementById('cur-id').textContent = 'platform/home';
      document.getElementById('cur-desc').textContent = 'Apps running on your Android Pylon server';
      const openBtn = document.getElementById('btn-open');
      openBtn.href = url;
      openBtn.style.display = 'inline-block';
      document.getElementById('btn-reload').style.display = 'inline-block';
    }});
    async function checkLocalDaemon() {{
      const badge = document.getElementById('daemon-status-badge');
      const dot = document.getElementById('daemon-dot');
      const txt = document.getElementById('daemon-status-text');
      const meta = document.getElementById('daemon-meta');
      try {{
        const res = await fetch('http://127.0.0.1:18772/api/status', {{ mode: 'cors' }});
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const data = await res.json();
        const ch = data.channel || {{}};
        const dm = data.daemon || {{}};
        if (ch.connected) {{
          badge.className = 'daemon-sum-right ok';
          dot.className = 'dot ok';
          txt.textContent = 'Connected';
        }} else {{
          badge.className = 'daemon-sum-right warn';
          dot.className = 'dot warn';
          txt.textContent = 'Running';
        }}
        meta.innerHTML = '';
        const info = document.createElement('span');
        info.textContent = (dm.endpoint || 'local') + ' (' + (dm.mode || 'client') + ') · ';
        const link = document.createElement('a');
        link.href = 'http://127.0.0.1:18772/';
        link.target = '_blank';
        link.textContent = 'Status UI ↗';
        meta.appendChild(info);
        meta.appendChild(link);
      }} catch (_) {{
        badge.className = 'daemon-sum-right';
        dot.className = 'dot';
        txt.textContent = 'Offline';
        meta.textContent = 'Local client daemon (127.0.0.1:18772) not detected.';
      }}
    }}

    document.getElementById('btn-refresh-all').addEventListener('click', () => {{
      servers.forEach(loadServer);
      checkLocalDaemon();
    }});
    document.getElementById('toggle-all').addEventListener('click', e => {{
      const groups = [...document.querySelectorAll('#tree .tree-group')];
      const anyOpen = groups.some(g => !g.classList.contains('collapsed'));
      groups.forEach(g => g.classList.toggle('collapsed', anyOpen));
      e.target.textContent = anyOpen ? 'Expand' : 'Collapse';
    }});
    document.getElementById('btn-reload').addEventListener('click', () => {{
      const frame = document.getElementById('app-frame');
      if (frame.src) frame.src = frame.src;
    }});
    document.getElementById('q').addEventListener('input', renderTree);

    const AUTH_USER_KEY = 'pylon.auth_user';
    const LAST_AUTH_SRV_KEY = 'pylon.last_auth_server';
    let authMode = 'pw';

    function syncOAuthLink() {{
      const norm = normalizeOrigin(document.getElementById('auth-server').value) || DEFAULT_VM;
      const link = document.getElementById('auth-google-btn');
      if (link) link.href = norm + '/_pylon/login';
    }}

    function renderAuthSavedPills() {{
      const wrap = document.getElementById('auth-saved-pills');
      if (!wrap) return;
      wrap.innerHTML = '';
      const curVal = normalizeOrigin(document.getElementById('auth-server').value);
      for (const origin of servers) {{
        const grp = document.createElement('span');
        grp.style.display = 'inline-flex';
        grp.style.alignItems = 'center';
        grp.style.gap = '2px';

        const pill = document.createElement('button');
        pill.type = 'button';
        pill.className = 'btn ' + (origin === curVal ? '' : 'sec');
        pill.style.fontSize = '0.76rem';
        pill.style.padding = '4px 8px';
        pill.textContent = origin.replace(/^https?:\/\//, '');
        pill.title = origin;
        pill.addEventListener('click', () => {{
          document.getElementById('auth-server').value = origin;
          document.getElementById('auth-token').value = getTokens()[origin] || '';
          try {{ localStorage.setItem(LAST_AUTH_SRV_KEY, origin); }} catch (_) {{}}
          setAuthTab(origin.includes('127.0.0.1') || origin.includes('localhost') ? 'tok' : 'pw');
          syncOAuthLink();
          renderAuthSavedPills();
        }});
        grp.appendChild(pill);

        if (servers.length > 1) {{
          const rm = document.createElement('button');
          rm.type = 'button';
          rm.className = 'icon-btn';
          rm.textContent = '×';
          rm.title = 'Remove ' + origin;
          rm.addEventListener('click', () => {{
            servers = servers.filter(s => s !== origin);
            serverState.delete(origin);
            saveServers();
            if (curVal === origin) {{
              document.getElementById('auth-server').value = servers[0] || '';
            }}
            syncOAuthLink();
            renderAuthSavedPills();
            renderTree();
          }});
          grp.appendChild(rm);
        }}
        wrap.appendChild(grp);
      }}

      const addBtn = document.createElement('button');
      addBtn.type = 'button';
      addBtn.className = 'btn sec';
      addBtn.style.fontSize = '0.76rem';
      addBtn.style.padding = '4px 8px';
      addBtn.style.borderStyle = 'dashed';
      addBtn.textContent = '+ Add Server';
      addBtn.title = 'Add another Pylon server URL';
      addBtn.addEventListener('click', () => {{
        const input = document.getElementById('auth-server');
        input.value = '';
        input.placeholder = 'https://my-server.example or 192.168.0.10:8910';
        input.focus();
        document.getElementById('auth-token').value = '';
        document.getElementById('auth-err').textContent = '';
        renderAuthSavedPills();
      }});
      wrap.appendChild(addBtn);
    }}

    function updateAuthBar() {{
      const toks = getTokens();
      const signedCount = servers.filter(o => Boolean(toks[o])).length;
      const hasAny = Object.keys(toks).length > 0;
      const userEl = document.getElementById('signed-user');
      const btn = document.getElementById('btn-auth-action');
      const uname = localStorage.getItem(AUTH_USER_KEY) || sessionStorage.getItem(AUTH_USER_KEY) || '';
      if (hasAny) {{
        const suffix = servers.length > 1 ? ` (${{signedCount}}/${{servers.length}})` : '';
        userEl.textContent = (uname || 'Signed in') + suffix;
        userEl.style.display = 'inline-block';
        userEl.style.cursor = 'pointer';
        userEl.title = signedCount < servers.length
          ? 'Signed in to ' + signedCount + ' of ' + servers.length + ' servers — click to sign in to another server'
          : 'Signed in to all ' + servers.length + ' servers — click to manage logins';
        btn.textContent = 'Sign Out';
      }} else {{
        userEl.style.display = 'none';
        btn.textContent = 'Sign In';
      }}
    }}
    document.getElementById('signed-user').addEventListener('click', () => {{
      const toks = getTokens();
      const missing = servers.find(o => !toks[o]);
      openAuthGate(missing || servers[0] || DEFAULT_VM);
    }});

    function openAuthGate(prefillOrigin) {{
      const gate = document.getElementById('auth-gate');
      const srvInput = document.getElementById('auth-server');
      const lastSaved = normalizeOrigin(localStorage.getItem(LAST_AUTH_SRV_KEY) || '');
      srvInput.value = prefillOrigin || lastSaved || servers[0] || DEFAULT_LOCAL;
      document.getElementById('auth-err').textContent = '';
      document.getElementById('auth-pass').value = '';
      document.getElementById('auth-token').value = getTokens()[srvInput.value] || '';
      syncOAuthLink();
      renderAuthSavedPills();
      gate.classList.remove('hidden');
    }}

    function closeAuthGate() {{
      document.getElementById('auth-gate').classList.add('hidden');
    }}

    function setAuthTab(mode) {{
      authMode = mode;
      document.getElementById('tab-pw').classList.toggle('active', mode === 'pw');
      document.getElementById('tab-tok').classList.toggle('active', mode === 'tok');
      document.getElementById('fields-pw').style.display = mode === 'pw' ? 'block' : 'none';
      document.getElementById('fields-tok').style.display = mode === 'tok' ? 'block' : 'none';
      document.getElementById('auth-err').textContent = '';
    }}

    document.getElementById('tab-pw').addEventListener('click', () => setAuthTab('pw'));
    document.getElementById('tab-tok').addEventListener('click', () => setAuthTab('tok'));
    document.getElementById('auth-server').addEventListener('input', syncOAuthLink);
    document.getElementById('auth-save-url').addEventListener('click', () => {{
      const errEl = document.getElementById('auth-err');
      const norm = normalizeOrigin(document.getElementById('auth-server').value);
      if (!norm) {{
        errEl.textContent = 'Enter a valid server URL (e.g. https://... or 127.0.0.1:8910).';
        return;
      }}
      document.getElementById('auth-server').value = norm;
      if (!servers.includes(norm)) {{
        servers.unshift(norm);
        saveServers();
      }}
      try {{ localStorage.setItem(LAST_AUTH_SRV_KEY, norm); }} catch (_) {{}}
      errEl.textContent = '';
      syncOAuthLink();
      renderAuthSavedPills();
      loadServer(norm);
    }});
    document.getElementById('auth-guest-link').addEventListener('click', e => {{
      e.preventDefault();
      closeAuthGate();
    }});
    document.getElementById('auth-reset-btn').addEventListener('click', () => {{
      if (!confirm('Reset all saved servers, credentials, and workspace preferences in this browser?')) return;
      try {{
        [SERVERS_KEY, TOKENS_KEY, LEGACY_SERVER_KEY, COLLAPSED_KEY, LAST_SEL_KEY, AUTH_USER_KEY, LAST_AUTH_SRV_KEY].forEach(k => {{
          localStorage.removeItem(k);
          sessionStorage.removeItem(k);
        }});
      }} catch (_) {{}}
      servers = loadSavedServers();
      saveServers();
      collapsedSet = new Set();
      activeKey = '';
      updateAuthBar();
      renderTree();
      openAuthGate(servers[0] || DEFAULT_LOCAL);
    }});
    document.getElementById('btn-auth-action').addEventListener('click', () => {{
      const hasAny = Object.keys(getTokens()).length > 0;
      if (hasAny) {{
        try {{
          localStorage.removeItem(TOKENS_KEY);
          sessionStorage.removeItem(TOKENS_KEY);
          localStorage.removeItem(AUTH_USER_KEY);
        }} catch (_) {{}}
        updateAuthBar();
        renderTree();
        openAuthGate();
      }} else {{
        openAuthGate();
      }}
    }});

    document.getElementById('auth-form').addEventListener('submit', async e => {{
      e.preventDefault();
      const errEl = document.getElementById('auth-err');
      const btn = document.getElementById('auth-submit-btn');
      const origin = normalizeOrigin(document.getElementById('auth-server').value);
      if (!origin) {{
        errEl.textContent = 'Enter a valid http:// or https:// server URL.';
        return;
      }}
      const body = authMode === 'pw'
        ? {{ username: document.getElementById('auth-user').value.trim(), password: document.getElementById('auth-pass').value }}
        : {{ token: document.getElementById('auth-token').value.trim() }};
      if (authMode === 'pw' && (!body.username || !body.password)) {{
        errEl.textContent = 'Enter username and password.';
        return;
      }}
      if (authMode === 'tok' && !body.token) {{
        errEl.textContent = 'Paste a Bearer / Local API token.';
        return;
      }}
      errEl.textContent = '';
      btn.disabled = true;
      btn.textContent = 'Signing in...';
      try {{
        const res = await fetch(origin + '/_pylon/auth/login', {{
          method: 'POST',
          mode: 'cors',
          credentials: 'include',
          headers: {{ 'Content-Type': 'application/json' }},
          body: JSON.stringify(body),
        }});
        const data = await res.json().catch(() => ({{}}));
        if (authMode === 'tok' && res.status === 401) {{
          // Once the owner account exists the server no longer signs a browser in with the deploy token
          // (AUTH-001); the token is still a valid Bearer, so check it and keep it as one.
          const who = await fetch(origin + '/_pylon/whoami', {{
            mode: 'cors', headers: {{ Authorization: 'Bearer ' + body.token }},
          }}).then(r => r.ok ? r.json() : null).catch(() => null);
          if (who && who.role === 'admin') {{
            data.ok = true; data.token = body.token; data.user = who.user || 'owner';
          }}
        }}
        if (!data.ok || !data.token) {{
          throw new Error(data.error || ('HTTP ' + res.status));
        }}
        const remember = document.getElementById('auth-remember').checked;
        setToken(origin, data.token, remember);
        const signedOrigins = new Set([origin]);
        try {{
          if (remember) localStorage.setItem(AUTH_USER_KEY, data.user || 'owner');
          else sessionStorage.setItem(AUTH_USER_KEY, data.user || 'owner');
          localStorage.setItem(LAST_AUTH_SRV_KEY, origin);
        }} catch (_) {{}}
        if (!servers.includes(origin)) {{
          servers.unshift(origin);
          saveServers();
        }}
        // When signing in with username/password (e.g. local), also sign in to other configured servers (e.g. VM) in parallel.
        if (authMode === 'pw') {{
          const others = servers.filter(o => o !== origin);
          await Promise.allSettled(others.map(async other => {{
            const ac = new AbortController();
            const timer = setTimeout(() => ac.abort(), 5000);
            try {{
              const r2 = await fetch(other + '/_pylon/auth/login', {{
                method: 'POST',
                mode: 'cors',
                credentials: 'include',
                headers: {{ 'Content-Type': 'application/json' }},
                body: JSON.stringify(body),
                signal: ac.signal,
              }});
              const d2 = await r2.json().catch(() => ({{}}));
              if (r2.ok && d2 && d2.ok && d2.token) {{
                setToken(other, d2.token, remember);
                signedOrigins.add(other);
              }}
            }} catch (_) {{
              // Best-effort: ignore offline or separately configured peer servers.
            }} finally {{
              clearTimeout(timer);
            }}
          }}));
        }}
        updateAuthBar();
        closeAuthGate();
        signedOrigins.forEach(o => loadServer(o));
        const frame = document.getElementById('app-frame');
        if (frame.src && [...signedOrigins].some(o => activeKey.startsWith(o + '::'))) {{
          frame.src = frame.src;
        }}
      }} catch (err) {{
        errEl.textContent = 'Sign in failed: ' + err.message;
      }} finally {{
        btn.disabled = false;
        btn.textContent = 'Sign In';
      }}
    }});

    servers = loadSavedServers();
    saveServers();
    updateAuthBar();
    if (Object.keys(getTokens()).length > 0) {{
      closeAuthGate();
    }} else {{
      openAuthGate(servers[0] || DEFAULT_VM);
    }}
    servers.forEach(loadServer);
    checkLocalDaemon();
    setInterval(checkLocalDaemon, 15000);
  </script>
</body>
</html>
"""


def build(out: Path, api_origin: str, base_path: str = "", clean: bool = True) -> dict:
    if base_path and not re.fullmatch(r"/[A-Za-z0-9_-]{1,100}", base_path):
        raise ValueError(f"Invalid Pages base path: {base_path!r}")
    u = urlsplit(api_origin)
    if u.scheme != "https" or not u.hostname or u.username or u.password or u.path or u.query or u.fragment:
        raise ValueError(f"Canonical HTTPS API origin required: {api_origin!r}")

    out = out.resolve()
    if out.exists():
        if clean:
            shutil.rmtree(out)
        else:
            raise ValueError(f"Output directory already exists: {out}")
    out.mkdir(parents=True, exist_ok=True)

    try:
        # 1. Copy catalogs/
        catalogs_src = ROOT / "catalogs"
        if catalogs_src.is_dir():
            for p in sorted(catalogs_src.rglob("*")):
                if p.is_file() and not p.is_symlink():
                    _copy_safe(p, out / p.relative_to(ROOT))

        # 2. Copy appui/ + dependencies/
        for rel in ("appui/loader.js", "appui/sw.js", "appui/app.htm", "dependencies/marked/marked.min.js"):
            sp = ROOT / rel
            if sp.is_file():
                _copy_safe(sp, out / rel)
        if (ROOT / "appui" / "sw.js").is_file():
            _copy_safe(ROOT / "appui" / "sw.js", out / "sw.js")
        for folder in ("src", "ui", "assets", "lib", "vendor"):
            sub = ROOT / "appui" / folder
            if not sub.is_dir():
                continue
            for p in sorted(sub.rglob("*")):
                if p.is_file() and not p.is_symlink() and p.suffix.lower() in ASSET_EXT:
                    _copy_safe(p, out / p.relative_to(ROOT))

        bundles = _build_appui_bundles(out)

        # 3. Copy & rewrite pages/<group>/<name>/*
        pages_src = ROOT / "pages"
        page_apps: list[str] = []
        if pages_src.is_dir():
            for group_dir in sorted(pages_src.iterdir()):
                if not group_dir.is_dir() or group_dir.name in SKIP_DIRS:
                    continue
                for app_dir in sorted(group_dir.iterdir()):
                    if not app_dir.is_dir() or app_dir.name in SKIP_DIRS:
                        continue
                    for p in sorted(app_dir.rglob("*")):
                        if p.is_file() and not p.is_symlink() and not any(part in SKIP_DIRS for part in p.parts):
                            _copy_safe(p, out / p.relative_to(ROOT))
                    dst_app = out / "pages" / group_dir.name / app_dir.name
                    for idx in sorted(set(list(dst_app.rglob("index.htm")) + list(dst_app.rglob("index.html")))):
                        if not idx.is_file():
                            continue
                        html = idx.read_text(encoding="utf-8", errors="replace")
                        if "/pylon-config.js" not in html and '<script src="/appui/loader.js">' in html:
                            html = html.replace(
                                '<script src="/appui/loader.js">',
                                '<script src="/pylon-config.js"></script>\n  <script src="/appui/loader.js">',
                                1,
                            )
                        if base_path:
                            html = re.sub(
                                r'((?:src|href)=")(/(?:appui/|pages/|catalogs/|pylon-config\.js|dependencies/))',
                                lambda m: m.group(1) + base_path + m.group(2),
                                html,
                            )
                        (idx.parent / "index.html").write_text(html, encoding="utf-8")
                        if idx.name == "index.htm":
                            idx.unlink()
                        rel_app = idx.parent.relative_to(out / "pages").as_posix()
                        if rel_app not in page_apps:
                            page_apps.append(rel_app)

        # 4. Cross-validate catalog page references
        catalog_path = out / "catalogs" / "catalog.json"
        missing_pages: list[str] = []
        if catalog_path.is_file():
            cat = json.loads(catalog_path.read_text(encoding="utf-8"))
            for item in cat.get("apps", []):
                if item.get("has_page") and item.get("page"):
                    rel_page = item["page"].lstrip("/") + "index.html"
                    if not (out / rel_page).is_file():
                        missing_pages.append(item["id"])
        if missing_pages:
            raise ValueError(f"Catalog references missing pages: {missing_pages}")

        # 5. Compute content version hash & write pylon-config.js
        version_hash = hashlib.sha256(
            b"".join(
                hashlib.sha256(p.read_bytes()).digest()
                for p in sorted(out.rglob("*"))
                if p.is_file()
            )
        ).hexdigest()[:16]
        (out / "pylon-config.js").write_text(
            "(function(){\n"
            f"  var def={json.dumps(api_origin)};\n"
            "  var resolved=def;\n"
            "  try{\n"
            "    var qp=new URLSearchParams(location.search).get('server');\n"
            "    var raw=qp||localStorage.getItem('pylon.server_origin')||'';\n"
            "    if(raw){var u=new URL(raw.trim());if(u.protocol==='http:'||u.protocol==='https:'){resolved=u.origin;}}\n"
            "  }catch(_){}\n"
            "  window.PYLON_API_ORIGIN=resolved;\n"
            f"  window.PYLON_STATIC_BASE={json.dumps(base_path)};\n"
            f"  window.APPUI_BASE={json.dumps(base_path + '/appui/')};\n"
            f"  window.__PYLON_BASE__={json.dumps(base_path)};\n"
            f"  window.APPUI_ASSET_VERSION={json.dumps(version_hash)};\n"
            "  if(typeof window.fetch==='function'&&resolved&&location.origin&&resolved!==location.origin){\n"
            "    var _origFetch=window.fetch.bind(window);\n"
            "    var _isStatic=function(p){return /^\\/(?:appui\\/|pages\\/|catalogs\\/|daemons\\/|dependencies\\/|pylon-config\\.js|release\\.json|$)/.test(p);};\n"
            "    var _getTok=function(){try{var s=JSON.parse(sessionStorage.getItem('pylon.server_tokens')||'{}');if(s&&s[resolved])return s[resolved];var m=JSON.parse(localStorage.getItem('pylon.server_tokens')||'{}');return (m&&m[resolved])||'';}catch(_){return '';}};\n"
            "    var _withAuth=function(init){\n"
            "      var opts=Object.assign({},init||{});\n"
            "      if(!opts.credentials)opts.credentials='include';\n"
            "      var tok=_getTok();\n"
            "      if(tok){\n"
            "        var h=new Headers(opts.headers||{});\n"
            "        if(!h.has('Authorization'))h.set('Authorization','Bearer '+tok);\n"
            "        opts.headers=h;\n"
            "      }\n"
            "      return opts;\n"
            "    };\n"
            "    window.fetch=function(input,init){\n"
            "      try{\n"
            "        if(typeof input==='string'&&input.startsWith('/')&&!input.startsWith('//')&&!_isStatic(input)){\n"
            "          return _origFetch(resolved+input,_withAuth(init));\n"
            "        }\n"
            "        if(typeof input==='string'&&input.startsWith(resolved+'/')){\n"
            "          return _origFetch(input,_withAuth(init));\n"
            "        }\n"
            "        if(input instanceof Request){\n"
            "          var ru=new URL(input.url);\n"
            "          if(ru.origin===location.origin&&!_isStatic(ru.pathname)){\n"
            "            return _origFetch(new Request(resolved+ru.pathname+ru.search,input),_withAuth(init));\n"
            "          }\n"
            "        }\n"
            "      }catch(_){}\n"
            "      return _origFetch(input,init);\n"
            "    };\n"
            "  }\n"
            "})();\n",
            encoding="utf-8",
        )

        # 6. Package daemons/
        git_sha = _git_sha(ROOT)
        daemon_version = f"0.1.{git_sha}"
        daemon_meta = _package_daemons(out, base_path, daemon_version)

        # 7. Root launcher, release.json, .nojekyll
        (out / "index.html").write_text(_render_launcher_html(base_path, api_origin), encoding="utf-8")
        (out / ".nojekyll").write_text("", encoding="utf-8")

        files = [p for p in out.rglob("*") if p.is_file()]
        release_info = {
            "schema_version": 1,
            "git_sha": git_sha,
            "asset_version": version_hash,
            "api_origin": api_origin,
            "base_path": base_path,
            "built_at": dt.datetime.now(dt.timezone.utc).isoformat(),
            "pages": len(page_apps),
            "appui_bundles": bundles,
            "daemon": daemon_meta,
            "total_files": len(files),
            "total_bytes": sum(p.stat().st_size for p in files),
        }
        (out / "release.json").write_text(json.dumps(release_info, indent=2) + "\n", encoding="utf-8")

        # 8. Strict secret scan gate
        _secret_scan(out)
        return release_info
    except BaseException:
        if out.exists():
            shutil.rmtree(out, ignore_errors=True)
        raise


def main() -> None:
    parser = argparse.ArgumentParser(description="Build static GitHub Pages bundle for ai-pylon.github.io")
    parser.add_argument("--out", default=str(ROOT / "_site"))
    parser.add_argument("--api-origin", default="https://ai-pylon.duckdns.org")
    parser.add_argument("--base-path", default="")
    parser.add_argument("--serve", type=int, default=0, help="Serve output locally on given port after build")
    args = parser.parse_args()

    result = build(Path(args.out), args.api_origin, args.base_path, clean=True)
    print(json.dumps(result, indent=2))

    if args.serve > 0:
        os.chdir(args.out)
        handler = http.server.SimpleHTTPRequestHandler
        with socketserver.TCPServer(("127.0.0.1", args.serve), handler) as httpd:
            print(f"[build_pages] Serving {args.out} at http://127.0.0.1:{args.serve}/")
            httpd.serve_forever()


if __name__ == "__main__":
    main()
