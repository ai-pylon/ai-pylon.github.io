  // ONE dot-entry policy for every tree (Browse + Workspace): an entry whose name starts with "." - a dot FILE
  // or a dot FOLDER (.pylon-ws, .kiro, .git, ...) - is hidden unless "Show hidden files" is on. The backends
  // keep returning dot entries (the listing cache holds the full listing); the AppUI explorer applies
  // `entryFilter` (= _hideDotEntry) after the cache, so flipping the setting only needs a tree refresh.
  var _SHOW_HIDDEN_KEY = "showHiddenFiles";
  function showHiddenFiles() {
    try { return _ls.get(_SHOW_HIDDEN_KEY) === "1"; } catch (e) { return false; }
  }
  function _isDotName(name) { return String(name == null ? "" : name).charAt(0) === "."; }
  // true -> HIDE this listing entry (AppUI explorer `entryFilter`)
  function _hideDotEntry(entry) {
    if (!entry || !_isDotName(entry.name)) return false;
    return !showHiddenFiles();
  }
  // Persist the setting and re-list every live tree (the explorers' refresh re-reads the cache, no re-fetch).
  function setShowHiddenFiles(on) {
    try { if (on) _ls.set(_SHOW_HIDDEN_KEY, "1"); else _ls.remove(_SHOW_HIDDEN_KEY); } catch (e) {}
    ["_wsFe", "_wfFe"].forEach(function (k) {
      try { var fe = state[k]; if (fe && typeof fe.refresh === "function") fe.refresh(); } catch (e) {}
    });
    return showHiddenFiles();
  }
