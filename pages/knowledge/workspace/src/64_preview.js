  function previewFile(name, path, options) {
    _visPageRequest++;  // a pending provider-page lookup must not replace a newer selection
    (window.AppUILogger?.console('knowledge/workspace') || console).log("[twin] previewFile", { name: name, path: path });
    // VIS node: a vis://<provider>/<path> uri is NOT a VFS file — preview it by
    // opening the VIS node (knowledge/vis.open, rendered) straight into the
    // content pane. This is how a VIS PROVIDER previews in the workspace (the
    // steering point): clicking/citing a vis node shows its content + summary,
    // not a doomed VFS read. Routed here so previewFile works as the single open
    // entry for files AND vis nodes.
    try {
      var _vp = String(path || "").replace(/^__root\d+\//, "");   // tolerate a tree-key prefix
      if (/^vis:\/\//i.test(_vp) && typeof _visPreviewInPane === "function") {
        _visPreviewInPane(name, _vp.replace(/\/+$/, ""));
        return;
      }
    } catch (e) {}
    // APP-PAGE tab ("app-page:<url>": a file in an app previewer's own tab,
    // e.g. opened by the chat's ui_open_tab) — rendered by 15_…_dispatch_tabs.
    try { if (String(path || "").indexOf(_APP_PAGE) === 0) { _wsRenderAppPageTab(name, String(path)); return; } } catch (e) {}
    // GUARD: the not-connected SSH endpoint HINT node is not a real file — never
    // preview it (a stray open / deep-link restore would 409 on /v1/vfs/read).
    try { if (/(^|\/)__connect_hint__$/.test(String(path || ""))) { if (typeof signInDialog === "function") signInDialog({}); return; } } catch (e) {}
    // #ssh-ensure: a REMOTE (ssh) file open — ensure a session is staged BEFORE
    // any read/preview, so a COLD deep-link / first open doesn't fail with "no
    // credential for user@host". The server auto-detects the key from ~/.ssh/
    // config (no user sent). One-shot re-entry: ensure, then re-invoke once; a
    // per-path guard prevents a loop, and a non-ssh/local url is a no-op (the
    // helper resolves true immediately). Only re-enter when the session isn't
    // already known-staged (so a normal re-open isn't delayed).
    try {
      var _pp = String(path || "");
      var _sm = /^(?:vfs:\/\/)?ssh:\/\/([^/]+)/i.exec(_pp);
      if (_sm && typeof _ensureSshSession === "function") {
        var _h = (_sm[1] || "").toLowerCase();
        var _known = false;
        try { _known = !!(_sshEnsureOk && _sshEnsureOk[_h]); } catch (e) {}
        if (!_known && state._pfEnsuring !== _pp) {
          state._pfEnsuring = _pp;
          _ensureSshSession(_pp).then(function () {
            try { state._pfEnsuring = null; previewFile(name, path); } catch (e) { state._pfEnsuring = null; }
          });
          return;   // the re-invoke above continues the open once staged
        }
        state._pfEnsuring = null;
      }
    } catch (e) {}
    // GUARD: a COMPOUNDED/endpoint path (a backend-chaining artifact, e.g.
    // 'vfs://C:/<host>/https://gitlab…') is not a real file — opening it 400s.
    // NOTE: a legit remote url is vfs://ssh://host/path (TWO '://' but valid), so
    // we DON'T flag on scheme-count; we flag only a web url embedded UNDER a path
    // segment (…/https://… or a drive path carrying an http url). A LEADING http(s) endpoint (vfs://http://<self>:8766/common/…,
    // the self endpoint the intro and Common use) is a legit address the server reads - only what FOLLOWS it is checked.
    try {
      var _ps = String(path || "");
      var _psRest = _ps.replace(/^vfs:\/\/https?:\/\/[^/]+/i, "");
      if (/\/https?:\/\//i.test(_psRest) || /^vfs:\/\/[A-Za-z]:\/.*:\/\//i.test(_ps)) {
        try { status && status("can't open that node (endpoint path)"); } catch (e) {}
        try { console.warn("[workspace] previewFile refused a compounded path:", _ps, new Error("caller").stack); } catch (e) {}
        return;
      }
    } catch (e) {}
    // Clear a stale ?previewer= when opening a DIFFERENT file than last time, so
    // a previewer pinned for one file (e.g. Spreadsheet on an .xlsm) doesn't
    // leak onto the next. The param is kept when re-opening the SAME path (a
    // re-render / layout change). Office then defaults to sysdoc again.
    try {
      if (state._prevPrevPath && state._prevPrevPath !== String(path) && typeof _setUrlParam === "function") {
        _setUrlParam("previewer", "");
      }
      state._prevPrevPath = String(path);
    } catch (e) {}
    // CONVERT-ON-PREVIEW: previewing a convertible file is the trigger to PERSIST
    // its converter twins co-located (<stem>.html/.md/<stem>_files). Best-effort
    // + idempotent server-side; on a fresh write, refresh the tree so the new
    // group appears. Fire-and-forget — never blocks or breaks the preview.
    try { _maybeConvertSaveOnPreview(path); } catch (e) {}
    // The file-explorer tree uses a synthetic "__rootN" key for a path-less
    // root; it must never appear in a real vfs path. Strip the segment anywhere
    // it leaks in (leading, mid, or right after the scheme host) so the URL,
    // the coalesce key, and the FPT ↻ Refresh write all target the REAL location.
    try {
      path = String(path == null ? "" : path)
        .replace(/\/__root\d+(?=\/|$)/g, "")         // mid/trailing /__rootN
        .replace(/^__root\d+\//, "")                 // leading __rootN/
        .replace(/(vfs:\/\/[^/]+)\/__root\d+(?=\/|$)/i, "$1");  // right after scheme host
    } catch (e) {}
    // OPEN-AS-HTM: a convertible office/pdf SOURCE opens its rendered <stem>.htm
    // twin (which streams on the fly) instead of the binary. _redirectToHtmTwin
    // ensures the twins exist (convert-save, idempotent) then re-enters
    // previewFile with the .htm path; refreshes the tree so the italic group
    // shows with .htm selected. Returns true when it took over this open.
    try {
      if (typeof _redirectToHtmTwin === "function" && _redirectToHtmTwin(name, path, options)) return;
      // Reaching here with a non-source (or the .htm itself) → clear the guard so
      // a later re-open of the source can redirect again.
      var _pbase = String(path || "").split("#")[0].split("?")[0];
      var _pext = (_pbase.lastIndexOf(".") >= 0 ? _pbase.slice(_pbase.lastIndexOf(".") + 1) : "").toLowerCase();
      if (!_HTM_REDIRECT_EXT[_pext] && state._htmRedirectFor) state._htmRedirectFor = null;
      // OPEN-AS-TWIN directly: a deep-link / open of a DERIVED twin itself
      // (<stem>.htm / .html / .md) should ALSO reveal + expand its source group
      // in the tree and keep the twin selected — so ?vfs=…/<stem>.htm behaves
      // like opening the group (same italic twins, .htm highlighted). Find the
      // sibling SOURCE doc (same stem, a convertible source ext) and reveal that
      // group; the twin we're opening is the one to select.
      if ((_pext === "htm" || _pext === "html" || _pext === "md") && typeof _revealTwinGroup === "function") {
        try { _revealTwinGroup(_pbase); } catch (e) {}
      }
      // NON-REDIRECTED CONVERTIBLE SOURCE (.msg / .rtf / web .html): these render
      // in place (the inline email / html renderer) rather than redirecting to
      // their .htm twin, so the twin-reveal above (gated on the twin exts) never
      // fires for them. Still convert-save persists their twins — so reveal +
      // GROUP the source with its twins in the tree here, otherwise the created
      // .htm/.md/_files stay invisible (the reported "I don't see anything
      // created"). Convert-save already fired via _maybeConvertSaveOnPreview; the
      // reveal reacts to the files/changed event + short settle ticks.
      else if (_COLOCATE_EXT[_pext] && typeof _revealTwinGroup === "function"
               && _pbase.indexOf("!") < 0) {
        try { _revealTwinGroup(_pbase); } catch (e) {}
      }
    } catch (e) {}
    // ARCHIVE MEMBER: a file INSIDE a .zip is addressed as {archive}!{member}
    // (the internal tree uses a NUL separator; normalize it to "!"). Such a path
    // is NOT a real FS file — route it to the member extractor + preview, and
    // write a CLEAN deep-link ?vfs={archive}!{member}. Never let the raw NUL path
    // become a vfs url (that produced the broken "demo.zipd/f.txt").
    try {
      var _am = _parseArchiveMember(path);
      if (_am) {
        var _memberUrl = _am.archive + "!" + _am.member;
        if (!state._suppressDeepLink) _writeDeepLink(_memberUrl);
        // Record it as a first-class OPEN entry (clean ! path) so the Opened
        // panel / tabs track it and it is re-openable + has a valid Properties
        // path — then render the extracted member into the content body.
        try {
          var _mhost = _contentBody() || state._contentHost || document.querySelector("#app-content");
          if (_mhost) _contentTabs.ensure(_mhost);
          _contentTabs.openTab(name, _memberUrl);
        } catch (e) {}
        _previewArchiveMember(_am.archive, _am.member, name, null);
        try { _syncTreeSelection(_memberUrl); } catch (e) {}
        return;
      }
    } catch (e) { /* fall through to normal preview */ }
    // DEEP LINK (single canonical param): the shareable URL names the open file
    // by its scheme-stripped vfs path — ?vfs={host}/{abs}. This REPLACES the old
    // root-relative wpath/lpath split (which broke when the active workspace
    // changed). Opening is driven by this absolute url directly, not by a
    // tree-restore, so a link resolves regardless of which workspace is active.
    try {
      if (!state._suppressDeepLink) {
        var _fu = sshUrl(path);
        if (/^vfs:\/\//.test(_fu)) _writeDeepLink(_fu);
      }
    } catch (e) { /* best-effort */ }
    // Keep the file-tree selection in step with the open (no-op if the open came
    // FROM a tree click — expandTo to the already-active node does nothing).
    try { _syncTreeSelection(sshUrl(path)); } catch (e) {}
    // COALESCE rapid duplicate opens of the SAME path. On load, THREE sources
    // can fire previewFile for one file almost simultaneously — the workspace
    // tree restoring ?wpath=, the local tree's onSelect, and the last-visited
    // restore — which previously opened 3 concurrent preview streams (3 server
    // conversions). Skip a repeat open of the same path within a short window.
    // Time-based + self-clearing (NOT a sticky flag) so it can never wedge the
    // preview; a genuinely new target (different path) always proceeds.
    try {
      var _now = Date.now();
      if (state._lastPreviewPath === path && (_now - (state._lastPreviewAt || 0)) < 1500) {
        return;  // identical open already handled moments ago — ignore the dupe
      }
      // A force-sysdoc Open-with choice applies ONLY to the file it was made for;
      // opening a different path clears it.
      if (state._forceSysdocPath && state._forceSysdocPath !== path) {
        state._forceSysdocPath = null;
      }
      state._lastPreviewPath = path;
      state._lastPreviewAt = _now;
      // Notify the chat surface (+ any listener) that the current view changed,
      // so its workspace indicator + per-turn file context update INSTANTLY
      // instead of waiting for the 4s idle poll. `_currentViewContext` reads
      // `state._lastPreviewPath`, which we just set — so this fires from the one
      // authoritative selection point. (TODO.sidebar-chat A.)
      try { window.dispatchEvent(new CustomEvent("workspace-changed", { detail: { path: path } })); } catch (e) {}
    } catch (e) { /* best-effort */ }
    // TEMPLATE is PER-DOCUMENT: when opening a DIFFERENT file than the one the
    // active template was set for, clear it (URL ?template_file= + stash +
    // persisted sysdoc option) so the previous file's template does NOT stick to
    // the new file. The deep-link case (template set FOR this path on load) is
    // honored because _tmplForPath is set to this path right after. Only clears
    // when a template is actually active and the path changed.
    try {
      var _activeTmpl = _urlTemplate();
      if (_activeTmpl && state._tmplForPath && state._tmplForPath !== path) {
        state._tmplArg = null;
        try { _setPreviewerOpt("sysdoc", "template_file", ""); } catch (e) {}
        try { _setUrlParam("template_file", ""); } catch (e) {}
        _activeTmpl = null;
      }
      // Record which path the (remaining) active template belongs to.
      state._tmplForPath = _activeTmpl ? path : null;
    } catch (e) { /* best-effort */ }
    // The file-explorer writes its route param (verbose appui.<id>.<key>) on
    // select AFTER this runs — normalize the address bar to the short alias on
    // the next tick so a shared URL shows ?wpath=/?lpath=, not the verbose form.
    // Guarded by _routeClearArmed so it never strips the verbose param before the
    // trees finish reading it during the initial load-restore window.
    try { setTimeout(function () { if (_routeClearArmed) _normalizeUrlToShort(); }, 0); } catch (e) {}
    // Remember what the user is looking at so a return visit reopens it. The
    // key is SCOPED to the connection state (connected vs disconnected) because
    // the available file scopes differ — a remote ssh:// path is meaningless
    // when disconnected, and a disconnected Guest/Common view shouldn't override
    // the connected view. getting-started.htm (the first-visit doc) is NOT
    // recorded, so dismissing it doesn't pin it as the "last visited".
    try { _rememberVisited(path); } catch (e) {}
    // LIVE PREVIEW: if this is a .htm (typically a converted twin), register it
    // so a file-watch change to it re-renders the preview on the fly. Non-.htm
    // opens clear the registration (handled inside _registerLivePreview).
    try {
      if (typeof _registerLivePreview === "function") {
        _registerLivePreview(path, (typeof sshUrl === "function" ? sshUrl(path) : path), name);
      }
    } catch (e) {}
    // Reflect the active file in the document TITLE ("Workspace — <file>")
    // so the browser tab + history entry name the open document.
    try {
      var _base = (state._appTitle || "Workspace");
      document.title = name ? (_base + " — " + name) : _base;
    } catch (e) {}
