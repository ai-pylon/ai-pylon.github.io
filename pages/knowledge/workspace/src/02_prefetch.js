  // Shared remote listings survive explorer rebuilds; initialize after AppUI loads.
  var _remoteListingsCache = null;
  function _getRemoteListingsCache() {
    if (!_remoteListingsCache) _remoteListingsCache = window.AppUIAsyncCache.create({
      ttlMs: 500, cacheIf: function (value) { return !!value && !value.unavailable; }
    });
    return _registerListingCache(_remoteListingsCache);
  }
  // #9: every page-level listing cache registers here, so a pylon index / metadata change on disk can clear them
  // all (their TTLs are 0.5-10 s: a refresh right after the change would otherwise re-serve the old grouping).
  var _listingCaches = [];
  function _registerListingCache(cache) {
    if (cache && _listingCaches.indexOf(cache) < 0) _listingCaches.push(cache);
    return cache;
  }
  function _dropListingCaches(dir) {
    _clearWsBootstrap();
    _clearVfsRequests(dir);
    _listingCaches.forEach(function (cache) { try { cache.clear(); } catch (e) {} });
    try { if (dir) _treePrefetchBust(dir); else _treePrefetch = {}; } catch (e) {}
  }
  // list-tree PREFETCH: one /v1/vfs/list-tree call warms a per-dir-url entries
  // cache so the explorer's subsequent per-folder list(rel) calls are served
  // WITHOUT a round-trip (collapses the N-SFTP-calls-on-load burst to 1). Purely
  // an optimization — every consumer falls back to /v1/vfs/list on a miss.
  var _treePrefetch = {};          // { dirUrl: {t, entries} }
  var _treePrefetchInflight = {};  // { rootUrl: Promise } — lets a racing list() await it
  var _TREE_PREFETCH_TTL = 15000;  // ms — matches the server manifest/list caches

  // TODO #2 — ADDING A MOUNT MUST REFRESH THE BROWSE/WORKSPACE TREES IMMEDIATELY.
  // After /v1/ws/gitlab/link | /v1/ws/mount/ssh | /v1/ws/add-source succeeds, the
  // server already busts its (user,parent) _REF_NODE_CACHE so the next
  // /v1/vfs/list re-merges the new ref node. The STALE part was purely FE:
  //   • the Browse tab (renderWorkspace / state._wsFe) shape-dedupes, so it needs
  //     state._wsFeShape=null to force a rebuild;
  //   • the Workspace tab (renderWorkspaceFolder / _wfFe) has its OWN closure-
  //     private _recent 10s listing cache + _wfLinks overlay that a plain re-render
  //     does NOT touch — only a full rebuild (via state._rebuildWsFolder, which
  //     nulls _wfShape and recreates wsSelfBackend, discarding _recent AND
  //     reloading /v1/ws/gitlab/links) makes the new mount appear;
  //   • the shared list-tree PREFETCH snapshot (_treePrefetch) can still hold the
  //     pre-mount listing, so clear it too.
  // _refreshTreesAfterMount() does ALL of that in one call so a freshly added
  // mount shows in BOTH trees WITHOUT a page reload. Every mount/link/add-source
  // success handler calls this instead of the old Browse-only re-render.
  function _refreshTreesAfterMount() {
    _clearWsBootstrap();
    _clearVfsRequests();
    if (_remoteListingsCache) _remoteListingsCache.clear();
    try { _treePrefetch = {}; } catch (e) {}
    // #16: a link add/remove changes WHICH gitlab/gerrit server roots exist, so
    // drop the cached Browse link set → the forced rebuild below re-fetches once.
    try { if (typeof _browseLinks !== "undefined" && _browseLinks.invalidate) _browseLinks.invalidate(); } catch (e) {}
    try { if (typeof _glProjects !== "undefined" && _glProjects.invalidate) _glProjects.invalidate(); } catch (e) {}
    // Browse tab (shape-deduped) — force a rebuild.
    try {
      state._wsFeShape = null;
      if (state._wsHost && typeof renderWorkspace === "function") renderWorkspace(state._wsHost);
    } catch (e) {}
    // Workspace tab — full rebuild (drops its private _recent + reloads _wfLinks).
    try {
      if (typeof state._rebuildWsFolder === "function") state._rebuildWsFolder();
    } catch (e) {}
  }
  try { state._refreshTreesAfterMount = _refreshTreesAfterMount; } catch (e) {}
  // Expose on window so cross-closure call sites (e.g. the Alias "+ add" leaf in
  // 15_preview2o_selection.js) can trigger a tree refresh without `state` in
  // scope. Also drop the VFS group cache (#24) so a mount/alias/transport change
  // re-fetches the provider/transport/alias lists on the next build.
  try {
    window._wsRefreshTrees = function () {
      try { if (typeof window._vfsGroupCacheBust === "function") window._vfsGroupCacheBust(); } catch (e) {}
      _refreshTreesAfterMount();
    };
  } catch (e) {}
  // Lighter companion: refresh ONLY the Workspace tab (full rebuild → drops its
  // private _recent + reloads _wfLinks) and clear the shared prefetch. Used where
  // the caller already drives the Browse tree itself (e.g. add-source, which
  // re-renders + reveals/previews the new file in state._wsFe on its own) so we
  // don't double-render Browse but still fix the stale Workspace tab (TODO #2).
  function _refreshWsFolderAfterMount() {
    if (_remoteListingsCache) _remoteListingsCache.clear();
    try { _treePrefetch = {}; } catch (e) {}
    try { if (typeof _browseLinks !== "undefined" && _browseLinks.invalidate) _browseLinks.invalidate(); } catch (e) {}
    try { if (typeof state._rebuildWsFolder === "function") state._rebuildWsFolder(); } catch (e) {}
  }
  try { state._refreshWsFolderAfterMount = _refreshWsFolderAfterMount; } catch (e) {}
  // Perf/mem: the prefetch + warm maps below are keyed by url and only ever
  // grown (one entry per distinct file/dir touched). Over a long browse session
  // that leaks memory. _capMap bounds a map to `cap` entries, evicting the oldest
  // (smallest stored epoch) on overflow — the entries ARE timestamps, so "oldest"
  // is exactly the least-recently-warmed. O(n) eviction only fires at the cap.
  function _capMap(map, key, val, cap) {
    map[key] = val;
    var keys = Object.keys(map);
    if (keys.length <= cap) return;
    var oldestK = null, oldestV = Infinity;
    for (var i = 0; i < keys.length; i++) {
      var t = map[keys[i]];
      var e = (t && typeof t === "object") ? t.t : t;   // {t,entries} or a bare epoch
      if (e < oldestV) { oldestV = e; oldestK = keys[i]; }
    }
    if (oldestK !== null && oldestK !== key) delete map[oldestK];
  }
  var _WARM_CAP = 500;             // max distinct urls remembered per warm/prefetch map
  function _prefetchWalk(url, node, now) {
    if (!node || !node.ok || !Array.isArray(node.entries)) return;
    _capMap(_treePrefetch, url, { t: now, entries: node.entries }, _WARM_CAP);
    var kids = node.children || {};
    Object.keys(kids).forEach(function (name) {
      _prefetchWalk(url.replace(/\/$/, "") + "/" + name, kids[name], now);
    });
  }
  function _prefetchTree(rootUrl, depth) {
    var p;
    try {
      p = jpost("/v1/vfs/list-tree", { url: rootUrl, depth: depth || 2 }).then(function (r) {
        if (r && r.ok && r.j && r.j.ok) {
          // #31: surface the server-side per-level ref-node overlay stat (levels
          // walked, levels overlaid, overlaid node count, merge wall-ms) into the
          // render-stats object so a deep tree's overlay cost is observable —
          // the overlay is an O(1) index lookup per level, so merge_ms should
          // track LEVELS, not node count.
          try {
            if (r.j._merge_stats) {
              var g = state._wsRenderStats || (state._wsRenderStats = { hit: 0, rebuild: 0 });
              g.lastMerge = r.j._merge_stats;
              g.mergeMs = r.j._merge_stats.merge_ms;
            }
          } catch (e) {}
          _prefetchWalk(rootUrl, r.j, Date.now()); return true;
        }
        return false;
      }).catch(function () { return false; });
    } catch (e) { p = Promise.resolve(false); }
    _treePrefetchInflight[rootUrl] = p;
    p.then(function () { delete _treePrefetchInflight[rootUrl]; },
           function () { delete _treePrefetchInflight[rootUrl]; });
    return p;
  }
  // #11: ADAPTIVE root-warm depth. A fixed depth-2 root warm over-fetches a WIDE
  // workspace root (many top-level folders → a deep SFTP/exec walk of siblings
  // the user may never open) yet under-fetches a NARROW deep path. Strategy:
  //   • probe the root at depth 1 (cheap — one level);
  //   • if the root is WIDE (> _WIDE_DIRS top-level folders), STOP at depth 1 and
  //     let hover-prefetch warm individual folders on demand (no sibling deep walk);
  //   • if the root is NARROW, deepen to depth 2 (the extra level is cheap);
  //   • if a deep-link path needs more (deepDepth > 2), always honor it so the
  //     restored path still paints in ONE call (correctness over the cap).
  // Returns a Promise. Env-ish knobs are module consts so they're easy to tune.
  var _WIDE_DIRS = 12;   // top-level folder count above which the root is "wide"
  function _prefetchTreeAdaptive(rootUrl, deepDepth) {
    deepDepth = Math.min(Math.max(deepDepth || 0, 0), 4);
    // A deep-link that needs depth>2 wins outright — one deep walk restores it.
    if (deepDepth > 2) return _prefetchTree(rootUrl, deepDepth);
    // Otherwise probe shallow, then conditionally deepen based on root WIDTH.
    try {
      return jpost("/v1/vfs/list-tree", { url: rootUrl, depth: 1 }).then(function (r) {
        if (!(r && r.ok && r.j && r.j.ok)) return false;
        _prefetchWalk(rootUrl, r.j, Date.now());   // warm the level-1 listing
        var ents = (r.j.entries || []);
        var dirs = 0;
        for (var i = 0; i < ents.length; i++) { if (ents[i] && ents[i].kind === "dir") dirs++; }
        // Narrow root → one more level is cheap + likely useful; wide → stop.
        if (dirs > 0 && dirs <= _WIDE_DIRS) return _prefetchTree(rootUrl, 2);
        return true;   // wide (or flat) → hover-prefetch owns the rest
      }).catch(function () { return false; });
    } catch (e) { return Promise.resolve(false); }
  }
  // #158: pre-warm a FILE's preview convert-cache (office/pdf). A short-lived
  // EventSource to /v1/ws/preview/stream triggers the SAME server-side
  // conversion the real open uses; we close it on the first event (meta/page) —
  // the cache is now warm so the click is a hit. Dedup + TTL so a hover sweep
  // doesn't fire many conversions; best-effort (never throws into hover).
  var _previewWarm = {};   // url -> last-warm epoch
  var _PREVIEW_WARM_TTL = 60000;
  // #12 first-READ prefetch: hovering a PLAIN (non-office/pdf) file row warms
  // its /v1/vfs/read into the server read-cache so the click paints instantly —
  // the text/code counterpart to _prefetchPreview (which warms the office/pdf
  // CONVERT cache). One request, deduped + TTL'd, bounded to ONE in-flight so a
  // fast hover-sweep can't fan out N reads; best-effort (never throws into hover).
  var _readWarm = {};            // url -> last-warm epoch
  var _READ_WARM_TTL = 60000;
  var _readWarmBusy = false;
  var _hoverEpWarm = {};         // #10: endpoint-row "beId\x00rel" -> last-warm epoch
  function _prefetchRead(absUrl) {
    try {
      if (!absUrl) return;
      var now = Date.now();
      if (_readWarm[absUrl] && (now - _readWarm[absUrl]) < _READ_WARM_TTL) return;
      if (_readWarmBusy) return;        // one hover-read at a time
      _capMap(_readWarm, absUrl, now, _WARM_CAP);
      _readWarmBusy = true;
      var _free = function () { _readWarmBusy = false; };
      // Same endpoint + cache the real open uses, so the click is a hit. We only
      // need to POPULATE the cache — the response body is discarded here.
      jpost("/v1/vfs/read", { url: absUrl }).then(_free, _free);
    } catch (e) { _readWarmBusy = false; }
  }
  function _prefetchPreview(absUrl) {
    try {
      if (!absUrl || typeof EventSource === "undefined") return;
      var now = Date.now();
      if (_previewWarm[absUrl] && (now - _previewWarm[absUrl]) < _PREVIEW_WARM_TTL) return;
      _capMap(_previewWarm, absUrl, now, _WARM_CAP);
      var u = api("/v1/ws/preview/stream") + "?url=" + encodeURIComponent(absUrl);
      var es = new EventSource(u, { withCredentials: true });
      var _done = function () { try { es.close(); } catch (e) {} };
      // Close as soon as the conversion has started producing output (the cache
      // is warm by then); a hard timeout guards against a stuck stream.
      es.addEventListener("meta", _done);
      es.addEventListener("page", _done);
      es.addEventListener("done", _done);
      es.onerror = _done;
      setTimeout(_done, 20000);
    } catch (e) { /* best-effort */ }
  }
  // #22: FULL-document background prewarm — after the active file's first page is
  // up, convert the WHOLE doc in the background (idle-gated, ONE at a time) so
  // paging to a later slide/page is a cache hit. Unlike _prefetchPreview (which
  // closes on the first page to warm only page 1), this lets the stream run to
  // 'done'. Never competes with an active open: it fires on requestIdleCallback
  // and bails if another full prewarm is already running.
  var _fullWarm = {};            // url -> last-warm epoch
  var _FULL_WARM_TTL = 300000;   // 5 min
  var _fullWarmBusy = false;
  function _prewarmFullDoc(absUrl) {
    try {
      if (!absUrl || typeof EventSource === "undefined") return;
      var now = Date.now();
      if (_fullWarm[absUrl] && (now - _fullWarm[absUrl]) < _FULL_WARM_TTL) return;
      var start = function () {
        if (_fullWarmBusy) return;              // one full prewarm at a time
        if (document.hidden) return;            // not while backgrounded
        _fullWarmBusy = true;
        _capMap(_fullWarm, absUrl, Date.now(), _WARM_CAP);
        var u = api("/v1/ws/preview/stream") + "?url=" + encodeURIComponent(absUrl) + "&full=1";
        var es = new EventSource(u, { withCredentials: true });
        var fin = function () { _fullWarmBusy = false; try { es.close(); } catch (e) {} };
        es.addEventListener("done", fin);       // run to completion (NOT first page)
        es.onerror = fin;
        setTimeout(fin, 120000);                // hard cap: never leak a stream
      };
      if (window.requestIdleCallback) { requestIdleCallback(start, { timeout: 4000 }); }
      else { setTimeout(start, 1500); }
    } catch (e) { /* best-effort */ }
  }
  // The in-flight prefetch whose root is a prefix of ``url`` (so a racing list()
  // for a prefetched subtree can await it rather than miss + round-trip).
  function _prefetchPending(url) {
    var keys = Object.keys(_treePrefetchInflight);
    for (var i = 0; i < keys.length; i++) {
      if (url === keys[i] || url.indexOf(keys[i]) === 0 ||
          (keys[i] + "/").indexOf(url) === 0 || url.indexOf(keys[i].replace(/\/$/, "")) === 0) {
        return _treePrefetchInflight[keys[i]];
      }
    }
    return null;
  }
  function _prefetchTake(url) {
    var hit = _treePrefetch[url];
    if (!hit) return null;
    if ((Date.now() - hit.t) > _TREE_PREFETCH_TTL) { delete _treePrefetch[url]; return null; }
    // consume once — after the first serve we let the normal cache/refresh own it,
    // so an explicit refresh or a write-invalidation isn't masked by the prefetch.
    delete _treePrefetch[url];
    return hit.entries;
  }
  // #17: NON-consuming peek at the prefetch snapshot (TTL-checked). Unlike
  // _prefetchTake (which deletes on read — the tree's one-shot warm), the folder
  // SUMMARY + its lazy subfolder expands may re-read the same dir, and other
  // consumers (the tree) may still want the entry, so a summary read must NOT
  // evict it. Returns the cached entries for ``url`` or null on miss/stale. This
  // is the function _openFolderTable already references for its first level (it
  // was never defined → the dedup silently never fired); now it dedups ALL
  // levels (first + every onExpand/onDrill) against the shared prefetch.
  function _treePrefetchGet(url) {
    var hit = _treePrefetch[url];
    if (!hit) return null;
    if ((Date.now() - hit.t) > _TREE_PREFETCH_TTL) { delete _treePrefetch[url]; return null; }
    return hit.entries;
  }
  // Drop the cached listing for a url (+ any trailing-slash variant) so the next
  // read re-fetches — call after a write/upload/mkdir into that folder so a
  // re-open (e.g. the folder summary) reflects the new entries immediately.
  function _treePrefetchBust(url) {
    try {
      var u = String(url || "").replace(/\/+$/, "");
      delete _treePrefetch[u];
      delete _treePrefetch[u + "/"];
    } catch (e) {}
  }
  try { state._treePrefetchBust = _treePrefetchBust; } catch (e) {}
  // STATIC-SCOPE CACHE for the NO-USER /v1/vfs/status call. The self-FS /
  // self-endpoint / local-kiro fields it reports change very rarely, yet the
  // Workspace + Endpoint tree builds (and the chat localKiro probe) each refetch
  // it on every render/open. Cache the no-user response for a short TTL so
  // re-renders reuse it. IMPORTANT: this is ONLY for the bare (no `?user=`) call
  // — the cred-sensitive callers (refreshAdmin, dot re-verify, need_cred verify)
  // pass a user and/or read LIVE `has_cred`, so they must keep calling jget
  // directly and never use this. Returns a Promise<{ok,j}>-shaped result like
  // jget. Invalidate on connect/disconnect via `_vfsStatusBust()`.
  var _vfsStatusCache = null;   // { t, r }
  var _VFS_STATUS_TTL = 15000;  // ms — selfFs/endpoint rarely change
  function _vfsStatusCached(ttlMs) {
    var ttl = (typeof ttlMs === "number") ? ttlMs : _VFS_STATUS_TTL;
    var now = Date.now();
    if (_vfsStatusCache && (now - _vfsStatusCache.t) < ttl) {
      return Promise.resolve(_vfsStatusCache.r);
    }
    return jget("/v1/vfs/status").then(function (r) {
      // Only cache a SUCCESSFUL response (don't pin a transient error).
      if (r && r.ok && r.j) { _vfsStatusCache = { t: Date.now(), r: r }; }
      return r;
    });
  }
  function _vfsStatusBust() { _vfsStatusCache = null; }
  try { state._vfsStatusBust = _vfsStatusBust; } catch (e) {}

  // PREFETCH-ON-HOVER (contained; no shared-component change). The p95 of
  // vfs.list is ~4x the p50 — the tail is cold folders. Binding a DELEGATED
  // mouseover on an explorer's host element, when the pointer rests on a folder
  // row we pre-warm its one-level listing via the EXISTING prefetch plumbing
  // (_prefetchTree → _prefetchWalk → _prefetchTake), keyed on the SAME url the
  // backend's list() builds (backend.absPath(rel)). So the subsequent click is
  // served from memory. Debounced per path + TTL-coalesced; files + synthetic
  // roots + in-flight paths skipped. Reads the shared tree's .tree-row
  // data-path from OUTSIDE — the framework component is untouched.
  function _bindHoverPrefetch(hostEl, backend, rootResolver) {
    if (!hostEl || !backend || !backend.absPath) return;
    var _t = null, _last = "";
    hostEl.addEventListener("mouseover", function (ev) {
      var row = ev.target && ev.target.closest && ev.target.closest(".tree-row");
      if (!row) return;
      var dp = (row.dataset && row.dataset.path) || "";
      if (!dp || dp === _last) return;
      // FOLDER detection: the shared explorer tags folder rows with the
      // `tree-folder` class and file rows with `tree-file`. We must NOT infer
      // "folder" from the mere PRESENCE of aria-expanded — the explorer sets
      // `aria-expanded="false"` on FILE rows too, so `getAttribute(...) != null`
      // wrongly classified every file as a folder → _prefetchTree fired on file
      // paths → `/v1/vfs/list-tree 404 (not a directory)` flooding on scroll.
      // Prefer the explicit class; fall back to has-children/expandable markers
      // or a TRUTHY aria-expanded only (never the bare attribute presence).
      var _cls = row.className || "";
      var isFolder = /\btree-folder\b/.test(_cls)
                     || (/\btree-file\b/.test(_cls) ? false : (
                          /folder|dir|has-children|expandable/.test(_cls)
                          || row.getAttribute("aria-expanded") === "true"
                          || !!row.querySelector(".fe-twisty, .tree-twisty, [data-twisty]")));
      if (!isFolder) {
        // #158: hovering an OFFICE/PDF file row → pre-warm its preview (the
        // server-side convert cache) so the click paints instantly. Fire-and-
        // forget via a short-lived EventSource to /v1/ws/preview/stream (same
        // cache as the real open); closed as soon as the first event lands (we
        // only need to TRIGGER the conversion, not consume the stream).
        if (/\.(pptx?|docx?|xlsx?|pdf)$/i.test(dp)) {
          if (/:\/\//.test(String(dp))) return;   // skip VIS/provider/scheme rows (not local-FS)
          _last = dp;
          if (_t) clearTimeout(_t);
          _t = setTimeout(function () {
            try {
              var rel = String(dp).replace(/\\/g, "/").replace(/^\/+/, "");
              if (/^__root\d+/.test(rel)) return;
              var key = backend.absPath(rel);
              if (!key) return;
              _prefetchPreview(key);
              _prewarmFullDoc(key);   // #22: idle-time full-doc convert (paging is a hit)
            } catch (e) { /* best-effort */ }
          }, 200);   // slightly longer dwell — conversion is heavier than a listing
        } else {
          // #12: a PLAIN file (text/code/config/…) → warm its first /v1/vfs/read
          // so the click is a cache hit. Skip obviously-huge or binary-ish
          // extensions that we wouldn't inline-read anyway (images/archives/media
          // open via the preview/raw path, not read_text).
          if (!/\.(zip|gz|tar|7z|rar|png|jpe?g|gif|webp|bmp|ico|svg|mp[34]|mov|avi|mkv|wav|ogg|woff2?|ttf|exe|dll|so|bin)$/i.test(dp)) {
            // SKIP a non-local-FS row: a VIS node (vis://…), an app/provider uri
            // (vfs://app://…), or any scheme-bearing path. The hover-prefetch is
            // bound to the LOCAL self-FS backend, so resolving such a path through
            // its absPath yields a bogus url → /v1/vfs/read 502 (the reported
            // "502 Bad Gateway on a VIS row"). Only a bare local relpath is warmed.
            if (/:\/\//.test(String(dp))) return;
            _last = dp;
            if (_t) clearTimeout(_t);
            _t = setTimeout(function () {
              try {
                var rel = String(dp).replace(/\\/g, "/").replace(/^\/+/, "");
                if (/^__root\d+/.test(rel)) return;
                var key = backend.absPath(rel);
                if (!key) return;
                _prefetchRead(key);
              } catch (e) { /* best-effort */ }
            }, 180);   // dwell between the listing (120) + preview (200) dwells
          }
        }
        return;
      }
      _last = dp;
      if (_t) clearTimeout(_t);
      _t = setTimeout(function () {
        try {
          var rel = String(dp).replace(/\\/g, "/").replace(/^\/+/, "");
          // MULTI-ROOT: hover-prefetch is bound to the LOCAL self-FS backend, so
          // it must run ONLY for rows under the local root. Every row is keyed
          // with a root prefix; the local root is __root0. We REQUIRE an explicit
          // '__root0/<rel>' key and prefetch that <rel>. ANY other shape — an
          // endpoint-root key (__root1+), or a bare endpoint path like
          // 'r/ai-pylon/docs' (gitlab) / a host path — is NOT local; resolving it
          // through the local absPath yields a bogus vfs://<drive>/… url →
          // /v1/vfs/list-tree 404 (the "happens on scroll" hover flood). Skip it.
          var _m = /^__root(\d+)(?:\/(.*))?$/.exec(rel);
          if (!_m) return;                    // no root prefix → endpoint path, skip
          if (_m[1] !== "0") {
            // #10: ENDPOINT row (ssh/gitlab/gerrit/instance, __root1+). Warm its
            // listing via the OWNING root's OWN backend (resolved from the
            // __rootN index) so hovering a remote folder pre-lists it — WITHOUT
            // the local-backend 404 trap (we never resolve it through the local
            // absPath). The endpoint backend's list() populates its own _rec
            // cache, so the click is a hit. Dedup by key; best-effort.
            try {
              if (typeof rootResolver !== "function") return;
              var _epRel = _m[2] || "";
              if (!_epRel) return;             // the endpoint root node itself
              var _epBe = rootResolver(parseInt(_m[1], 10));
              if (!_epBe || !_epBe.list) return;
              var _epKey = (_epBe.__id || "ep") + "\u0000" + _epRel;
              if (_hoverEpWarm[_epKey] && (Date.now() - _hoverEpWarm[_epKey]) < 60000) return;
              _capMap(_hoverEpWarm, _epKey, Date.now(), _WARM_CAP);
              try { Promise.resolve(_epBe.list(_epRel)).catch(function () {}); } catch (e) {}
            } catch (e) {}
            return;
          }
          rel = _m[2] || "";
          if (!rel) return;                   // the root node itself
          // Use the OWNING root's backend (resolved from the __rootN index) — NOT
          // the captured `backend` (which is the workspace self-FS `wsbe`, whose
          // absPath injects the connected ssh host + remote cwd → a compounded
          // vfs://C:/<host>/etc/<rel> url that 404s). The local drive root is
          // __root0 and its backend builds the correct bare vfs://C:/<rel>.
          var _lbe = (typeof rootResolver === "function" ? rootResolver(0) : null) || backend;
          var key = _lbe.absPath ? _lbe.absPath(rel) : null;
          if (!key || _prefetchPending(key)) return;         // in flight → skip
          if (!/^vfs:\/\/[A-Za-z]:\//.test(key)) return;      // self-FS drive urls only
          // Defense: never prefetch a COMPOUNDED local url (a host/scheme leaked
          // into the drive path, e.g. vfs://C:/<fqdn-host>/etc/… from a backend
          // that injected the connected ssh host) — that 404s ("not a directory").
          if (/:\/\//.test(key.replace(/^vfs:\/\//, "")) ||
              /^vfs:\/\/[A-Za-z]:\/[a-z0-9-]+(\.[a-z0-9-]+){2,}\//i.test(key)) return;
          _prefetchTree(key, 1);
        } catch (e) { /* best-effort; never break hover */ }
      }, 120);   // small dwell so a fast sweep doesn't prefetch every row
    });
  }

