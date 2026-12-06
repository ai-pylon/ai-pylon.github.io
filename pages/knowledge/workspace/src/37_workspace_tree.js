  var _workspaceTreeReveal = _createWorkspaceTreeReveal({state: state,
    reveal: function (path) {
      if (typeof _revealOpenFileInWorkspace === "function") return _revealOpenFileInWorkspace(path);
    }
  });
  function renderWorkspace(host) {
    state._wsHost = host;
    // The explorer libs are required; the SSH credential is NOT — when not
    // connected we still show the pod-local GUEST scratch + shared COMMON roots
    // (both work with no remote). The remote Workspace root is added only once a
    // credential exists.
    if (!(window.AppUIFileExplorer && window.AppUIFileBackend && AppUIFileBackend.vfs)) {
      try { (window.AppUILogger?.console('knowledge/workspace') || console).warn("[folder-drop] renderWorkspace: explorer libs NOT loaded (" +
        "AppUIFileExplorer=" + !!window.AppUIFileExplorer + " AppUIFileBackend=" +
        !!window.AppUIFileBackend + ") → tree + drop NOT installed yet"); } catch (e) {}
      if (!state._wsFeEl) host.innerHTML = '<div class="ws-hint" style="padding:8px">Loading…</div>';
      return;
    }
    // Dedupe: shape includes connected-state so it rebuilds on connect/disconnect.
    // NORMALIZE the workspace path in the key (forward slashes, no trailing slash,
    // lowercased) so the SAME folder doesn't produce two shapes for one folder.
    var _wsRootKey = String(workspaceRoot() || "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
    var shape = (state.host || "") + "|" + (state.user || "") + "|" + _wsRootKey + "|" + (state.vfs ? "c" : "g") + "|" + ((state.selfFs && state.selfFs.enabled) ? "lf" : "");
    state._wsPendingShape = shape;   // buildWorkspaceTree stores THIS exact string

    // SINGLE-BUILD GATE: on a cold load the shape inputs (user/host, vfs g→c,
    // selfFs undefined→enabled, root default→selfFs.workspace_dir, the resolved
    // workspace) settle over several async steps — building on each flip caused
    // 2–4 rebuilds and made the deep-link reveal race a tree that kept getting
    // replaced. Defer the FIRST build until identity has SETTLED
    // (state._wsInputsReady, flipped at the end of initIdentity's status/admin
    // resolve). Until then show a one-time "Loading…" placeholder — NOT a build.
    // Once ready, the single post-settle render below builds exactly once. A tree
    // already built (reconnect/toggle re-render) is unaffected (skips the gate).
    if (!state._wsInputsReady && !state._wsFe) {
      try { if (!state._wsFeEl && host && !host.querySelector(".ws-gate-loading")) host.innerHTML = '<div class="ws-hint ws-gate-loading" style="padding:8px">Loading…</div>'; } catch (e) {}
      state._wsHost = host;   // remember the host so the settle-render can build here
      return;
    }

    // IN-FLIGHT GUARD FIRST: if a rebuild for this exact shape is already running,
    // skip entirely — do NOT fall into the HIT path, because during a build
    // state._wsFeEl already points at the NEW (still-detached, incomplete) tree,
    // and re-mounting it would show a half-built tree. The in-flight build's
    // atomic swap will mount the finished tree.
    if (state._wsBuildingShape === shape) {
      try { var sg = state._wsRenderStats || (state._wsRenderStats = { hit: 0, rebuild: 0 }); sg.hit++; } catch (e) {}
      return;
    }

    // HIT: the shape is unchanged and we have a live tree element. Re-attach it
    // WITHOUT wiping host first — wiping host.innerHTML unconditionally (as before)
    // briefly EMPTIED the tree on every render (tab-switch/poll), and if a prior
    // async build then completed into the wiped container the tree stayed empty
    // (the reported "sometimes removes, sometimes recovers"). So: if the live
    // element is already inside host, do NOTHING; if it exists but detached,
    // re-mount it in place (no empty gap).
    if (state._wsFe && state._wsFeShape === shape && state._wsFeEl) {
      // DEAD-INSTANCE GUARD: if the tracked explorer was already destroyed (its
      // DOM can linger but every row handler is a no-op → "tree not clickable
      // until refresh"), do NOT re-show it — fall through to a full REBUILD so a
      // fresh, live tree is built. (The destroy-after-swap + no-rebuild HIT
      // re-attach could otherwise re-mount a destroyed instance's dead rows.)
      var _dead = false;
      try { _dead = !!(state._wsFe.isDestroyed && state._wsFe.isDestroyed()); } catch (e) { _dead = false; }
      if (_dead) {
        try { state._wsFe = null; state._wsFeShape = null; } catch (e) {}
      } else {
      try { var s = state._wsRenderStats || (state._wsRenderStats = { hit: 0, rebuild: 0 }); s.hit++; } catch (e) {}
      try {
        if (host.contains(state._wsFeEl)) { state._wsHost = host; }   // already mounted → no-op
        else {
          var _th = host.querySelector("#ws-tree-host");
          if (!_th) { host.innerHTML = '<div id="ws-tree-host" style="height:100%"></div>'; _th = host.querySelector("#ws-tree-host"); }
          else { try { _th.innerHTML = ""; } catch (e) {} }
          _th.appendChild(state._wsFeEl);
        }
      } catch (e) {}
      _workspaceTreeReveal.pending(state._wsFe, false);
      return;
      }
    }

    // REBUILD.
    state._wsBuildingShape = shape;
    try { var s2 = state._wsRenderStats || (state._wsRenderStats = { hit: 0, rebuild: 0 }); s2.rebuild++; } catch (e) {}
    // DON'T wipe host now. Build the new tree into a DETACHED treeHost and swap
    // it into host ATOMICALLY only when it's ready (buildWorkspaceTree does the
    // swap). The OLD tree stays visible during the async build → no empty gap
    // (the "sometimes removes" flash). Host is a STABLE per-tab panel (AppUI
    // renders each sidebar tab once), so the swap target never changes under us.
    var treeHost = document.createElement("div");
    treeHost.id = "ws-tree-host"; treeHost.style.height = "100%";
    state._wsSwapHostInto = host;
    // Defer destroying the OLD explorer until AFTER the swap (destroying it now
    // would blank the still-visible old tree during the async build). Stash it;
    // buildWorkspaceTree destroys it right after swapping the new tree in.
    state._wsPrevFe = (state._wsFe && state._wsFe.destroy) ? state._wsFe : null;
    _buildWorkspaceNow(treeHost);
    return;
  }
  // The actual build body — builds the explorer into the (detached) treeHost.
  // Does NOT destroy the old _wsFe here (the old tree must stay visible until the
  // atomic swap in buildWorkspaceTree; the deferred _wsPrevFe is destroyed there).
  var _workspaceTreePreparation = null;
  function _buildWorkspaceNow(treeHost) {
    if (!_workspaceTreePreparation) _workspaceTreePreparation = _createWorkspaceTreePreparation({
      state: state, refreshSources: refreshSources, jget: jget,
      vfsStatus: _vfsStatusCached, getGitlabLinks: function () { return _gitlabLinks; },
      build: buildWorkspaceTree
    });
    return _workspaceTreePreparation.prepare(treeHost);
  }
  function buildWorkspaceTree(treeHost) {
    var _backends = _createWorkspaceTreeBackends({
      state: state, BASE: BASE, listingCache: _getRemoteListingsCache(), _vfsListFetch: _vfsListFetch,
      _prefetchTake: _prefetchTake, _prefetchPending: _prefetchPending, _nodeArchiveUrl: _nodeArchiveUrl,
      sshUrl: sshUrl, _vfsWriteOps: _vfsWriteOps,
      _ensureSshSession: typeof _ensureSshSession === "function" ? _ensureSshSession : undefined,
      _wsGitCache: _wsGitCache, _wsGitProbe: typeof _wsGitProbe === "function" ? _wsGitProbe : undefined,
    });
    var remoteScopeBackend = _backends.remoteScopeBackend, selfWsBackend = _backends.selfWsBackend;
    var toolbar = document.createElement("div");
    state._wsTreeHost = treeHost;   // anchor for the degraded banner
    // ICON-ONLY buttons (full labels as tooltips) so all 5 FIT one ~33px row in
    // a narrow sidebar with NO scrollbar — the previous full-text buttons either
    // wrapped to 2 rows (outer vertical scroll) or needed overflow-x (horizontal
    // scroll); icons remove the width pressure entirely. Still a single row so
    // the tree's calc(100% - 33px) height holds. gap + centered.
    toolbar.style.cssText = "display:flex;flex-wrap:nowrap;gap:4px;align-items:center;" +
      "padding:6px 8px;border-bottom:1px solid var(--border,#3f4147)";
    var _bs = "font-size:14px;line-height:1;padding:3px 7px;flex:0 0 auto;cursor:pointer";
    toolbar.innerHTML = "";   // built below: filter widget
    // LAYOUT: flex column — the tree fills, the filter TOOLBAR sits at the
    // BOTTOM (a footer) to keep the top free for content. (feEl appended BEFORE
    // the toolbar so the toolbar renders last = at the bottom.)
    try { treeHost.style.display = "flex"; treeHost.style.flexDirection = "column"; treeHost.style.height = "100%"; treeHost.style.minHeight = "0"; } catch (e) {}
    var feEl = document.createElement("div"); feEl.style.cssText = "flex:1 1 auto;min-height:0;overflow:hidden"; treeHost.appendChild(feEl);
    // Toolbar is now a bottom footer: top border (not bottom), pinned by flex:0.
    try {
      toolbar.style.flex = "0 0 auto";
      toolbar.style.borderTop = "1px solid var(--border,#3f4147)";
      toolbar.style.borderBottom = "";
    } catch (e) {}
    treeHost.appendChild(toolbar);
    state._wsFeEl = feEl;
    // Filter widget (replaces the old 🔎 Search button): Filter = live name
    // filter of the visible tree; Find = full-text folder-index search.
    var _wsFind = function (q) {
      var root = String(workspaceRoot() || "").replace(/\/+$/, "");
      var sub = (state._cwd || "").replace(/^__root\d+\//, "").replace(/^\/+|\/+$/g, "");
      var abs = sub ? (root + "/" + sub) : root;
      if (abs) { try { searchFolderDialog(sshUrl(abs), q); } catch (e) { try { searchFolderDialog(sshUrl(abs)); } catch (e2) {} } }
      else status("no folder to search");
    };
    // The workspace-relative dir to scope Find name/text to (the current cwd, or
    // the workspace root). openRel opens a file hit (preview) / reveals a dir hit.
    var _wsFindOpts = {
      dirRel: function () { return (state._cwd || "").replace(/^__root\d+\//, "").replace(/^\/+|\/+$/g, ""); },
      openRel: function (rel, isDir) {
        var root = String(workspaceRoot() || "").replace(/\/+$/, "");
        var abs = root + "/" + String(rel || "").replace(/^\/+/, "");
        try {
          if (isDir) {
            // Prefer the root-agnostic goToPath (routePrefix "workspace"); fall
            // back to expandTo with the REAL relpath (single-root tree keys by
            // real path now — no "__root0/" prefix).
            if (state._wsFe && state._wsFe.goToPath) state._wsFe.goToPath("workspace/" + rel);
            else if (state._wsFe && state._wsFe.expandTo) state._wsFe.expandTo(rel, { includeSelf: true });
          } else {
            previewFile(String(rel).split("/").pop() || rel, sshUrl(abs));
          }
        } catch (e) {}
      }
    };
    try { toolbar.appendChild(_collapsibleFilterBar(function () { var _o = Object.assign({}, _wsFindOpts || {}, { persistKey: "workspace" }); return _treeFilterWidget(function () { return feEl; }, _wsFind, _o); }, "workspace", "bottom")); } catch (e) {}
    // (No toolbar refresh button — the Workspace ▸ "Refresh tree" menu action
    // already covers it; a second control here was redundant.)
    // The workspace is kiro's cwd on the remote — a real, writable file tree the
    // user organizes with folders. REFERENCES to other sources (another user's
    // path, GitLab, HTTP, document store) are NOT fake symlinks here: they are tracked in
    // a per-workspace sources manifest and made usable to kiro via VFS TOOLS
    // (kiro resolves/reads them by origin on demand) — see the TODO. The tree
    // shows real workspace contents (incl. any real OS symlinks, badged 🔗).
    var wsBackend = remoteScopeBackend(workspaceRoot(), true);
    state._wsBackend = wsBackend;
    var _roots = _buildWorkspaceOnlyRoots({ state, workspaceRoot, selfWsBackend, wsBackend });
    state._wsTreeRoots = _roots;     // '__rootN/<rel>' -> its root (the Add-source dialog's triggering workspace)
    // DEFENSIVE: prune a stale/poisoned expansion map before the explorer
    // restores it (prevents the restore-flood freeze; see _sanitizeTreeState).
    try { if (typeof _sanitizeTreeState === "function") _sanitizeTreeState("remote-ws-workspace-tree"); } catch (e) {}
    var _expansion = _createWorkspaceTreeExpansion({
      state: state, wsBackend: wsBackend, selfWsBackend: selfWsBackend, _normWsPath: _normWsPath,
      _wsWatchAdd: typeof _wsWatchAdd === "function" ? _wsWatchAdd : undefined,
      _augmentZipChildren: _augmentZipChildren, _decorateLinkChild: _decorateLinkChild,
      _decorateSourceChild: _decorateSourceChild, _isSharedPath: _isSharedPath,
      _wsGitCache: _wsGitCache, _wsGitProbe: typeof _wsGitProbe === "function" ? _wsGitProbe : undefined,
      _applyIndexBadges: _applyIndexBadges, _groupDerivedChildren: _groupDerivedChildren,
        getExplorer: function () { return state._wsFe; },
    });
    var _selection = _createWorkspaceTreeSelection({
      state: state, wsBackend: wsBackend, _roots: _roots, sshUrl: sshUrl,
      previewFile: previewFile, _clearOtherRoute: _clearOtherRoute, status: status, jpost: jpost,
      openLocalFile: openLocalFile, openRemoteFile: openRemoteFile, _openFolderTable: _openFolderTable,
    });
    state._wsFe = AppUIFileExplorer.create({
      container: feEl,
      roots: _roots,
      // everything the two explorers share (refInfo/twinInfo, dot-entry filter, context menu, drag-drop) - ONE factory
      ..._createExplorerHooks({ backend: wsBackend, getExplorer: function () { return state._wsFe; },
        menuBackend: function () { return wsBackend; },
        reRender: function () { state._wsFeShape = null; if (state._wsHost) { try { renderWorkspace(state._wsHost); } catch (e) {} } },
        refDeps: { jget: (typeof jget === "function") ? jget : null, jpost: jpost, status: status, workspaceRoot: workspaceRoot, sshUrl: sshUrl, previewFile: previewFile } }),
      storageKey: "remote-ws-workspace-tree",
      // Don't auto-expand the nested tree on the FIRST build of the session —
      // show the workspace root(s) COLLAPSED (per the user's ask). The explorer
      // opens only roots whose `expanded` flag is true (none are now), and the
      // persisted sub-expansion is restored lazily when the user clicks a root.
      startCollapsed: (function () {
        try { if (state._wsTreeBuilt) return false; state._wsTreeBuilt = true; return true; }
        catch (e) { return false; }
      })(),
      routeKey: null, routeId: "remote_ws_workspace",   // deep-link is the app's single ?vfs= param (previewFile); framework route-writing OFF
      headerTitle: "",
      // Route explorer notices by SEVERITY: routine progress (info/success —
      // e.g. per-file folder-upload progress) → STATUS BAR only (no toast spam);
      // WARN/ERROR (e.g. "This location is read-only" when creating a folder in a
      // read-only mount) → BOTH the status bar AND a toast, so an important
      // failure isn't missed. status() writes the bar + the shared 📋 log.
      onNotice: function (msg, type) {
        status(msg);
        if (type === "warn" || type === "error") {
          try {
            if (window.AppUI && AppUI.toast) AppUI.toast(msg, type);
            else if (window.AppUINotifications && AppUINotifications.show) AppUINotifications.show(msg, type);
          } catch (e) {}
        }
      },
      // Badge SYMLINKS with a 🔗 indicator (and a tooltip showing the target) so
      // references stand out from real files/folders. `entries` carries the raw
      // vfs flags (link:true, target); match child↔entry by path.
      onExpandChildren: _expansion.onExpandChildren,
      onSelect: _selection.onSelect,
      onFolderSelect: _selection.onFolderSelect,
    });
    _workspaceTreeReveal.start(state._wsFe, feEl);
    // Right-click the EMPTY tree area → config/management menu (mount/download/
    // add-source/folder/workspace/accounts). Same wsBackend + re-render as the
    // node menu.
    try {
      _installTreeBgMenu(feEl, wsBackend, {
        getRoots: function () { return state._wsTreeRoots || []; },
        folderExtras: true,
        reRender: function () { state._wsFeShape = null; if (state._wsHost) { try { renderWorkspace(state._wsHost); } catch (e) {} } }
      });
    } catch (e) {}
    // ARCHIVE-MEMBER CLICK INTERCEPTOR. The shared file-explorer's onSelect
    // receives only {name,path,ext} (NO node.data) and resolves a member row to
    // its archive, so a click on a file INSIDE a zip opened the whole archive
    // instead of the member. Intercept at the DOM (capture phase) on member rows
    // — identified by the _ZIP_SEP separator in data-path — resolve the archive
    // via the owning ROOT's backend (so the scope, e.g. guest, is preserved),
    // and open the member via the clean {archive}!{member} url.
    try {
      feEl.addEventListener("click", function (ev) {
        var row = ev.target && ev.target.closest && ev.target.closest(".tree-row[data-path]");
        if (!row) return;
        var dp = row.getAttribute("data-path") || "";
        var si = dp.search(/[\uF8FF\u0000]/);
        if (si < 0) return;                       // not an archive-member row
        var member = dp.slice(si + 1).replace(/^\/+/, "");
        if (!member || member === "err" || member === "empty" || /\/$/.test(member)) return;  // folder/sentinel row → let the tree expand it
        ev.preventDefault(); ev.stopPropagation();
        var archTree = dp.slice(0, si);
        var archUrl = null;
        try {
          var rm = archTree.match(/^__root(\d+)\/(.*)$/);
          if (rm) {
            var be = (_roots[parseInt(rm[1], 10)] && _roots[parseInt(rm[1], 10)].backend) || wsBackend;
            archUrl = be.absPath ? be.absPath({ path: rm[2] }) : null;
          }
        } catch (e) {}
        try { archUrl = sshUrl(archUrl || archTree); } catch (e) {}
        var mname = member.split("/").pop() || member;
        try { previewFile(mname, archUrl + "!" + member); } catch (e) {}
      }, true);   // capture → runs before the explorer's own row handler
    } catch (e) { /* best-effort */ }
    // EVERY call (identity poll / account-change / connect-check) → the burst of
    // /v1/vfs/list on first visit. Matching the shape makes repeat calls a no-op.
    // MUST equal the shape computed in renderWorkspace (stashed as _wsPendingShape)
    // — a drifting second formula here broke the dedup so every render rebuilt.
    state._wsFeShape = state._wsPendingShape || ((state.host || "") + "|" + (state.user || "") + "|" +
      String(workspaceRoot() || "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase() + "|" +
      (state.vfs ? "c" : "g") + "|" + ((state.selfFs && state.selfFs.enabled) ? "lf" : ""));
    state._wsBuildingShape = null;   // build done → release the in-flight guard
    // ATOMIC SWAP: the explorer is now built in the (possibly DETACHED) treeHost.
    // Swap it into the stable host in ONE op — the old tree was visible the whole
    // async build, so there's no empty flash (fixes "sometimes removes"). Must run
    // BEFORE the reveal-after-build below so goToPath operates on the IN-DOM tree.
    try {
      var _swapInto = state._wsSwapHostInto;
      if (_swapInto && treeHost && treeHost.parentNode !== _swapInto) {
        _swapInto.innerHTML = "";
        _swapInto.appendChild(treeHost);
      }
      state._wsSwapHostInto = null;
      // Now the NEW tree is mounted — destroy the deferred OLD explorer (its DOM
      // was just replaced by the swap; this frees its listeners/watchers).
      try { if (state._wsPrevFe && state._wsPrevFe.destroy) state._wsPrevFe.destroy(); } catch (e) {}
      state._wsPrevFe = null;
      _workspaceTreeReveal.pending(state._wsFe, true);
    } catch (e) {}
    _bindHoverPrefetch(feEl, wsBackend);   // prefetch-on-hover (Workspace tree)
    // #35: LIVE-WATCH the Browse tree for the self-FS LOCAL case too. Live-watch
    // registration used to be gated on an SSH connection (state.vfs), so a purely
    // LOCAL standalone's Browse tab never updated on the fly. When self-FS is
    // enabled, register THIS tree (state._wsFe) as a watch subscriber on the SAME
    // shared bus (via the helpers _setupWsWatch exposed on state) so a local file
    // create/delete/rename surfaces without a remote connection. Registration is
    // idempotent (keyed by the "browse-tab" tag). Single-root trees key by the
    // real workspace-relative path, so the watch→refresh key IS the rel dir.
    try {
      if (state.selfFs && state.selfFs.enabled && typeof _wsWatchRegister === "function") {
        _wsWatchRegister(function () { return state._wsFe; },
                         function (rel) { return rel ? String(rel) : ""; },
                         "browse-tab");
      }
    } catch (e) {}
    // CACHE-FIRST tree-expansion sync: the tree already restored its expansion
    // from localStorage (instant). Now reconcile with the per-workspace SERVER
    // copy ASYNC — if the server remembers folders not in the local cache, open
    // them as a catch-up (expandTo) WITHOUT blocking first paint; and watch the
    // local map so the user's expand/collapse is debounce-saved to the server.
    try {
      if (typeof _treeStateSync === "object" && _treeStateSync) {
        var _tsKey = "remote-ws-workspace-tree";
        var _tsWs = String(workspaceRoot() || "") || null;
        // Save expand/collapse changes to the server, but DO NOT re-open every
        // remembered folder on load (endpoints/folders start collapsed; the
        // explorer restores a node's saved sub-expansion lazily when the USER
        // expands it). The old catch-up expandTo loop mass-auto-expanded. Removed.
        _treeStateSync.watch(_tsKey, _tsWs);
        _treeStateSync.setWorkspace(_tsKey, _tsWs);
      }
    } catch (e) {}
    // Live file-watch for the Browse tree's WORKSPACE root (only when connected,
    // i.e. the workspace root exists at __root0). Shares the one EventBus +
    // /v1/ws/fs/watch registration with the Workspace tab; _wsWatchRegister is
    // defined in 15_preview2 (same app IIFE). Guard the hook's presence so an
    // isolated build degrades gracefully.
    try {
      if (state.vfs && typeof _wsWatchRegister === "function") {
        _wsWatchRegister(
          function () { return state._wsFe; },
          function (rel) { return rel ? ("__root0/" + rel) : "__root0"; },
          "browse-tab");
      }
    } catch (e) {}
    // The primary root (Guest when not connected, Workspace when connected) is
    // flagged `expanded:true` in its spec so the explorer auto-opens it — files
    // visible without a manual click (fixes the collapsed-root "I don't see my
    // files" confusion). See the root specs above.
    // NOTE: we loaded the sources manifest (refreshSources) BEFORE building the
    // explorer below, so the first — and only — listing pass already has the
    // badge data. We do NOT call refresh() here: that would re-list every node
    // the explorer just listed (the "many /v1/vfs/list at startup" duplicate).
  }
