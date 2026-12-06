  // Shared by Browse/Workspace selection and Properties. Failed reads are retryable.
  var _twinMetadataReads = new Map();
  function _dropTwinMetadataReads() { _twinMetadataReads.clear(); }
  function _readTwinMetadata(url, post) {
    // An external edit can precede the asynchronous files event. Validate the
    // small stat response before reusing a potentially large metadata document.
    return Promise.resolve().then(function () {
      return post("/v1/vfs/stat", { url: url });
    }).then(function (r) {
      var st = r && r.j;
      if (!st || st.ok === false || !(st.etag || st.mtime_ns != null || st.mtime != null || st.modified)) {
        return post("/v1/vfs/read", { url: url });
      }
      return _loadTwinMetadata(url, post, JSON.stringify([st.etag, st.mtime_ns, st.mtime, st.modified, st.size]));
    }, function () { return post("/v1/vfs/read", { url: url }); });
  }
  function _loadTwinMetadata(url, post, version) {
    var identity = "";
    try { identity = JSON.stringify([state.user, state.host, workspaceRoot()]); } catch (e) {}
    var key = identity + "\n" + url;
    var old = _twinMetadataReads.get(key), now = Date.now();
    if (old && old.version === version && now - old.at < 30000) return old.promise;
    var entry = { at: now, version: version };
    entry.promise = Promise.resolve().then(function () {
      return post("/v1/vfs/read", { url: url });
    }).then(function (r) {
      var valid = false;
      try { var doc = JSON.parse(r.j.text); valid = r.j.ok !== false && doc && (typeof doc.entries === "object" || doc.kind === "twin"); } catch (e) {}
      if (!valid && _twinMetadataReads.get(key) === entry) _twinMetadataReads.delete(key);
      return r;
    }, function (error) {
      if (_twinMetadataReads.get(key) === entry) _twinMetadataReads.delete(key);
      throw error;
    });
    _twinMetadataReads.delete(key);
    _twinMetadataReads.set(key, entry);
    while (_twinMetadataReads.size > 128) _twinMetadataReads.delete(_twinMetadataReads.keys().next().value);
    return entry.promise;
  }

  // A twin stub (<stem>.twin.pylon, framework/pylontree.twin_stub_doc: names relative to the stem) -> the metadata
  // entry shape the Properties dialog reads ({stem, original, twins, source, preview, text, ...facts}), or null.
  function _entryFromTwinStub(stem, d) {
    if (!d || d.kind !== "twin" || typeof d.original !== "string") return null;
    var ab = function (n) { return typeof n === "string" ? stem + n : n; };
    var entry = Object.assign({}, d.facts || {}, { stem: stem, original: ab(d.original), from_stub: true });
    var tw = {};
    Object.keys(d.twins || {}).forEach(function (n) {
      var f = Object.assign({}, d.twins[n]);
      if (typeof f.of === "string") f.of = ab(f.of);
      tw[ab(n)] = f;
    });
    entry.twins = tw;
    if (d.source) entry.source = d.source;
    if (typeof d.preview === "string") entry.preview = ab(d.preview);
    if (typeof d.text === "string") entry.text = ab(d.text);
    return entry;
  }
  // Reference operations supplied to the shared file explorer, independent of tree construction.
  function _createBrowseReferenceActions({ backend, getExplorer, jget, jpost, status, workspaceRoot, sshUrl, previewFile }) {
    return {
      // References INFO for the Properties dialog: the links pointing at the
      // same target (count + their paths), from the workspace node DB.
      refInfo: function (target) {
        return jget("/v1/ws/vfs/refcount?target=" + encodeURIComponent(target))
          .then(function (r) { return (r && r.j && r.j.ok) ? { count: r.j.count, paths: r.j.paths || [] } : null; })
          .catch(function () { return null; });
      },
      // TWIN METADATA for the Properties dialog: a twin group's entry in the folder's .metadata.pylon.json, read
      // ON DEMAND (the listing only carries where it is). Resolves {twins, source, ...}, or null.
      twinInfo: function (node) {
        var tm = node && node.data && node.data.twinMeta;
        if (!tm) return Promise.resolve(null);
        var url = null;
        try {   // the REAL folder of the group's original (the tree key carries a synthetic __rootN/ prefix)
          var be = (node.data && (node.data.backendRef || node.data.backend)) || backend;
          var abs = (be && be.absPath) ? be.absPath(node) : null;
          if (abs) url = String(abs).replace(/[^/]*$/, "") + ".metadata.pylon.json";
        } catch (e) { url = null; }
        if (!url) { url = tm.url; try { url = sshUrl(tm.url); } catch (e) {} }
        // the set's <stem>.twin.pylon is AUTHORITATIVE (the folder's .metadata.pylon.json is its cache): read it
        // first, fall back to the metadata entry when the set has no stub (an index-only group, stubs off)
        var stubUrl = String(url).replace(/[^/]*$/, "") + tm.stem + ".twin.pylon";
        var fromMeta = function () {
          return _readTwinMetadata(url, jpost).then(function (r) {
            try { var d = JSON.parse((r && r.j && r.j.text) || ""); return (d && d.entries && d.entries[tm.stem]) || null; }
            catch (e) { return null; }
          }).catch(function () { return null; });
        };
        return _readTwinMetadata(stubUrl, jpost).then(function (r) {
          var d = null;
          try { d = JSON.parse((r && r.j && r.j.ok !== false && r.j.text) || ""); } catch (e) { d = null; }
          var entry = _entryFromTwinStub(tm.stem, d);
          return entry || fromMeta();
        }).catch(fromMeta);
      },
      // #29: the MEMBERS of a group whose listing marker was compact: its entry in the folder's .index.pylon.json
      // (read on the first expand; the read is cached + stat-validated like the metadata). Resolves the group manifest.
      groupMembers: function (node, man) {
        var url = null;
        try {
          var be = (node && node.data && (node.data.backendRef || node.data.backend)) || backend;
          var abs = (be && be.absPath) ? be.absPath(node) : null;
          if (abs) url = String(abs).replace(/[^/]*$/, "") + ".index.pylon.json";
        } catch (e) { url = null; }
        if (!url) return Promise.resolve(null);
        var stem = (man && man.stem) || String((node && node.name) || "").replace(/\.[^.]*$/, "");
        return _readTwinMetadata(url, jpost).then(function (r) {
          try { var d = JSON.parse((r && r.j && r.j.text) || ""); return (d && d.entries && d.entries[stem]) || null; }
          catch (e) { return null; }
        }).catch(function () { return null; });
      },
      // DEAD-TARGET: stat the ref node; the backend sets ref_target_missing
      // when a local-backed link (chat/path/archive) points at a gone file.
      refTargetMissing: function (node, target) {
        try {
          var be = (node && node.data && (node.data.backendRef || node.data.backend)) || backend;
          var abs = (be && be.absPath) ? be.absPath(node) : null;
          if (!abs) return Promise.resolve(false);
          return jpost("/v1/vfs/stat", { url: abs })
            .then(function (r) { return !!(r && r.j && r.j.ref_target_missing); })
            .catch(function () { return false; });
        } catch (e) { return Promise.resolve(false); }
      },
      // Remove a dead link = delete the reference NODE (no file on disk for a
      // pure pointer; for a path/archive ref it removes the link entry only).
      removeDeadLink: function (node) {
        try {
          var be = (node && node.data && (node.data.backendRef || node.data.backend)) || backend;
          var abs = (be && be.absPath) ? be.absPath(node) : null;
          if (!abs) return Promise.resolve(false);
          return jpost("/v1/vfs/delete", { url: abs }).then(function (r) {
            var ok = !!(r && r.j && r.j.ok);
            if (ok) { status("removed dead link"); try { if (getExplorer() && getExplorer().refresh) getExplorer().refresh(); } catch (e) {} }
            else status("remove failed: " + ((r.j && r.j.error) || (r && r.status)));
            return ok;
          }).catch(function (e) { status("remove failed: " + (e && e.message)); return false; });
        } catch (e) { return Promise.resolve(false); }
      },
      // Clicking a reference path in Properties REVEALS it in the tree AND
      // OPENS it. `rel` is the workspace-relative path of the other link. We
      // reveal via the explorer (goToPath resolves the owning root) + open the
      // file via previewFile on its compact self-fs vfs url.
      revealPath: function (rel) {
        try {
          var _r = String(rel || "").replace(/^__root\d+\//, "").replace(/^\/+/, "");
          if (!_r) return;
          if (getExplorer() && getExplorer().goToPath) { try { getExplorer().goToPath("wsfolder/" + _r); } catch (e) {} }
          else if (getExplorer() && getExplorer().expandTo) { try { getExplorer().expandTo(_r, { includeSelf: true }); } catch (e) {} }
          // Also OPEN it (it's a file link) via its vfs url (built from the
          // workspace root; sshUrl/_vfsurl compacts the self endpoint).
          var _root = String((typeof workspaceRoot === "function" ? workspaceRoot() : "") || "").replace(/\/+$/, "");
          var _abs = _root ? (_root + "/" + _r) : _r;
          try { _abs = (typeof sshUrl === "function") ? sshUrl(_abs) : ("vfs://" + _abs); } catch (e) { _abs = "vfs://" + _abs; }
          previewFile(_r.split("/").pop() || _r, _abs);
        } catch (e) {}
      },
    };
  }
