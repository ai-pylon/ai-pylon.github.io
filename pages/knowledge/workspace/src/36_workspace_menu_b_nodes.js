    function _realPath(n) {
      if (n && n.data && n.data.file && n.data.file.path) return n.data.file.path;
      return String((n && n.path) || "").replace(/^__root\d+\//, "");
    }
    var _realNode = { path: _realPath(node), data: (node && node.data) };
    var abs = "";
    try { abs = (be && be.absPath) ? be.absPath(_realNode)
                : (wsBackend && wsBackend.absPath ? wsBackend.absPath(_realNode) : _realNode.path); }
    catch (e) { try { abs = _realNode.path || ""; } catch (e2) { abs = ""; } }

    // ENDPOINT NODE GUARD: a node under a GitLab/Gerrit server root or an SSH/
    // instance endpoint is NOT a local/remote-FS folder — its abs is a repo url
    // / a vfs://ssh://… / a synthetic path. The FS-folder actions below (Register
    // as workspace, Folder summary, Index/Search, Reveal, Add-to-Workspace) would
    // POST that bad path → /v1/ws/workspace/add|set 400 + a bogus previewFile.
    // Detect such nodes and give them ONLY endpoint-appropriate actions (the
    // gitlab/gerrit Unmount handled by the _isRef block below; a repo file opens
    // via onSelect). A LOCAL self-FS or a CONNECTED-SSH workspace path is a real
    // folder → full actions.
    var _isEndpointNode = false;
    try {
      var _nbid = (be && be.__id) || "";
      // A connected-SSH WORKSPACE folder (backend vfs:wsfolder:/vfs:selffs:) is a
      // real browsable FS path, NOT an endpoint-to-link — don't let the abs-ssh
      // check below misclassify it. Only treat an ssh:// abs as an endpoint when
      // the backend is an ENDPOINT backend (vfs:ep:) or isn't a workspace/self FS.
      var _isWsFsBackend = /^vfs:(wsfolder|selffs|local):/.test(_nbid);
      _isEndpointNode = /^vfs:(ep|codesrv|gitlab|gerrit):/.test(_nbid)
        || !!(node && node.data && (node.data.gitlabLink || node.data.gitlabRepo || node.data.gitlabFile || node.data.gitlab))
        || !!(node && node.data && node.data.endpoint && node.data.endpoint !== "local")
        || (!_isWsFsBackend && /^(?:vfs:\/\/)?ssh:\/\//i.test(String(abs)))  // ep ssh://host/… folder
        || /^https?:\/\//.test(String(abs))              // a web/repo url, not an FS path
        || /#/.test(String(abs));                        // gitlab repo url with a #subpath (gitlabLinkBackend.absPath)
    } catch (e) { _isEndpointNode = false; }

    var items = [];
    // A LINK to something that is NOT a file tree — a VIS node (vis://…) or
    // another WORKSPACE (ws://… — searched together with this one) — gets its
    // own short menu: the generic file actions (git diff / run / rename /
    // move / delete …) don't apply to a citation or a workspace pointer.
    try {
      var _lnTgt = String((node && node.data && (node.data.target || node.data.origin || node.data.ref)) || "");
      var _lnKind = String((node && node.data && node.data.refKind) || "");
      var _lnIsVis = _lnKind === "vis" || /^vis:\/\//i.test(_lnTgt);
      var _lnIsWs = _lnKind === "workspace" || /^ws:\/\//i.test(_lnTgt);
      if (node && node.data && (node.data.ref || node.data.refKind || node.data.link) && (_lnIsVis || _lnIsWs)) {
        var _lnItems = [];
        var _copy = function (u) {
          try { (navigator.clipboard && navigator.clipboard.writeText) ? navigator.clipboard.writeText(u) : window.prompt("uri:", u); status("copied " + u); } catch (e) {}
        };
        if (_lnIsVis) {
          if (typeof previewFile === "function") {
            _lnItems.push({ label: "👁 Open", action: function () { try { previewFile(node.name || _lnTgt, _lnTgt); } catch (e) {} } });
          }
          _lnItems.push({ label: "🔗 Copy vis:// uri", action: function () { _copy(_lnTgt); } });
          if (typeof state._visSearch === "function") {
            _lnItems.push({ label: "🔎 Search here…", action: function () {
              var q = null; try { q = window.prompt("Search " + (node.name || _lnTgt) + " for:", ""); } catch (e) {}
              if (q && String(q).trim()) { try { state._visSearch(String(q).trim(), _lnTgt); } catch (e) {} }
            } });
          }
        } else {
          _lnItems.push({ label: "ℹ Linked workspace — questions on this workspace also search it", disabled: true });
          _lnItems.push({ label: "🔗 Copy ws:// uri", action: function () { _copy(_lnTgt); } });
        }
        _lnItems.push({ separator: true });
        _lnItems.push({ label: "✕ Remove link", danger: true, action: function () {
          jpost("/v1/ws/node/remove", { url: abs, files: false }).then(function (r) {
            if (r.ok || (r.j && r.j.ok)) { status("link removed"); try { _reRender(); } catch (e) {} }
            else status("remove failed: " + ((r.j && r.j.error) || r.status));
          }).catch(function (e) { status("remove failed: " + (e && e.message)); });
        } });
        _lnItems.exclusive = true;   // the explorer adds no file built-ins (AppUI file-explorer)
        return _lnItems;
      }
    } catch (e) { /* fall through to the general menu */ }
    if (_isEndpointNode) {
      // A GitLab/Gerrit repo or SSH/instance endpoint node — NOT an FS folder.
      // Offer only what applies: attach the (fetched) file/folder to chat. The
      // gitlab/gerrit Unmount is appended by the _isRef block below; repo files
      // open via onSelect (fetch+cache). No workspace/register/summary/reveal.
      // #7: let a GitLab/Gerrit REPO (or an SSH FOLDER) be referenced as a LINK
      // into the ACTIVE workspace — the logical-layer promise ("workspaces hold
      // links to physical sources, cached on open"). A repo pins via the
      // gitlab/gerrit link dialog (dest picker) prefilled with this repo's URL;
      // an SSH folder mounts via the SSH-mount dialog prefilled with this path.
      var _epLink = (node && node.data && node.data.gitlabLink) || null;
      var _epRepo = (node && node.data && node.data.gitlabRepo) || null;
      var _epKind = (node && node.data && node.data.refKind)
                    || (_epLink && _epLink.kind) || (_epRepo ? "gitlab" : "")
                    || (node && node.data && node.data.endpoint);
      if ((_epLink || _epRepo) && kind !== "file") {
        var _repoUrl = (_epLink && _epLink.url) || (_epRepo && _epRepo.url) || "";
        var _isGerritRepo = (_epKind === "gerrit") || (_epLink && _epLink.kind === "gerrit");
        if (_repoUrl) {
          // #7 "Link create": link THIS repo into a chosen workspace (RRP, …) as
          // a 🔗 child — pick the workspace in the dialog (default = active).
          items.push({ label: "🔗 Link into a workspace…", action: function () {
            try { linkEndpointToWorkspaceDialog(_repoUrl, _isGerritRepo ? "gerrit" : "gitlab",
                                                (node && node.name) || ""); }
            catch (e) { status("could not link: " + (e && e.message)); }
          } });
          items.push(_createAliasItem(_repoUrl, (node && node.name) || ""));
        }
      } else if (((node && node.data && node.data.endpoint === "ssh")
                  || /^(?:vfs:\/\/)?ssh:\/\//i.test(String(abs))) && kind === "folder") {
        // #7 "Link create": an SSH remote FOLDER → link it into a chosen
        // workspace (e.g. vfs://ssh://host/repo/… → RRP) as a 🔗 child. `abs` is
        // the full vfs://ssh://host/abs url of the clicked folder. Detect SSH by
        // EITHER node.data.endpoint OR the abs url scheme (the latter is robust
        // even if the explorer drops the entry's data on the node it passes here
        // — the reported "no menu item on an SSH folder" case).
        items.push({ label: "🔗 Link into a workspace…", action: function () {
          try { linkEndpointToWorkspaceDialog(abs, "ssh", (node && node.name) || ""); }
          catch (e) { status("could not link: " + (e && e.message)); }
        } });
        items.push(_createAliasItem(abs, (node && node.name) || ""));
      } else if (/^vfs:\/\/alias:\/\/[^/]+\/?$/i.test(String(abs))) {
        // An ALIAS (a named location — what replaced mounts): link it into a
        // workspace as-is (the link follows the alias if its target moves).
        // The alias ROOT gets an exclusive menu: its file built-ins would act on
        // the TARGET (Delete folder would delete what the alias points at);
        // "Remove alias" drops only the name. Folders inside keep normal menus.
        var _alName = String(abs).replace(/^vfs:\/\/alias:\/\//i, "").replace(/\/+$/, "");
        var _alUrl = String(abs).replace(/\/+$/, "");
        var _alItems = [
          { label: "🔗 Link into a workspace…", action: function () {
            try { linkEndpointToWorkspaceDialog(_alUrl, "alias", _alName); }
            catch (e) { status("could not link: " + (e && e.message)); }
          } },
          { label: "📋 Copy alias url", action: function () {
            try { (navigator.clipboard && navigator.clipboard.writeText) ? navigator.clipboard.writeText(_alUrl) : window.prompt("alias url:", _alUrl); status("copied " + _alUrl); } catch (e) {}
          } },
          { separator: true },
          { label: "✕ Remove alias (keeps the target)", danger: true, action: function () {
            var ok = false;
            try { ok = window.confirm("Remove the alias '" + _alName + "'?\n\nOnly the name goes — the location it points at is not touched. Workspace links that use vfs://alias://" + _alName + " stop resolving."); } catch (e) { ok = false; }
            if (!ok) return;
            fetch("/v1/apps/file/vfs/alias_remove", {
              method: "POST", credentials: "same-origin",
              headers: { "Content-Type": "application/json", "X-Confirm": "true" },
              body: JSON.stringify({ name: _alName, confirm: true })
            }).then(function (r) { return r.json(); }).then(function (j) {
              if (j && j.ok) { status("alias " + _alName + " removed"); try { if (typeof _refreshTreesAfterMount === "function") _refreshTreesAfterMount(); } catch (e) {} }
              else status("remove alias failed: " + ((j && (j.error || j._error)) || "?"));
            }).catch(function (e) { status("remove alias failed: " + (e && e.message)); });
          } }
        ];
        _alItems.exclusive = true;
        return _alItems;
      }
      // 🌿 GIT REPO on a REMOTE endpoint folder: offer branch/checkout too (the
      // backend runs git over SSH).
      if (kind === "folder") {
        _pushGitItem(items, (node && node.data && node.data.gitTarget)
                     || ((node && node.data && node.data.isGit) ? abs : null), (node && node.name));
      }
      if (typeof attachWorkspacePath === "function") {
        items.push({ label: "📎 Attach to chat", action: function () { try { attachWorkspacePath(abs); } catch (e) {} } });
      items.push({ label: "💬 Use as chat context", action: function () { try { useAsChatContext(abs, kind); } catch (e) {} } });
      }
    } else if (kind === "folder") {
      // Treat every folder uniformly via the shared builder (Add/Attach/Summary/
      // Index/Search/Reveal). opts.folderExtras gates Index/Search — honor it by
      // only appending those when requested.
      // #6b: a folder that IS a workspace (has a .pylon-ws marker — flagged by
      // the backend listing, local OR remote) gets a one-click 'Open as
      // workspace' at the TOP: register it + set it active in a single action,
      // so the Workspace tab then shows it as a logical root.
      var _isWsFolder = !!(node && node.data && node.data.isWorkspace);
      if (_isWsFolder) {
        items.push({ label: "🗂 Open as workspace", action: function () {
          var _nm = String(abs || "").replace(/[\\/]+$/, "").split(/[\\/]/).pop() || "workspace";
          status("opening " + _nm + " as workspace…");
          jpost("/v1/ws/workspace/add", { path: abs, name: _nm }).then(function (r) {
            if (!(r.ok && r.j && r.j.ok)) { status("open-as-workspace failed: " + ((r.j && r.j.error) || r.status)); return; }
            jpost("/v1/ws/workspace/set", { path: abs }).then(function (r2) {
              if (r2.ok && r2.j && r2.j.ok) {
                status("workspace → " + _nm);
                state._wsRegistry = null; state._wsFeShape = null; state._wsfolderShape = null;
                try { if (typeof _browseLinks !== "undefined" && _browseLinks.invalidate) _browseLinks.invalidate(); } catch (e) {}
                _reRender();
                try { if (state._wsHost) renderWorkspace(state._wsHost); } catch (e) {}
                try { if (typeof _wfHost !== "undefined" && _wfHost) renderWorkspaceFolder(_wfHost); } catch (e) {}
              } else {
                var _code = (r2.j && r2.j.code) || "";
                status(_code === "bogus_ws_path" ? "can't open that as a workspace (not a local folder)"
                                                 : ("set-workspace failed: " + ((r2.j && r2.j.error) || r2.status)));
              }
            }).catch(function (e) { status("set-workspace failed: " + (e && e.message)); });
          }).catch(function (e) { status("open-as-workspace failed: " + (e && e.message)); });
        } });
      }
      items.push({ label: "➕ Add to Workspace", action: function () { try { addToWorkspace(abs, "dir"); } catch (e) {} } });
      items.push({ label: "📎 Attach to chat", action: function () { try { attachWorkspacePath(abs); } catch (e) {} } });
      items.push({ label: "💬 Use as chat context", action: function () { try { useAsChatContext(abs, kind); } catch (e) {} } });
      items.push({ label: "📊 Folder summary", action: function () { try { _openFolderTable(sshUrl(abs), (node && node.name) || "folder"); } catch (e) {} } });
      // 🌿 GIT REPO: a folder flagged is_git (local git repo) OR an ssh/path dir
      // LINK that carries a gitTarget (its remote target is browsed for git).
      var _gitUrl = (node && node.data && node.data.gitTarget)
                    || ((node && node.data && node.data.isGit) ? sshUrl(abs) : null);
      _pushGitItem(items, _gitUrl, (node && node.name));
      if (opts.folderExtras) {
        if (typeof indexFolder === "function") items.push({ label: "🔎 Index this folder", action: function () { try { indexFolder(sshUrl(abs)); } catch (e) {} } });
        if (typeof searchFolderDialog === "function") items.push({ label: "🔍 Search this folder…", action: function () { try { searchFolderDialog(sshUrl(abs)); } catch (e) {} } });
      }
      // #64: a FILE-NATIVE PROVIDER node (vfs://app://<provider>/<path>) can be
      // LINKED into the active workspace as a provider mount — the retrieval
      // fan-out (#62) then queries it for context. Mirrors the VIS 'Link into
      // workspace…' action (36_workspace_menu.js) but for the vfs:// provider
      // case: write a kind:link {link_kind:provider, target:<this url>} via
      // workspace_rag.link_add. Detect by the vfs://app:// scheme on the node url.
      try {
        var _purl = String(sshUrl(abs) || abs || "");
        if (/^vfs:\/\/app:\/\//i.test(_purl)) {
          items.push({ label: "📌 Link into workspace…", action: function () {
            var _nm = (node && node.name) || _purl.replace(/\/+$/, "").split("/").pop() || "provider";
            status("linking " + _nm + " into the workspace…");
            fetch("/v1/apps/knowledge/workspace_rag/link_add", {
              method: "POST", credentials: "same-origin",
              headers: { "Content-Type": "application/json", "X-Confirm": "true" },
              body: JSON.stringify({ name: _nm, target: _purl, link_kind: "provider", confirm: true })
            }).then(function (r) { return r.json(); }).then(function (j) {
              if (j && j.ok) { status("linked " + _nm); try { _reRender(); } catch (e) {} }
              else { status("link failed: " + ((j && (j._error || j.error)) || "error")); }
            }).catch(function (e) { status("link failed: " + (e && e.message)); });
          } });
        }
      } catch (e) { /* best-effort */ }
    } else {
      items.push({ label: "➕ Add to Workspace", action: function () { try { addToWorkspace(abs, "file"); } catch (e) {} } });
      items.push({ label: "📎 Attach to chat", action: function () { try { attachWorkspacePath(abs); } catch (e) {} } });
      items.push({ label: "💬 Use as chat context", action: function () { try { useAsChatContext(abs, kind); } catch (e) {} } });
      // 🔀 GIT DIFF vs HEAD for a file inside a git repo. Uses the file's own
      // directory as `git -C` (git searches upward for the repo) and the bare
      // filename as the pathspec. Offered always; the dialog reports cleanly if
      // the file isn't tracked / not in a repo.
      try {
        var _dabs = String(abs || "");
        var _slash = Math.max(_dabs.lastIndexOf("/"), _dabs.lastIndexOf("\\"));
        if (_slash > 0 && typeof _gitDiffFile === "function") {
          var _dDir = _dabs.slice(0, _slash);
          var _dName = _dabs.slice(_slash + 1);
          items.push({ label: "🔀 Show git diff", action: function () {
            try { _gitDiffFile(sshUrl(_dDir), _dName); } catch (e) {}
          } });
        }
      } catch (e) {}
      // can live under a Workspace root (Workspace tab) AND under the (local)
      // Endpoint root — reveal in whichever tree the user isn't in. Uses the
      // existing reveal helpers (self-FS → _revealOpenFileInWorkspace for the
      // Workspace tree; _wfFe.goToPath for the Endpoint tree).
      try {
        var _revUrl = sshUrl(abs);
        var _isSelfFs = /^vfs:\/\/[A-Za-z]:\//i.test(_revUrl) || !/^(?:vfs:\/\/)?(?:ssh|gitlab|gerrit|https?):\/\//i.test(_revUrl);
        if (_isSelfFs && typeof _revealOpenFileInWorkspace === "function") {
          items.push({ label: "👁 Reveal in Workspace tree", action: function () {
            try { if (typeof _revealInWorkspaceTree === "function") _revealInWorkspaceTree(_revUrl); } catch (x) {}
          } });
        }
        items.push({ label: "👁 Reveal in Endpoint tree", action: function () {
          try { if (state.shell && state.shell.activateLeftTab) state.shell.activateLeftTab("browse"); } catch (x) {}
          setTimeout(function () {
            try {
              if (typeof state._wfRouteForUrl === "function" && state._wfFe && state._wfFe.goToPath) {
                var _r = state._wfRouteForUrl(_revUrl);
                if (_r) { state._wfFe.goToPath(String(_r.prefix || "").replace(/\/$/, "") + "/" + String(_r.rel || ""), { quiet: true }); return; }
              }
              // Self-FS fallback: reveal under the (local) "wsfolder" root.
              var _rel = _revUrl.replace(/^(?:vfs:\/\/)?[A-Za-z]:\//i, "").replace(/^(?:vfs|ssh):\/\/[^/]+\//i, "").replace(/^\/+/, "");
              if (_rel && state._wfFe && state._wfFe.goToPath) state._wfFe.goToPath("wsfolder/" + _rel, { quiet: true });
            } catch (x) {}
          }, 200);
        } });
      } catch (e) {}
      // 🔎 SELECTIVE INDEX: index THIS file into the workspace index (md/json/txt
      // directly; office/pdf converted to md). Offered only for indexable types
      // (not .htm/.html — the md twin is indexed instead — nor raw/binary).
      if (opts.folderExtras && typeof indexFile === "function") {
        var _ixName = String((node && node.name) || abs || "");
        var _ixExt = (_ixName.lastIndexOf(".") >= 0 ? _ixName.slice(_ixName.lastIndexOf(".") + 1) : "").toLowerCase();
        if (/^(json|md|markdown|txt|pptx?|pptm|docx?|docm|pdf|xlsx?|xlsm|xlsb|xltx|xltm|xls|pps|ppsx)$/.test(_ixExt)) {
          items.push({ label: "🔎 Index this file", action: function () { try { indexFile(sshUrl(abs)); } catch (e) {} } });
        }
      }
    }
    if (kind === "file" && typeof extractLinksDialog === "function") {
      items.push({ label: "🔗 Extract links", action: function () { try { extractLinksDialog(abs); } catch (e) {} } });
    }
    // NEXT5 #14: structural navigation of an indexed document (workspace_rag
    // .outline / .neighbors — read-only). Offered for workspace files only.
    if (kind === "file" && !_isEndpointNode && typeof _wsOutlineDialog === "function") {
      items.push({ label: "📑 Outline", action: function () { try { _wsOutlineDialog(abs); } catch (e) {} } });
      items.push({ label: "🔀 Related", action: function () { try { _wsRelatedDialog(abs); } catch (e) {} } });
    }
    _appendConversionTreeActions({ items, kind, abs, node, _COLOCATE_EXT, _rendererOpts, _urlTemplate, sshUrl, status, jpost, _twinCache, _revealTwinGroup, state, previewFile, _convSaveSeen, _reRender });
    // #11 / #12: "Preview with ..." (a group row) / "Group these as twins" (a loose same-stem file)
    _appendTwinTreeActions(items, node, kind, abs, { sshUrl: sshUrl, status: status, twinInfo: opts.twinInfo, refreshFolder: opts.refreshFolder });
    _appendDesktopTreeActions({ items, isSelfFs, kind, node, abs, jpost, status });
    // Sharing is a REMOTE (Linux ACL) feature — real Workspace only.
    if (!isLocal && !isSelfFs && state.vfs && typeof shareDialog === "function") {
      items.push({ label: "🔗 Share…", action: function () { try { shareDialog(node, abs); } catch (e) {} } });
    }
    // Config/management actions (shared across both trees + the root menu).
    items.push({ separator: true });
    var _fOrigin = "";
    try { _fOrigin = (node && node.data && node.data.origin) ? node.data.origin : ""; } catch (e) {}
    _pushConfigItems(items, _fOrigin);
    // REMOVE A REFERENCE/MOUNT NODE (chat link, docstore/http/wiki/gitlab/gerrit
    // pointer, mount). A plain file-delete only removes the FILE (a no-op for a
    // phantom ref with no bytes on disk), leaving the node in the .pylon-ws DB
    // so it reappears in the tree ("cannot be removed"). This routes to
    // /v1/ws/node/remove which drops the NODE (+ its manifest source). Shown for
    // any node the list marked as a ref/link/mount.
    var _isRef = false;
    try { _isRef = !!(node && node.data && (node.data.ref || node.data.link || node.data.mount || node.data.refKind)); } catch (e) {}
    if (_isRef) {
      var _refCached = !!(node && node.data && node.data.cached);
      items.push({ separator: true });
      // 🌿 GIT on a LINK: an ssh/path folder link may point at a git repo (e.g.
      // the `ebb` SSH folder linked into RRP). Offer branch/checkout against the
      // ref's TARGET url (the real vfs://ssh://…/repo), not the local mount-point
      // path (which has no .git on disk). The dialog reports cleanly if the
      // target turns out not to be a repo.
      try {
        var _refKind0 = (node && node.data && node.data.refKind) || "";
        var _refTgt0 = (node && node.data && (node.data.gitTarget || node.data.target || node.data.origin)) || "";
        if ((_refKind0 === "ssh" || _refKind0 === "path") && _refTgt0) {
          var _gturl = String(_refTgt0);
          if (/^ssh:\/\//i.test(_gturl)) _gturl = "vfs://" + _gturl;
          _pushGitItem(items, _gturl, (node && node.name));
        }
      } catch (e) {}
      // PROVIDERS_NEXT #16: WHAT IS NEXT TO THIS LINK - the files / folders beside the link in the workspace
      // folder, its other links and the groups that name it (workspace.neighbors over the link registry).
      try {
        var _nbTgt = String((node && node.data && (node.data.target || node.data.origin || node.data.gitTarget)) || "");
        if (_nbTgt) items.push({ label: "🧭 Next to this link…", action: function () { _wsShowLinkNeighbors(node && node.name, _nbTgt); } });
      } catch (e) {}
      // #13: INDEX THIS LINK — a code-role link (a repo pinned into the
      // workspace) can be (re)indexed into its code:<repo> symbol index with one
      // click, instead of the user running workspace_rag.reindex_code_links by
      // hand. Offered when the link is a repo-ish code link (role=code, or an
      // ssh/path/gitlab/gerrit ref whose target looks like a repo). Scopes the
      // sweep to THIS link by name (include_links=[name]) so it doesn't rebuild
      // every linked repo. Long-running → runs as a work_runner op job when the
      // runner is present, else a direct confirmed call.
      try {
        var _lrole = (node && node.data && (node.data.role
                      || (node.data.link && node.data.link.role))) || "";
        var _lkind = (node && node.data && node.data.refKind) || "";
        var _repoish = (_lrole === "code") || _lkind === "gitlab" || _lkind === "gerrit"
                       || ((_lkind === "ssh" || _lkind === "path")
                           && /\/repo\/|\.git$/i.test(String(_refTgt0 || "")));
        var _lname = (node && (node.name || (node.data && node.data.link && node.data.link.name))) || "";
        if (_repoish && _lname) {
          items.push({ label: "🔎 Index this link (code symbols)", action: function () {
            status("indexing link " + _lname + "… (ctags + embed; may take a while)");
            fetch("/v1/apps/knowledge/workspace/workspace.code.reindex_links", {
              method: "POST", credentials: "same-origin",
              headers: { "Content-Type": "application/json", "X-Confirm": "true" },
              body: JSON.stringify({ include_links: [_lname], confirm: true })
            }).then(function (r) { return r.json(); }).then(function (j) {
              if (j && j.ok) {
                var _n = (j.results || []).length || (j.indexed || 0);
                status("indexed link " + _lname + (_n ? (" (" + _n + " repo" + (_n === 1 ? "" : "s") + ")") : ""));
              } else {
                status("index link failed: " + ((j && (j._error || j.error)) || "error"));
              }
            }).catch(function (e) { status("index link failed: " + (e && e.message)); });
          } });
        }
      } catch (e) { /* best-effort */ }
      // #8: a GITLAB/GERRIT LINK (a pinned repo) has its OWN unlink route
      // that drops the persisted link by NAME (cleaner than node/remove, which
      // keys by path). Offer "Remove link" directly on the 🔗 node so the
      // user doesn't have to open Manage-sources/Accounts. Detect by refKind OR a
      // carried gitlabLink/gitlabRepo.
      var _glLink = (node && node.data && (node.data.gitlabLink || node.data.gitlabRepo)) || null;
      var _glKind = (node && node.data && node.data.refKind) || (_glLink ? "gitlab" : "");
      if (_glLink || _glKind === "gitlab" || _glKind === "gerrit") {
        var _unlinkEp = (_glKind === "gerrit") ? "/v1/ws/gerrit/unlink" : "/v1/ws/gitlab/unlink";
        var _glName = (_glLink && (_glLink.name || _glLink.path)) || (node && node.name) || "";
        items.push({ label: "✕ Remove link", danger: true, action: function () {
          jpost(_unlinkEp, { name: _glName }).then(function (r) {
            if (r.ok || (r.j && r.j.ok)) {
              status("unmounted " + _glName);
              try { if (typeof _refreshTreesAfterMount === "function") _refreshTreesAfterMount(); else _reRender(); } catch (e) {}
            } else { status("unmount failed: " + ((r.j && r.j.error) || r.status)); }
          }).catch(function (e) { status("unmount failed: " + (e && e.message)); });
        } });
      }
      items.push({ label: "🗑 Remove from workspace", danger: true, action: function () {
        // If a real file was materialized, offer to delete it too; a pure
        // phantom (no bytes) just drops the node.
        var _delFiles = false;
        if (_refCached) {
          try { _delFiles = window.confirm("Also delete the downloaded file from disk?\n\nOK = remove the link AND the file.\nCancel = remove only the link (keep the file)."); } catch (e) { _delFiles = false; }
        }
        jpost("/v1/ws/node/remove", { url: abs, files: _delFiles }).then(function (r) {
          if (r.ok || (r.j && r.j.ok)) { status("removed from workspace"); try { _reRender(); } catch (e) {} }
          else { status("remove failed: " + ((r.j && r.j.error) || r.status)); }
        }).catch(function (e) { status("remove failed: " + (e && e.message)); });
      } });
    }
    return items;
  }
