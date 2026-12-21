  // Apply an identity to the page state + UI. NO /v1/whoami: the signed-in
  // identity comes from the /v1/connect response (just connected) or the
  // persisted non-secret profile (host/user) on load. `connected` means a live
  // SSH credential exists in THIS page session (set true by a successful
  // connect, false by logout / fresh load — the pod holds creds in RAM only, so
  // a fresh load legitimately starts "not connected").
  function applyIdentity(d) {
    d = d || {};
    state.user = d.user || null;
    state.host = d.host || state.host || "";
    state.displayName = d.displayName || d.user || "";
    var _wasVfs = state.vfs;
    state.vfs = !!d.connected;
    // Connection state changed → bust the cached /v1/vfs/status so the trees
    // rebuild from fresh selfFs/endpoint (a reconnect can change the self-FS /
    // workspace availability).
    try { if (_wasVfs !== state.vfs && typeof _vfsStatusBust === "function") _vfsStatusBust(); } catch (e) {}
    syncAccount();
    // Re-render the left tabs so the tree/mounts reflect the new state.
    if (state._wsHost) { try { renderWorkspace(state._wsHost); } catch (e) {} }
    if (typeof renderWorkspaceFolder === "function" && _wfHost) { try { renderWorkspaceFolder(_wfHost); } catch (e) {} }
    pollSsh();
    // Identity changed → re-point the file-watch EventBus at the now-known
    // user's per-user channel (files@<user>@<host>). The bus is created once on
    // tree mount (possibly before connect, when user was null); this rebuilds it
    // on the correct channel so live tree-refresh works after signing in.
    try { if (typeof _wsWatchEnsureBus === "function" && _wsWatchBus) _wsWatchEnsureBus(); } catch (e) {}
  }

  // Render the TOP-RIGHT account control ourselves (into the shim's
  // .ai-app-menu-right slot). ONE button: "Connect" when disconnected, "👤 name"
  // when connected. Clicking it opens accountDialog() — the Disconnect action
  // lives INSIDE that dialog (no separate top-level sign-out button). We do NOT
  // pass an `account:` config to the shim, so it renders nothing here.
  function syncAccount() {
    var connected = !!(state.vfs && state.user && state.user !== "guest");
    status(connected ? ("Connected: " + state.user) : "Not connected");
    var menubar = document.getElementById("app-menubar");
    if (!menubar) return;
    var right = menubar.querySelector(".ai-app-menu-right");
    if (!right) {
      right = document.createElement("div");
      right.className = "ai-app-menu-right";
      menubar.appendChild(right);
    }
    var btn = document.getElementById("ws-account-btn");
    if (!btn) {
      btn = document.createElement("button");
      btn.id = "ws-account-btn";
      btn.type = "button";
      btn.className = "ai-account-btn";
      btn.onclick = accountDialog;
      right.appendChild(btn);
    }
    btn.textContent = connected ? ("\uD83D\uDC64 " + (state.displayName || state.user)) : "Connect";
    btn.title = connected ? ("Connected to " + (state.host || "remote") + " as " + state.user + " — click to manage")
                          : "Connect to a remote host";
  }

  // Account dialog: when CONNECTED, show the identity + a Disconnect button;
  // when NOT connected, go straight to the connect dialog. This replaces the
  // separate top-level sign-out button.
  function accountDialog() {
    var connected = !!(state.vfs && state.user && state.user !== "guest");
    if (!connected) { signInDialog(); return; }
    if (!(window.AppUIDialog && AppUIDialog.show)) { signInDialog(); return; }
    var body =
      '<div style="font-size:13px;line-height:1.7">' +
        '<div><b>\uD83D\uDC64 ' + esc(state.displayName || state.user) + '</b></div>' +
        '<div class="ws-hint">Remote host: <code>' + esc(state.host || "—") + '</code></div>' +
        '<div class="ws-hint">Workspace: <code>' + esc(state.workspacePath || "(default)") + '</code></div>' +
      '</div>';
    AppUIDialog.show({
      title: "Account", width: "380px",
      body: body,
      buttons: [
        { text: "Disconnect", action: function () { doDisconnect(); } },
        { text: "Close" }
      ]
    });
  }

  // Seed identity from the persisted NON-SECRET profile on load (host/user for
  // display). The pod holds the SSH credential in RAM for the session (8h TTL),
  // so a fresh PAGE load may still have a live cred server-side. Ask the cheap
  // /v1/vfs/status (no SSH — just reports whether a cred is held) so the status
  // dot + account button reflect the REAL cred state. This fixes the desync
  // where the dot said "no remote cred" yet the Local tree listed fine (because
  // the server still had the credential). Seed display from the profile first so
  // the UI isn't empty while the probe is in flight.
  // Set state.admin from /v1/vfs/status and rebuild the menubar so the Admin
  // group appears/disappears. The server computes admin from its identity
  // (session cookie). On AppForge the cookie may not stick (path scoping), so
  // callers may pass the KNOWN user to probe with ?user= as a fallback — this
  // guarantees the Admin menu reveals for an admin account that just connected.
  function refreshAdmin(user) {
    var path = "/v1/vfs/status" + (user && user !== "guest"
      ? ("?user=" + encodeURIComponent(user)) : "");
    return jget(path).then(function (r) {
      var d = r.j || {};
      var wasAdmin = state.admin;
      // Admin requires BOTH an admin IDENTITY and a LIVE credential. The server
      // reports `admin` from the username alone (so a REMEMBERED admin user
      // probed via ?user= returns admin:true even with NO connection) — gating
      // on has_cred ensures the Admin menu/actions only appear when actually
      // connected to the remote (admin actions operate on the live session).
      state.admin = !!(d.admin && d.has_cred);
      if (state.admin !== wasAdmin && state.shell && state.shell.menu && state.shell.menu.rebuild) {
        try { state.shell.menu.rebuild(); } catch (e) {}
        // The shim preserves the right slot across rebuild, but re-run
        // syncAccount defensively so the account button is always present.
        try { syncAccount(); } catch (e) {}
      }
      return d;
    }).catch(function () { return {}; });
  }

  function initIdentity() {
    var prof = {}; try { prof = JSON.parse(_ls.get("profile") || "{}") || {}; } catch (e) {}
    // Restore the workspace path on refresh — without this, workspaceRoot() fell
    // back to the default /home/<user>/remote-ws, which is the WRONG/old path
    // after the workspace moved to /repo/.../workspace → the tree listed an
    // empty dir ("nothing under workspace" on refresh). The profile carries the
    // backend-resolved workspace from the last connect.
    if (prof.workspace && !state.workspacePath) state.workspacePath = prof.workspace;
    applyIdentity({ user: prof.user || null, host: prof.host || "", displayName: prof.user || "", connected: false });
    // Pass the remembered user so admin resolves even if no session cookie yet.
    refreshAdmin(prof.user || null).then(function (d) {
      if (d && d.has_cred) {
        // AUTHORITATIVE workspace on refresh, in priority order:
        //   1. ?ws= URL param  — most explicit (shareable link)
        //   2. registry `current` — the LAST-USED workspace (server-persisted in
        //      workspace_prefs.json), so a refresh lands back where you were
        //      (e.g. RRP), NOT the connect-time default.
        //   3. d.workspace — the backend DEFAULT (/repo/$USER/remote-ws/workspace),
        //      only when nothing better is known.
        // This replaces the old behavior that always took d.workspace (the
        // default), which is why the chat/tree showed the wrong workspace after a
        // reload while the user was actually in another workspace.
        var _wsParam = "";
        try { _wsParam = new URLSearchParams(window.location.search).get("ws") || ""; } catch (e) { _wsParam = ""; }
        var _persistWs = function (p) {
          if (!p) return;
          state.workspacePath = p;
          try { var _pp = JSON.parse(_ls.get("profile") || "{}") || {}; _pp.workspace = p; _ls.set("profile", JSON.stringify(_pp)); } catch (e) {}
        };
        // Seed with the default immediately (so the first tree build has SOMETHING
        // sane), then upgrade to the URL/registry value once resolved.
        if (d.workspace) _persistWs(d.workspace);
        var _finishWs = function (target) {
          if (!target || target === state.workspacePath) {
            // Already correct → do NOT render here; applyIdentity (below) does the
            // single tree render for this load. (Avoids the multi-refresh churn.)
            return;
          }
          // Make it the active workspace server-side, then adopt + rebuild ONCE.
          jpost("/v1/ws/workspace/set", { path: target }).then(function (sr) {
            var cur = (sr && sr.j && sr.j.current) || target;
            _persistWs(cur);
            try { if (state.selfFs) state.selfFs.workspace_dir = cur; } catch (e) {}
            try { state._wsRegistry = null; state._wsFeShape = null; state._wsfolderShape = null; } catch (e) {}
            try { if (typeof _setUrlParam === "function") _setUrlParam("ws", (typeof _wsParamFor === "function" ? _wsParamFor(cur) : cur)); } catch (e) {}
            try { if (state._wsHost) renderWorkspace(state._wsHost); } catch (e) {}
          }).catch(function () {});
        };
        // A LOCAL ?vfs= / ?path= deep link decides the workspace itself: the source-restore handler switches to the
        // DEEPEST registered workspace that contains the file (…/remote-ws/RRP/x -> RRP, not the C:\Users root that also
        // contains it). Applying ?ws= / the registry `current` here as well raced it - two /v1/ws/workspace/set calls,
        // the last one won, so the same link landed on ws=Users or ws=RRP at random. With a local deep link, only ADOPT
        // the server's current workspace (no set, no URL write) and leave the one switch to the deep-link handler.
        var _localDeepLink = false;
        try {
          var _dl = (typeof _readDeepLink === "function") ? _readDeepLink() : "";
          _localDeepLink = /^vfs:\/\/(?:[A-Za-z]:\/|\/)/.test(String(_dl || ""));
        } catch (e) { _localDeepLink = false; }
        if (_localDeepLink) {
          jget("/v1/ws/workspace/list").then(function (lr) {
            var cur = (lr && lr.j && lr.j.current) || "";
            if (cur && cur !== state.workspacePath) {
              _persistWs(cur);
              try { if (state.selfFs) state.selfFs.workspace_dir = cur; } catch (e) {}
            }
          }).catch(function () {});
        } else if (_wsParam) {
          // ?ws= may be a NAME (v1-style, e.g. ?ws=RRP), an id, or a full path.
          // Resolve it against the registry → the path /v1/ws/workspace/set
          // needs. If the registry isn't loaded yet and the param is a bare name,
          // fetch the registry FIRST so the name resolves (then apply).
          var _resolved = (typeof _resolveWsParam === "function") ? _resolveWsParam(_wsParam) : _wsParam;
          if (_resolved) {
            _finishWs(_resolved);
          } else {
            jget("/v1/ws/workspace/registry").then(function (rr) {
              try { state._wsRegistry = (rr && rr.j && rr.j.workspaces) || state._wsRegistry; } catch (e) {}
              var _r2 = (typeof _resolveWsParam === "function") ? _resolveWsParam(_wsParam) : _wsParam;
              if (_r2) _finishWs(_r2);
              else jget("/v1/ws/workspace/list").then(function (lr) {
                _finishWs((lr && lr.j && lr.j.current) || state.workspacePath);
              }).catch(function () { _finishWs(state.workspacePath); });
            }).catch(function () { _finishWs(state.workspacePath); });
          }
        } else {
          jget("/v1/ws/workspace/list").then(function (lr) {
            var cur = (lr && lr.j && lr.j.current) || "";
            _finishWs(cur || state.workspacePath);
          }).catch(function () { _finishWs(state.workspacePath); });
        }
        applyIdentity({ user: d.user || prof.user || null, host: d.host || prof.host || "",
                        displayName: d.user || prof.user || "", connected: true });
        // STRANDED LEGACY WORKSPACE: the default moved to /repo/.../workspace but
        // the old ~/remote-ws still has files (invisible in the tree). Surface a
        // non-blocking, one-shot offer to REPOINT the workspace at the legacy
        // path (so those files show) — we do NOT auto-move files (destructive;
        // left to an explicit choice). Dismissible + remembered so it nags once.
        try {
          var _lw = d.legacy_workspace;
          var _lwKey = "remote_ws.legacyWsDismissed";
          var _dismissed = false; try { _dismissed = localStorage.getItem(_lwKey) === "1"; } catch (e) {}
          if (_lw && _lw.path && _lw.count && !_dismissed && window.AppUIDialog && AppUIDialog.show) {
            setTimeout(function () {
              try {
                var body = document.createElement("div");
                body.innerHTML = '<div style="font-size:13px;line-height:1.5">' +
                  'Found <b>' + _lw.count + '</b> item(s) in your previous workspace' +
                  '<br><code style="font-size:11px">' + esc(_lw.path) + '</code><br><br>' +
                  'Your workspace now points at the new location, so those files ' +
                  'aren\'t shown. You can switch the workspace back to the old path ' +
                  'to see them, then move what you need.</div>';
                var dlg = AppUIDialog.show({ title: "Previous workspace found", width: "440px",
                  body: body, buttons: [
                    { text: "Use old path", action: function () {
                        try { state.workspacePath = _lw.path;
                          var _p = JSON.parse(_ls.get("profile") || "{}") || {};
                          _p.workspace = _lw.path; _ls.set("profile", JSON.stringify(_p));
                          state._wsFeShape = null; if (state._wsHost) renderWorkspace(state._wsHost);
                          status("workspace switched to " + _lw.path);
                        } catch (e) {}
                      } },
                    { text: "Keep new (don't ask again)", action: function () {
                        try { localStorage.setItem(_lwKey, "1"); } catch (e) {} } }
                  ] });
              } catch (e) {}
            }, 1200);  // after the tree settles
          }
        } catch (e) {}
        // (The workspace tree render is owned by applyIdentity above, and by
        // _finishWs when it actually changes the workspace — no extra render here;
        // the former standalone renderWorkspace made the tree refresh 2–3× on load.)
        // Server confirmed a live cred → re-probe admin with the authoritative
        // server user (covers the case where the profile user was stale).
        if (d.user && d.user !== (prof.user || null)) refreshAdmin(d.user);
      }
      // Identity has now SETTLED (connected iff has_cred) → the connection scope
      // is final, so restore the last-visited path for THIS scope (or show the
      // Getting-started doc on a first-ever visit). One-shot (guarded).
      //
      // SINGLE-BUILD GATE: hoist selfFs out of the Workspace build's own
      // /v1/vfs/status fetch (so the shape's selfFs/root segments are FINAL before
      // the first build), open the gate, and do the ONE real Workspace render
      // here. This collapses the former 2–4 cold-load rebuilds into a single
      // build, giving the deep-link reveal a stable tree to target.
      try {
        if (d && d.self_fs && state.selfFs === undefined) state.selfFs = d.self_fs;
        if (d && d.self_endpoint && !state.selfEndpoint) {
          state.selfEndpoint = String(d.self_endpoint);
          state.selfHost = String(d.self_endpoint).replace(/^[a-z]+:\/\//i, "").split("/")[0].toLowerCase();
        }
        // If selfFs is STILL unknown (status didn't carry it), leave it undefined
        // — the build's own _buildWhenReady fetch fills it; the gate below still
        // opens so we build once with whatever is known (worst case one extra
        // rebuild, not the old cascade).
        state._wsInputsReady = true;
        if (state._wsHost && typeof renderWorkspace === "function") { try { renderWorkspace(state._wsHost); } catch (e) {} }
      } catch (e) {}
      try { _restoreVisitedOrIntro(); } catch (e) {}
    });
  }

  // Disconnect: clear the server-side session/cred, then drop client identity.
  function doDisconnect() {
    jpost("/v1/logout").catch(function () {}).then(function () {
      // The user EXPLICITLY logged out — this is authoritative. Mark it so the
      // has_cred self-heal (pollSsh / sshStatusDialog) does NOT auto-reconnect
      // even if the server briefly still reports a lingering credential (a
      // stale-cred race was leaving the UI showing "connected" after logout).
      state._explicitLogout = Date.now();
      applyIdentity({ user: null, host: state.host, connected: false });
    });
  }


