  // ---------- CONTENT TABS -------------------------------------------------
  // A tab bar across the top of #app-content: each open file is a tab; the body
  // below shows the active file's preview. Switching a tab re-previews that
  // file (server-cached, cheap). Backed by the framework AppUITabs component.
  // Lazily built on the first previewFile; a no-op (returns null) if AppUITabs
  // isn't present → previewFile falls back to rendering straight into the host.
  var _contentTabs = (function () {
    var api = null, bar = null, body = null, tabsC = null, suppress = false;
    var _bulkClosing = false;  // true during closeAll/closePaths → never reopen the intro
    var _bulkUntil = 0;        // timestamp: suppress intro until this moment (covers async ticks)
    var byId = Object.create(null);        // tabId -> {name, path}
    var byPath = Object.create(null);      // path  -> tabId
    var restoring = false;  // true while re-opening persisted tabs (skip persist churn)
    var _dirtyPaths = Object.create(null);   // path -> true when that file has unsaved editor changes
    var _changeCbs = [];    // Opened-Files panel listeners (re-render on tab change)
    var _current = null;    // {name,path} of the previewed file — tracked even when the tab strip is OFF
    // Ordered open-set tracked INDEPENDENTLY of the visual tab strip, so the
    // Opened-Files panel is a true multi-file list even when View ▸ File tabs is
    // OFF (previously it showed only _current = the single active file). Each
    // openTab appends/moves-to-end; _close removes. [{name, path}], unique by path.
    var _openSet = [];
    // Per-path scroll position (#178): remember where the user was in each file's
    // preview so re-opening/switching back restores the scroll, not jumps to top.
    var _scrollMemory = _createContentScrollMemory({
      getElement: function () { try { return body || (_contentBody && _contentBody()) || null; } catch (e) { return null; } },
      getCurrentPath: function () { return _current && _current.path; }
    });
    var _saveScroll = _scrollMemory.save, _restoreScroll = _scrollMemory.restore;
    function _openSetAdd(name, path) {
      if (!path) return;
      _openSet = _openSet.filter(function (e) { return e.path !== path; });
      _openSet.push({ name: name, path: path });
    }
    function _openSetDel(path) {
      _openSet = _openSet.filter(function (e) { return e.path !== path; });
    }
    function _notify() {
      // Path-independent EMPTY-STATE reconciliation: whenever the open-set
      // becomes empty (single close, Close-all, close-others — any path), make
      // sure the content pane carries NO stale file view. The per-close handlers
      // try to clear the body, but the header/preview could linger if the close
      // went through a path that didn't (the reported bug: "No files open." in
      // the sidebar, yet the content header still named the previous file). This
      // is the one authoritative clear. Skipped while the intro is about to
      // re-open (bulk-close window) so we don't blank it a tick before it shows.
      try {
        if (_list().length === 0) {
          _current = null;
          state._lastPreviewPath = null;
          var _b = _contentBody && _contentBody();
          if (_b && _b.isConnected && _b.innerHTML) _b.innerHTML = "";
          try { document.title = (state._appTitle || "Workspace"); } catch (e) {}
        }
      } catch (e) { /* best-effort */ }
      try { _changeCbs.forEach(function (cb) { try { cb(); } catch (e) {} }); } catch (e) {}
    }
    // Warn before a reload / tab-close / navigate-away if ANY open file has
    // unsaved edits (the editor is writable-by-default, so this guards the real
    // data-loss paths). The visible ● on the Save button covers the in-page case.
    try {
      window.addEventListener("beforeunload", function (e) {
        var any = false; for (var k in _dirtyPaths) { if (_dirtyPaths[k]) { any = true; break; } }
        if (any) { e.preventDefault(); e.returnValue = ""; return ""; }
      });
    } catch (e) {}
    function _enabled() {
      try { return _ls.get("contentTabs") !== "0"; } catch (e) { return true; }
    }
    const tabSession = _createContentTabPersistence({
      getStorage: function () { return localStorage; }, getScope: _connScope,
      isSelfScope: function (path) { return _vfsurl.isSelfScope(path); },
      isIntroDismissed: function () { return !!state._introDismissed; }
    });
    function _persist() {
      if (!restoring) tabSession.save(api, byId);
    }
