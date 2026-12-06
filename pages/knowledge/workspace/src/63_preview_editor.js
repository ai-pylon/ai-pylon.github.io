  // Per-preview source buffer and editor lifecycle, including live save/render.
  function _createPreviewSourceEditor({ srcEl, name, path, state, isOffice,
    loadCodeMirror, _cmMode, previewFile, downloadRemote, jpost, sshUrl,
    getLayout, getPreviewer, renderPreview, bindSlideSync }) {
    // SOURCE pane via CodeMirror (vendored from file_storage) — real editor with
    // line numbers, wrapping, and syntax mode. Falls back to a <pre> if CM can't
    // load. The source text is cached so switching previewer doesn't re-fetch.
    var _cm = null, _srcText = null, _dirty = false;
    // Reflect unsaved edits: the Save button shows a ● dot + "accent" when the
    // editor content diverges from the last-saved text. Now that the editor is
    // writable-by-default, this prevents silent loss (the user can SEE there are
    // unsaved changes, and a tab close/switch warns — see _contentTabs).
    function _setDirty(on) {
      _dirty = !!on;
      var sb = document.getElementById("ws-save");
      if (sb) { sb.textContent = _dirty ? "💾 Save ●" : "💾 Save"; sb.classList.toggle("ws-dirty", _dirty); }
      // Record on the active tab's record so the tab manager can warn on close.
      try { if (state._contentTabs && state._contentTabs.setDirty) state._contentTabs.setDirty(path, _dirty); } catch (e) {}
    }
    function _looksBinary(s) {
      // Heuristic: a NUL byte, or >10% non-printable (excluding tab/nl/cr) in the
      // first 4KB → treat as binary (a no-extension pptx/docx/pdf/etc.).
      if (!s) return false;
      var n = Math.min(s.length, 4096), bad = 0;
      for (var i = 0; i < n; i++) {
        var c = s.charCodeAt(i);
        if (c === 0) return true;
        if (c < 9 || (c > 13 && c < 32) || c === 0xFFFD) bad++;
      }
      return n > 0 && (bad / n) > 0.10;
    }
    function showSource(txt, truncated, force) {
      if (!srcEl) return;
      // A file with no/unknown extension is assumed "text" — but its CONTENT may
      // be BINARY (a pptx/docx/pdf without an extension). Don't dump raw bytes
      // into the editor; show a placeholder + "Show anyway" (and "Open with"
      // which can route it to the office/sysdoc previewer).
      if (!force && _looksBinary(txt)) {
        _srcText = "";
        srcEl.innerHTML =
          '<div style="padding:24px;text-align:center;color:var(--text-muted,#aaa)">' +
            '<div style="font-size:32px;margin-bottom:8px">\uD83D\uDCE6</div>' +
            '<div style="font-size:13px;margin-bottom:4px">This looks like a <b>binary file</b>.</div>' +
            '<div style="font-size:11px;margin-bottom:14px">No extension was detected, so it opened as text. ' +
              'If it\u2019s a document, use <b>Open with \u25BE</b> to view it, or download it.</div>' +
            '<button id="ws-open-with" class="ai-btn" style="font-size:12px;margin-right:6px">\uD83D\uDCC4 Open with: Document</button>' +
            '<button id="ws-show-anyway" class="ai-btn" style="font-size:12px;margin-right:6px">Show anyway (as text)</button>' +
            '<button id="ws-bin-dl" class="ai-btn" style="font-size:12px">\u2B07 Download</button>' +
          '</div>';
        var ow = srcEl.querySelector("#ws-open-with");
        if (ow) ow.onclick = function () {
          // Route THIS file through the sysdoc converter (office/pdf) even though
          // its extension is missing: pin the force flag to this path, clear the
          // open-coalesce guard, and re-preview.
          try {
            state._forceSysdocPath = path;
            state._lastPreviewPath = null; state._lastPreviewAt = 0;
            if (window.AppUI && AppUI.toast) AppUI.toast("Opening as a document…", "info");
            previewFile(name, path);
          } catch (e) {}
        };
        var sa = srcEl.querySelector("#ws-show-anyway");
        if (sa) sa.onclick = function () { showSource(txt, truncated, true); };
        var bd = srcEl.querySelector("#ws-bin-dl");
        if (bd) bd.onclick = function () { try { downloadRemote(name, path); } catch (e) {} };
        return;
      }
      _srcText = txt || "";
      var full = _srcText + (truncated ? "\n\n… (truncated)" : "");
      loadCodeMirror(name).then(function () {
        if (!window.CodeMirror) throw new Error("no CM");
        srcEl.innerHTML = "";
        _cm = window.CodeMirror(srcEl, {
          value: full, mode: _cmMode(name), lineNumbers: true, lineWrapping: true,
          // viewportMargin was Infinity, which forces CodeMirror to render the
          // ENTIRE document up-front — a big source file then causes a multi-
          // hundred-ms forced reflow + rAF jank on open ([Violation] warnings).
          // A bounded margin renders only the visible viewport + N lines, so open
          // is fast and scrolling stays smooth (CodeMirror virtualizes the rest).
          readOnly: false, viewportMargin: 120
        });
        srcEl.style.fontSize = "12px";
        // Mark dirty whenever the buffer diverges from the saved text, and —
        // the live edit->render feature — DEBOUNCE a save+re-render so editing
        // the source updates the preview without a manual Save. 900ms after the
        // last keystroke: write the file, bust the cached preview, re-render the
        // rendered pane (same path the Save button uses).
        var _liveTimer = null;
        function _liveSaveRender() {
          try {
            if (!_cm) return;
            var txt = _cm.getValue() || "";
            if (txt === (_srcText || "")) return;   // nothing changed since last save
            jpost("/v1/vfs/write", { url: sshUrl(path), content: txt }).then(function (r) {
              if (r.ok && r.j && r.j.ok) {
                _srcText = txt;
                _setDirty(false);
                // PERF: when only the SOURCE pane is visible there is nothing to
                // re-render — the (possibly expensive, convert-zip) render is
                // pointless. We still SAVE above; just skip the render. The
                // rendered pane re-renders on the next layout switch.
                var _mode = getLayout();
                if (_mode === "source") return;
                try { state._prevCache = state._prevCache || {}; delete state._prevCache[sshUrl(path)]; } catch (e) {}
                try { renderPreview(); } catch (e) {}
              }
            }).catch(function () { /* transient; next keystroke retries */ });
          } catch (e) { /* best-effort */ }
        }
        // PERF: debounce is format-aware. The sysdoc converter path (marp/office/
        // template docs) is a full-document convert round-trip (seconds); plain
        // markdown/text renders client-side (cheap). A longer pause for the
        // expensive path avoids re-converting the whole deck on every keystroke
        // burst; cheap renders stay snappy.
        function _liveDelay() {
          try {
            var pv = getPreviewer();
            if (pv === "sysdoc" || isOffice) return 1800;   // convert round-trip
          } catch (e) {}
          return 900;   // client-side markdown/text
        }
        _cm.on("change", function () {
          try { _setDirty((_cm.getValue() || "") !== (_srcText || "")); } catch (e) {}
          if (_liveTimer) clearTimeout(_liveTimer);
          _liveTimer = setTimeout(_liveSaveRender, _liveDelay());
        });
        // Bind the editor→slide scroll sync NOW that the editor exists. The
        // preview may have mounted (and called _slideSync.attach()) BEFORE this
        // async editor init, so attach()'s _bindEditor() would have bailed on a
        // null _cm; bind here so the cursor handler is always wired.
        try { bindSlideSync(); } catch (e) {}
        // Fill the pane (CM defaults to a fixed 300px box with its OWN
        // horizontal scroller; with lineWrapping on, sizing it to the pane
        // removes the spurious horizontal scrollbar and the short box).
        try { _cm.setSize("100%", "100%"); _cm.refresh(); } catch (e) {}
      }).catch(function () {
        var pre = document.createElement("pre");
        pre.style.cssText = "white-space:pre-wrap;font-size:12px;line-height:1.5;padding:10px;margin:0";
        pre.textContent = full; srcEl.innerHTML = ""; srcEl.appendChild(pre);
      });
    }
    return { showSource: showSource, setDirty: _setDirty,
      get editor() { return _cm; }, get text() { return _srcText; },
      set text(value) { _srcText = value; }, get dirty() { return _dirty; } };
  }
