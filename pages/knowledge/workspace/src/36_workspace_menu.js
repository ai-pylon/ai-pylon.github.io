  function _installTreeBgMenu(container, wsBackend, opts) {
    if (!container || container._bgMenuInstalled) return;
    container._bgMenuInstalled = true;
    container.addEventListener("contextmenu", function (ev) {
      try {
        // A right-click ON a tree row is handled by the explorer's own node menu.
        var t = ev.target;
        if (t && t.closest && t.closest(".tree-row")) return;
        if (!(window.AppUIContextMenu && (AppUIContextMenu.show || AppUIContextMenu.open))) return;
        var rootNode = null;
        var roots = opts && opts.getRoots ? opts.getRoots() : [];
        var rootRows = Array.from(container.querySelectorAll('.tree-row')).filter(function (row) {
          return /^__root\d+$/.test(row.getAttribute('data-path') || '');
        });
        var rootRow = rootRows[0];
        rootRows.forEach(function (row) { if (row.getBoundingClientRect().top <= ev.clientY) rootRow = row; });
        if (rootRow) {
          var path = rootRow.getAttribute('data-path');
          var spec = roots[Number(path.replace('__root', ''))];
          if (spec) rootNode = { path: path, type: 'dir', data: spec.data, backend: spec.backend };
        }
        var items = _wsTreeContextMenu(rootNode, "background", wsBackend, opts || {});
        if (!items || !items.length) return;
        ev.preventDefault();
        ev.stopPropagation();
        if (AppUIContextMenu.show) AppUIContextMenu.show(ev, items);
        else AppUIContextMenu.open(ev, items);
      } catch (e) { /* best-effort */ }
    });
  }

  // ---- menu ORGANISATION ----------------------------------------------------
  // The builders below add items wherever they apply; the menu the user sees is
  // the same set GROUPED into a few submenus by what they act on, so a
  // workspace-root menu is ~10 entries instead of ~30. A short menu (≤ 10 items)
  // and an `exclusive` one (a link's / alias's own menu) are left as they are;
  // a group with a single member is not wrapped. Unknown items stay top-level.
  var _WS_MENU_GROUPS = [
    { label: "👁 Open with", re: /^(Markdown \(here\)|Source \(here\)|sysdoc render|Open in SysDoc|PlantUML|Open in PlantUML|Zip table)/i },
    { label: "💬 Chat", re: /^(Attach to chat|Attach to kiro chat|Use as chat context)/i },
    { label: "🔎 Search & index", re: /^(Search this folder|Search here|Index this|Folder summary|Outline|Related|Extract links|Consolidate index)/i },
    { label: "🔗 Link", re: /^(Link…|Link into a workspace|Link into workspace|Link another workspace|A location|An alias|Share…|Create alias)/i },
    { label: "➕ Add", re: /^(Add to Workspace|Add source here|Download \(copy a file\)|Manage added sources|Add a repo on|Add a project on)/i },
    { label: "⬇ Download", re: /^(Download as|Download \(original\))/i },
    { label: "🌿 Git", re: /^(Git branch|Git history|Show git diff)/i },
    { label: "🗂 Workspace", re: /^(Register as workspace|Open as workspace|New sub-workspace|Rename workspace|Set as active workspace|Move under|New workspace|Switch workspace|Accounts|Remove workspace \(keep folder\)|Delete workspace FOLDER)/i },
    { label: "🖥 System", re: /^(Open in File Explorer|Reveal in |Free up space|Run \(open with)/i }
  ];
  function _wsMenuKey(label) {
    return String(label || "").replace(/^[^A-Za-z0-9]+/, "").trim();
  }
  function _groupWsMenu(items) {
    if (!items || items.exclusive) return items;
    var flat = [];
    (items || []).forEach(function (it) {
      if (!it || it.separator) return;
      // the existing "🔗 Link…" submenu is merged into the Link group
      if (it.submenu && /^Link…$/.test(_wsMenuKey(it.label))) { (it.submenu || []).forEach(function (s) { flat.push(s); }); return; }
      flat.push(it);
    });
    if (flat.length <= 10) return items;
    var buckets = _WS_MENU_GROUPS.map(function () { return []; });
    var top = [], danger = [];
    flat.forEach(function (it) {
      var key = _wsMenuKey(it.label), seen = false;
      for (var i = 0; i < _WS_MENU_GROUPS.length; i++) {
        if (_WS_MENU_GROUPS[i].re.test(key)) {
          // de-duplicate a label that two builders both add (e.g. New workspace…)
          if (!buckets[i].some(function (x) { return x.label === it.label; })) buckets[i].push(it);
          seen = true; break;
        }
      }
      if (seen) return;
      if (it.danger || /^(Remove|Delete)/i.test(key)) danger.push(it); else top.push(it);
    });
    var out = top.slice();
    if (out.length) out.push({ separator: true });
    buckets.forEach(function (b, i) {
      if (!b.length) return;
      if (b.length === 1) { out.push(b[0]); return; }
      out.push({ label: _WS_MENU_GROUPS[i].label, submenu: b });
    });
    if (danger.length) { out.push({ separator: true }); danger.forEach(function (d) { out.push(d); }); }
    return out;
  }
  function _wsTreeContextMenu(node, kind, wsBackend, opts) {
    var flat = _wsTreeContextMenuFlat(node, kind, wsBackend, opts);
    // EFIT_MR2790_NEXT #22: "Open with ▸" from the listing's open_with (a declared vfs_opener: zip / tar / docx /
    // pptx / pdf ...) - browse the file AS A FOLDER (<file>!/) in a new Workspace tab, or expand it here in the tree
    try {
      var ow = (node && ((node.data && node.data.open_with) || node.open_with)) || null;
      if (ow && ow.length && Array.isArray(flat)) {
        var sub = ow.map(function (o) {
          return { label: "📂 " + (o.label || o.name) + " - browse as a folder",
                   action: function () {
                     // the ONE open-address path (PROVIDERS_NEXT #9): AppUIWorkspaceNav.openAddress -> router.open_url
                     if (window.AppUIWorkspaceNav && AppUIWorkspaceNav.openAddress) AppUIWorkspaceNav.openAddress(o.url, { newTab: true });
                     else window.open("/apps/knowledge/workspace/?vfs=" + encodeURIComponent(o.url), "_blank");
                   } };
        });
        flat.unshift({ label: "📂 Open with…", submenu: sub });
      }
    } catch (e) {}
    return _groupWsMenu(flat);
  }

  function _wsTreeContextMenuFlat(node, kind, wsBackend, opts) {
    opts = opts || {};
    // Guard so the "🌿 Git branch…" action is added at most ONCE (both the
    // folder-branch and the _isRef block can qualify an ssh/path git link).
    var _gitAdded = false;
    function _pushGitItem(items, gitUrl, name) {
      if (_gitAdded || !gitUrl || typeof gitBranchDialog !== "function") return;
      _gitAdded = true;
      items.push({ label: "🌿 Git branch…", action: function () { try { gitBranchDialog(gitUrl, name || "repo"); } catch (e) {} } });
      if (typeof gitHistoryDialog === "function") {
        items.push({ label: "🌳 Git history…", action: function () { try { gitHistoryDialog(gitUrl, name || "repo"); } catch (e) {} } });
      }
    }
    var _reRender = (typeof opts.reRender === "function") ? opts.reRender : function () {
      state._wsFeShape = null; if (state._wsHost) { try { renderWorkspace(state._wsHost); } catch (e) {} }
    };
    // Shared config/management actions (add-source/download/mount/data-sources/
    // switch/new-workspace/credentials) — appended to BOTH a file/folder menu
    // AND a root menu (so you can add a source etc. directly at a workspace
    // root). ``origin`` prefills the Add-source dialog's origin (a node's url).
    function _pushConfigItems(items, origin) {
      // every menu action below opens a dialog that SAVES somewhere: remember the triggering node's workspace + folder
      // so the destination picker of whichever dialog follows (Download -> FPT / Outlook / document store / ..., Link, ...)
      // starts there (consumed by the next _folderPicker, expires after 2 min)
      function _markTarget() {
        try {
          var t = (node && typeof _addSourceTargetFor === "function") ? (_addSourceTargetFor(node, be) || {}) : {};
          state._menuTarget = (t.workspaceId || t.destFolder) ? { workspaceId: t.workspaceId, destFolder: t.destFolder || "", at: Date.now() } : null;
        } catch (e) { state._menuTarget = null; }
      }
      function _withTarget(fn) { return function () { _markTarget(); return fn.apply(this, arguments); }; }
      if (typeof addSourceDialog === "function") {
        items.push({ label: "➕ Add source here…", action: function () {
          // the TRIGGERING node's workspace + folder become the dialog's default target (not the active workspace)
          var _tgt = {};
          try { if (node && typeof _addSourceTargetFor === "function") _tgt = _addSourceTargetFor(node, be) || {}; } catch (e) { _tgt = {}; }
          addSourceDialog(undefined, origin || "", _tgt);
        } });
      }
      if (typeof downloadFilePicker === "function") items.push({ label: "⬇ Download (copy a file)…", action: _withTarget(function () { downloadFilePicker(); }) });
      // 🔗 LINK — a workspace holds LINKS (kind:link entries in the folder's
      // .index.pylon.json) to what lives elsewhere; nothing is copied. Mounts are
      // gone: a named location is a vfs ALIAS (Endpoint tab ▸ Alias). The same
      // writer serves the LLM tool workspace.link.add.
      if (typeof linkEndpointToWorkspaceDialog === "function") {
        var _linkSub = [{ label: "🌐 A location (ssh folder / repo / vfs url)…", action: _withTarget(function () {
          var _u = "";
          try { _u = window.prompt("Location to link (ssh://host/abs, a GitLab/Gerrit repo url, or any vfs:// url):", origin || ""); } catch (e) { _u = null; }
          if (_u == null) return;
          _u = String(_u).trim();
          if (_u) linkEndpointToWorkspaceDialog(_u, "");
        }) }];
        if (typeof linkAliasDialog === "function") {
          _linkSub.push({ label: "🏷 An alias (named location)…", action: _withTarget(function () { linkAliasDialog(); }) });
        }
        items.push({ label: "🔗 Link…", submenu: _linkSub });
      }
      if (typeof manageSourcesDialog === "function") items.push({ label: "🗂 Manage added sources…", action: _withTarget(function () { manageSourcesDialog(); }) });
      if (typeof workspaceSwitcherDialog === "function") items.push({ label: "🏠 Switch workspace…", action: function () { workspaceSwitcherDialog(); } });
      if (typeof newWorkspaceDialog === "function" && !items.some(function (it) { return it && it.label === "➕ New workspace…"; })) {
        items.push({ label: "➕ New workspace…", action: function () { newWorkspaceDialog(); } });
      }
      if (typeof credentialsDialog === "function") items.push({ label: "🔑 Accounts…", action: function () { credentialsDialog("accounts"); } });
      else if (typeof netrcDialog === "function") items.push({ label: "🔑 Accounts…", action: function () { netrcDialog(); } });
      return items;
    }
    // BACKGROUND right-click (the empty area of the tree, no node) → just the
    // config/management actions (mount / download / add-source / folder ops /
    // workspace / accounts). This is what a right-click on the blank space of the
    // Workspace/Browse trees surfaces (see the container listeners that pass
    // kind='background').
    var be = node && ((node.data && (node.data.backendRef || node.data.backend))
                      || node.backend || node.backendRef);
    if (kind === "background" || (!node && kind !== "root" && kind !== "roots")) {
      return _pushConfigItems([], "");
    }
    var beId = (be && be.__id) || "";
    var isLocal = /^vfs:local:/.test(beId);
    // Self-FS covers BOTH the explicit self-FS backend (vfs:selffs:…) AND the
    // Workspace-folder tree backend (vfs:wsfolder:…) — the latter IS the
    // self-host workspace folder when self-FS is enabled, so its files are real
    // local paths that support reveal/run. (The reveal/Run items were gated on
    // /^vfs:selffs:/ only, so they NEVER appeared in the Workspace-folder tree —
    // the reported "Open in File Explorer / Run not working".)
    var isSelfFs = /^vfs:selffs:/.test(beId) ||
                   (/^vfs:wsfolder:/.test(beId) && !!(state.selfFs && state.selfFs.enabled));
    var isCommon = beId === "vfs:local:common";
    var isGitlab = /^vfs:gitlab:/.test(beId);

    // VIS node (#42 / VIS_WORKSPACE #7): a node browsed under the knowledge/vis
    // group root. The group backend __id is "vfs:ep:vis" (it MUST start with
    // vfs:ep: to pass the expand-hook gate), and the legacy per-provider backend
    // is "vis:<provider>" — accept BOTH. A deep node also carries node.data.vis
    // (preserved by _buildEpChildNode), but a FIRST-LEVEL provider node built by
    // the shared explorer's native expansion DROPS data.vis, so the backend-id
    // check (and the vis:// path shape) is what catches it. A VIS node is
    // read-only INFORMATION, so its menu is: open/preview, copy the vis:// uri,
    // and LINK INTO WORKSPACE (store the vis:// citation in the active
    // workspace's .index.pylon.json). No file-system write actions apply.
    var _isVis = /^vis:/.test(beId) || beId === "vfs:ep:vis" ||
                 !!(node && node.data && node.data.vis) ||
                 !!(node && node.path && /^(?:__root\d+\/)?vis:\/\//.test(String(node.path)));
    if (_isVis && node) {
      var _vuri = (node.data && (node.data.visUri || node.data.visPath)) ||
                  (be && be.absPath ? be.absPath(node) : node.path) || node.path;
      // Strip the synthetic "__rootN/" tree-key prefix a first-level provider
      // node carries (its data.visUri was dropped by the native expansion), so
      // the citation is a clean vis:// uri, not "__root2/vis://mom".
      _vuri = String(_vuri || "").replace(/^__root\d+\//, "");
      var _vitems = [];
      if (node.type !== "dir" && typeof previewFile === "function") {
        _vitems.push({ label: "👁 Preview", action: function () { try { previewFile(node.name || _vuri, _vuri); } catch (e) {} } });
      }
      _vitems.push({ label: "🔗 Copy vis:// uri", action: function () {
        try { (navigator.clipboard && navigator.clipboard.writeText) ? navigator.clipboard.writeText(_vuri) : window.prompt("vis:// uri:", _vuri); status("copied " + _vuri); } catch (e) {}
      } });
      // Copy the node as MARKDOWN / JSON for an LLM (steering: every VIS item
      // should have an md/json output). Fetches vis.open with the structured
      // format and copies it to the clipboard. `_visCopyAs` lives in
      // 16_vis_endpoints.js (exposed on state) so the bare host-root fetch is
      // used (not the BASE-prefixed jpost).
      if (typeof state._visCopyAs === "function") {
        _vitems.push({ label: "📋 Copy as Markdown", action: function () { try { state._visCopyAs(_vuri, "md"); } catch (e) {} } });
        _vitems.push({ label: "📋 Copy as JSON", action: function () { try { state._visCopyAs(_vuri, "json"); } catch (e) {} } });
      }
      // VIS_WORKSPACE #5: search this provider / subtree. `under` = the node uri
      // (a provider root uri scopes to the whole provider; a deeper uri confines
      // to that subtree). Renders hits as clickable preview rows (state._visSearch).
      if (typeof state._visSearch === "function") {
        _vitems.push({ label: "🔎 Search here…", action: function () {
          var _q = null;
          try { _q = window.prompt("Search " + (node.name || _vuri) + " for:", ""); } catch (e) { _q = null; }
          if (_q == null || !String(_q).trim()) return;
          try { state._visSearch(String(_q).trim(), _vuri); } catch (e) {}
        } });
      }
      if (typeof _visLinkIntoWorkspace === "function") {
        _vitems.push({ label: "📌 Link into workspace…", action: function () {
          var _dest = "";
          try { _dest = window.prompt("Link " + (node.name || _vuri) + " into workspace folder (blank = root):", "") || ""; } catch (e) { _dest = null; }
          if (_dest == null) return;
          _visLinkIntoWorkspace(_vuri, _dest).then(function (ok) { if (ok) _reRender(); });
        } });
      }
      return _vitems;
    }

    // Normal FOLDER actions for a given absolute path — shared so a WORKSPACE
    // ROOT is treated like a normal folder (Add to Workspace / Attach / Folder
    // summary / Index / Search / New folder / New file / Reveal / Add source /
    // Mount / …) IN ADDITION to its workspace-management functions. Returns an
    // array of menu items (no leading/trailing separators). `origin` seeds the
    // Add-source dialog; `selfFsFlag` enables the desktop reveal action.
