  function _paintOpenedFiles() {
    var host = _openedHost;
    if (!host) return;
    if (!(window.AppUIFileExplorer && window.AppUIFileBackend)) {
      // Fallback (explorer not loaded): keep a minimal message.
      host.innerHTML = '<div class="ws-hint" style="padding:10px;font-size:12px">File explorer unavailable.</div>';
      return;
    }
    var data = _ofOpenItems();
    var files = data.files, groups = data.groups;
    var hasAny = files.length || Object.keys(groups).length;
    // STRUCTURE SIGNATURE: the Opened tree repaints on EVERY content-tab change
    // (open/close/activate), but a plain ACTIVATE only changes which row is
    // highlighted — the set of files + groups is identical. A full rebuild in
    // that case destroys the explorer and wipes its expansion state, so clicking
    // a file INSIDE a group collapsed the group (the reported bug). Compute a
    // signature of the STRUCTURE only (paths + group membership, NOT the active
    // flag); when it's unchanged and the tree is already built, skip the rebuild
    // and only move the active highlight in place — groups stay expanded.
    var _sig = _openedTreeSignature(files, groups);
    if (_ofFe && _ofFeEl && _ofFeEl.isConnected && _ofLastSig === _sig && hasAny) {
      // Structure unchanged → ACTIVE-ONLY update (preserve expansion). Re-highlight
      // the currently-previewed file's row without rebuilding.
      try { _ofHighlightActive(); } catch (e) {}
      return;
    }
    _ofLastSig = _sig;
    // Layout: a flex column — the explorer tree fills, the footer pins to the
    // bottom. Rebuild the shell each paint (cheap) then mount the explorer.
    host.innerHTML = '<div id="of-wrap" style="height:100%;display:flex;flex-direction:column">' +
      '<div id="of-fe" style="flex:1 1 auto;min-height:0"></div>' +
      '<div id="of-filter" style="flex:0 0 auto;padding:4px 8px;border-top:1px solid var(--border,#3f4147)"></div>' +
      '<div id="of-foot" style="flex:0 0 auto">' + _ofFooterHtml() + '</div></div>';
    _wireOpenedFooter(host);
    // Collapsible FILTER at the BOTTOM (above the footer buttons) — a live name
    // filter over the open items. Keeps the top free for the tree.
    try {
      var _ofFilterSlot = host.querySelector("#of-filter");
      if (_ofFilterSlot && typeof _collapsibleFilterBar === "function" && typeof _treeFilterWidget === "function") {
        _ofFilterSlot.appendChild(_collapsibleFilterBar(function () {
          return _treeFilterWidget(function () { return host.querySelector("#of-fe"); }, null, { persistKey: "opened" });
        }, "opened", "bottom"));
      }
    } catch (e) {}
    if (!hasAny) {
      host.querySelector("#of-fe").innerHTML =
        '<div class="ws-hint" style="padding:10px;font-size:12px">No files open.<br>' +
        'Open a file from the Workspace or Endpoint tree.</div>';
      return;
    }
    var feHost = host.querySelector("#of-fe");
    // Synthetic backend for the Opened tree. It serves NO filesystem — a group
    // node's children come from onExpandChildren (the open-set), so list() is a
    // no-op. absPath maps a node → its content-tab path for selection.
    var ofBackend = {
      __id: "vfs:opened",
      noPersistCache: true,
      caps: { rename: false, mkdir: false, upload: false, multiUser: false },
      roots: function () { return Promise.resolve([]); },
      list: function () { return Promise.resolve({ entries: [] }); },
      absPath: function (node) { return (node && node.data && node.data.ofPath) || ""; }
    };

    // Build a SINGLE root "Opened" whose CHILDREN are the open items + group
    // sub-folders. (Roots are always treated as expandable folders by the
    // explorer, so a flat open-FILE can't be a root — it must be a CHILD, where
    // hasChildren:false correctly renders a leaf with no twisty.)
    var _rootNode = { name: "Opened", path: "", icon: "🗂", writable: false,
                      backend: ofBackend, routePrefix: "opened", expanded: true,
                      hasChildren: true, data: { ofRoot: true } };

    // Children of the root (top level): group dirs (sorted) + ungrouped leaves.
    var _ofColl = (typeof _ofCollapsed === "function") ? _ofCollapsed() : {};
    var openedModel = _createOpenedTreeModel({
      files: files, groups: groups, collapsed: _ofColl, backend: ofBackend,
      folderTabName: _folderTabName
    });

    if (_ofFe && _ofFe.destroy) { try { _ofFe.destroy(); } catch (e) {} }
    // The open-set is DYNAMIC (changes as tabs open/close/group), so the tree's
    // persisted expansion/children must not carry across paints — clear this
    // tree's storage before building so stale children (e.g. a file that has
    // since moved into a group) don't linger.
    try {
      var _ssk = "remote-ws-opened-tree";
      Object.keys(localStorage).forEach(function (k) { if (k.indexOf(_ssk) >= 0) { try { localStorage.removeItem(k); } catch (e) {} } });
      Object.keys(sessionStorage).forEach(function (k) { if (k.indexOf("vfs:opened") >= 0 || k.indexOf(_ssk) >= 0) { try { sessionStorage.removeItem(k); } catch (e) {} } });
    } catch (e) {}
    _ofFe = AppUIFileExplorer.create({
      container: feHost,
      roots: [_rootNode],
      storageKey: "remote-ws-opened-tree",
      headerTitle: "", searchable: false, toolbarActions: [],
      startCollapsed: false,
      contextMenuMode: "replace",
      // DnD in the Opened tree is VIRTUAL re-grouping, not a filesystem move — a
      // synthetic backend has no writable target, so the built-in move errors
      // "Destination is read-only". onNodeDrop OWNS the drop: dropping a FILE
      // item onto (or into) a GROUP adds it to that virtual group; folders can't
      // be grouped (rejected cleanly). Returning truthy skips the built-in move.
      onNodeDrop: function (src, target) {
        try {
          var sp = src && src.data && src.data.ofPath;
          if (!sp) return true;                       // not an item → swallow
          if (src.data.ofFolder) { try { status("Folders can't be grouped."); } catch (e) {} return true; }
          // Resolve the destination GROUP: the target is a group node, OR an item
          // inside a group (use that item's group), OR the root/ungrouped → remove
          // from any group.
          var tGroup = (target && target.data && target.data.ofGroup) || null;
          var _tp = target && target.data && target.data.ofPath;
          if (!tGroup && _tp) {
            // Dropped onto another ITEM → join whatever group that item is in.
            var _g = _ofGroups();
            Object.keys(_g).forEach(function (gn) { if ((_g[gn] || []).indexOf(_tp) >= 0) tGroup = gn; });
          }
          if (tGroup) { if (typeof _ofAddToGroup === "function") _ofAddToGroup(sp, tGroup); }
          else if (_tp && _tp !== sp && !/\/$/.test(String(_tp))) {
            // Dropped onto an UNGROUPED FILE (not a folder, not itself) → CREATE a
            // new group containing BOTH files (two-files-makes-a-group). Auto-name
            // it (no prompt, so DnD stays fluid); the user can rename via the
            // group's context menu. Pick the first free "Group N".
            var _gg = _ofGroups();
            var _n = 1; while (_gg["Group " + _n]) _n++;
            var _newName = "Group " + _n;
            if (typeof _ofAddToGroup === "function") { _ofAddToGroup(_tp, _newName); _ofAddToGroup(sp, _newName); }
          } else {
            // Dropped on the root / an empty area → UNGROUP the source.
            var g2 = _ofGroups(); for (var n in g2) { g2[n] = (g2[n] || []).filter(function (p) { return p !== sp; }); }
            if (typeof _ofSaveGroups === "function") _ofSaveGroups(g2);
          }
          _paintOpenedFiles();
        } catch (e) {}
        return true;   // always handled — never fall through to the FS move
      },
      onExpandChildren: function (node, children) {
        var d = (node && node.data) || {};
        if (d.ofRoot) return openedModel.topChildren();           // root → groups + leaves
        if (d.ofGroup) {                                  // a group → its members
          return openedModel.groupChildren(d.ofGroup);
        }
        return children;
      },
      onSelect: function (node) {
        // The explorer forwards the enriched FILE object here (not the raw node),
        // so ofPath/ofFolder live at the TOP level (set via node.data.file).
        // Fall back to node.data for safety.
        var p = (node && node.ofPath) || (node && node.data && node.data.ofPath);
        var isFolder = (node && node.ofFolder) || (node && node.data && node.data.ofFolder);
        if (!p) return;
        if (isFolder) {
          // FOLDER item → activate its content tab. activate() routes through the
          // tab system (api.switch → onSwitch → _openFolderTable with skipTab),
          // which renders the summary into the SHARED tab body (ONE strip). Going
          // through _openFolderTable directly here re-ensured a nested strip.
          try {
            if (state._contentTabs && state._contentTabs.activate) state._contentTabs.activate(p);
          } catch (e) {}
          return;
        }
        // Activate/preview the FILE item. The explorer calls tree.setActive on
        // the clicked node AFTER this, so the row HIGHLIGHTS in the Opened tree
        // itself — no forced jump to the Workspace tab (that switch raced the
        // Workspace tree build + left it empty = "not selectable in the tree").
        // A "Reveal in Workspace tree" action is offered in the right-click menu.
        if (state._contentTabs && state._contentTabs.activate) { try { state._contentTabs.activate(p); } catch (e) {} }
      },
      contextMenuItems: function (node) {
        var items = [];
        var p = node && node.data && node.data.ofPath;
        var gn = node && node.data && node.data.ofGroup;
        var ct = state._contentTabs;
        if (p) {
          var _isF = node && node.data && node.data.ofFolder;
          // Reveal in the Workspace tree (expand + highlight where the file lives).
          if (!_isF) {
            items.push({ label: "👁 Reveal in Workspace tree", action: function () {
              try { if (typeof _revealInWorkspaceTree === "function") _revealInWorkspaceTree(p); } catch (x) {}
            } });
          }
          var active = (ct && ct.list) ? (ct.list().filter(function (f) { return f.active; })[0]) : null;
          if (active && active.path && active.path !== p) {
            items.push({ label: "⟷ Compare with " + (active.name || "active"),
              action: function () { try { if (state._openCompare) state._openCompare(active.path, p, active.name, (p.split("/").pop())); } catch (x) {} } });
          }
          items.push({ label: "Activate", action: function () { if (ct && ct.activate) ct.activate(p); } });
          items.push({ label: "Close", action: function () { if (ct && ct.close) ct.close(p); } });
        } else if (gn) {
          items.push({ label: "Close all in folder", action: function () {
            var g = _ofGroups(); var paths = (g[gn] || []).slice();
            if (ct && ct.closePaths) ct.closePaths(paths); _paintOpenedFiles(); } });
          items.push({ label: "Rename folder…", action: function () {
            var nn = null; try { nn = window.prompt("Rename folder:", gn); } catch (e) {}
            if (nn != null) { _ofRenameGroup(gn, nn); _paintOpenedFiles(); } } });
          items.push({ label: "Remove folder (keep files)", action: function () {
            var g = _ofGroups(); delete g[gn]; _ofSaveGroups(g); _paintOpenedFiles(); } });
        }
        return items;
      }
    });
    try { _ofFeEl = feHost; } catch (e) {}
    // PERSIST GROUP COLLAPSE: the shared tree toggles a group's twisty internally
    // (no collapse callback is forwarded), so delegate a click on the tree host
    // and, after the toggle settles, read each group row's aria-expanded and save
    // it to _ofCollapsed. A collapsed group then stays collapsed across the
    // rebuild-on-change (the node's `expanded` flag above seeds it).
    try {
      if (feHost && !feHost._ofCollapseWired) {
        feHost._ofCollapseWired = true;
        feHost.addEventListener("click", function (ev) {
          try {
            var row = ev.target && ev.target.closest ? ev.target.closest(".tree-row") : null;
            if (!row) return;
            var key = row.dataset ? row.dataset.path : "";
            if (!key || key.indexOf("grp/") < 0) return;   // only group rows
            // Read AFTER the tree applies the toggle (next tick).
            setTimeout(function () {
              try {
                var gname = key.replace(/^.*grp\//, "");
                var exp = row.getAttribute("aria-expanded") === "true";
                var c = (typeof _ofCollapsed === "function") ? _ofCollapsed() : {};
                if (exp) delete c[gname]; else c[gname] = true;
                if (typeof _ofSaveCollapsed === "function") _ofSaveCollapsed(c);
              } catch (e) {}
            }, 0);
          } catch (e) {}
        });
      }
    } catch (e) {}
    // MIDDLE-CLICK an Opened FILE row = CLOSE it (common tab UX). Delegated on
    // the tree host; middle button (button===1) on a file row routes to the
    // content-tab close. Group rows / the root are ignored (they're not tabs).
    try {
      if (feHost && !feHost._ofMidWired) {
        feHost._ofMidWired = true;
        feHost.addEventListener("mousedown", function (ev) {
          try {
            if (ev.button !== 1) return;   // middle button only
            var row = ev.target && ev.target.closest ? ev.target.closest(".tree-row") : null;
            if (!row) return;
            var key = row.dataset ? row.dataset.path : "";
            // Only "of/<path>" FILE rows (not "grp/…" groups / the "Opened" root).
            if (!key || key.indexOf("of/") < 0) return;
            ev.preventDefault(); ev.stopPropagation();
            var p = key.replace(/^.*of\//, "");
            var ct = state._contentTabs;
            if (p && ct && ct.close) { try { ct.close(p); } catch (e) {} }
          } catch (e) {}
        });
      }
    } catch (e) {}
    // activate (_notify → _paintOpenedFiles), which wipes the explorer's setActive
    // — so the just-clicked row lost its highlight ("not selectable"). Re-apply
    // the active row for the currently-previewed file after the (async) build.
    try {
      var _curPrev = state._lastPreviewPath || (state._contentTabs && state._contentTabs.list ? (state._contentTabs.list().filter(function (f) { return f.active; })[0] || {}).path : null);
      if (_curPrev) {
        var _mk = 0;
        var _activeKey = "of/" + _curPrev;
        var _markActive = function () {
          _mk++;
          var done = false;
          try {
            // Match the item row by its ofPath (robust to tree-key prefixing).
            var rows = feHost.querySelectorAll(".tree-row");
            [].forEach.call(rows, function (r) {
              var dp = r.dataset ? r.dataset.path : "";
              if (dp && (dp === _activeKey || dp.indexOf("of/" + _curPrev) >= 0 || dp.replace(/^__root\d+\//, "") === _activeKey)) {
                [].forEach.call(feHost.querySelectorAll(".tree-row.active"), function (x) { x.classList.remove("active"); });
                r.classList.add("active"); done = true;
              }
            });
            if (!done && _ofFe && _ofFe.setActive) { try { _ofFe.setActive(_activeKey); } catch (e) {} }
          } catch (e) {}
          if (!done && _mk < 6) setTimeout(_markActive, 200);
        };
        setTimeout(_markActive, 120);
      }
    } catch (e) {}
    return;
  }
  // (Removed dead `_paintOpenedFilesLegacy` — the old custom flat-list painter,
  // fully replaced by the explorer-based Opened tree above. Its helpers
  // `_ofFooterHtml` / `_wireOpenedFooter` are still used by the current painter
  // and are kept below.)
  // Footer pinned to the BOTTOM of the Opened sidebar: New folder + Close all.
