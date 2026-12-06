    var prevKey = sshUrl(path);
    state._prevCache = state._prevCache || {};
    var prior = state._prevCache[prevKey];

    // previewFile() can be invoked more than once for the SAME open (?wpath=
    // URL param, tree-selection, last-visited restore). To avoid 3 concurrent
    // SSE streams racing, ABORT any previous preview stream before starting the
    // new one. (A sticky "busy" guard risked leaving the preview stuck on
    // "Loading…", so we simply supersede: last open wins.)
    try { if (state._prevES) { state._prevES.close(); state._prevES = null; } } catch (e) {}
    state._prevStreamKey = prevKey;

    // ARCHIVE (zip-family) / BINARY: no conversion, no source editor — render
    // the chosen previewer directly. Now supports a CHOICE (e.g. a .pylondb as
    // PylonDB vs SQLite vs Raw) via the ws-prevsel dropdown; switching re-renders
    // through the registry and pins ?previewer= for a shareable link.
    if (isArchive) {
      var _asel = document.getElementById("ws-prevsel");
      if (_asel) _asel.onchange = function () {
        try { if (typeof _setUrlParam === "function") _setUrlParam("previewer", _asel.value); } catch (e) {}
        try { renderWith(_asel.value); } catch (e) {}
      };
      renderWith(curPrev || _archivePrev || "zip");
      return;
    }

    // MEDIA (audio/video): preview-only, rendered DIRECTLY (no /v1/vfs/read text
    // load, no /v1/vfs/preview convert) — stream the bytes into a native player.
    // This is the fix for ".m4a tried to load as binary/text": media never hits
    // the text/raw path now.
    if (isMedia) {
      try { showMediaUrl(path, ext); } catch (e) { fail("Error: " + e.message); }
      return;
    }

    // STREAMING preview for office/pdf BINARIES (no editable source): mount each
    // page the instant it arrives over SSE so a large doc paints progressively
    // instead of waiting for the whole HTML. Falls back to the buffered fetch
    // below on any stream error. (Text-backed decks keep the buffered path so
    // their source pane + renderer dropdown still work.)
    // Office files: when the chosen previewer is a registered NON-sysdoc binary
    // previewer (e.g. SheetJS "xlsx" for a spreadsheet, pdf.js for a PDF), render
    // through it instead of the sysdoc convert stream. Lets .xlsm/.xlsb/.pdf open
    // in their dedicated viewer; sysdoc stays the fallback/choice.
    if (isOffice && !isText && curPrev && curPrev !== "sysdoc") {
      try {
        var _opPlugin = _plugin(curPrev);
        if (_opPlugin && typeof _resolveRenderer === "function") {
          // Wire the dropdown so switching re-renders through the registry.
          var _ops = document.getElementById("ws-prevsel");
          if (_ops) _ops.onchange = function () { try { renderWith(_ops.value); } catch (e) {} };
          renderWith(curPrev);
          return;
        }
      } catch (e) { /* fall through to the sysdoc stream */ }
    }
    // EMAIL (.msg/.rtf) is a SINGLE flowing HTML "page" (not paginated), so the
    // SSE stream delivers it as ONE multi-MB `data:` event — which browsers
    // parse pathologically slowly (measured ~14s stall for a 3.9MB email event),
    // while the plain buffered fetch returns the same HTML in ~1s. So skip the
    // stream for email and use the buffered path below; keep streaming for the
    // truly paginated office/pdf formats where per-page SSE pays off.
    var _bufferedPreview = _createBufferedDocumentPreview({ prior, fetch, api, prevKey, _rendererOpts, showDocHtml, isText, jpostDedup, sshUrl, path, jget, _renderFetchNow, _lastVisitKey, state, fail, name, _PREVIEWER_LABELS, showImageUrl, ext, _rememberPreviewer, showSource, renderWith, _plugin, _sniffUpgrade, prevSel, _sniffReoffer,
      getPreviewer: function () { return curPrev; }, setPreviewer: function (value) { curPrev = value; } });
    if (_tryStreamDocumentPreview({ name, isOffice, isText, isHtmlDoc, state, api, prevKey, _rendererOpts, box, _installPreviewImgRetry, _loadingHtml, esc, showDocHtml, _bufferedPreview, fail })) return;
    _bufferedPreview();

  }

