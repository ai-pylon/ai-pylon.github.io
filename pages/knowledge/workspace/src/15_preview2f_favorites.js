  // ----- Opened Files tab: a VERTICAL list of the open content tabs, mirroring
  // the horizontal content-tab bar as a sidebar panel (easier to scan many open
  // files than a cramped horizontal strip). Click a row -> activate that tab;
  // x -> close it. Rows are DRAGGABLE: drop one onto another to GROUP them
  // (lightweight client-side grouping, persisted). Stays in sync via
  // _contentTabs.onChange.
  var _ofGroupsKey = "remote_ws.openedGroups";   // { groupName: [paths] }
  function _ofGroups() { try { return JSON.parse(localStorage.getItem(_ofGroupsKey) || "{}") || {}; } catch (e) { return {}; } }
  function _ofSaveGroups(g) { try { localStorage.setItem(_ofGroupsKey, JSON.stringify(g)); } catch (e) {} }
  function _ofGroupOf(path) {
    var g = _ofGroups();
    for (var name in g) { if ((g[name] || []).indexOf(path) >= 0) return name; }
    return null;
  }
  // Per-group COLLAPSED state (names), persisted so a collapsed group stays
  // collapsed across repaints / reloads.
  var _ofCollapsedKey = "remote_ws.openedGroupsCollapsed";
  function _ofCollapsed() { try { return JSON.parse(localStorage.getItem(_ofCollapsedKey) || "{}") || {}; } catch (e) { return {}; } }
  function _ofSaveCollapsed(c) { try { localStorage.setItem(_ofCollapsedKey, JSON.stringify(c)); } catch (e) {} }
  function _ofToggleCollapsed(name) {
    var c = _ofCollapsed(); c[name] = !c[name];
    if (!c[name]) delete c[name];   // keep the map small (only collapsed names)
    _ofSaveCollapsed(c);
  }
  // Rename a group (preserving its member list + collapsed state). No-ops on an
  // empty/duplicate target; merges into an existing group if the name collides.
  function _ofRenameGroup(oldName, newName) {
    newName = String(newName || "").trim();
    if (!newName || newName === oldName) return;
    var g = _ofGroups();
    if (!g[oldName]) return;
    var members = g[oldName];
    delete g[oldName];
    g[newName] = (g[newName] || []).concat(members.filter(function (p) { return (g[newName] || []).indexOf(p) < 0; }));
    _ofSaveGroups(g);
    var c = _ofCollapsed();
    if (c[oldName]) { c[newName] = true; delete c[oldName]; _ofSaveCollapsed(c); }
  }
  // Create a NEW empty virtual folder (group). Returns the final unique name, or
  // null if cancelled/blank. Empty groups ARE persisted so the user can create a
  // folder first and drag files into it.
  function _ofCreateGroup(suggested) {
    var name = null;
    try { name = window.prompt("New virtual folder name:", suggested || "New folder"); } catch (e) {}
    name = String(name == null ? "" : name).trim();
    if (!name) return null;
    var g = _ofGroups();
    if (g[name]) {           // make unique
      var i = 2; while (g[name + " " + i]) i++; name = name + " " + i;
    }
    g[name] = g[name] || [];
    _ofSaveGroups(g);
    return name;
  }
  // Add a path to a group (virtual folder), removing it from any other group
  // first so a file lives in at most one folder. Creates the group if new.
  function _ofAddToGroup(path, groupName) {
    if (!path || !groupName) return;
    if (/\/$/.test(String(path))) return;   // folders never join a virtual group
    var g = _ofGroups();
    for (var n in g) { g[n] = (g[n] || []).filter(function (p) { return p !== path; }); }
    g[groupName] = g[groupName] || [];
    if (g[groupName].indexOf(path) < 0) g[groupName].push(path);
    Object.keys(g).forEach(function (n) { /* keep empty groups: do NOT prune */ });
    _ofSaveGroups(g);
  }
  var _openedHost = null;
  // Browser-side local-Edge cookie pull (TOPOLOGY-CORRECT: the BROWSER, on the
  // local Windows machine, reaches the cookie daemon at 127.0.0.1:8771 — the pod
  // can't, it's remote). Captures a fresh session for ``svcId`` from local Edge
  // and imports it to the remote via /v1/ws/svc/import. Resolves {ok, count} or
  // {ok:false, error}. Used by the ⚡ button AND the on-demand autopull retry.
  function _localEdgePull(svcId) {
    var EDGE_DAEMON = (window.EDGE_COOKIE_DAEMON || "http://127.0.0.1:8771");
    return fetch(EDGE_DAEMON + "/cookie?svc=" + encodeURIComponent(svcId), { method: "GET" })
      .then(function (r) { return r.json(); })
      .then(function (cap) {
        if (!(cap && cap.ok)) throw new Error((cap && cap.error) || "local Edge capture failed (is the cookie daemon running? py -3 edge_capture.py serve)");
        var cks = cap.cookies;
        var n = Array.isArray(cks) ? cks.length : (cks ? Object.keys(cks).length : 0);
        var store = cap.storage || null;
        var hasStore = !!(store && store.local && Object.keys(store.local).length);
        if (!n && !hasStore) throw new Error("no session captured from local Edge");
        return jpost("/v1/ws/svc/import", { svc: svcId, cookies: cks, storage: store })
          .then(function (r) { var j = r.j || {}; if (!j.ok) throw new Error(j.error || "import failed"); return { ok: true, count: j.count || n }; });
      });
  }
  // WORKSPACE tab = FAVORITES render. A curated pin list (from _favorites), each
  // row a vfs://host/path the user added from Local/Remote. Click = open/preview;
  // ✕ = unpin; a badge shows local vs remote (host identity). Self-contained list
  // (no tree lib) — reads _favorites.list(), repaints on change. "Add to
  // Workspace" (tree context menu / toolbar) pins into here.
  var _favHost = null;
  function renderFavorites(host) { _favHost = host; _paintFavorites(); }
  function _paintFavorites() {
    var host = _favHost; if (!host) return;
    var items = _favorites.list();
    function esc2(s) { return esc(String(s == null ? "" : s)); }
    // Toolbar (so the Workspace tab isn't action-less): refresh + clear-all.
    var toolbar = '<div style="display:flex;align-items:center;gap:6px;padding:6px 8px;' +
      'border-bottom:1px solid var(--border,#3f4147)">' +
      '<span style="flex:1;font-size:11px;color:var(--text-muted,#9aa0a6)">Favorites (' + items.length + ')</span>' +
      '<button class="ai-btn fav-refresh" title="Refresh" style="font-size:12px;padding:2px 7px">↻</button>' +
      '<button class="ai-btn fav-clear" title="Remove all favorites" style="font-size:12px;padding:2px 7px">🗑</button>' +
      '</div>';
    if (!items.length) {
      host.innerHTML = toolbar + '<div class="ws-hint" style="padding:10px;font-size:12px">' +
        'No favorites yet.<br>In the <b>Browse</b> tab, right-click a file/folder → ' +
        '<b>➕ Add to Workspace</b> to pin it here.</div>';
      var tb0 = host.querySelector(".fav-refresh"); if (tb0) tb0.onclick = function () { _paintFavorites(); };
      var tc0 = host.querySelector(".fav-clear"); if (tc0) tc0.onclick = function () { if (window.confirm("Remove all favorites?")) { _favorites.clear(); _paintFavorites(); } };
      return;
    }
    var rows = items.map(function (f, i) {
      var badge = f.local
        ? '<span title="local (this host)" style="color:var(--text-dim,#9aa0a6);font-size:10px">⌂</span>'
        : '<span title="remote: ' + esc2(f.host) + '" style="color:var(--accent,#5865f2);font-size:10px">☁</span>';
      var ic = (f.kind === "dir") ? "📁" : "📄";
      return '<div class="fav-row" draggable="true" data-i="' + i + '" data-url="' + esc2(f.url) + '" ' +
        'data-kind="' + esc2(f.kind || "file") + '" data-local="' + (f.local ? "1" : "0") + '" data-name="' + esc2(f.name) + '" ' +
        'title="' + esc2(f.url) + '" style="display:flex;align-items:center;gap:6px;padding:4px 8px;cursor:pointer;font-size:12px">' +
        badge + '<span>' + ic + '</span>' +
        '<span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc2(f.name) + '</span>' +
        '<a href="#" class="fav-del" data-url="' + esc2(f.url) + '" title="Remove from favorites" ' +
        'style="text-decoration:none;color:var(--text-dim,#9aa0a6);padding:0 3px">&#10005;</a></div>';
    }).join("");
    host.innerHTML = toolbar + '<div class="fav-list" style="padding:2px 0">' + rows + '</div>';
    var tb = host.querySelector(".fav-refresh"); if (tb) tb.onclick = function () { _paintFavorites(); };
    var tc = host.querySelector(".fav-clear"); if (tc) tc.onclick = function () { if (window.confirm("Remove all favorites?")) { _favorites.clear(); _paintFavorites(); } };
    var listEl = host.querySelector(".fav-list");
    // Right-click context menu on a pin (Open / reveal / run / copy path / remove).
    function _favMenu(ev, row) {
      ev.preventDefault();
      if (!window.AppUIContextMenu) return;
      var url = row.getAttribute("data-url");
      var nm = row.getAttribute("data-name") || url;
      var isLocal = row.getAttribute("data-local") === "1";
      var mi = [
        { label: "Open", action: function () { try { previewFile(nm, url); } catch (e) {} } },
      ];
      if (isLocal) {
        mi.push({ label: "🗔 Open in File Explorer", action: function () {
          jpost("/v1/vfs/reveal", { url: url }).then(function (r) { status(r && r.j && r.j.ok ? "revealed in File Explorer" : "could not reveal"); }); } });
        mi.push({ label: "▶ Run (open with default app)", action: function () {
          jpost("/v1/vfs/run", { url: url }).then(function (r) { status(r && r.j && r.j.ok ? "opened" : "could not open: " + ((r.j && r.j.error) || "")); }); } });
      }
      mi.push({ label: "📋 Copy path", action: function () { try { navigator.clipboard.writeText(url); status("path copied"); } catch (e) {} } });
      mi.push({ label: "✎ Rename…", action: function () {
        var cur = row.getAttribute("data-name") || "";
        var nn = window.prompt("Rename this favorite (blank = reset to the file name):", cur);
        if (nn === null) return;   // cancelled
        if (_favorites.rename(url, nn)) { _paintFavorites(); status("renamed favorite"); }
      } });
      mi.push({ separator: true });
      mi.push({ label: "✕ Remove from favorites", action: function () { _favorites.remove(url); _paintFavorites(); } });
      AppUIContextMenu.show(ev, mi);
    }
    listEl.querySelectorAll(".fav-row").forEach(function (row) {
      var url = row.getAttribute("data-url");
      row.oncontextmenu = function (e) { _favMenu(e, row); };
      row.onclick = function (e) {
        if (e.target.classList && e.target.classList.contains("fav-del")) return;
        var nm = (row.getAttribute("data-name") || url).trim();
        try { previewFile(nm, url); } catch (ex) { status("could not open " + url); }
      };
      // drag to reorder
      row.addEventListener("dragstart", function (e) { try { e.dataTransfer.setData("text/plain", "fav:" + row.getAttribute("data-i")); e.dataTransfer.effectAllowed = "move"; } catch (x) {} });
      row.addEventListener("dragover", function (e) { e.preventDefault(); row.style.outline = "1px dashed var(--accent,#5865f2)"; });
      row.addEventListener("dragleave", function () { row.style.outline = ""; });
      row.addEventListener("drop", function (e) {
        e.preventDefault(); row.style.outline = "";
        var d; try { d = e.dataTransfer.getData("text/plain"); } catch (x) { d = ""; }
        if (d && d.indexOf("fav:") === 0) {
          _favorites.move(parseInt(d.slice(4), 10), parseInt(row.getAttribute("data-i"), 10));
          _paintFavorites();
        }
      });
    });
    listEl.querySelectorAll(".fav-del").forEach(function (x) {
      x.onclick = function (e) { e.preventDefault(); e.stopPropagation(); _favorites.remove(x.getAttribute("data-url")); _paintFavorites(); };
    });
  }

