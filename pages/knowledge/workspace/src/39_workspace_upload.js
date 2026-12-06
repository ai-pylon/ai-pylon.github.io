  function uploadFolder(destFolder, rootName, files, cb) {
    cb = cb || {};
    var connected = _workspaceReady();
    var base = (destFolder ? destFolder.replace(/\/+$/, "") + "/" : "");
    var guest = connected ? null : _guestScratchBackend();
    var total = files.length, done = 0, failed = 0, firstErr = "";
    try { (window.AppUILogger?.console('knowledge/workspace') || console).log("[folder-drop] uploadFolder: connected=" + connected +
      " dest=" + JSON.stringify(destFolder) + " files=" + total +
      " guestBackend=" + (!!guest)); } catch (e) {}
    function next(i) {
      if (i >= total) {
        try { (window.AppUILogger?.console('knowledge/workspace') || console).log("[folder-drop] uploadFolder finished: done=" + done + " failed=" + failed); } catch (e) {}
        if (failed) { if (cb.onError) cb.onError(failed + "/" + total + " failed" + (firstErr ? (": " + firstErr) : "")); return; }
        if (cb.onDone) cb.onDone(total);
        return;
      }
      var f = files[i];
      var rel = base + f.rel.replace(/^\/+/, "");
      var p;
      if (!connected) {
        p = guest.write(rel, f.b64, { b64: true });
      } else {
        // Preserve the subfolder structure on the remote: the server's add-source
        // basenames the ``name`` (strips any path), so fold the file's own
        // sub-directory into ``dest_folder`` and pass only the leaf as the name.
        var relClean = f.rel.replace(/^\/+/, "");
        var slash = relClean.lastIndexOf("/");
        var subdir = slash >= 0 ? relClean.slice(0, slash) : "";
        var leaf = slash >= 0 ? relClean.slice(slash + 1) : relClean;
        var dest2 = destFolder ? (destFolder.replace(/\/+$/, "") + (subdir ? "/" + subdir : "")) : subdir;
        p = jpost("/v1/ws/add-source", {
          kind: "upload", dest_folder: dest2, name: leaf, data_b64: f.b64,
        }).then(function (r) {
          if (!(r.ok && r.j && r.j.ok)) throw new Error((r.j && r.j.error) || ("HTTP " + r.status));
        });
      }
      p.then(function () { done++; if (cb.onProgress) cb.onProgress(done, total); next(i + 1); })
       .catch(function (e) {
         failed++; done++;
         if (!firstErr) firstErr = (e && e.message) || String(e);
         try { (window.AppUILogger?.console('knowledge/workspace') || console).error("[folder-drop] file failed: " + rel, e); } catch (e2) {}
         next(i + 1);
       });
    }
    next(0);
  }

  // Read a dropped folder (DataTransfer items → webkitGetAsEntry) RECURSIVELY
  // into [{rel, b64}]. Falls back to flat files when the browser gives no entry
  // API. cb(files).
  function filesFromDrop(dt, cb) {
    AppUI.utils.files.readDrop(dt, {
      mapFile: function (file, path) {
        return AppUI.utils.files.readBase64(file).then(function (b64) {
          return { rel: path, b64: b64 };
        });
      },
    }).then(cb);
  }

  // Per-FOLDER drag-and-drop onto the workspace tree: dropping a folder/files
  // onto a specific TREE FOLDER ROW uploads into THAT folder (preserving
  // structure). A delegated handler on the tree host finds the folder row under
  // the cursor, highlights it during dragover, and resolves its workspace path
  // as the destination. No whole-page overlay — the target is the specific
  // folder you drop on (dropping on a file row targets its parent folder; on
  // empty space targets the scope root).
  function _installTreeFolderDrop(treeHost) {
    try { (window.AppUILogger?.console('knowledge/workspace') || console).log("[folder-drop] install requested; treeHost=", !!treeHost,
      "already=", !!(treeHost && treeHost._fdropInstalled)); } catch (e) {}
    if (!treeHost || treeHost._fdropInstalled) return;
    treeHost._fdropInstalled = true;
    try { (window.AppUILogger?.console('knowledge/workspace') || console).log("[folder-drop] installed on #ws-tree-host"); } catch (e) {}

    function hasFiles(ev) {
      var types = (ev.dataTransfer && ev.dataTransfer.types) || [];
      return Array.prototype.indexOf.call(types, "Files") >= 0;
    }
    // Resolve the drop-target FOLDER path from the row under the cursor. The
    // shared AppUITree marks rows with data-path + a folder/dir flag; a file row
    // resolves to its parent folder. Returns a workspace-relative dest path ("" =
    // scope root). Also returns the row element to highlight.
    function targetFor(el) {
      var row = el && el.closest && el.closest('[data-path]');
      if (!row) return { dest: "", row: null };
      var path = row.getAttribute('data-path') || "";
      var isDir = row.classList.contains('tree-folder') ||
                  row.getAttribute('data-kind') === 'dir' ||
                  row.getAttribute('data-is-dir') === 'true' ||
                  row.classList.contains('is-dir');
      var dest = isDir ? path : (path.indexOf('/') >= 0 ? path.slice(0, path.lastIndexOf('/')) : "");
      return { dest: dest, row: row };
    }
    var hot = null;
    function clearHot() { if (hot) { hot.classList.remove('ws-row-drop-hot'); hot = null; } }

    treeHost.addEventListener('dragenter', function (ev) {
      try { (window.AppUILogger?.console('knowledge/workspace') || console).log("[folder-drop] dragenter; hasFiles=", hasFiles(ev), "types=",
        (ev.dataTransfer && Array.prototype.slice.call(ev.dataTransfer.types || []))); } catch (e) {}
      if (hasFiles(ev)) ev.preventDefault();
    });
    treeHost.addEventListener('dragover', function (ev) {
      if (!hasFiles(ev)) return;
      ev.preventDefault();
      ev.dataTransfer.dropEffect = "copy";
      var t = targetFor(ev.target);
      if (t.row !== hot) { clearHot(); hot = t.row; if (hot) hot.classList.add('ws-row-drop-hot'); }
    });
    treeHost.addEventListener('dragleave', function (ev) {
      if (ev.target === treeHost || !treeHost.contains(ev.relatedTarget)) clearHot();
    });
    treeHost.addEventListener('drop', function (ev) {
      try { (window.AppUILogger?.console('knowledge/workspace') || console).log("[folder-drop] DROP fired; hasFiles=", hasFiles(ev),
        "items=", (ev.dataTransfer && ev.dataTransfer.items && ev.dataTransfer.items.length),
        "files=", (ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files.length)); } catch (e) {}
      if (!hasFiles(ev)) { try { (window.AppUILogger?.console('knowledge/workspace') || console).warn("[folder-drop] drop ignored — no Files in dataTransfer"); } catch (e) {} return; }
      ev.preventDefault();
      var t = targetFor(ev.target);
      clearHot();
      var dest = t.dest || "";
      try { (window.AppUILogger?.console('knowledge/workspace') || console).log("[folder-drop] target dest=", JSON.stringify(dest), "row=", t.row && t.row.getAttribute('data-path')); } catch (e) {}
      status("reading dropped item(s) → " + (dest || "(root)") + " …");
      filesFromDrop(ev.dataTransfer, function (files) {
        try { (window.AppUILogger?.console('knowledge/workspace') || console).log("[folder-drop] filesFromDrop → " + files.length + " file(s)",
          files.slice(0, 5).map(function (f) { return f.rel; })); } catch (e) {}
        if (!files.length) { status("nothing to upload (empty or unreadable drop)");
          try { (window.AppUILogger?.console('knowledge/workspace') || console).warn("[folder-drop] 0 files read — browser gave no entries/files"); } catch (e) {} return; }
        uploadFolder(dest, (files[0].rel.split("/")[0] || "dropped"), files, {
          onProgress: function (d, n) { status("uploading " + d + "/" + n + " → " + (dest || "(root)") + " …"); },
          onDone: function (n) { try { (window.AppUILogger?.console('knowledge/workspace') || console).log("[folder-drop] DONE " + n + " file(s)"); } catch (e) {}
            status("uploaded " + n + " file(s) → " + (dest || "(root)"));
            state._wsFeShape = null; if (state._wsHost) { try { renderWorkspace(state._wsHost); } catch (e) {} } },
          onError: function (m) { try { (window.AppUILogger?.console('knowledge/workspace') || console).error("[folder-drop] upload error:", m); } catch (e) {} status("drop upload: " + (m || "failed")); },
        });
      });
    });
  }

