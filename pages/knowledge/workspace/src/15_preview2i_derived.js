  // Build a derived-group child list for a convertible SOURCE node by scanning
  // the CURRENTLY-RENDERED sibling tree rows for its twins (<stem>.htm/.html/.md
  // + <stem>_files). Used as an on-demand fallback when the precomputed
  // derivedGroup is missing on the node (tree re-list dropped it). `srcKey` is
  // the source node's REAL keyed data-path (may carry a "__rootN/" prefix).
  // Returns { ordered:[childNodes], htmKey } or null when no twins are present.
  function _buildDerivedChildrenFromSiblings(srcKey) {
    try {
      var k = String(srcKey || "");
      var pm = /^(__root\d+\/)/.exec(k);
      var pfx = pm ? pm[1] : "";
      var bare = k.replace(/^__root\d+\//, "");
      var dot = bare.lastIndexOf(".");
      var stem = dot > bare.lastIndexOf("/") ? bare.slice(0, dot) : bare;        // folder-rel stem (no ext)
      var base = stem.indexOf("/") >= 0 ? stem.slice(stem.lastIndexOf("/") + 1) : stem;
      // Which twins actually exist? Prefer DOM sibling rows (authoritative for
      // what's on disk + rendered); but ALWAYS include the .htm (it's the file we
      // just opened, so it exists) even if its sibling row was consumed/not yet
      // rendered. .md and _files are included only when a sibling row confirms
      // them (avoid showing a dead row).
      var rows = document.querySelectorAll(".tree-row");
      var present = {};
      for (var i = 0; i < rows.length; i++) {
        var rp = rows[i].dataset.path || "";
        present[rp] = true;
      }
      var members = [];
      var htmKey = null;
      var _ext = function (e, forceInclude) {
        var key = pfx + stem + e;
        if (!forceInclude && !present[key]) return;
        var isFiles = e === "_files";
        var nm = base + e;
        if (!htmKey && (e === ".htm" || e === ".html")) htmKey = key;
        members.push({
          name: nm, path: key, icon: isFiles ? "📁" : "📄",
          hasChildren: isFiles, className: "tree-derived", italic: true,
          data: { file: isFiles ? undefined : { name: nm, path: key }, derivedTwin: true },
        });
      };
      _ext(".htm", true);                 // always (the opened twin)
      if (!htmKey) _ext(".html", true);   // fall back to .html if that's the twin
      _ext(".md", false);
      _ext("_files", false);
      if (!members.length) return null;
      members.push({
        name: base + "  (original)", path: k + "#__orig",
        icon: "📄", hasChildren: false, data: { derivedOriginalOf: k },
      });
      return { ordered: members, htmKey: htmKey };
    } catch (e) { return null; }
  }

