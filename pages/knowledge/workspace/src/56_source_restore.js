  // ---------- first-visit intro + last-visited path (connection-scoped) ------
  // On the very first visit we show the Getting-started doc; afterwards we
  // reopen whatever the user last looked at. Memory is SEPARATE for the
  // connected vs disconnected states (different file scopes are reachable), so
  // switching connection doesn't resurrect an unreachable path.
  function _connScope() {
    return (state.vfs && state.user && state.user !== "guest") ? "conn" : "disc";
  }
  var _INTRO_URL = BASE + "/common/getting-started.htm";
  // PERSISTENT dismiss: once the user EXPLICITLY closes the auto-opened intro, we
  // never auto-show it again — across reloads too (not just this session). Stored
  // in localStorage; the in-session state._introDismissed mirrors it.
  var _INTRO_DISMISS_KEY = "remote_ws.introDismissed";
  function _introDismissed() {
    try { if (state && state._introDismissed) return true; } catch (e) {}
    try { return localStorage.getItem(_INTRO_DISMISS_KEY) === "1"; } catch (e) { return false; }
  }
  function _dismissIntro() {
    try { state._introDismissed = true; } catch (e) {}
    try { localStorage.setItem(_INTRO_DISMISS_KEY, "1"); } catch (e) {}
  }
  // Expose so the content-tabs close path (60_content) can persist the dismiss
  // when the intro tab is closed by any route.
  try { state._dismissIntroPersistent = _dismissIntro; } catch (e) {}
  function _lastVisitKey() { return "remote_ws.lastVisited." + _connScope(); }
  function _rememberVisited(path) {
    if (!path) return;
    // Don't pin the intro doc itself as "last visited".
    if (String(path).indexOf("getting-started.htm") >= 0) return;
    try { localStorage.setItem(_lastVisitKey(), String(path)); } catch (e) {}
    // Also append to the History trail (bounded, dedup-to-front) + repaint it.
    try { _history.push(path); if (typeof _paintHistory === "function") _paintHistory(); } catch (e) {}
  }
  // Open a single ?vfs=<host/path> deep link directly. Absolute url ⇒ resolves no
  // matter the active workspace. If the path is UNDER a remembered-but-inactive
  // workspace, switch to it first so the tree reveals it; else just open.
  var _sourceRestoreFeature, _sourceRestoreGeneration = 0;
  function _openDeepLink(fUrl, options) {
    options = options || {};
    var generation = ++_sourceRestoreGeneration;
    if (!_sourceRestoreFeature) _sourceRestoreFeature = AppUILazyFeature.create({
      src: "source-restore.js?v=2",
      initialize: function (module) { return module.createSourceRestore({state, jget, jpost, status, workspaceRoot, previewFile,
        get _showIntro() { return typeof _showIntro === "function" ? _showIntro : undefined; },
        get _visRevealInTree() { return typeof _visRevealInTree === "function" ? _visRevealInTree : undefined; },
        get _contentBody() { return typeof _contentBody === "function" ? _contentBody : undefined; },
        get _parseArchiveMember() { return typeof _parseArchiveMember === "function" ? _parseArchiveMember : undefined; },
        get _revealInWorkspaceTree() { return typeof _revealInWorkspaceTree === "function" ? _revealInWorkspaceTree : undefined; },
        get _afterWorkspaceSwitch() { return typeof _afterWorkspaceSwitch === "function" ? _afterWorkspaceSwitch : undefined; },
        get _autoWorkspaceForOutsidePath() { return typeof _autoWorkspaceForOutsidePath === "function" ? _autoWorkspaceForOutsidePath : undefined; },
        get _ownFolderWorkspace() { return typeof _ownFolderWorkspace === "function" ? _ownFolderWorkspace : undefined; },
        get _urlParam() { return typeof _urlParam === "function" ? _urlParam : undefined; },
        get _openFolderTable() { return typeof _openFolderTable === "function" ? _openFolderTable : undefined; },
        get _wsPrepareOffer() { return typeof _wsPrepareOffer === "function" ? _wsPrepareOffer : undefined; }}); }
    });
    return _sourceRestoreFeature.load().then(function (feature) {
      if (generation !== _sourceRestoreGeneration || options.signal && options.signal.aborted) return false;
      return feature.openDeepLink(fUrl);
    }).catch(function (error) { if (generation === _sourceRestoreGeneration) status("Could not restore location: " + error.message); });
  }

  // #36: derive the file's OWN containing folder as a {path, name} workspace
  // candidate — the fallback mount when a deep-linked file matches NO known
  // workspace and isn't a sibling of the active one. Returns null for a path we
  // shouldn't auto-mount (empty / a bare drive root / no parent segment), so the
  // caller falls back to a plain open. Preserves the original drive casing.
  function _ownFolderWorkspace(absPath) {
    try {
      var norm = String(absPath || "").replace(/\\/g, "/").replace(/\/+$/, "");
      if (!norm) return null;
      var slash = norm.lastIndexOf("/");
      if (slash <= 0) return null;                 // no parent folder (or bare root)
      var folder = norm.slice(0, slash);
      // Refuse a bare drive/root ("C:" or "") — mounting a whole drive as a
      // workspace is almost never intended; let the caller plain-open instead.
      if (!folder || /^[A-Za-z]:$/.test(folder) || folder === "") return null;
      var name = folder.split("/").pop() || folder;
      return { path: folder, name: name };
    } catch (e) { return null; }
  }

  // Derive the sibling TOP-LEVEL folder to auto-register as a workspace for a
  // deep-linked file that lives OUTSIDE every known workspace. Rule: if the file
  // is under the PARENT of the active workspace (…/remote-ws/<X>/… when the
  // active workspace is …/remote-ws/<active>), the auto-workspace is
  // …/remote-ws/<X>. Returns {path, name} (absolute, with the ORIGINAL drive
  // casing taken from the matched root) or null when no safe sibling applies.
  function _autoWorkspaceForOutsidePath(absPath, current, opts) {
    try {
      var norm = function (p) { return String(p || "").replace(/\\/g, "/").replace(/\/+$/, ""); };
      var low = function (p) { return norm(p).toLowerCase(); };
      // The reference roots whose PARENT we compare against: the current active
      // workspace plus every remembered option (prefer the deepest useful one).
      var refs = [];
      if (current) refs.push(norm(current));
      (opts || []).forEach(function (o) { if (o && o.path) refs.push(norm(o.path)); });
      var ap = norm(absPath);         // file abs (may be a file, not a dir)
      var apLow = ap.toLowerCase();
      var best = null;
      refs.forEach(function (ref) {
        var parent = ref.slice(0, ref.lastIndexOf("/"));   // …/remote-ws
        if (!parent) return;
        var pLow = parent.toLowerCase();
        if (apLow.indexOf(pLow + "/") !== 0) return;        // file not under this parent
        var restFrom = ap.slice(parent.length + 1);         // RRP/CSR/x.msg (orig casing)
        var seg = restFrom.split("/")[0];                   // RRP
        if (!seg) return;
        // Skip if the derived folder IS a known workspace (would've matched above)
        var cand = parent + "/" + seg;
        var candLow = cand.toLowerCase();
        if (candLow === ref.toLowerCase()) return;          // that's the active ws itself
        // Prefer the match whose parent is DEEPEST (closest common ancestor).
        if (!best || parent.length > best._plen) {
          best = { path: cand, name: seg, _plen: parent.length };
        }
      });
      if (best) { delete best._plen; return best; }
    } catch (e) {}
    return null;
  }

  var _introRestored = false;
  function _restoreVisitedOrIntro() {
    // Run ONCE per load, after identity settles (so _connScope is correct).
    if (_introRestored) return;
    _introRestored = true;
    // SHARED SESSION (#8): a ?session= link restores a whole multi-file session
    // (ordered open tabs + active). Takes precedence over the single-file
    // deep-link / last-visited / intro. If it restores, we're done.
    try {
      var _ct = state._contentTabs;
      if (_ct && _ct.restoreSession && _ct.restoreSession()) return;
    } catch (e) { /* fall through to the normal restore */ }
    // If the URL carries an explicit FILE PATH (deep link), the workspace/local
    // tree restore opens THAT file — don't override it with last-visited/intro.
    try {
      var _f = _readDeepLink();
      if (_f) {
        // #19: carry an optional &line=N anchor so the text previewer scrolls to
        // + flashes that line once the file opens.
        try { state._deepLinkLine = (typeof _readDeepLinkLine === "function") ? _readDeepLinkLine() : 0; } catch (e) {}
        // Single canonical deep-link: open the absolute vfs url DIRECTLY (not via
        // tree-restore), so it resolves regardless of the active workspace. If
        // the path lives under a REMEMBERED workspace that isn't active, switch
        // to it first so the tree also reveals it; otherwise just open.
        _openDeepLink(_f);
        return;
      }
      var q = new URLSearchParams(window.location.search);
      if (q.get("template_file") || q.get("template")) {
        return;
      }
    } catch (e) { /* best-effort */ }
    // A BARE url (no file path): reopen the LAST-OPENED file for this scope if we
    // remembered one; otherwise land on the Getting-started doc. (No one-time
    // "seen" gate — a bare visit with nothing remembered always shows the intro,
    // per the contract "URL without a file path → common/getting-started.htm".)
    var last = null;
    try { last = localStorage.getItem(_lastVisitKey()); } catch (e) {}
    if (last) {
      var nm = String(last).split("/").pop() || last;
      try { previewFile(nm, last); } catch (e) {}
      // Make the restore EXPLICIT in the URL so the address bar points at the
      // reopened file (shareable/bookmarkable, same as a deep link). Workspace
      // scope (local:// common/guest + the pod-local scratch) → wpath; the
      // connected remote repo tree → lpath.
      try { _setRouteForRestored(last); } catch (e) {}
      return;
    }
    _showIntro();
  }
  // Write the appropriate deep-link route param for a RESTORED file path, so a
  // bare-URL visit that reopened the last file now shows that file in the URL.
  function _routePathForUrl(p) {
    // The explorer deep-link restore expects the tree form (routePrefix-relative,
    // e.g. "guest/x.md" / "common/x.pptx"), NOT the vfs url. Clean single-form:
    // a self-scope vfs://{selfHost}/{scope}/rel -> "scope/rel"; a remote host
    // vfs://{host}/abs -> its absolute path (lpath handles absolute paths).
    p = String(p || "");
    try {
      var pu = _vfsurl.parse(p);
      if (_vfsurl.isScope(pu.host)) {
        return pu.host + "/" + String(pu.path || "").replace(/^\/+/, "");
      }
      if (pu.host) return pu.path;     // remote host → its absolute path
    } catch (e) { /* fall through */ }
    return p;
  }
  function _setRouteForRestored(path) {
    // Single deep-link param: previewFile already writes ?vfs=<host/path> on open,
    // so this just ensures it's set for the restored path (belt-and-suspenders).
    try {
      var fu = sshUrl(String(path || ""));
      if (/^vfs:\/\//.test(fu)) _writeDeepLink(fu);
    } catch (e) { /* best-effort */ }
  }
  function _showIntro() {
    // Open the Common-served Getting-started doc IN the content pane (not a new
    // tab) so first-run users land on it. It's a Common-scope file.
    // SKIP during/just-after a bulk "Close all": otherwise closing every file
    // would immediately resurrect the intro (reported: "close all doesn't remove
    // getting-started.htm").
    try {
      var _ctm = state && state._contentTabs;
      if (_ctm && _ctm.suppressIntro && _ctm.suppressIntro()) return;
    } catch (e) {}
    // Once the user has EXPLICITLY dismissed the intro, never auto-reopen it —
    // persistent across reloads (localStorage), not just this session.
    try { if (_introDismissed()) return; } catch (e) {}
    try {
      var _shgs = String((state && state.selfEndpoint) || "http://localhost");
      previewFile("getting-started.htm", "vfs://" + _shgs + "/common/getting-started.htm");
    } catch (e) {}
  }

