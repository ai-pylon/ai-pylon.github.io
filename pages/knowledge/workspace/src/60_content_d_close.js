    function _close(path) {
      // Closing the intro (single x OR via Close all) marks it dismissed for the
      // session so NO auto-reopen path (empty-state, visit-restore, re-render)
      // resurrects it — the authoritative guard behind "close all / close the
      // intro actually removes getting-started.htm".
      try { if (String(path || "").indexOf("getting-started.htm") >= 0) { state._introDismissed = true; if (state._dismissIntroPersistent) state._dismissIntroPersistent(); } } catch (e) {}
      var id = byPath[path];
      if (id && api && api.close) { try { api.close(id); _openSetDel(path); return; } catch (e) {} }
      // Tabs off → remove from the open-set; if other files remain, activate a
      // neighbour so the panel + preview stay coherent (not blanked while files
      // are still open); only clear the view when the set becomes empty.
      _openSetDel(path);
      var wasCurrent = _current && _current.path === path;
      if (wasCurrent) {
        if (_openSet.length) {
          var nxt = _openSet[_openSet.length - 1];
          _current = { name: nxt.name, path: nxt.path };
          try { state._lastPreviewPath = null; previewFile(nxt.name, nxt.path); } catch (e) {}
        } else {
          _current = null;
          try { if (state._contentHost) state._contentHost.innerHTML = ""; } catch (e) {}
        }
      }
      _notify();
    }

    // Close EVERY open file (the sidebar "Close all" + tab menu). Snapshot the
    // path list first (closing mutates the open-set), then close each. The intro
    // (getting-started.htm) is included AND does not resurrect — _bulkClosing
    // suppresses the auto-reopen even when a non-intro tab is the last closed.
    function _closeAll() {
      var paths = _list().map(function (f) { return f.path; });
      _closePaths(paths);
    }
    // Close a SPECIFIC set of paths (a virtual-folder/group "Close all"). Honors
    // the same close path as a single close. Mirrors the tab component's own
    // closeAll: snapshot the ids FIRST, then close each by id (splice-by-id is
    // stable, so no tab is skipped). Tabs-off → close via the open-set.
    function _closePaths(paths) {
      if (!paths || !paths.length) return;
      var want = {}; paths.forEach(function (p) { if (p) want[p] = true; });
      // Closing the intro as part of a bulk close → dismiss it for the session.
      try {
        if (Object.keys(want).some(function (p) { return p.indexOf("getting-started.htm") >= 0; }))
          state._introDismissed = true;
      } catch (e) {}
      _bulkClosing = true;
      _bulkUntil = Date.now() + 1500;   // suppress the intro reopen across async ticks
      try {
        if (api && api.close && tabsC && tabsC.tabs) {
          // Repeatedly close the FIRST still-matching tab by its LIVE id until
          // none remain. CRITICAL: set `suppress` so the component's neighbour
          // re-activation during each close does NOT fire onSwitch → previewFile
          // → openTab, which was RE-ADDING the active tab faster than we closed
          // it (why one tab — the active one — always survived "Close all").
          var _savedSuppress = suppress; suppress = true;
          try {
            var guard = 0, cap = (tabsC.tabs().length || 0) + paths.length + 8;
            while (guard++ < cap) {
              var live = tabsC.tabs(), hit = null;
              for (var i = 0; i < live.length; i++) {
                var rec = byId[live[i].id];
                if (rec && want[rec.path]) { hit = live[i].id; break; }
              }
              if (hit == null) break;
              try { api.close(hit); } catch (e) {}
            }
          } finally { suppress = _savedSuppress; }
          Object.keys(want).forEach(function (p) { _openSetDel(p); });
        } else {
          // Tabs off → remove from the open-set.
          Object.keys(want).forEach(function (p) { try { _close(p); } catch (e) {} });
        }
      } finally {
        try { setTimeout(function () { _bulkClosing = false; }, 0); } catch (e) { _bulkClosing = false; }
      }
      _notify();
    }

    var {_shareSessionLink, _restoreSession} = _createContentTabSession({ _list, _stripVfs, sshUrl, state, _VFS_PARAM, _contentBody, ensure, openTab, _addVfs, previewFile, _activate, getFiles: function () { return window.AppUIFileUtils; } });

    return { ensure: ensure, openTab: openTab, has: function () { return !!api; },
             enabled: _enabled, setEnabled: setEnabled,
             barEl: function () { return bar; },
             // First-class accessor for the LIVE tab body (where content renders),
             // so callers never have to guess via _contentBody().querySelector(
             // '.ws-content-body') — a brittle selector that breaks if the markup
             // changes. Returns the real body element (or null when the strip
             // isn't mounted → feature off / pre-ensure).
             activeBody: function () { return (body && body.isConnected) ? body : null; },
             list: _list, activate: _activate, close: _close,
             closeAll: _closeAll, closePaths: _closePaths,
             suppressIntro: function () { return _bulkClosing || Date.now() < _bulkUntil; },
             shareLink: _shareSessionLink, restoreSession: _restoreSession,
             onChange: function (cb) { if (typeof cb === "function") _changeCbs.push(cb); },
             _notify: _notify,
             setDirty: function (path, on) { if (on) _dirtyPaths[path] = true; else delete _dirtyPaths[path]; } };
  })();
  // Expose the content-tabs manager so the preview editor can mark a file dirty
  // (unsaved edits) → the beforeunload guard + the ● Save indicator.
  state._contentTabs = _contentTabs;
  // Keep the Opened Files side panel in sync with the content tabs: repaint it
  // whenever a tab opens/closes/activates (only if the panel is mounted). Use the
  // rAF-coalesced painter so a single open (which fires 2–3 _notify()s) triggers
  // ONE paint, not three.
  try { _contentTabs.onChange(function () { try { (typeof _paintOpenedFilesSoon === "function" ? _paintOpenedFilesSoon : _paintOpenedFiles)(); } catch (e) {} }); } catch (e) {}
  // Set the active-file route param (shared by tab-switch + restore). Mirrors
  // the explorer's wpath/lpath choice by scope. Short normalize runs after.
