  // ---------- ZIP archive preview ------------------------------------------
  // Human-readable byte size.
  // Zip-member node-path separator. MUST survive an HTML data-path attribute
  // (the file-explorer serializes node.path there) — a NUL (U+0000) is STRIPPED
  // by the HTML parser, which silently glued "demo.zip"+"d/f.txt" → the broken
  // "demo.zipd/f.txt". A private-use char (U+F8FF) survives the DOM round-trip
  // and can never appear in a real path. All consumers reference this constant.
  var _ZIP_SEP = "\uF8FF";
  function _fmtBytes(b) {
    if (b == null) return "";
    if (b < 1024) return b + " B";
    var u = ["KB", "MB", "GB"], i = -1;
    do { b /= 1024; i++; } while (b >= 1024 && i < u.length - 1);
    return (b >= 10 ? Math.round(b) : Math.round(b * 10) / 10) + " " + u[i];
  }
  // Build a nested folder/file map from the flat ZIP entry list, then render it
  // with the shared AppUITree (lazy children via onExpand). `box` is the preview
  // pane. Clicking a FILE entry does nothing destructive (no extraction yet) —
  // it's a read-only structural view with per-entry size.
  function _renderZipTree(box, entries, archiveName, truncated) {
    // Group into a path tree: dirs[fullpath] = {name, path, children:{}, size, dir}
    var root = { children: {} };
    function _ensure(parts) {
      var node = root, acc = "";
      for (var i = 0; i < parts.length; i++) {
        var seg = parts[i]; if (!seg) continue;
        acc = acc ? (acc + "/" + seg) : seg;
        if (!node.children[seg]) node.children[seg] = { name: seg, path: acc, children: {}, dir: true, size: 0 };
        node = node.children[seg];
      }
      return node;
    }
    var fileCount = 0, totalSize = 0;
    (entries || []).forEach(function (en) {
      // Normalize separators: the ZIP spec uses "/", but some Windows tools
      // (e.g. PowerShell Compress-Archive) write "\" — treat both as path seps.
      var norm = String(en.name).replace(/\\/g, "/");
      var parts = norm.replace(/\/+$/, "").split("/");
      var leaf = parts.pop();
      var parent = _ensure(parts);
      if (!leaf) return;
      var existing = parent.children[leaf];
      if (en.dir) {
        if (!existing) parent.children[leaf] = { name: leaf, path: norm.replace(/\/+$/, ""), children: {}, dir: true, size: 0 };
        else existing.dir = true;
      } else {
        parent.children[leaf] = { name: leaf, path: (parts.length ? parts.join("/") + "/" : "") + leaf, children: {}, dir: false, size: en.size };
        fileCount++; totalSize += (en.size || 0);
      }
    });
    function _iconFor(nm) {
      var e = (String(nm).split(".").pop() || "").toLowerCase();
      if (/^(png|jpe?g|gif|webp|svg|bmp|ico)$/.test(e)) return "🖼";
      if (/^(md|markdown|txt|rst|log)$/.test(e)) return "📝";
      if (/^(json|ya?ml|xml|toml|ini|cfg)$/.test(e)) return "⚙";
      if (/^(js|ts|py|java|c|cpp|cs|go|rs|rb|sh)$/.test(e)) return "📜";
      if (/^(zip|tar|gz|7z|rar)$/.test(e)) return "🗜";
      if (/^(ppt[xmsb]?|doc[xm]?|xls[xmb]?|xlt[xm]|pdf)$/.test(e)) return "📄";
      return "📄";
    }
    // Map our node → AppUITree node. Folders sort first, then alpha.
    function _toTreeNodes(node) {
      var kids = Object.keys(node.children).map(function (k) { return node.children[k]; });
      kids.sort(function (a, b) { return (b.dir - a.dir) || a.name.localeCompare(b.name); });
      return kids.map(function (c) {
        return {
          name: c.name + (c.dir ? "" : "  (" + _fmtBytes(c.size) + ")"),
          path: c.path + (c.dir ? "/" : ""),
          icon: c.dir ? "📁" : _iconFor(c.name),
          hasChildren: c.dir && Object.keys(c.children).length > 0,
          data: { node: c }
        };
      });
    }
    box.innerHTML =
      '<div style="padding:8px 12px;border-bottom:1px solid var(--border,#3f4147);font-size:12px;color:var(--text-muted,#949ba4)">' +
        '🗜 ' + esc(archiveName || "archive") + ' — <b>' + fileCount + '</b> file' + (fileCount === 1 ? '' : 's') +
        (totalSize ? (', ' + esc(_fmtBytes(totalSize)) + ' uncompressed') : '') +
        (truncated ? ' <span style="color:var(--color-warning,#faa61a)">(listing truncated — archive has more entries)</span>' : '') + '</div>' +
      '<div id="ws-zip-tree" style="padding:4px 0;overflow:auto;height:calc(100% - 34px)"></div>';
    var host = box.querySelector("#ws-zip-tree");
    if (!(window.AppUITree && AppUITree.create)) {
      // Fallback: a flat <pre> listing if the tree component isn't loaded.
      var lines = (entries || []).slice().sort(function (a, b) { return a.name.localeCompare(b.name); })
        .map(function (en) { return (en.dir ? "📁 " : "📄 ") + en.name + (en.dir ? "" : "  (" + _fmtBytes(en.size) + ")"); });
      host.innerHTML = '<pre style="margin:0;padding:8px 12px;font:12px/1.5 ui-monospace,monospace;white-space:pre-wrap;color:var(--text-primary,#e3e5e8)">' + esc(lines.join("\n")) + '</pre>';
      return;
    }
    var tree = AppUITree.create({
      container: host,
      // No persisted expand state (per-archive, ephemeral). Expand folders lazily
      // from the pre-parsed node map — no network, just our in-memory children.
      storageKey: null,
      onExpand: function (node, cb) {
        var n = node && node.data && node.data.node;
        cb(n ? _toTreeNodes(n) : []);
      },
      onSelect: function () { /* read-only structural view */ }
    });
    tree.setRoots(_toTreeNodes(root));
  }

