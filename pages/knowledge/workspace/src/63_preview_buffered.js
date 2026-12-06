  // Buffered document/source loading with cache validation and renderer routing.
  function _createBufferedDocumentPreview({ prior, fetch, api, prevKey, _rendererOpts, showDocHtml, isText, jpostDedup, sshUrl, path, jget, _renderFetchNow, _lastVisitKey, state, fail, name, _PREVIEWER_LABELS, showImageUrl, ext, _rememberPreviewer, showSource, renderWith, _plugin, _sniffUpgrade, prevSel, _sniffReoffer, getPreviewer, setPreviewer }) {
    function _bufferedPreview() {
    var _h = { "Content-Type": "application/json" };
    if (prior && prior.etag) _h["If-None-Match"] = prior.etag;
    fetch(api("/v1/vfs/preview"), { method: "POST", credentials: "same-origin",
        headers: _h, body: JSON.stringify({ url: prevKey, show_hidden: !!_rendererOpts().show_hidden }) })
      .then(function (resp) {
        if (resp.status === 304 && prior && prior.html) {
          showDocHtml(prior.html);
          // Text-backed deck (marp): still show the original source alongside.
          if (isText) {
            jpostDedup("/v1/vfs/read", { url: sshUrl(path) }).then(function (t) {
              if (t.ok && t.j.ok) showSource(t.j.text, t.j.truncated);
            }).catch(function () {});
          }
          return null;
        }
        var etag = resp.headers.get("ETag");
        return resp.json().then(function (j) { return { ok: resp.ok, status: resp.status, j: j, etag: etag }; });
      })
      .then(function (r) {
      if (r === null) return;   // 304 handled (office)
      // The file no longer exists (404) — almost always a STALE route-restore
      // (the last-visited file was removed/moved since). Don't surface a raw
      // error or spam the console: drop the stale last-visited pointer so it
      // won't re-open next load, and show a benign note.
      if (r.status === 404 || (r.j && (r.j.missing || (r.j.ok === false && /no such|not found|does not exist/i.test(r.j.error || ""))))) {
        // Before declaring the file gone, check whether this path is an
        // UNFETCHED REFERENCE node (e.g. an docstore/http/wiki source that was
        // IMPORTED but never downloaded — typically because no credential was
        // available at import time). Such a node has no bytes on disk, so the
        // read 404s — but it isn't "gone", it just needs a fetch. Offer
        // "Fetch now" (uses the stored credential via add-source) instead of the
        // misleading "no longer exists".
        var _FETCHABLE = { [_docKind()]: 1, http: 1, wiki: 1, gitlab: 1, gerrit: 1, fpt: 1 };
        // Reuse prevKey — the SAME url the preview POST already used successfully
        // — rather than re-deriving via sshUrl(path) (which, for a remote-host
        // Windows-drive path, could emit a malformed vfs://host⟨no-sep⟩C:/… url
        // → a 502 on /v1/vfs/stat). A failed/omitted probe just falls through to
        // the benign "no longer exists" note (the .catch below).
        var _statUrl = prevKey || sshUrl(path);
        jget("/v1/vfs/stat?url=" + encodeURIComponent(_statUrl)).then(function (sr) {
          var sj = (sr && sr.j) || {};
          var rk = sj.ref && sj.ref_kind;
          var origin = sj.ref_target || sj.ref_origin || "";
          if (rk && _FETCHABLE[rk] && origin) {
            _renderFetchNow(rk, origin);
          } else {
            try { if (localStorage.getItem(_lastVisitKey()) === String(path)) localStorage.removeItem(_lastVisitKey()); } catch (e) {}
            try { if (state._lastPreviewPath === path) state._lastPreviewPath = null; } catch (e) {}
            try { fail("This file no longer exists in the workspace."); } catch (e) {}
          }
        }).catch(function () {
          try { fail("This file no longer exists in the workspace."); } catch (e) {}
        });
        return;
      }
      if ((!r.ok || !r.j.ok) && r.j && r.j.kind === "office") {
        // #1 Converter DAEMON DOWN (returned 200 + converter_down by the server):
        // this isn't a bad file — the sysdoc converter service just isn't
        // running. Give the exact fix instead of a generic "couldn't render".
        if (r.j.converter_down) {
          var _av = r.j.alt === "spreadsheet" ? "the ▾ Spreadsheet view"
                  : (r.j.alt === "pdf" ? "the ▾ PDF view" : null);
          fail("The document converter isn't running, so this file can't be rendered yet. "
            + "Start the sysdoc converter (apps manager ▸ sysdoc_editor), then reopen"
            + (_av ? (" — or use " + _av + " from the ▾ previewer menu now") : "")
            + ". You can also Download the original.");
          return;
        }
        if (r.j.converter_unsupported) {
          var _au = r.j.alt === "spreadsheet" ? "the ▾ Spreadsheet view"
                  : (r.j.alt === "pdf" ? "the ▾ PDF view" : null);
          fail("The converter can't render this file type directly"
            + (_au ? (" — use " + _au + " from the ▾ previewer menu") : "")
            + ", or Download the original.");
          return;
        }
        var _alt = /\.(xls[xmb]?|xlt[xm]|ods)$/i.test(name) ? "the ▾ Spreadsheet view"
                 : (/\.pdf$/i.test(name) ? "the ▾ PDF view" : null);
        fail("The converter couldn't render this file" + ((r.j && r.j.error) ? (": " + r.j.error) : "") +
          (_alt ? (" — try " + _alt + " from the previewer menu, or Download.") : " — use Download."));
        return;
      }
      var kind = (r.j && r.j.kind) || "text";
      if (kind === "office" && r.j.html) {
        if (r.etag || r.j.etag) state._prevCache[prevKey] = { etag: r.etag || r.j.etag, html: r.j.html };
        showDocHtml(r.j.html);
        // A TEXT-backed deck (e.g. *.marp.md) was converted to slide HTML for
        // the preview pane — but it still has editable SOURCE. Load the original
        // text into the CodeMirror source pane so the split view shows BOTH the
        // markdown and the rendered slides (and Edit/Save work). Office BINARIES
        // (pptx/docx/…) have no source pane (isText is false) → skip.
        if (isText) {
          jpostDedup("/v1/vfs/read", { url: sshUrl(path) }).then(function (t) {
            if (t.ok && t.j.ok) showSource(t.j.text, t.j.truncated);
          }).catch(function () {});
          // The backend converted this text file (deck/doc frontmatter) → the
          // active renderer is sysdoc; reflect that in the dropdown so it's not
          // mislabeled "Markdown".
          var _ps = document.getElementById("ws-prevsel");
          if (_ps) { if (![].some.call(_ps.options, function (o) { return o.value === "sysdoc"; })) { var _o = document.createElement("option"); _o.value = "sysdoc"; _o.textContent = _PREVIEWER_LABELS.sysdoc || "sysdoc-converter"; _ps.appendChild(_o); } _ps.value = "sysdoc"; }
        }
        return;
      }
      // SYSDOC returned ok but no HTML for this office file. sysdoc is the
      // previewer for Excel/PDF; do NOT auto-switch to another renderer. Show a
      // clean message (the user can pick Spreadsheet/PDF from the dropdown or
      // Download). Keeps sysdoc the default/active previewer.
      if (kind === "office" && !r.j.html) {
        fail("The converter returned no preview for this file. Try again, pick an alternate viewer from the ▾ previewer menu, or Download.");
        return;
      }
      if (kind === "image") {
        // Stream via GET /v1/vfs/raw (native decode + HTTP cache); falls back to
        // base64 inside showImageUrl if the raw load errors.
        try { showImageUrl(path, ext); } catch (e) { fail("Error: " + e.message); }
        return;
      }
      // A diagram source (.puml/.mmd/…) is TEXT on the wire but the server tags
      // it kind="plantuml" so we render it as a DIAGRAM, not raw source — and
      // FORCE the plantuml previewer regardless of a remembered sysdoc/markdown
      // choice (a remembered sysdoc would otherwise fire a SECOND /v1/vfs/preview
      // that can't convert a .puml → the diagram showed as plain text). Set the
      // dropdown to match so the UI is honest.
      if (kind === "plantuml") {
        var _psu = document.getElementById("ws-prevsel");
        if (_psu) _psu.value = "plantuml";
        _rememberPreviewer(name, "plantuml");
        jpostDedup("/v1/vfs/read", { url: sshUrl(path) }).then(function (t) {
          if (!t.ok || !t.j.ok) { fail("Error: " + ((t.j && t.j.error) || t.status)); return; }
          showSource(t.j.text, t.j.truncated);
          renderWith("plantuml");
        }).catch(function (e) { fail("Error: " + e.message); });
        return;
      }
      // text/markdown/code → load the source into CodeMirror + render the pane
      // with the selected previewer (per-ext default). The user can switch the
      // renderer (dropdown) or the layout without a re-fetch.
      // #40 BOUNDED READ: if the chosen previewer declares needsHead:<bytes>
      // (e.g. a log/csv previewer that only shows the head), request just that
      // prefix via max_bytes — a big win on multi-MB files. The editor shows the
      // head with the existing "… (truncated)" marker (a huge log isn't usefully
      // editable anyway). A previewer WITHOUT needsHead reads the full file.
      var _readBody = { url: sshUrl(path) };
      try {
        var _pp = _plugin(getPreviewer());
        var _nh = _pp && _pp.needsHead;
        if (_nh && typeof _nh === "number" && _nh > 0) _readBody.max_bytes = _nh;
      } catch (e) {}
      jpostDedup("/v1/vfs/read", _readBody).then(function (t) {
        if (!t.ok || !t.j.ok) { fail("Error: " + ((t.j && t.j.error) || t.status)); return; }
        showSource(t.j.text, t.j.truncated || !!_readBody.max_bytes);
        var _before = getPreviewer();
        setPreviewer(_sniffUpgrade(name, t.j.text, getPreviewer(), prevSel));
        renderWith(getPreviewer());
        // #7: if the sniff did NOT auto-switch (an explicit choice is pinned) but
        // the content still suggests a different previewer, offer the switch.
        if (getPreviewer() === _before) {
          try { var _pb = document.getElementById("ws-prevbox"); if (_pb) _sniffReoffer(_pb, name, t.j.text, getPreviewer(), prevSel); } catch (e) {}
        }
      }).catch(function (e) { fail("Error: " + e.message); });
    }).catch(function (e) {
      jpostDedup("/v1/vfs/read", { url: sshUrl(path) }).then(function (t) {
        if (t.ok && t.j.ok) { showSource(t.j.text, t.j.truncated); setPreviewer(_sniffUpgrade(name, t.j.text, getPreviewer(), prevSel)); renderWith(getPreviewer()); }
        else fail("Error: " + ((t.j && t.j.error) || "preview failed"));
      }).catch(function (e2) { fail("Error: " + e2.message); });
    });
    }
    return _bufferedPreview;
  }
