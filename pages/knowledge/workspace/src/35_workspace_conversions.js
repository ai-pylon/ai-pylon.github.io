  // Conversion management actions and shared twin-cache invalidation.
  function _appendConversionTreeActions({ items, kind, abs, node, _COLOCATE_EXT, _rendererOpts, _urlTemplate, sshUrl, status, jpost, _twinCache, _revealTwinGroup, state, previewFile, _convSaveSeen, _reRender }) {
    function invalidateTwins(url) {
              try {
                if (typeof _twinCache === "object" && _twinCache) {
                  var _k = String(url).split("?")[0].split("#")[0].replace(/\\/g, "/")
                    .replace(/^vfs:\/\//i, "").replace(/^ssh:\/\/[^/]+\/?/i, "")
                    .replace(/^https?:\/\/[^/]+\//i, "").replace(/^file:\/\/+/i, "")
                    .replace(/^\/+|\/+$/g, "").replace(/\.[a-z0-9]+$/i, "").toLowerCase();
                  delete _twinCache[_k];
                }
              } catch (e) {}
    }
    // RE-CONVERT / REMOVE conversions. A convertible source (office/pdf/msg/rtf/
    // html) gains co-located text twins — <stem>.htm (rendered HTML), <stem>.md
    // (markdown), <stem>_files/ (images) — on first preview. These two explicit,
    // user-triggered actions manage them:
    //   🔄 Re-convert — force:true REGENERATE (even when twins exist), honoring
    //      the preview RENDERING OPTIONS (Settings ▸ Renderers: show hidden text/
    //      slides, template) so the twins match what the preview shows.
    //   🗑 Remove conversions — delete the derived .htm/.md/_files (never the
    //      source), the inverse of convert-save.
    // The actions are gated to convertible SOURCE exts (_COLOCATE_EXT); Remove is
    // ALSO offered on a twin itself (.htm/.html/.md) so you can clear the set by
    // right-clicking any member.
    if (kind === "file") {
      var _rcExt = "";
      try {
        var _rcBase = String(abs || (node && node.name) || "").split("#")[0].split("?")[0];
        _rcExt = (_rcBase.lastIndexOf(".") >= 0 ? _rcBase.slice(_rcBase.lastIndexOf(".") + 1) : "").toLowerCase();
      } catch (e) { _rcExt = ""; }
      var _rcConvertible = false;
      try { _rcConvertible = !!(typeof _COLOCATE_EXT === "object" && _COLOCATE_EXT && _COLOCATE_EXT[_rcExt]); } catch (e) {}
      var _isTwinExt = (_rcExt === "htm" || _rcExt === "html" || _rcExt === "md");
      // A PICTURE (a photo of a page, a scan) is never auto-converted (an OCR call each); this explicit action
      // writes its <stem>.md text twin through the converter (documents/ocr) and groups it under the picture.
      var _isPicture = /^(png|jpe?g|tiff?|bmp|gif|webp)$/.test(_rcExt) && !/\.p\d+(\.small)?\.png$/i.test(String(abs || ""));
      if (_isPicture) {
        items.push({ label: "🔤 Extract text (OCR) → md", action: function () {
          var _u = (typeof sshUrl === "function") ? sshUrl(abs) : abs;
          var _nm = (node && node.name) || "picture";
          status("reading the text of " + _nm + " (OCR) …");
          jpost("/v1/ws/convert-save", { url: _u, force: true, formats: ["md"] }).then(function (r) {
            var j = (r && r.j) || {};
            if ((r.ok || j.ok) && j.ok !== false && (j.wrote || []).length) {
              status("text of " + _nm + " → " + j.wrote.join(", "));
              invalidateTwins(_u);
              try { if (typeof _revealTwinGroup === "function") _revealTwinGroup(String(abs || "").split("#")[0].split("?")[0]); } catch (e) {}
            } else {
              status("no text extracted from " + _nm + ": " + (j.error || j._error || j.skipped || r.status));
            }
          }).catch(function (e) { status("OCR failed: " + (e && e.message)); });
        } });
      }
      // Effective sysdoc rendering options (stored + any ?show_hidden / template
      // URL override) — the SAME source the preview stream uses, so a forced
      // re-convert reproduces exactly what the user sees in the preview.
      function _convOpts() {
        var o = {};
        try {
          var ro = (typeof _rendererOpts === "function") ? (_rendererOpts() || {}) : {};
          if (ro.show_hidden) o.show_hidden = true;
        } catch (e) {}
        try {
          var tpl = (typeof _urlTemplate === "function") ? _urlTemplate() : null;
          if (tpl) o.template = tpl;
        } catch (e) {}
        return o;
      }
      if (_rcConvertible) {
        items.push({ label: "🔄 Re-convert to md/htm", action: function () {
          var _u = (typeof sshUrl === "function") ? sshUrl(abs) : abs;
          var _nm = (node && node.name) || _rcExt || "file";
          var _opts = _convOpts();
          var _body = { url: _u, force: true };
          if (_opts.show_hidden) _body.show_hidden = true;
          if (_opts.template) _body.template = _opts.template;
          status("re-converting " + _nm + (_opts.show_hidden ? " (show hidden)" : "") + " → md/htm …");
          jpost("/v1/ws/convert-save", _body).then(function (r) {
            var j = (r && r.j) || {};
            if ((r.ok || j.ok) && j.ok !== false) {
              var _wrote = (j.wrote && j.wrote.length) ? j.wrote.join(", ") : "twins";
              status("re-converted " + _nm + " → " + _wrote);
              // Drop the twin-manifest cache for this stem so the reveal re-reads
              // the freshly-written twins (not a 10s-stale manifest), then reveal
              // + re-group the source with its regenerated twins.
              invalidateTwins(_u);
              var _srcBare = String(abs || "").split("#")[0].split("?")[0];
              try { if (typeof _revealTwinGroup === "function") _revealTwinGroup(_srcBare); } catch (e) {}
              // Re-open the regenerated .htm so the user immediately sees the
              // fresh render (clears the htm-redirect guard so previewFile acts).
              try {
                if (typeof state === "object" && state) state._htmRedirectFor = null;
                if (typeof previewFile === "function") previewFile(_nm, _srcBare);
              } catch (e) {}
            } else {
              status("re-convert failed: " + (j.error || r.status));
            }
          }).catch(function (e) { status("re-convert failed: " + (e && e.message)); });
        } });
      }
      if (_rcConvertible || _isTwinExt) {
        items.push({ label: "🗑 Remove conversions", danger: true, action: function () {
          var _u = (typeof sshUrl === "function") ? sshUrl(abs) : abs;
          var _nm = (node && node.name) || _rcExt || "file";
          var _go = true;
          try { _go = window.confirm("Remove the converted twins (.htm / .md / _files) for " + _nm + "?\n\nThe original file is NOT deleted."); } catch (e) { _go = true; }
          if (!_go) return;
          status("removing conversions for " + _nm + " …");
          jpost("/v1/ws/convert-remove", { url: _u }).then(function (r) {
            var j = (r && r.j) || {};
            if ((r.ok || j.ok) && j.ok !== false) {
              var _rm = (j.removed && j.removed.length) ? j.removed.join(", ") : "none";
              status("removed conversions: " + _rm + ((j.errors && j.errors.length) ? "  (failed: " + j.errors.join(", ") + ")" : ""));
              // Invalidate the twin-manifest cache for this stem so a later open
              // re-probes (and re-converts) rather than revealing deleted twins.
              invalidateTwins(_u);
              // Clear the convert-save "seen" guard for the source so a later
              // preview re-persists, and refresh the tree so the group collapses.
              try {
                if (typeof _convSaveSeen === "object" && _convSaveSeen) {
                  var _sp = String(abs || "").split("#")[0].split("?")[0];
                  delete _convSaveSeen[_sp];
                }
              } catch (e) {}
              try { _reRender(); } catch (e) {}
            } else {
              status("remove failed: " + (j.error || r.status));
            }
          }).catch(function (e) { status("remove failed: " + (e && e.message)); });
        } });
      }
      // DELETE the whole group (the original + its twins + index entries). The explorer's Delete does the same but
      // sits in the "✎ Edit" submenu, so a converted deck showed only "Remove conversions" (which KEEPS the original)
      // and looked undeletable. vfs.delete of the original follows its group (WORKSPACE_TREE_TODO #1).
      if (_rcConvertible) {
        items.push({ label: "🗑 Delete file + conversions…", danger: true, action: function () {
          var _u = (typeof sshUrl === "function") ? sshUrl(abs) : abs;
          var _nm = (node && node.name) || _rcExt || "file";
          var _go = false;
          try { _go = window.confirm("Delete " + _nm + " AND its converted twins (.md / .htm / _files)?\n\n" +
            "The original file is deleted too."); } catch (e) { _go = false; }
          if (!_go) return;
          status("deleting " + _nm + " and its conversions …");
          jpost("/v1/vfs/delete", { url: _u }).then(function (r) {
            var j = (r && r.j) || {};
            if ((r.ok || j.ok) && j.ok !== false) {
              var _tw = (j.twins && j.twins.deleted && j.twins.deleted.length) ? " + " + j.twins.deleted.join(", ") : "";
              status("deleted " + _nm + _tw + ((j.twins && j.twins.errors && j.twins.errors.length) ? "  (failed: " + j.twins.errors.join(", ") + ")" : ""));
              invalidateTwins(_u);
              try {
                if (typeof _convSaveSeen === "object" && _convSaveSeen) delete _convSaveSeen[String(abs || "").split("#")[0].split("?")[0]];
              } catch (e) {}
              try { _reRender(); } catch (e) {}
            } else {
              status("delete failed: " + (j.error || j._error || r.status));
            }
          }).catch(function (e) { status("delete failed: " + (e && e.message)); });
        } });
      }
    }
  }
