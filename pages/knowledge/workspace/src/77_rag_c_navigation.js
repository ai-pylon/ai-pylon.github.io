  function _previewHandlerFor(nameOrPath) {
    try {
      var cat = state._wfSurfaces;
      var hs = (cat && cat.by_kind && cat.by_kind.file_handler) || [];
      // longest declared ext the name ends with (".gpb.gz" beats ".gz")
      var best = null, bestLen = 0;
      for (var i = 0; i < hs.length; i++) {
        var h = hs[i];
        // a preview handler renders INLINE in the preview pane now; only one
        // that asks for a tab (preview_in:"tab") still opens its page here
        if (!h || h.action !== "preview" || !h.url || h.preview_in !== "tab") continue;
        var n = _wsExtMatchLen(nameOrPath, h.ext);
        if (n > bestLen) { best = h; bestLen = n; }
      }
      if (best) return best;
    } catch (e) {}
    return null;
  }
  function _openViaPreviewHandler(nameOrPath, path, line) {
    var h = _previewHandlerFor(nameOrPath);
    if (!h) return false;
    var vfs = "";
    try {
      // prefer the concrete backend path; strip a vfs:// scheme for the ?vfs= value
      vfs = String(path || "").replace(/^vfs:\/\//i, "");
    } catch (e) {}
    var url = String(h.url);
    if (url.indexOf("{vfs}") >= 0 || url.indexOf("{line}") >= 0) {
      url = url.replace(/\{vfs\}/g, encodeURIComponent(vfs))
               .replace(/\{line\}/g, String(line > 0 ? line : ""));
    } else {
      url += (url.indexOf("?") >= 0 ? "&" : "?") + "vfs=" + encodeURIComponent(vfs)
             + (line > 0 ? ("&line=" + line) : "");
    }
    try {
      window.open(url, "_blank", "noopener");
      try { status("opened in " + (h.label || h.app || "its app")); } catch (e) {}
      return true;
    } catch (e) { return false; }
  }

  function _ragOpen(rel, path, line) {
    if (!rel && !path) return;
    var _ln = parseInt(line || 0, 10);
    var _lnq = (isFinite(_ln) && _ln > 0) ? ("&line=" + _ln) : "";
    // #13: if the hit's file has a DECLARED file_handler with action:"preview"
    // and an app page (url), open THAT app's view instead of the workspace
    // previewer — e.g. a notebook/parquet file opens its own app. Data-driven
    // off the workspace_surfaces catalog (state._wfSurfaces); falls through to
    // the normal tree-reveal / previewer when no preview handler matches.
    try {
      if (_openViaPreviewHandler(rel || path, path, _ln)) return;
    } catch (e) {}
    var base = "";
    try { base = state.workspacePath || workspaceRoot() || ""; } catch (e) {}
    var norm = function (s) { return String(s || "").replace(/\\/g, "/").replace(/\/+$/, ""); };
    var nb = norm(base), np = norm(path);
    if (np && nb && np.toLowerCase().indexOf(nb.toLowerCase() + "/") === 0) {
      if (_ln > 0) { try { state._deepLinkLine = _ln; } catch (e) {} }
      try { _revealInWorkspaceTree(np); } catch (e) {}
      return;
    }
    if (np && (/^vfs:\/\//i.test(np) || /^([A-Za-z]:\/|\/)/.test(np))) {
      if (_ln > 0) { try { state._deepLinkLine = _ln; } catch (e) {} }
      // #60: route the deep-link open through the SHARED AppUIWorkspaceNav.open
      // (same-page) so the ?vfs= building lives in ONE place; fall back to the
      // hand-built URL if the shared helper isn't present.
      if (window.AppUIWorkspaceNav && AppUIWorkspaceNav.open) {
        AppUIWorkspaceNav.open({ vfs: np, line: _ln });
        return;
      }
      window.open(location.pathname + "?vfs=" + encodeURIComponent(np.replace(/^vfs:\/\//i, "")) + _lnq, "_blank", "noopener");
      return;
    }
    if (!base) { try { status("open a workspace first"); } catch (e) {} return; }
    if (_ln > 0) { try { state._deepLinkLine = _ln; } catch (e) {} }
    try { _revealInWorkspaceTree(nb + "/" + rel); } catch (e) {}
  }

  // ====================== Ask (conversational RAG assistant) ===============
  // A multi-turn assistant tab that mounts the knowledge/workspace_rag chat
  // profile. Its scope exposes workspace_rag.semantic_search as a TOOL, so the
  // model RETRIEVES from THIS workspace on demand and answers grounded + cited
  // (agentic RAG). context() tells the model which workspace is active so it
  // calls the tool with the right workspace (or omits it for the current one).
