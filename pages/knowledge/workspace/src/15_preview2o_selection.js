  // The member to PREVIEW for a twin group (framework.pylontree.preview_member, ported), from the stem's METADATA
  // entry: its explicit `preview`, else a twin with role preview / html, else its original; without metadata
  // the index group's html, then its original.
  function _twinPreviewMember(twin, group) {
    var t = (twin && typeof twin === "object") ? twin : {};
    var tw = t.twins || {};
    if (t.preview && tw[t.preview]) return t.preview;
    var roles = ["preview", "renderer", "html", "original"];   // a RENDERER twin is what the preview shows
    for (var i = 0; i < roles.length; i++) {
      var hits = Object.keys(tw).filter(function (n) { return tw[n] && tw[n].role === roles[i]; })
        .sort(function (a, b) { return (tw[b].default ? 1 : 0) - (tw[a].default ? 1 : 0) || (a < b ? -1 : 1); });
      if (hits.length) return hits[0];
    }
    var g = group || {};
    // a CONVERTER group (not a twin stem set) opens its rendered .htm; only a twin set falls back to its original
    if (t.original && !(g.html && !g.twin)) return t.original;
    return g.html || g.original || null;
  }

  // Browse tree onSelect policy with explicit host services.
  function _createBrowseSelection({ wsbe, localStorage, signInDialog, status, previewFile, sshUrl, jpost, openLocalFile, _openOrHydrate, getRoots }) {
    return function (file) {
          if (!file || file.path == null) return;
          // #last-root: remember the owning root of the opened file so the next
          // load expands only it. ONLY persist when we can resolve the OWNING
          // root from the node's __rootN prefix — do NOT fall back to "wsfolder"
          // (that made selecting ANY prefix-less node re-pin local, so local
          // always re-expanded on reload).
          try {
            var _fp0 = String(file.path || "");
            var _frm = /^__root(\d+)(?:\/|$)/.exec(_fp0);
            var _frpfx = _frm ? ((getRoots() && getRoots()[parseInt(_frm[1], 10)] || {}).routePrefix) : null;
            if (_frpfx) localStorage.setItem("remote-ws.lastRoot", _frpfx);
          } catch (e) {}
          // "＋ add <kind> endpoint…" leaf → open the mount/add-source dialog for
          // that transport. The explorer passes only {name,path} on select, so
          // detect by the sentinel path suffix (mirrors __connect_hint__). Prefer
          // the typed addSourceDialog(kind) when present, else the generic
          // mountDialog(); both refresh the trees on success.
          if (/(^|\/)__add_endpoint__$/.test(String(file.path))) {
            var _ak = String(file.path).replace(/\/__add_endpoint__$/, "").split("/").pop();
            // SSH endpoint: open the SSH HOST PICKER (which lists the endpoints
            // known to platform/auth_ssh via host_list, PLUS saved connect
            // profiles + accounts + a free-text box) and connect the chosen host
            // via signInDialog. Do NOT use addSourceDialog — that's the
            // workspace-SOURCE importer (upload/git/http/docstore/…), which has no
            // 'ssh' kind and just fell back to its first kind (the reported "it
            // doesn't accept ssh endpoints" bug).
            if (_ak === "ssh") {
              try {
                if (typeof _sshHostPicker === "function") {
                  _sshHostPicker("", function (host) {
                    try { if (typeof signInDialog === "function") signInDialog(host ? { host: host } : {}); } catch (e) {}
                  });
                } else if (typeof signInDialog === "function") {
                  signInDialog({});   // its own Saved-remotes / accounts pickers
                } else {
                  status("connect to an SSH host to add it");
                }
              } catch (e) { try { if (typeof signInDialog === "function") signInDialog({}); } catch (_e) {} }
              return;
            }
            try {
              if (typeof addSourceDialog === "function") addSourceDialog(_ak);
              else if (typeof mountDialog === "function") mountDialog();
              else status("open the VFS app to add a " + _ak + " endpoint");
            } catch (e) { try { if (typeof mountDialog === "function") mountDialog(); } catch (_e) {} }
            return;
          }
          // "＋ add alias…" leaf (Alias group, #2) → a tiny name+url prompt that
          // calls file/vfs.alias_add (confirm-gated) then refreshes the tree.
          // alias_add is a CROSS-APP op at the host root, so call it bare (NOT
          // via jpost, which mis-prefixes with the workspace mount → 405) — the
          // same gotcha as _vfsPost / _visPost.
          if (/(^|\/)__add_alias__$/.test(String(file.path))) {
            try {
              var _an = window.prompt("Alias name (short handle, e.g. ai-pylon):", "");
              if (!_an) return;
              var _au = window.prompt(
                "Target vfs url for '" + _an + "' — ANY vfs location, including ones NOT reachable by browsing the tree:\n"
                + "  • a gitlab/gerrit repo in ANOTHER namespace or a PUBLIC repo (not in your projects)\n"
                + "  • a deep gerrit project path that isn't root-expandable\n"
                + "  • a vis node, an ssh path, a provider path\n\n"
                + "e.g. vfs://https://gitlab.example.com/other-group/repo\n"
                + "     vfs://https://gerrit-host/my/project\n"
                + "     vis://mom   |   vfs://ssh://host/path", "");
              if (!_au) return;
              fetch("/v1/apps/file/vfs/alias_add", {
                method: "POST", credentials: "same-origin",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ name: _an.trim(), url: _au.trim(), confirm: true }) })
                .then(function (r) { return r.ok ? r.json() : { ok: false }; })
                .then(function (j) {
                  if (j && j.ok) {
                    status("alias '" + _an.trim() + "' added");
                    try { if (typeof window._vfsGroupCacheBust === "function") window._vfsGroupCacheBust(); } catch (e) {}
                    try { if (typeof window._wsRefreshTrees === "function") window._wsRefreshTrees(); } catch (e) {}
                  } else {
                    status("could not add alias" + (j && j.error ? ": " + j.error : ""));
                  }
                })
                .catch(function () { status("could not add alias (network error)"); });
            } catch (e) { try { status("could not add alias"); } catch (_e) {} }
            return;
          }
          // Not-connected SSH endpoint HINT node → never open/preview it (it's
          // not a real file). The explorer's onSelect passes only {name,path},
          // NOT data, so detect by the sentinel path suffix. Offer to connect.
          if (/(^|\/)__connect_hint__$/.test(String(file.path))) {
            try { if (typeof signInDialog === "function") signInDialog({}); else status("connect to an SSH host to browse it"); } catch (e) {}
            return;
          }
          // Virtual zip folder / error node → nothing to open.
          if (file.data && (file.data.zip || file.data.zipError)) return;
          // Archive MEMBER → open via the unified previewFile with the CLEAN
          // {archive}!{member} url (structured zipPath/zipEntry are the real abs
          // + in-archive path, free of __root/sep). Prevents the broken
          // "demo.zipmanifest.json" url + makes it a proper openable tab.
          if (file.data && file.data.zipMember) {
            if (file.data.zipPath && file.data.zipEntry) {
              previewFile(String(file.name).replace(/\s+\(.*\)$/, ""),
                          sshUrl(file.data.zipPath) + "!" + String(file.data.zipEntry).replace(/^\/+/, ""));
            } else { status("inside archive — Download the .zip to extract"); }
            return;
          }
          // GITLAB/GERRIT file — fetch+cache then open. The coords arrive EITHER
          // on file.data (local-tree virtual nodes) OR spread directly on `file`
          // (endpoint server-root nodes: the explorer passes only data.file, so
          // we stashed gitlabFetch/url/ref/repoPath there).
          var _glf = (file.data && file.data.gitlabFile) ? {
                        url: (file.data.gitlabLink || {}).url, ref: (file.data.gitlabLink || {}).ref || "",
                        kind: (file.data.gitlabLink || {}).kind || "gitlab", path: file.data.gitlabRepoPath
                     } : (file.gitlabFetch ? {
                        url: file.gitlabUrl, ref: file.gitlabRef || "", kind: file.gitlabKind || "gitlab", path: file.gitlabRepoPath
                     } : null);
          if (_glf && _glf.url) {
            var _isGerrit = (_glf.kind === "gerrit");
            status("fetching " + file.name + (_isGerrit ? " from Gerrit…" : " from GitLab…"));
            var _fep = _isGerrit ? "/v1/ws/gerrit/fetch" : "/v1/ws/gitlab/fetch";
            jpost(_fep, { url: _glf.url, path: _glf.path, ref: _glf.ref }).then(function (r) {
              if (r && r.j && r.j.ok) { try { openLocalFile(r.j.local_url); } catch (e) {} }
              else { status("fetch failed: " + ((r.j && r.j.error) || "")); }
            }).catch(function (e) { status("fetch failed: " + e.message); });
            return;
          }
          // The synthetic "(original)" leaf inside a derived-file group → open
          // the REAL original (strip the #__orig marker path + name suffix), NOT its rendered .htm twin.
          var previewOptions = file && (file.openOriginal || (file.data && file.data.derivedOriginalOf))
            ? { noTwinRedirect: true } : undefined;
          if (file && file.data && file.data.derivedOriginalOf) {
            var _of = {};
            for (var _k in file) { if (file.hasOwnProperty(_k)) _of[_k] = file[_k]; }
            _of.path = String(file.data.derivedOriginalOf);
            _of.name = String(file.name).replace(/\s*\(original\)\s*$/, "");
            try { _openOrHydrate(wsbe, _of, previewOptions); } catch (e) {}
            return;
          }
          // A TWIN group header: the stem's METADATA (read now, on demand) says which member to preview
          // (e.g. a recording -> the .mp4 itself, a converted deck -> its rendered .htm).
          if (file && file.data && file.data.twinMeta && typeof jpost === "function") {
            var _tdir = String(file.path || "").replace(/[^/]*$/, "");
            var _tfile = file;
            var _open = function (pick) {
              if (pick && pick !== _tfile.name) {
                var _m = { name: pick, path: _tdir + pick, data: { file: { name: pick, path: _tdir + pick } } };
                try { _openOrHydrate(wsbe, _m, { noTwinRedirect: true }); } catch (e) {}
              } else if (_tfile.data.derivedHtmlPath && !pick) {
                try { _openOrHydrate(wsbe, { name: _tfile.data.derivedHtmlName || _tfile.name, path: _tfile.data.derivedHtmlPath,
                                             data: { file: { name: _tfile.data.derivedHtmlName || _tfile.name, path: _tfile.data.derivedHtmlPath } } }); } catch (e) {}
              } else {
                var _fb = (_tfile && (_tfile.backendRef || _tfile.backend)) || wsbe;
                try { _openOrHydrate(_fb, _tfile, pick ? { noTwinRedirect: true } : undefined); } catch (e) {}
              }
            };
            var _turl = null, _tstem = _tfile.data.twinMeta.stem;
            try {   // the REAL folder of the original (the tree key carries a synthetic __rootN/ prefix)
              var _tbe = (_tfile.data && (_tfile.data.backendRef || _tfile.data.backend)) || wsbe;
              var _tabs = (_tbe && _tbe.absPath) ? _tbe.absPath(_tfile) : null;
              if (_tabs) _turl = String(_tabs).replace(/[^/]*$/, "") + ".metadata.pylon.json";
            } catch (e) { _turl = null; }
            if (!_turl) { _turl = _tfile.data.twinMeta.url; try { _turl = sshUrl(_turl); } catch (e) {} }
            _readTwinMetadata(_turl, jpost).then(function (r) {
              var t = null;
              try { var _doc = JSON.parse((r && r.j && r.j.text) || ""); t = (_doc && _doc.entries && _doc.entries[_tstem]) || null; }
              catch (e) { t = null; }
              _open(_twinPreviewMember(t, _tfile.data.pylonGroup));
            }).catch(function () { _open(_twinPreviewMember(null, _tfile.data.pylonGroup)); });
            return;
          }
          // A CONVERTED original GROUP HEADER (has co-located twins): clicking it
          // opens the rendered .htm twin instead of the binary (which the user
          // can't read inline). The .htm member node is the group's default view.
          if (file && file.data && file.data.derivedHtmlPath) {
            var _htm = { name: file.data.derivedHtmlName || file.name,
                         path: file.data.derivedHtmlPath,
                         data: { file: { name: file.data.derivedHtmlName || file.name,
                                         path: file.data.derivedHtmlPath } } };
            try { _openOrHydrate(wsbe, _htm); } catch (e) {}
            return;
          }
          // Plain file open — use the file's OWN backend (an SSH/instance
          // endpoint file is backed by its endpoint backend, not the local wsbe).
          var _fbe = (file && (file.backendRef || file.backend)) || wsbe;
          try { _openOrHydrate(_fbe, file, previewOptions); } catch (e) {}
        };
  }
