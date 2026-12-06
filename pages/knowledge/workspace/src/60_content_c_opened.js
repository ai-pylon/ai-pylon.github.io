    function _list() {
      // AUTHORITATIVE SOURCE: _openSet — the independent ordered open-set,
      // maintained on every openTab/close REGARDLESS of whether the visual tab
      // strip is mounted. The tab strip (tabsC.tabs()) is VOLATILE — mid-reset /
      // not-yet-mounted it returns empty, and reading it as the primary source
      // made the Opened panel flicker between the full list and a single file
      // (the reported "sometimes shown, sometimes only the current file"). So we
      // base the list on _openSet and only use the strip to resolve the ACTIVE
      // path + ordering when it's available.
      var out = [];
      // Resolve the active path (prefer the strip's notion, else _current).
      var act = null;
      try { if (api && api.active) { var a = tabSession.activeId(api); act = a && byId[a] ? byId[a].path : null; } } catch (e) {}
      if (!act && _current) act = _current.path;
      if (_openSet.length) {
        // Prefer the strip's ORDER when it covers the same paths (tab reordering
        // via drag); else keep _openSet order. Build from _openSet so NOTHING is
        // dropped even if the strip is momentarily empty.
        var _order = null;
        try {
          if (tabsC && tabsC.tabs) {
            var _ids = tabsC.tabs();
            if (_ids && _ids.length) {
              _order = _ids.map(function (t) { var r = byId[t.id]; return r ? r.path : null; }).filter(Boolean);
            }
          }
        } catch (e) {}
        var _src = _openSet.slice();
        if (_order && _order.length === _openSet.length) {
          // Reorder _openSet to match the strip order (same membership).
          var _byP = Object.create(null); _openSet.forEach(function (e) { _byP[e.path] = e; });
          var _reordered = _order.map(function (p) { return _byP[p]; }).filter(Boolean);
          if (_reordered.length === _openSet.length) _src = _reordered;
        }
        _src.forEach(function (e) {
          out.push({ name: e.name, path: e.path, active: (e.path === act), dirty: !!_dirtyPaths[e.path] });
        });
        return out;
      }
      // Nothing in the open-set but a file is previewed → show just it.
      if (_current && _current.path) {
        out.push({ name: _current.name, path: _current.path, active: true, dirty: !!_dirtyPaths[_current.path] });
      }
      return out;
    }
    function _activate(path) {
      var id = byPath[path];
      var _isFolder = /\/$/.test(String(path));
      if (id && api && api.switch) {
        try {
          var _wasActive = false;
          try { var _a = tabSession.activeId(api); _wasActive = !!(_a && _a === id); } catch (e) {}
          if (!_isFolder || !_wasActive) api.switch(id);
          // Re-render an already-active folder directly, avoiding a redundant
          // switch/onSwitch render. Some tab adapters also skip onSwitch for
          // an unchanged selection. Keep the shared body and tab strip intact.
          if (_isFolder && _wasActive) {
            try {
              // The tab BODY (where content renders) — not the outer host (which
              // holds [bar, body]). Use the module's real `body` element directly
              // (first-class), falling back to the selector only if it's somehow
              // detached. Rendering into the outer host would clobber the strip.
              var _b = (body && body.isConnected) ? body : null;
              if (!_b) {
                var _outer = _contentBody && _contentBody();
                _b = (_outer && _outer.querySelector) ? (_outer.querySelector(".ws-content-body") || _outer) : _outer;
              }
              var _fu0 = String(path).replace(/\/+$/, "");
              if (typeof _openFolderTable === "function") _openFolderTable(_fu0, _fu0.split("/").pop(), { skipTab: true, host: _b });
            } catch (e) {}
          }
          return;
        } catch (e) {}
      }
      // Tabs off → just (re-)preview the file; _current drives the panel.
      try { _saveScroll(_current && _current.path); } catch (e) {}
      var rec = (byId[id] || {}); var nm = rec.name || (_current && _current.path === path ? _current.name : (String(path).split("/").pop() || path));
      // A FOLDER tab (trailing-slash path) re-opens the folder SUMMARY, not a
      // file preview — route it to _openFolderTable (strip the marker slash).
      if (/\/$/.test(String(path))) {
        try {
          var _fu = String(path).replace(/\/+$/, "");
          var _fn = (rec.name || _fu.split("/").pop() || "folder").replace(/\/+$/, "");
          if (typeof _openFolderTable === "function") { _openFolderTable(_fu, _fn); return; }
        } catch (e) {}
      }
      try { state._lastPreviewPath = null; previewFile(nm, path); } catch (e) {}
      try { _restoreScroll(path); } catch (e) {}
    }
