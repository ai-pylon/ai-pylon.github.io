export function createHealth(host) {
  const {state, esc, status, jget, workspaceRoot, workspaceSwitcherDialog, downloadFilePicker, mountLocationPicker, credentialsDialog, netrcDialog, renderersDialog, _previewerManagerDialog, manageSourcesDialog, mcpDialog} = host;
  // ----- Health tab: a glanceable self-check (self endpoint, workspace reach,
  // SSH, cache, mounts, MCP, metrics) from /v1/ws/health-detail. -------------
  var _healthHost = null;
  function renderHealth(host) {
    _healthHost = host;
    try { host.style.height = "100%"; host.style.overflowY = "auto"; } catch (e) {}
    _paintHealth();
    _startHealthAuto();
  }
  // #12: lightweight auto-refresh — re-pull health-detail every ~5s, but ONLY
  // while the Health panel is still mounted AND the tab is visible (reuses the
  // same visibility-gating the status poll uses), so a degrading SSH/cache/mount
  // state shows without the user clicking Refresh, and it costs nothing while
  // backgrounded or on another tab.
  var _healthTimer = null;
  var _healthVisHook = false;
  function _startHealthAuto() {
    if (_healthTimer) return;
    var every = 5000;
    _healthTimer = setInterval(function () {
      // Stop if the panel was torn down / replaced (host detached from DOM).
      if (!_healthHost || !_healthHost.isConnected) {
        clearInterval(_healthTimer); _healthTimer = null; return;
      }
      if (document.hidden) return;                 // skip while backgrounded
      if (!_healthHost.querySelector("#hd-body")) return;   // not the active tab
      try { _loadHealth(true); } catch (e) {}
    }, every);
    // FULLY pause the interval while the window is backgrounded (not just a
    // no-op skip each tick) — stop it on hide, restart on show. One-time hook.
    if (!_healthVisHook) {
      _healthVisHook = true;
      try {
        document.addEventListener("visibilitychange", function () {
          if (document.hidden) {
            if (_healthTimer) { clearInterval(_healthTimer); _healthTimer = null; }
          } else if (_healthHost && _healthHost.isConnected && _healthHost.querySelector("#hd-body")) {
            _startHealthAuto();
          }
        });
      } catch (e) {}
    }
  }
  function _paintHealth() {
    var host = _healthHost;
    if (!host) return;
    host.innerHTML = '<div style="padding:8px;display:flex;gap:6px;align-items:center;' +
      'border-bottom:1px solid var(--border,#d0d7de)">' +
      '<span style="flex:1;font-weight:600;font-size:12px;color:var(--text-primary,#1a1a1a)">Config</span>' +
      '<button id="hd-refresh" class="ai-btn" style="font-size:11px;padding:3px 8px">↻ Refresh</button></div>' +
      // Config ACTIONS — the management buttons moved here from the Workspace/
      // Config ACTIONS — three clear surfaces: ACCOUNTS (identity/credentials —
      // the merged Credentials + the old 'Data sources'), MOUNT (live/virtual
      // ref: url/folder/file — no copy), DOWNLOAD (physical copy: url/folder/
      // file). 'Workspace' switches the active workspace. Tree-CONTEXT actions
      // (search, refresh-tree) stay on the tree toolbar.
      '<div id="hd-actions" style="padding:6px 8px;display:flex;flex-wrap:wrap;gap:6px;' +
      'border-bottom:1px solid var(--border,#d0d7de)">' +
      '<button class="ai-btn hd-act" data-act="home" style="font-size:12px">🏠 Workspace</button>' +
      '<button class="ai-btn hd-act" data-act="mount" style="font-size:12px" title="Add a LIVE reference (no copy): a URL, folder, or file — browsed on demand, always current">🔗 Mount</button>' +
      '<button class="ai-btn hd-act" data-act="download" style="font-size:12px" title="Physically COPY bytes into the workspace: a URL, folder, or file">⬇ Download</button>' +
      '<button class="ai-btn hd-act" data-act="accounts" style="font-size:12px" title="Manage your accounts / credentials (SSH hosts, GitLab servers, per-site logins) — reused by Mount and Download">🔑 Accounts</button>' +
      '<button class="ai-btn hd-act" data-act="previewers" style="font-size:12px" title="Choose which renderer previews each file type (the previewer registry)">🧩 Previewers</button>' +
      '</div>' +
      '<div id="hd-body" style="padding:8px;font-size:12px;color:var(--text-primary,#1a1a1a)"><span class="ws-hint">Loading…</span></div>';
    host.querySelector("#hd-refresh").onclick = _loadHealth;
    var _actFns = {
      home: function () { if (typeof workspaceSwitcherDialog === "function") workspaceSwitcherDialog(); },
      download: function () { if (typeof downloadFilePicker === "function") downloadFilePicker(); },
      mount: function () { if (typeof mountLocationPicker === "function") mountLocationPicker(); },
      // ACCOUNTS = the merged identity surface (Credentials dialog, Accounts tab
      // first). The old 'Data sources' button is gone; managing ADDED sources
      // (resync/remove) is still reachable from the tree right-click menu + the
      // Mount/Download dialogs.
      accounts: function () { if (typeof credentialsDialog === "function") credentialsDialog("accounts"); else if (typeof netrcDialog === "function") netrcDialog(); },
      // PREVIEWERS = the unified renderer/previewer registry (ext→engine mapping +
      // per-renderer options; the low-level registry editor is an 'Advanced' link
      // inside it). SAME dialog as Settings ▸ Previewers — one source of truth.
      previewers: function () { if (typeof renderersDialog === "function") renderersDialog(); else if (typeof _previewerManagerDialog === "function") _previewerManagerDialog(); }
    };
    [].forEach.call(host.querySelectorAll(".hd-act"), function (b) {
      b.onclick = function () { try { (_actFns[b.getAttribute("data-act")] || function () {})(); } catch (e) { status("action failed: " + (e && e.message)); } };
    });
    _loadHealth();
  }
  function _loadHealth(cheap) {
    var body = _healthHost && _healthHost.querySelector("#hd-body");
    if (!body) return;
    // cheap=1 (the 5s auto-tick) tells the backend to SKIP the remote du/ls cache
    // probe (a full SSH round-trip) — nothing in this render uses d.cache anyway
    // (the "Cache hit-rate" row comes from the in-process metrics). A manual
    // Refresh omits it (full probe) so an explicit refresh is still exhaustive.
    jget("/v1/ws/health-detail" + (cheap ? "?cheap=1" : "")).then(function (r) {
      var d = (r && r.j) || {};
      function esc2(s) { return esc(String(s == null ? "" : s)); }
      function row(label, val, tone, act) {
        // Light theme (color-scheme:light): values use --text-primary (dark on
        // light) so they're readable — NOT --text/#e3e5e8 (a dark-theme silver
        // that was near-invisible here). Labels use a readable muted dark.
        // ``act`` (optional) makes the row CLICKABLE → runs that Config action
        // (the row is a shortcut to its managing dialog: Credential→Accounts,
        // Mounts→sources, MCP→MCP dialog).
        var color = tone === "ok" ? "var(--ok,#1a7f37)" : tone === "warn" ? "var(--warn,#9a6700)" :
                    tone === "err" ? "var(--color-danger,#cf222e)" : "var(--text-primary,#1a1a1a)";
        var clickable = act ? ';cursor:pointer" data-rowact="' + esc2(act) + '" title="Manage →' : '"';
        return '<div class="hd-row" style="display:flex;gap:8px;padding:3px 0;border-bottom:1px solid var(--border,#d0d7de)' + clickable + '>' +
          '<span style="flex:0 0 42%;color:var(--text-muted,#57606a)">' + esc2(label) + (act ? ' <span style="font-size:10px">›</span>' : '') + '</span>' +
          '<span style="flex:1;min-width:0;word-break:break-all;color:' + color + '">' + esc2(val) + '</span></div>';
      }
      var ssh = d.ssh || {}, cache = d.cache || {}, mcp = d.mcp || {}, met = d.metrics || {};
      var cr = (met.cache && met.cache.hit_rate != null) ? (Math.round(met.cache.hit_rate * 100) + "%") : "—";
      function kb(n) { n = +n || 0; return n < 1024 ? n + " B" : n < 1048576 ? (n / 1024).toFixed(1) + " KB" : (n / 1048576).toFixed(1) + " MB"; }
      // ===== STATUS (always visible) — the meaningful, mostly-actionable rows ==
      var html = '<div style="font-size:11px;font-weight:600;color:var(--text-muted,#57606a);margin:0 0 2px">Status</div>';
      // Endpoint: for a LOCAL-FS instance, a bare vfs://{path} (self-local) IS
      // this instance's own http://host:port API base — same place.
      var _selfVal = d.self_is_local
        ? ("vfs://{path}  =  " + (d.self_endpoint || "?") + "   (this machine · local FS)")
        : (d.self_endpoint || "?");
      html += row("Endpoint", _selfVal, d.self_is_local ? "ok" : null);
      // Current Workspace (click → switch workspace).
      var _wsHost = d.workspace_host || "";
      var _wsReach = d.workspace_reach || "?";
      var _wsPath = d.workspace_path || "";
      if ((d.local_workspace || !d.workspace_connected) && !_wsPath) {
        try { _wsPath = String((typeof workspaceRoot === "function" ? workspaceRoot() : "") || ""); } catch (e) { _wsPath = ""; }
      }
      var _wsNorm = _wsPath ? (_wsPath.charAt(0) === "/" ? _wsPath : "/" + _wsPath) : "";
      var _wsVal = (d.local_workspace || !d.workspace_connected)
        ? ("vfs://" + String(_wsNorm).replace(/^\/+/, ""))
        : ("vfs://" + (_wsReach === "ssh" ? "ssh://" : "") + _wsHost + _wsNorm);
      html += row("Workspace", _wsVal.trim() || "vfs:// (local)",
                  (d.workspace_connected || d.local_workspace) ? "ok" : "warn", "home");
      html += row("SSH", ssh.error ? ("error: " + ssh.error) :
                  (ssh.connected ? ("connected (" + (ssh.host || "") + ", idle " + (ssh.idle_s || 0) + "s)") : "not connected"),
                  ssh.error ? "err" : (ssh.connected ? "ok" : "warn"));
      // Credential (click → Accounts dialog).
      var _cred = d.credential || {};
      var _credVal, _credTone;
      if (_cred.error) { _credVal = "error: " + _cred.error; _credTone = "err"; }
      else if (_cred.has_cred) {
        _credVal = (_cred.mode || "?") + (_cred.user ? " · " + _cred.user : "") +
                   (_cred.durable ? "  · 🔒 saved (DPAPI)" : (_cred.durable_available ? "  · not saved" : ""));
        _credTone = "ok";
      } else {
        _credVal = "none" + (_cred.durable ? "  · 🔒 saved (DPAPI) — reconnect to load" : "");
        _credTone = _cred.durable ? null : "warn";
      }
      html += row("Credential", _credVal, _credTone, "accounts");
      html += row("Mounts", (typeof d.mounts === "number") ? d.mounts : JSON.stringify(d.mounts), null, "mount");
      // (Mounts row → Endpoint tab to browse them live; Shift/Ctrl-click → manage.)
      html += row("MCP servers", mcp.error ? ("error: " + mcp.error) :
                  ((mcp.custom || 0) + " custom, " + (mcp.sources || 0) + " sources"), mcp.error ? "err" : null, "mcp");
      // ===== DIAGNOSTICS (collapsed) — dev telemetry, out of the common view ===
      var diag = "";
      if (d.config_default_host && !d.workspace_connected) {
        diag += row("Default remote", d.config_default_host + "  (connect to use)", null);
      }
      diag += row("Cache hit-rate", cr);
      diag += row("Metrics ops", (met.ops != null ? met.ops : "—") + "  (uptime " + (met.uptime_s || 0) + "s)");
      diag += '<div id="hd-workers-row"></div>';
      diag += '<div id="hd-uxtiming-row"></div>';
      html += '<details style="margin-top:8px"><summary style="cursor:pointer;font-size:11px;font-weight:600;color:var(--text-muted,#57606a)">Diagnostics</summary>' +
              '<div id="hd-diag" style="margin-top:4px">' + diag + '</div></details>';
      body.innerHTML = html;
      // Row click-through: a row with data-rowact runs that Config action.
      try {
        [].forEach.call(body.querySelectorAll(".hd-row[data-rowact]"), function (rw) {
          rw.onclick = function () {
            var a = rw.getAttribute("data-rowact");
            try {
              if (a === "home" && typeof workspaceSwitcherDialog === "function") workspaceSwitcherDialog();
              else if (a === "accounts" && typeof credentialsDialog === "function") credentialsDialog("accounts");
              else if (a === "mount") {
                // Jump to the ENDPOINT tab (the live, browsable mount tree) — the
                // authoritative place to see/open each mount — rather than only the
                // management dialog. Shift/Ctrl-click (or no Endpoint tab) opens the
                // sources management dialog instead.
                var _toDialog = false;
                try { _toDialog = !!(window.event && (window.event.shiftKey || window.event.ctrlKey)); } catch (e) {}
                if (!_toDialog && state.shell && state.shell.activateLeftTab) { try { state.shell.activateLeftTab("browse"); } catch (e) {} }
                else if (typeof manageSourcesDialog === "function") manageSourcesDialog();
              }
              else if (a === "mcp" && typeof mcpDialog === "function") mcpDialog();
            } catch (e) { status("action failed: " + (e && e.message)); }
          };
        });
      } catch (e) {}
      // #10: DEFER the /v1/ws/metrics fetch until the Diagnostics <details> is
      // OPENED. It only fills the collapsed Workers/Pool + UX-timing rows, yet it
      // fired on EVERY health render (incl. the 5s Config auto-tick) while the
      // panel stayed collapsed — a wasted round-trip on the common Config view.
      // Now it's one-shot on first expand of the <details>.
      var _diagMetricsLoaded = false;
      function _loadDiagMetrics() {
        if (_diagMetricsLoaded) return;
        _diagMetricsLoaded = true;
        try {
          jget("/v1/ws/metrics").then(function (mr) {
            var mj = (mr && mr.j) || {};
            var ew = mj.exec_worker || {}, rp = mj.remote_pool || {};
            function _warm(pools) { var n = 0; try { Object.keys(pools || {}).forEach(function (k) { n += (pools[k] | 0); }); } catch (e) {} return n; }
            var ewTxt = ew.enabled ? ((ew.count || 0) + " worker" + ((ew.count === 1) ? "" : "s")) : "off";
            var rpTxt = rp.enabled ? ("size " + (rp.size || 0) + (rp.pools ? (" · " + _warm(rp.pools) + " warm") : "")) : "off";
            var tone = (ew.enabled || rp.enabled) ? "ok" : null;
            var slot = body.querySelector("#hd-workers-row");
            if (slot) slot.outerHTML = row("Workers / Pool", "exec " + ewTxt + "   ·   acp-pool " + rpTxt, tone);
            // UX timing: client-side interaction latencies recorded via
            // /v1/ws/metrics/client (keys under ops as client.<op>). Show the ones
            // we emit (tree filter paint, file open) as p50/p95 when present.
            var ops = mj.ops || {};
            function _fmt(key, label) {
              var o = ops["client." + key];
              if (!o || !o.count) return null;
              return label + " " + Math.round(o.p50_ms) + "/" + Math.round(o.p95_ms) + "ms (n" + o.count + ")";
            }
            var parts = [_fmt("tree_filter_ms", "filter"), _fmt("file_open_ms", "open")].filter(Boolean);
            var uslot = body.querySelector("#hd-uxtiming-row");
            if (uslot) uslot.outerHTML = parts.length
              ? row("UX timing (p50/p95)", parts.join("   ·   "), "ok")
              : "";   // nothing recorded yet → drop the row
          }).catch(function () {});
        } catch (e) {}
      }
      try {
        var _diagEl = body.querySelector("details");
        // Bind to the Diagnostics <details> toggle; load metrics only when opened.
        // (The health HTML has exactly one <details> — the Diagnostics block.)
        if (_diagEl) {
          _diagEl.addEventListener("toggle", function () { if (_diagEl.open) _loadDiagMetrics(); });
          if (_diagEl.open) _loadDiagMetrics();   // already-open (user left it open) → load now
        }
      } catch (e) {}
      // (The Previewers button moved to the Config TOP actions row — it's a
      // first-class action now, opening the unified renderersDialog.)
    }).catch(function (e) {
      body.innerHTML = '<span style="color:var(--color-danger,#ed4245)">health-detail failed: ' + esc(String(e)) + '</span>';
    });
  }

  // Dedicated PREVIEW MANAGEMENT page (dialog): the unified file→view + archive
  // registry. Lists every registered previewer and lets the user CONFIGURE the
  // safe data fields — expandable, archive, the extension list — which are
  // persisted (localStorage) + applied live via RemoteWsPreviewers.setOverride,
  // and re-applied on every load. The render fn + function-matchers are NOT
  // editable (code-only). Opened from the Config tab button.

  return {renderHealth};
}
