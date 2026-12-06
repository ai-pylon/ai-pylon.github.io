  function renderWorkspaceFolder(host) {
    _wfHost = host;
    // Expose a cross-module rebuild hook: a deep-link reveal (60_content.js) can
    // force a fresh build when the tree came up empty (built before self-FS
    // resolved). Clearing _wfShape makes _buildWorkspaceFolder re-run fully.
    try { state._rebuildWsFolder = function () { try { state._wfShape = null; if (_wfHost) renderWorkspaceFolder(_wfHost); } catch (e) {} }; } catch (e) {}
    if (!(window.AppUIFileExplorer && window.AppUIFileBackend)) {
      host.innerHTML = '<div class="ws-hint" style="padding:8px">File explorer unavailable.</div>'; return;
    }
    var sf = state.selfFs;
    if (!(sf && sf.enabled && sf.host && sf.workspace_dir)) {
      // self-FS not known yet → fetch status once, then build.
      _vfsStatusCached().then(function (r) {
        var d = (r && r.j) || {}; if (d.self_fs) state.selfFs = d.self_fs;
        if (d.self_endpoint && !state.selfEndpoint) { state.selfEndpoint = String(d.self_endpoint); state.selfHost = String(d.self_endpoint).replace(/^[a-z]+:\/\//i, "").split("/")[0].toLowerCase(); }
        _buildWorkspaceFolder(host);
      }).catch(function () { _buildWorkspaceFolder(host); });
      return;
    }
    _buildWorkspaceFolder(host);
  }
  function _buildWorkspaceFolder(host) {
    var sf = state.selfFs || {};
    if (!(sf.enabled && sf.host && sf.workspace_dir)) {
      host.innerHTML = '<div class="ws-hint" style="padding:10px;font-size:12px">' +
        'Workspace folder is unavailable (self-FS off).</div>'; return;
    }
    // Use the scheme-qualified SELF ENDPOINT (http://host:port) — NOT the bare
    // sf.host ("host:port" with no scheme). A bare-host vfs url
    // (vfs://host:port/…) fails backend resolution (vfs_url.reach can't classify
    // a scheme-less endpoint → "not a directory"/404) AND serializes into a
    // scheme-less ?vfs= deep link that can't be restored. The other trees
    // (30_workspace.js) already key off state.selfEndpoint; match them.
    var _selfEp2 = String((state && state.selfEndpoint) || sf.endpoint || ("http://" + sf.host)).replace(/\/+$/, "");
    var _host = String(sf.host).toLowerCase();   // kept only for the shape key
    var _wsAbs = String(sf.workspace_dir).replace(/\\/g, "/").replace(/^\/+/, "");  // c:/Users/.../workspace
    // Emit the COMPACT self-fs url: vfs://{drivepath} (e.g. vfs://C:/Users/…/RRP)
    // — NOT the verbose vfs://http://{self}:port/C:/… self-endpoint form. The
    // compact form is the canonical self-local url (vfs_url: reach=='fs'), it
    // round-trips, and — crucially — the backend's workspace-relative path
    // compare (_ws_rel_of_url / the ref-node merge) recognizes it, whereas the
    // verbose self-endpoint form slipped past that compare → references/links
    // were dropped from the listing. A drive path IS absolute + scheme-classifies
    // as self, so (unlike a bare host:port) it resolves fine. Fall back to the
    // endpoint form only for a non-drive workspace path (defensive).
    var _isDrivePath = /^[A-Za-z]:\//.test(_wsAbs) || _wsAbs.indexOf("//") === 0;
    var _pfx = _isDrivePath ? ("vfs://" + _wsAbs + "/")
                            : ("vfs://" + _selfEp2 + "/" + _wsAbs + "/");
    function _absOf(rel) {
      // already an absolute url (a node outside this workspace): never prefix it with the workspace root
      if (/^[a-z][a-z0-9+.-]*:\/\//i.test(String(rel || ""))) {
        try { if (_vfsurl && _vfsurl.toVfs) return _vfsurl.toVfs(String(rel)); } catch (e) {}
        return String(rel);
      }
      var u = _pfx + String(rel || "").replace(/^\/+/, "");
      // Normalize through the canonical compacter when available (idempotent;
      // folds any residual self-endpoint form → compact).
      try { if (_vfsurl && _vfsurl.toVfs) return _vfsurl.toVfs(u); } catch (e) {}
      return u;
    }
    // Shape: rebuild when host/workspace/connection/endpoint-set changes (or
    // forced via _wfShape=null). #23: include the volatile inputs the endpoint
    // roots derive from (connected host/user, instance list, links signature)
    // so a poll-driven re-render with NOTHING changed is a dedupe HIT (re-attach
    // the already-built tree element, zero network) instead of a full rebuild +
    // links fetch + local-root re-list. A real change still bumps the shape.
    var _epSig = "";
    try {
      _epSig = (state.host || "") + "~" + (state.user || "") + "~" + (state.vfs ? "c" : "g")
             + "~" + ((state.instances || []).join(",")) ;
      // link signature (cheap) from the browse-links cache peek, if present
      var _lp = (typeof _browseLinks !== "undefined" && _browseLinks.peek) ? _browseLinks.peek() : null;
      if (_lp) _epSig += "~" + _lp.map(function (l) { return (l.url || "") + (l.kind || ""); }).sort().join("|");
      // VIS/VFS providers + declared surfaces are ALSO endpoint roots, so a
      // change in them must bump the shape — otherwise a first build done before
      // the providers finished loading (cold start) freezes a partial root set
      // (the reported "only 1 of 6 VIS providers shows" bug): the shape stayed
      // equal so every later render was a dedupe HIT that re-attached the stale
      // tree and never re-fetched. Fold a cheap signature of the last-known
      // provider sets (from state, populated by the prior fetch) into the key.
      try {
        var _vp = (state._wfVisProviders || []).map(function (p) { return p.name; }).sort().join(",");
        var _fp = (_wfProviders || []).map(function (p) { return p.name; }).sort().join(",");
        _epSig += "~vis:" + _vp + "~vfs:" + _fp;
      } catch (e) {}
    } catch (e) {}
    var shape = _host + "|" + _wsAbs + "|" + _epSig;
    // DEDUPE HIT: the shape is unchanged and we have a live tree → just re-attach
    // its element (the explorer's own per-root storageKey keeps expansion state).
    if (_wfFe && state._wfShape === shape && _wfFeEl) {
      try {
        var _rs = state._wfRenderStats || (state._wfRenderStats = { hit: 0, rebuild: 0 });
        _rs.hit++;
      } catch (e) {}
      try { host.innerHTML = ""; host.appendChild(_wfFeEl); return; } catch (e) { /* fall through to rebuild */ }
    }
    try {
      var _rs2 = state._wfRenderStats || (state._wfRenderStats = { hit: 0, rebuild: 0 });
      _rs2.rebuild++;
    } catch (e) {}
    host.innerHTML = '<div id="wf-wrap" style="height:100%;display:flex;flex-direction:column">' +
      '<div id="wf-fe-host" style="flex:1 1 auto;min-height:0"></div>' +
      // FILTER/FIND toolbar at the BOTTOM (footer) — keeps the top free for the
      // tree. Top border (footer), flex:0 so it pins to the bottom.
      '<div id="wf-toolbar" style="flex:0 0 auto;display:flex;flex-wrap:nowrap;gap:4px;align-items:flex-start;padding:6px 8px;border-top:1px solid var(--border,#3f4147)">' +
      '</div>' +
      '</div>';
    // #23: the single wrapper is what the dedupe-HIT path re-attaches.
    try { _wfFeEl = host.querySelector("#wf-wrap"); } catch (e) { _wfFeEl = null; }
    var _wfToolbar = host.querySelector("#wf-toolbar");
    var _wfFindFn = function (q) {
      var root = String(workspaceRoot() || "").replace(/\/+$/, "");
      var sub = (state._wfCwd || "").replace(/^\/+|\/+$/g, "");
      var abs = sub ? (root + "/" + sub) : root;
      try { searchFolderDialog(sshUrl(abs), q); } catch (e) { try { searchFolderDialog(sshUrl(abs)); } catch (e2) {} }
    };
    var _wfFindOpts = {
      dirRel: function () { return (state._wfCwd || "").replace(/^\/+|\/+$/g, ""); },
      openRel: function (rel, isDir) {
        var root = String(workspaceRoot() || "").replace(/\/+$/, "");
        var abs = root + "/" + String(rel || "").replace(/^\/+/, "");
        try {
          if (isDir) {
            // Prefer root-agnostic goToPath (this is _wfFe → routePrefix
            // "wsfolder"); fall back to expandTo with the REAL relpath (the
            // single-root tree keys by real path now — no "__root0/" prefix).
            if (_wfFe && _wfFe.goToPath) _wfFe.goToPath("wsfolder/" + rel);
            else if (_wfFe && _wfFe.expandTo) _wfFe.expandTo(rel, { includeSelf: true });
          }
          else { previewFile(String(rel).split("/").pop() || rel, sshUrl(abs)); }
        } catch (e) {}
      }
    };
    try { _wfToolbar.appendChild(_collapsibleFilterBar(function () { var _o = Object.assign({}, _wfFindOpts || {}, { persistKey: "endpoint" }); return _treeFilterWidget(function () { return host.querySelector("#wf-fe-host"); }, _wfFindFn, _o); }, "endpoint", "bottom")); } catch (e) {}
    // (No toolbar refresh button — the Workspace ▸ "Refresh tree" menu action
    // already covers it; a second control here was redundant.)
    var feHost = host.querySelector("#wf-fe-host");

    // Self-FS backend scoped to the WORKSPACE dir (writable: the workspace is
    // always writable per the backend _can_write). list/read/mkdir/write/rename/
    // delete all go through the canonical self-host url under the workspace.
    var wsbe = _createScopedWorkspaceBackend({ state, BASE, fetch, _vfsListFetch, _host, _absOf, _vfsWriteOps, _GLSRV_PFX, _wfGlGroupsAtRoot, _glHostOf, _nodeArchiveUrl, sshUrl, _mountKindIcon, _glTreeKey, _glTreeCache, _GL_TREE_TTL, _glTreePut, jpost,
      getLinks: function () { return _wfLinks; }, getLinksByDest: function () { return _wfLinksByDest; },
      asyncCache: window.AppUIAsyncCache
    });
    // ===== PHYSICAL-ENDPOINT Browse roots (native multi-root) ================
    // Browse shows SOURCES BY ENDPOINT at the root: 💻 local (the self-FS
    // workspace, backed by wsbe UNCHANGED — bare rels), each 🖥 SSH host, each 🦊
    // GitLab server, ⎇ Gerrit host, 🛰 remote-ws instance. Each is a REAL explorer
    // root with its OWN backend + routePrefix; the explorer namespaces children
    // under a synthetic __rootN key and hands each backend BARE rels — so there's
    // no path-prefix compounding (the trap the earlier virtual-node attempt hit).
    // A simple read-only vfs-url backend for a remote endpoint (ssh host / pod
    // instance): lists/reads via /v1/vfs/* with vfs urls built from a prefix.
    // ``reachable`` — when false (an SSH host with no live session), the root
    // tries ONE auto-connect (/v1/connect with NO key/password → the server
    // AUTO-DETECTS the key: ~/.ssh/config IdentityFile for the host, else
    // id_ed25519/id_ecdsa/id_rsa/…). If that stages a session, it lists; if it
    // still can't auth, it falls back to a '(sign in to browse)' hint node (no
    // retry-loop). ``sshHost``/``sshUser`` seed the auto-connect.
    var { _epVfsBackend, _localDriveBackend } =
      _createBrowseEndpointBackends({ BASE, fetch, _vfsListFetch, status, jpost, _vfsurl, _vfsWriteOps, _nodeArchiveUrl, sshUrl, asyncCache: window.AppUIAsyncCache });
    var _buildBrowseRoots = _createBrowseRootBuilder({ state, _wsAbs, _epVfsBackend, _localDriveBackend, loadProfiles, _accounts, _glHostOf, window, localStorage,
      getLinks: function () { return _wfLinks; }, getMounts: function () { return _wfMounts; },
      getSurfaces: function () { return _wfSurfaces; },
      getVisProviders: function () { return _wfVisProviders; }, _visBackend: _visBackend,
      _visGroupBackend: _visGroupBackend,
      getProviders: function () { return _wfProviders; },
      getTransports: function () { return _wfTransports; },
      getAliases: function () { return _wfAliases; }
    });

    // SSH MOUNTS (#6): map of mountRelPath -> target url (vfs://ssh://host2/abs)
    // discovered from the listing overlay (entries with refKind==='ssh'). Used by
    // wsSelfBackend.list/read/absPath to reroute a path UNDER an ssh mount to its
    // host2 target (mirrors the gitlab/gerrit link reroute). Module-scoped on the
    // host so it survives re-lists within this render.
    if (!state._sshMounts) state._sshMounts = {};
    if (!state._sshFileMounts) state._sshFileMounts = {};

    // Load the gitlab + gerrit links (for the overlay) THEN build the explorer.
    // #16: go through the CACHED _browseLinks (in-memory + sessionStorage, short
    // TTL) instead of re-fetching /v1/ws/gitlab/links + /v1/ws/gerrit/links on
    // EVERY render. On a cache hit this resolves synchronously-fast with NO
    // network, so a re-render while the endpoint roots are collapsed issues only
    // the local-root list (zero endpoint calls); a cold first build fetches once.
    // #18: PARALLELIZE the shell's pre-build fetches. Previously links resolved
    // FIRST, then the mounts fetch fired serially, then the explorer built — so
    // first paint waited on the sum of both round-trips. Now fire the links
    // fetch AND the /v1/apps/file/vfs/mounts fetch TOGETHER (Promise.all) since
    // _buildBrowseRoots reads BOTH _wfLinks and _wfMounts; the explorer builds
    // once both settle. Each branch is independently fault-tolerant (a failure
    // just yields an empty list for that source).
    var _linksP = (typeof _browseLinks !== "undefined" && _browseLinks.get
      ? _browseLinks.get()
      : Promise.all([
          jpost("/v1/ws/gitlab/links", {}).then(function (r) { return ((r && r.j && r.j.links) || []).map(function (l) { l.kind = "gitlab"; return l; }); }).catch(function () { return []; }),
          jpost("/v1/ws/gerrit/links", {}).then(function (r) { return ((r && r.j && r.j.links) || []).map(function (l) { l.kind = "gerrit"; return l; }); }).catch(function () { return []; })
        ]).then(function (both) { return both[0].concat(both[1]); })
    ).then(function (links) {
      _wfLinks = links || [];
      _wfLinksByDest = _indexLinksByDest(_wfLinks);
    }).catch(function () { _wfLinks = []; _wfLinksByDest = {}; });
    // file/vfs ops are CROSS-APP: they live at the HOST ROOT (/v1/apps/file/vfs/*),
    // NOT under the workspace mount — so they must be called host-root-relative,
    // NOT via jpost() (which BASE-prefixes with /apps/knowledge/workspace → the
    // workspace's own ASGI mount, which has no such route → 405). Same reason +
    // fix as VIS's _visPost (16_vis_endpoints.js). Returns {ok,status,j}.
    function _vfsPost(op, body) {
      return fetch("/v1/apps/file/vfs/" + op, {
        method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}),
      }).then(function (r) {
        return r.json().then(function (j) { return { ok: r.ok, status: r.status, j: j }; },
                             function () { return { ok: false, status: r.status, j: {} }; });
      }).catch(function () { return { ok: false, status: 0, j: {} }; });
    }
    // #24: the provider/transport/alias group fetches are stable across a
    // re-render (they change only when a mount/alias is added) — but
    // _buildBrowseRoots runs on every poll/re-render, re-issuing all three
    // endpoint calls each time. Memoize them per session with a short TTL so a
    // plain re-render issues ZERO endpoint calls (mirrors _browseLinks). A
    // mutation path (mount/alias add/remove) calls _vfsGroupCacheBust() to force
    // a refetch on the next build.
    var _VFS_GROUP_TTL = 15000;   // ms
    window._vfsGroupCache = window._vfsGroupCache || {};
    function _vfsPostCached(op, body) {
      try {
        var c = window._vfsGroupCache[op];
        if (c && (Date.now() - c.t) < _VFS_GROUP_TTL) return Promise.resolve(c.v);
      } catch (e) {}
      var _early = null;
      try { _early = op === "providers" && window.__wsEarlyTake && window.__wsEarlyTake("vfs.providers"); } catch (e) {}
      return (_early || _vfsPost(op, body)).then(function (r) {
        try { window._vfsGroupCache[op] = { t: Date.now(), v: r }; } catch (e) {}
        return r;
      });
    }
    // exposed so a mount/alias mutation can invalidate the group cache.
    try { window._vfsGroupCacheBust = function () { try { window._vfsGroupCache = {}; } catch (e) {} }; } catch (e) {}
    var _mountsP = _vfsPost("mounts", {})
      .then(function (r) { _wfMounts = (r && r.j && r.j.mounts) || []; })
      .catch(function () { _wfMounts = []; });
    // VFS_PROVIDERS #4: the live app:// providers (file/vfs.providers) — every
    // app that declares a manifest vfs_provider block — fetched in PARALLEL with
    // links + mounts. Each becomes a browsable Endpoint root (handlers key on
    // `name`; a provider is enabled unless explicitly disabled). Fault-tolerant.
    var _provsP = _vfsPostCached("providers", {})
      .then(function (r) {
        var hs = (r && r.j && r.j.handlers) || [];
        _wfProviders = hs.filter(function (h) { return h && h.name && h.enabled !== false; });
      })
      .catch(function () { _wfProviders = []; });
    // Transport-plugin categories: the `vfs.transports` catalog op was REMOVED
    // (TODO #3 — the mnt:// write path is deprecated; aliases + ad-hoc https URLs
    // are the model now). The VFS.Transport group now shows only the kinds that
    // have an EXISTING (legacy, read-only) mount, derived from `_wfMounts`. New
    // references are added as aliases (the Alias group's "+ add alias"). Leave
    // `_wfTransports` empty — the roots builder unions mount kinds in itself.
    _wfTransports = [];
    var _transP = Promise.resolve();
    // ALIASES (vfs.alias_list) — named shorthands for any vfs url (a gitlab path,
    // a vis node, …). Each becomes a browsable root under the "Alias" group.
    var _aliasP = _vfsPostCached("alias_list", {})
      .then(function (r) { _wfAliases = (r && r.j && r.j.aliases) || []; })
      .catch(function () { _wfAliases = []; });
    // #9/#26: the declared workspace-surface catalog (tree_root / file_handler /
    // panel / action), fetched in PARALLEL with links + mounts. Cached by the
    // backend per registry version; a failure just means no declared surfaces.
    var _surfP = jget("/v1/ws/surfaces")
      .then(function (r) { _wfSurfaces = (r && r.j && r.j.ok) ? r.j : null; try { state._wfSurfaces = _wfSurfaces; } catch (e) {} })
      .catch(function () { _wfSurfaces = null; });
    // #13: per-link INDEX STATE for the Endpoint-tree badges — fetched in
    // PARALLEL (host-root op, bare name). Stashed into window.__wsLinkState as a
    // {linkName: stateEntry} map that _decorateLinkChild reads to stamp a
    // per-link code-index glyph (● embedded / ◐ symbols / ○ none). A failure
    // just means no badges (the tree is unaffected). Scoped to the active
    // workspace (no arg = current).
    var _linkStP = fetch("/v1/apps/knowledge/workspace_rag/link_index_state", {
        method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json" }, body: "{}" })
      .then(function (r) { return r.ok ? r.json() : {}; })
      .then(function (j) {
        var m = {};
        try { ((j && j.links) || []).forEach(function (s) { if (s && s.name) m[s.name] = s; }); } catch (e) {}
        try { window.__wsLinkState = m; state._wfLinkState = m; } catch (e) {}
        return m;
      })
      .catch(function () { try { window.__wsLinkState = {}; } catch (e) {} return {}; });
    // #42: the live VIS providers (knowledge/vis.providers), fetched in PARALLEL
    // with links + mounts + surfaces. Each becomes a browsable Endpoint root. A
    // failure just means no VIS roots (the rest of the tree is unaffected). We
    // ALSO fetch the VIS nodes linked into this workspace (workspace.vis_links)
    // so the AI sidebar's context can list them as its default nav scope (#42
    // part 3) and the citation-opener can resolve them (part 4).
    // workspace.vis_links feeds only the AI sidebar's nav scope (state._wfVisLinks), never a tree root, so it runs in
    // parallel but does NOT gate the explorer build (PROVIDERS_TODO #32: it intermittently took ~4.5 s and held the
    // whole Endpoint tree - and every VIS deep-link reveal - back that long). A HOST-ROOT op: called bare, not via jpost.
    fetch("/v1/apps/knowledge/workspace/workspace.vis_links", {
      method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json" }, body: "{}" })
      .then(function (r) { return r.ok ? r.json() : {}; })
      .then(function (j) { return _collectVisLinks((j && j.links) || []); })
      .catch(function () { try { state._wfVisLinks = []; } catch (e) {} return []; });
    var _visP = _visProvidersFetch();
    // auth_ssh saved-host registry — refresh the sync cache so the VFS.Transport
    // > ssh category lists the endpoints KNOWN TO platform/auth_ssh (not just the
    // local connect-profiles/accounts). Fault-tolerant; empty on failure.
    var _authSshP = new Promise(function (res) {
      try { _authSshHosts.refresh(function () { res(); }); } catch (e) { res(); }
    });
    // the badges must not hold the whole tree back: wait for them at most 600 ms (they took ~1.2 s; PROVIDERS_TODO #32)
    var _linkStGate = Promise.race([_linkStP, new Promise(function (res) { setTimeout(res, 600); })]);
    Promise.all([_linksP, _mountsP, _provsP, _transP, _aliasP, _surfP, _visP, _authSshP, _linkStGate]).then(function () {
      if (_wfFe && _wfFe.destroy) { try { _wfFe.destroy(); } catch (e) {} }
      // DEFENSIVE: prune a stale/poisoned expansion map BEFORE the explorer
      // restores it, so a bad persisted map can't flood expands → freeze.
      try { if (typeof _sanitizeTreeState === "function") _sanitizeTreeState("remote-ws-wsfolder-tree"); } catch (e) {}
      _wfFe = AppUIFileExplorer.create({
        container: feHost,
        ..._createExplorerHooks({ backend: wsbe, getExplorer: function () { return _wfFe; },
          reRender: function () { state._wfShape = null; if (_wfHost) { try { renderWorkspaceFolder(_wfHost); } catch (e) {} } },
          refDeps: { jget: jget, jpost: jpost, status: status, workspaceRoot: workspaceRoot, sshUrl: sshUrl, previewFile: previewFile } }),
        roots: (_lastBrowseRoots = _buildBrowseRoots()),
        storageKey: "remote-ws-wsfolder-tree",
        // EXPAND ONLY THE LAST-USED ROOT. On the FIRST build of the session we
        // start COLLAPSED so the explorer opens ONLY the roots whose `expanded`
        // flag is true — and `_rootExpanded` makes exactly ONE root expanded (the
        // last-used one, or the deep-link's owning root). Every other root + all
        // child folders stay collapsed; re-expanding merges back onto the user's
        // saved expansion (the explorer re-saves the snapshot), so a click
        // recovers prior sub-expansion. Subsequent in-session rebuilds pass false
        // so live navigation within the session is remembered.
        startCollapsed: (function () {
          try {
            if (state._wsfolderTreeBuilt) return false;        // only the first build
            state._wsfolderTreeBuilt = true;
            return true;                                        // first build → only the last-used root opens
          } catch (e) { return false; }
        })(),
        // A gitlab-link virtual folder expands via the gitlab backend; a gitlab
        // file fetches+caches then opens. Plain files open via the self-FS url.
        onExpandChildren: _createBrowseExpansion({ state, wsbe, _buildEpChildNode, _buildDerivedChildrenFromSiblings, _augmentZipChildren, _GLSRV_PFX, _wsWatchAdd, _applyIndexBadges, _groupDerivedChildren, jpost, _fileIconSafe, getExplorer: function () { return _wfFe; } }),
        onSelect: _createBrowseSelection({ wsbe, localStorage, signInDialog, status, previewFile, sshUrl, jpost, openLocalFile, _openOrHydrate, getRoots: function () { return _lastBrowseRoots; } }),
        onFolderSelect: _createBrowseFolderSelection({ wsbe, localStorage, sshUrl, _openFolderTable,
          getRoots: function () { return _lastBrowseRoots; }, setCwd: function (value) { state._wfCwd = value; } }),
      });
      // Right-click the EMPTY Browse-tree area → the config/management menu
      // (mount/download/add-source/folder/workspace/accounts), same as a root
      // right-click. _installTreeBgMenu is defined in 35_workspace2 (same IIFE).
      try {
        if (typeof _installTreeBgMenu === "function") _installTreeBgMenu(feHost, wsbe, {
          getRoots: function () { return _lastBrowseRoots || []; },
          folderExtras: true,
          reRender: function () { state._wfShape = null; if (_wfHost) { try { renderWorkspaceFolder(_wfHost); } catch (e) {} } }
        });
      } catch (e) {}
      // Expose the Browse/wsfolder explorer on `state` so cross-module callers
      // (e.g. 60_content.js _revealDerivedGroup, which runs on a deep-link open
      // where only THIS tree — not the Workspace-tab _wsFe — is built) can reach
      // the live tree to expand/select the converted-doc group.
      try { state._wfFe = _wfFe; } catch (e) {}
      // #20: expose a resolver that maps a vfs/ssh/gitlab url to the OWNING
      // Browse root's { prefix (routePrefix), rel } so a deep-link reveal can
      // `goToPath(prefix + "/" + rel)` on JUST that root — instead of a bare
      // expandTo(rel) that the multi-root tree tries against EVERY root (the
      // local root then resolves an ssh/gitlab path to vfs://C:/… → list-tree
      // 404 flood + the compounded vfs://C:/vfs://C: preview). Returns null when
      // no root owns the url (caller falls back / skips).
      try {
        state._wfRouteForUrl = _createBrowseUrlResolver({ getRoots: function () { return _lastBrowseRoots; } });
      } catch (e) {}
      // CACHE-FIRST tree-expansion sync (same model as the Browse tree): restore
      // from localStorage instantly, reconcile with the per-workspace server copy
      // async (open any server-remembered folders as catch-up), and debounce-save
      // local expand/collapse changes back to the server.
      try {
        if (typeof _treeStateSync === "object" && _treeStateSync) {
          var _tsKey2 = "remote-ws-wsfolder-tree";
          var _tsWs2 = String(_wsAbs || "") || null;
          // Keep saving expand/collapse changes back to the server, but DO NOT
          // re-open every remembered folder on load. Per the UX: endpoints +
          // folders start COLLAPSED; a node's saved expansion is restored only
          // when the USER expands it (the explorer's own per-root storageKey
          // restore handles that lazily). The old catch-up loop here eagerly
          // expandTo'd every persisted path across ALL roots — mass auto-expand
          // AND a /v1/vfs/list-tree 404 when a stale/endpoint path was replayed
          // through the wrong backend. Removed.
          _treeStateSync.watch(_tsKey2, _tsWs2);
          _treeStateSync.setWorkspace(_tsKey2, _tsWs2);
        }
      } catch (e) {}
      // --- Live file-watch: reflect file/folder create/delete/rename/modify in
      // the Workspace tree automatically. We track the dirs currently shown (the
      // root + expanded folders), tell the backend to WATCH them, and on a change
      // event scoped-refresh just that folder (no full rebuild, no lost scroll/
      // expansion). App-local SSE (/v1/ws/fs/events) so it works standalone too.
      try { _setupWsWatch(); } catch (e) { /* best-effort */ }
      // (No eager root prefetch: the Browse tree starts COLLAPSED — only the
      // node the user actually expands is listed, on demand. Hover-prefetch
      // below still warms a folder just before a likely click. Endpoints
      // (ssh/gitlab/…) list lazily via their own backends on expand.)
      // [#18] Prefetch a folder's children on HOVER. Local rows warm via the
      // local backend; #10: ENDPOINT rows warm via their OWN root backend,
      // resolved from the __rootN index against the roots we just built.
      try {
        var _browseRootsForHover = _lastBrowseRoots || [];
        _bindHoverPrefetch(feHost, wsbe, function (idx) {
          try { var r = _browseRootsForHover[idx]; return r && r.backend; } catch (e) { return null; }
        });
      } catch (e) {}
      state._wfShape = shape;
      // SELF-CORRECT the cold-start race: `shape` above was computed BEFORE this
      // build's provider fetch resolved, so if the providers only arrived now the
      // stored shape reflects an EMPTY/partial provider set. A subsequent render
      // would recompute a provider-inclusive shape, mismatch, and rebuild — but
      // nothing re-renders on its own once the fetch lands. So if the fetched VIS
      // provider set is non-empty and wasn't represented in `shape`, invalidate +
      // re-render ONCE (a one-shot guard prevents a loop) so all providers show.
      try {
        var _vpNow = (state._wfVisProviders || []).map(function (p) { return p.name; }).sort().join(",");
        if (_vpNow && shape.indexOf("~vis:" + _vpNow) < 0 && !state._wfVisRerender) {
          state._wfVisRerender = true;      // one-shot
          state._wfShape = null;
          if (_wfHost) setTimeout(function () { try { renderWorkspaceFolder(_wfHost); } catch (e) {} }, 0);
        }
      } catch (e) {}
    });
  }

