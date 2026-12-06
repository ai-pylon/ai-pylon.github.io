  // ===== WORKSPACE SWITCHER =================================================
  // Change the active workspace folder + pick from remembered (recent) ones.
  // The server persists current + recent (workspace_prefs.json); on switch we
  // re-fetch /v1/vfs/status (updates state.selfFs.workspace_dir) and rebuild the
  // Workspace tree so it points at the new folder.
  function _afterWorkspaceSwitch(newPath) {
    _idxStatusCache = {};                 // badges are per-folder; drop cache
    // KEEP state.workspacePath in sync with the active workspace. It's the value
    // the chat SENDS + the "Current context" dialog shows; it was set once at
    // connect to the backend default and otherwise drifted after a switch/deep-
    // link (the reported "chat says /repo/.../remote-ws/workspace while I'm in
    // RRP" bug). The switch target IS the new authoritative workspace.
    try { if (newPath) state.workspacePath = newPath; } catch (e) {}
    // Reflect the active workspace in the URL (?ws=) so it's shareable + a reload
    // restores it. This is a COLD path (explicit switch / deep-link / connect-
    // restore only) — NOT the hot explorer-observer path that caused the known
    // replaceState storm — so a single _setUrlParam here is safe.
    try { if (newPath && typeof _setUrlParam === "function") _setUrlParam("ws", (typeof _wsParamFor === "function" ? _wsParamFor(newPath) : newPath)); } catch (e) {}
    jget("/v1/vfs/status").then(function (r) {
      var d = (r && r.j) || {};
      try { if (typeof _vfsStatusBust === "function") _vfsStatusBust(); } catch (e) {}
      if (d.self_fs) {
        state.selfFs = d.self_fs;
        // The self-FS workspace_dir is the writable active workspace — adopt it
        // as the canonical workspacePath too (matches workspaceRoot()).
        try { if (d.self_fs.workspace_dir) state.workspacePath = d.self_fs.workspace_dir; } catch (e) {}
      }
      state._wfShape = null; state._wfCwd = "";
      try { if (_wfHost) renderWorkspaceFolder(_wfHost); } catch (e) {}
      try { if (state._wsHost) renderWorkspace(state._wsHost); } catch (e) {}
      status("workspace → " + newPath);
    }).catch(function () { status("switched, but status refresh failed — reload"); });
  }
  function workspaceSwitcherDialog() {
    if (!(window.AppUIDialog)) { status("dialog unavailable"); return; }
    _dlgOpen({
      title: "🗂 Workspace folder", width: 560,
      render: function (body, dlg) {
        body.innerHTML =
          '<div class="ws-hint" style="margin-bottom:6px">Switch the active workspace folder. ' +
          'Recently used folders are remembered.</div>' +
          '<div id="wsw-list" style="max-height:260px;overflow:auto;margin-bottom:10px">loading…</div>' +
          '<label class="ai-dialog-field"><span class="ai-dialog-label">Use a different folder</span>' +
          '<div style="display:flex;gap:6px">' +
          '<input id="wsw-path" class="ai-input" placeholder="C:\\Users\\you\\path\\to\\workspace" style="flex:1">' +
          '<button id="wsw-go" class="ai-btn ai-btn-primary">Switch</button></div></label>' +
          '<div id="wsw-stat" class="ws-hint" style="margin-top:6px"></div>';
        var listEl = body.querySelector("#wsw-list"), pathEl = body.querySelector("#wsw-path"),
            goBtn = body.querySelector("#wsw-go"), statEl = body.querySelector("#wsw-stat");
        function _switch(p) {
          if (!p) return;
          statEl.style.color = ""; statEl.textContent = "switching…";
          jpost("/v1/ws/workspace/set", { path: p }).then(function (r) {
            var j = r.j || {};
            if (!j.ok) { statEl.style.color = "var(--color-danger,#ed4245)"; statEl.textContent = j.error || "failed"; return; }
            try { dlg.close(); } catch (e) {}
            _afterWorkspaceSwitch(j.current);
          }).catch(function (e) { statEl.style.color = "var(--color-danger,#ed4245)"; statEl.textContent = "error: " + (e && e.message); });
        }
        function _paint() {
          jget("/v1/ws/workspace/list").then(function (r) {
            var j = r.j || {}; var opts = j.options || [];
            if (!opts.length) { listEl.innerHTML = '<div class="ws-hint">none</div>'; return; }
            listEl.innerHTML = opts.map(function (o) {
              var badge = o.current ? '<span style="color:var(--color-success,#43b581);font-weight:600">✓ current</span>'
                : (o.exists ? '' : '<span style="color:var(--text-dim,#6b7280)">(missing)</span>');
              return '<div class="wsw-opt" data-p="' + esc(o.path) + '" ' +
                'style="display:flex;justify-content:space-between;align-items:center;gap:8px;' +
                'padding:8px 10px;border:1px solid var(--border,#3f4147);border-radius:6px;margin-bottom:5px;' +
                (o.current ? 'background:var(--accent-bg,rgba(79,195,247,.12));' : 'cursor:pointer') + '">' +
                '<span style="font-size:12px;word-break:break-all">🗂 ' + esc(o.path) + "</span>" +
                '<span style="font-size:11px;white-space:nowrap">' + badge + "</span></div>";
            }).join("");
            [].forEach.call(listEl.querySelectorAll(".wsw-opt"), function (el) {
              var p = el.getAttribute("data-p");
              el.onclick = function () { _switch(p); };
            });
            if (j.metaHome) {
              var mh = document.createElement("div");
              mh.className = "ws-hint";
              mh.style.cssText = "font-size:10px;color:var(--text-dim,#6b7280);margin-top:6px";
              mh.textContent = "Saved-workspaces list + metadata: " + j.metaHome;
              listEl.appendChild(mh);
            }
          }).catch(function () { listEl.innerHTML = '<div class="ws-hint">could not load</div>'; });
        }
        goBtn.onclick = function () { _switch((pathEl.value || "").trim()); };
        pathEl.addEventListener("keydown", function (e) { if (e.key === "Enter") _switch((pathEl.value || "").trim()); });
        _paint();
      },
      actions: [{ label: "Close" }]
    });
  }

  // Post-connect REMOTE workspace picker: after "Connect & pick workspace",
  // fetch the remote host's saved workspaces (its ~/.pylon-ws metadata) and let
  // the user choose one (or keep the default). Picking sets the remote workspace
  // + rebuilds the Workspace tree.
  function remoteWorkspacePicker(user) {
    if (!(window.AppUIDialog)) return;
    _dlgOpen({
      title: "🗂 Choose remote workspace", width: 560,
      render: function (body, dlg) {
        body.innerHTML =
          '<div class="ws-hint" style="margin-bottom:6px">Connected. Choose a workspace on the remote host ' +
          '(saved workspaces come from the remote\'s ~/.pylon-ws), or keep the default.</div>' +
          '<div id="rwp-list" style="max-height:280px;overflow:auto">loading…</div>' +
          '<div id="rwp-stat" class="ws-hint" style="margin-top:6px"></div>';
        var listEl = body.querySelector("#rwp-list"), statEl = body.querySelector("#rwp-stat");
        function _pick(p) {
          statEl.textContent = "setting workspace…";
          jpost("/v1/ws/set-workspace", { path: p }).then(function () {
            try { dlg.close(); } catch (e) {}
            state.workspacePath = p;
            state._wfShape = null; state._wfCwd = "";
            try { window.dispatchEvent(new CustomEvent("workspace-changed", { detail: { path: p } })); } catch (e) {}
            try { if (state._wsHost) renderWorkspace(state._wsHost); } catch (e) {}
            try { if (_wfHost) renderWorkspaceFolder(_wfHost); } catch (e) {}
            status("remote workspace → " + p);
          }).catch(function (e) { statEl.textContent = "failed: " + (e && e.message); });
        }
        jget("/v1/ws/workspace/remote-list").then(function (r) {
          var j = r.j || {};
          if (!j.ok) { listEl.innerHTML = '<div class="ws-hint">' + esc(j.error || "could not list remote workspaces") + "</div>"; return; }
          var opts = j.options || [];
          if (!opts.length) { listEl.innerHTML = '<div class="ws-hint">no saved workspaces — default: ' + esc(j.default || "") + "</div>"; return; }
          listEl.innerHTML = opts.map(function (o) {
            var badge = o.current ? '<span style="color:var(--color-success,#43b581);font-weight:600">✓ current</span>'
              : ((o.path === j.default) ? '<span style="color:var(--text-dim,#6b7280)">default</span>' : '');
            return '<div class="rwp-opt" data-p="' + esc(o.path) + '" ' +
              'style="display:flex;justify-content:space-between;align-items:center;gap:8px;' +
              'padding:8px 10px;border:1px solid var(--border,#3f4147);border-radius:6px;margin-bottom:5px;cursor:pointer">' +
              '<span style="font-size:12px;word-break:break-all">🗂 ' + esc(o.path) + "</span>" +
              '<span style="font-size:11px;white-space:nowrap">' + badge + "</span></div>";
          }).join("");
          if (j.metaHome) {
            var mh = document.createElement("div");
            mh.className = "ws-hint"; mh.style.cssText = "font-size:10px;color:var(--text-dim,#6b7280);margin-top:6px";
            mh.textContent = "Remote metadata: " + j.metaHome;
            listEl.appendChild(mh);
          }
          [].forEach.call(listEl.querySelectorAll(".rwp-opt"), function (el) {
            el.onclick = function () { _pick(el.getAttribute("data-p")); };
          });
        }).catch(function () { listEl.innerHTML = '<div class="ws-hint">could not load remote workspaces</div>'; });
      },
      actions: [{ label: "Keep default / Close" }]
    });
  }
  function _fileIconSafe(name) { try { return (typeof _fileIcon === "function") ? _fileIcon(name) : "📄"; } catch (e) { return "📄"; } }

  // HISTORY tab — the recent-opened trail (from _history). Rows click to reopen;
  // ✕ removes one; a Clear control empties it. Host badge like favorites.
