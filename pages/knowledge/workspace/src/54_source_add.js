  // The workspace + folder a tree node belongs to, as addSourceDialog opts {workspaceId?, destFolder}: the REGISTERED
  // workspace whose folder contains the node's absolute path (the longest match - a sub-workspace beats its parent),
  // its folder relative to that workspace (a file -> its parent folder). Not in any registered workspace but in the
  // active one -> {destFolder} only; outside every workspace (an endpoint tree) -> {} (the dialog's own default).
  function _addSourceTargetFor(node, be) {
    if (!node) return {};
    var norm = function (p) { return String(p || "").replace(/\\/g, "/").replace(/\/+$/, ""); };
    var rel0 = String(node.path || "").replace(/^__root\d+\/?/, "");
    // a workspace ROOT node carries its registry entry
    if (node.data && node.data.workspace && node.data.workspace.id && !rel0) {
      return { workspaceId: node.data.workspace.id, destFolder: "" };
    }
    // a node of the Workspace tree: '__rootN/<rel>' names its ROOT, whose registry entry is the workspace - exact, no
    // path guessing (only when the node really is that tree's: same backend as the root)
    // a folder the way the tree draws it: everything that is not hasChildren:false (tree-rendering.js), unless typed a file
    var isDir0 = node.type === "dir" || node.isDir === true || node.kind === "dir" ||
                 (node.hasChildren !== false && node.type !== "file" && node.kind !== "file");
    try {
      var _rm = /^__root(\d+)(?:\/(.*))?$/.exec(String(node.path || ""));
      var _root = _rm && state._wsTreeRoots ? state._wsTreeRoots[parseInt(_rm[1], 10)] : null;
      var _sameBe = _root && (!be || be === _root.backend || (be.__id && _root.backend && be.__id === _root.backend.__id));
      if (_root && _sameBe && _root.data && _root.data.workspace && _root.data.workspace.id) {
        var _r = String(_rm[2] || "").replace(/^\/+|\/+$/g, "");
        if (!isDir0) _r = _r.indexOf("/") >= 0 ? _r.replace(/\/[^/]*$/, "") : "";
        return { workspaceId: _root.data.workspace.id, destFolder: _r };
      }
    } catch (e) { /* fall back to the path match below */ }
    var abs = "";
    try { abs = be && be.absPath ? String(be.absPath(node) || "") : ""; } catch (e) { abs = ""; }
    abs = abs.replace(/^vfs:\/\/(?:file:\/\/\/?)?/i, "");
    try { abs = decodeURIComponent(abs); } catch (e) { /* not %-encoded */ }   // 'OneDrive%20-%20corp'
    abs = norm(abs);
    if (!abs) return {};
    var isDir = isDir0 || !!(node.data && node.data.workspace);
    var folder = isDir ? abs : abs.replace(/\/[^/]*$/, "");
    var low = folder.toLowerCase(), best = null, bestLen = -1, bestAt = -1;
    (state._wsRegistry || []).forEach(function (w) {
      var wp = norm(w && w.path).toLowerCase();
      if (!wp) return;
      // the url may carry a host / scheme in front of the path: match the workspace path where it ends a segment
      var at = low.lastIndexOf(wp);
      while (at >= 0) {
        var end = at + wp.length;
        if ((at === 0 || low.charAt(at - 1) === "/") && (end === low.length || low.charAt(end) === "/")) break;
        at = at > 0 ? low.lastIndexOf(wp, at - 1) : -1;     // (lastIndexOf(x, -1) is 0 again: stop at the start)
      }
      if (at >= 0 && wp.length > bestLen) { best = w; bestLen = wp.length; bestAt = at; }
    });
    if (best) return { workspaceId: best.id, destFolder: folder.slice(bestAt + bestLen).replace(/^\/+/, "") };
    var act = norm(typeof workspaceRoot === "function" ? workspaceRoot() : "").toLowerCase();
    var ai = act ? low.indexOf(act) : -1;
    if (ai >= 0) return { destFolder: folder.slice(ai + act.length).replace(/^\/+/, "") };
    return {};
  }

  function addSourceDialog(defKind, presetOrigin, opts) {
    opts = opts || {};   // { destFolder?, importedFrom?, workspaceId?: originating ws }
    if (!(window.AppUIDialog && (AppUIDialog.show || AppUIDialog.open))) { status("dialog unavailable"); return; }
    var connected = _workspaceReady();
    // Resolve the ORIGINATING workspace name (when the dialog was opened from a
    // previewed file via importCurrentLink) so the destination clearly shows
    // which workspace the import lands in — not an ambiguous "(workspace root)".
    var _originWsName = "";
    try {
      var _wid = opts.workspaceId || "";
      if (_wid) {
        var _w = (state._wsRegistry || []).filter(function (x) { return x && x.id === _wid; })[0];
        if (_w) _originWsName = _w.name || _w.path || "";
      }
    } catch (e) {}
    // When NOT connected only the pod-local (guestOk) kinds are offered; the
    // remote resolvers (symlink/git/http/docstore) need an SSH session.
    var kinds = connected ? SOURCE_KINDS : SOURCE_KINDS.filter(function (k) { return k.guestOk; });
    if (!kinds.length) { status("connect to a remote to add this source"); return; }
    // Render IMMEDIATELY with a root-only folder list so the dialog opens with no
    // lag; the real folder tree is fetched async (one SFTP list) and swapped into
    // #src-dest when it arrives. (Previously the dialog awaited that remote list
    // before opening — the slow-to-load dialog.)
    var folderOpts = [{ v: "", l: connected ? "(workspace root)" : "(Guest root)" }];
    wsFolderOptions().then(function (opts) {
      folderOpts = opts && opts.length ? opts : folderOpts;
      var sel = document.getElementById("src-dest");
      if (sel) {
        var cur = sel.value;
        sel.innerHTML = folderOpts.map(function (o) {
          return '<option value="' + esc(o.v) + '"' +
                 (o.v === (cur || state._lastAddFolder || "") ? " selected" : "") + '>' + esc(o.l) + '</option>';
        }).join("");
      }
    });
    (function () {
      var kind = defKind || kinds[0].v;
      // When a presetOrigin is supplied (right-click "Add source here"), the user
      // clearly wants to add BY ORIGIN — so default to an origin-capable kind,
      // not the Upload default (which would hide the Origin field). Prefer a
      // sniffed kind for the URL, else the first non-upload kind available.
      if (!defKind && presetOrigin) {
        var _sniffed = null;
        try {
          if (/^https?:\/\//i.test(String(presetOrigin)) && window.RemoteWsSources && window.RemoteWsSources.sniffUrl) {
            var _h = window.RemoteWsSources.sniffUrl(String(presetOrigin));
            if (_h && _h.kind) _sniffed = _h.kind;
          }
        } catch (e) {}
        var _originKind = (_sniffed && kinds.some(function (k) { return k.v === _sniffed; })) ? _sniffed
          : (kinds.filter(function (k) { return !k.upload && !k.folder; })[0] || {}).v;
        if (_originKind) kind = _originKind;
      }
      if (!kinds.some(function (k) { return k.v === kind; })) kind = kinds[0].v;
      _dlgOpen({ title: "Add source to workspace", width: 460,
      render: function (body, dlg) {
        body.innerHTML =
          '<label class="ai-dialog-field"><span class="ai-dialog-label">Source type</span>' +
            '<select id="src-kind" class="ai-input">' +
              kinds.map(function (k) { return '<option value="' + k.v + '"' + (k.v === kind ? " selected" : "") + '>' + esc(k.l) + '</option>'; }).join("") +
            '</select></label>' +
          '<div id="src-desc" class="ai-dialog-hint" style="font-size:11px;margin:-4px 0 8px"></div>' +
          // CREDENTIALS button — opens the ~/.netrc credential manager so a user
          // can set/reuse a document-store (or wiki/curl) credential right here when a
          // fetch reports "needs a credential — sign in / set DOCSTORE_BASIC / pass
          // a credential". Shown for fetch kinds that use a credential.
          '<div id="src-cred-row" style="display:none;margin:-2px 0 10px">' +
            '<button type="button" id="src-cred-btn" class="ai-btn" style="font-size:12px">🔐 Manage credentials…</button>' +
            '<span class="ai-dialog-hint" style="font-size:11px;margin-left:8px">Set/reuse a document-store or wiki credential (saved to <code>~/.netrc</code> on your remote).</span>' +
          '</div>' +
          '<div id="src-fields"></div>' +
          '<label class="ai-dialog-field"><span class="ai-dialog-label">Destination folder' +
            (_originWsName ? ' — in workspace “' + esc(_originWsName) + '”'
                           : (connected ? "" : " (Guest workspace)")) + '</span></label>' +
            '<div id="src-dest-pick"></div>';
        var fieldsEl = body.querySelector("#src-fields");
        var _sourceFields = _createSourceFields({ body, fieldsEl, SOURCE_KINDS, connected, _credAlwaysConfirm, state, opts, presetOrigin, esc, jget, status });
        var renderFields = _sourceFields.renderFields;
        // Show the credential button only for fetch kinds that use a credential
        // (docstore/wiki/http), and wire it to open the ~/.netrc manager. Updates
        // on kind change alongside the fields.
        function _toggleCredRow() {
          try {
            var kv = body.querySelector("#src-kind").value;
            var usesCred = _kindFlag(kv, "netrc");
            var row = body.querySelector("#src-cred-row");
            if (row) row.style.display = usesCred ? "" : "none";
          } catch (e) {}
        }
        body.querySelector("#src-kind").onchange = function () { renderFields(); _toggleCredRow(); };
        renderFields();
        _toggleCredRow();
        try {
          var _credBtn = body.querySelector("#src-cred-btn");
          if (_credBtn) _credBtn.onclick = function () {
            // Open the EMBEDDED credential manager (pod-local, works guest AND
            // connected) — this is what the site-credential fetches resolve from. The
            // kind's credential site is preselected (else the document-store kind's).
            var kv = body.querySelector("#src-kind").value;
            var preset = (_kindMeta(kv) && _kindMeta(kv).creds_site) || (_kindMeta(_docKind()) || {}).creds_site || undefined;
            if (typeof credsDialog === "function") credsDialog(preset);
            else if (typeof netrcDialog === "function") netrcDialog();
            else if (window.AppUI && AppUI.toast) AppUI.toast("Credential manager unavailable", "error");
          };
        } catch (e) {}
        // E2: rich NESTED folder picker (reuses the gitlab/gerrit/save UI),
        // defaulting to the CURRENT folder (_wfCwd workspace tree / state._cwd
        // browse tree). Falls back to the flat select only if the helper's absent.
        var _destPick = null;
        try {
          var _defDest = String(
              // an explicit target (the triggering tree node / the referring file) wins - also its ROOT ("") when it
              // names the workspace; else the current folder of the trees
              (opts.destFolder != null && (opts.destFolder !== "" || opts.workspaceId)) ? opts.destFolder
              : ((state._wfCwd || "") || state._cwd || state._lastAddFolder || ""))
            .replace(/^__root\d+\//, "").replace(/^\/+|\/+$/g, "");
          var _ph = body.querySelector("#src-dest-pick");
          if (_ph && typeof _folderPicker === "function") { _destPick = _folderPicker(_ph, _defDest, { workspaceId: opts.workspaceId }); }
          else if (_ph) { _ph.innerHTML = '<input id="src-dest" class="ai-input" placeholder="workspace folder (blank = root)" value="' + esc(_defDest) + '">'; }
        } catch (e) { /* best-effort */ }
        dlg._gather = function () {
          var k = body.querySelector("#src-kind").value;
          var _de = body.querySelector("#src-dest");
          var dest = _destPick ? _destPick.get() : (_de ? _de.value : (state._lastAddFolder || ""));
          state._lastAddFolder = dest;
          var payload = { kind: k, dest_folder: dest };
          var nameEl = body.querySelector("#src-name"); if (nameEl && nameEl.value.trim()) payload.name = nameEl.value.trim();
          var commentEl = body.querySelector("#src-comment"); if (commentEl && commentEl.value.trim()) payload.comment = commentEl.value.trim();
          var ifEl = body.querySelector("#src-imported-from");
          var _impFrom = (ifEl && ifEl.value.trim()) || (opts.importedFrom || "");
          if (_impFrom) payload.imported_from = String(_impFrom).trim();
          if (k === "folder") { payload.name = payload.name || _sourceFields.fileData.name; payload.folder_files = _sourceFields.folderFiles; }
          else if (k === "upload") { payload.name = payload.name || _sourceFields.fileData.name; payload.data_b64 = _sourceFields.fileData.b64; }
          else { var o = body.querySelector("#src-origin"); payload.origin = o ? o.value.trim() : ""; }
          var refEl = body.querySelector("#src-ref"); if (refEl && refEl.value.trim()) payload.ref = refEl.value.trim();
          var authEl = body.querySelector("#src-auth"); if (authEl && authEl.value.trim()) payload.auth_header = authEl.value.trim();
          var credEl = body.querySelector("#src-kind-cred"); if (credEl && credEl.value.trim()) payload.cred = credEl.value.trim();
          var wrEl = body.querySelector("#src-wiki-render"); if (wrEl) payload.render = wrEl.value;   // 'html' | 'wikitext'
          var connEl = body.querySelector("#src-connector"); if (connEl) payload.connector = connEl.value;   // 'remote' | 'local' | 'pod'
          return payload;
        };
      },
      actions: [
        { label: "Cancel" },
        { label: "Add", primary: true, keepOpen: true, onClick: function (dlg) {
            return _submitSource({ dlg, uploadFolder, status, state, renderWorkspace, _importSourceViaEdge, fetch, _workspaceReady, _guestScratchBackend, jpost, refreshSources, _refreshWsFolderAfterMount, previewFile, workspaceRoot, saveWikiCredDialog, addSourceDialog, applyIdentity, signInDialog });
          } },
      ], });
    })();
  }
