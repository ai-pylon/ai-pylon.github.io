  // ---------- FOLDER SUMMARY TABLE ------------------------------------------
  // Open the same metadata table for a real FOLDER (not an archive): POST the
  // folder's vfs url to /v1/vfs/list-tree (a recursive, depth-capped walk the
  // backend already provides), FLATTEN its nested {entries, children:{...}} into
  // a flat [{name:<relpath>, size, dir, modified?}] list, and render via the
  // shared _renderEntryTable with kind:"folder". Mounts into the preview pane
  // (#ws-prevbox) if one is open, else the content host. Clicking a file row
  // opens that file via previewFile using its absolute vfs url. This is the
  // "📊 Folder summary" context-menu action — it does NOT change single-click
  // expand (which stays the tree's own behavior).
  function _flattenTree(node, prefix, out) {
    // node = {entries:[{name,kind,size,modified?}], children:{name:subtree}}.
    var ents = (node && node.entries) || [];
    ents.forEach(function (e) {
      var rel = prefix ? (prefix + "/" + e.name) : e.name;
      if (e.kind === "dir") {
        var sub = node.children && node.children[e.name];
        if (sub) _flattenTree(sub, rel, out);
        // A dir with no walked children (depth cap) still contributes nothing to
        // the file list; its presence is implied by any files under it.
      } else {
        out.push({ name: rel, size: e.size || 0, dir: false, modified: e.modified || "" });
      }
    });
    return out;
  }
  // Upload one or more browser File objects into a VFS folder (base = the
  // folder's canonical vfs:// url, no trailing slash). Each file is base64-
  // encoded and POSTed to /v1/vfs/write {url: base/<name>, content_b64} (the
  // binary-upload path → write_bytes server-side). After all succeed the folder
  // view is RE-OPENED so the new files appear WITH their type icons (a one-off
  // DOM insert wouldn't get the icon logic; a re-list runs _renderEntryTable).
  // Also busts the folder's list cache so the re-open sees the new files.
  function _uploadFilesToFolder(base, fileList, folderName) {
    var files = [].slice.call(fileList || []);
    if (!files.length) return;
    var baseClean = String(base || "").replace(/\/+$/, "");
    var _total = files.length, _done = 0, _failed = 0, _firstErr = "";
    try { status("uploading " + _total + " file" + (_total === 1 ? "" : "s") + "…"); } catch (e) {}

    function _one(file) {
      var name = String(file.name || "upload").replace(/[\\/]/g, "_");
      var url = baseClean + "/" + name;
      return AppUIFileUtils.readBase64(file).then(function (b64) {
        return jpost("/v1/vfs/write", { url: url, content_b64: b64 });
      }).then(function (r) {
        if (r && r.j && (r.j.ok || r.ok)) { _done++; }
        else { _failed++; if (!_firstErr) _firstErr = (r && r.j && r.j.error) || ("HTTP " + (r && r.status)); }
      }).catch(function (e) { _failed++; if (!_firstErr) _firstErr = (e && e.message) || "error"; });
    }
    // Upload sequentially (keeps it simple + avoids hammering a remote SFTP);
    // folders here are small. Then refresh the view.
    var chain = Promise.resolve();
    files.forEach(function (f) { chain = chain.then(function () { return _one(f); }); });
    chain.then(function () {
      var msg = _failed ? ("uploaded " + _done + "/" + _total + " — " + _failed + " failed: " + _firstErr)
                        : ("uploaded " + _done + " file" + (_done === 1 ? "" : "s"));
      try { status(msg); } catch (e) {}
      if (window.AppUI && AppUI.toast) AppUI.toast(msg, _failed ? "warn" : "success");
      // Bust the folder's list cache so the re-open lists the new files, then
      // RE-OPEN the folder view (re-runs _renderEntryTable → new rows w/ icons).
      try { if (typeof _treePrefetchBust === "function") _treePrefetchBust(baseClean); } catch (e) {}
      try { if (typeof _vfsListBust === "function") _vfsListBust(baseClean); } catch (e) {}
      // Also refresh the TREE so the new file shows there too.
      try { if (typeof _refreshTreesAfterMount === "function") _refreshTreesAfterMount(); } catch (e) {}
      try { _openFolderTable(baseClean, folderName || (baseClean.split("/").pop() || "folder"),
                             { _noDeepLink: true }); } catch (e) {}
    });
  }
  // (Removed, TODO #4) `_openCodeServerFolder` — gitlab/gerrit hosts now browse
  // via the ad-hoc VFS https transport (`_epVfsBackend("vfs://https://<host>")`)
  // and the generic `_openFolderTable` listVia path, not a bespoke code-server
  // folder opener. The helper had no remaining caller.

  function _openFolderTable(absUrl, folderName, _opts) {
    _opts = _opts || {};
    // VIS GUARD: a vis://<provider>/<path> uri is NOT a VFS folder — it addresses
    // the VIS layer. If any caller reaches the folder table with one (a stale
    // path, a folder-marker deep link to a VIS node, a backend absPath that
    // leaked a tree-key), redirect to the VIS previewer instead of firing a
    // doomed /v1/vfs/list-tree → "Could not read folder: not a directory" (the
    // reported ?vfs=vis://fish/<id>/ bug). Strip a __rootN/ tree-key prefix + a
    // trailing folder-marker slash first.
    try {
      var _vurl = String((absUrl && absUrl.path != null) ? absUrl.path : (absUrl || ""))
                    .replace(/^__root\d+\//, "");
      if (/^vis:\/\//i.test(_vurl)) {
        var _vclean = _vurl.replace(/\/+$/, "");
        if (typeof _visPreviewInPane === "function") { _visPreviewInPane(folderName || _vclean, _vclean); return; }
        if (typeof previewFile === "function") { previewFile(folderName || _vclean, _vclean); return; }
        return;
      }
    } catch (e) {}
    // _opts.skipTab: don't register/ensure a content tab (the caller is ALREADY
    // inside the tab system — e.g. onSwitch fired for this folder's tab — so
    // re-ensuring would build a nested strip; the reported "folder strip inside
    // the file tab"). When skipTab, render into the provided _opts.host (the
    // current tab body).
    // GUARD: never list a path that still contains the "[object Object]"
    // artifact (a caller resolved a ROOT node whose empty path fell through a
    // backend absPath that stringified the node). Scrub a trailing artifact to
    // recover the real dir; if it's embedded mid-path, bail cleanly rather than
    // firing a doomed list-tree that surfaces "Could not read folder".
    try {
      absUrl = String(absUrl || "");
      if (absUrl.indexOf("[object Object]") >= 0) {
        var _fixed = absUrl.replace(/\/+\[object Object\]\/?$/i, "").replace(/\/+$/, "");
        if (_fixed && _fixed.indexOf("[object Object]") < 0) { absUrl = _fixed; }
        else { try { status("could not resolve folder path"); } catch (e) {} return; }
      }
    } catch (e) {}
    var host = (typeof _contentBody === "function" && _contentBody()) ||
               document.getElementById("ws-prevbox") ||
               document.querySelector("#app-content");
    if (!host) { try { status("open a preview pane first"); } catch (e) {} return; }
    // DEEP LINK for the folder view: write ?vfs={url}/ with a TRAILING SLASH as
    // the folder marker (a file url never ends in '/'), so the address bar is
    // shareable + a reload restores the folder summary (not a file preview). Uses
    // the same single ?vfs= param + write chokepoint as files; guarded by
    // _suppressDeepLink so the restore path doesn't rewrite during its own open.
    try {
      if (!_opts._noDeepLink && !state._suppressDeepLink && typeof _writeDeepLink === "function") {
        var _fu = (typeof sshUrl === "function") ? sshUrl(absUrl) : String(absUrl);
        // a real vfs:// folder → write ?vfs={url}/ . A code-server host folder
        // (listVia + an https:// gitlab/gerrit url) also writes a CLEAN deep-link
        // so ?vfs=https://host[/repo]/ is shareable + restorable.
        if (/^vfs:\/\//.test(_fu)) _writeDeepLink(_fu.replace(/\/+$/, "") + "/");
        else if (_opts.listVia && /^https?:\/\//i.test(_fu)) _writeDeepLink(_fu.replace(/\/+$/, "") + "/");
      }
    } catch (e) { /* best-effort */ }
    // Remember the current FOLDER so the AI chat context can report it (the
    // "what folder is the user looking at" signal, parallel to _lastPreviewPath
    // for files). Opening a folder clears the stale current-file.
    try { state._lastFolderPath = (typeof sshUrl === "function" ? sshUrl(absUrl) : String(absUrl)).replace(/\/+$/, ""); } catch (e) {}
    // Register the folder as a CONTENT TAB so it appears in the Opened list (a
    // vertical entry like an open file). The path carries a TRAILING SLASH as the
    // FOLDER marker — the Opened panel shows a 📁 icon for it and _activate routes
    // a trailing-slash path back to _openFolderTable (not previewFile). Harmless
    // when the tab framework/feature is off (openTab still tracks it for Opened).
    try {
      var _folderTabUrl = _folderTabPath((typeof sshUrl === "function") ? sshUrl(absUrl) : String(absUrl));
      if (_opts.skipTab) {
        // Caller is inside the tab system (onSwitch) → render into the given tab
        // body; do NOT ensure/openTab (that nests a strip).
        try { if (_opts.host) host = _opts.host; } catch (e) {}
      } else if (state._contentTabs && state._contentTabs.openTab) {
        // SHORT tab name: the folder's BASENAME (shared helper → can't desync
        // from the Opened-tree row label).
        var _shortName = _folderTabName(folderName, _folderTabUrl);
        // Register/activate the folder's tab. ensure() must run on the OUTER
        // content host (the SAME host the strip is mounted in), NOT a nested body.
        var _outerHost = state._contentHost || document.querySelector("#app-content");
        var _ftb = null;
        try { if (_outerHost && state._contentTabs.ensure) _ftb = state._contentTabs.ensure(_outerHost); } catch (e) {}
        state._contentTabs.openTab(_shortName + "/", _folderTabUrl);
        try { if (_ftb && _ftb.body) host = _ftb.body; else if (_outerHost) host = _outerHost; } catch (e) {}
        // Relocate the tab STRIP into #app-content-top (the fixed top band), the
        // same way previewFile does for file tabs — otherwise a folder opened
        // directly through _openFolderTable (e.g. a ?vfs=…/folder/ deep-link)
        // leaves the strip nested in the content BODY instead of the top tab
        // strip. Moving the live node preserves AppUITabs' handlers.
        try {
          if (state._contentTop && state._contentTabs.barEl) {
            var _fbar = state._contentTabs.barEl();
            if (_fbar) {
              // Remove any OTHER .ws-content-tabs already in the top band (a
              // stale relocated strip) so relocating the live bar can never
              // leave two stacked strips.
              [].forEach.call(state._contentTop.querySelectorAll(".ws-content-tabs"), function (el) {
                if (el !== _fbar) { try { el.parentNode.removeChild(el); } catch (e) {} }
              });
              state._contentTop.insertBefore(_fbar, state._contentTop.firstChild);
            }
          }
        } catch (e) {}
      }
    } catch (e) { /* best-effort — folder still renders without the Opened entry */ }
    // A FOLDER view never has the per-file header (#ws-header) — it uses its own
    // breadcrumb bar in the body. Remove any stale #ws-header a prior file
    // preview left in the fixed top band, for BOTH entry paths (a fresh open
    // AND a tab-switch back to a folder tab, which comes through skipTab). This
    // is what stops the previous file's title (e.g. "Competence boost…") from
    // lingering above a folder tab.
    try {
      if (state._contentTop) {
        var _sh = state._contentTop.querySelector("#ws-header");
        if (_sh) _sh.parentNode.removeChild(_sh);
      }
    } catch (e) {}
    host.innerHTML = '<div class="ws-hint" style="padding:12px">📁 Reading folder “' + esc(folderName || "") + '”…</div>';
    // One level only (depth=1): list the IMMEDIATE children (files + subfolders).
    // Subfolders are shown COLLAPSED and fetched lazily on expand — we do NOT
    // walk the whole tree up front.
    function _immediate(j) {
      return ((j && j.entries) || []).map(function (e) {
        return { name: e.name, size: e.size || 0, dir: (e.kind === "dir"),
                 modified: e.modified || "" };
      });
    }
    // #41 DEDUPE: if the tree already listed THIS folder on this click (its
    // onExpandChildren populated the shared _treePrefetch cache), reuse those
    // entries for the first level instead of a second /v1/vfs/list-tree. Falls
    // back to the fetch on a miss / stale cache so correctness is preserved.
    var _cached = (typeof _treePrefetchGet === "function") ? _treePrefetchGet(absUrl) : null;
    // #ssh-deeplink: ensure an SSH session is staged for a remote folder BEFORE
    // listing, so a COLD deep-link to vfs://ssh://host/… doesn't 409 "no
    // credential". No-op for a local/self url. Then list (retry once after a
    // fresh ensure if the first list reports an platform/credential failure).
    function _listFirstLevel() {
      if (_cached) return Promise.resolve({ ok: true, j: { ok: true, entries: _cached } });
      // _opts.listVia(rel) overrides the vfs route entirely — used for a
      // CODE-SERVER host (gitlab/gerrit) whose "folder contents" are its pinned
      // repos, produced by the endpoint backend's list(), NOT /v1/vfs/list-tree
      // (a bare host 404s "not a directory"). Shape its entries to the table form.
      if (typeof _opts.listVia === "function") {
        return Promise.resolve(_opts.listVia("")).then(function (v) {
          var ents = (v && v.entries) || [];
          return { ok: true, j: { ok: true, entries: ents.map(function (e) {
            return { name: e.name, kind: (e.type === "dir" || e.hasChildren || e.kind === "dir") ? "dir" : "file",
                     size: e.size, modified: e.modified || e.mtime, url: e.path, is_dir: (e.type === "dir" || e.hasChildren || e.kind === "dir"),
                     _node: e }; }) } };
        }).catch(function () { return { ok: false, j: { ok: false, error: "list failed" } }; });
      }
      return jpost("/v1/vfs/list-tree", { url: absUrl, depth: 1 }).then(function (r) {
        var j = (r && r.j) || {};
        // Some reaches (notably vfs://app:// PROVIDERS) don't support the
        // depth-walk list-tree ("not a directory"), but DO support a flat list.
        // Fall back to /v1/vfs/list and shape it to the list-tree form so the
        // folder table still renders. (stat already confirms these are dirs.)
        if (!j.ok && /not a directory|unsupported|no list|depth/i.test(String(j.error || ""))) {
          return jpost("/v1/vfs/list", { url: absUrl }).then(function (r2) {
            var j2 = (r2 && r2.j) || {};
            if (!j2.ok) return r;   // keep the original error
            return { ok: true, j: { ok: true, entries: (j2.entries || []).map(function (e) {
              return { name: e.name, kind: e.kind, size: e.size, modified: e.modified || e.mtime,
                       url: e.url, is_dir: e.kind === "dir" }; }) } };
          }).catch(function () { return r; });
        }
        return r;
      });
    }
    var _ensure = (typeof _ensureSshSession === "function") ? _ensureSshSession(absUrl) : Promise.resolve(true);
    var _firstLevel = _ensure.then(function () { return _listFirstLevel(); }).then(function (r) {
      var j = (r && r.j) || {};
      // auth-retry: if the backend reports a credential miss, re-ensure the SSH
      // session and list again. SKIP this retry when a listVia override is active
      // (the endpoint's own backend handles auth; a raw jpost("/v1/vfs/list-tree")
      // with a synthetic vfs://gitlab/… URL would hit the self-FS → 422).
      var _authMiss = !j.ok && !_opts.listVia && /no credential|not connected|sign in|409/i.test(String(j.error || "") + " " + String((r && r.status) || ""));
      if (_authMiss && typeof _ensureSshSession === "function") {
        // force a re-ensure (drop the cached-ok) then retry ONCE.
        try { var _h = (/^(?:vfs:\/\/)?ssh:\/\/([^/]+)/i.exec(String(absUrl)) || [])[1]; if (_h) { delete _sshEnsureOk[_h.toLowerCase()]; } } catch (e) {}
        return _ensureSshSession(absUrl).then(function () { return jpost("/v1/vfs/list-tree", { url: absUrl, depth: 1 }); });
      }
      return r;
    });
    _firstLevel.then(function (r) {
      var j = (r && r.j) || {};
      // RE-RESOLVE the render host now that the async list has resolved. The
      // captured `host` can go stale between the synchronous ensure/openTab above
      // and this callback — a concurrent previewFile (the [twin] open) can switch
      // the active tab and re-point the shared body, and in the skipTab path the
      // given _opts.host may have been detached. Worse, a stale host that is
      // ITSELF inside an existing strip body is what produced the reported
      // "RRP/ strip nested inside the slide_010 tab". So: for the non-skipTab
      // case re-grab the strip's CURRENT shared body; for skipTab keep the given
      // host only if it's still connected, else fall back to the shared body.
      try {
        if (!_opts.skipTab && state._contentTabs) {
          var _oh = state._contentHost || document.querySelector("#app-content");
          var _re = _oh && state._contentTabs.ensure ? state._contentTabs.ensure(_oh) : null;
          if (_re && _re.body && _re.body.isConnected) host = _re.body;
        } else if (_opts.skipTab) {
          if (!(host && host.isConnected)) {
            var _b2 = (typeof _contentBody === "function" && _contentBody()) || null;
            var _sb = _b2 && _b2.querySelector ? (_b2.querySelector(".ws-content-body") || _b2) : _b2;
            if (_sb) host = _sb;
          }
        }
      } catch (e) {}
      if (!(host && host.isConnected)) { try { status("open a preview pane first"); } catch (e) {} return; }
      if (!j.ok) {
        // A JUST-CREATED folder (via ＋ Folder / new workspace) can be listed
        // before the VFS listing cache reflects it → a transient !ok. Retry a
        // few times with a short backoff BEFORE surfacing the red error, so the
        // normal mkdir→open race doesn't flash "Could not read folder".
        var _tries = (typeof _opts._retry === "number") ? _opts._retry : 0;
        if (_tries < 4) {
          host.innerHTML = '<div class="ws-hint" style="padding:12px">📁 Reading folder “' + esc(folderName || "") + '”…</div>';
          setTimeout(function () {
            _openFolderTable(absUrl, folderName, Object.assign({}, _opts, {
              skipTab: true, host: host, _retry: _tries + 1,
              // suppress the deep-link rewrite on retries (already written)
              _noDeepLink: true
            }));
          }, 300 + _tries * 300);
          return;
        }
        host.innerHTML = '<div class="ws-hint" style="padding:12px;color:var(--color-danger,#ed4245)">Could not read folder: ' + esc(j.error || "unreadable") + '</div>';
        _wsPrepareOffer(host, j, function () { _openFolderTable(absUrl, folderName, Object.assign({}, _opts, { skipTab: true, host: host, _noDeepLink: true })); });
        return;
      }
      var entries = _immediate(j);
      if (!entries.length) {
        host.innerHTML = '<div class="ws-hint" style="padding:12px">📁 <b>' + esc(folderName || "") + '</b> — empty folder.</div>';
        return;
      }
      var base = String(absUrl).replace(/\/+$/, "");
      // BREADCRUMB + open-parent affordance: a thin bar above the folder table
      // with each path segment clickable (jump to that ancestor's summary) and a
      // "⬆ parent" shortcut. Rendered into `host` first; the table then renders
      // into a child container so the breadcrumb survives.
      var _tableHost = host;
      try {
        var _bcUrl = base;                                  // vfs://…/A/B/C
        var _schemeM = /^((?:vfs:\/\/)?(?:[a-z]+:\/\/)?[^/]*\/?)(.*)$/i.exec(_bcUrl) || ["", "", _bcUrl];
        var _scheme = _schemeM[1] || "";
        var _rest = _schemeM[2] || "";
        var _segs = _rest.split("/").filter(Boolean);
        var _crumbs = [];
        var _accum = _scheme.replace(/\/+$/, "");
        _segs.forEach(function (seg, i) {
          _accum += "/" + seg;
          var _isLast = (i === _segs.length - 1);
          _crumbs.push('<a href="#" class="fsum-crumb" data-url="' + esc(_accum) + '" ' +
            'style="text-decoration:none;color:' + (_isLast ? 'var(--text-primary,#1a1a1a);font-weight:600' : 'var(--accent,#5865f2)') + '">' +
            esc(decodeURIComponent(seg)) + '</a>');
        });
        var _parentUrl = _segs.length > 1 ? (_scheme.replace(/\/+$/, "") + "/" + _segs.slice(0, -1).join("/")) : null;
        host.innerHTML =
          '<div class="fsum-bc" style="display:flex;align-items:center;gap:6px;padding:4px 10px;' +
          'font-size:12px;border-bottom:1px solid var(--border,#d0d7de);flex-wrap:wrap">' +
          (_parentUrl ? '<a href="#" class="fsum-up" data-url="' + esc(_parentUrl) + '" title="Open parent folder" ' +
            'style="text-decoration:none;color:var(--accent,#5865f2)">⬆ parent</a>' +
            '<span style="color:var(--text-dim,#9aa0a6)">·</span>' : '') +
          '<span style="color:var(--text-dim,#9aa0a6)">📁</span>' +
          _crumbs.join('<span style="color:var(--text-dim,#9aa0a6)">/</span>') +
          '<span style="flex:1"></span>' +
          // UPLOAD affordance: pick files to upload into THIS folder (also a
          // drag-drop target — see _tableHost wiring below). Hidden when the
          // backend can't write here (best-effort: always offered for self-FS /
          // writable; a failed write surfaces a clear status).
          '<button type="button" class="fsum-upload ai-btn" title="Upload file(s) into this folder" ' +
            'style="font-size:12px;white-space:nowrap">⬆ Upload</button>' +
          '<input type="file" class="fsum-file" multiple style="display:none">' +
          '</div>' +
          '<div class="fsum-table" style="flex:1 1 auto;min-height:0;overflow:auto"></div>';
        try { host.style.display = "flex"; host.style.flexDirection = "column"; host.style.minHeight = "0"; } catch (e) {}
        _tableHost = host.querySelector(".fsum-table") || host;
        var _openCrumb = function (u) { try { _openFolderTable(u, String(u).replace(/\/+$/, "").split("/").pop() || "folder"); } catch (e) {} };
        [].forEach.call(host.querySelectorAll(".fsum-crumb, .fsum-up"), function (a) {
          a.onclick = function (e) { e.preventDefault(); _openCrumb(a.getAttribute("data-url")); };
        });
        // ----- UPLOAD wiring (button + hidden input + drag-drop on the table) --
        try {
          var _upBtn = host.querySelector(".fsum-upload");
          var _upInput = host.querySelector(".fsum-file");
          if (_upBtn && _upInput) {
            _upBtn.onclick = function () { _upInput.click(); };
            _upInput.onchange = function () {
              var fl = _upInput.files;
              if (fl && fl.length) _uploadFilesToFolder(base, fl, folderName);
              _upInput.value = "";
            };
          }
          if (_tableHost) {
            // Drag-over highlight + drop → upload into this folder.
            _tableHost.addEventListener("dragover", function (ev) {
              if (ev.dataTransfer && Array.prototype.indexOf.call(ev.dataTransfer.types || [], "Files") >= 0) {
                ev.preventDefault(); ev.dataTransfer.dropEffect = "copy";
                _tableHost.style.outline = "2px dashed var(--accent,#5865f2)";
                _tableHost.style.outlineOffset = "-4px";
              }
            });
            _tableHost.addEventListener("dragleave", function () { _tableHost.style.outline = ""; });
            _tableHost.addEventListener("drop", function (ev) {
              _tableHost.style.outline = "";
              var dt = ev.dataTransfer;
              if (dt && dt.files && dt.files.length) { ev.preventDefault(); _uploadFilesToFolder(base, dt.files, folderName); }
            });
          }
        } catch (e) { /* best-effort — table still works without upload */ }
      } catch (e) { _tableHost = host; }
      _renderEntryTable(_tableHost, entries, folderName || "folder",
        { kind: "folder", icon: "📁", level: true, baseUrl: base,
          truncated: !!(j && (j.has_more || j.truncated)),
          // Open a FILE row.
          onOpen: function (e) {
            try {
              var rel = String(e.name || "").replace(/^\/+/, "");
              // code-server host (listVia): a file can't be read via /v1/vfs/read
              // (the synthetic URL isn't a real VFS path). Delegate to the tree
              // reveal so the tree's own onSelect handles the gitlab/gerrit fetch.
              if (typeof _opts.onOpenFile === "function") {
                _opts.onOpenFile(e, rel);
                return;
              }
              previewFile(rel.split("/").pop() || rel, base + "/" + rel);
            } catch (ex) {}
          },
          // Lazily fetch a SUBFOLDER's immediate children when its twisty is
          // clicked. `rel` is the subfolder path relative to THIS table's root.
          // Returns a Promise<[{name,size,dir,modified}]> (names are relative to
          // the subfolder). No recursion — one level per expand.
          onExpand: function (rel) {
            // code-server host (listVia): expand a repo/subpath through the
            // endpoint backend, not /v1/vfs/list-tree.
            if (typeof _opts.listVia === "function") {
              return Promise.resolve(_opts.listVia(String(rel || "").replace(/^\/+|\/+$/g, ""))).then(function (v) {
                return _immediate({ entries: ((v && v.entries) || []).map(function (e) {
                  return { name: e.name, kind: (e.type === "dir" || e.hasChildren) ? "dir" : "file",
                           size: e.size, modified: e.modified }; }) });
              }).catch(function () { return []; });
            }
            var suburl = base + "/" + String(rel || "").replace(/^\/+|\/+$/g, "");
            // #17 DEDUPE: if the tree (or a prior expand/prefetch) already walked
            // THIS subfolder, serve from the shared prefetch snapshot — zero extra
            // SFTP walk. Non-consuming peek so the tree can still use it too. Falls
            // back to the one-level list-tree on a miss/stale (correctness kept).
            try {
              var _sc = (typeof _treePrefetchGet === "function") ? _treePrefetchGet(suburl) : null;
              if (_sc) return Promise.resolve(_immediate({ entries: _sc }));
            } catch (e) {}
            return jpost("/v1/vfs/list-tree", { url: suburl, depth: 1 }).then(function (rr) {
              var jj = (rr && rr.j) || {};
              return jj.ok ? _immediate(jj) : [];
            }).catch(function () { return []; });
          },
          // Drill: open a NEW summary scoped to the subfolder (full-pane view).
          onDrill: function (folderKey) {
            try {
              var sub = String(folderKey || "").replace(/^\/+|\/+$/g, "");
              if (!sub) return;
              // code-server host (listVia): drilling into a repo/subfolder should
              // reveal it in the Endpoint tree (under VFS → <kind> → <host> →
              // <repo>) so the tree's own onSelect/expansion handles browsing +
              // the URL updates correctly. A nested folder table can't handle
              // gitlab's auth/fetch path.
              if (typeof _opts.onDrill === "function") {
                _opts.onDrill(sub);
                return;
              }
              _openFolderTable(base + "/" + sub, (folderName ? folderName + "/" : "") + sub);
            } catch (ex) {}
          } });
    }).catch(function (e) {
      host.innerHTML = '<div class="ws-hint" style="padding:12px;color:var(--color-danger,#ed4245)">Folder read failed: ' + esc(e.message || e) + '</div>';
    });
  }

