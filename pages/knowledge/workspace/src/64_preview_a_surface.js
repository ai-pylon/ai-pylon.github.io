    var host = _contentBody() || state._contentHost || document.querySelector("#app-content");
    if (!host) return;
    // CONTENT TABS: multiple open files live as tabs across the top of the
    // content area; each previewFile opens/activates a tab for its path and
    // renders into the tab BODY (not #app-content directly). Switching tabs
    // re-previews that file (cheap — the office preview is server-cached). This
    // reuses the single-preview path unchanged; the manager only redirects host
    // to a body div below the tab bar. Falls back to the raw host if the tab
    // framework isn't available.
    try {
      var _tb = _contentTabs.ensure(host);
      // Always record the open file (openTab sets _current for the Opened panel)
      // — even when the visual tab strip is OFF (ensure() → null). Only redirect
      // the render host to the tab body when a tab UI actually exists. Without
      // this, a DIRECT URL visit with File tabs off never recorded the file, so
      // the Opened panel stayed empty (the reported case).
      _contentTabs.openTab(name, path);
      if (_tb) { host = _tb.body; }
    } catch (e) { /* fall back to the raw content host */ }
    if (!host) return;
    var { ext, isOffice, isImage, isMedia, isArchive, isText, isHtmlDoc, splitPct, apps, curPrev, _layoutPref } = _resolvePreviewSelection({
      name, state, _archivePreviewerFor, _applicablePreviewers, _applicableBinary, _urlParam, _previewerFor, readStoredLayout: function (key) { return localStorage.getItem(key); }
    });
    var _surface = _mountPreviewSurface({ name, path, state, host, _tb, _contentBody, _contentTabs, isText, isOffice, isArchive, apps, curPrev, _layoutPref, splitPct, esc, _PREVIEWER_LABELS, backendLabel, _loadingHtml });
    host = _surface.host;
    var box = _surface.box, srcEl = _surface.srcEl;
    _bindPreviewHeader({ name, path, ext, isOffice, isImage, curPrev, box, host, srcEl, state, attachToChat, sshUrl, downloadRemote, _stripVfs, _urlParam, status, openWithMenu, documentDetailsDialog, _rendererOpts, renderersDialog, previewFile, _injectRefBadge,
      getSource: function () { return _sourceEditor.text; }
    });

    var _sourceEditor = _createPreviewSourceEditor({
      srcEl: srcEl, name: name, path: path, state: state, isOffice: isOffice,
      loadCodeMirror: loadCodeMirror, _cmMode: _cmMode, previewFile: previewFile,
      downloadRemote: downloadRemote, jpost: jpost, sshUrl: sshUrl,
      getLayout: function () { return (layoutSel && layoutSel.value) || _layoutPref || "split"; },
      getPreviewer: function () { return (prevSel && prevSel.value) || curPrev || ""; },
      renderPreview: function () { if (prevSel) renderWith(prevSel.value); else renderWith(curPrev); },
      bindSlideSync: function () { if (_slideSync && _slideSync.bindEditor) _slideSync.bindEditor(); },
    });
    var showSource = _sourceEditor.showSource;

    // ===== EDITOR ↔ SLIDE SCROLL SYNC + ?slide= RESUME =====================
    // Self-contained controller: maps editor cursor/scroll line → slide index
    // (slides split on marp `---` separators), scrolls the preview to the
    // matching .fs-doc-page[data-pi], tracks the ACTIVE slide back into the URL
    // (?slide=N, 1-based) for deep-link/resume, and (when the scroll_sync option
    // is on) drives the preview from editor movement. Guarded against feedback
    // loops. Slide-in-URL + resume are ALWAYS active; the editor→preview drive
    // is gated behind the scroll_sync rendering option.
    var _slideSync = _createPreviewSlideSync({
      box: box,
      getEditor: function () { return _sourceEditor.editor; },
      getSource: function () { return _sourceEditor.text; },
      readOptions: function () { return _previewerOpts("sysdoc"); },
      getUrlParam: _urlParam,
      setUrlParam: _setUrlParam,
    });

    // Left/Right arrow keys navigate slides (prev/next) in the preview. Ignored
    // when the user is typing in the SOURCE editor or a form field (so arrows
    // still move the text cursor there) — only active when focus is in the
    // preview pane or the page body, and only for sysdoc (paged) decks.
    // Publish THIS render's controller + box so the single global key handler
    // always drives the CURRENT preview (not a stale closure from a prior file).
    window.__rwsActivePreview = { sync: _slideSync, box: box };

    (function _bindSlideKeys() {
      if (window.__rwsSlideKeysBound) return;
      window.__rwsSlideKeysBound = true;
      document.addEventListener("keydown", function (ev) {
        if (ev.key !== "ArrowLeft" && ev.key !== "ArrowRight") return;
        if (ev.ctrlKey || ev.altKey || ev.metaKey) return;
        var t = ev.target;
        // Don't hijack arrows while editing text / in the CodeMirror editor.
        if (t && (t.closest && t.closest(".CodeMirror") || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return;
        var ap = window.__rwsActivePreview;
        if (!ap || !ap.box || !ap.box.querySelector(".fs-doc-page")) return;   // only a mounted paged preview
        ev.preventDefault();
        try { ap.sync.navigate(ev.key === "ArrowRight" ? 1 : -1); } catch (e) {}
      });
    })();

