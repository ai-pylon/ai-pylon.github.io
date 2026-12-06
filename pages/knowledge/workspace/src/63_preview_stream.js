  // SSE document preview lifecycle. Returns true when it owns rendering.
  function _tryStreamDocumentPreview({ name, isOffice, isText, isHtmlDoc, state, api, prevKey, _rendererOpts, box, _installPreviewImgRetry, _loadingHtml, esc, showDocHtml, _bufferedPreview, fail }) {
    var _isEmailDoc = /\.(msg|rtf|eml)$/i.test(name);
    if (((isOffice && !isText) || isHtmlDoc) && !_isEmailDoc && window.EventSource) {
      var _streamed = false, _pages = [], _head = "", _es = null, _name = name;
      try {
        // No &user= — the local://<scope>/ URL already encodes the account/
        // scope (guest/common/owner), and the server resolves identity from the
        // session; a redundant user= leaked the name into the URL and desynced
        // guest-scope resolution when not connected.
        _es = new EventSource(api("/v1/ws/preview/stream") + "?url=" + encodeURIComponent(prevKey) +
          (_rendererOpts().show_hidden ? "&show_hidden=1" : ""), { withCredentials: true });
      } catch (e) { _es = null; }
      if (_es) {
        state._prevES = _es;            // active stream (closed by a later open)
        // INCREMENTAL STREAMING: mount each page the instant its `page` event
        // arrives, via renderSysdocHtmlStream — pages appear ONE BY ONE as the
        // converter produces them. This is blink-free: the stream renderer
        // builds the host once and APPENDS each page shell without re-rendering
        // the pages already mounted (the old buffer-then-mount-once path existed
        // only because the previous code re-rendered the whole growing set per
        // event, which blinked). We still accumulate _pages so the complete HTML
        // can be cached for an instant re-open. Falls back to the buffered mount
        // if the stream renderer isn't available.
        var _stream = null;             // the live renderSysdocHtmlStream handle
        var _canStream = (typeof window.renderSysdocHtmlStream === "function");
        var _mounted = false;           // have we finalized the mount?
        var _pageCount = 0;             // total pages (from the meta event)
        function _reserveHeight() {
          // Height reservation for the BUFFERED fallback only; the stream
          // renderer manages its own spacer. No-op once streaming is active.
          if (!box || !_pageCount || _stream) return;
          var inner = box.querySelector('.fs-doc') || box.querySelector('#fs-doc-reserve');
          if (!inner) { inner = document.createElement('div'); inner.id = 'fs-doc-reserve'; box.appendChild(inner); }
          var mounted = box.querySelector('.fs-doc-page, [data-pi], .page');
          var per = mounted ? Math.round(mounted.getBoundingClientRect().height) : 0;
          if (per > 1) inner.style.minHeight = (_pageCount * (per + 8)) + 'px';
          else { var w = box.getBoundingClientRect().width || 800; inner.style.minHeight = Math.round(_pageCount * (w * 1.3 + 8)) + 'px'; }
        }
        function _ensureStream() {
          if (_stream || !_canStream || !box) return _stream;
          try { _stream = window.renderSysdocHtmlStream(box, _head, _pageCount || 0); }
          catch (e) { _stream = null; _canStream = false; }
          if (_stream) {
            // Streamed decks are paginated → grey "desk" surface behind pages.
            try { box.style.background = "var(--bg-elevated,#313338)"; } catch (e) {}
            // Pages now mount LAZILY (IntersectionObserver) on this path too, so
            // a page's images can be requested a beat before their write lands —
            // install the delegated retry handler on the box (it was previously
            // only wired on the buffered showDocHtml path).
            try { _installPreviewImgRetry(box); } catch (e) {}
          }
          return _stream;
        }
        function _progress() {
          // Only show the progress line BEFORE the first page is appended (and
          // only when we can't stream — the streamed path shows pages directly).
          if (!box || _mounted || _stream || _pages.length) return;
          var tot = _pageCount || 0;
          box.innerHTML = _loadingHtml("Rendering " + esc(_name) +
            (tot ? (" — " + tot + " page" + (tot === 1 ? "" : "s")) : "") + "…");
        }
        // STREAM PROGRESS overlay: a thin bar + "page N / total" pinned to the
        // top of the preview, so a FAST stream (e.g. a pre-converted .htm whose
        // 148 pages arrive in <1s) still reads as a visible, progressive render
        // instead of appearing all-at-once. Updated per `page`, removed on done.
        var _progEl = null, _progBar = null, _progTxt = null;
        function _ensureProgressBar() {
          if (_progEl || !box) return _progEl;
          try {
            // The box is the scroll container; a sticky bar rides the top edge.
            if (getComputedStyle(box).position === "static") box.style.position = "relative";
            _progEl = document.createElement("div");
            _progEl.className = "ws-stream-prog";
            _progEl.style.cssText =
              "position:sticky;top:0;left:0;right:0;z-index:5;display:flex;align-items:center;gap:8px;" +
              "padding:4px 10px;font-size:11px;color:var(--text-muted,#9aa0a6);" +
              "background:color-mix(in srgb,var(--bg-elevated,#313338) 88%,transparent);" +
              "backdrop-filter:blur(2px);border-bottom:1px solid var(--border,#3f4147)";
            var track = document.createElement("div");
            track.style.cssText = "flex:1;height:3px;border-radius:2px;background:var(--border,#3f4147);overflow:hidden";
            _progBar = document.createElement("div");
            _progBar.style.cssText = "height:100%;width:0%;background:var(--accent,#5865f2);transition:width .12s linear";
            track.appendChild(_progBar);
            _progTxt = document.createElement("span");
            _progTxt.style.cssText = "flex:0 0 auto;font-variant-numeric:tabular-nums";
            _progEl.appendChild(track);
            _progEl.appendChild(_progTxt);
            // Prepend so it sits above the mounted pages within the scroller.
            box.insertBefore(_progEl, box.firstChild);
          } catch (e) { _progEl = null; }
          return _progEl;
        }
        function _updateProgress(n) {
          var tot = _pageCount || 0;
          if (!_ensureProgressBar()) return;
          var pct = tot ? Math.min(100, Math.round((n / tot) * 100)) : 0;
          if (_progBar) _progBar.style.width = (tot ? pct : 100) + "%";
          if (_progTxt) _progTxt.textContent = tot
            ? ("Rendering page " + n + " / " + tot)
            : ("Rendering page " + n + "…");
        }
        function _removeProgress() {
          try { if (_progEl && _progEl.parentNode) _progEl.parentNode.removeChild(_progEl); } catch (e) {}
          _progEl = _progBar = _progTxt = null;
        }

        function _mountFinal() {
          _removeProgress();   // stream finished → drop the progress bar
          // Buffered fallback (no stream renderer, or stream produced nothing):
          // mount the complete deck once. When streaming WAS used, the pages are
          // already on screen; just finalize fit + cache the full html.
          var full = "<!doctype html><html><head>" + _head + "</head><body>" + _pages.join("\n") + "</body></html>";
          state._prevCache[prevKey] = { html: full };
          if (_stream) { try { _stream.done(); } catch (e) {} _mounted = true; return; }
          if (_mounted) return;
          showDocHtml(full);
          _mounted = true;
          setTimeout(function () { _reserveHeight(); }, 0);
        }
        _es.addEventListener("meta", function (ev) {
          try {
            var d = JSON.parse(ev.data);
            _head = d.head || ""; _name = d.name || _name;
            _pageCount = (typeof d.pages === "number" && d.pages > 0) ? d.pages : 0;
            // Build the stream renderer up front so page 1 mounts immediately.
            if (_canStream) { _ensureStream(); } else { _reserveHeight(); _progress(); }
          } catch (e) {}
        });
        _es.addEventListener("page", function (ev) {
          try {
            var d = JSON.parse(ev.data);
            if (d && d.html != null) {
              _pages.push(d.html); _streamed = true;
              if (_canStream) {
                var s = _ensureStream();
                if (s) { try { s.addPage(d.html); } catch (e) {} }
                else _progress();
              } else { _progress(); }
              _updateProgress(_pages.length);   // visible staged-reveal feedback
            }
          } catch (e) {}
        });
        _es.addEventListener("done", function (ev) {
          _es.close();
          if (state._prevES === _es) state._prevES = null;
          if (_streamed) {
            _mountFinal();      // single mount of the complete deck — no blink
          } else {
            _bufferedPreview(); // nothing streamed → fall back
          }
        });
        _es.addEventListener("error", function (ev) {
          _es.close();
          if (state._prevES === _es) state._prevES = null;
          _removeProgress();
          // A SERVER-SENT `event: error` carries a JSON payload (ev.data); a raw
          // transport drop does not. If the server tagged converter_down, show
          // the actionable "start the converter" message directly — the buffered
          // fallback would just re-hit the same down converter and fail again.
          var _ed = null;
          try { _ed = ev && ev.data ? JSON.parse(ev.data) : null; } catch (e) { _ed = null; }
          if (_ed && _ed.converter_down) {
            try {
              fail((_ed.error || "converter not running") +
                   " — start the sysdoc_editor converter, then reopen this file.");
            } catch (e) {}
            return;
          }
          // Pages streamed but errored before `done` → mount what we have (don't
          // lose a nearly-complete render); nothing streamed → buffered fallback.
          if (_streamed && !_mounted) _mountFinal();
          else if (!_streamed) _bufferedPreview();
        });
        return true;   // streaming path owns the render
      }
    }
    return false;
  }
