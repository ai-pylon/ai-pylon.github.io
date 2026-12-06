  function _sharedFolderEntries(url, offset) {
      offset = offset || 0;
      return jpost('/v1/vfs/list', {url: url, compact: true, limit: 200, offset: offset}).then(function (r) {
        if (!r.ok || !r.j || r.j.ok === false) throw new Error('Folder listing unavailable');
        var items = r.j.entries || [];
        return {entries: items, nextOffset: items.length && (r.j.truncated || r.j.has_more) ? offset + items.length : null};
      });
  }
  function _vfsFolderPicker(host, defAbs, opts) {
    opts = opts || {};
    var _wrap = (typeof host === "string") ? document.querySelector(host) : host;
    var _selfEp = String((state && state.selfEndpoint) || "http://localhost").replace(/\/+$/, "");
    var _selfPfx = "vfs://" + _selfEp + "/";                 // self-FS: abs path appended
    var _remoteHost = String((state && state.host) || "");
    var _hasRemote = !!(state && state.vfs && _remoteHost &&
        !(window._vfsurl && _vfsurl.isSelfHost && _vfsurl.isSelfHost(_remoteHost)));
    var _remotePfx = "vfs://ssh://" + _remoteHost + "/";     // remote: abs path appended

    var ROOTS = [{ id: "self", label: "This computer", pfx: _selfPfx, posix: false }];
    if (_hasRemote) ROOTS.push({ id: "remote", label: "Remote: " + _remoteHost, pfx: _remotePfx, posix: true });
    var _rootId = ROOTS[0].id;
    function _root() { return ROOTS.filter(function (r) { return r.id === _rootId; })[0] || ROOTS[0]; }

    // The chosen path is ALWAYS a FULL absolute path (drive-qualified for self,
    // leading-/ for remote). "" means "root not yet chosen".
    var _path = String(defAbs || "").replace(/\\/g, "/").replace(/\/+$/, "");

    function _urlFor(absPath) {
      // absPath is a FULL path (e.g. "C:/Users/x" or "/home/x"). The vfs prefix
      // already ends in "/", so strip only the leading slash(es) off absPath.
      var clean = String(absPath || "").replace(/^\/+/, "").replace(/\/+$/, "");
      return _root().pfx + clean;    // "" → root listing (drives for self)
    }

    // ---- DOM ----------------------------------------------------------------
    var _rootSelHtml = ROOTS.length > 1
      ? ('<label class="ws-hint" style="font-size:11px;display:block;margin-bottom:2px">Where</label>' +
         '<select id="vfp-root" class="ai-input" style="margin-bottom:6px;font-size:12px">' +
         ROOTS.map(function (r) { return '<option value="' + r.id + '">' + esc(r.label) + '</option>'; }).join("") +
         '</select>')
      : '';
    if (_wrap) _wrap.innerHTML =
      _rootSelHtml +
      '<div style="display:flex;gap:6px;margin-bottom:6px">' +
        '<input id="vfp-path" class="ai-input" style="flex:1;font-size:12px" spellcheck="false" ' +
          'placeholder="' + (_root().posix ? '/home/you/work/RRP' : 'C:/Users/you/work/RRP') + '">' +
        '<button type="button" id="vfp-mkdir" class="ai-btn" style="white-space:nowrap" title="Create a new folder under the selected path">＋ Folder</button>' +
      '</div>' +
      '<div id="vfp-tree" style="max-height:220px;overflow:auto;border:1px solid var(--border,#2a2c31);' +
        'border-radius:5px;font-size:12px;padding:2px 0">loading…</div>' +
      '<div id="vfp-stat" class="ws-hint" style="font-size:11px;margin-top:4px"></div>';
    var _rootSel = _wrap && _wrap.querySelector("#vfp-root");
    var _pathEl = _wrap && _wrap.querySelector("#vfp-path");
    var _mkdirBtn = _wrap && _wrap.querySelector("#vfp-mkdir");
    var _treeEl = _wrap && _wrap.querySelector("#vfp-tree");
    var _statEl = _wrap && _wrap.querySelector("#vfp-stat");
    if (_pathEl) _pathEl.value = _path;

    function _setStat(msg, bad) {
      if (!_statEl) return;
      _statEl.style.color = bad ? "var(--color-danger,#ed4245)" : "";
      _statEl.textContent = msg || "";
    }

    // ---- lazy tree model: node keyed by FULL absolute path ------------------
    // node = { abs, name, expanded, loaded, children:[abs] }. The root node has
    // abs "" and its children are the drives (self) / top dirs (remote).
    var _nodes = {};
    function _node(abs) {
      if (!_nodes[abs]) _nodes[abs] = { abs: abs, expanded: false, loaded: false, children: [] };
      return _nodes[abs];
    }
    function _loadChildren(abs, offset) {
      var n = _node(abs);
      return _sharedFolderEntries(_urlFor(abs), offset).then(function (page) {
        n.nextOffset = page.nextOffset;
        n.children = (offset ? n.children : []).concat(page.entries.filter(function (e) {
          return e && e.kind === "dir" && String(e.name).charAt(0) !== ".";
        }).map(function (e) {
          // Build each child's FULL absolute path. At the self-FS root (abs=""),
          // the child name IS the drive (e.g. "C:"); deeper, join with "/".
          var childAbs = abs ? (abs.replace(/\/+$/, "") + "/" + e.name) : e.name;
          _node(childAbs).name = e.name;
          return childAbs;
        }));
        n.loaded = true;
        return n.children;
      }).catch(function () { n.loaded = true; n.children = []; return []; });
    }

    function _render() {
      if (!_treeEl) return;
      var rows = [];
      function walk(abs, depth) {
        var n = _nodes[abs];
        if (!n) return;
        (n.children || []).forEach(function (cAbs) {
          var c = _nodes[cAbs];
          var sel = (cAbs.toLowerCase() === String(_path || "").toLowerCase());
          var tw = (c && c.expanded) ? "▾" : "▸";
          rows.push(
            '<div class="vfp-row" data-abs="' + esc(cAbs) + '" style="padding:2px 6px;cursor:pointer;white-space:nowrap;' +
              (sel ? 'background:var(--accent-bg,rgba(79,195,247,.18))' : '') + '">' +
              '<span style="display:inline-block;width:' + (depth * 14) + 'px"></span>' +
              '<span class="vfp-tw" data-abs="' + esc(cAbs) + '" style="display:inline-block;width:14px;color:var(--text-muted,#9aa0a6)">' + tw + '</span>' +
              '📁 ' + esc((c && c.name) || cAbs) +
            '</div>');
          if (c && c.expanded) walk(cAbs, depth + 1);
        });
        if (n.nextOffset != null) rows.push('<button type="button" class="vfp-more ai-btn" data-more="' + esc(abs) + '">Load more folders…</button>');
      }
      walk("", 0);
      _treeEl.innerHTML = rows.length ? rows.join("") : '<div class="ws-hint" style="padding:6px">no subfolders</div>';
      _treeEl.querySelectorAll('.vfp-more').forEach(function (button) {
        button.onclick = function () { var abs = button.getAttribute('data-more'); button.disabled = true;
          _loadChildren(abs, _node(abs).nextOffset).then(_render); };
      });
    }

    function _select(abs) {
      _path = abs;
      if (_pathEl) _pathEl.value = abs;      // ALWAYS the full absolute path
      _setStat("");
      _render();
    }
    function _toggle(abs) {
      var n = _node(abs);
      if (n.expanded) { n.expanded = false; _render(); return; }
      n.expanded = true;
      if (n.loaded) { _render(); return; }
      _setStat("loading…");
      _loadChildren(abs).then(function () { _setStat(""); _render(); });
    }

    // Tree click: a twisty toggles expand; the row body selects + expands.
    if (_treeEl) _treeEl.addEventListener("click", function (ev) {
      var tw = ev.target.closest ? ev.target.closest(".vfp-tw") : null;
      var row = ev.target.closest ? ev.target.closest(".vfp-row") : null;
      if (tw) { ev.stopPropagation(); _toggle(tw.getAttribute("data-abs")); return; }
      if (row) { var abs = row.getAttribute("data-abs"); _select(abs); _toggle(abs); }
    });

    function _loadRoot() {
      _nodes = {}; _node("");
      if (_treeEl) _treeEl.innerHTML = "loading…";
      _loadChildren("").then(function () { _node("").expanded = true; _render(); });
    }
    _loadRoot();

    // ROOT switch → reset + reload the tree under the new prefix.
    if (_rootSel) _rootSel.addEventListener("change", function () {
      _rootId = _rootSel.value; _path = "";
      if (_pathEl) { _pathEl.value = ""; _pathEl.placeholder = _root().posix ? '/home/you/work/RRP' : 'C:/Users/you/work/RRP'; }
      _loadRoot(); _setStat("");
    });

    // DIRECT PATH input → the chosen path verbatim (full absolute path kept).
    if (_pathEl) _pathEl.addEventListener("input", function () {
      _path = String(_pathEl.value || "").replace(/\\/g, "/").replace(/\/+$/, "");
      _setStat("");
    });

    // ＋ Folder → mkdir under the current path, then select the new folder.
    if (_mkdirBtn) _mkdirBtn.addEventListener("click", function () {
      var parent = _path;
      if (!parent) { _setStat("select a parent folder first (or type a path)", true); return; }
      var nm = (typeof window.prompt === "function") ? window.prompt("New folder name — created under:\n" + parent, "") : "";
      nm = (nm || "").trim().replace(/[\\/]+/g, "");
      if (!nm) return;
      var newAbs = parent.replace(/\/+$/, "") + "/" + nm;
      _setStat("creating folder…");
      jpost("/v1/vfs/mkdir", { url: _urlFor(newAbs) }).then(function (r) {
        if (r && r.j && (r.j.ok || r.ok)) {
          // refresh the parent's children so the new folder appears, then select.
          var pn = _node(parent); pn.loaded = false; pn.expanded = true;
          _loadChildren(parent).then(function () { _select(newAbs); _setStat("created: " + newAbs); });
        } else {
          _setStat("could not create folder: " + ((r.j && r.j.error) || "failed"), true);
        }
      }).catch(function (e) { _setStat("could not create folder: " + (e && e.message), true); });
    });

    return {
      isAbsolute: true,
      // The FULL absolute path under the active root (drive-qualified for self,
      // POSIX abs for remote) — NOTHING stripped.
      get: function () { return String(_path || "").replace(/\/+$/, ""); },
      rootId: function () { return _rootId; },
      isRemote: function () { return _rootId === "remote"; },
      getUrl: function () { return _urlFor(_path); },
      getUrlFor: function (p) { return _urlFor(p); },
      destroy: function () {}
    };
  }

  function _folderPicker(host, defFolder, opts) {
    opts = opts || {};
    // no explicit target: the TREE MENU's (the node the user right-clicked before opening this dialog chain - Download ->
    // FPT / Outlook / ..., Link, Manage sources -> Add) - consumed here, ignored after 2 min
    if (state._menuTarget) {
      var _mt = state._menuTarget;
      state._menuTarget = null;
      if (!opts.workspaceId && _mt.at && Date.now() - _mt.at < 120000) {
        opts = Object.assign({}, opts, { workspaceId: _mt.workspaceId });
        defFolder = _mt.destFolder || "";
      }
    }
    if (!(window.AppUIWorkspaceFolderPicker && AppUIWorkspaceFolderPicker.create)) {
      return _folderPickerLocal(host, defFolder, opts);
    }
    var _activeWsPath = String(workspaceRoot() || "").replace(/\\/g, "/").replace(/\/+$/, "");
    function _wsListNow() {
      return (state._wsRegistry && state._wsRegistry.length) ? state._wsRegistry.slice() : [];
    }
    // Map the registry to the component's workspace shape. The INITIAL selection (current:true) is the triggering
    // workspace (opts.workspaceId - e.g. the tree the dialog was opened from), else the active one.
    function _toWsOpts(list) {
      var want = opts.workspaceId && (list || []).some(function (w) { return w && w.id === opts.workspaceId; }) ? opts.workspaceId : null;
      return (list || []).map(function (w) {
        var wp = String(w.path || "").replace(/\\/g, "/").replace(/\/+$/, "");
        return { id: w.id, name: w.name || wp, path: wp,
                 current: want ? w.id === want : wp.toLowerCase() === _activeWsPath.toLowerCase() };
      });
    }
    var _picker = AppUIWorkspaceFolderPicker.create({
      container: host,
      workspaces: _toWsOpts(_wsListNow()),
      defFolder: defFolder,
      // Optional label overrides (e.g. the "New workspace" dialog frames this as
      // choosing a TARGET FOLDER, not a workspace).
      workspaceLabel: opts.workspaceLabel,
      rootLabel: opts.rootLabel,
      // LAZY: fetch only the DIRECT subfolders of (wsPath + rel) on demand, so a
      // big workspace isn't fully walked upfront — each branch loads when you
      // expand it. One shallow /v1/vfs/list per expand (no depth-4 tree fetch).
      listChildren: function (wsPath, rel, page) {
        var _u = sshUrl(String(wsPath).replace(/\/+$/, "") + (rel ? "/" + rel : ""));
        return _sharedFolderEntries(_u, page && page.offset).then(function (result) {
          return {nextOffset: result.nextOffset, entries: result.entries.filter(function (e) {
            return e && e.kind === "dir" && String(e.name).charAt(0) !== ".";
          }).map(function (e) { return { name: e.name }; })};
        }).catch(function () { return []; });
      }
    });
    if (!_wsListNow().length) {
      try {
        jget("/v1/ws/workspace/registry").then(function (r) {
          var wss = (r && r.j && r.j.workspaces) || [];
          if (!wss.length) return;
          try { state._wsRegistry = wss; } catch (e) {}
          if (_picker.setWorkspaces) _picker.setWorkspaces(_toWsOpts(wss));
        }).catch(function () {});
      } catch (e) {}
    }
    return {
      get: function () {
        var wp = String(_picker.workspacePath() || "").replace(/\\/g, "/").replace(/\/+$/, "");
        if (wp && wp.toLowerCase() !== _activeWsPath.toLowerCase()) return _picker.getAbsolute();
        return _picker.get();
      },
      workspacePath: _picker.workspacePath,
      destroy: _picker.destroy
    };
  }

  function _folderPickerLocal(host, defFolder, opts) {
    opts = opts || {};
    defFolder = (defFolder || "").replace(/^\/+|\/+$/g, "");
    // WORKSPACE-AWARE: offer a workspace selector (from the registry) so the
    // destination can target ANY registered workspace, not just the active one.
    // When a non-active workspace is chosen, .get() returns an ABSOLUTE path
    // (that workspace's folder) so add-source targets it; the active workspace
    // keeps the back-compat workspace-relative return. The folder tree re-lists
    // for whichever workspace is selected.
    var _wsList = (state._wsRegistry && state._wsRegistry.length) ? state._wsRegistry.slice() : [];
    var _activeWsPath = String(workspaceRoot() || "").replace(/\\/g, "/").replace(/\/+$/, "");
    // The initially-selected workspace = the triggering one (opts.workspaceId), else the active one (match by path).
    function _pickActive(list) {
      var want = opts.workspaceId ? list.filter(function (w) { return w && w.id === opts.workspaceId; })[0] : null;
      if (want) return want;
      return list.filter(function (w) {
        return String(w.path || "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase() === _activeWsPath.toLowerCase();
      })[0] || null;
    }
    var _selWs = _pickActive(_wsList);
    // Build the workspace <select> markup for a given list. Shown whenever there
    // is at least ONE registered workspace (discoverability + consistency once
    // multi-workspace is the norm), not only when >1.
    function _wsSelMarkup(list) {
      if (!list.length) return "";
      var act = _pickActive(list);
      return '<label style="font-size:11px;color:var(--text-muted,#9aa0a6);display:block;margin-bottom:2px">Workspace</label>' +
         '<select class="fp-ws ai-input" style="margin-bottom:5px;font-size:12px">' +
         list.map(function (w) {
           var _wp = String(w.path || "").replace(/\\/g, "/").replace(/\/+$/, "");
           var _sel = (act && w.id === act.id) ? " selected" : "";
           return '<option value="' + esc(w.id) + '" data-path="' + esc(_wp) + '"' + _sel + '>' + esc(w.name || _wp) + " (" + esc(_wp) + ")</option>";
         }).join("") + '</select>';
    }
    var _wsSelHtml = _wsSelMarkup(_wsList);
    host.innerHTML =
      '<div class="fp-wswrap">' + _wsSelHtml + '</div>' +
      '<input class="fp-filter ai-input" placeholder="filter folders (regex ok, e.g. ^MR|SP\\d+) — blank = workspace root">' +
      '<div class="fp-tree" style="max-height:180px;overflow:auto;border:1px solid var(--border,#2a2c31);border-radius:5px;margin:3px 0;font-size:12px">loading folders…</div>' +
      '<div class="fp-sel" style="font-size:11px;color:var(--text-muted,#9aa0a6);margin:4px 0"></div>';
    var _wsWrap = host.querySelector(".fp-wswrap");
    var filterEl = host.querySelector(".fp-filter"),
        treeEl = host.querySelector(".fp-tree"),
        selEl = host.querySelector(".fp-sel");
    var _folders = [], _chosen = defFolder;
    function _renderSel() { selEl.innerHTML = "Selected: <b>" + esc(_chosen || "(workspace root)") + "</b>"; }
    function _renderTree(q) {
      var m = _mkMatcher(q);
      var rows = _folders.filter(function (f) { return m(f.path); });
      var html = ['<div class="fp-opt" data-p="" style="padding:4px 8px;cursor:pointer' +
        (_chosen === "" ? ";background:var(--accent-bg,rgba(79,195,247,.15))" : "") + '">📁 (workspace root)</div>'];
      rows.slice(0, 400).forEach(function (f) {
        var pad = 8 + f.depth * 16, leaf = f.path.split("/").pop();
        html.push('<div class="fp-opt" data-p="' + esc(f.path) + '" ' +
          'style="padding:4px 8px 4px ' + pad + 'px;cursor:pointer;white-space:nowrap' +
          (_chosen === f.path ? ";background:var(--accent-bg,rgba(79,195,247,.15))" : "") + '">📁 ' + esc(leaf) + "</div>");
      });
      treeEl.innerHTML = html.join("");
      [].forEach.call(treeEl.querySelectorAll(".fp-opt"), function (el) {
        el.onmouseenter = function () { if (el.getAttribute("data-p") !== _chosen) el.style.background = "var(--bg-hover,#2a2c31)"; };
        el.onmouseleave = function () { if (el.getAttribute("data-p") !== _chosen) el.style.background = ""; };
        el.onclick = function () { _chosen = el.getAttribute("data-p") || ""; filterEl.value = ""; _renderSel(); _renderTree(""); };
      });
    }
    function _flatten(node, prefix, depth, out) {
      var children = (node && node.children) || {}, entries = (node && node.entries) || [];
      entries.forEach(function (e) {
        if (e.kind !== "dir" || String(e.name).charAt(0) === ".") return;
        var p = prefix ? prefix + "/" + e.name : e.name;
        out.push({ path: p, depth: depth });
        if (children[e.name]) _flatten(children[e.name], p, depth + 1, out);
      });
    }
    _renderSel();
    var _wsSelEl = host.querySelector(".fp-ws");
    // The currently-selected workspace path (drives the folder fetch + .get()).
    function _selWsPath() {
      if (_wsSelEl) {
        var opt = _wsSelEl.options[_wsSelEl.selectedIndex];
        if (opt && opt.getAttribute("data-path")) return opt.getAttribute("data-path");
      }
      return _activeWsPath;
    }
    function _bindWsSel() {
      _wsSelEl = host.querySelector(".fp-ws");
      if (_wsSelEl) _wsSelEl.addEventListener("change", function () { _chosen = ""; filterEl.value = ""; _renderSel(); _loadFolders(); });
    }
    function _loadFolders() {
      treeEl.innerHTML = "loading folders…";
      jpost("/v1/vfs/list-tree", { url: sshUrl(_selWsPath()), depth: 4 }).then(function (r) {
        var out = []; try { _flatten(r && r.j, "", 0, out); } catch (e) {}
        _folders = out;
        if (_chosen) {
          var _bad = /^vfs:\/\//i.test(_chosen) || /^[A-Za-z]:[\\/]/.test(_chosen) || _chosen.charAt(0) === "/";
          if (_bad) { _chosen = ""; _renderSel(); }
          else if (!_folders.some(function (f) { return f.path === _chosen; })) {
            _folders.unshift({ path: _chosen, depth: (_chosen.split("/").length - 1) });
          }
        }
        _renderTree("");
      }).catch(function () { treeEl.innerHTML = '<div style="padding:6px;color:var(--text-muted,#9aa0a6)">(could not load folders — type a path)</div>'; });
    }
    if (_wsSelEl) _wsSelEl.addEventListener("change", function () { _chosen = ""; filterEl.value = ""; _renderSel(); _loadFolders(); });
    _loadFolders();
    // ON-DEMAND REGISTRY: if the Workspace tab hasn't rendered yet, state._wsRegistry
    // is empty and we'd fall back to the active workspace only. Fetch the registry
    // now and, if it brings >1 workspace, inject the selector so the picker can
    // target any workspace even when opened before the Workspace tab.
    if (!_wsList.length) {
      try {
        jget("/v1/ws/workspace/registry").then(function (r) {
          var wss = (r && r.j && r.j.workspaces) || [];
          if (!wss.length) return;
          try { state._wsRegistry = wss; } catch (e) {}
          _wsList = wss.slice();
          _selWs = _pickActive(_wsList);
          if (_wsWrap) {
            _wsWrap.innerHTML = _wsSelMarkup(_wsList);
            _bindWsSel();
          }
        }).catch(function () {});
      } catch (e) {}
    }
    filterEl.addEventListener("input", function () {
      var v = filterEl.value.trim();
      var isRx = /[\\^$.*+?()[\]{}|]/.test(v);
      if (v && !isRx) {
        _chosen = v.replace(/^__root\d+\//, "").replace(/^\/+|\/+$/g, "");
      } else if (isRx) {
        var m = _mkMatcher(v), hits = _folders.filter(function (f) { return m(f.path); });
        if (hits.length === 1) _chosen = hits[0].path;
      }
      _renderSel(); _renderTree(v);
    });
    return {
      // The chosen destination folder. ACTIVE workspace → workspace-RELATIVE
      // (back-compat). A DIFFERENT selected workspace → the ABSOLUTE path
      // (<wsPath>/<rel>), which the backend's _dest_abs recognizes as inside a
      // registered workspace and targets THERE (not the active one).
      get: function () {
        var rel = (_chosen || "").replace(/^__root\d+\//, "").replace(/^\/+|\/+$/g, "");
        var wp = String(_selWsPath() || "").replace(/\\/g, "/").replace(/\/+$/, "");
        if (wp && wp.toLowerCase() !== _activeWsPath.toLowerCase()) {
          return rel ? (wp + "/" + rel) : wp;
        }
        return rel;
      },
      workspacePath: function () { return _selWsPath(); }
    };
  }

  // Reusable REMOTE ABSOLUTE-PATH picker: browse a connected SSH host's
  // filesystem as a filterable, indented folder tree to PICK an absolute path
  // (for mounting an SSH folder without typing it). Mirrors _folderPicker but
  // the data source is /v1/vfs/list-tree over vfs://ssh://{host}/{start} and the
  // chosen value is an ABSOLUTE remote path. ``startPath`` seeds the browse root
  // (defaults to the connected workspace root, else "/"). Typing a path in the
  // filter box is still honored (sets the chosen path directly). Returns
  // { get() -> absolute path, setStart(p) }.
  function _remotePathPicker(host, sshHost, startPath) {
    function _flatten(node, prefix, depth, out) {
      var children = (node && node.children) || {}, entries = (node && node.entries) || [];
      entries.forEach(function (e) {
        if (e.kind !== "dir" || String(e.name).charAt(0) === ".") return;
        var p = prefix ? prefix + "/" + e.name : e.name;
        out.push({ path: p, depth: depth });
        if (children[e.name]) _flatten(children[e.name], p, depth + 1, out);
      });
    }
    return AppUIFlatFolderPicker.create({
      container: host, startPath: startPath || workspaceRoot() || "/", sourceLabel: sshHost,
      makeMatcher: _mkMatcher,
      cacheKey: function (base) { return (sshHost || state.host || "") + "\u0000" + base; },
      listFolders: function (base) {
        var url = "vfs://ssh://" + (sshHost || state.host || "") + base;
        return jpost("/v1/vfs/list-tree", {url: url, depth: 3}).then(function (result) {
          var folders = [];
          try { _flatten(result && result.j, "", 0, folders); } catch (e) {}
          return folders;
        });
      }
    });
  }

