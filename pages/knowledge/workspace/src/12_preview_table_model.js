  // Pure archive/folder metadata model; copied rows keep caller data untouched.
  function _buildEntryTableModel(entries, _extType) {
    entries = (entries || []).filter(function (e) { return !e.dir; });
    var hasComp = entries.some(function (e) { return e.comp_size != null; });
    var hasMethod = entries.some(function (e) { return !!e.method; });
    var hasMod = entries.some(function (e) { return !!e.modified; });
    var hasCrc = entries.some(function (e) { return !!e.crc; });
    var totUncomp = 0, totComp = 0;
    entries.forEach(function (e) { totUncomp += (e.size || 0); totComp += (e.comp_size || 0); });
    // Largest-file highlight: the max uncompressed size in the set drives a
    // subtle in-cell bar so the biggest items stand out at a glance.
    var maxSize = 0;
    entries.forEach(function (e) { if ((e.size || 0) > maxSize) maxSize = e.size || 0; });

    // EXPORT (registry-driven): provide the archive's rows; ExportRegistry owns
    // the formats + serialize. Archive-specific columns (compressed/method/crc)
    // ride along and survive in the CSV superset / JSON.
    function _exportRows() {
      return entries.map(function (e) {
        return {
          path: String(e.name || ""),
          kind: "file",
          size: e.size || 0,
          type: _extType((String(e.name).split("/").pop()) || e.name),
          modified: e.modified || "",
          compressed: (e.comp_size != null ? e.comp_size : ""),
          method: e.method || "",
          crc: e.crc || ""
        };
      });
    }

    // Group files by their parent folder ("" = root). Each group tracks its
    // files + uncompressed/compressed subtotals. Folder keys are sorted so the
    // tree reads top-down; a file's `leaf` is its name without the folder.
    var groups = Object.create(null);        // folderKey -> { files:[], uncomp, comp }
    entries.forEach(function (e) {
      var norm = String(e.name).replace(/\\/g, "/");
      var slash = norm.lastIndexOf("/");
      var folder = slash >= 0 ? norm.slice(0, slash) : "";
      var leaf = slash >= 0 ? norm.slice(slash + 1) : norm;
      var g = groups[folder] || (groups[folder] = { files: [], uncomp: 0, comp: 0 });
      var row = {}; for (var k in e) row[k] = e[k];
      row._leaf = leaf;
      g.files.push(row); g.uncomp += (e.size || 0); g.comp += (e.comp_size || 0);
    });
    var folderKeys = Object.keys(groups).sort(function (a, b) { return a.localeCompare(b); });

    return { entries, hasComp, hasMethod, hasMod, hasCrc, totUncomp, totComp, maxSize, groups, folderKeys, _exportRows };
  }
