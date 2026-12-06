  // File/folder selection and root ownership, separate from root construction.
  function _createWorkspaceTreeSelection({ state, wsBackend, _roots, sshUrl, previewFile, _clearOtherRoute,
    status, jpost, openLocalFile, openRemoteFile, _openFolderTable }) {
    // #vis-link-tree: a node inside a VIS link (or the link itself) resolves,
    // through its root backend, to a vis:// uri → preview it with the shared
    // VIS explorer (AppUIVisExplorer, fed by the VIS provider), exactly like
    // the Endpoint tab's VIS group — not as a file or folder.
    function _visUriOf(treePath, node) {
      try {
        if (node && node.data && node.data.visUri) return String(node.data.visUri);
        var m = String(treePath || "").match(/^__root(\d+)\/(.*)$/);
        var be = m ? ((_roots[parseInt(m[1], 10)] || {}).backend || wsBackend) : wsBackend;
        var u = be && be.absPath ? be.absPath({ path: m ? m[2] : treePath }) : "";
        return /^vis:\/\//i.test(String(u || "")) ? String(u) : "";
      } catch (e) { return ""; }
    }
    function _openVis(name, uri) {
      if (!uri || typeof _visPreviewInPane !== "function") return false;
      try { _visPreviewInPane(name || uri, uri); return true; } catch (e) { return false; }
    }
    return {
      onSelect: function (file) {
        if (!file || file.path == null) return;
        try { state._openFromTree = Date.now(); } catch (e) {}   // #43: tree already shows this node
        // the "(original)" leaf of a converted group: open the binary, not its rendered .htm twin
        var previewOptions = file.openOriginal ? { noTwinRedirect: true } : undefined;
        if (_openVis(file.name, _visUriOf(file.path, file))) return;          // #vis-link-tree
        // The shared explorer passes onSelect only {name, path, ext} — NOT
        // node.data. So detect a ZIP MEMBER from the PATH itself (it carries the
        // _ZIP_SEP separator). Split archive-tree-path + member, resolve the
        // archive part's abs url via the tree backend (preserves the root's
        // scope, e.g. guest), and open the member via the clean {archive}!{member}.
        var _sepIdx = String(file.path).search(/[\uF8FF\u0000]/);
        if (_sepIdx >= 0) {
          var _archTreePath = String(file.path).slice(0, _sepIdx);
          var _member = String(file.path).slice(_sepIdx + 1).replace(/^\/+/, "");
          if (!_member || _member === "err" || _member === "empty" || /\/$/.test(_member)) return;  // folder/sentinel
          // Resolve the archive abs via the backend of the ROOT it lives under.
          // The explorer namespaces each root as "__rootN/…" where N indexes
          // _roots — so __root1 → _roots[1].backend (e.g. the Guest backend),
          // which carries the correct scope pfx. Strip the "__rootN/" key and
          // resolve the REST through that root's backend.
          var _archUrl = null;
          try {
            var _rm = _archTreePath.match(/^__root(\d+)\/(.*)$/);
            if (_rm) {
              var _ridx = parseInt(_rm[1], 10), _rrest = _rm[2];
              var _rbe = (_roots[_ridx] && _roots[_ridx].backend) || wsBackend;
              _archUrl = _rbe.absPath ? _rbe.absPath({ path: _rrest }) : null;
            }
          } catch (e) {}
          try { _archUrl = sshUrl(_archUrl || _archTreePath); } catch (e) {}
          var _mname = (file.name || _member.split("/").pop() || _member).replace(/\s+\(.*\)$/, "");
          previewFile(_mname, _archUrl + "!" + _member);
          return;
        }
        // A VIRTUAL zip folder node (path ends with sep+"/") — nothing to open.
        if (file.data && (file.data.zip || file.data.zipError)) return;
        _clearOtherRoute("workspace");
        // Resolve the node's OWN root backend from the "__rootN/" tree-key prefix
        // (the shared explorer's onSelect passes only {name,path,ext} — NOT
        // node.data — so we can't read file.data.backend here; the path prefix is
        // the reliable signal, same technique as the zip-member branch above).
        var _ownBe = null, _relToRoot = String(file.path || "");
        try {
          var _rm2 = String(file.path || "").match(/^__root(\d+)\/(.*)$/);
          if (_rm2) {
            var _ridx2 = parseInt(_rm2[1], 10);
            _ownBe = (_roots[_ridx2] && _roots[_ridx2].backend) || null;
            _relToRoot = _rm2[2];
          }
        } catch (e) {}
        var _ownId = (_ownBe && _ownBe.__id) || "";
        // GITLAB virtual-folder FILE node: the node lives under a gitlab root
        // whose backend carries the repoUrl. Fetch+cache via /v1/ws/gitlab/fetch,
        // then preview from the local cache — NEVER resolve it through wsBackend
        // (that built a bogus ssh://{host}/{abs} url → the "appforge-client-python
        // opens as ssh://… create_project.py" bug: onSelect lacks file.data, so
        // the old data.gitlab check was skipped and it fell through to ssh).
        if (/^vfs:gitlab:/.test(_ownId)) {
          var _gurl = _ownBe.repoUrl;
          var _gp2 = String(_relToRoot || "").replace(/^\/+/, "");
          var _gname2 = (_gp2.split("/").pop()) || file.name || "file";
          status("fetching " + _gname2 + " from GitLab…");
          jpost("/v1/ws/gitlab/fetch", { url: _gurl, path: _gp2 }).then(function (r) {
            if (r && r.ok && r.j && r.j.ok && r.j.local_url) { openLocalFile(r.j.local_url); }
            else { status("GitLab fetch failed: " + ((r.j && r.j.error) || r.status)); }
          }).catch(function (e) { status("GitLab fetch failed: " + e.message); });
          return;
        }
        // GITLAB virtual-folder file node: fetch+cache the file, then preview
        // from the local cache (dirs expand via the backend.list → no select).
        if (file.data && file.data.gitlab) {
          if (file.data.gitlabDir) return;   // folder — handled by lazy expand
          var _gp = file.data.gitlabPath || "";
          var _gname = (_gp.split("/").pop()) || file.name || "file";
          status("fetching " + _gname + " from GitLab…");
          jpost("/v1/ws/gitlab/fetch", { url: file.data.gitlabUrl, path: _gp }).then(function (r) {
            if (r && r.ok && r.j && r.j.ok && r.j.local_url) {
              openLocalFile(r.j.local_url);
            } else {
              status("GitLab fetch failed: " + ((r.j && r.j.error) || r.status));
            }
          }).catch(function (e) { status("GitLab fetch failed: " + e.message); });
          return;
        }
        // Prefer the node's OWN backend (self-FS/scratch scopes carry the right
        // host); fall back to wsBackend for real Workspace nodes.
        var be = _ownBe || (file.data && (file.data.backendRef || file.data.backend)) || file.backend || file.backendRef;
        var beId = (be && be.__id) || "";
        // Both trees use the same metadata preview policy for twin headers.
        // Resolve through the owning root before selecting a sibling; synthetic
        // __rootN keys must never become physical paths.
        if (!file.openOriginal && file.data && file.data.twinMeta) {
          var twinFile = Object.assign({}, file, { path: _relToRoot });
          var twinBe = be || wsBackend;
          var twinAbs = twinBe.absPath(twinFile);
          var twinDir = String(twinAbs).replace(/[^/]*$/, "");
          var twinStem = file.data.twinMeta.stem;
          var openTwin = function (metadata) {
            var pick = _twinPreviewMember(metadata, file.data.pylonGroup);
            var target = pick ? twinDir + pick : twinAbs;
            var options = pick ? { noTwinRedirect: true } : undefined;
            if (/^vfs:local:/.test(beId) || /^vfs:selffs:/.test(beId)) openLocalFile(target, options);
            else openRemoteFile(target, options);
          };
          return _readTwinMetadata(twinDir + ".metadata.pylon.json", jpost).then(function (r) {
            var metadata = null;
            try {
              var doc = JSON.parse((r && r.j && r.j.text) || "");
              metadata = doc.entries && doc.entries[twinStem];
            } catch (e) {}
            openTwin(metadata);
          }, function () { openTwin(null); });
        }
        // A node with its OWN backend that resolves to SELF (the scratch scopes
        // vfs:local:* OR the self-host real FS vfs:selffs:*) is a LOCAL open —
        // its url already carries the right host, so DON'T route it through
        // wsBackend (the REMOTE workspace), which produced a vfs://{remote}/… url
        // → "no credential for guest" / 409 when previewing a (local) file.
        if (be && be.absPath && (/^vfs:local:/.test(beId) || /^vfs:selffs:/.test(beId))) {
          openLocalFile(be.absPath(file), previewOptions);
        } else {
          openRemoteFile(wsBackend.absPath(file), previewOptions);
        }
      },
      // Folder single-click → open the folder-summary table (expand/collapse
      // still happens via the component's own click). Resolve the folder's url
      // via its OWN root backend (__rootN prefix); skip gitlab roots (their file
      // opens go through fetch, and a repo summary would need a different walk).
      onFolderSelect: function (node) {
        if (_openVis(node && node.name, _visUriOf(node && node.path, node))) return;   // #vis-link-tree
        try {
          var _fb = null, _frel = String((node && node.path) || "");
          var _rm3 = _frel.match(/^__root(\d+)\/(.*)$/) || _frel.match(/^__root(\d+)$/);
          if (_rm3) { _fb = (_roots[parseInt(_rm3[1], 10)] || {}).backend || null; _frel = _rm3[2] || ""; }
          // A ROOT node (synthetic key or empty path) carries its own backend +
          // real base on node.data; use them so we don't resolve an empty path
          // (which the backends' absPath stringify to "…/[object Object]" →
          // "not a directory"). Prefer the node's backendRef / workspace path.
          if (!_fb) _fb = (node && node.data && (node.data.backendRef || node.data.backend)) || null;
          var _isRootNode = !!(node && node.data && (node.data.sourceRoot || node.data.workspace))
                            || _frel === "" || /^__root\d+$/.test(String((node && node.path) || ""));
          var _fid = (_fb && _fb.__id) || "";
          if (/^vfs:gitlab:/.test(_fid)) return;   // gitlab repo folder — skip
          var _abs = "";
          if (_isRootNode) {
            // Resolve the root's OWN absolute dir: the registered workspace path,
            // else the backend's root (absPath with an explicit empty string).
            var _wsPath = node && node.data && node.data.workspace && node.data.workspace.path;
            try {
              _abs = _wsPath ? sshUrl("vfs://" + String(_wsPath).replace(/\\/g, "/"))
                   : ((_fb && _fb.absPath) ? _fb.absPath({ path: "" }) : "");
            } catch (e) { _abs = ""; }
            // Scrub the empty-path "[object Object]" artifact some backends emit.
            if (_abs) _abs = String(_abs).replace(/\/+\[object Object\]\/?$/i, "").replace(/\/+$/, "") || _abs;
          } else {
            var _realNode = { path: _frel, data: (node && node.data) };
            try { _abs = (_fb && _fb.absPath) ? _fb.absPath(_realNode) : (wsBackend && wsBackend.absPath ? wsBackend.absPath(_realNode) : _frel); }
            catch (e) { _abs = _frel; }
          }
          if (_abs && String(_abs).indexOf("[object Object]") < 0) {
            _openFolderTable(sshUrl(_abs), (node && node.name) || "folder");
          }
        } catch (e) {}
      },
    };
  }
