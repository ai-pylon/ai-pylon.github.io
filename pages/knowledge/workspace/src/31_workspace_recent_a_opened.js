  function renderOpenedFiles(host) {
    _openedHost = host;
    try { host.style.height = "100%"; host.style.overflow = "hidden"; } catch (e) {}
    _paintOpenedFiles();
  }
  // Coalesce bursts of repaints to ONE per animation frame. A single file open
  // fires _openSetAdd + openTab + api.switch → 2–3 _notify()s → 2–3 full Opened
  // repaints in the same tick. Collapse them to a single paint on the next frame
  // (the structure-signature short-circuit in _paintOpenedFiles then makes a
  // pure-activate paint cheap anyway, but this also drops the redundant work).
  var _ofPaintQueued = false;
  function _paintOpenedFilesSoon() {
    if (_ofPaintQueued) return;
    _ofPaintQueued = true;
    var run = function () { _ofPaintQueued = false; try { _paintOpenedFiles(); } catch (e) {} };
    try {
      if (window.requestAnimationFrame) window.requestAnimationFrame(run);
      else setTimeout(run, 16);
    } catch (e) { run(); }
  }
  // Opened tab explorer instance (so re-renders can reuse/destroy it).
  var _ofFe = null, _ofFeEl = null;
  // Last painted STRUCTURE signature (paths + groups, not the active flag) — an
  // ACTIVATE that leaves the structure unchanged skips the full rebuild so
  // expanded groups don't collapse. Reset on a real rebuild.
  var _ofLastSig = null;
  // Move the active-row highlight in the EXISTING Opened tree (no rebuild), so
  // clicking a file inside a group doesn't collapse the group. Matches the row
  // by its ofPath (robust to the tree-key prefix). Retries a few frames in case
  // the row isn't painted yet.
  function _ofHighlightActive() {
    var host = _ofFeEl;
    if (!host || !host.isConnected) return;
    var cur = state._lastPreviewPath ||
      (state._contentTabs && state._contentTabs.list
        ? (state._contentTabs.list().filter(function (f) { return f.active; })[0] || {}).path
        : null);
    if (!cur) return;
    var key = "of/" + cur;
    var tries = 0;
    var tick = function () {
      tries++;
      var done = false;
      try {
        var rows = host.querySelectorAll(".tree-row");
        [].forEach.call(rows, function (r) {
          var dp = r.dataset ? r.dataset.path : "";
          if (dp && (dp === key || dp.indexOf(key) >= 0 || dp.replace(/^__root\d+\//, "") === key)) {
            [].forEach.call(host.querySelectorAll(".tree-row.active"), function (x) { x.classList.remove("active"); });
            r.classList.add("active"); done = true;
          }
        });
        if (!done && _ofFe && _ofFe.setActive) { try { _ofFe.setActive(key); } catch (e) {} }
      } catch (e) {}
      if (!done && tries < 6) setTimeout(tick, 150);
    };
    tick();
  }
  // Build the synthetic "opened set" node list the explorer renders. Virtual
  // GROUPS become expandable dir nodes (routePrefix grp:<name>); ungrouped open
  // files/folders are top-level leaves. A FOLDER entry (trailing-slash path) is
  // a leaf with a 📁 icon. All real info rides in node.data.ofPath (the content-
  // tab path) / node.data.ofGroup (for group nodes).
  function _ofOpenItems() {
    var ct = state._contentTabs;
    var files = (ct && ct.list) ? ct.list() : [];
    // One-time cleanup: drop folder paths from saved groups (folders don't group).
    try {
      var _g0 = _ofGroups(); var _changed = false;
      Object.keys(_g0).forEach(function (gn) {
        var before = (_g0[gn] || []).length;
        _g0[gn] = (_g0[gn] || []).filter(function (p) { return !/\/$/.test(String(p || "")); });
        if (_g0[gn].length !== before) { _changed = true; if (_g0[gn].length === 0 && before > 0) delete _g0[gn]; }
      });
      if (_changed) _ofSaveGroups(_g0);
    } catch (e) {}
    return { files: files, groups: _ofGroups() };
  }
