  // ===== Vendored from file_storage: CodeMirror source editor + the previewer
  // dropdown system (previewers.js / editor-assets.js). Same lib assets copied
  // into pages/documents/remote_ws/lib/. Backend-neutral — remote_ws feeds it
  // text via its own /v1/vfs/read + /v1/vfs/preview. ============================
  var _cmPromise = null, _cmModesLoaded = {};

  // ===== TABLE EXPORT-FORMAT REGISTRY =======================================
  // The metadata table's "⬇ CSV / ⬇ JSON" buttons are DATA-DRIVEN: each export
  // format is a manifest {id, label, ext, mime, serialize(rows, meta)->string}.
  // Add a format (e.g. Markdown table, HTML, NDJSON) with ONE register() call —
  // the table toolbar derives its buttons from the registry. `rows` is the
  // normalized export rows ([{path,kind,size,type,modified}]); `meta` carries
  // {title, kind}. Public: window.RemoteWsExports.register(...).
  var ExportRegistry = makeRegistry({ fnFields: ["serialize"], required: ["id", "label", "ext"] });
  function _exp_csvCell(s) { s = String(s == null ? "" : s); return /[",\n]/.test(s) ? ('"' + s.replace(/"/g, '""') + '"') : s; }
  ExportRegistry.registerAll([
    { id: "csv", label: "CSV", ext: "csv", mime: "text/csv;charset=utf-8",
      serialize: function (rows) {
        // Superset of columns across folder + archive listings; absent fields
        // (e.g. compressed/method/crc for a plain folder) serialize empty.
        var cols = ["path", "kind", "size", "type", "modified", "compressed", "method", "crc"];
        var out = [cols.join(",")];
        rows.forEach(function (r) { out.push(cols.map(function (c) { return _exp_csvCell(r[c]); }).join(",")); });
        return out.join("\r\n");
      },
      // #45: CHUNKED serialize — return an ARRAY of Blob parts (one part per
      // batch of rows) so a huge listing never concatenates into one giant main-
      // thread string before the Blob is built. _wireExport passes the array
      // straight to new Blob([...]). Falls back to serialize() when absent.
      serializeChunks: function (rows) {
        var cols = ["path", "kind", "size", "type", "modified", "compressed", "method", "crc"];
        var parts = [cols.join(",") + "\r\n"];
        var BATCH = 2000, buf = [];
        for (var i = 0; i < rows.length; i++) {
          var r = rows[i];
          buf.push(cols.map(function (c) { return _exp_csvCell(r[c]); }).join(","));
          if (buf.length >= BATCH) { parts.push(buf.join("\r\n") + "\r\n"); buf = []; }
        }
        if (buf.length) parts.push(buf.join("\r\n"));
        return parts;
      } },
    { id: "json", label: "JSON", ext: "json", mime: "application/json;charset=utf-8",
      serialize: function (rows, meta) {
        return JSON.stringify({ name: (meta && meta.title) || "", kind: (meta && meta.kind) || "folder",
                                total: rows.length, entries: rows }, null, 2);
      } },
    // #28 more formats — each is ONE register(); the toolbar derives from the registry.
    { id: "ndjson", label: "NDJSON", ext: "ndjson", mime: "application/x-ndjson;charset=utf-8",
      serialize: function (rows) { return rows.map(function (r) { return JSON.stringify(r); }).join("\n"); } },
    { id: "md", label: "Markdown", ext: "md", mime: "text/markdown;charset=utf-8",
      serialize: function (rows) {
        var cols = ["path", "kind", "size", "type", "modified"];
        var esc = function (s) { return String(s == null ? "" : s).replace(/\|/g, "\\|"); };
        var out = ["| " + cols.join(" | ") + " |", "| " + cols.map(function () { return "---"; }).join(" | ") + " |"];
        rows.forEach(function (r) { out.push("| " + cols.map(function (c) { return esc(r[c]); }).join(" | ") + " |"); });
        return out.join("\n");
      } },
    { id: "html", label: "HTML", ext: "html", mime: "text/html;charset=utf-8",
      serialize: function (rows, meta) {
        var cols = ["path", "kind", "size", "type", "modified"];
        var he = function (s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : "&quot;"; }); };
        var th = cols.map(function (c) { return "<th>" + he(c) + "</th>"; }).join("");
        var body = rows.map(function (r) { return "<tr>" + cols.map(function (c) { return "<td>" + he(r[c]) + "</td>"; }).join("") + "</tr>"; }).join("\n");
        return "<!doctype html><meta charset=utf-8><title>" + he((meta && meta.title) || "listing") + "</title>" +
          "<table border=1 cellspacing=0 cellpadding=4><thead><tr>" + th + "</tr></thead><tbody>\n" + body + "\n</tbody></table>";
      } }
  ]);
  try { window.RemoteWsExports = ExportRegistry; } catch (e) {}
  // Trigger a client-side download of serialized text (Blob + transient <a>).
  // `data` may be a STRING or an ARRAY of string parts (#45 chunked export) —
  // an array is handed straight to Blob so no giant concatenation is needed.
  function _tableDownload(filename, data, mime) {
    try {
      var parts = Array.isArray(data) ? data : [data];
      var blob = new Blob(parts, { type: mime || "text/plain;charset=utf-8" });
      AppUI.utils.core.downloadBlob(blob, filename, { attach: true });
    } catch (e) { try { status("export failed: " + (e.message || e)); } catch (x) {} }
  }
  function _tableBaseName(title) {
    return String(title || "listing").replace(/[^\w.\-]+/g, "_").replace(/^_+|_+$/g, "") || "listing";
  }
  // Build the toolbar HTML (one button per export format) + a wire() that binds
  // each button to run its format's serialize over rowsFn()+meta. Shared by both
  // table renderers so adding a format lights up in both with no edits here.
  function _exportToolbarHtml() {
    return ExportRegistry.list().map(function (f) {
      return '<button class="ai-btn ws-exp" data-fmt="' + esc(f.id) + '" title="Download as ' + esc(f.label) +
        '" style="font-size:11px;padding:2px 8px">⬇ ' + esc(f.label) + '</button>';
    }).join("");
  }
  function _wireExport(box, rowsFn, title, kind) {
    [].slice.call(box.querySelectorAll(".ws-exp")).forEach(function (b) {
      b.onclick = function (ev) {
        ev.stopPropagation();
        var f = ExportRegistry.get(b.getAttribute("data-fmt"));
        if (!f || typeof f.serialize !== "function") return;
        try {
          var rows = rowsFn() || [], meta = { title: title, kind: kind };
          // #45: use the chunked serializer when provided (array of Blob parts),
          // else the plain string serializer.
          var data = (typeof f.serializeChunks === "function") ? f.serializeChunks(rows, meta) : f.serialize(rows, meta);
          _tableDownload(_tableBaseName(title) + "." + f.ext, data, f.mime);
        } catch (e) { try { status("export failed: " + (e.message || e)); } catch (x) {} }
      };
    });
  }

  function _cmMode(name) {
    var e = (String(name || "").split(".").pop() || "").toLowerCase();
    if (e === "md" || e === "markdown") return "markdown";
    if (e === "yml" || e === "yaml") return "yaml";
    if (e === "xml" || e === "html" || e === "htm") return "htmlmixed";
    return null;
  }
  function loadCodeMirror(name) {
    var dir = BASE + "/lib/codemirror/";
    function css(href) { var l = document.createElement("link"); l.rel = "stylesheet"; l.href = href; document.head.appendChild(l); }
    function js(src) {
      return window.AppUIScriptLoader.load(src).catch(function () { throw new Error("failed " + src); });
    }
    function modeFiles() {
      var m = _cmMode(name);
      if (m === "markdown") return ["mode-markdown.min.js", "mode-xml.min.js"];
      if (m === "yaml") return ["mode-yaml.min.js"];
      if (m === "htmlmixed") return ["mode-xml.min.js", "mode-htmlmixed.min.js"];
      return [];
    }
    function loadModes() {
      var files = modeFiles().filter(function (f) { return !_cmModesLoaded[f]; });
      if (!files.length) return Promise.resolve();
      return Promise.all(files.map(function (f) { return js(dir + f).then(function () { _cmModesLoaded[f] = 1; }); }));
    }
    if (!_cmPromise) {
      if (window.CodeMirror) { _cmPromise = Promise.resolve(); }
      else { css(dir + "codemirror.min.css"); _cmPromise = js(dir + "codemirror.min.js").catch(function (e) { _cmPromise = null; throw e; }); }
    }
    return _cmPromise.then(loadModes);
  }
  var _markedPromise = null;
  function loadMarked() {
    if (_markedPromise) return _markedPromise;
    if (window.marked) { _markedPromise = Promise.resolve(); return _markedPromise; }
    _markedPromise = window.AppUIScriptLoader.load("/dependencies/marked/marked.min.js")   // offline copy; normally already in the foundation bundle
      .catch(function () { _markedPromise = null; throw new Error("failed marked"); });
    return _markedPromise;
  }
  // ===== PREVIEWER PLUGIN SYSTEM =============================================
  // A registry of previewer plugins. Each plugin is DECLARATIVE:
  //   id        unique key (also the dropdown value + session key)
  //   label     dropdown label
  //   match     RegExp|fn(name) → is this the DEFAULT previewer for the file?
  //   applies   fn(name) → is it OFFERED in the dropdown for the file? (optional;
  //             defaults to "any text file"; office is binary-only)
  //   office    true → applies only to office/pdf (binary) files
  //   render    fn(ctx) → render into ctx.box. ctx = {src,name,path,box,
  //             showDocHtml, fail, api, sshUrl, loadMarked, mdToHtmlUml,
  //             renderPlantumlBlocks, renderPlantumlWhole, switchTo}
  // Lightweight, dependency-free syntax highlighter for the JSON/YAML previewer.
  // Escapes HTML first, then wraps tokens in <span> with inline colors (no CSS
  // dependency). Covers strings, keys, numbers, booleans/null, and YAML comments.
  function _highlightData(text, isJson) {
    var s = esc(text || "");
    var C = { str: "#a3be8c", num: "#d08770", key: "#88c0d0", kw: "#b48ead", com: "#616e88" };
    // YAML comments (# …) — only when not JSON, line-leading or after whitespace.
    if (!isJson) {
      s = s.replace(/(^|\s)(#.*)$/gm, function (_m, pre, c) {
        return pre + '<span style="color:' + C.com + '">' + c + '</span>';
      });
    }
    // Double-quoted strings; a trailing ':' marks it as a KEY (json/yaml).
    s = s.replace(/&quot;(?:\\.|[^&]|&(?!quot;))*?&quot;(\s*:)?/g, function (m, colon) {
      var color = colon ? C.key : C.str;
      return '<span style="color:' + color + '">' + m + '</span>';
    });
    // Unquoted YAML keys at line start:  key:
    if (!isJson) {
      s = s.replace(/^(\s*)([A-Za-z0-9_.\-]+)(\s*:)/gm, function (_m, ind, k, colon) {
        return ind + '<span style="color:' + C.key + '">' + k + '</span>' + colon;
      });
    }
    // Numbers.
    s = s.replace(/(:\s*|\s|^|\[|,)(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)\b/g, function (_m, pre, n) {
      return pre + '<span style="color:' + C.num + '">' + n + '</span>';
    });
    // Booleans / null.
    s = s.replace(/\b(true|false|null|yes|no|~)\b/g, '<span style="color:' + C.kw + '">$1</span>');
    return s;
  }
  // Adding a new previewer = pushing ONE object here — no edits to renderWith,
  // the dropdown, the defaults, or the applicable-set (all derive from this).

