// databases.js — the DATABASE/columnar previewers (SQLite, PylonDB, CellTrace
// GPB, Parquet), LAZY-LOADED on demand (IMPROVEMENTS_NEXT #1). These are large,
// rarely-hit SPECIALIZED previewers (~30 KB of body incl. the PylonDB structural
// tree + table renderers). The core keeps only DECLARATIVE registrations
// (id/match/sniff + renderUrl) in src/18_preview_databases.js; this script is
// fetched the first time such a file is previewed and self-registers the real
// render fns under the same ids via the previewer registry renderUrl seam
// (src/15_preview2c_dispatch.js).
//
// Built from databases-src/*.js by build_app_js.py (page_assets) into a plain
// self-registering IIFE. Shared deps are globals present when a preview runs:
//   window.RemoteWsPreviewers   — the registry (self-register the render fns)
//   window.AppUIPreviewTable    — the shared sortable/virtualized data table
//                                 (foundation bundle; #4 reuse component)
//   window.RemoteWsPreviewFile  — open a sibling file (GPB → its parquet twin)
// `esc` is defined locally (the core partial's esc is not in this script scope).
(function () {
  "use strict";
  var registry = (typeof window !== "undefined") && window.RemoteWsPreviewers;
  if (!registry || typeof registry.register !== "function") return;
  var RWP = registry;
  var PT = window.AppUIPreviewTable;
  if (!PT) return;   // the shared table component must be present (foundation)
  var _tableHtml = PT.tableHtml, _mountTable = PT.mountTable, _wireTable = PT.wireTable;

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : "&quot;";
    });
  }
  function previewFile(name, url) {
    try { if (typeof window.RemoteWsPreviewFile === "function") window.RemoteWsPreviewFile(name, url); } catch (e) {}
  }
  // Raw PylonDB table/schema presentation; data loading stays in registration.
  function _createPylonDbTableRenderer({esc, _tableHtml, _mountTable, _wireTable}) {
    return function render(ctx, j) {
    var tabs = (j.tables || []).slice();
    if (!tabs.length) { ctx.box.innerHTML = '<div class="ws-hint" style="padding:10px">Empty PylonDB (no tables).</div>'; return; }
    var KNOWN = ["nodes", "types", "edges", "files", "code_symbols", "tools", "doc_sections", "mkdoc_data", "handler_edges"];
    tabs.sort(function (a, b) { var ia = KNOWN.indexOf(a.name), ib = KNOWN.indexOf(b.name); if (ia < 0) ia = 99; if (ib < 0) ib = 99; return (ia - ib) || a.name.localeCompare(b.name); });
    var list = tabs.map(function (t, i) {
      var cnt = (t.total == null ? t.rows.length : t.total);
      return '<button type="button" class="pdb-tab" data-i="' + i + '" style="font-size:12px;padding:4px 11px;cursor:pointer;' +
        'border:1px solid var(--border,#3f4147);border-radius:14px;background:var(--bg-elevated,#2b2d31);' +
        'color:var(--text-primary,#e3e5e8);white-space:nowrap">' + esc(t.name) +
        ' <span style="color:var(--text-muted,#949ba4)">' + cnt + '</span></button>';
    }).join("");
    var shell =
      '<div style="flex:0 0 auto;padding:8px 12px;font-size:12px;color:var(--text-primary,#e3e5e8)">🗃 <b>' +
        esc(ctx.name || "PylonDB") + '</b> — ' + tabs.length + ' table' + (tabs.length === 1 ? '' : 's') +
        ' <span style="color:var(--text-muted,#949ba4)">· raw SQLite tables</span></div>' +
      '<div class="pdb-list" style="flex:0 0 auto;display:flex;flex-wrap:wrap;gap:6px;padding:0 12px 10px;border-bottom:1px solid var(--border,#3f4147)">' + list + '</div>' +
      '<div class="pdb-detail" style="flex:1 1 auto;min-height:0;display:flex;flex-direction:column"></div>';
    if (typeof _mountTable === "function") { _mountTable(ctx, shell); } else { ctx.box.innerHTML = shell; }
    var detail = ctx.box.querySelector(".pdb-detail");
    function _schemaHtml(t) {
      var sc = t.schema || [];
      if (!sc.length) {   // no PRAGMA schema → derive bare names from columns
        sc = (t.columns || []).map(function (c) { return { name: c, type: "", pk: false, notnull: false }; });
      }
      if (!sc.length) return "";
      var chips = sc.map(function (c) {
        var tags = (c.pk ? ' <span style="color:var(--color-warning,#faa61a)">PK</span>' : "") +
          (c.notnull ? ' <span style="color:var(--text-dim,#6b7280)">NN</span>' : "");
        return '<span style="display:inline-flex;align-items:center;gap:5px;font-size:11px;' +
          'border:1px solid var(--border,#3f4147);border-radius:5px;padding:2px 8px;white-space:nowrap">' +
          '<b style="color:var(--text-primary,#e3e5e8)">' + esc(c.name) + '</b>' +
          (c.type ? ' <span style="color:var(--accent,#7aa2f7)">' + esc(String(c.type).toLowerCase()) + '</span>' : "") +
          tags + '</span>';
      }).join("");
      return '<div style="flex:0 0 auto;padding:8px 12px;border-bottom:1px solid var(--border,#3f4147)">' +
        '<div style="font-size:11px;color:var(--text-muted,#949ba4);margin-bottom:5px">Schema · ' + sc.length + ' column' + (sc.length === 1 ? '' : 's') + '</div>' +
        '<div style="display:flex;flex-wrap:wrap;gap:5px">' + chips + '</div></div>';
    }
    function show(i) {
      var t = tabs[i]; if (!t || !detail || ctx.box.querySelector(".pdb-detail") !== detail) return;
      [].slice.call(ctx.box.querySelectorAll(".pdb-tab")).forEach(function (b) {
        var on = b.getAttribute("data-i") === String(i);
        b.style.background = on ? "var(--accent,#5865f2)" : "var(--bg-elevated,#2b2d31)";
      });
      if (!t.columns || !t.columns.length) { detail.innerHTML = '<div class="ws-hint" style="padding:12px">(' + esc(t.name) + ' has no columns)</div>'; return; }
      var cap = t.name + "  ·  " + (t.total == null ? t.rows.length : t.total) + " row" + ((t.total === 1) ? "" : "s") +
        (t.total != null && t.rows.length < t.total ? (" (showing " + t.rows.length + ")") : "");
      // Schema block on top (col · type · PK/NN), then the rows table that
      // fills the rest (pinned + sortable). The rows table is wrapped so its
      // flex-fill resolves inside the detail flex column.
      detail.innerHTML = _schemaHtml(t) +
        '<div class="pdb-rows" style="flex:1 1 auto;min-height:0;display:flex;flex-direction:column"></div>';
      var rowsHost = detail.querySelector(".pdb-rows");
      rowsHost.innerHTML = _tableHtml(t.columns, t.rows, cap);   // pinned + sortable
      _wireTable(rowsHost, t.columns, t.rows);
    }
    [].slice.call(ctx.box.querySelectorAll(".pdb-tab")).forEach(function (b) {
      b.onclick = function () { show(parseInt(b.getAttribute("data-i"), 10)); };
    });
    show(0);
    };
  }
  // PylonDB structural preview, with transport reads supplied by the host.
  function _createPylonDbStructureRenderer({esc, _mountTable, readChildren, readNode, _pdbTablesFallback}) {
    // ---- Structural PylonDB renderer -------------------------------------
    function _pdbStatusColor(s) {
      return s === "full" ? "#1a7f37" : s === "parsed" ? "#7aa2f7" :
             s === "partial" ? "#faa61a" : s === "stub" ? "#949ba4" : "#949ba4";
    }
    function _pdbNodeRow(ctx, fileUrl, n, depth, onSelect, current) {
      var row = document.createElement("div");
      row.style.cssText = "display:flex;align-items:center;gap:6px;padding:2px 0 2px " + (8 + depth * 16) +
        "px;font-size:12px;cursor:pointer;border-radius:4px";
      var hasKids = n.childCount > 0;
      var tw = '<span class="pdb-tw" style="width:12px;flex:0 0 auto;color:var(--text-muted,#949ba4)">' + (hasKids ? "▸" : "") + '</span>';
      var typeChip = '<span style="font-size:10px;color:' + _pdbStatusColor(n.status) + '">' + esc(n.type || "?") + '</span>';
      var label = esc(n.key || n.preview || ("#" + n.id));
      row.innerHTML = tw +
        '<span style="flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--text-primary,#e3e5e8)">' + label + '</span>' +
        typeChip + (hasKids ? ('<span style="font-size:10px;color:var(--text-muted,#949ba4)">' + n.childCount + '</span>') : "");
      row.onmouseenter = function () { row.style.background = "var(--bg-hover,#2a2c31)"; };
      row.onmouseleave = function () { row.style.background = ""; };
      var kidsWrap = null, expanded = false, loading = false;
      var twEl = row.querySelector(".pdb-tw");
      function toggle(e) {
        if (e) e.stopPropagation();
        if (!hasKids || !current() || loading) return;
        if (expanded) { if (kidsWrap) kidsWrap.style.display = "none"; twEl.textContent = "▸"; expanded = false; return; }
        if (kidsWrap) { kidsWrap.style.display = ""; twEl.textContent = "▾"; expanded = true; return; }
        twEl.textContent = "…";
        loading = true;
        Promise.resolve().then(() => readChildren(ctx, fileUrl, n.id))
          .then(function (cj) {
            if (!current() || !row.parentNode) return;
            kidsWrap = document.createElement("div");
            (cj && cj.children || []).forEach(function (c) { kidsWrap.appendChild(_pdbNodeRow(ctx, fileUrl, c, depth + 1, onSelect, current)); });
            row.parentNode.insertBefore(kidsWrap, row.nextSibling);
            twEl.textContent = "▾"; expanded = true;
          }).catch(function () { if (!current()) return; twEl.textContent = "▸"; }).finally(function () { loading = false; });
      }
      twEl.onclick = toggle;
      row.onclick = function () { if (current()) onSelect(n); };   // clicking the row → Data view
      return row;
    }
    function _pdbRenderStructural(ctx, fileUrl, j) {
      var c = j.counts || {};
      var shell =
        '<div style="flex:0 0 auto;padding:8px 12px;font-size:12px;color:var(--text-primary,#e3e5e8);border-bottom:1px solid var(--border,#3f4147)">' +
          '🗂 <b>' + esc(ctx.name || "PylonDB") + '</b> <span style="color:var(--text-muted,#949ba4)">· ' +
          (c.nodes || 0) + ' nodes · ' + (c.types || 0) + ' types · ' + (c.edges || 0) + ' edges' +
          ((c.memos || 0) ? (' · ' + c.memos + ' memo' + (c.memos === 1 ? '' : 's')) : '') + '</span>' +
          '<span style="float:right"><a href="#" class="pdb-tabsview" style="font-size:11px;color:var(--text-muted,#949ba4)">SQLite tables ⤵</a></span></div>' +
        '<div class="pdb-nav" style="flex:0 0 auto;display:flex;gap:4px;padding:6px 12px;border-bottom:1px solid var(--border,#3f4147)">' +
          '<button class="pdb-nav-b" data-v="structure" style="font-size:12px;padding:3px 10px;border-radius:12px;cursor:pointer;border:1px solid var(--border,#3f4147);background:var(--accent,#5865f2);color:#fff">Structure</button>' +
          '<button class="pdb-nav-b" data-v="data" style="font-size:12px;padding:3px 10px;border-radius:12px;cursor:pointer;border:1px solid var(--border,#3f4147);background:var(--bg-elevated,#2b2d31);color:var(--text-primary,#e3e5e8)">Data</button>' +
          '<button class="pdb-nav-b" data-v="memo" style="font-size:12px;padding:3px 10px;border-radius:12px;cursor:pointer;border:1px solid var(--border,#3f4147);background:var(--bg-elevated,#2b2d31);color:var(--text-primary,#e3e5e8)">Memo' + ((c.memos || 0) ? (' (' + c.memos + ')') : '') + '</button></div>' +
        '<div class="pdb-view" style="flex:1 1 auto;min-height:0;overflow:auto"></div>';
      if (typeof _mountTable === "function") _mountTable(ctx, shell); else ctx.box.innerHTML = shell;
      var view = ctx.box.querySelector(".pdb-view");
      var selectedNode = null, generation = 0;
      function current() { return ctx.box.querySelector(".pdb-view") === view; }
      function setNav(v) {
        generation++;
        [].forEach.call(ctx.box.querySelectorAll(".pdb-nav-b"), function (b) {
          var on = b.getAttribute("data-v") === v;
          b.style.background = on ? "var(--accent,#5865f2)" : "var(--bg-elevated,#2b2d31)";
          b.style.color = on ? "#fff" : "var(--text-primary,#e3e5e8)";
        });
      }
      function showStructure() {
        if (!current()) return;
        setNav("structure"); view.innerHTML = "";
        // Type summary chips
        var types = document.createElement("div");
        types.style.cssText = "display:flex;flex-wrap:wrap;gap:5px;padding:10px 12px;border-bottom:1px solid var(--border,#3f4147)";
        types.innerHTML = (j.types || []).map(function (t) {
          return '<span style="font-size:11px;border:1px solid var(--border,#3f4147);border-radius:5px;padding:2px 8px">' +
            '<b>' + esc(t.name) + '</b> <span style="color:var(--text-muted,#949ba4)">' + t.count + '</span></span>';
        }).join("") || '<span class="ws-hint">no types</span>';
        view.appendChild(types);
        // Hierarchy tree (roots, lazy-expand)
        var tree = document.createElement("div");
        tree.style.cssText = "padding:6px 4px";
        (j.roots || []).forEach(function (n) { tree.appendChild(_pdbNodeRow(ctx, fileUrl, n, 0, onSelect, function () { return current() && view.contains(tree); })); });
        if (!(j.roots || []).length) tree.innerHTML = '<div class="ws-hint" style="padding:10px">no hierarchy nodes</div>';
        view.appendChild(tree);
      }
      function onSelect(n) {
        selectedNode = n; setNav("data"); showData();
      }
      function showData() {
        if (!current()) return;
        setNav("data"); view.innerHTML = "";
        if (!selectedNode) { view.innerHTML = '<div class="ws-hint" style="padding:12px">Click a node in Structure to see its content, metadata, and edges.</div>'; return; }
        view.innerHTML = '<div class="ws-hint" style="padding:12px">loading node…</div>';
        const version = generation, nodeId = selectedNode.id;
        Promise.resolve().then(() => readNode(ctx, fileUrl, nodeId))
          .then(function (nj) {
            if (!current() || generation !== version) return;
            if (!nj || !nj.ok) { view.innerHTML = '<div class="ws-hint" style="padding:12px;color:var(--color-danger,#ed4245)">' + esc((nj && nj.error) || "node read failed") + '</div>'; return; }
            var n = nj.node, meta = n.metadata || {};
            function kv(k, v) { return '<div style="display:flex;gap:8px;padding:3px 0"><span style="flex:0 0 32%;color:var(--text-muted,#949ba4)">' + esc(k) + '</span><span style="flex:1;min-width:0;word-break:break-word;color:var(--text-primary,#e3e5e8)">' + v + '</span></div>'; }
            var edgesHtml = "";
            var eo = (n.edges && n.edges.out) || [], ei = (n.edges && n.edges.in) || [];
            if (eo.length || ei.length) {
              edgesHtml = '<div style="margin-top:10px;font-size:11px;color:var(--text-muted,#949ba4)">Edges</div>' +
                eo.map(function (e) { return '<div style="font-size:12px">→ <span style="color:var(--accent,#7aa2f7)">' + esc(e.type) + '</span> ' + esc(e.targetKey || ("#" + e.target)) + '</div>'; }).join("") +
                ei.map(function (e) { return '<div style="font-size:12px">← <span style="color:var(--accent,#7aa2f7)">' + esc(e.type) + '</span> ' + esc(e.sourceKey || ("#" + e.source)) + '</div>'; }).join("");
            }
            var metaHtml = Object.keys(meta).length
              ? ('<div style="margin-top:10px;font-size:11px;color:var(--text-muted,#949ba4)">Metadata</div><pre style="font-size:11px;white-space:pre-wrap;word-break:break-word;background:var(--bg-elevated,#2b2d31);padding:8px;border-radius:6px;margin:4px 0 0">' + esc(JSON.stringify(meta, null, 2)) + '</pre>')
              : "";
            view.innerHTML = '<div style="padding:12px;font-size:13px">' +
              '<div style="font-weight:600;margin-bottom:6px">' + esc(n.key || ("#" + n.id)) + '</div>' +
              kv("type", esc(n.type) + ' <span style="color:var(--text-muted,#949ba4)">(' + esc(n.kind) + ')</span>') +
              kv("status", '<span style="color:' + _pdbStatusColor(n.status) + '">' + esc(n.status || "?") + '</span>') +
              (n.description ? kv("description", esc(n.description)) : "") +
              (n.content ? ('<div style="margin-top:10px;font-size:11px;color:var(--text-muted,#949ba4)">Content</div><pre style="font-size:12px;white-space:pre-wrap;word-break:break-word;background:var(--bg-elevated,#2b2d31);padding:8px;border-radius:6px;margin:4px 0 0;max-height:40vh;overflow:auto">' + esc(n.content) + '</pre>') : "") +
              metaHtml + edgesHtml + '</div>';
          }).catch(function (e) { if (!current() || generation !== version) return; view.innerHTML = '<div class="ws-hint" style="padding:12px;color:var(--color-danger,#ed4245)">node error: ' + esc(e && e.message) + '</div>'; });
      }
      function showMemo() {
        if (!current()) return;
        setNav("memo"); view.innerHTML = "";
        var memos = j.memos || [];
        if (!memos.length) { view.innerHTML = '<div class="ws-hint" style="padding:12px">No memos in this folder. Add them from the right-sidebar <b>Memo</b> tab (highlight text or point at an element in a preview).</div>'; return; }
        view.innerHTML = '<div style="padding:10px">' + memos.map(function (m) {
          var badge = m.kind === "element" ? "🎯" : "✎";
          var target = m.kind === "element" ? esc(m.selector || "(element)") : ('“' + esc((m.quote || "").slice(0, 80)) + '”');
          return '<div style="border:1px solid var(--border,#3f4147);border-radius:6px;padding:8px;margin-bottom:6px">' +
            '<div style="font-size:13px;white-space:pre-wrap;word-break:break-word">' + esc(m.comment || "") + '</div>' +
            '<div style="font-size:11px;color:var(--accent,#7aa2f7);margin-top:4px;word-break:break-all">' + badge + ' ' + target + '</div>' +
            '<div style="font-size:10px;color:var(--text-dim,#6b7280);margin-top:3px">' + esc(m.file || "") + (m.author ? (' · ' + esc(m.author)) : '') + (m.createdAt ? (' · ' + esc(m.createdAt)) : '') + '</div></div>';
        }).join("") + '</div>';
      }
      [].forEach.call(ctx.box.querySelectorAll(".pdb-nav-b"), function (b) {
        b.onclick = function () { var v = b.getAttribute("data-v"); if (v === "structure") showStructure(); else if (v === "data") showData(); else showMemo(); };
      });
      var tv = ctx.box.querySelector(".pdb-tabsview");
      if (tv) tv.onclick = function (e) { e.preventDefault(); if (!current()) return; _pdbTablesFallback(ctx, ""); };
      showStructure();
    }

    return {_pdbRenderStructural: _pdbRenderStructural};
  }
  // ===== register the real render fns (self-register via the renderUrl seam) =====
  var renderPylonTables = _createPylonDbTableRenderer({esc: esc, _tableHtml: _tableHtml,
    _mountTable: _mountTable, _wireTable: _wireTable});
  var {_pdbRenderStructural} = _createPylonDbStructureRenderer({esc: esc, _mountTable: _mountTable,
    readChildren: function (ctx, fileUrl, id) {
      return fetch(ctx.api("/v1/ws/pylondb/children") + "?url=" + encodeURIComponent(fileUrl) + "&id=" + id,
        {credentials: "same-origin"}).then(function (response) { return response.json(); });
    },
    readNode: function (ctx, fileUrl, id) {
      return fetch(ctx.api("/v1/ws/pylondb/node") + "?url=" + encodeURIComponent(fileUrl) + "&id=" + id,
        {credentials: "same-origin"}).then(function (response) { return response.json(); });
    },
    _pdbTablesFallback: _pdbTablesFallback
  });

  // ---------- SQLite database → schema + first-N rows per table ----------
  RWP.register({
    id: "sqlite", label: "SQLite", archive: true,
    match: { ext: ["sqlite", "sqlite3", "db", "db3"] },
    sniffBytes: function (b64) { return String(b64 || "").slice(0, 8) === "U1FMaXRl"; }
  }, function (ctx) {
    ctx.box.innerHTML = '<div class="ws-hint" style="padding:10px">Reading database…</div>';
    fetch(ctx.api("/v1/vfs/read_columnar"), { method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url: ctx.sshUrl(ctx.path) }) })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (!j || !j.ok) { ctx.box.innerHTML = '<div class="ws-hint" style="padding:10px;color:var(--color-danger,#ed4245)">' + esc((j && j.error) || "could not read database") + '</div>'; return; }
        var tabs = j.tables || [];
        if (!tabs.length) { ctx.box.innerHTML = '<div class="ws-hint" style="padding:10px">No tables in this database.</div>'; return; }
        var html = ['<div style="padding:8px 0;max-height:100%;overflow:auto">'];
        tabs.forEach(function (t) {
          var cap = t.name + "  ·  " + (t.total == null ? t.rows.length : t.total) + " row" + ((t.total === 1) ? "" : "s") +
            (t.total != null && t.rows.length < t.total ? (" (showing " + t.rows.length + ")") : "");
          html.push('<div style="margin:0 0 14px">' + _tableHtml(t.columns, t.rows, cap, { pin: false }) + '</div>');
        });
        html.push('</div>'); ctx.box.innerHTML = html.join("");
      })
      .catch(function (e) { ctx.box.innerHTML = '<div class="ws-hint" style="padding:10px;color:var(--color-danger,#ed4245)">database read error: ' + esc(e.message) + '</div>'; });
  });

  // ---------- PylonDB (.pylondb) → knowledge-DB overview + tables --------
  RWP.register({
    id: "pylondb", label: "PylonDB", archive: true,
    match: function (n) { return /\.pylondb$/i.test(String(n || "")); },
    sniffBytes: function (b64, n) { return /\.pylondb$/i.test(String(n || "")) && String(b64 || "").slice(0, 8) === "U1FMaXRl"; }
  }, function (ctx) {
    // STRUCTURAL view: PylonDB is a typed GRAPH (types + a node TREE + edges),
    // not flat tables. Show Structure (type summary + lazy hierarchy tree),
    // Data (a node's content/metadata/edges on click), and Memo (type=memo
    // annotations). A secondary "SQLite tables" toggle keeps the raw table dump
    // for debugging.
    var fileUrl = ctx.sshUrl(ctx.path);
    ctx.box.innerHTML = '<div class="ws-hint" style="padding:10px">Reading PylonDB structure…</div>';
    fetch(ctx.api("/v1/ws/pylondb/structure") + "?url=" + encodeURIComponent(fileUrl), { credentials: "same-origin" })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (!j || !j.ok) {
          // Backend structural read unavailable → fall back to the raw tables.
          return _pdbTablesFallback(ctx, (j && j.error) || "");
        }
        _pdbRenderStructural(ctx, fileUrl, j);
      })
      .catch(function (e) { _pdbTablesFallback(ctx, e && e.message); });
  });

  // ---- Raw SQLite-tables fallback (the former default) ------------------
  function _pdbTablesFallback(ctx, errNote) {
    ctx.box.innerHTML = '<div class="ws-hint" style="padding:10px">Reading tables…' + (errNote ? (' <span style="color:var(--text-muted,#949ba4)">(' + esc(errNote) + ')</span>') : '') + '</div>';
    var loading = ctx.box.firstChild;
    function current() { return ctx.box.firstChild === loading; }
    fetch(ctx.api("/v1/vfs/read_columnar"), { method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url: ctx.sshUrl(ctx.path) }) })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (!current()) return;
        if (!j || !j.ok) { ctx.box.innerHTML = '<div class="ws-hint" style="padding:10px;color:var(--color-danger,#ed4245)">' + esc((j && j.error) || "could not read PylonDB") + '</div>'; return; }
        renderPylonTables(ctx, j);
      })
      .catch(function (e) { if (!current()) return; ctx.box.innerHTML = '<div class="ws-hint" style="padding:10px;color:var(--color-danger,#ed4245)">PylonDB read error: ' + esc(e.message) + '</div>'; });
  }

  // (CellTrace GPB .gpb/.gpb.gz: previewed by analytics/pm_event itself — its
  //  declared preview surface streams the decode progress and hands over to the
  //  DuckDB viewer; see the app-declared previews in src/15_preview2c_dispatch.js.)

  // ---------- Parquet (.parquet/.pq) → schema + first-N rows -------------
  RWP.register({
    id: "parquet", label: "Parquet", archive: true,
    match: { ext: ["parquet", "pq"] },
    sniffBytes: function (b64) { return String(b64 || "").slice(0, 5) === "UEFSM"; }
  }, function (ctx) {
    ctx.box.innerHTML = '<div class="ws-hint" style="padding:10px">Reading Parquet…</div>';
    fetch(ctx.api("/v1/vfs/read_columnar"), { method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url: ctx.sshUrl(ctx.path) }) })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (!j || !j.ok) { ctx.box.innerHTML = '<div class="ws-hint" style="padding:10px;color:var(--color-danger,#ed4245)">' + esc((j && j.error) || "could not read Parquet") + '</div>'; return; }
        var tabs = j.tables || [];
        if (!tabs.length || !(tabs[0].columns || []).length) { ctx.box.innerHTML = '<div class="ws-hint" style="padding:10px">Empty Parquet file.</div>'; return; }
        var html = ['<div style="padding:8px 0;max-height:100%;overflow:auto">'];
        tabs.forEach(function (t) {
          var cap = (t.name || ctx.name || "Parquet") + "  ·  " + (t.total == null ? t.rows.length : t.total) + " row" + ((t.total === 1) ? "" : "s") +
            " × " + (t.columns || []).length + " col" + ((t.columns || []).length === 1 ? "" : "s") +
            (t.total != null && t.rows.length < t.total ? (" (showing " + t.rows.length + ")") : "");
          html.push('<div style="margin:0 0 14px">' + _tableHtml(t.columns, t.rows, cap, { pin: false }) + '</div>');
        });
        html.push('</div>'); ctx.box.innerHTML = html.join("");
      })
      .catch(function (e) { ctx.box.innerHTML = '<div class="ws-hint" style="padding:10px;color:var(--color-danger,#ed4245)">Parquet read error: ' + esc(e.message) + '</div>'; });
  });
})();
