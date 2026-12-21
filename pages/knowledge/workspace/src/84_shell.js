  // ---------- mount the AppUI shell ---------- //
  window.AppUIReady.then(function () {
    // --- SINGLE SOURCE OF TRUTH for every workspace sidebar panel -----------
    // Each entry is a movable sidebar: {id, label, icon, side (preferred),
    // active, closable, render}. The left/right tab lists are DERIVED from this
    // (honoring a persisted per-sidebar side override from a move/drag), the
    // gallery reads it to re-add a closed one, and moveTab() flips a side. One
    // list → no label/icon drift, and any panel can live on either side.
    // SINGLE SOURCE OF TRUTH. The manifest.json `sidebars` array is DERIVED from
    // the entries below marked `manifest: true` (the gallery-advertisable local
    // panels) via tools/sync_manifest_sidebars.py — run it (or its --check) after
    // editing these so the manifest can't drift from the JS. The `description`
    // for each lives in the manifest and is preserved by the sync.
    var WS_SIDEBARS = [
      // LEFT (workspace navigation) — Config is movable; the rest are core nav.
      { id: "workspace", label: "Workspace", side: "left", active: true, render: renderWorkspace },
      { id: "browse",    label: "Endpoint",  side: "left", render: renderWorkspaceFolder },
      { id: "opened",    label: "Opened",    side: "left", render: renderOpenedFiles },
      { id: "history",   label: "History",   side: "left", render: renderHistory },
      { id: "health",    label: "Config", icon: "\u2699\uFE0F", side: "left", closable: true, render: renderHealth },
      // RIGHT (assistants / annotations) — all movable + closable. `manifest:true`
      // → also advertised in the manifest `sidebars` array (kept in sync by the
      // tool). `local:true` means embeddable only from this app's own page.
      { id: "chat",      label: "AI chat",  icon: "\uD83D\uDCAC", side: "right", active: true, closable: true, manifest: true, local: true, render: renderChatUnified },
      { id: "memo",      label: "Memo",     icon: "\uD83D\uDCDD", side: "right", closable: true, manifest: true, local: true, render: renderMemo },
      { id: "rag",       label: "Search",   icon: "\uD83D\uDD0E", side: "right", closable: true, manifest: true, local: true, render: renderRag },
      { id: "rag-ask",   label: "Ask",      icon: "\uD83D\uDCAC", side: "right", closable: true, manifest: true, local: true, render: renderRagAsk },
      { id: "feedback",  label: "Feedback", icon: "\uD83D\uDC1E", side: "right", closable: true, manifest: true, local: true, render: renderFeedback }
    ];
    // Per-sidebar persisted side override (from a move/drag). id -> 'left'|'right'.
    function _sbSideOverrides() {
      try { return JSON.parse(localStorage.getItem("ws.sidebar.sides") || "{}") || {}; } catch (e) { return {}; }
    }
    function _sbSetSide(id, side) {
      var o = _sbSideOverrides(); o[id] = side;
      try { localStorage.setItem("ws.sidebar.sides", JSON.stringify(o)); } catch (e) {}
    }
    function _sbEffectiveSide(sb) {
      var o = _sbSideOverrides();
      return (o[sb.id] === "left" || o[sb.id] === "right") ? o[sb.id] : sb.side;
    }
    // Persisted CLOSED set so a closable sidebar the user × closed STAYS closed
    // across reload (and re-adding it via the gallery clears the mark). Keyed by
    // sidebar id. (TODO.sidebar-chat C — persist added gallery sidebars.)
    function _sbClosed() {
      try { return JSON.parse(localStorage.getItem("ws.sidebar.closed") || "{}") || {}; } catch (e) { return {}; }
    }
    function _sbSetClosed(id, closed) {
      var o = _sbClosed();
      if (closed) o[id] = 1; else delete o[id];
      try { localStorage.setItem("ws.sidebar.closed", JSON.stringify(o)); } catch (e) {}
    }
    function _sbIsClosed(id) { return !!_sbClosed()[id]; }
    // Record a close when the shim fires its × hook (the only place a user
    // closes a tab); re-adding from the gallery clears it (see addSidebar).
    try { window.AppUIOnSidebarTabClose = function (id) { try { _sbSetClosed(id, true); } catch (e) {} }; } catch (e) {}
    function _sbTabLabel(sb) { return (sb.icon ? sb.icon + " " : "") + sb.label; }
    // Build the AppUI tab list for one side from WS_SIDEBARS (+ side overrides),
    // excluding closable tabs the user previously × closed (persisted).
    function _sidebarTabs(side) {
      return WS_SIDEBARS.filter(function (sb) { return _sbEffectiveSide(sb) === side; })
        .filter(function (sb) { return !(sb.closable && _sbIsClosed(sb.id)); })
        .map(function (sb) {
          return { id: sb.id, label: _sbTabLabel(sb), active: !!sb.active,
                   closable: !!sb.closable, render: sb.render };
        });
    }
    // Gallery extraSpecs — page-local sidebars so a CLOSED one can be re-added.
    // Each carries embed() (renders the bespoke view) + its preferred side.
    function _galleryExtraSpecs() {
      var specs = WS_SIDEBARS.filter(function (sb) { return sb.closable; }).map(function (sb) {
        return { type: sb.id, label: sb.label, icon: sb.icon || "", app_id: "knowledge/workspace",
                 position: _sbEffectiveSide(sb), description: "",
                 embed: (function (r) { return function (host) { try { r(host); } catch (e) {} }; })(sb.render) };
      });
      // #21: LAZY-MOUNT declared PANEL surfaces. Any app that declares a
      // workspace_surfaces panel (credential/page_automation/knowledge_base/…)
      // becomes a gallery entry here WITHOUT the shell hardcoding it. Crucially
      // the panel's content (its page, in an iframe) is only loaded on the FIRST
      // OPEN — embed() runs lazily when the user adds the panel, so N declared
      // surfaces add ZERO cold loads/op-calls to first paint. The catalog itself
      // was already fetched once (cached) into state._wfSurfaces by the Endpoint
      // tree build; we read it here if present (best-effort — no extra fetch).
      try {
        var cat = state._wfSurfaces;
        var panels = (cat && cat.by_kind && cat.by_kind.panel) || [];
        panels.forEach(function (s) {
          if (!s || (!s.url && !s.assets)) return;
          var pageUrl = s.url || ("/apps/" + s.app_id + "/");
          specs.push({
            type: "surf-" + (s.type || s.app_id), label: s.label || s.app_id,
            icon: s.icon || "🧩", app_id: s.app_id,
            position: (s.position === "left") ? "left" : "right",
            description: s.comment || "",
            // LAZY: the iframe is created only when embed(host) is called (panel
            // opened), so adding the surface to the gallery costs nothing until used.
            embed: (function (url, label) {
              return function (host) {
                try {
                  host.innerHTML = "";
                  var fr = document.createElement("iframe");
                  fr.src = url; fr.title = label;
                  fr.setAttribute("style", "width:100%;height:100%;border:0;display:block");
                  host.appendChild(fr);
                } catch (e) {
                  try { host.textContent = "could not load " + label; } catch (e2) {}
                }
              };
            })(pageUrl, s.label || s.app_id)
          });
        });
      } catch (e) {}
      return specs;
    }

    state.shell = AppUI.createApp({
      title: "Workspace",
      // Cross-side MOVE: when a sidebar tab is dragged from one side and dropped
      // on the other, persist its new side + re-derive BOTH sidebars from the
      // single-source WS_SIDEBARS list. Impact is sidebar-area only.
      onTabMove: function (id, toSide) {
        var sb = WS_SIDEBARS.filter(function (s) { return s.id === id; })[0];
        if (!sb) return;
        _sbSetSide(id, toSide);
        if (state.shell && state.shell.setSidebars) {
          state.shell.setSidebars({ left: _sidebarTabs("left"), right: _sidebarTabs("right"),
                                    activate: id, activateSide: toSide });
        }
        status(sb.label + " moved to " + toSide + " sidebar");
      },
      // No shim `account:` config — the PAGE renders its own top-right control
      // (syncAccount → a single Connect / "👤 name" button; click opens
      // accountDialog where Disconnect lives). Keeps one consistent flow and
      // avoids the shim's two-button (who + Sign out) layout.
      menu: {
        Account: [
          { id: "connect", label: "Connect…" },
          { id: "disconnect", label: "Disconnect" }
        ],
        Workspace: [
          { id: "refresh", label: "Refresh tree" },
          { id: "clear-mount", label: "Clear mount reference" },
          { id: "new-chat", label: "New chat (clear history)" }
        ],
        View: [
          { id: "toggle-left", label: "Toggle left sidebar" },
          { id: "toggle-right", label: "Toggle right sidebar" },
          { separator: true },
          { id: "sidebar-gallery", label: "Sidebar gallery…" },
          { separator: true },
          { id: "toggle-guest", label: "Guest workspace", checked: function () { return !guestHidden(); } },
          { id: "toggle-common", label: "Common workspace", checked: function () { return !commonHidden(); } },
          { separator: true },
          { id: "toggle-tabs", label: "File tabs", checked: function () { try { return _contentTabs.enabled(); } catch (e) { return true; } } },
          // ONE dot-entry policy for both trees (08_hidden_entries.js): dot files AND dot folders are hidden unless this is on
          { id: "toggle-hidden", label: "Show hidden files", checked: function () { try { return showHiddenFiles(); } catch (e) { return false; } } }
        ],
        Settings: [
          { id: "ai-settings", label: "AI settings…" },
          { id: "accounts", label: "🔑 Accounts…" },
          { id: "previewers", label: "🧩 Previewers…" },
          { id: "data-sources", label: "🗂 Manage added sources…" },
          { id: "set-workspace", label: "🏠 Workspace path…" },
          { id: "settings", label: "⚙ Preferences…" },
          { id: "mcp-servers", label: "MCP servers…" },
          { id: "agent-log", label: "Agent log…" },
          { id: "restart-agent", label: "Restart agent" }
        ],
        Admin: [
          // Whole group hidden unless the signed-in user is an admin (the shim
          // honors a leading {menuWhen} marker). state.admin is set from
          // /v1/vfs/status.admin (backend _is_admin, incl. hard-coded defaults).
          { menuWhen: function () { return !!state.admin; } },
          { id: "admin-agent-log", label: "📜 Agent log…" },
          { id: "admin-restart", label: "↻ Restart agent" },
          { id: "admin-sync", label: "⇅ Sync local ↔ the remote host (both ways)" },
          { id: "admin-am-backup", label: "🗄 Apps-manager backup…" },
          { id: "admin-backup", label: "☁ Back up pod state to the remote host" },
          { id: "admin-restore", label: "⬇ Restore pod state from the remote host" },
          { separator: true },
          { id: "admin-edit-common", label: "✎ Edit Common (admin write)", checked: function () { return !!state.adminEditCommon; } },
          { separator: true },
          { id: "admin-alt-login", label: "🔑 Chat backend sign-in…" },
          { id: "admin-alt-logout", label: "🚪 Chat backend sign-out" }
        ],
        Help: [
          { id: "getting-started", label: "📘 Getting started" }
        ]
      },
      onAction: function (menu, id) {
        if (id === "connect") signInDialog();
        else if (id === "getting-started") {
          // Served from the shared Common scratch over the page's /common route.
          window.open(WS_BASE + "/common/getting-started.htm", "_blank", "noopener");
        }
        else if (id === "disconnect") doDisconnect();
        else if (id === "refresh") { if (state.shell && state.shell.refresh) state.shell.refresh(); }
        else if (id === "clear-mount") { state.mount = null; var el = document.getElementById("ws-mount"); if (el) el.textContent = ""; status("mount cleared"); }
        else if (id === "new-chat") { try { state._wsChatSurface.surface.newChat(); status("new chat"); } catch (e) { status("chat not open"); } }
        else if (id === "toggle-left") { var tL = AppUI.toggleLeftSidebar || (state.shell && state.shell.toggleLeftSidebar); if (tL) tL(); }
        else if (id === "toggle-right") { var tR = AppUI.toggleRightSidebar || (state.shell && state.shell.toggleRightSidebar); if (tR) tR(); }
        else if (id === "sidebar-gallery") {
          // Open the manifest-driven sidebar gallery. The helper lives in
          // AppUIPanelApp (feedback bundle); lazy-load then open. Picking an app
          // ADDS it as a NEW right-sidebar tab (never replaces the current one).
          var _openGal = function () {
            if (!(window.AppUIPanelApp && window.AppUIPanelApp.openGallery)) { status("sidebar gallery unavailable"); return; }
            window.AppUIPanelApp.openGallery({
              hostApp: "knowledge/workspace",
              toggleRightSidebar: AppUI.toggleRightSidebar || (state.shell && state.shell.toggleRightSidebar),
              // Page-LOCAL sidebars (derived from WS_SIDEBARS) so a CLOSED tab can
              // be re-added — each carries embed() + its preferred side (position).
              extraSpecs: _galleryExtraSpecs(),
              // ADD the chosen sidebar to its PREFERRED side (spec.position), as a
              // closable tab. A page-local spec uses its own embed(); a
              // server/registered spec uses the shared embedSidebar.
              // side: the gallery card's Left/Right button; else the spec's preferred side.
              addSidebar: function (spec, cfg, chosen) {
                var side = (chosen === "left" || chosen === "right") ? chosen : ((spec.position === "left") ? "left" : "right");
                var _addId = (spec.app_id === "knowledge/workspace" ? spec.type : "gal-" + spec.type);
                // Re-adding a page-local sidebar clears its persisted CLOSED mark
                // so it survives the next reload.
                try { if (spec.app_id === "knowledge/workspace") _sbSetClosed(spec.type, false); } catch (e) {}
                var adder = (side === "left")
                  ? (state.shell && state.shell.addLeftTab)
                  : (state.shell && state.shell.addRightTab);
                if (!adder) return false;
                var renderFn = (typeof spec.embed === "function")
                  ? function (host) { spec.embed(host); }
                  : function (host) { window.AppUIPanelApp.embedSidebar(spec, host, { hostApp: "knowledge/workspace" }); };
                return adder({
                  id: _addId,
                  label: (spec.icon ? spec.icon + " " : "") + (spec.label || spec.type),
                  closable: true,
                  render: renderFn
                });
              }
            });
          };
          if (window.AppUIPanelApp && window.AppUIPanelApp.openGallery) _openGal();
          else if (window.AppUIAssets && window.AppUIAssets.load) window.AppUIAssets.load("feedback").then(_openGal).catch(function () { status("could not load gallery"); });
          else _openGal();
        }
        else if (id === "ai-settings") { infoDialog(); }
        else if (id === "accounts") {
          if (typeof credentialsDialog === "function") credentialsDialog("accounts");
        }
        else if (id === "data-sources") {
          manageSourcesDialog();
        }
        else if (id === "renderers" || id === "previewers") { renderersDialog(); }
        else if (id === "settings") { renderersDialog("prefs"); }
        else if (id === "mcp-servers") { mcpDialog(); }
        else if (id === "set-workspace") { changeWorkspaceDialog(); }
        else if (id === "toggle-common") {
          var hide = !commonHidden();   // currently shown → hide; hidden → show
          try { if (hide) _ls.set("hideCommon", "1"); else _ls.remove("hideCommon"); } catch (e) {}
          state._wsFeShape = null; if (state._wsHost) { try { renderWorkspace(state._wsHost); } catch (e) {} }
          status(hide ? "Common workspace hidden" : "Common workspace shown");
        }
        else if (id === "toggle-guest") {
          var hideG = !guestHidden();
          try { if (hideG) _ls.set("hideGuest", "1"); else _ls.remove("hideGuest"); } catch (e) {}
          state._wsFeShape = null; if (state._wsHost) { try { renderWorkspace(state._wsHost); } catch (e) {} }
          status(hideG ? "Guest workspace hidden" : "Guest workspace shown");
        }
        else if (id === "toggle-hidden") {
          var hiddenOn = false; try { hiddenOn = setShowHiddenFiles(!showHiddenFiles()); } catch (e) {}
          try { if (state.shell && state.shell.menu && state.shell.menu.rebuild) state.shell.menu.rebuild(); } catch (e) {}
          status(hiddenOn ? "Hidden files shown" : "Hidden files hidden");
        }
        else if (id === "toggle-tabs") {
          var on = false; try { on = _contentTabs.enabled(); } catch (e) { on = true; }
          try { _contentTabs.setEnabled(!on); } catch (e) {}
          try { if (state.shell && state.shell.menu && state.shell.menu.rebuild) state.shell.menu.rebuild(); } catch (e) {}
          status(!on ? "File tabs ON" : "File tabs OFF");
        }
        else if (id === "agent-log") { showAgentLog(); }
        else if (id === "restart-agent") { jpost("/v1/ws/restart", {}).then(function (x) { status(x.ok && x.j && x.j.ok ? "agent restarted" : "restart failed"); }); }
        // ---- Admin menu actions ----
        else if (id === "admin-agent-log") { showAgentLog(); }
        else if (id === "admin-restart") { jpost("/v1/ws/restart", {}).then(function (x) { status(x.ok && x.j && x.j.ok ? "agent restarted" : "restart failed"); }); }
        else if (id === "admin-sync") { syncDialog(); }
        else if (id === "admin-am-backup") { amBackupDialog(); }
        else if (id === "admin-backup") { backupRestoreDialog("backup"); }
        else if (id === "admin-restore") { backupRestoreDialog("restore"); }
        else if (id === "admin-edit-common") {
          state.adminEditCommon = !state.adminEditCommon;
          // Rebuild the workspace tree so Common becomes writable/read-only
          if (state._wsHost) { try { renderWorkspace(state._wsHost); } catch (e) {} }
          status(state.adminEditCommon ? "Common is now writable (admin)" : "Common is read-only again");
        }
        else if (id === "admin-alt-login") { var _a = _altBackend(); if (!_a) status("no alternate chat backend on this host"); else _a.login(function (ok) { status(ok ? "signed in" : "sign-in canceled"); }); }
        else if (id === "admin-alt-logout") { var _a2 = _altBackend(); if (_a2) Promise.resolve(_a2.logout()).then(function () { status("signed out"); }); }
      },
      leftSidebar: { width: 260, tabs: _sidebarTabs("left") },
      rightSidebar: { width: 300, tabs: _sidebarTabs("right") },
      content: { render: renderContent },
      onReady: function () {
        // Show the SSH status dot immediately in the RED (not connected) state —
        // no /v1/whoami probe at startup. Then seed the non-secret profile
        // (host/user for display) and let the user click Connect; a successful
        // /v1/connect flips the dot to green via applyIdentity → pollSsh.
        sshDot("red", "not connected");
        initIdentity();
        _installFeedbackOutsideClose();   // report panel closes on outside click
        _installPreviewContextMenu();     // right-click in preview → import link / selection
        try { _installPreviewImgLightbox(); } catch (e) {}   // click a preview image → enlarged lightbox
        // Keep the dot honest while connected (idle/down transitions). Poll ONLY
        // when a credential exists AND the tab is VISIBLE — a hidden tab doesn't
        // need live status and every poll churns the shared SSH connection
        // (ws/status spins the bridge). On becoming visible again, poll once
        // (debounced) so the dot is fresh immediately. Saves background SSH load
        // and avoids waking the remote agent for a tab nobody's looking at.
        startStatusPolling();
        // Prefill any DOM field from a matching URL param (param name = field
        // id/name/selector). Runs after mount; a bounded observer catches
        // lazily-built fields (dialog/preview toolbars). e.g.
        // ?#ws-opt-hidden=1 or ?template=… once a template field exists.
        try { initUrlParamFields(); } catch (e) {}
      }
    });
  });

