  function downloadRemote(name, path) {
    status("downloading " + name + " …");
    jpost("/v1/vfs/read_b64", { url: sshUrl(path) }).then(function (b) {
      if (!b.ok || !b.j.ok) { status("download failed: " + ((b.j && b.j.error) || b.status)); return; }
      try {
        _saveBlob(AppUI.utils.files.blobFromBase64(b.j.b64, ""), name);
        status("downloaded " + name);
      } catch (e) { status("download failed: " + e.message); }
    }).catch(function (e) { status("download failed: " + e.message); });
  }

  // "Download as <format>" — migrated from file_storage's export, but using
  // remote_ws's already-wired sysdoc-editor /v1/convert-zip (ONE POST → a ZIP
  // bundle of the requested formats + assets) instead of the async job API.
  // Formats: original (verbatim bytes), md, html, pptx, docx, pdf. We read the
  // source bytes from the VFS, POST them to convert-zip with ?format=<fmt>,
  // unzip, and download the produced artifact. 'original' / 'md'-for-a-.md skip
  // conversion. Needs the sysdoc base (platform /api sibling or AppForge sibling).
  function _saveBlob(blob, outName) {
    AppUI.utils.core.downloadBlob(blob, outName, { revokeDelay: 2000 });
  }
  function downloadAs(name, path, fmt) {
    var stem = (name.indexOf(".") >= 0 ? name.slice(0, name.lastIndexOf(".")) : name);
    var curExt = (name.indexOf(".") >= 0 ? name.slice(name.lastIndexOf(".") + 1) : "").toLowerCase();
    // ORIGINAL (or md→md) → just download the stored bytes, no conversion.
    if (fmt === "original" || (fmt === "md" && /^(md|markdown)$/.test(curExt))) {
      downloadRemote(name, path); return;
    }
    // Convert server-side via /v1/vfs/convert (the pod resolves the sysdoc base
    // correctly for BOTH native + pod; returns the raw artifact bytes). We fetch
    // as a blob and save it — no client-side zip parsing / base guessing.
    status("converting " + name + " → " + fmt + " …");
    var exts = { md: "md", html: "html", pptx: "pptx", docx: "docx", pdf: "pdf" };
    var outName = stem + "." + (exts[fmt] || fmt);
    fetch(api("/v1/vfs/convert"), { method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: sshUrl(path), format: fmt }) })
      .then(function (r) {
        if (!r.ok) return r.text().then(function (t) {
          var msg = t; try { msg = (JSON.parse(t).error) || t; } catch (e) {}
          throw new Error("HTTP " + r.status + ": " + String(msg).slice(0, 140));
        });
        return r.blob();
      })
      .then(function (blob) { _saveBlob(blob, outName); status("downloaded " + outName); })
      .catch(function (e) { status("download-as failed: " + (e && e.message || e)); });
  }
  function downloadAsMenu(name, path, anchor) {
    var curExt = (name.indexOf(".") >= 0 ? name.slice(name.lastIndexOf(".") + 1) : "").toLowerCase();
    var fmts = [
      { label: "⬇ Original (." + (curExt || "bin") + ")", fmt: "original" },
      { label: "📄 Markdown (.md)", fmt: "md" },
      { label: "🌐 HTML (.html)", fmt: "html" },
      { label: "📊 PowerPoint (.pptx)", fmt: "pptx" },
      { label: "📝 Word (.docx)", fmt: "docx" },
      { label: "📕 PDF (.pdf)", fmt: "pdf" },
    ];
    _popupMenu(anchor, fmts.map(function (t) {
      return { label: t.label, action: function () { downloadAs(name, path, t.fmt); } };
    }));
  }

  // "Open with ▾" — a small positioned menu of ways to open the file (ported in
  // spirit from file_storage/open-with.js, adapted to remote_ws's previewers +
  // the sibling sysdoc/plantuml pages). Lightweight DOM menu (no shared dep).
  function _sysdocBase() {
    if (/\/pages\//.test(window.location.pathname)) {
      var m = window.location.pathname.replace(/\/$/, "").match(/^(.*)\/[^/]+$/);
      if (m) return m[1] + "/sysdoc_editor/";
    }
    return "";
  }
  function _plantumlBase() {
    if (/\/pages\//.test(window.location.pathname)) {
      var m = window.location.pathname.replace(/\/$/, "").match(/^(.*)\/[^/]+$/);
      if (m) return m[1] + "/plantuml_python/";
    }
    return "";
  }

