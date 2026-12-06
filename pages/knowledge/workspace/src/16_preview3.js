  // ===== ADDITIONAL PREVIEWER PLUGINS (registered via the public API) ========
  // These are built on top of the previewer registry WITHOUT editing the core
  // plugin array — exactly the "add a previewer = one register() call" path the
  // framework exists for. Each renders CLIENT-SIDE from ctx.src (text). A few
  // use ctx.sniff-style content detection (via the manifest `sniff`) so they win
  // over the plain filename default. Diagram formats (mermaid/graphviz) are added
  // to the DiagramRegistry so they ALSO light up fenced code blocks in markdown.
  //
  // Everything here runs in the shared IIFE scope, so it reuses esc/_fmtBytes/
  // loadMarked/etc. Registration goes through window.RemoteWsPreviewers (defined
  // in 15_preview2); if that isn't present yet we no-op safely.
  // One shared helper instance keeps library loads and table behavior consistent.
  function _createExtraPreviewerTools(RWP) {
    // --- shared tiny helpers ------------------------------------------------
    function _pre(ctx, html, pad) {
      var inner = '<div style="flex:1 1 auto;min-height:0;padding:' + (pad == null ? 12 : pad) + 'px;overflow:auto;' +
        'color:var(--text-primary,#e3e5e8);font:12px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace">' + html + '</div>';
      if (typeof _mountTable === "function") { _mountTable(ctx, inner); } else { ctx.box.innerHTML = inner; }
    }
    function _rawFallback(ctx) {
      ctx.box.innerHTML = "";
      var p = document.createElement("pre");
      p.style.cssText = "white-space:pre-wrap;padding:12px;font:12px/1.5 ui-monospace,monospace;color:var(--text-primary,#e3e5e8)";
      p.textContent = ctx.src || "";
      ctx.box.appendChild(p);
    }
    // Lazy-load an external script once (for libs like mermaid/viz). Returns a
    // Promise that resolves when window[globalName] exists (or the script loads).
    function _loadLib(url, globalName) {
      return window.AppUIScriptLoader.load(url, globalName);
    }
    // Fast HTML escaper for the HOT table-cell path (#36): delegate to the
    // shared AppUIPreviewTable component (promoted from here — IMPROVEMENTS_NEXT
    // #4) so the table logic lives in ONE reusable place every previewer (eager
    // here + the lazy databases.js bundle) shares. A tiny local fallback keeps
    // this working if the foundation component somehow isn't present.
    var _PT = (typeof window !== "undefined" && window.AppUIPreviewTable) || null;
    function _escF(s) {
      if (_PT) return _PT.escCell(s);
      return String(s == null ? "" : s).replace(/[&<>"']/g, function (ch) {
        return ch === "&" ? "&amp;" : ch === "<" ? "&lt;" : ch === ">" ? "&gt;" : ch === '"' ? "&quot;" : "&#39;";
      });
    }
    var _TABLE_ROW_CAP = (_PT && _PT.ROW_CAP) || 2000;    // initial windowed render; rest behind "show all"
    // Build one <tr> string for a row (zebra bg by absolute index).
    function _rowHtml(r, i) {
      if (_PT) return _PT.rowHtml(r, i);
      var bg = (i % 2) ? "color-mix(in srgb, var(--text-primary,#e3e5e8) 6%, var(--bg-primary,#1e1f22))" : "var(--bg-primary,#1e1f22)";
      var tds = "";
      for (var c = 0; c < r.length; c++) {
        tds += '<td style="padding:4px 10px;border-bottom:1px solid var(--border,#3f4147);color:var(--text-primary,#e3e5e8);' +
          'white-space:nowrap;vertical-align:top">' + _escF(r[c]) + '</td>';
      }
      return '<tr style="background:' + bg + '">' + tds + '</tr>';
    }
    // A generic sortable table from rows (array of arrays) + header (array).
    // VIRTUALIZED: only the first _TABLE_ROW_CAP rows are rendered up front; a
    // "show all" control appends the rest (incremental — no full pane rebuild).
    // SORTABLE: clicking a header re-renders ONLY the <tbody> (not the pane).
    function _tableHtml(header, rows, caption, opts) {
      if (_PT) return _PT.tableHtml(header, rows, caption, opts);
      var pin = !(opts && opts.pin === false);   // single table pins to viewport; stacked tables don't
      var th = (header || []).map(function (h, ci) {
        return '<th data-col="' + ci + '" style="position:sticky;top:0;cursor:pointer;background:var(--bg-elevated,#2b2d31);text-align:left;padding:6px 10px;' +
          'border-bottom:1px solid var(--border,#3f4147);color:var(--text-primary,#e3e5e8);font-weight:600;white-space:nowrap" title="click to sort">' + _escF(h) + '</th>';
      }).join("");
      rows = rows || [];
      var shown = Math.min(rows.length, _TABLE_ROW_CAP);
      var body = "";
      for (var i = 0; i < shown; i++) body += _rowHtml(rows[i], i);
      var more = rows.length - shown;
      var moreBtn = more > 0
        ? '<div class="ws-table-more" style="padding:8px 10px;text-align:center;background:var(--bg-primary,#1e1f22)">' +
          '<button type="button" class="ws-table-showall" style="font:12px ui-monospace,monospace;padding:4px 12px;cursor:pointer;' +
          'background:var(--bg-elevated,#2b2d31);color:var(--text-primary,#e3e5e8);border:1px solid var(--border,#3f4147);border-radius:4px">' +
          'Show all ' + rows.length + ' rows (' + more + ' more)</button></div>'
        : "";
      // PIN mode (single table): a flex-column capped at the pane height so the
      // scroll region fills it and BOTH scrollbars pin to the pane edges (a wide
      // table's h-bar stays at the viewport bottom). SHORT table → shrinks, no bar.
      // NON-PIN (stacked multi-table): natural height; the OUTER container scrolls.
      if (pin) {
        return '<div class="ws-table-wrap" style="flex:1 1 auto;min-height:0;display:flex;flex-direction:column;background:var(--bg-primary,#1e1f22)">' +
          (caption ? ('<div style="flex:0 0 auto;padding:6px 10px;font-size:11px;color:var(--text-muted,#949ba4)">' + _escF(caption) + '</div>') : "") +
          '<div class="ws-table-scroll" style="flex:1 1 auto;min-height:0;overflow:auto">' +
          '<table style="border-collapse:collapse;width:100%;font:12px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace">' +
          '<thead><tr>' + th + '</tr></thead><tbody class="ws-table-body">' + body + '</tbody></table></div>' + moreBtn + '</div>';
      }
      return '<div class="ws-table-wrap" style="background:var(--bg-primary,#1e1f22)">' +
        (caption ? ('<div style="padding:6px 10px;font-size:11px;color:var(--text-muted,#949ba4)">' + _escF(caption) + '</div>') : "") +
        '<div class="ws-table-scroll" style="overflow-x:auto">' +
        '<table style="border-collapse:collapse;width:100%;font:12px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace">' +
        '<thead><tr>' + th + '</tr></thead><tbody class="ws-table-body">' + body + '</tbody></table></div>' + moreBtn + '</div>';
    }
    // Mount a PINNED single table so its horizontal scrollbar stays at the pane
    // (viewport) bottom, not the content bottom. The preview box becomes a flex
    // column with overflow:hidden; the pinned wrap (flex:1;min-height:0) fills it
    // and scrolls INTERNALLY, so both scrollbars sit at the box edges and only
    // show when the table actually overflows. #ws-prevbox is rebuilt per-open so
    // styling it here never leaks to other previewers.
    function _mountTable(ctx, html) {
      if (_PT) return _PT.mountTable(ctx, html);
      try {
        var b = ctx.box;
        if (b && b.style) { b.style.display = "flex"; b.style.flexDirection = "column"; b.style.overflow = "hidden"; }
      } catch (e) {}
      ctx.box.innerHTML = html;
    }
    // Wire the virtualized/sortable behaviours onto a just-rendered table. Keeps
    // the full `rows` in a closure so show-all + sort re-render the <tbody> ONLY
    // (incremental — never rebuilds the whole preview pane). #34/#35.
    function _wireTable(box, header, rows) {
      if (_PT) return _PT.wireTable(box, header, rows);
      try {
        var tbody = box.querySelector(".ws-table-body");
        var scroll = box.querySelector(".ws-table-scroll");
        if (!tbody) return;
        var sortCol = -1, sortDir = 1, capped = true;
        function paint() {
          var data = rows;
          if (sortCol >= 0) {
            data = rows.slice().sort(function (a, b) {
              var x = a[sortCol], y = b[sortCol];
              var nx = parseFloat(x), ny = parseFloat(y);
              var bothNum = !isNaN(nx) && !isNaN(ny) && String(x).trim() !== "" && String(y).trim() !== "";
              if (bothNum) return (nx - ny) * sortDir;
              return String(x == null ? "" : x).localeCompare(String(y == null ? "" : y)) * sortDir;
            });
          }
          var lim = capped ? Math.min(data.length, _TABLE_ROW_CAP) : data.length;
          var s = "";
          for (var i = 0; i < lim; i++) s += _rowHtml(data[i], i);
          tbody.innerHTML = s;
          var mb = box.querySelector(".ws-table-more");
          if (mb) mb.style.display = (capped && data.length > _TABLE_ROW_CAP) ? "" : "none";
        }
        box.addEventListener("click", function (e) {
          var t = e.target;
          if (t && t.classList && t.classList.contains("ws-table-showall")) { capped = false; paint(); return; }
          var thEl = t; while (thEl && thEl.tagName !== "TH" && thEl !== box) thEl = thEl.parentNode;
          if (thEl && thEl.tagName === "TH" && thEl.hasAttribute("data-col")) {
            var c = parseInt(thEl.getAttribute("data-col"), 10);
            if (c === sortCol) sortDir = -sortDir; else { sortCol = c; sortDir = 1; }
            paint();
          }
        });
      } catch (e) { /* non-fatal: static table still shows */ }
    }
    return { RWP, _pre, _rawFallback, _loadLib, _tableHtml, _mountTable, _wireTable };
  }

  (function () {
    var registry = (typeof window !== "undefined") && window.RemoteWsPreviewers;
    if (!registry || typeof registry.register !== "function") return;
    // Export previewFile as a window global (RemoteWs* convention) so a LAZY
    // previewer bundle (databases.js, #1) can open a sibling file (a GPB event's
    // parquet twin) without the shared-IIFE closure. Hoisted → safe here.
    try { if (typeof previewFile === "function") window.RemoteWsPreviewFile = previewFile; } catch (e) {}
    var tools = _createExtraPreviewerTools(registry);
    _registerWorkspaceTextPreviewers(tools);
    _registerWorkspaceDatabasePreviewers(tools);
    _registerWorkspaceDocumentPreviewers(tools);
    _registerWorkspaceExplainerPreviewer(tools);
    _registerWorkspaceDiagramPreviewers(tools);
  })();
