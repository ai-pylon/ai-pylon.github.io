  function mountDialog(presetTarget) {
    if (!(window.AppUIDialog && (AppUIDialog.show || AppUIDialog.open))) { status("dialog unavailable"); return; }
    var _connHost = (state.host || "");
    var _isConnected = _workspaceReady() && !!state.vfs;
    var _defDest = "";
    try { _defDest = String(state._wfCwd || state._cwd || "").replace(/^__root\d+\//, "").replace(/^\/+|\/+$/g, ""); } catch (e) {}
    // Dialog STATE (filled by the sub-dialogs). Kept outside render so the
    // sub-dialog callbacks can update the summary rows.
    var _mnt = { host: _connHost || "", target: (presetTarget || ""), lastProbe: null };

    function _sameHost() {
      return _isConnected && _mnt.host && _connHost && _mnt.host.toLowerCase() === _connHost.toLowerCase();
    }

    _dlgOpen({
      title: "Mount an SSH host / folder", width: 480,
      render: function (body, dlg) {
        // SIMPLE summary dialog: two "Select…" rows (host + path) that open their
        // OWN sub-dialogs, a workspace-destination picker, and a routing hint.
        body.innerHTML =
          '<p class="ai-dialog-hint" style="font-size:11px;margin-bottom:10px">Mount an SSH location into the Browse tree. Choose a <b>host</b> and a <b>folder</b> below; on the connected host a folder is mounted as a 🔗 link (a workspace is adopted as a nested root). A different host connects first.</p>' +
          '<div class="ai-dialog-field"><span class="ai-dialog-label">SSH host (account)</span>' +
            '<div style="display:flex;gap:6px;align-items:center">' +
              '<div id="mnt-host-disp" style="flex:1;font-size:12px;padding:6px 8px;border:1px solid var(--border,#3f4147);border-radius:5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"></div>' +
              '<button type="button" id="mnt-host-sel" class="ai-btn" style="white-space:nowrap">Select / add…</button>' +
            '</div></div>' +
          '<div id="mnt-hosthint" class="ws-hint" style="font-size:11px;min-height:1.1em;margin:2px 0 8px"></div>' +
          '<div class="ai-dialog-field" style="margin-top:4px"><span class="ai-dialog-label">Folder (absolute remote path)</span>' +
            '<div style="display:flex;gap:6px;align-items:center">' +
              '<div id="mnt-target-disp" style="flex:1;font-size:12px;padding:6px 8px;border:1px solid var(--border,#3f4147);border-radius:5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"></div>' +
              '<button type="button" id="mnt-target-sel" class="ai-btn" style="white-space:nowrap">Select…</button>' +
            '</div></div>' +
          '<div id="mnt-probe" class="ws-hint" style="font-size:11px;min-height:1.2em;margin:2px 0 8px"></div>' +
          '<label style="display:flex;gap:8px;align-items:center;font-size:12px;margin-bottom:10px;padding:6px 8px;border:1px solid var(--border,#3f4147);border-radius:6px" id="mnt-adopt-wrap">' +
            '<input type="checkbox" id="mnt-adopt"> <span>Adopt as a <b>nested workspace</b> (its own root)<span class="ws-hint" style="font-size:11px"> — auto-checked when a workspace is detected</span></span>' +
          '</label>' +
          '<label class="ai-dialog-field"><span class="ai-dialog-label">Name</span>' +
            '<input id="mnt-name" class="ai-input" type="text" placeholder="(defaults to the folder name)" style="width:100%"></label>' +
          '<div id="mnt-dest-wrap"><label class="ai-dialog-label">Target workspace / folder (where the mount lands)</label><div id="mnt-dest"></div></div>';
        var hostDisp = body.querySelector("#mnt-host-disp");
        var hostHintEl = body.querySelector("#mnt-hosthint");
        var targetDisp = body.querySelector("#mnt-target-disp");
        var probeEl = body.querySelector("#mnt-probe");
        var adoptEl = body.querySelector("#mnt-adopt");
        var nameEl = body.querySelector("#mnt-name");
        var destWrap = body.querySelector("#mnt-dest-wrap");
        // The MISSING piece restored: a target-WORKSPACE + folder picker (where
        // the 🔗 mount is placed). _folderPicker includes a workspace selector.
        var _destPick = null;
        try { if (typeof _folderPicker === "function") { _destPick = _folderPicker(body.querySelector("#mnt-dest"), _defDest); } } catch (e) {}

        function _renderHost() {
          hostDisp.textContent = _mnt.host || "(none — Select / add a host)";
          hostDisp.style.color = _mnt.host ? "" : "var(--text-muted,#9aa0a6)";
        }
        function _renderTarget() {
          targetDisp.textContent = _mnt.target || "(none — Select a folder)";
          targetDisp.style.color = _mnt.target ? "" : "var(--text-muted,#9aa0a6)";
        }
        function _syncHostHint() {
          var h = _mnt.host;
          if (!h) { hostHintEl.textContent = ""; return; }
          if (_sameHost()) {
            hostHintEl.style.color = "var(--text-muted,#9aa0a6)";
            hostHintEl.innerHTML = "✓ connected — the folder will be probed + mounted here.";
            probeEl.style.display = ""; adoptEl.closest("#mnt-adopt-wrap").style.display = ""; destWrap.style.display = adoptEl.checked ? "none" : "";
          } else {
            hostHintEl.style.color = "var(--color-warning,#e0a500)";
            hostHintEl.innerHTML = "↪ a different host — Mount will CONNECT to it (its FS becomes the workspace; a workspace path is auto-detected).";
            probeEl.style.display = "none"; adoptEl.closest("#mnt-adopt-wrap").style.display = "none"; destWrap.style.display = "none";
          }
        }
        function _probe() {
          if (!_sameHost()) { probeEl.textContent = ""; _mnt.lastProbe = null; return; }
          var t = (_mnt.target || "").trim();
          _mnt.lastProbe = null;
          if (!t) { probeEl.textContent = ""; return; }
          probeEl.style.color = ""; probeEl.textContent = "detecting…";
          jpost("/v1/ws/mount/probe", { target: t }).then(function (r) {
            var j = r.j || {};
            if (!j.ok) { probeEl.style.color = "var(--color-warning,#e0a500)"; probeEl.textContent = j.error || "could not probe"; return; }
            _mnt.lastProbe = j;
            if (!nameEl.value && j.name) nameEl.placeholder = j.name;
            if (j.type === "workspace") {
              probeEl.style.color = "var(--color-success,#43b581)";
              probeEl.innerHTML = "🗂 Detected a <b>workspace</b> — will be adopted as a nested workspace.";
              adoptEl.checked = true;
            } else if (j.type === "dir") {
              probeEl.style.color = "var(--text-muted,#9aa0a6)";
              probeEl.innerHTML = "📁 A plain <b>folder</b> — will be mounted as a 🔗 link.";
              adoptEl.checked = false;
            } else if (j.type === "file") {
              probeEl.style.color = "var(--text-muted,#9aa0a6)";
              probeEl.innerHTML = "📄 A <b>file</b> — will be mounted as a 🔗 link.";
              adoptEl.checked = false;
            } else {
              probeEl.style.color = "var(--color-danger,#ed4245)";
              probeEl.textContent = "⚠ Folder does not exist on the remote.";
              adoptEl.checked = false;
            }
            destWrap.style.display = (_sameHost() && !adoptEl.checked) ? "" : "none";
          }).catch(function () { probeEl.style.color = "var(--color-danger,#ed4245)"; probeEl.textContent = "probe failed"; });
        }
        adoptEl.onchange = function () { destWrap.style.display = (_sameHost() && !adoptEl.checked) ? "" : "none"; };

        // SUB-DIALOG: choose/add an SSH host. Opens _sshHostPicker; on pick the
        // summary + hint refresh (+ re-probe if the folder is already chosen).
        body.querySelector("#mnt-host-sel").onclick = function () {
          _sshHostPicker(_mnt.host, function (h) {
            if (!h) return;
            _mnt.host = h; _renderHost(); _syncHostHint();
            if (_mnt.target) _probe();
          });
        };
        // SUB-DIALOG: browse the chosen host's folders in its own tree dialog.
        body.querySelector("#mnt-target-sel").onclick = function () {
          if (!_mnt.host) { if (window.AppUI && AppUI.toast) AppUI.toast("Choose an SSH host first.", "warn"); else status("choose an SSH host first"); return; }
          if (_sameHost()) {
            // Connected host: browse via the live workspace VFS session (fast).
            _remotePathPickerDialog(_mnt.host, _mnt.target, function (p) {
              if (p == null) return;
              _mnt.target = String(p).trim(); _renderTarget(); _probe();
            });
          } else {
            // Any OTHER saved host: browse over the connection app's SFTP (it
            // connects on demand), so folders are pickable before the workspace
            // is switched to that host — no more "type a path" fallback.
            _connPathPickerDialog(_mnt.host, _mnt.target || "/", function (p) {
              if (p == null) return;
              _mnt.target = String(p).trim(); _renderTarget(); _probe();
            });
          }
        };

        _renderHost(); _renderTarget(); _syncHostHint();
        if ((_mnt.target || "").trim()) _probe();

        dlg._commit = function () {
          var host = (_mnt.host || "").trim();
          var target = (_mnt.target || "").trim();
          if (!host) { dlg.error ? dlg.error("choose an SSH host") : status("choose an SSH host"); return false; }
          if (!target) { dlg.error ? dlg.error("choose a folder") : status("choose a folder"); return false; }
          if (!_sameHost()) {
            // Different host (or not connected) → connect with the folder as the
            // workspace path (connect detects/adopts a workspace at that path).
            try { dlg.close(); } catch (e) {}
            try {
              if (typeof signInDialog === "function") {
                signInDialog({ host: host, workspace: target });
                status("connect to " + host + " — its filesystem becomes the workspace");
              } else { status("connect dialog unavailable"); }
            } catch (e) { status("connect failed: " + (e && e.message)); }
            return false;
          }
          var name = (nameEl.value || "").trim() || (_mnt.lastProbe && _mnt.lastProbe.name) || "";
          if (adoptEl.checked) {
            var _activeWsId = "";
            try { (state._wsRegistry || []).forEach(function (w) { if (w && w.current) _activeWsId = w.id; }); } catch (e) {}
            jpost("/v1/ws/workspace/add", { path: target, name: name || undefined,
                                            parent: _activeWsId || undefined }).then(function (r) {
              var j = r.j || {};
              if (j.ok) {
                status("adopted workspace: " + (name || target));
                state._wsRegistry = null;
                _refreshTreesAfterMount();   // TODO #2: refresh BOTH trees now (no reload)
                try { dlg.close(); } catch (e) {}
              } else { dlg.error ? dlg.error(j.error || "adopt failed") : status(j.error || "adopt failed"); }
            }).catch(function (e) { dlg.error ? dlg.error(e.message || "adopt failed") : status("adopt failed"); });
          } else {
            var dest = _destPick ? _destPick.get() : _defDest;
            jpost("/v1/ws/add-source", { kind: "path", origin: target, dest_folder: dest,
                                         name: name || undefined }).then(function (r) {
              var j = r.j || {};
              if (j.ok) {
                status("mounted link: " + ((j.source && j.source.local_path) || name || target));
                _refreshTreesAfterMount();   // TODO #2: refresh BOTH trees now (no reload)
                try { dlg.close(); } catch (e) {}
              } else { dlg.error ? dlg.error(j.error || "mount failed") : status(j.error || "mount failed"); }
            }).catch(function (e) { dlg.error ? dlg.error(e.message || "mount failed") : status("mount failed"); });
          }
          return false;
        };
      },
      actions: [
        { label: "Mount", primary: true, keepOpen: true, onClick: function (dlg) { return dlg._commit ? dlg._commit() : true; } },
        { label: "Cancel" }
      ]
    });
  }

  // SUB-DIALOG: pick a saved SSH host or ADD/configure a new one. ``current`` is
  // the currently-chosen host (pre-selected). ``cb(host)`` receives the chosen
  // host string (or is not called on cancel). "Add / configure a new host…"
  // routes to the full connect dialog (signInDialog) so a brand-new host gets
  // real credential configuration; its saved profile then appears here next time.
