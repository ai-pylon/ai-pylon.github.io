  function _scrapTarget() {
    var connected = _workspaceReady();
    if (connected && state._wsBackend && state._wsBackend.write) {
      return { rel: "scrap.md", backend: state._wsBackend, label: "scrap.md (workspace)" };
    }
    // Guest scratch backend writes under local://guest/ — rel is relative to it.
    return { rel: "scrap.md", backend: _guestScratchBackend(), label: "guest/scrap.md" };
  }
  // Read the current scrap file via the backend (connected) or /v1/vfs/read
  // (guest), returning the existing text ("" if absent/unreadable). Robust: any
  // failure starts fresh.
  function _readScrap(target) {
    var connected = _workspaceReady();
    if (connected && target.backend && target.backend.read) {
      return target.backend.read({ path: target.rel })
        .then(function (r) { return (r && r.content) || ""; })
        .catch(function () { return ""; });
    }
    // Guest: read via the vfs read op on the instance-qualified guest url.
    var _shgr = String((state && state.selfEndpoint) || "http://localhost");
    return jpostDedup("/v1/vfs/read", { url: "vfs://" + _shgr + "/guest/" + target.rel })
      .then(function (r) { return (r && r.ok && r.j && r.j.ok) ? (r.j.text || "") : ""; })
      .catch(function () { return ""; });
  }
  // Append a markdown block to the scrap file. `block` is the already-formatted
  // body (without the leading separator); _appendScrap prepends a separator when
  // the file is non-empty, then writes back via the chosen backend.
  function _appendScrap(block) {
    var target = _scrapTarget();
    status("saving to " + target.label + " …");
    return _readScrap(target).then(function (existing) {
      var sep = existing && existing.trim() ? "\n\n---\n\n" : "";
      var next = (existing || "") + sep + block + "\n";
      return target.backend.write(target.rel, next).then(function () {
        status("saved to " + target.label);
        // If the workspace/guest tree is visible, refresh it so scrap.md shows.
        try { state._wsFeShape = null; if (state._wsHost) renderWorkspace(state._wsHost); } catch (e) {}
        return target;
      });
    }).catch(function (e) {
      status("scrap save failed: " + ((e && e.message) || e));
      throw e;
    });
  }
  // Current previewed document name (for the scrap block header). Derived from
  // the last preview path (set by previewFile).
  function _currentDocName() {
    var p = state._lastPreviewPath || "";
    return p ? (String(p).split("/").pop() || p) : "(unknown)";
  }
  // Append the SELECTED text to the scrap file as a markdown block, headed by a
  // timestamp + the source document name.
  function importSelectionToScrap(sel) {
    var text = String(sel || "").replace(/\s+$/g, "");
    if (!text.trim()) { status("nothing selected"); return; }
    var when = new Date().toISOString();
    var header = "> From **" + _currentDocName() + "** · " + when;
    var block = header + "\n\n" + text;
    _appendScrap(block);
  }
  // Append an imported LINK to the scrap file (fallback when http source can't
  // be used offline) as a markdown link entry.
  function importLinkToScrap(href) {
    var when = new Date().toISOString();
    var block = "> Link imported from **" + _currentDocName() + "** · " + when +
                "\n\n- <" + href + ">";
    _appendScrap(block);
  }

  // Download a remote file to the browser (base64 → Blob → anchor).
