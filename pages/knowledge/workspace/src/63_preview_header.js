  // Per-file preview header actions and source/preview pane resizing.
  function _bindPreviewHeader({ name, path, ext, isOffice, isImage, curPrev, box, host, srcEl, state, attachToChat, sshUrl, downloadRemote, _stripVfs, _urlParam, status, openWithMenu, documentDetailsDialog, _rendererOpts, renderersDialog, previewFile, _injectRefBadge, getSource }) {
    var ask = document.getElementById("ws-ask-this");
    if (ask) ask.onclick = function (e) { e.preventDefault(); attachToChat(sshUrl(path), name); };
    var dl = document.getElementById("ws-dl");
    if (dl) dl.onclick = function (e) { e.preventDefault(); downloadRemote(name, path); };
    var pop = document.getElementById("ws-popout");
    if (pop) pop.onclick = function (e) {
      e.preventDefault();
      // Open THIS file in a NEW browser tab in FOCUS mode (?focus=1) — a fresh
      // page load that shows ONLY the rendered content (shell chrome hidden).
      try {
        var u = new URL(window.location.href);
        u.search = "";
        // Single canonical deep link: ?vfs=vfs://{transport}://host/path (full
        // protocol kept — round-trips unambiguously + always shows the scheme).
        u.searchParams.set("vfs", _stripVfs(sshUrl(path)));
        u.searchParams.set("focus", "1");                            // content-only view
        ["template_file", "previewer", "layout", "show_hidden", "slide"].forEach(function (k) {
          var v = _urlParam(k); if (v) u.searchParams.set(k, v);
        });
        window.open(u.pathname + u.search.replace(/%2F/gi, "/").replace(/%3A/gi, ":"), "_blank", "noopener");
      } catch (ex) { status("could not open a new tab: " + (ex.message || ex), true); }
    };
    var ow = document.getElementById("ws-openwith");
    if (ow) ow.onclick = function (e) { e.preventDefault(); openWithMenu(name, path, ext, isOffice, isImage, ow, getSource()); };
    var info = document.getElementById("ws-info");
    if (info) info.onclick = function (e) {
      e.preventDefault();
      documentDetailsDialog(name, path, ext, {
        isOffice: isOffice, isImage: isImage, previewer: curPrev, box: box,
        srcText: function () { return getSource(); }   // source text (text/md files) for line/word counts
      });
    };
    // Preview-options (⚙) → the renderers/preview-prefs dialog. After the dialog
    // changes the show-hidden option, re-open THIS file so the new option applies.
    var popt = document.getElementById("ws-prevopts");
    if (popt) popt.onclick = function (e) {
      e.preventDefault();
      var _hiddenBefore = !!_rendererOpts().show_hidden;
      try { renderersDialog("opts"); } catch (err) {}   // ⚙ button → Rendering options tab
      // Re-apply on dialog close if the show-hidden option changed (it affects
      // the current render). Poll briefly for the option flip, then re-preview.
      var _tries = 0;
      var _iv = setInterval(function () {
        _tries++;
        if (!!_rendererOpts().show_hidden !== _hiddenBefore) {
          clearInterval(_iv);
          state._lastPreviewPath = null;   // bypass the dup-open coalesce
          try { previewFile(name, path); } catch (e2) {}
        } else if (_tries > 60) { clearInterval(_iv); }   // ~30s cap
      }, 500);
    };

    // If this file is an INDIRECT reference node (its content lives at a remote
    // origin, cached in the workspace), surface a source badge + ↻ Refresh in the
    // header. Non-blocking + best-effort — never delays the preview.
    try { _injectRefBadge(name, path); } catch (e) { /* best-effort */ }

    // Draggable resizer between source + preview (persists the split %).
    var rez = host.querySelector("#ws-resizer");
    if (rez && srcEl) {
      if (window.AppUIPointerGesture && window.AppUIPointerGesture.bindPercentage) {
        window.AppUIPointerGesture.bindPercentage(rez, {
          container: function () { return host.querySelector("#ws-split"); }, min: 15, max: 85,
          onResize: function (pct) { srcEl.style.width = pct + "%"; state._prevSplit = pct; }
        });
      } else {
      rez.onmousedown = function (e) {
        e.preventDefault();
        var split = host.querySelector("#ws-split"); var rect = split.getBoundingClientRect();
        function mv(ev) {
          var pct = Math.min(85, Math.max(15, ((ev.clientX - rect.left) / rect.width) * 100));
          srcEl.style.width = pct + "%"; state._prevSplit = pct;
        }
        function up() { document.removeEventListener("mousemove", mv); document.removeEventListener("mouseup", up); }
        document.addEventListener("mousemove", mv); document.addEventListener("mouseup", up);
      };
      }
    }

  }
