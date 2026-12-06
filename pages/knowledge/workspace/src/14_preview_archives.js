  // ---------- ZIP contents INSIDE the file tree (virtual nodes) -------------
  // The shared file explorer supports VIRTUAL expandable nodes (data.virtual +
  // the onExpandChildren hook). We use that to let a .zip node in the tree get a
  // twisty and expand to show its contents — no extraction, parsed from the
  // central directory once per archive and cached.
  // (The archive extension list now lives ONLY in the zip previewer's manifest
  // match; _isArchiveName() derives archive-ness from the registry.)
  // Bounded LRU (Map keeps insertion order): absPath -> Promise<{ok,entries}|…>.
  // A long session browsing many archives must not grow this forever — cap it
  // and evict the least-recently-used when full. Touch-on-hit re-orders.
  var _zipEntryCache = new Map();
  var _ZIP_CACHE_MAX = 48;
  function _zipCacheGet(k) {
    if (!_zipEntryCache.has(k)) return null;
    var v = _zipEntryCache.get(k);
    _zipEntryCache.delete(k); _zipEntryCache.set(k, v);   // move to MRU
    return v;
  }
  function _zipCacheSet(k, v) {
    _zipEntryCache.set(k, v);
    while (_zipEntryCache.size > _ZIP_CACHE_MAX) {
      _zipEntryCache.delete(_zipEntryCache.keys().next().value);   // evict LRU
    }
  }
  function _zipEntriesFor(absPath) {
    var cached = _zipCacheGet(absPath);
    if (cached) return cached;
    // Ask the BACKEND to list the archive (opens it server-side, no full
    // download) → a small JSON entry list. Avoids shipping the whole file as
    // base64 to the browser (which 502'd on large archives).
    var p = fetch(api("/v1/vfs/list_archive"), { method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url: sshUrl(absPath) }) })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (!j || !j.ok || !Array.isArray(j.entries)) return { ok: false, error: (j && j.error) || "unreadable" };
        return { ok: true, entries: j.entries };
      })
      .catch(function (e) { return { ok: false, error: e.message }; });
    _zipCacheSet(absPath, p);
    return p;
  }
  // Extract + preview ONE member of an archive (no whole-archive download).
  // Calls /v1/vfs/read_archive_member (bytes, base64) and renders the member in
  // the content area: text/code/markdown as text, images inline, anything else
  // as a byte/hex-free "binary — download" note. `archiveAbs` is the archive's
  // VFS path, `entry` the path inside it. Read-only (no write-back to the zip).
  var _ZIP_MEMBER_TEXT_RE = /\.(txt|md|markdown|json|ya?ml|xml|toml|ini|cfg|csv|log|py|js|ts|java|c|cpp|cs|go|rs|rb|sh|html?|css|rst|sql|properties|gradle|bat|ps1)$/i;
  var _ZIP_MEMBER_IMG_RE = /\.(png|jpe?g|gif|webp|bmp|svg|ico)$/i;
  function _previewArchiveMember(archiveAbs, entry, memberName, size) {
    var host = _contentBody() || state._contentHost || document.querySelector("#app-content");
    if (!host) { status("no content area"); return; }
    var nm = memberName || (String(entry).split("/").pop() || entry);
    host.innerHTML = '<div style="height:100%;display:flex;flex-direction:column;min-height:0">' +
      '<div style="display:flex;align-items:center;gap:8px;padding:8px 12px;border-bottom:1px solid var(--border,#3f4147)">' +
        '<span style="font-weight:600;flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis" title="' + esc(entry) + '">🗜 ' + esc(nm) + '</span>' +
        '<span class="ws-hint" style="font-size:11px">inside ' + esc(String(archiveAbs).split("/").pop() || "archive") + '</span>' +
      '</div>' +
      '<div id="ws-zm-body" style="flex:1;min-height:0;overflow:auto;background:var(--bg-elevated,#313338)">' +
        '<div class="ws-hint" style="padding:12px">Extracting ' + esc(nm) + '…</div>' +
      '</div></div>';
    var body = host.querySelector("#ws-zm-body");
    fetch(api("/v1/vfs/read_archive_member"), { method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: sshUrl(archiveAbs), entry: entry }) })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (!j || !j.ok) {
          body.innerHTML = '<div class="ws-hint" style="padding:12px;color:var(--color-danger,#ed4245)">Could not extract: ' + esc((j && j.error) || "unknown") + '</div>';
          return;
        }
        if (_ZIP_MEMBER_IMG_RE.test(nm)) {
          var ext = (nm.split(".").pop() || "").toLowerCase();
          var mime = ext === "svg" ? "image/svg+xml" : ("image/" + (ext === "jpg" ? "jpeg" : ext));
          // [#13] Prefer the RAW bytes endpoint (no base64 inflate on the wire);
          // fall back to the already-fetched base64 data-URI if it errors.
          var _rawSrc = api("/v1/vfs/raw_archive_member") + "?url=" +
              encodeURIComponent(sshUrl(archiveAbs)) + "&entry=" + encodeURIComponent(entry);
          body.innerHTML = '<div style="padding:10px;text-align:center"><img id="ws-zm-img" style="max-width:100%" alt="' + esc(nm) + '" src="' + esc(_rawSrc) + '"></div>';
          var _zmi = body.querySelector("#ws-zm-img");
          if (_zmi) _zmi.onerror = function () { _zmi.onerror = null; _zmi.src = "data:" + mime + ";base64," + j.b64; };
        } else if (_ZIP_MEMBER_TEXT_RE.test(nm)) {
          var text = "";
          try { text = window.AppUIFileUtils.textFromBase64(j.b64); }   // base64 → utf-8 text
          catch (e) { try { text = atob(j.b64); } catch (e2) { text = ""; } }
          var pre = document.createElement("pre");
          pre.style.cssText = "margin:0;padding:12px;font:12px/1.5 ui-monospace,monospace;white-space:pre-wrap;color:var(--text-primary,#e3e5e8)";
          pre.textContent = text;
          body.innerHTML = ""; body.appendChild(pre);
        } else {
          body.innerHTML = '<div class="ws-hint" style="padding:12px">Binary member (' + esc(_fmtBytes(j.bytes || size || 0)) + '). Preview not available for this type — the whole archive is a normal file you can Download.</div>';
        }
      })
      .catch(function (e) {
        body.innerHTML = '<div class="ws-hint" style="padding:12px;color:var(--color-danger,#ed4245)">Extract failed: ' + esc(e.message) + '</div>';
      });
  }
  function _zipIcon(nm, dir) {
    if (dir) return "📁";
    var e = (String(nm).split(".").pop() || "").toLowerCase();
    if (/^(png|jpe?g|gif|webp|svg|bmp|ico)$/.test(e)) return "🖼";
    if (/^(md|markdown|txt|rst|log)$/.test(e)) return "📝";
    if (/^(json|ya?ml|xml|toml|ini|cfg)$/.test(e)) return "⚙";
    if (/^(js|ts|py|java|c|cpp|cs|go|rs|rb|sh)$/.test(e)) return "📜";
    if (/^(zip|tar|gz|7z|rar)$/.test(e)) return "🗜";
    return "📄";
  }
  // Children of a zip-internal folder `prefix` ('' = archive root). Returns
  // AppUITree-shaped nodes; subfolders are themselves VIRTUAL so they expand
  // recursively. `absPath` is the archive's absolute VFS path; `treeKey` is the
  // unique tree-node path prefix for this archive (keeps nodes distinct).
  //
  // PERF: the flat entry list is walked into a NESTED tree ONCE per archive
  // (memoized in _zipNodeTreeCache), so each folder expand is an O(depth) map
  // descent — not an O(entries) prefix re-scan of the whole central directory
  // (which was O(entries × depth) to open a deep path in a big jar/whl).
  var _zipNodeTreeCache = new Map();   // absPath -> { byPrefix: {prefix -> {dirs:{}, files:[]}} }
  var _ZIP_NODETREE_MAX = 48;
  function _zipNodeTree(absPath, entries) {
    var hit = _zipNodeTreeCache.get(absPath);
    if (hit) {   // touch-on-hit (LRU)
      _zipNodeTreeCache.delete(absPath); _zipNodeTreeCache.set(absPath, hit);
      return hit;
    }
    // byPrefix[p] = immediate children of folder `p` ('' = root): dir names +
    // file {name,size}. Built in ONE pass over the entries.
    var byPrefix = { "": { dirs: {}, files: [] } };
    function _bucket(p) { return byPrefix[p] || (byPrefix[p] = { dirs: {}, files: [] }); }
    (entries || []).forEach(function (en) {
      var norm = String(en.name).replace(/\\/g, "/").replace(/\/+$/, "");
      if (!norm) return;
      var parts = norm.split("/");
      var leaf = parts.pop();
      // Register every ancestor dir as a child of its parent, and ensure each
      // ancestor has a bucket (so an expand of any level is a direct lookup).
      var acc = "";
      for (var i = 0; i < parts.length; i++) {
        var seg = parts[i]; if (!seg) continue;
        var parent = acc;
        acc = acc ? (acc + "/" + seg) : seg;
        _bucket(parent).dirs[seg] = true;
        _bucket(acc);   // ensure the dir's own bucket exists
      }
      if (!leaf) return;
      if (en.dir) { _bucket(acc).dirs[leaf] = true; _bucket(acc ? acc + "/" + leaf : leaf); }
      else { _bucket(acc).files.push({ name: leaf, size: en.size }); }
    });
    var built = { byPrefix: byPrefix };
    _zipNodeTreeCache.set(absPath, built);
    while (_zipNodeTreeCache.size > _ZIP_NODETREE_MAX) {
      _zipNodeTreeCache.delete(_zipNodeTreeCache.keys().next().value);
    }
    return built;
  }
  function _zipTreeChildren(absPath, treeKey, prefix) {
    return _zipEntriesFor(absPath).then(function (parsed) {
      if (!parsed || !parsed.ok) {
        return [{ name: "⚠ " + ((parsed && parsed.error) || "can't read archive"), path: treeKey + _ZIP_SEP + "err",
                  icon: "⚠", hasChildren: false, data: { zipError: true } }];
      }
      var bucket = _zipNodeTree(absPath, parsed.entries).byPrefix[prefix || ""] || { dirs: {}, files: [] };
      var out = [];
      Object.keys(bucket.dirs).sort().forEach(function (d) {
        var childPrefix = (prefix ? prefix + "/" : "") + d;
        out.push({
          name: d, path: treeKey + _ZIP_SEP + childPrefix + "/", icon: "📁", hasChildren: true,
          data: { virtual: true, zip: { absPath: absPath, treeKey: treeKey, prefix: childPrefix } }
        });
      });
      bucket.files.slice().sort(function (a, b) { return a.name.localeCompare(b.name); }).forEach(function (f) {
        var entryPath = (prefix ? prefix + "/" : "") + f.name;   // path INSIDE the archive
        out.push({
          name: f.name + "  (" + _fmtBytes(f.size) + ")", path: treeKey + _ZIP_SEP + entryPath,
          icon: _zipIcon(f.name, false), hasChildren: false,
          // zipEntry = the member's path inside the archive → lets a click
          // extract + preview JUST that member (no whole-archive download).
          data: { zipMember: true, zipPath: absPath, zipEntry: entryPath, zipSize: f.size }
        });
      });
      if (!out.length) out.push({ name: "(empty)", path: treeKey + _ZIP_SEP + "empty", icon: "·", hasChildren: false, data: {} });
      return out;
    });
  }
  // onExpandChildren augmentor: turn any .zip FILE child into an expandable
  // virtual archive node; and expand a virtual zip node to its contents. Shared
  // by both trees. `absOf(node)` resolves a node to its absolute VFS path.
  function _augmentZipChildren(node, children, absOf) {
    // Expanding a virtual zip (or zip-internal folder) node → its contents.
    if (node && node.data && node.data.zip) {
      var z = node.data.zip;
      return _zipTreeChildren(z.absPath, z.treeKey, z.prefix);
    }
    // Otherwise, mark archive file children as expandable archives — the set of
    // expandable extensions is DERIVED from the registry (the zip plugin's
    // match + its expandable:true flag), so there's no duplicated extension list
    // here AND a binary-but-NOT-expandable previewer (sqlite/.pylondb, which are
    // archive:true for preview-only reasons) does NOT get a bogus ▸ expand
    // twisty. _isExpandableArchive reads the registry at CALL time (runtime).
    (children || []).forEach(function (ch) {
      if (ch && ch.data && ch.data.file && _isExpandableArchive(ch.name || "")) {
        // Resolve the archive's absolute VFS path from the REAL file path
        // (ch.data.file.path), NOT the tree node's `path` — the explorer
        // namespaces sibling-root paths with a synthetic "__rootN/" prefix that
        // would otherwise leak into the backend URL (→ local://guest/__root1/…
        // → "not a zip archive"). absOf gets a node carrying the real path.
        var realNode = { path: ch.data.file.path, data: ch.data,
                         backend: ch.data.backend, backendRef: ch.data.backendRef };
        var abs = null; try { abs = absOf(realNode); } catch (e) {}
        if (!abs) return;
        // Sanitize the archive's abs url (strip any synthetic __rootN) so every
        // member's zipPath — and thus the member's url/deep-link/properties path
        // — is clean at the SOURCE, regardless of which tree/backend resolved it.
        try { abs = sshUrl(abs); } catch (e) {}
        ch.hasChildren = true;
        ch.icon = "🗜";
        ch.title = (ch.title ? ch.title + " · " : "") + "archive — expand to view contents";
        ch.data.virtual = true;
        ch.data.zip = { absPath: abs, treeKey: ch.path, prefix: "" };
      }
    });
    return children;
  }
