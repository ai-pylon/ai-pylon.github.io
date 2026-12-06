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
