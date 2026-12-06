  // ---------- METADATA TABLE (folder-grouped) for archives AND folders -------
  // A sortable table of files GROUPED BY FOLDER so the directory structure is
  // preserved: each folder is a header row (indented by depth) carrying its own
  // file-count + size subtotals, followed by that folder's files (leaf name,
  // indented deeper). A summary header totals the whole set. Used for BOTH a zip
  // archive's members (comp_size/method/crc present → "expands to") and a real
  // folder's recursive file walk (sizes on disk → "total size"). Columns the
  // source didn't provide are auto-hidden. Click a column header to sort.
  // entries: [{name:<relpath>, size, dir, modified?, comp_size?, method?, crc?}]
  // opts: { kind:"archive"|"folder", icon:"🗜"|"📁", truncated:bool }
  // Map a filename to a short, human-friendly TYPE label by extension (for the
  // table's Type column). Falls back to the UPPERCASE extension, or "—" for an
  // extension-less file. Pure client-side (no backend field needed).
  var _EXT_TYPE = {
    txt: "Text", md: "Markdown", markdown: "Markdown", rst: "reST", log: "Log",
    json: "JSON", jsonc: "JSON", json5: "JSON", yaml: "YAML", yml: "YAML",
    xml: "XML", html: "HTML", htm: "HTML", csv: "CSV", tsv: "TSV",
    toml: "TOML", ini: "INI", cfg: "Config", conf: "Config", properties: "Properties",
    js: "JavaScript", ts: "TypeScript", jsx: "JSX", tsx: "TSX",
    py: "Python", java: "Java", c: "C", h: "C header", cpp: "C++", cc: "C++",
    cs: "C#", go: "Go", rs: "Rust", rb: "Ruby", php: "PHP", sh: "Shell",
    bat: "Batch", ps1: "PowerShell", sql: "SQL", gradle: "Gradle", kt: "Kotlin",
    png: "PNG image", jpg: "JPEG image", jpeg: "JPEG image", gif: "GIF image",
    webp: "WebP image", svg: "SVG image", bmp: "Bitmap", ico: "Icon",
    pdf: "PDF", doc: "Word", docx: "Word", xls: "Excel", xlsx: "Excel",
    ppt: "PowerPoint", pptx: "PowerPoint",
    zip: "ZIP archive", whl: "Python wheel", jar: "Java archive", war: "Java WAR",
    ear: "Java EAR", apk: "Android package", vsix: "VS extension",
    nupkg: "NuGet package", tar: "Tarball", gz: "Gzip", "7z": "7-Zip", rar: "RAR",
    puml: "PlantUML", plantuml: "PlantUML", wsd: "PlantUML", iuml: "PlantUML",
    mmd: "Mermaid", wiki: "Wiki", epub: "EPUB", odt: "OpenDocument",
    ods: "OpenDocument", odp: "OpenDocument"
  };
  function _extType(name) {
    var n = String(name || "");
    var dot = n.lastIndexOf(".");
    if (dot < 0 || dot === n.length - 1) return "—";
    var ext = n.slice(dot + 1).toLowerCase();
    return _EXT_TYPE[ext] || (ext.length <= 5 ? ext.toUpperCase() : "File");
  }
  function _fmtRatio(comp, uncomp) {
    if (!uncomp || comp == null) return "";
    var saved = 1 - (comp / uncomp);
    if (!isFinite(saved)) return "";
    return (saved <= 0 ? "0%" : Math.round(saved * 100) + "%");
  }
  // SINGLE-LEVEL folder table: shows ONE directory level at a time. Subfolders
  // are collapsed rows with a ▸ twisty; clicking it lazily loads that folder's
  // immediate children (opts.onExpand(rel) → Promise<entries>) and inserts them
  // INLINE at depth+1 — nothing below is fetched until you expand it. Clicking a
  // folder NAME drills (opts.onDrill(rel)); clicking a FILE opens (opts.onOpen).
  // Columns: [twisty+icon] Name · Size · Type · Modified. Sortable; folders sort
  // before files. Shares the export toolbar + summary styling with the grouped
  // table (archives) but is a distinct, non-recursive render.
  function _renderLevelTable(box, rootEntries, title, opts) {
    return _renderFolderLevel({ box, rootEntries, title, opts, sshUrl, api, esc, _zipIcon, _extType, _fmtBytes, _exportToolbarHtml, _wireExport });
  }

  function _renderEntryTable(box, entries, title, opts) {
    opts = opts || {};
    var kind = opts.kind || "archive";
    var icon = opts.icon || (kind === "folder" ? "📁" : "🗜");
    var truncated = !!opts.truncated;
    // SINGLE-LEVEL mode (folders): show only the immediate children; subfolders
    // are collapsed rows with a twisty that lazily loads ONE more level on click
    // (opts.onExpand(rel) → Promise<entries>). No up-front recursion.
    if (opts.level) { return _renderLevelTable(box, entries, title, opts); }
    var { entries, hasComp, hasMethod, hasMod, hasCrc, totUncomp, totComp, maxSize, groups, folderKeys, _exportRows } = _buildEntryTableModel(entries, _extType);

    var sortKey = "size", sortDir = -1;
    function _cmp(a, b) {
      var av, bv;
      if (sortKey.indexOf("x:") === 0) {
        var xc = null;
        for (var ci = 0; ci < cols.length; ci++) if (cols[ci].k === sortKey) { xc = cols[ci]; break; }
        if (xc && xc._value) {
          try { av = String(xc._value(a) == null ? "" : xc._value(a)); } catch (e) { av = ""; }
          try { bv = String(xc._value(b) == null ? "" : xc._value(b)); } catch (e) { bv = ""; }
          return sortDir * av.localeCompare(bv);
        }
        return 0;
      }
      if (sortKey === "name") { av = String(a._leaf || ""); bv = String(b._leaf || ""); return sortDir * av.localeCompare(bv); }
      if (sortKey === "type") { av = _extType(a._leaf || a.name); bv = _extType(b._leaf || b.name); return sortDir * av.localeCompare(bv); }
      if (sortKey === "method" || sortKey === "modified" || sortKey === "crc") {
        av = String(a[sortKey] || ""); bv = String(b[sortKey] || ""); return sortDir * av.localeCompare(bv);
      }
      if (sortKey === "ratio") {
        av = (a.size ? 1 - ((a.comp_size || 0) / a.size) : 0);
        bv = (b.size ? 1 - ((b.comp_size || 0) / b.size) : 0);
        return sortDir * ((av - bv) || 0);
      }
      return sortDir * (((a[sortKey] || 0) - (b[sortKey] || 0)) || 0);
    }

    var cols = [{ k: "name", label: "Name", align: "left" },
                { k: "size", label: "Size", align: "right", hint: (kind === "folder" ? "file size on disk" : "uncompressed (expansion) size") }];
    cols.push({ k: "type", label: "Type", align: "left", hint: "file type (by extension)" });
    if (hasComp) cols.push({ k: "comp_size", label: "Compressed", align: "right" });
    if (hasComp) cols.push({ k: "ratio", label: "Saved", align: "right", hint: "space saved by compression" });
    if (hasMethod) cols.push({ k: "method", label: "Method", align: "left" });
    if (hasMod) cols.push({ k: "modified", label: "Modified", align: "left" });
    if (hasCrc) cols.push({ k: "crc", label: "CRC-32", align: "left" });
    // DATA-DRIVEN extra columns (#29): a domain plugin can contribute columns for
    // this table family via window.RemoteWsColumns.register({id,label,scope},valueFn).
    // They render AFTER the built-ins; their cell = c.value(entry). Sort on a
    // custom column falls back to string compare of the derived value.
    var _extraCols = [];
    try {
      if (window.RemoteWsColumns && typeof window.RemoteWsColumns.forScope === "function") {
        _extraCols = window.RemoteWsColumns.forScope(kind) || [];
      }
    } catch (e) { _extraCols = []; }
    _extraCols.forEach(function (xc) {
      cols.push({ k: "x:" + xc.id, label: xc.label, align: xc.align || "left", _value: xc.value, hint: xc.hint || xc.label });
    });
    var ncols = cols.length;

    function _indent(depth) { return depth > 0 ? ('padding-left:' + (10 + depth * 16) + 'px;') : 'padding-left:10px;'; }

    function _paint() {
      var ratioTot = _fmtRatio(totComp, totUncomp);
      var sizeLabel = (kind === "folder")
        ? '<span title="total size on disk (sum of file sizes under this folder)">∑ total <b>' + esc(_fmtBytes(totUncomp)) + '</b></span>'
        : '<span title="estimated expansion size (sum of uncompressed member sizes)">⤢ expands to <b>' + esc(_fmtBytes(totUncomp)) + '</b></span>';
      var head =
        '<div style="padding:8px 12px;border-bottom:1px solid var(--border,#3f4147);font-size:12px;color:var(--text-muted,#949ba4);display:flex;gap:14px;flex-wrap:wrap;align-items:center">' +
          '<span>' + icon + ' <b>' + esc(title || (kind === "folder" ? "folder" : "archive")) + '</b></span>' +
          '<span><b>' + entries.length + '</b> file' + (entries.length === 1 ? '' : 's') +
            ' in <b>' + folderKeys.length + '</b> folder' + (folderKeys.length === 1 ? '' : 's') + '</span>' +
          sizeLabel +
          (hasComp ? ('<span>packed <b>' + esc(_fmtBytes(totComp)) + '</b>' + (ratioTot ? (' · saved <b>' + ratioTot + '</b>') : '') + '</span>') : '') +
          (truncated ? ' <span style="color:var(--color-warning,#faa61a)">(listing truncated)</span>' : '') +
          '<span style="flex:1"></span>' +
          _exportToolbarHtml() +
        '</div>';
      var thead = cols.map(function (c) {
        var arrow = (c.k === sortKey) ? (sortDir < 0 ? " ▾" : " ▴") : "";
        return '<th data-k="' + c.k + '" title="' + esc(c.hint || ("sort by " + c.label)) + '" ' +
          'style="position:sticky;top:0;background:var(--bg-elevated,#2b2d31);text-align:' + c.align +
          ';padding:6px 10px;cursor:pointer;white-space:nowrap;border-bottom:1px solid var(--border,#3f4147);' +
          'color:var(--text-primary,#e3e5e8);font-weight:600">' + esc(c.label) + arrow + '</th>';
      }).join("");

      var body = "";
      var _ri = 0;   // running row index for zebra striping across the table
      folderKeys.forEach(function (fk) {
        var g = groups[fk];
        var depth = fk ? fk.split("/").length : 0;
        // Folder header row (spans all cols on the name side; size cols show the
        // folder SUBTOTALS so structure + per-folder expansion size are visible).
        var label = fk ? ("📁 " + fk) : "📁 (root)";
        var fSaved = _fmtRatio(g.comp, g.uncomp);
        var _drillable = (typeof opts.onDrill === "function") && !!fk;   // root isn't a drill target
        var hdrCells = cols.map(function (c) {
          if (c.k === "name") return '<td style="' + _indent(depth) + 'padding-top:6px;padding-bottom:6px;font-weight:600;color:var(--text-primary,#e3e5e8);white-space:nowrap;max-width:420px;overflow:hidden;text-overflow:ellipsis" title="' + esc(fk || "(root)") + (_drillable ? ' — click to open this folder\u2019s summary' : '') + '">' + esc(label) + (_drillable ? ' <span style="opacity:.6">›</span>' : '') + ' <span style="font-weight:400;color:var(--text-muted,#949ba4)">· ' + g.files.length + '</span></td>';
          if (c.k === "size") return '<td style="text-align:right;padding:6px 10px;font-weight:600;color:var(--text-primary,#e3e5e8)">' + esc(_fmtBytes(g.uncomp)) + '</td>';
          if (c.k === "comp_size") return '<td style="text-align:right;padding:6px 10px;font-weight:600;color:var(--text-muted,#949ba4)">' + esc(_fmtBytes(g.comp)) + '</td>';
          if (c.k === "ratio") return '<td style="text-align:right;padding:6px 10px;color:var(--text-muted,#949ba4)">' + esc(fSaved) + '</td>';
          return '<td style="padding:6px 10px"></td>';
        }).join("");
        // Folder header: a distinct elevated band (theme var + explicit fallback
        // so it's never transparent → never reads as black against the pane).
        // Drillable headers carry data-drill=<folderKey> + a pointer cursor.
        body += '<tr' + (_drillable ? ' data-drill="' + esc(fk) + '"' : '') +
          ' style="background:var(--bg-elevated,#2b2d31)' + (_drillable ? ';cursor:pointer' : '') + '">' + hdrCells + '</tr>';
        // File rows (sorted within the folder), leaf name indented one deeper.
        var sorted = g.files.slice().sort(_cmp);
        sorted.forEach(function (e) {
          // Zebra: EXPLICIT backgrounds on BOTH parities (the bug was that rows
          // had NO background and inherited the pane's — which read as black).
          // Use the app's surface vars with a subtle translucent overlay for the
          // alternate band so it works in BOTH light and dark themes.
          var bg = (_ri % 2 === 0)
            ? "var(--bg-primary,#1e1f22)"
            : "color-mix(in srgb, var(--text-primary,#e3e5e8) 6%, var(--bg-primary,#1e1f22))";
          var rowIdx = _allRows.length; _allRows.push(e);   // index → entry (for click-to-open)
          _ri++;
          var cells = cols.map(function (c) {
            var v = "", extra = "";
            if (c.k === "name") { v = '<span style="opacity:.85;margin-right:6px">' + _zipIcon(e._leaf || e.name, false) + '</span><span title="' + esc(e.name) + '">' + esc(e._leaf) + '</span>'; extra = _indent(depth + 1) + 'max-width:420px;overflow:hidden;text-overflow:ellipsis;'; }
            else if (c.k === "size") {
              // Largest-files HIGHLIGHT: a subtle in-cell bar proportional to the
              // file's share of the largest file in the set. Only drawn for files
              // that are a meaningful fraction (≥15%) so small files stay clean;
              // the biggest files get a visibly longer/warmer bar.
              var _pct = (maxSize > 0) ? Math.round(100 * (e.size || 0) / maxSize) : 0;
              var _num = esc(_fmtBytes(e.size || 0));
              if (_pct >= 15) {
                var _warm = _pct >= 66 ? "var(--color-warning,#faa61a)" : "var(--accent,#5865f2)";
                v = '<span style="position:relative;display:inline-block;min-width:64px">' +
                      '<span style="position:absolute;right:0;top:50%;transform:translateY(-50%);height:12px;width:' + _pct + '%;' +
                      'background:' + _warm + ';opacity:.18;border-radius:2px"></span>' +
                      '<span style="position:relative">' + _num + '</span></span>';
              } else { v = _num; }
            }
            else if (c.k === "type") v = esc(_extType(e._leaf || e.name));
            else if (c.k === "comp_size") v = esc(_fmtBytes(e.comp_size || 0));
            else if (c.k === "ratio") v = esc(_fmtRatio(e.comp_size, e.size));
            else if (c.k === "method") v = esc(e.method || "");
            else if (c.k === "modified") v = esc(e.modified || "");
            else if (c.k === "crc") v = '<code style="font-size:11px">' + esc(e.crc || "") + '</code>';
            else if (c._value) { try { v = esc(c._value(e) == null ? "" : c._value(e)); } catch (ex) { v = ""; } }
            return '<td style="text-align:' + c.align + ';padding:4px 10px;white-space:nowrap;' + extra +
              'color:var(--text-primary,#e3e5e8);border-bottom:1px solid var(--border,#3f4147)">' + v + '</td>';
          }).join("");
          // Clickable only when an onOpen handler is supplied (archive member /
          // folder file). The data-row index maps back to the entry on click.
          var clickable = (typeof opts.onOpen === "function");
          body += '<tr data-row="' + rowIdx + '" style="background:' + bg + ';' +
            (clickable ? 'cursor:pointer' : '') + '"' +
            (clickable ? ' title="open ' + esc(e._leaf) + '"' : '') + '>' + cells + '</tr>';
        });
      });

      box.innerHTML = head +
        '<div style="overflow:auto;height:calc(100% - 38px);background:var(--bg-primary,#1e1f22)">' +
          '<table style="border-collapse:collapse;width:100%;background:var(--bg-primary,#1e1f22);font:12px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace">' +
            '<thead><tr>' + thead + '</tr></thead><tbody>' + body + '</tbody></table>' +
        '</div>';
      [].slice.call(box.querySelectorAll("th[data-k]")).forEach(function (th) {
        th.onclick = function () {
          var k = th.getAttribute("data-k");
          if (k === sortKey) sortDir = -sortDir;
          else { sortKey = k; sortDir = (k === "name" || k === "type" || k === "method" || k === "modified" || k === "crc") ? 1 : -1; }
          _paint();
        };
      });
      // Click a file row → open it (opts.onOpen decides HOW: an archive member
      // uses the {archive}!{member} deep-link, a folder file its own path).
      if (typeof opts.onOpen === "function") {
        [].slice.call(box.querySelectorAll("tr[data-row]")).forEach(function (tr) {
          tr.onclick = function () {
            var e = _allRows[parseInt(tr.getAttribute("data-row"), 10)];
            if (e) { try { opts.onOpen(e); } catch (ex) {} }
          };
        });
      }
      // Export buttons.
      _wireExport(box, _exportRows, title, kind);
      // Folder-header DRILL-DOWN: click a folder header → opts.onDrill(folderKey)
      // opens that subfolder's own summary (folder table) or filters (archive).
      if (typeof opts.onDrill === "function") {
        [].slice.call(box.querySelectorAll("tr[data-drill]")).forEach(function (tr) {
          tr.onclick = function () {
            var fk = tr.getAttribute("data-drill");
            if (fk != null) { try { opts.onDrill(fk); } catch (ex) {} }
          };
        });
      }
    }
    var _allRows;
    function _paint2() { _allRows = []; _paint(); }
    _paint2();
  }

  // Thin back-compat wrapper: the zip previewer's archive table. Delegates to
  // _renderEntryTable with archive semantics + (if provided) an open handler for
  // archive members via the {archive}!{member} deep-link.
  function _renderZipTable(box, entries, archiveName, truncated, onOpen) {
    _renderEntryTable(box, entries, archiveName,
      { kind: "archive", icon: "🗜", truncated: truncated, onOpen: onOpen });
  }

