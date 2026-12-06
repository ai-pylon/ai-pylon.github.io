  // Pure Opened Files tree model: virtual groups and content-tab leaves.
  function _openedTreeSignature(files, groups) {
    return JSON.stringify([
      files.map(function (file) { return [file.path, file.name, !!file.dirty]; }),
      Object.keys(groups).sort().map(function (name) { return [name, groups[name] || []]; })
    ]);
  }
  function _createOpenedTreeModel({files, groups, collapsed, backend, folderTabName}) {
    var ofBackend = backend;
    // Which open paths are grouped (so they don't also appear top-level).
    var _groupedPaths = Object.create(null);
    Object.keys(groups).forEach(function (gn) { (groups[gn] || []).forEach(function (p) { _groupedPaths[p] = gn; }); });
    var _byPath = Object.create(null); files.forEach(function (f) { _byPath[f.path] = f; });

    function _ofItemNode(f) {
      var _isFolder = /\/$/.test(String(f.path || ""));
      var _disp = _isFolder ? folderTabName(f.name, f.path) : f.name;
      var _ext = _isFolder ? "" : (String(f.name || "").indexOf(".") >= 0 ? String(f.name).slice(String(f.name).lastIndexOf(".")) : "");
      return {
        name: (f.dirty ? "● " : "") + _disp,
        path: "of/" + f.path,                  // tree-unique child key
        type: "file",                          // a leaf (no expand twisty)
        icon: _isFolder ? "📁" : _ofTabIcon(f.name),
        hasChildren: false,
        // The explorer only forwards a click to the host onSelect when node.data.file
        // exists — and it passes that FILE object (enriched) to onSelect, NOT the
        // node. So carry ofPath/ofFolder ON the file object too, and read them from
        // the forwarded object in onSelect.
        data: {
          file: { name: _disp, path: "of/" + f.path, ext: _ext, ofPath: f.path, ofFolder: _isFolder },
          ofPath: f.path, ofFolder: _isFolder, ofActive: !!f.active, ofDirty: !!f.dirty
        }
      };
    }
    function _ofTabIcon(nm) {
      var e = (String(nm).split(".").pop() || "").toLowerCase();
      if (/^(png|jpe?g|gif|webp|svg|bmp)$/.test(e)) return "🖼";
      if (/^(md|markdown)$/.test(e)) return "📝";
      return "📄";
    }
    function _ofTopChildren() {
      var out = [];
      Object.keys(groups).sort().forEach(function (gn) {
        var mem = (groups[gn] || []).filter(function (p) { return _byPath[p]; });
        // GROUP (virtual folder) → 🗂 card-box icon to DIFFERENTIATE it from an
        // opened FOLDER item (📁). A group is a user-made collection of tabs; a
        // folder item is an actual opened folder-summary. COLLAPSE state is
        // persisted (_ofCollapsed) so a collapsed group stays collapsed across
        // the rebuild-on-change (a group is expanded unless explicitly collapsed).
        out.push({ name: gn + "  (" + mem.length + ")", path: "grp/" + gn, type: "dir",
                   icon: "🗂", hasChildren: true, backend: ofBackend,
                   expanded: !Object.hasOwn(collapsed, gn) || !collapsed[gn],
                   data: { ofGroup: gn } });
      });
      files.forEach(function (f) {
        if (_groupedPaths[f.path]) return;
        var n = _ofItemNode(f); n.type = "file"; n.backend = ofBackend; out.push(n);
      });
      return out;
    }

    function groupChildren(name) {
      var members = Object.hasOwn(groups, name) ? groups[name] || [] : [];
      return members.filter(function (path) { return _byPath[path]; }).map(function (path) {
        var node = _ofItemNode(_byPath[path]);
        node.backend = ofBackend;
        return node;
      });
    }
    return {topChildren: _ofTopChildren, groupChildren: groupChildren};
  }
