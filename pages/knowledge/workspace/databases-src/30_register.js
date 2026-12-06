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
