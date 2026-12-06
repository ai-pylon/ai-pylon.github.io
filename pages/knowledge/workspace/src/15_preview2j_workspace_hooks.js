  // ONE hook factory for BOTH explorers (Browse = 15_preview2j_workspace.js, Workspace = 37_workspace_tree.js).
  // They used to assemble their AppUIFileExplorer options separately, so refInfo / twinInfo / the dot-entry
  // filter / drag-drop / the context menu drifted (the Workspace tree had no twinInfo). Everything the two
  // trees SHARE comes from here; each caller keeps only what is genuinely its own (roots, expansion,
  // selection, storageKey, watch wiring).
  //   cfg.backend       the tree's workspace backend (fallback for a node without its own backendRef)
  //   cfg.getExplorer   () => the live explorer (refresh / goToPath after an action)
  //   cfg.reRender      () => rebuild this tree (context-menu actions that change roots)
  //   cfg.menuBackend   optional (node) => backend for the context menu (default: the node's own, else backend)
  //   cfg.refDeps       { jget, jpost, status, workspaceRoot, sshUrl, previewFile }
  function _createExplorerHooks(cfg) {
    var d = cfg.refDeps || {};
    var refs = _createBrowseReferenceActions({ backend: cfg.backend, getExplorer: cfg.getExplorer, jget: d.jget,
      jpost: d.jpost, status: d.status, workspaceRoot: d.workspaceRoot, sshUrl: d.sshUrl, previewFile: d.previewFile });
    var menuBackend = cfg.menuBackend || function (node) {
      return (node && node.data && (node.data.backendRef || node.data.backend)) || cfg.backend;
    };
    // re-list the folder that holds `node` (after a twin write): scoped refresh of its parent's tree key
    var refreshFolder = function (node) {
      try {
        var p = String((node && node.path) || ""), i = p.lastIndexOf("/");
        var fe = cfg.getExplorer();
        if (fe && typeof fe.refresh === "function") fe.refresh(i > 0 ? p.slice(0, i) : undefined);
      } catch (e) {}
    };
    try { _setGroupMembersReader(refs.groupMembers); } catch (e) {}   // #29: compact groups load their members through this
    return Object.assign({}, refs, {
      entryFilter: _hideDotEntry,                  // #8: one dot-entry policy (08_hidden_entries.js)
      contextMenuGroupBuiltins: true,             // New ... / Edit ... submenus (AppUI file-explorer)
      contextMenuItems: function (node, kind) {   // one menu builder for both live trees
        return _wsTreeContextMenu(node, kind, menuBackend(node), { folderExtras: true, reRender: cfg.reRender,
          twinInfo: refs.twinInfo, refreshFolder: refreshFolder });
      },
      onCrossMove: function (src, destDir, dstBe, ctx) { return _dndCrossMove(src, destDir, dstBe, ctx); },
      onLink: function (src, destDir, dstBe, ctx) { return _dndLink(src, destDir, dstBe, ctx); },
      searchInHeader: false,   // our toolbar _treeFilterWidget is the filter - avoid a DUPLICATE box
      searchable: false,       // DISABLE the tree's built-in "Filter files..." box
      headerTitle: "",         // no title row: the filter toolbar leads the panel
      toolbarActions: [],      // no header buttons: the right-click menu covers them
      // #13: a twin group's provenance (source url / fetched / by, from its metadata entry) as the row tooltip -
      // read on the first hover (the metadata read is cached + stat-validated), never while listing.
      decorateRow: function (node, row) {
        if (!(node && node.data && node.data.twinMeta) || !row || row.__provHooked) return;
        row.__provHooked = true;
        row.addEventListener("mouseenter", function () {
          if (row.__provAt && Date.now() - row.__provAt < 30000) return;
          row.__provAt = Date.now();
          Promise.resolve(refs.twinInfo(node)).then(function (entry) {
            var p = _provenanceInfo(entry);
            if (p.text && String(row.title || "").indexOf(p.text) < 0) row.title = (row.title ? row.title + "\n" : "") + p.text;
          }).catch(function () {});
        });
      },
      virtualLevels: true,     // #21: window big tree levels (AppUI VirtualScroll)
    });
  }
