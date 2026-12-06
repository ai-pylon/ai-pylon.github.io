  function documentDetailsDialog(name, path, ext, ctx) {
    ctx = ctx || {};
    if (!(window.AppUIDialog && AppUIDialog.show)) { status("dialog unavailable"); return; }
    function _bytes(n) {
      if (n == null) return "—";
      if (n < 1024) return n + " B";
      if (n < 1048576) return (n / 1024).toFixed(1) + " KB";
      return (n / 1048576).toFixed(1) + " MB";
    }
    function _rows(pairs) {
      return pairs.filter(function (p) { return p[1] != null && p[1] !== ""; }).map(function (p) {
        return '<tr><th style="text-align:left;color:var(--text-muted,#9aa0a6);font-weight:500;padding:3px 12px 3px 0;white-space:nowrap;vertical-align:top">' +
          esc(p[0]) + '</th><td style="padding:3px 0;word-break:break-word">' + esc(p[1]) + '</td></tr>';
      }).join("");
    }
    // --- DOCUMENT METADATA computed client-side -------------------------------
    var docMeta = [];
    var src = "";
    try { src = (typeof ctx.srcText === "function" ? ctx.srcText() : "") || ""; } catch (e) {}
    var isText = !ctx.isOffice && !ctx.isImage;
    if (isText && src) {
      // Strip a leading YAML frontmatter block before counting the body, and
      // surface its header attributes (template/marp/title/…) separately.
      var body = src, fmAttrs = null;
      var fm = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(src);
      if (fm) {
        body = src.slice(fm[0].length);
        fmAttrs = {};
        fm[1].split(/\r?\n/).forEach(function (ln) {
          var m = /^\s*([A-Za-z0-9_.-]+)\s*:\s*(.*)$/.exec(ln);
          if (m) fmAttrs[m[1]] = m[2].replace(/^["']|["']$/g, "");
        });
      }
      // DOCUMENT ATTRIBUTES from the leading markdown HEADER TABLE. NDS/OA docs
      // author the title block as a markdown table whose cells are
      // `**Label**<br>Value` (e.g. Confidentiality Class, Revision, Document
      // Type, Date). Parse the FIRST table (before the first heading) and pull
      // every bold-label→value pair. This surfaces the real document metadata
      // the user expects (confidentiality/revision/…), not just text counts.
      var attrs = [];
      try {
        var beforeHeading = body.split(/\r?\n#\s/)[0];       // up to the first "# " heading
        var tableBlock = (beforeHeading.match(/(?:^\s*\|.*\|\s*$\r?\n?)+/m) || [""])[0];
        var cellRe = /\*\*([^*]+)\*\*\s*<br\s*\/?>\s*([^|]*)/g, mm;
        var seen = {};
        while ((mm = cellRe.exec(tableBlock))) {
          var k = mm[1].replace(/\s+/g, " ").trim();
          var v = (mm[2] || "").replace(/<br\s*\/?>/gi, " ").replace(/\s+/g, " ").trim();
          if (k && !seen[k]) { seen[k] = 1; attrs.push([k, v || "—"]); }
        }
      } catch (e) {}
      if (attrs.length) { docMeta.push(["— Document attributes —", ""]); attrs.forEach(function (a) { docMeta.push(a); }); }
      var words = (body.match(/\S+/g) || []).length;
      var lines = body.split(/\r\n|\r|\n/).length;
      docMeta.push(["Lines", String(lines)]);
      docMeta.push(["Words", String(words)]);
      docMeta.push(["Characters", String(body.length)]);
      if (fmAttrs && Object.keys(fmAttrs).length) {
        docMeta.push(["Header attributes", Object.keys(fmAttrs).map(function (k) { return k + ": " + fmAttrs[k]; }).join("  ·  ")]);
      }
    }
    // Page/slide count from the rendered preview (office/pdf), best-effort.
    try {
      var pageCount = ctx.box ? ctx.box.querySelectorAll(".fs-doc-page").length : 0;
      if (!pageCount && ctx.box) pageCount = ctx.box.querySelectorAll(".page,[data-page]").length;
      if (pageCount) docMeta.push([/(pptx?)$/i.test(ext) ? "Slides" : "Pages", String(pageCount)]);
    } catch (e) {}
    var _tmpl = null; try { _tmpl = _urlTemplate(); } catch (e) {}
    if (_tmpl) docMeta.push(["Template", _tmpl]);

    var box = document.createElement("div");
    // Display the CLEAN canonical url, not the raw tree-node path: sshUrl strips
    // the synthetic __rootN key and converts an archive-member NUL separator to
    // the "!" form (so an in-archive file shows as …/demo.zip!d/f.txt, never the
    // broken "__root1/demo.zipd/f.txt").
    var _dispPath = path;
    try { _dispPath = sshUrl(path) || path; } catch (e) {}
    box.innerHTML =
      '<div style="font-size:12px;line-height:1.6">' +
        '<div style="margin-bottom:6px"><b>File properties</b></div>' +
        '<table style="width:100%;border-collapse:collapse"><tbody id="ws-info-props">' +
          _rows([["Name", name], ["Type", (ext || "").toUpperCase() || "file"],
                 ["Path", _dispPath], ["Previewer", ctx.previewer],
                 ["Kind", "loading…"],
                 ["Size", "loading…"], ["Modified", ""]]) +
        '</tbody></table>' +
        '<div id="ws-info-custom"></div>' +
        (docMeta.length ? ('<div style="margin:12px 0 6px"><b>Document metadata</b></div>' +
          '<table style="width:100%;border-collapse:collapse"><tbody>' + _rows(docMeta) + '</tbody></table>') : "") +
      '</div>';

    AppUIDialog.show({ title: "Document details", width: "460px", body: box, buttons: [{ text: "Close" }] });

    // Replace a single property row's VALUE cell by its label (keeps alignment).
    function _setProp(label, value) {
      var tb = box.querySelector("#ws-info-props"); if (!tb) return;
      var ths = tb.querySelectorAll("th");
      for (var i = 0; i < ths.length; i++) {
        if ((ths[i].textContent || "").trim() === label) {
          var td = ths[i].parentNode.querySelector("td");
          if (td) td.textContent = (value == null ? "" : String(value));
          return;
        }
      }
    }

    // Fetch file stat + custom metadata (size, modified, user notes) async.
    var vurl = (function () { try { return sshUrl(path); } catch (e) { return path; } })();
    jget("/v1/vfs/stat?url=" + encodeURIComponent(vurl)).then(function (r) {
      var j = (r && r.j) || {};
      if (j.ok) {
        var when = j.mtime ? new Date(j.mtime * 1000).toLocaleString() : "—";
        _setProp("Size", j.is_dir ? "(folder)" : _bytes(j.size));
        _setProp("Modified", when);
      } else { _setProp("Size", "—"); _setProp("Modified", "—"); }
      // KIND: a workspace REFERENCE/LINK (mount) vs an ACTUAL on-disk file. The
      // backend annotates stat with {ref, ref_kind, ref_target, is_git}. Show a
      // friendly label + the link target (so a chat link / http/gerrit/… pointer
      // is obviously a link, not a copy).
      var _REFLABEL = { path: "same-host file", ssh: "SSH folder", http: "web page",
                        gerrit: "Gerrit", gitlab: "GitLab", [_docKind()]: _docKindLabel(),
                        wiki: "Wiki", upload: "uploaded source",
                        archive: "archive member", chat: "chat conversation" };
      if (j.ref) {
        var kindName = _REFLABEL[j.ref_kind] || (j.ref_kind || "reference");
        // A ref that resolves to a FOLDER shows "(folder)" for Size even though
        // the mount point has no local bytes (fixes "not an actual folder"); a
        // GIT repo target is called out too.
        if (j.is_dir) _setProp("Size", "(folder)");
        var _kindStr = "🔗 Reference / link (" + kindName + ")";
        if (j.is_git) _kindStr = "🌿 Git repository link (" + kindName + ")";
        _setProp("Kind", _kindStr);
        if (j.ref_target) {
          // Insert a 'Link target' row right after Kind (once).
          var tb = box.querySelector("#ws-info-props");
          if (tb && !tb.querySelector("[data-reftarget]")) {
            var tr = document.createElement("tr");
            tr.innerHTML = '<th style="text-align:left;color:var(--text-muted,#9aa0a6);font-weight:500;padding:3px 12px 3px 0;white-space:nowrap;vertical-align:top">Link target</th>' +
              '<td data-reftarget="1" style="padding:3px 0;word-break:break-word"></td>';
            tr.querySelector("td").textContent = String(j.ref_target);
            var kindTh = (function () { var ths = tb.querySelectorAll("th"); for (var i = 0; i < ths.length; i++) if ((ths[i].textContent || "").trim() === "Kind") return ths[i].parentNode; return null; })();
            if (kindTh && kindTh.nextSibling) tb.insertBefore(tr, kindTh.nextSibling); else tb.appendChild(tr);
          }
        }
      } else {
        // A real on-disk folder/file; call out a git repository folder.
        if (j.is_git) _setProp("Kind", "🌿 Git repository (folder)");
        else _setProp("Kind", j.is_dir ? "📁 Actual folder" : "📄 Actual file");
      }
    }).catch(function () { _setProp("Size", "—"); _setProp("Modified", "—"); _setProp("Kind", "—"); });
    jget("/v1/vfs/meta?url=" + encodeURIComponent(vurl)).then(function (r) {
      var meta = (r && r.j && r.j.meta) || {};
      var el = box.querySelector("#ws-info-custom");
      if (!el) return;
      var keys = Object.keys(meta);
      if (!keys.length) return;
      el.innerHTML = '<div style="margin:10px 0 4px"><b>Custom metadata</b></div>' +
        '<table style="width:100%;border-collapse:collapse"><tbody>' +
        _rows(keys.map(function (k) { return [k, String(meta[k])]; })) + '</tbody></table>';
    }).catch(function () {});
  }

