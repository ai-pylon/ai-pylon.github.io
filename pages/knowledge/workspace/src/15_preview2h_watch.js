  // ---- Live workspace file-watch (Workspace tab) --------------------------
  // The backend polls the dirs we register and pushes change events over the
  // EventBus 'files' channel; on a change each registered tree scoped-refreshes
  // just that folder. SHARED across the Workspace + Browse tabs: ONE EventBus +
  // ONE /v1/ws/fs/watch registration (the UNION of every tab's visible dirs),
  // and each subscriber maps a workspace-relative dir to ITS tree's key + owns
  // its own refresh. The watch set is only the dirs currently shown (roots +
  // expanded folders), so it stays cheap.
  var _wsWatchDirs = null;      // Set of workspace-relative dir paths ("" = root)
  var _wsWatchBus = null;       // the shared AppUIEventBus (created once)
  var _wsWatchSyncT = null;     // debounce timer for the /watch POST
  var _wsWatchSubs = [];        // [{fe(): explorer, key(rel): treeKey}]
  // #41: extra listeners that want 'files/changed' WITHOUT opening their own
  // AppUIEventBus (a second EventSource counts against the browser per-host
  // connection limit and can starve the app's /subscribe SSE). They register a
  // callback here; the single shared bus fans out to them. cb(data) is called
  // on every change event; each cb is isolated (a throw never breaks the bus).
  var _wsWatchChangeCbs = [];
  function _wsWatchOnChange(cb) {
    if (typeof cb !== "function") return function () {};
    _wsWatchChangeCbs.push(cb);
    _wsWatchEnsureBus();                        // make sure the shared bus exists
    return function () {                         // unsubscribe
      var i = _wsWatchChangeCbs.indexOf(cb);
      if (i >= 0) _wsWatchChangeCbs.splice(i, 1);
    };
  }
  function _wsWatchAdd(rel) {
    if (!_wsWatchDirs) _wsWatchDirs = {};
    rel = String(rel == null ? "" : rel);
    // #25: record a touch ORDER (epoch) so the sync can keep only the N
    // most-recently-touched dirs when the set grows large on a deep multi-root
    // session — the stdlib poller shouldn't diff hundreds of dirs every tick.
    _wsWatchDirs[rel] = Date.now();
    _wsWatchSync();
  }
  // #25: drop a dir (and its collapsed subtree) from the watch set — called when
  // a folder is COLLAPSED so we stop diffing a subtree the user isn't looking at.
  function _wsWatchRemoveSubtree(rel) {
    if (!_wsWatchDirs) return;
    rel = String(rel == null ? "" : rel).replace(/^\/+|\/+$/g, "");
    if (rel === "") return;                   // never drop the root watch
    var changed = false;
    Object.keys(_wsWatchDirs).forEach(function (k) {
      if (k === rel || k.indexOf(rel + "/") === 0) { delete _wsWatchDirs[k]; changed = true; }
    });
    if (changed) _wsWatchSync();
  }
  var _WS_WATCH_MAX = 60;       // #25: cap the posted watch set (server caps at 80)
  function _wsWatchSync() {
    // Debounced: a burst of expands (across BOTH tabs) sends ONE /watch update.
    if (_wsWatchSyncT) { clearTimeout(_wsWatchSyncT); }
    _wsWatchSyncT = setTimeout(function () {
      _wsWatchSyncT = null;
      var all = _wsWatchDirs ? Object.keys(_wsWatchDirs) : [];
      // #25: cap to the _WS_WATCH_MAX most-recently-touched dirs (keep "" root).
      // Prune the dropped ones from the live set so it doesn't grow unbounded.
      if (all.length > _WS_WATCH_MAX) {
        var ranked = all.filter(function (k) { return k !== ""; })
                        .sort(function (a, b) { return (_wsWatchDirs[b] || 0) - (_wsWatchDirs[a] || 0); });
        var keep = {}; keep[""] = _wsWatchDirs[""] || Date.now();
        ranked.slice(0, _WS_WATCH_MAX - 1).forEach(function (k) { keep[k] = _wsWatchDirs[k]; });
        _wsWatchDirs = keep;
        all = Object.keys(_wsWatchDirs);
      }
      try { jpost("/v1/ws/fs/watch", { dirs: all }).catch(function () {}); } catch (e) {}
    }, 300);
  }
  // Register a tree as a watch subscriber. feGetter() returns the live explorer
  // (re-read each event so a rebuilt tree is picked up); keyFn(rel) maps a
  // workspace-relative dir to THAT tree's synthetic key (the trees root the
  // workspace at different keys). Starts the shared bus on first registration.
  function _wsWatchRegister(feGetter, keyFn, tag) {
    if (!feGetter || !keyFn) return;
    tag = tag || keyFn.toString();                 // stable-ish identity per tree
    if (_wsWatchSubs.some(function (s) { return s.tag === tag; })) {
      _wsWatchEnsureBus();                           // already registered → just ensure bus
      return;
    }
    _wsWatchSubs.push({ fe: feGetter, key: keyFn, tag: tag });
    if (!_wsWatchDirs) _wsWatchDirs = {};
    _wsWatchAdd("");                         // always watch the workspace root
    _wsWatchEnsureBus();
  }
  // #9: does a files event report a change to a folder's pylon index / metadata file?
  var _PYLON_FILE_RE = /^\.(index|metadata)\.pylon\.json$/i;
  function _wsPylonFilesChanged(data) {
    if (!data) return false;
    var names = [];
    if (Array.isArray(data.changes)) data.changes.forEach(function (c) { if (c && c.name != null) names.push(String(c.name)); });
    if (data.name != null) names.push(String(data.name));
    if (data.path != null) names.push(String(data.path).split(/[\\/]/).pop());
    return names.some(function (n) { return _PYLON_FILE_RE.test(n); });
  }
  function _wsFilesChannel() {
    // Per-user channel on the CENTRAL broker — mirrors fs_watch._files_channel
    // on the server (files@<user>@<host>) so multi-user pods stay isolated. Uses
    // the page's client-side identity (82_identity.js state.user/host). Falls
    // back to plain "files" ONLY in a single-user/standalone context where no
    // identity is set (guest/local), matching the server's ("","") scoping.
    var u = "", h = "";
    try { u = (state && state.user) || ""; h = (state && state.host) || ""; } catch (e) {}
    if (!u) u = "";
    return "files@" + u + "@" + h;
  }
  function _wsWatchEnsureBus() {
    // (Re)create the bus bound to the CURRENT identity's channel. If identity
    // changed since the bus was built (user connected after the tree mounted),
    // tear down + rebuild on the new channel so events aren't missed.
    var wantCh = _wsFilesChannel();
    if (_wsWatchBus && _wsWatchBus._wsChannel === wantCh) return;
    if (_wsWatchBus) { try { _wsWatchBus.close(); } catch (e) {} _wsWatchBus = null; }
    if (typeof window.AppUIEventBus === "undefined") return;   // runtime absent → skip
    // The central EventBus broker (framework /subscribe, advertised via /ports as
    // apps/events → the host port) serves this — no per-app DaemonPorts.set hack
    // anymore. The events daemon the AppUIEventBus client resolves IS the host.
    try {
      _wsWatchBus = new AppUIEventBus([wantCh, 'app_registry', 'workspace_registry'], { debounce: 400 });
      _wsWatchBus._wsChannel = wantCh;
      _wsWatchBus.on('_system', 'reconnected', function () { _reconcileWsBootstrap(); });
      _wsWatchBus.on('app_registry', 'changed', function () {
        _clearWsBootstrap();
        try { _loadServerPreviewers(); _loadServerManifests(); } catch (_) {}
      });
      _wsWatchBus.on('workspace_registry', 'changed', function () {
        _clearWsBootstrap();
        state._wsRegistryAt = 0;
        state._wsFeShape = null;
        if (state._wsHost) renderWorkspace(state._wsHost);
      });
      // #17: coalesce a BURST of changes (bulk unzip / git checkout / sync fire
      // many events) into ONE scoped refresh per unique dir, flushed on a short
      // trailing window — instead of a refresh() per event (repeated list RTTs).
      var _pending = Object.create(null);
      var _flushT = null;
      function _flush() {
        _flushT = null;
        var dirs = Object.keys(_pending);
        _pending = Object.create(null);
        dirs.forEach(function (rel) {
          _wsWatchSubs.forEach(function (sub) {
            try {
              var fe = sub.fe();
              if (fe && typeof fe.refresh === "function") fe.refresh(sub.key(rel));
            } catch (e) {}
          });
        });
      }
      _wsWatchBus.on(wantCh, "changed", function (data) {
        var dirs = data ? [data.dir, data.old_dir, data.new_dir].filter(function (dir) { return dir != null; }) : [];
        var changedDir, changedDirs = [];
        if (dirs.length) dirs.forEach(function (dir) {
          changedDir = /^vfs:/.test(dir) ? dir : sshUrl(workspaceRoot().replace(/\/$/, '') + '/' + String(dir).replace(/^\/+/, ''));
          changedDir = typeof _vfsurl === 'object' ? _vfsurl.toVfs(changedDir) : changedDir;
          changedDirs.push(changedDir); _clearVfsRequests(changedDir);
        });
        else _clearVfsRequests();
        _dropTwinMetadataReads(); // Invalidate before subscribers can select a changed group.
        // #9: an index / metadata file changed on disk (a converter finished, a group was re-recorded): the shown
        // folder must RE-LIST with the new grouping, so also drop the page-level listing caches (the refresh below
        // then reads fresh).
        if (_wsPylonFilesChanged(data)) { try { if (changedDirs.length) changedDirs.forEach(_dropListingCaches); else _dropListingCaches(); } catch (e) {} }
        if (!dirs.length) return;
        var rel = String(data.dir || dirs[0] || "").replace(/^\/+/, "");
        dirs.forEach(function (dir) { _pending[String(dir || '').replace(/^\/+/, '')] = 1; });
        // a file changed: the chat's cached cwd listing (70_feedback_d) is stale
        try { if (typeof _wsFolderListDrop === "function") _wsFolderListDrop(); } catch (e) {}
        if (_flushT) clearTimeout(_flushT);
        _flushT = setTimeout(_flush, 250);      // trailing coalesce window
        // LIVE PREVIEW: if the OPEN .htm twin lives in the changed dir, re-render
        // it so the preview updates on the fly (e.g. a re-convert rewrote it).
        try { _maybeLivePreviewRefresh(rel, data); } catch (e) {}
        // #41: fan out to extra listeners on the SAME bus (no second EventSource).
        for (var _i = 0; _i < _wsWatchChangeCbs.length; _i++) {
          try { _wsWatchChangeCbs[_i](data); } catch (e) {}
        }
      });
    } catch (e) { _wsWatchBus = null; }
  }
  // --- LIVE PREVIEW of an open .htm twin --------------------------------------
  // Track the currently-open .htm preview (its workspace-relative path + folder
  // + the vfs url to re-open). On a file-watch 'changed' event whose dir matches
  // the twin's folder, re-render the preview so it reflects the new content on
  // the fly (a re-convert rewrites <stem>.htm; an external edit changes it).
  var _livePrev = null;   // { rel, dir, url, name } or null
  function _registerLivePreview(path, url, name) {
    try {
      var p = String(path || "").replace(/^__root\d+\//, "").replace(/^\/+/, "");
      if (!/\.html?$/i.test(p)) { _livePrev = null; return; }
      var dir = p.indexOf("/") >= 0 ? p.slice(0, p.lastIndexOf("/")) : "";
      _livePrev = { rel: p, dir: dir, url: url, name: name || p.split("/").pop() };
      // Ensure the twin's folder is being watched so we get change events for it.
      try { _wsWatchAdd(dir); } catch (e) {}
    } catch (e) { _livePrev = null; }
  }
  function _maybeLivePreviewRefresh(changedRel, data) {
    if (!_livePrev) return;
    var cr = String(changedRel || "").replace(/^\/+/, "");
    // The change event is per-DIR; refresh when the twin's folder changed. If the
    // event names a specific file, require it to be the twin (avoid needless
    // re-renders when a sibling changed).
    var hitDir = (cr === _livePrev.dir);
    var named = data && (data.path || data.file || data.name);
    if (named) {
      var np = String(named).replace(/^\/+/, "");
      if (np !== _livePrev.rel && np.split("/").pop() !== _livePrev.rel.split("/").pop()) return;
    } else if (!hitDir) {
      return;
    }
    // Debounce a burst (a convert may touch the .htm + its _files rapidly).
    if (_livePrev._t) clearTimeout(_livePrev._t);
    _livePrev._t = setTimeout(function () {
      try {
        // Re-open the SAME .htm url. previewFile is idempotent + coalesced, but
        // we bypass the 1.5s same-path coalesce by clearing the marker so the
        // refresh actually re-renders the new content.
        try { state._lastPreviewPath = null; } catch (e) {}
        if (typeof previewFile === "function" && _livePrev) {
          previewFile(_livePrev.name, _livePrev.url);
          try { status("↻ preview updated (" + _livePrev.name + ")"); } catch (e) {}
        }
      } catch (e) {}
    }, 300);
  }

  // Back-compat shim: the Workspace tab's original entry point. The shared
  // explorer now keys a SINGLE-root tree by the REAL relative path (no
  // "__root0/" prefix), so the watch→tree-refresh key IS the workspace-relative
  // dir ("" for the root).
  function _setupWsWatch() {
    _wsWatchRegister(function () { return _wfFe; },
                     function (rel) { return rel ? String(rel) : ""; },
                     "workspace-tab");
  }
