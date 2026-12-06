  function _ofFooterHtml() {
    return '<div class="of-footer" style="position:sticky;bottom:0;display:flex;gap:6px;' +
      'padding:6px 8px;border-top:1px solid var(--border,#3f4147);background:var(--shell-chrome,var(--bg-elevated,#2b2d31))">' +
      '<button id="of-newfolder" class="ai-btn" style="flex:1;font-size:11px;padding:3px 6px" ' +
      'title="Create a virtual folder, then drag opened files into it">&#128193; New folder</button>' +
      '<button id="of-share" class="ai-btn" style="flex:1;font-size:11px;padding:3px 6px" ' +
      'title="Copy a shareable link that reopens this exact set of files">&#128279; Share</button>' +
      '<button id="of-closeall" class="ai-btn" style="flex:1;font-size:11px;padding:3px 6px" ' +
      'title="Close every open file">&#10005; Close all</button></div>';
  }
  function _wireOpenedFooter(host) {
    var nf = host.querySelector("#of-newfolder");
    if (nf) nf.onclick = function () { var n = _ofCreateGroup(); if (n) _paintOpenedFiles(); };
    var sh = host.querySelector("#of-share");
    if (sh) sh.onclick = function () {
      var ct = state._contentTabs;
      var link = (ct && ct.shareLink) ? ct.shareLink() : "";
      if (!link) { status("open a file first to share a session"); return; }
      try { (navigator.clipboard && navigator.clipboard.writeText) ? navigator.clipboard.writeText(link) : 0; } catch (e) {}
      status("session link copied (" + ((ct.list() || []).length) + " files)");
    };
    var ca = host.querySelector("#of-closeall");
    if (ca) ca.onclick = function () {
      var ct = state._contentTabs;
      if (ct && ct.closeAll) ct.closeAll();
      try { _paintOpenedFiles(); } catch (e) {}
    };
  }
  // Right-click a virtual folder → Close all in it, rename, remove.
  function _openedGroupMenu(ev, gname) {
    ev.preventDefault(); ev.stopPropagation();
    var ct = state._contentTabs;
    var items = [
      { label: "Close all in folder", action: function () {
          var g = _ofGroups(); var paths = (g[gname] || []).slice();
          if (ct && ct.closePaths) ct.closePaths(paths);
          try { _paintOpenedFiles(); } catch (e) {}
        } },
      { separator: true },
      { label: "Rename folder…", action: function () {
          var nn = null; try { nn = window.prompt("Rename folder:", gname); } catch (e) {}
          if (nn != null) { _ofRenameGroup(gname, nn); _paintOpenedFiles(); }
        } },
      { label: "Remove folder (keep files)", action: function () {
          var g = _ofGroups(); delete g[gname]; _ofSaveGroups(g); _paintOpenedFiles();
        } }
    ];
    try {
      if (window.AppUIContextMenu && AppUIContextMenu.show) AppUIContextMenu.show(ev, items);
      else if (window.AppUIContextMenu && AppUIContextMenu.open) AppUIContextMenu.open(ev, items);
    } catch (e) {}
  }
  function _ofGroupDrop(srcPath, dstPath) {
    // Folders never group: a folder entry (trailing-slash path) can be neither
    // the dragged item nor the drop target of a virtual-folder grouping — it's
    // not a file. Ignore the drop so a folder stays a plain top-level row.
    if (/\/$/.test(String(srcPath || "")) || /\/$/.test(String(dstPath || ""))) return;
    var g = _ofGroups();
    for (var name in g) { g[name] = (g[name] || []).filter(function (p) { return p !== srcPath; }); }
    var dstGroup = _ofGroupOf(dstPath);
    if (dstGroup) {
      if (g[dstGroup].indexOf(srcPath) < 0) g[dstGroup].push(srcPath);
    } else {
      var gname = (String(dstPath).split("/").pop() || "Group") + " group";
      g[gname] = [dstPath, srcPath];
    }
    // Keep empty groups (user may have made them on purpose); only drop the
    // transient auto-named ones if they ended up empty.
    _ofSaveGroups(g);
    _paintOpenedFiles();
  }



