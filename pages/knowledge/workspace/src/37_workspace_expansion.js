  // Workspace-only expansion policy layered on the shared FileExplorer.
  function _createWorkspaceTreeExpansion({ state, wsBackend, selfWsBackend, _normWsPath, _wsWatchAdd,
    _augmentZipChildren, _decorateLinkChild, _decorateSourceChild, _isSharedPath,
    _wsGitCache, _wsGitProbe, _applyIndexBadges, _groupDerivedChildren, getExplorer }) {
    function onExpandChildren(node, children, entries) {
      // A derived-file GROUP node (an original with converted twins): its
      // children are the pre-built derivative list [.htm (default), .md,
      // _files/, (original)]. Return them directly (no backend round-trip) and
      // auto-SELECT the .htm child once the rows render so the rendered view is
      // the highlighted default. (Mirrors the Browse/_wfFe tree so the SAME
      // italic-group + .htm-selection UX works when the folder is opened as a
      // WORKSPACE — the deep-link ?vfs=…docx path, which renders here.)
      // #29: a group from a COMPACT listing loads its members on the first expand
      if (node && node.data && typeof node.data.derivedGroupLoad === "function" && !Array.isArray(node.data.derivedGroup)) {
        return node.data.derivedGroupLoad().then(function (members) {
          try { var _lp = node.data.derivedHtmlPath; if (_lp && state._wsFe && state._wsFe.setActive) setTimeout(function () { try { state._wsFe.setActive(_lp); } catch (e) {} }, 0); } catch (e) {}
          return members;
        });
      }
      if (node && node.data && Array.isArray(node.data.derivedGroup)) {
        try {
          var _dhp = node.data.derivedHtmlPath;
          // #folder-deeplink-highlight: skip the .htm auto-select while a FOLDER
          // deep-link reveal is in progress (flag set in 00_head.js/50_sources.js)
          // so a re-expanded group can't steal the highlight from the deep-linked
          // folder. Only auto-select on an explicit user expand.
          var _dsupp = false;
          try { _dsupp = (state._suppressDerivedAutoSelect || 0) > Date.now(); } catch (e) {}
          if (_dhp && !_dsupp && state._wsFe && state._wsFe.setActive) {
            setTimeout(function () { try { state._wsFe.setActive(_dhp); } catch (e) {} }, 0);
          }
        } catch (e) {}
        return node.data.derivedGroup;
      }
      // NESTED WORKSPACES: when a workspace ROOT (or a child-workspace node)
      // expands, PREPEND its child workspaces as their own expandable nodes so
      // the registry hierarchy renders as a true tree. Each child node carries
      // its own selfWsBackend (rooted at the child's path) + the workspace meta
      // (so its context menu offers the same lifecycle actions). Guard against
      // double-injection on a re-expand (nodes already present by routePrefix).
      try {
        var _cws = (node && node.data && node.data.childWorkspaces) || null;
        if (_cws && _cws.length && Array.isArray(children)) {
          var _kbp = state._wsKidsByParent || {};
          var _have = {};
          children.forEach(function (c) { if (c && c.data && c.data.workspace) _have[c.data.workspace.id] = 1; });
          var _inject = [];
          _cws.forEach(function (cw) {
            if (_have[cw.id]) return;
            var _cwp = String(cw.path || "").replace(/\\/g, "/").replace(/\/+$/, "");
            var _cdead = (cw.exists === false);
            var _cnm = cw.name || (_cwp.split("/").pop()) || _cwp;
            var _grand = _kbp[cw.id] || [];
            _inject.push({
              name: (_cdead ? "⚠ " : "🗂 ") + _cnm,
              path: "__ws__/" + cw.id,            // synthetic, non-listing path
              type: "dir", icon: _cdead ? "⚠" : "🗂",
              title: (_cdead ? "FOLDER MISSING — " : "") + _cwp,
              backend: selfWsBackend(_cwp, !_cdead),
              data: { workspace: cw, dead: _cdead, childWorkspaces: _grand, nestedWs: true }
            });
          });
          if (_inject.length) {
            // DE-DUP: a child workspace whose folder lives PHYSICALLY INSIDE
            // this parent's folder also appears in the parent's RAW listing as
            // an ordinary subfolder — rendering it twice (once as the nested
            // workspace node we just built, once as a plain dir). Drop the raw
            // subfolder entry whose absolute path matches an injected child
            // workspace, so the nested-workspace node is the single canonical
            // representation. Match on normalized ABS path (not name) so two
            // like-named subfolders can't collide. Pure + deterministic.
            try {
              var _injPaths = {};
              _cws.forEach(function (cw) {
                var np = _normWsPath(cw.path || "");
                if (np) _injPaths[np] = 1;
              });
              var _absOfChild = function (ch) {
                // Resolve a raw child to its absolute VFS path via its own
                // backend (inlined — _absOf is defined later in this fn, so we
                // can't rely on it here). Mirrors _absOf's logic.
                try {
                  var be = (ch && ch.data && (ch.data.backendRef || ch.data.backend)) || wsBackend;
                  return (be && be.absPath) ? be.absPath(ch) : null;
                } catch (e) { return null; }
              };
              children = children.filter(function (ch) {
                if (!ch || (ch.data && ch.data.workspace)) return true;   // already a ws node
                var abs = _absOfChild(ch);
                if (!abs) return true;
                return !_injPaths[_normWsPath(abs)];
              });
            } catch (e) { /* best-effort — never drop the whole listing */ }
            children = _inject.concat(children);
          }
        }
      } catch (e) {}
      // ZIP-in-tree: a virtual zip/zip-folder node expands to its contents;
      // and .zip file children become expandable archive nodes. Resolve a
      // node to its absolute VFS path via its own backend (local vs remote).
      var _absOf = function (ch) {
        var be = (ch && ch.data && (ch.data.backendRef || ch.data.backend)) || wsBackend;
        return (be && be.absPath) ? be.absPath(ch) : null;
      };
      // Live file-watch: if this expanded node is under the WORKSPACE root
      // (__root0 when connected), register its workspace-relative dir so
      // changes in it reflect live (same shared watch the Workspace tab uses).
      try {
        var _np = String((node && node.path) || "");
        if (/^__root0(\/|$)/.test(_np) && typeof _wsWatchAdd === "function") {
          _wsWatchAdd(_np.replace(/^__root0\/?/, "").replace(/^\/+/, ""));
        }
      } catch (e) {}
      if (node && node.data && node.data.zip) {
        return _augmentZipChildren(node, children, _absOf);   // Promise → children
      }
      _augmentZipChildren(node, children, _absOf);            // mark .zip children in place
      var byPath = {};
      var byName = {};
      (entries || []).forEach(function (e) {
        if (!e) return;
        if (e.path) byPath[e.path] = e;
        // Ref/mount entries (from _apply_ref_nodes) carry a `name` but NO
        // `path` — so a path-keyed lookup missed them entirely (the reported
        // "ebb link in RRP shows a plain 📁, no 🔗/🌿 badge"). Index by name too.
        if (e.name != null) byName[String(e.name)] = e;
      });
      function _entFor(ch) {
        var p = String((ch && ch.path) || "");
        if (byPath[p]) return byPath[p];
        var stripped = p.replace(/^__root\d+\//, "");
        if (byPath[stripped]) return byPath[stripped];
        var leaf = stripped.split("/").pop();
        if (byName[leaf]) return byName[leaf];
        // Last resort: a unique basename match across path keys.
        var hit = null, n = 0;
        for (var k in byPath) { if (k.split("/").pop() === leaf) { hit = byPath[k]; n++; } }
        return (n === 1) ? hit : null;
      }
      var srcByPath = state._wsSourcesByPath || {};
      (children || []).forEach(function (ch) {
        var e = _entFor(ch);
        if (e && e.link) { _decorateLinkChild(ch, e); }
        // Always carry the ref/link metadata onto the node so the context menu
        // + Properties can see it — _decorateLinkChild only sets link/mount/
        // icon/title, and the entry's refKind/target would otherwise be lost
        // (the node reaching the menu had link but NO refKind → it looked like
        // a plain local folder; no git/link actions, Properties said generic
        // "reference"). Copy them explicitly here.
        if (e && (e.link || e.ref || e.mount || e.refKind)) {
          ch.data = ch.data || {};
          ch.data.link = true;
          if (e.mount) ch.data.mount = true;
          if (e.refKind) ch.data.refKind = e.refKind;
          if (e.origin) ch.data.origin = e.origin;
          if (e.target) ch.data.target = e.target;
        }
        // GIT REPO / WORKSPACE markers from the backend listing (is_git /
        // is_workspace).
        if (e && (e.is_git || e.is_workspace)) {
          ch.data = ch.data || {};
          if (e.is_workspace) { ch.data.isWorkspace = true; if (ch.badge == null) ch.badge = "🗂"; }
          if (e.is_git) { ch.data.isGit = true; if (ch.badge == null) ch.badge = "🌿"; }
        }
        // An ssh/path DIR LINK very commonly points at a git repo. Entry dirs
        // use `type` (NOT `kind`) — accept both. Carry the git target so the
        // "🌿 Git branch…" menu item + git-aware Properties light up, and lazily
        // probe the target to badge the row 🌿.
        var _eDir = e && (e.type === "dir" || e.kind === "dir");
        if (e && _eDir && (e.refKind === "ssh" || e.refKind === "path") && (e.gitTarget || e.target)) {
          ch.data = ch.data || {};
          var _gt = e.gitTarget || e.target;
          ch.data.gitTarget = _gt;
          if (typeof _wsGitCache !== "undefined") {
            if (_wsGitCache[_gt] === true) { ch.data.isGit = true; ch.badge = "🌿"; }
            else if (_wsGitCache[_gt] === undefined && typeof _wsGitProbe === "function") { _wsGitProbe(_gt); }
          }
        }
        // Badge a materialized source by its KIND + origin (from the manifest).
        var src = srcByPath[(ch.path || "").replace(/^\/+/, "")];
        if (src) { _decorateSourceChild(ch, src); }
        // Badge a SHARED path (ACL granted to another user/group). Driven by
        // the tracked share-set (what the user shared this/prior sessions,
        // persisted) so there's NO per-row getfacl on every listing. The
        // dialog remains the authoritative who-has-access view.
        if (!e && !src && _isSharedPath(ch.path)) {
          ch.title = (ch.title ? ch.title + " · " : "") + "shared";
          if (ch.data) ch.data.shared = true;
          // Prefix the name with a small link glyph (keep the type icon).
          if (ch.badge == null) ch.badge = "🔗";
        }
      });
      return _groupWithIndexBadges(wsBackend, node, children, entries,
        _groupDerivedChildren, _applyIndexBadges, getExplorer);
    }
    return { onExpandChildren };
  }
