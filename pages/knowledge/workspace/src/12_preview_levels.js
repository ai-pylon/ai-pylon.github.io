  // Lazy single-level folder view: rows, thumbnails, tiles, sorting and expansion.
  function _renderFolderLevel({ box, rootEntries, title, opts, sshUrl, api, esc, _zipIcon, _extType, _fmtBytes, _exportToolbarHtml, _wireExport }) {
    var icon = opts.icon || "📁";
    // The visible row MODEL (ordered, flat, with depth). Each: {name(leaf), rel,
    // size, dir, modified, depth, expanded, loaded, loading}.
    var rows = [];
    function _mk(e, rel, depth) {
      return { name: String(e.name).split("/").pop() || e.name, rel: rel,
               size: e.size || 0, dir: !!e.dir, modified: e.modified || "",
               depth: depth, expanded: false, loaded: false, loading: false };
    }
    function _sortLevel(arr) {
      // Folders first, then by the active sort key.
      return arr.slice().sort(function (a, b) {
        if (a.dir !== b.dir) return a.dir ? -1 : 1;
        var av, bv;
        if (sortKey === "name") { return sortDir * String(a.name).localeCompare(String(b.name)); }
        if (sortKey === "type") { return sortDir * _extType(a.name).localeCompare(_extType(b.name)); }
        if (sortKey === "modified") { return sortDir * String(a.modified).localeCompare(String(b.modified)); }
        av = a.size || 0; bv = b.size || 0; return sortDir * ((av - bv) || 0);
      });
    }
    var sortKey = "size", sortDir = -1;
    // THUMBNAILS: an image file renders a small lazy <img> (served raw via
    // /v1/vfs/raw) in place of the generic type icon; everything else keeps its
    // icon. Bounded by CSS (22x22, object-fit:cover) + loading="lazy" so a big
    // folder stays light. Falls back to the 🖼 glyph if the image fails to load.
    var _THUMB_IMG_RE = /\.(png|jpe?g|gif|webp|bmp|svg|ico)$/i;
    var _baseUrl = opts.baseUrl ? String(opts.baseUrl).replace(/\/+$/, "") : "";
    function _rawUrl(rel) {
      try {
        var abs = _baseUrl + "/" + String(rel || "").replace(/^\/+/, "");
        var u = (typeof sshUrl === "function") ? sshUrl(abs) : abs;
        return api("/v1/vfs/raw?url=" + encodeURIComponent(u));
      } catch (e) { return ""; }
    }
    function _thumbCell(r) {
      if (r.dir) return "📁";
      if (_baseUrl && _THUMB_IMG_RE.test(r.name)) {
        var src = _rawUrl(r.rel);
        if (src) {
          return '<img loading="lazy" src="' + esc(src) + '" alt="" ' +
                 'style="width:22px;height:22px;object-fit:cover;border-radius:3px;vertical-align:middle;background:var(--bg-elevated,#2b2d31)" ' +
                 'onerror="this.replaceWith(document.createTextNode(\'\\uD83D\\uDDBC\'))">';
        }
      }
      return _zipIcon(r.name, false);
    }
    // VIEW MODE: 'list' (the table) or 'tiles' (a thumbnail grid). Persisted
    // per-user so the choice sticks across folders/sessions.
    var _viewMode = "list";
    try { _viewMode = localStorage.getItem("rws_folderview") === "tiles" ? "tiles" : "list"; } catch (e) {}
    // A larger thumbnail/icon for the tile grid (image → <img>, else big glyph).
    function _tileThumb(r) {
      if (r.dir) return '<div style="font-size:46px;line-height:1">📁</div>';
      if (_baseUrl && _THUMB_IMG_RE.test(r.name)) {
        var src = _rawUrl(r.rel);
        if (src) {
          return '<img loading="lazy" src="' + esc(src) + '" alt="" ' +
                 'style="width:100%;height:92px;object-fit:cover;border-radius:4px;background:var(--bg-elevated,#2b2d31)" ' +
                 'onerror="this.replaceWith(document.createTextNode(\'\\uD83D\\uDDBC\'))">';
        }
      }
      return '<div style="font-size:46px;line-height:1">' + _zipIcon(r.name, false) + '</div>';
    }
    // Seed the top level (rel is relative to the table root; top-level rel = leaf).
    (rootEntries || []).forEach(function (e) { rows.push(_mk(e, String(e.name), 0)); });
    rows = _sortLevel(rows);

    var totFiles = rootEntries.filter(function (e) { return !e.dir; }).length;
    var totDirs = rootEntries.filter(function (e) { return e.dir; }).length;
    var totSize = 0; rootEntries.forEach(function (e) { if (!e.dir) totSize += (e.size || 0); });
    var maxSize = 0; rootEntries.forEach(function (e) { if (!e.dir && (e.size || 0) > maxSize) maxSize = e.size || 0; });

    // ---- export (registry-driven): provide this level's rows; the ExportRegistry
    // supplies the formats + serialize. Folders flagged via kind.
    function _expRows(){ return rows.map(function(r){ return { path:r.rel, kind:(r.dir?"dir":"file"), size:r.size, type:(r.dir?"":_extType(r.name)), modified:r.modified }; }); }

    var cols = [{ k:"name", label:"Name", align:"left" },
                { k:"size", label:"Size", align:"right", hint:"file size on disk" },
                { k:"type", label:"Type", align:"left" },
                { k:"modified", label:"Modified", align:"left" }];

    function _paint() {
      var head =
        '<div style="padding:8px 12px;border-bottom:1px solid var(--border,#3f4147);font-size:12px;color:var(--text-muted,#949ba4);display:flex;gap:14px;flex-wrap:wrap;align-items:center">' +
          '<span>' + icon + ' <b>' + esc(title || "folder") + '</b></span>' +
          '<span><b>' + totFiles + '</b> file' + (totFiles===1?'':'s') +
            (totDirs ? (' · <b>' + totDirs + '</b> subfolder' + (totDirs===1?'':'s')) : '') + '</span>' +
          '<span title="size of the files at THIS level (subfolders not counted until expanded)">this level <b>' + esc(_fmtBytes(totSize)) + '</b></span>' +
          '<span style="flex:1"></span>' +
          '<span class="lv-viewtoggle" style="display:inline-flex;border:1px solid var(--border,#3f4147);border-radius:5px;overflow:hidden;margin-right:8px">' +
            '<button class="lv-view" data-v="list" title="List view" style="border:0;padding:3px 9px;cursor:pointer;font-size:12px;background:' + (_viewMode === "list" ? "var(--accent,#5865f2)" : "transparent") + ';color:' + (_viewMode === "list" ? "#fff" : "var(--text-muted,#949ba4)") + '">\u2630 List</button>' +
            '<button class="lv-view" data-v="tiles" title="Thumbnail tiles" style="border:0;padding:3px 9px;cursor:pointer;font-size:12px;background:' + (_viewMode === "tiles" ? "var(--accent,#5865f2)" : "transparent") + ';color:' + (_viewMode === "tiles" ? "#fff" : "var(--text-muted,#949ba4)") + '">\u25A6 Tiles</button>' +
          '</span>' +
          _exportToolbarHtml() +
        '</div>';
      var thead = cols.map(function (c) {
        var arrow = (c.k === sortKey) ? (sortDir < 0 ? " ▾" : " ▴") : "";
        return '<th data-k="' + c.k + '" title="sort by ' + esc(c.label) + '" style="position:sticky;top:0;background:var(--bg-elevated,#2b2d31);text-align:' + c.align + ';padding:6px 10px;cursor:pointer;white-space:nowrap;border-bottom:1px solid var(--border,#3f4147);color:var(--text-primary,#e3e5e8);font-weight:600">' + esc(c.label) + arrow + '</th>';
      }).join("");
      var bodyRows = rows.map(function (r, idx) {
        var bg = (idx % 2 === 0) ? "var(--bg-primary,#1e1f22)" : "color-mix(in srgb, var(--text-primary,#e3e5e8) 6%, var(--bg-primary,#1e1f22))";
        var pad = 10 + r.depth * 16;
        var tw = r.dir ? ('<span class="lv-tw" data-i="' + idx + '" style="display:inline-block;width:14px;cursor:pointer;opacity:.7">' + (r.loading ? "⏳" : (r.expanded ? "▾" : "▸")) + '</span>') : '<span style="display:inline-block;width:14px"></span>';
        var ic = _thumbCell(r);
        var nameCell = '<td style="padding:4px 10px 4px ' + pad + 'px;white-space:nowrap;max-width:460px;overflow:hidden;text-overflow:ellipsis;color:var(--text-primary,#e3e5e8);border-bottom:1px solid var(--border,#3f4147)">' +
          tw + '<span style="opacity:.85;margin:0 6px">' + ic + '</span>' +
          '<span class="lv-name" data-i="' + idx + '" title="' + esc(r.rel) + '" style="cursor:pointer' + (r.dir ? ';font-weight:600' : '') + '">' + esc(r.name) + '</span></td>';
        var sizeCell;
        if (r.dir) { sizeCell = '<td style="text-align:right;padding:4px 10px;color:var(--text-muted,#949ba4);border-bottom:1px solid var(--border,#3f4147)">—</td>'; }
        else {
          var pct = (maxSize > 0) ? Math.round(100 * (r.size||0) / maxSize) : 0;
          var num = esc(_fmtBytes(r.size||0));
          var inner = num;
          if (pct >= 15) {
            var warm = pct >= 66 ? "var(--color-warning,#faa61a)" : "var(--accent,#5865f2)";
            inner = '<span style="position:relative;display:inline-block;min-width:64px"><span style="position:absolute;right:0;top:50%;transform:translateY(-50%);height:12px;width:' + pct + '%;background:' + warm + ';opacity:.18;border-radius:2px"></span><span style="position:relative">' + num + '</span></span>';
          }
          sizeCell = '<td style="text-align:right;padding:4px 10px;white-space:nowrap;color:var(--text-primary,#e3e5e8);border-bottom:1px solid var(--border,#3f4147)">' + inner + '</td>';
        }
        var typeCell = '<td style="padding:4px 10px;white-space:nowrap;color:var(--text-primary,#e3e5e8);border-bottom:1px solid var(--border,#3f4147)">' + esc(r.dir ? "Folder" : _extType(r.name)) + '</td>';
        var modCell = '<td style="padding:4px 10px;white-space:nowrap;color:var(--text-primary,#e3e5e8);border-bottom:1px solid var(--border,#3f4147)">' + esc(r.modified || "") + '</td>';
        return '<tr style="background:' + bg + '">' + nameCell + sizeCell + typeCell + modCell + '</tr>';
      }).join("");
      if (_viewMode === "tiles") {
        // TILE GRID: a thumbnail card per row (image preview or big glyph),
        // responsive auto-fill columns. Click opens a file / drills a folder.
        var tiles = rows.map(function (r, idx) {
          return '<div class="lv-tile" data-i="' + idx + '" title="' + esc(r.rel) + '" ' +
            'style="cursor:pointer;border:1px solid var(--border,#3f4147);border-radius:6px;padding:8px;background:var(--bg-elevated,#2b2d31);display:flex;flex-direction:column;gap:6px;overflow:hidden">' +
            '<div style="display:flex;align-items:center;justify-content:center;height:92px">' + _tileThumb(r) + '</div>' +
            '<div style="font-size:11px;color:var(--text-primary,#e3e5e8);white-space:nowrap;overflow:hidden;text-overflow:ellipsis"' + (r.dir ? ' ' : '') + '>' +
              (r.dir ? '📁 ' : '') + esc(r.name) + '</div>' +
            '<div style="font-size:10px;color:var(--text-muted,#949ba4)">' + (r.dir ? "folder" : esc(_fmtBytes(r.size || 0))) + '</div>' +
          '</div>';
        }).join("");
        box.innerHTML = head +
          '<div style="overflow:auto;height:calc(100% - 38px);background:var(--bg-primary,#1e1f22);padding:12px">' +
            '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:10px">' + tiles + '</div>' +
          '</div>';
      } else {
        box.innerHTML = head +
          '<div style="overflow:auto;height:calc(100% - 38px);background:var(--bg-primary,#1e1f22)">' +
            '<table style="border-collapse:collapse;width:100%;background:var(--bg-primary,#1e1f22);font:12px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace"><thead><tr>' + thead + '</tr></thead><tbody>' + bodyRows + '</tbody></table>' +
          '</div>';
      }
      // view-mode toggle (List / Tiles) — persist + repaint
      [].slice.call(box.querySelectorAll(".lv-view")).forEach(function (b) {
        b.onclick = function () {
          var v = b.getAttribute("data-v");
          if (v === _viewMode) return;
          _viewMode = v;
          try { localStorage.setItem("rws_folderview", v); } catch (e) {}
          _paint();
        };
      });
      // tile click → open file / drill folder (same as a name click)
      [].slice.call(box.querySelectorAll(".lv-tile")).forEach(function (t) {
        t.onclick = function () {
          var r = rows[parseInt(t.getAttribute("data-i"), 10)]; if (!r) return;
          if (r.dir) { if (typeof opts.onDrill === "function") { try { opts.onDrill(r.rel); } catch (e) {} } }
          else { if (typeof opts.onOpen === "function") { try { opts.onOpen({ name: r.rel, _leaf: r.name }); } catch (e) {} } }
        };
      });
      // sort headers
      [].slice.call(box.querySelectorAll("th[data-k]")).forEach(function (th) {
        th.onclick = function () {
          var k = th.getAttribute("data-k");
          if (k === sortKey) sortDir = -sortDir; else { sortKey = k; sortDir = (k==="name"||k==="type"||k==="modified") ? 1 : -1; }
          // Re-sort only within each sibling group (keep the expanded tree shape).
          _resortTree();
          _paint();
        };
      });
      // export (registry-driven)
      _wireExport(box, _expRows, title, "folder");
      // twisty → expand/collapse (lazy load one level)
      [].slice.call(box.querySelectorAll(".lv-tw")).forEach(function (tw) {
        tw.onclick = function (ev) { ev.stopPropagation(); _toggle(parseInt(tw.getAttribute("data-i"),10)); };
      });
      // name click → file opens, folder drills (full-pane scoped summary)
      [].slice.call(box.querySelectorAll(".lv-name")).forEach(function (nm) {
        nm.onclick = function (ev) {
          ev.stopPropagation();
          var r = rows[parseInt(nm.getAttribute("data-i"),10)]; if (!r) return;
          if (r.dir) { if (typeof opts.onDrill === "function") { try { opts.onDrill(r.rel); } catch (e) {} } }
          else { if (typeof opts.onOpen === "function") { try { opts.onOpen({ name: r.rel, _leaf: r.name }); } catch (e) {} } }
        };
      });
    }
    // Re-sort each sibling group in place (so a sort click doesn't flatten the
    // expanded shape). Rebuild `rows` by walking the model as a forest.
    function _resortTree() {
      // Build children map from the current flat rows (by depth adjacency).
      // Simpler: collect top-level + each expanded folder's loaded children from
      // a side map we maintain in _toggle. Here we just re-sort contiguous runs
      // that share depth+parent. For robustness, re-sort the WHOLE list stably by
      // (path-wise) — but keep folders-first per level: sort top level, then for
      // each expanded folder its already-inserted block. Practical approach:
      // re-sort only the top-level block; deeper blocks are re-sorted on their
      // own expand. (Keeps code simple + predictable.)
      var top = rows.filter(function (r){ return r.depth === 0; });
      if (top.length === rows.length) { rows = _sortLevel(top); }
    }
    // Expand/collapse a folder row at index i. Expand lazily fetches one level.
    function _toggle(i) {
      var r = rows[i]; if (!r || !r.dir) return;
      if (r.expanded) {
        // Collapse: remove all deeper rows that belong under r (contiguous block
        // of rows with depth > r.depth immediately after i).
        var j = i + 1; while (j < rows.length && rows[j].depth > r.depth) j++;
        rows.splice(i + 1, j - (i + 1));
        r.expanded = false; _paint(); return;
      }
      if (r.loaded) {
        // already have children cached on the row → re-insert
        var kids = (r._kids || []).map(function (e) { return _mk(e, r.rel + "/" + String(e.name), r.depth + 1); });
        kids = (function(){ // folders-first sort for the child block
          return kids.slice().sort(function(a,b){ if(a.dir!==b.dir) return a.dir?-1:1; return String(a.name).localeCompare(String(b.name)); });
        })();
        rows.splice.apply(rows, [i + 1, 0].concat(kids));
        r.expanded = true; _paint(); return;
      }
      if (typeof opts.onExpand !== "function") return;
      r.loading = true; _paint();
      Promise.resolve(opts.onExpand(r.rel)).then(function (childEntries) {
        r.loading = false; r.loaded = true; r._kids = childEntries || [];
        var kids = r._kids.map(function (e) { return _mk(e, r.rel + "/" + String(e.name), r.depth + 1); });
        kids = kids.slice().sort(function(a,b){ if(a.dir!==b.dir) return a.dir?-1:1; return String(a.name).localeCompare(String(b.name)); });
        // Insert right after row i (which may have shifted if the list changed;
        // find it fresh by identity).
        var at = rows.indexOf(r);
        if (at < 0) { _paint(); return; }
        rows.splice.apply(rows, [at + 1, 0].concat(kids));
        r.expanded = true; _paint();
      }).catch(function () { r.loading = false; _paint(); });
    }
    _paint();
  }

