  // ===== Code & Trackers dialog (LAZY) ===================================
  // WORKSPACE_IMPROVEMENTS_NEXT2 #7: the ~177-line "Code & Trackers" dialog body
  // (service/path form + FPT keyword-search panel + fetch/save/toggle + the FPT
  // formatted-view hook) moved to code-services-src/00_factory.js and loads ON
  // FIRST USE via AppUILazyFeature — it only runs when the user opens this dialog,
  // so it no longer parses at page load. This thin opener stays eager (the sources
  // menu + source-pickers inject codeServicePicker by reference). The SYNC-RETURN
  // program picker (_createFptProgramPicker, src/42_source_fpt_program_picker.js)
  // stays EAGER and is injected into the factory. Bump code-services.js?v=N when
  // the output changes.
  var _codeServicesFeature;
  function _codeServicesFeat() {
    if (!_codeServicesFeature) _codeServicesFeature = AppUILazyFeature.create({
      src: "code-services.js?v=1",
      initialize: function (module) {
        return module.createCodeServices({
          esc: esc, status: status, jget: jget, state: state,
          _dlgOpen: _dlgOpen, _workspaceReady: _workspaceReady,
          _codeIds: _codeIds, _codeSvc: _codeSvc,
          _createFptProgramPicker: _createFptProgramPicker, _mkMatcher: _mkMatcher,
          _fptItemUrl: (typeof _fptItemUrl === "function" ? _fptItemUrl : function () { return null; }),
          _saveToWorkspace: (typeof _saveToWorkspace === "function" ? _saveToWorkspace : function () {}),
          _suggestName: (typeof _suggestName === "function" ? _suggestName : function (a, b) { return String(b || "item") + ".json"; }),
          _fptView: _fptView
        });
      }
    });
    return _codeServicesFeature;
  }

  // Thin eager opener: resolve the lazy feature → call its open(preselect). The
  // dialog is async-opened (load then render); every caller fires it from a menu
  // click so async is fine.
  function codeServicePicker(preselect) {
    _codeServicesFeat().load()
      .then(function (f) { f.open(preselect); })
      .catch(function (e) { status("Code & Trackers failed to load: " + (e && e.message)); });
  }

  // Service picker: each service shows its live enrollment status (probed via
  // /v1/ws/svc/probe) and offers either "Sign in" (not enrolled) or its fetch
  // action (enrolled → reuse the session headlessly, no 2FA).
  function ssoServicePicker() {
    if (!_workspaceReady()) { status("workspace not available"); return; }
    if (!(window.AppUIDialog)) { status("dialog unavailable"); return; }
    _dlgOpen({
      title: "Services", width: 460,
      render: function (body, dlg) {
        var connected = _workspaceReady();
        body.innerHTML = '<div class="ws-hint" style="margin-bottom:8px">Pick a service. <b>⚡ Local Edge</b> borrows your already-signed-in Edge session (no remote login). <b>Open ▸</b> uses the remote profile (silent re-auth, or the live viewer for first-time 2FA).' +
          (connected ? '' : '<br><span style="color:var(--color-danger,#ed4245)">Not connected to the remote — Connect / sign in to the workspace to enable ⚡ Local Edge (it saves the session on the remote).</span>') + '</div>' +
          _ssoIds().map(function (id) {
            var s = _ssoSvc(id) || {};
            var edgeDisabled = s.cookieMode && !connected;
            return '<div class="ws-svc-row" data-id="' + esc(id) + '" style="display:flex;align-items:center;gap:8px;padding:9px 10px;border:1px solid var(--border,#3f4147);border-radius:6px;margin-bottom:6px">' +
              '<span style="flex:1">' + esc(s.label) + '</span>' +
              '<span class="ws-svc-stat" style="font-size:11px;color:var(--text-muted,#888)"></span>' +
              (s.cookieMode ? '<button class="ws-svc-edge ai-btn" style="font-size:12px;padding:3px 9px' + (edgeDisabled ? ';opacity:.5' : '') + '"' +
                (edgeDisabled ? ' disabled title="Connect to the remote first — this saves your local Edge session on the remote"' : ' title="Borrow your local Edge session — no remote login"') +
                '>⚡ Local Edge</button>' : '') +
              (s.action ? '<button class="ws-svc-query ai-btn" style="font-size:12px;padding:3px 10px" title="Query this service headlessly using your enrolled session (' + esc(s.action.label) + ')">Query ▸</button>' : '') +
              '<button class="ws-svc-act ai-btn" style="font-size:12px;padding:3px 10px" title="Sign in / enroll this service (live viewer for first-time 2FA)">Open ▸</button>' +
              '</div>';
          }).join("");
        // NO probe on open — render instantly. Auth happens ON CLICK: either
        // ⚡ Local Edge (capture the local Edge session + import to remote) or
        // Open ▸ (silent remote headless re-auth → service, else the live viewer).
        [].forEach.call(body.querySelectorAll(".ws-svc-row"), function (row) {
          var id = row.getAttribute("data-id");
          var svc = _ssoSvc(id) || {};
          var statEl = row.querySelector(".ws-svc-stat");
          var btn = row.querySelector(".ws-svc-act");
          var edgeBtn = row.querySelector(".ws-svc-edge");
          if (edgeBtn) edgeBtn.onclick = function () {
            statEl.style.color = "var(--accent,#7aa2f7)"; statEl.textContent = "borrowing local Edge…";
            edgeBtn.disabled = true; btn.disabled = true;
            function fail(msg) { edgeBtn.disabled = false; btn.disabled = false; statEl.style.color = "var(--color-danger,#ed4245)"; statEl.textContent = String(msg).slice(0, 90); }
            // Step 1: capture DIRECTLY from the local cookie daemon (browser →
            // 127.0.0.1:8771, no pod/SSH). Step 2: POST the cookies to the remote
            // via /v1/ws/svc/import (the only step that needs the connection).
            var EDGE_DAEMON = (window.EDGE_COOKIE_DAEMON || "http://127.0.0.1:8771");
            fetch(EDGE_DAEMON + "/cookie?svc=" + encodeURIComponent(id), { method: "GET" })
              .then(function (r) { return r.json(); })
              .then(function (cap) {
                if (!(cap && cap.ok)) {
                  throw new Error((cap && cap.error) || "capture failed — is the Edge cookie daemon running? (py -3 edge_capture.py)");
                }
                var cks = cap.cookies;
                var n = Array.isArray(cks) ? cks.length : (cks ? Object.keys(cks).length : 0);
                var store = cap.storage || null;
                var hasStore = !!(store && (store.local && Object.keys(store.local).length));
                if (!n && !hasStore) {
                  // Landed authenticated but captured neither cookies nor a
                  // storage token — the session couldn't be extracted. Guide to
                  // the live viewer (Open ▸), which always works.
                  throw new Error("Couldn't capture a session for " + svc.label +
                    " from local Edge (no cookies or storage). Use Open ▸ to sign in on the remote.");
                }
                statEl.textContent = "saving session to remote…";
                return jpost("/v1/ws/svc/import", { svc: id, cookies: cks, storage: store });
              })
              .then(function (r) {
                var j = r.j || {};
                edgeBtn.disabled = false; btn.disabled = false;
                if (j.ok) {
                  statEl.style.color = "var(--color-success,#43b581)";
                  statEl.textContent = "✓ imported " + (j.count || "") + " cookies";
                  setTimeout(function () { dlg.close(); ssoServiceAction(id); }, 700);
                } else {
                  fail(j.error || ("import failed (HTTP " + r.status + ")"));
                }
              })
              .catch(function (e) {
                // The daemon call itself failed (not running / CORS / offline).
                fail(e.message || "local Edge daemon unreachable — start it: py -3 apps\\documents\\remote_ws\\edge_capture.py");
              });
          };
          btn.onclick = function () {
            statEl.style.color = "var(--accent,#7aa2f7)"; statEl.textContent = "signing in…";
            btn.disabled = true;
            jpost("/v1/ws/svc/headless-login", { svc: id }).then(function (r) {
              var j = r.j || {};
              btn.disabled = false;
              if (j.ok && j.authed) { dlg.close(); ssoServiceAction(id); }
              else { statEl.textContent = ""; dlg.close(); ssoLoginDialog(id); }
            }).catch(function () { btn.disabled = false; statEl.textContent = ""; dlg.close(); ssoLoginDialog(id); });
          };
          // Query ▸ — go straight to the headless fetch dialog. It reuses the
          // enrolled profile on the remote; if the session is gone the fetch
          // returns need_reauth and the dialog offers 🔐 Sign in.
          var queryBtn = row.querySelector(".ws-svc-query");
          if (queryBtn) queryBtn.onclick = function () { dlg.close(); ssoServiceAction(id); };
        });
      },
      actions: [{ label: "Close" }]
    });
  }

  // Save fetched content into the workspace via a PROPER dialog (filename +
  // destination folder). The destination defaults to the folder HIGHLIGHTED in
  // the Workspace tree (_wfCwd) — or state._cwd (Browse) — else the root. (The
  // old window.prompt saved to root and looked like a broken "not responding".)
  // A text filter that accepts REGEX syntax: if ``q`` compiles as a regular
  // expression it is used (case-insensitive); otherwise (empty, or an invalid
  // pattern mid-typing like "foo(") it falls back to a plain case-insensitive
  // substring match. Returns a predicate test(str)->bool. Shared by the folder
  // picker + the FPT program filter so "type to filter" supports e.g.
  // ^MR | SP\d+$ | foo.*bar  as well as plain text.
  function _mkMatcher(q) {
    return AppUITextUtils.makeMatcher(q, {stringify: String});
  }

  // Reusable workspace FOLDER PICKER: renders a filter text input + an
  // always-visible folder tree (indented, click to pick) + a "Selected:" line
  // into ``host``. Typing filters the tree and lets you type a NEW path. Returns
  // { get() } → the chosen workspace-relative folder ("" = root). Shared by
  // Save-to-workspace AND the Add-linked-repo (target folder) dialog.
  //
  // This is now a thin ADAPTER over the reusable AppUIWorkspaceFolderPicker
  // component (pylon/appui/src/components/workspace-folder-picker.js) — it
  // injects THIS page's data (the workspace registry) + API call
  // (/v1/vfs/list-tree, flattened) into the generic, page-agnostic component.
  // When the component bundle isn't loaded it falls back to the original
  // page-local implementation (_folderPickerLocal) so the picker always works.
  // The returned API ({ get, workspacePath }) is identical for both paths, so
  // every caller (save-to-workspace, add-linked-repo, gerrit, link-endpoint) is
  // unchanged.
  // ---- VFS-BASED folder picker (for CREATING a new workspace) --------------
  // A SELF-CONTAINED folder chooser over the real VFS filesystem (no shared
  // workspace-picker chrome, so one clean set of controls). Features:
  //   • ROOT selector — "This computer" (self-FS: drives C:/D:/…) AND, when
  //     connected, the REMOTE host (ssh://host). Each maps to a vfs:// prefix.
  //   • FULL-PATH field — always shows the complete ABSOLUTE path (incl. the
  //     C:/ drive); type/paste to jump, or it reflects the tree click.
  //   • LAZY TREE — every row carries its full absolute path; expand to list
  //     children via /v1/vfs/list. Clicking a row selects it.
  //   • ＋ Folder — mkdir a subfolder under the current path via /v1/vfs/mkdir.
  // .get() returns the FULL absolute path under the active root (drive-qualified
  // for self; POSIX abs for remote). isRemote()/getUrlFor() support remote create.
