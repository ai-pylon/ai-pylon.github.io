export function createPreviewSettings(host) {
  const { esc, status, state, BASE, _rendererDefaults, _rendererDefault, _applicablePreviewers, _defaultPreviewer, _previewerOpts, _urlBool, _urlTemplate, _credAlwaysConfirm, _netrcIdentityPref, commonHidden, guestHidden, _setRendererDefault, _setPreviewerOpt, _rememberPreviewer, previewFile, _setCredAlwaysConfirm, _setNetrcIdentityPref, renderWorkspace, _ls, _dlgOpen } = host;
  function _previewerManagerDialog() {
    var _dlg = (typeof _dlgOpen === "function") ? _dlgOpen : null;
    var RWP = window.RemoteWsPreviewers;
    if (!_dlg || !RWP) { status("dialog unavailable"); return; }
    function _snapshot() { try { return RWP.list() || []; } catch (e) { return []; } }
    function _exts(p) {
      var m = p.match;
      if (m && m.ext && m.ext.length) return m.ext.join(" ");
      if (typeof p.match === "string") return p.match;
      return "";
    }
    // Can we edit this previewer's extension list? Only when it matches BY EXT
    // (not a function matcher / content sniff) — otherwise ext editing is N/A.
    function _extEditable(p) { return !!(p.match && p.match.ext) || !!(typeof p.match === "undefined"); }
    function _ovOf(id) { try { return (RWP.getOverrides() || {})[id] || null; } catch (e) { return null; } }
    function _rowHtml(p) {
      var ov = _ovOf(p.id);
      var exEd = _extEditable(p);
      var exVal = _exts(p);
      var exPlaceholder = exEd ? "ext1 ext2 …" : ((p.hasSniff || p.hasSniffBytes) ? "(by content — N/A)" : "(custom matcher — N/A)");
      var caps = [];
      if (p.hasRenderer) caps.push("render");
      if (p.hasSniffBytes) caps.push("magic");
      if (p.hasSniff) caps.push("sniff");
      if (p.office) caps.push("office");
      // A stacked CARD per previewer (no fragile percentage-flex columns): title
      // row (id/label + caps), then a controls row that WRAPS (ext input +
      // expand/archive toggles + revert) — robust at any dialog width.
      return '<div class="pvm-row" data-id="' + esc(p.id) + '" data-q="' + esc((p.id + " " + (p.label || "") + " " + exVal).toLowerCase()) + '" ' +
        'style="padding:7px 0;margin:0;border-top:1px solid var(--border,#d0d7de)">' +
        '<div style="display:flex;align-items:baseline;gap:8px;flex-wrap:wrap">' +
          '<span style="font-weight:600;color:var(--text,#e3e5e8)">' + esc(p.id) + '</span>' +
          '<span class="pvm-dot" title="user-overridden" style="color:var(--accent,#4fc3f7);' + (ov ? '' : 'display:none') + '">●</span>' +
          (p.label && p.label !== p.id ? '<span style="font-size:11px;color:var(--text-muted,#9aa0a6)">' + esc(p.label) + '</span>' : '') +
          (caps.length ? '<span style="margin-left:auto;font-size:10px;color:var(--text-muted,#9aa0a6)">' + caps.join(" · ") + '</span>' : '') +
        '</div>' +
        '<div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-top:5px">' +
          '<label style="display:flex;align-items:center;gap:4px;font-size:11px;color:var(--accent,#4fc3f7)" title="tree-expandable archive (expands into members via zip_list)">' +
            '<input class="pvm-expand" type="checkbox"' + (p.expandable ? ' checked' : '') + '> ▸expand</label>' +
          '<label style="display:flex;align-items:center;gap:4px;font-size:11px;color:var(--text-muted,#9aa0a6)" title="binary / preview-only (never offered for text files)">' +
            '<input class="pvm-archive" type="checkbox"' + (p.archive ? ' checked' : '') + '> archive</label>' +
          '<span style="display:flex;align-items:center;gap:4px;font-size:11px;color:var(--text-muted,#9aa0a6);flex:1;min-width:140px">ext:' +
            '<input class="pvm-ext ai-input" type="text" ' + (exEd ? '' : 'disabled') + ' value="' + esc(exVal) + '" placeholder="' + esc(exPlaceholder) + '" ' +
              'style="flex:1;min-width:0;font-family:monospace;font-size:11px;padding:2px 5px"></span>' +
          '<span style="display:flex;align-items:center;gap:4px;font-size:11px;color:var(--text-muted,#9aa0a6)" title="higher wins when more than one previewer matches a file (built-ins are ~0–50; set higher to force this one)">prio:' +
            '<input class="pvm-prio ai-input" type="number" value="' + esc(String(p.priority != null ? p.priority : 0)) + '" ' +
              'style="width:52px;font-size:11px;padding:2px 5px"></span>' +
          '<a href="#" class="pvm-revert" style="font-size:11px;color:var(--accent,#4fc3f7);' + (ov ? '' : 'display:none') + '">revert</a>' +
        '</div>';
    }
    _dlg({
      title: "Previewers — configure file preview & archive behavior", width: 680,
      render: function (body, dlg) {
        function _repaint() {
          var list = _snapshot().filter(function (p) { return p && p.id; });
          var listEl = body.querySelector("#pvm-list");
          if (listEl) listEl.innerHTML = list.map(_rowHtml).join("");
          _wire();
          var q = (body.querySelector("#pvm-filter") || {}).value;
          if (q) _applyFilter(q);
        }
        function _applyFilter(q) {
          q = String(q || "").trim().toLowerCase();
          [].forEach.call(body.querySelectorAll(".pvm-row"), function (r) {
            r.style.display = (!q || (r.getAttribute("data-q") || "").indexOf(q) >= 0) ? "" : "none";
          });
        }
        function _patchRow(id, r) {
          // A single toggle/ext edit only changes whether THIS row is overridden
          // (its ● dot + revert link). The checkbox/ext inputs already hold the
          // user's value, so there's nothing else to redraw — avoid the full list
          // innerHTML rebuild + global re-wire + re-filter that _repaint does.
          var ov = _ovOf(id);
          var dot = r.querySelector(".pvm-dot"), rv = r.querySelector(".pvm-revert");
          if (dot) dot.style.display = ov ? "" : "none";
          if (rv) rv.style.display = ov ? "" : "none";
        }
        function _wire() {
          [].forEach.call(body.querySelectorAll(".pvm-row"), function (r) {
            var id = r.getAttribute("data-id");
            var ex = r.querySelector(".pvm-expand"), ar = r.querySelector(".pvm-archive"),
                et = r.querySelector(".pvm-ext"), pr = r.querySelector(".pvm-prio"), rv = r.querySelector(".pvm-revert");
            if (ex) ex.onchange = function () { RWP.setOverride(id, { expandable: ex.checked }); _afterChange(id, r); };
            if (ar) ar.onchange = function () { RWP.setOverride(id, { archive: ar.checked }); _afterChange(id, r); };
            if (et && !et.disabled) et.onchange = function () { RWP.setOverride(id, { ext: et.value }); _afterChange(id, r); };
            if (pr) pr.onchange = function () { RWP.setOverride(id, { priority: (+pr.value || 0) }); _afterChange(id, r); };
            // revert resets this row's VALUES to the built-in, so its inputs must
            // be redrawn — a full repaint is correct here (rare, one click).
            if (rv) rv.onclick = function (e) { e.preventDefault(); RWP.clearOverride(id); _afterChange(); };
          });
        }
        function _afterChange(id, r) {
          status("previewer config saved — reload or re-expand a folder to see tree changes");
          // Targeted patch when a single row's override toggled (id+r given);
          // full repaint only when values change out from under the inputs
          // (revert / reset-all → no args).
          if (id && r) { try { _patchRow(id, r); } catch (e) {} return; }
          try { _repaint(); } catch (e) {}
        }
        body.innerHTML =
          '<div style="font-size:11px;color:var(--text-muted,#9aa0a6);margin-bottom:8px">' +
            'The SINGLE source of truth for file→previewer matching AND archive behavior (the tree expand twisty, archive-member URL parsing, and the preview pane all key off these). Changes are saved + applied live, persist across reloads, and a ● marks user-overridden rows.</div>' +
          '<div style="display:flex;gap:6px;margin-bottom:6px">' +
            '<input id="pvm-filter" class="ai-input" type="text" placeholder="filter by id / label / extension…" style="flex:1;font-size:12px">' +
            '<button id="pvm-add" class="ai-btn" style="font-size:11px" title="create a new previewer for custom extensions">➕ Add</button>' +
            '<button id="pvm-reset" class="ai-btn" style="font-size:11px" title="revert ALL user overrides">Reset all</button></div>' +
          // Test-a-filename: run the REAL dispatch for a typed name → show the
          // winning previewer + archive/expand flags, and highlight the chosen
          // row below. Makes precedence (match→sniff→priority) debuggable.
          '<div style="display:flex;gap:6px;margin-bottom:6px;align-items:center">' +
            '<input id="pvm-test" class="ai-input" type="text" placeholder="test a filename… e.g. report.xlsx, data.pylondb, a.zip" style="flex:1;font-size:12px">' +
            '<span id="pvm-test-out" style="flex:0 0 auto;font-size:11px;color:var(--text-muted,#9aa0a6);white-space:nowrap"></span></div>' +
          // Add-previewer form (hidden until ➕ Add): declare a NEW previewer for
          // custom extensions by aliasing an existing renderer (no code).
          '<div id="pvm-addform" style="display:none;gap:6px;margin-bottom:8px;padding:8px;border:1px solid var(--border,#3f4147);border-radius:6px;flex-wrap:wrap;align-items:center">' +
            '<input id="pvm-add-id" class="ai-input" type="text" placeholder="id (e.g. mycfg)" style="flex:0 0 120px;font-size:11px">' +
            '<input id="pvm-add-ext" class="ai-input" type="text" placeholder="extensions (e.g. cfg conf ini)" style="flex:1;min-width:120px;font-size:11px;font-family:monospace">' +
            '<select id="pvm-add-kind" class="ai-input" title="render using this existing renderer" style="flex:0 0 auto;font-size:11px"></select>' +
            '<button id="pvm-add-save" class="ai-btn ai-btn-primary" style="font-size:11px">Create</button>' +
            '<span id="pvm-add-err" style="flex:1 1 100%;font-size:11px;color:var(--color-danger,#cf222e)"></span></div>' +
          '<div id="pvm-list" style="max-height:46vh;overflow:auto"></div>' +
          '<div style="font-size:11px;color:var(--text-muted,#9aa0a6);margin-top:10px;line-height:1.6;border-top:1px solid var(--border,#3f4147);padding-top:8px">' +
            '<b>▸expand</b> = tree-expandable archive (zip-family) · <b>archive</b> = binary, preview-only. <b>➕ Add</b> creates a user previewer for new extensions that renders VIA an existing renderer (a ● / 🗑 marks user ones). Only ext-matched previewers have an editable extension list.<br>' +
            '<b>Also manageable in code:</b> <code>_BUILTIN_PREVIEWERS</code> (src/15_preview2.js) · <code>RemoteWsPreviewers.register</code> · server <code>preview_manifest.py</code>.</div>';
        body.querySelector("#pvm-filter").addEventListener("input", function (e) { _applyFilter(e.target.value); });
        body.querySelector("#pvm-reset").onclick = function () { RWP.clearOverride(null); _afterChange(); };
        // Test-a-filename: real dispatch via RWP.resolve → summary + row highlight.
        var _testEl = body.querySelector("#pvm-test"), _testOut = body.querySelector("#pvm-test-out");
        function _runTest() {
          // clear any prior highlight
          [].forEach.call(body.querySelectorAll(".pvm-row"), function (r) { r.style.background = ""; });
          var nm = (_testEl.value || "").trim();
          if (!nm || !RWP.resolve) { _testOut.textContent = ""; return; }
          var r = RWP.resolve(nm);
          var winner = r.winner || (r.archive) || "(none)";
          var flags = [];
          if (r.expandable) flags.push("▸expandable");
          else if (r.archive) flags.push("archive:" + r.archive);
          _testOut.innerHTML = '→ <b style="color:var(--accent,#4fc3f7)">' + esc(winner) + '</b>' +
            (flags.length ? ' <span style="color:var(--text-muted,#9aa0a6)">(' + esc(flags.join(" ")) + ')</span>' : '') +
            (r.applicable && r.applicable.length > 1 ? ' <span style="color:var(--text-dim,#6b7280)">· also: ' + esc(r.applicable.slice(1).join(", ")) + '</span>' : '');
          // highlight + scroll the winning row into view
          var win = winner;
          var row = body.querySelector('.pvm-row[data-id="' + (window.CSS && CSS.escape ? CSS.escape(win) : win) + '"]');
          if (row) { row.style.background = "var(--accent-bg,rgba(79,195,247,0.12))"; row.scrollIntoView({ block: "nearest" }); }
        }
        _testEl.addEventListener("input", _runTest);
        // Add-previewer: populate the base-renderer dropdown from the registry
        // (only previewers that actually HAVE a renderer can be aliased), toggle
        // the form, and create via RWP.addUserPreviewer.
        (function () {
          var addBtn = body.querySelector("#pvm-add"), form = body.querySelector("#pvm-addform");
          var kindSel = body.querySelector("#pvm-add-kind"), errEl = body.querySelector("#pvm-add-err");
          try {
            var base = _snapshot().filter(function (p) { return p && p.id && p.hasRenderer && !p.archive; });
            kindSel.innerHTML = base.map(function (p) { return '<option value="' + esc(p.id) + '">' + esc(p.id) + '</option>'; }).join("");
          } catch (e) {}
          addBtn.onclick = function () { form.style.display = (form.style.display === "none" ? "flex" : "none"); };
          body.querySelector("#pvm-add-save").onclick = function () {
            errEl.textContent = "";
            if (!RWP.addUserPreviewer) { errEl.textContent = "unavailable"; return; }
            var r = RWP.addUserPreviewer({
              id: body.querySelector("#pvm-add-id").value,
              ext: body.querySelector("#pvm-add-ext").value,
              kind: kindSel.value
            });
            if (!r || !r.ok) { errEl.textContent = (r && r.error) || "failed"; return; }
            form.style.display = "none";
            body.querySelector("#pvm-add-id").value = ""; body.querySelector("#pvm-add-ext").value = "";
            _afterChange();
          };
        })();
        _repaint();
      },
      actions: [{ label: "Close" }]
    });
  }

  // Deep-linking is now a SINGLE canonical ?vfs= param (previewFile owns it).
  // The old AppUI per-tree route params (wpath/lpath) are no longer used for
  // deep-linking; the clear helpers below remain only to strip any residual
  // framework-written route params so the bar stays clean (belt-and-suspenders).
  function renderersDialog(initialTab) {
    var PREVIEWER_PLUGINS = host.previewers();
    var _PREVIEWER_LABELS = host.labels();
    if (!(window.AppUIDialog && AppUIDialog.show)) { status("dialog unavailable"); return; }
    // Built-in types + any CUSTOM ext mappings the user added (persisted in
    // rendererDefaults). This lets a user map ANY extension to a renderer.
    var BUILTIN = [
      { ext: ".md", sample: "doc.md", label: "Markdown (.md)" },
      { ext: ".marp.md", sample: "deck.marp.md", label: "Marp deck (.marp.md)" },
      { ext: ".puml", sample: "d.puml", label: "PlantUML (.puml/.mmd)" },
      { ext: ".html", sample: "p.html", label: "HTML (.html/.svg)" },
      { ext: ".docx", sample: "f.docx", label: "Word (.docx/.pptx/.xlsx/.pdf)" }
    ];
    var builtinExts = BUILTIN.map(function (t) { return t.ext; });
    var customExts = Object.keys(_rendererDefaults()).filter(function (e) { return builtinExts.indexOf(e) < 0; });
    var TYPES = BUILTIN.concat(customExts.map(function (e) {
      return { ext: e, sample: "x" + e, label: "Custom (" + e + ")", custom: true };
    }));
    var allIds = PREVIEWER_PLUGINS.map(function (p) { return p.id; });
    var pluginList = PREVIEWER_PLUGINS.map(function (p) {
      return '<li><b>' + esc(p.label) + '</b> <span class="ws-hint" style="font-size:11px">(' + esc(p.id) + ')</span></li>';
    }).join("");
    var rows = TYPES.map(function (t) {
      var apps = t.custom ? allIds : _applicablePreviewers(t.sample);
      var cur = _rendererDefault(t.ext) || "";
      var opts = '<option value=""' + (cur === "" ? " selected" : "") + '>(plugin default' + (t.custom ? '' : ' — ' + esc(_defaultPreviewer(t.sample))) + ')</option>' +
        apps.map(function (id) { return '<option value="' + id + '"' + (id === cur ? " selected" : "") + '>' + esc(_PREVIEWER_LABELS[id] || id) + '</option>'; }).join("");
      return '<tr><td style="padding:4px 8px">' + esc(t.label) + (t.custom ? ' <a href="#" class="ws-rend-del" data-ext="' + esc(t.ext) + '" style="font-size:11px">✕</a>' : '') + '</td>' +
             '<td style="padding:4px 8px"><select class="ai-input ws-rend-sel" data-ext="' + esc(t.ext) + '" style="font-size:12px">' + opts + '</select></td></tr>';
    }).join("");
    // "Add mapping" row: arbitrary extension → any renderer.
    var addOpts = allIds.map(function (id) { return '<option value="' + id + '">' + esc(_PREVIEWER_LABELS[id] || id) + '</option>'; }).join("");

    // ---- Tab 1: FILE TYPES (ext → engine mapping + the renderer registry) ----
    var typesHtml =
      '<div style="font-size:12px;line-height:1.5">' +
        '<div style="margin-bottom:8px"><b>Default renderer per file type</b> <span class="ws-hint">(a file\'s header dropdown still overrides for the session)</span></div>' +
        '<table style="width:100%;border-collapse:collapse">' + rows + '</table>' +
        '<div style="margin-top:8px;display:flex;gap:6px;align-items:center">' +
          '<input id="ws-rend-newext" class="ai-input" placeholder=".ext (e.g. .csv)" style="width:120px;font-size:12px">' +
          '<select id="ws-rend-newid" class="ai-input" style="font-size:12px">' + addOpts + '</select>' +
          '<button id="ws-rend-add" class="ai-btn" style="font-size:11px">+ Add mapping</button>' +
        '</div>' +
        '<div style="margin-top:12px"><b>Available renderers</b> <span class="ws-hint">(the previewer plugin registry)</span>' +
          '<ul style="margin:4px 0 0 18px">' + pluginList + '</ul></div>' +
        '<div style="margin-top:8px"><a href="#" id="ws-rend-advanced" style="font-size:11px">⚙ Advanced registry (edit expandable / archive / extension lists)…</a></div>' +
      '</div>';

    // ---- Tab 2: RENDERING OPTIONS, grouped PER PREVIEWER (from plugin.options) --
    var _withOpts = PREVIEWER_PLUGINS.filter(function (p) { return p.options && p.options.length; });
    var optsHtml;
    if (!_withOpts.length) {
      optsHtml = '<div class="ws-hint" style="font-size:12px">No configurable rendering options.</div>';
    } else {
      optsHtml = '<div style="font-size:12px;line-height:1.5">' +
        _withOpts.map(function (p) {
          var cur = _previewerOpts(p.id);
          var fields = p.options.map(function (o) {
            var oid = "ws-opt-" + p.id + "-" + o.key;
            // Keep the legacy id #ws-opt-hidden for sysdoc/show_hidden so the
            // ⚙-button re-apply poll + the ?show_hidden= URL alias keep working.
            if (p.id === "sysdoc" && o.key === "show_hidden") oid = "ws-opt-hidden";
            // The sysdoc template option uses id #template_file so _urlTemplate()
            // + the ?template_file= URL alias resolve to the SAME control.
            if (p.id === "sysdoc" && o.key === "template_file") oid = "template_file";
            var val = (typeof cur[o.key] !== "undefined") ? cur[o.key] : o.default;
            // A ?show_hidden= URL param overrides the stored option for the
            // current view — reflect that effective value in the checkbox so the
            // dialog matches what the deep link actually rendered.
            if (p.id === "sysdoc" && o.key === "show_hidden") {
              var _uh = _urlBool("show_hidden");
              if (_uh !== null) val = _uh;
            }
            if (o.type === "checkbox") {
              return '<label style="display:flex;align-items:center;gap:6px;font-size:12px;margin-top:6px">' +
                '<input type="checkbox" class="ws-popt" data-pid="' + esc(p.id) + '" data-key="' + esc(o.key) + '" id="' + oid + '"' +
                (val ? " checked" : "") + '>' + esc(o.label) +
                (o.hint ? ' <span class="ws-hint">(' + esc(o.hint) + ')</span>' : '') + '</label>';
            }
            if (o.type === "select") {
              // Render an empty select now; choices are filled async after the
              // dialog mounts (see the _withOpts.forEach wiring below). The
              // current value is applied once options arrive.
              return '<label style="display:block;font-size:12px;margin-top:6px">' + esc(o.label) +
                ' <select class="ws-popt ws-popt-sel ai-input" data-pid="' + esc(p.id) + '" data-key="' + esc(o.key) +
                '" data-cur="' + esc(val == null ? "" : val) + '" id="' + oid + '" style="font-size:12px">' +
                '<option>…</option></select>' +
                (o.hint ? ' <span class="ws-hint">(' + esc(o.hint) + ')</span>' : '') + '</label>';
            }
            // text fall-through (future options)
            return '<label style="display:block;font-size:12px;margin-top:6px">' + esc(o.label) +
              ' <input type="text" class="ws-popt ai-input" data-pid="' + esc(p.id) + '" data-key="' + esc(o.key) +
              '" id="' + oid + '" value="' + esc(val == null ? "" : val) + '" style="font-size:12px"></label>';
          }).join("");
          return '<div style="margin-bottom:12px"><b>' + esc(p.label) + '</b> ' +
            '<span class="ws-hint" style="font-size:11px">(' + esc(p.id) + ')</span>' + fields + '</div>';
        }).join("") +
        '<div class="ws-hint" style="margin-top:8px">Changes apply when you reopen a document (or via the ⚙ button, which re-renders the current one).</div>' +
        _cliCommandBlock() +
      '</div>';
    }

    // Build the equivalent sysdoc-converter convert.py CLI command for the
    // CURRENTLY-open file + the sysdoc options, so a user can reproduce the
    // render on the command line. Grounded in convert.py's CLI contract:
    //   convert.py <input> --format html [--template <t>] [--hide-hidden]
    // (show_hidden is DEFAULT; --hide-hidden turns it off. NOT --llm-author —
    // that LLM authoring route is being retired; this is the direct convert.)
    function _cliCommandFor() {
        var p = state._lastPreviewPath || "<input file>";
        var opts = _previewerOpts("sysdoc");
        var tmpl = (opts && opts.template_file) || _urlTemplate() || "";
        var parts = ["py -3 apps/documents/sysdoc_converter/convert.py",
                     JSON.stringify(p), "--format html"];
        if (tmpl) parts.push("--template " + JSON.stringify(tmpl));
        if (!opts || !opts.show_hidden) parts.push("--hide-hidden");
        parts.push("-o <output-dir>");
        return parts.join(" ");
    }
    // The equivalent HTTP API call — the SAME request the preview pane makes:
    // POST <base>/v1/vfs/preview {url, template?, show_hidden?} → {html}.
    function _apiCallFor() {
        var p = state._lastPreviewPath || "<input file>";
        var opts = _previewerOpts("sysdoc");
        var tmpl = (opts && opts.template_file) || _urlTemplate() || "";
        var bodyObj = { url: p };
        if (tmpl) bodyObj.template = tmpl;
        if (opts && opts.show_hidden) bodyObj.show_hidden = true;
        var url = (location.origin || "") + BASE + "/v1/vfs/preview";
        return "curl -X POST " + JSON.stringify(url) +
               " -H 'Content-Type: application/json'" +
               " -d " + JSON.stringify(JSON.stringify(bodyObj));
    }
    // The FINAL-OUTPUT request — produce the actual document file (not the HTML
    // preview): POST <base>/v1/vfs/convert {url, format, template?} → raw bytes.
    // The output FORMAT follows the template type (.docx→docx, .pptx→pptx), else
    // defaults to docx when a template is set, html otherwise.
    function _finalApiCallFor() {
        var p = state._lastPreviewPath || "<input file>";
        var opts = _previewerOpts("sysdoc");
        var tmpl = (opts && opts.template_file) || _urlTemplate() || "";
        var fmt = /\.pptx?$/i.test(tmpl) ? "pptx" : (/\.docx?$/i.test(tmpl) ? "docx" : (tmpl ? "docx" : "html"));
        var bodyObj = { url: p, format: fmt };
        if (tmpl) bodyObj.template = tmpl;
        if (opts && opts.show_hidden) bodyObj.show_hidden = true;
        var url = (location.origin || "") + BASE + "/v1/vfs/convert";
        return "curl -X POST " + JSON.stringify(url) +
               " -H 'Content-Type: application/json'" +
               " -d " + JSON.stringify(JSON.stringify(bodyObj)) +
               " --output " + JSON.stringify((p.split("/").pop() || "output").replace(/\.[^.]+$/, "") + "." + fmt);
    }
    function _cliCommandBlock() {
        var cmd = _cliCommandFor();
        var apic = _apiCallFor();
        var finalc = _finalApiCallFor();
        return '<div style="margin-top:14px;border-top:1px solid var(--border,#3f4147);padding-top:10px">' +
            '<div style="font-size:12px"><b>Equivalent CLI (sysdoc-converter)</b></div>' +
            '<div style="display:flex;gap:6px;align-items:flex-start;margin-top:6px">' +
              '<textarea id="ws-cli-cmd" readonly rows="2" class="ai-input" style="flex:1;font:11px/1.5 ui-monospace,monospace;resize:vertical;white-space:pre-wrap;word-break:break-all">' + esc(cmd) + '</textarea>' +
              '<button id="ws-cli-copy" class="ai-btn" style="font-size:11px;white-space:nowrap">Copy</button>' +
            '</div>' +
            '<div style="font-size:12px;margin-top:10px"><b>Equivalent API call — preview</b> ' +
              '<span class="ws-hint" style="font-size:11px">(the POST the preview makes → HTML)</span></div>' +
            '<div style="display:flex;gap:6px;align-items:flex-start;margin-top:6px">' +
              '<textarea id="ws-api-cmd" readonly rows="2" class="ai-input" style="flex:1;font:11px/1.5 ui-monospace,monospace;resize:vertical;white-space:pre-wrap;word-break:break-all">' + esc(apic) + '</textarea>' +
              '<button id="ws-api-copy" class="ai-btn" style="font-size:11px;white-space:nowrap">Copy</button>' +
            '</div>' +
            '<div style="font-size:12px;margin-top:10px"><b>Equivalent API call — final output</b> ' +
              '<span class="ws-hint" style="font-size:11px">(produce the actual document file, e.g. md → docx)</span></div>' +
            '<div style="display:flex;gap:6px;align-items:flex-start;margin-top:6px">' +
              '<textarea id="ws-final-cmd" readonly rows="2" class="ai-input" style="flex:1;font:11px/1.5 ui-monospace,monospace;resize:vertical;white-space:pre-wrap;word-break:break-all">' + esc(finalc) + '</textarea>' +
              '<button id="ws-final-copy" class="ai-btn" style="font-size:11px;white-space:nowrap">Copy</button>' +
            '</div></div>';
    }

    // ---- Preferences + View tab builders (reuse existing getters/setters; no
    //      new persisted keys — the SAME settings, surfaced in one Settings hub).
    function _prefsPaneHtml() {
      return '<div style="font-size:12px;line-height:1.5">' +
        '<div style="margin-bottom:6px"><b>Credentials</b></div>' +
        '<label style="display:flex;gap:8px;align-items:center;margin-bottom:8px;padding:6px 8px;border:1px solid var(--border,#3f4147);border-radius:6px">' +
          '<input type="checkbox" id="ws-set-credconfirm"' + (_credAlwaysConfirm() ? " checked" : "") + '>' +
          '<span style="flex:1">Always confirm document store credential before fetching ' +
            '<span class="ws-hint" style="font-size:11px">(off = silently reuse your signed-in id/pw)</span></span>' +
        '</label>' +
        '<label style="display:flex;gap:8px;align-items:center;margin-bottom:10px;padding:6px 8px;border:1px solid var(--border,#3f4147);border-radius:6px">' +
          '<span style="flex:1">On sign-in, save my id/pw to <code>~/.netrc</code> for docstore/wiki ' +
            '<span class="ws-hint" style="font-size:11px">(durable across pod restarts)</span></span>' +
          '<select id="ws-set-identity" class="ai-input" style="width:auto;font-size:11px;padding:2px 4px">' +
            '<option value="ask">Ask</option><option value="1">Always</option><option value="0">Never</option>' +
          '</select>' +
        '</label>' +
        '<div class="ws-hint" style="font-size:11px">Manage the actual stored entries via the \uD83D\uDD11 <b>Credentials</b> button in the tree toolbar.</div>' +
      '</div>';
    }
    function _viewPaneHtml() {
      return '<div style="font-size:12px;line-height:1.5">' +
        '<div style="margin-bottom:6px"><b>Tree roots</b></div>' +
        '<label style="display:flex;gap:8px;align-items:center;margin-bottom:8px;padding:6px 8px;border:1px solid var(--border,#3f4147);border-radius:6px">' +
          '<input type="checkbox" id="ws-set-common"' + (!commonHidden() ? " checked" : "") + '>' +
          '<span style="flex:1">Show <b>Common</b> (shared read-only area)</span>' +
        '</label>' +
        '<label style="display:flex;gap:8px;align-items:center;margin-bottom:8px;padding:6px 8px;border:1px solid var(--border,#3f4147);border-radius:6px">' +
          '<input type="checkbox" id="ws-set-guest"' + (!guestHidden() ? " checked" : "") + '>' +
          '<span style="flex:1">Show <b>Guest (temp)</b> (pod-local scratch)</span>' +
        '</label>' +
        '<div class="ws-hint" style="font-size:11px">Toggling a root rebuilds the Workspace tree.</div>' +
      '</div>';
    }

    // Tab content + per-tab wiring, migrated onto the shared AppUITabbedDialog
    // primitive (dialog + framework tabs: keyboard + ARIA + lazy per-tab render).
    // Each tab's render(pane) sets its own HTML and wires ONLY its own controls
    // (every querySelector is scoped to `pane`), so the panes are independent.
    function _wireTypes(pane) {
      pane.innerHTML = typesHtml;
      try {
        var _adv = pane.querySelector("#ws-rend-advanced");
        if (_adv) _adv.onclick = function (e) {
          e.preventDefault();
          if (typeof _previewerManagerDialog === "function") _previewerManagerDialog();
          else status("advanced registry unavailable");
        };
      } catch (e) {}
      pane.querySelectorAll(".ws-rend-sel").forEach(function (sel) {
        sel.onchange = function () {
          _setRendererDefault(sel.getAttribute("data-ext"), sel.value);
          status("default renderer for " + sel.getAttribute("data-ext") + " → " + (sel.value || "plugin default"));
        };
      });
      function _reopen() { try { AppUIDialog.close && AppUIDialog.close(); } catch (e) {} setTimeout(function () { renderersDialog("types"); }, 0); }
      var addBtn = pane.querySelector("#ws-rend-add");
      if (addBtn) addBtn.onclick = function () {
        var ex = (pane.querySelector("#ws-rend-newext").value || "").trim().toLowerCase();
        var id = pane.querySelector("#ws-rend-newid").value;
        if (!ex) { status("enter an extension (e.g. .csv)"); return; }
        if (ex[0] !== ".") ex = "." + ex;
        _setRendererDefault(ex, id);
        status("mapped " + ex + " → " + id);
        _reopen();
      };
      pane.querySelectorAll(".ws-rend-del").forEach(function (a) {
        a.onclick = function (e) {
          e.preventDefault();
          _setRendererDefault(a.getAttribute("data-ext"), "");
          status("removed mapping " + a.getAttribute("data-ext"));
          _reopen();
        };
      });
    }
    function _wireOpts(pane) {
      pane.innerHTML = optsHtml;
      _withOpts.forEach(function (p) {
        (p.options || []).forEach(function (o) {
          if (o.type !== "select" || typeof o.choices !== "function") return;
          var oid = "ws-opt-" + p.id + "-" + o.key;
          if (p.id === "sysdoc" && o.key === "template_file") oid = "template_file";
          var selEl = pane.querySelector("#" + (window.CSS && CSS.escape ? CSS.escape(oid) : oid));
          if (!selEl) return;
          var curVal = selEl.getAttribute("data-cur") || "";
          try {
            o.choices(function (choices) {
              selEl.innerHTML = (choices || []).map(function (c) {
                return '<option value="' + esc(c.value) + '"' + (c.value === curVal ? " selected" : "") + '>' + esc(c.label) + '</option>';
              }).join("");
            });
          } catch (e) { /* leave the placeholder */ }
        });
      });
      pane.querySelectorAll(".ws-popt").forEach(function (inp) {
        inp.onchange = function () {
          var pid = inp.getAttribute("data-pid"), key = inp.getAttribute("data-key");
          var val = inp.type === "checkbox" ? inp.checked : inp.value;
          _setPreviewerOpt(pid, key, val);
          if (pid === "sysdoc" && key === "template_file") {
            var tval = (val || "").trim();
            try { state._tmplArg = tval || null; } catch (e) {}
            try { state._tmplForPath = tval ? state._lastPreviewPath : null; } catch (e) {}
            try {
              var u = new URL(window.location.href);
              if (tval) u.searchParams.set("template_file", tval);
              else u.searchParams.delete("template_file");
              history.replaceState(history.state, "", u.pathname + (u.search || "") + u.hash);
            } catch (e) {}
            var lp = state._lastPreviewPath, nm = lp ? (String(lp).split("/").pop() || lp) : null;
            if (lp && nm) {
              // Force the sysdoc previewer for this file's ext so the template is
              // honored (otherwise a .md stays on the plain-markdown previewer).
              try { _rememberPreviewer(nm, "sysdoc"); } catch (e) {}
              state._lastPreviewPath = null;
              try { previewFile(nm, lp); } catch (e) {}
              status("sysdoc: applied template '" + (tval || "(none)") + "' to " + nm);
              return;
            }
          }
          if (pid === "sysdoc" && key === "show_hidden") {
            try {
              var u2 = new URL(window.location.href);
              if (val) u2.searchParams.set("show_hidden", "1");
              else u2.searchParams.delete("show_hidden");
              history.replaceState(history.state, "", u2.pathname + (u2.search || "") + u2.hash);
            } catch (e) {}
            var lp2 = state._lastPreviewPath, nm2 = lp2 ? (String(lp2).split("/").pop() || lp2) : null;
            if (lp2 && nm2) {
              state._lastPreviewPath = null;
              try { previewFile(nm2, lp2); } catch (e) {}
              status("sysdoc: show hidden " + (val ? "on" : "off") + " → " + nm2);
              return;
            }
          }
          status(pid + ": " + key + " → " + val + " (reopen a doc to apply)");
          try { var _c = pane.querySelector("#ws-cli-cmd"); if (_c) _c.value = _cliCommandFor(); } catch (e) {}
          try { var _a = pane.querySelector("#ws-api-cmd"); if (_a) _a.value = _apiCallFor(); } catch (e) {}
          try { var _fa = pane.querySelector("#ws-final-cmd"); if (_fa) _fa.value = _finalApiCallFor(); } catch (e) {}
        };
      });
      function _copy(btnId, taId, okMsg) {
        var btn = pane.querySelector("#" + btnId);
        if (!btn) return;
        btn.onclick = function () {
          var ta = pane.querySelector("#" + taId);
          if (!ta) return;
          try {
            if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(ta.value);
            else { ta.select(); document.execCommand("copy"); }
            status(okMsg);
          } catch (e) { ta.select(); status("select + copy the command"); }
        };
      }
      _copy("ws-cli-copy", "ws-cli-cmd", "CLI command copied");
      _copy("ws-api-copy", "ws-api-cmd", "API call copied");
      _copy("ws-final-copy", "ws-final-cmd", "final-output API call copied");
    }
    function _wirePrefs(pane) {
      pane.innerHTML = _prefsPaneHtml();
      var _setCredBox = pane.querySelector("#ws-set-credconfirm");
      if (_setCredBox) _setCredBox.onchange = function () {
        _setCredAlwaysConfirm(_setCredBox.checked);
        status(_setCredBox.checked ? "document store: confirm each time" : "document store: silently reuse login");
      };
      var _setIdentity = pane.querySelector("#ws-set-identity");
      if (_setIdentity) { _setIdentity.value = _netrcIdentityPref();
        _setIdentity.onchange = function () { _setNetrcIdentityPref(_setIdentity.value); status("netrc identity: " + _setIdentity.value); }; }
    }
    function _wireView(pane) {
      pane.innerHTML = _viewPaneHtml();
      function _rebuildWs() {
        try { state._wsFeShape = null; if (state._wsHost) renderWorkspace(state._wsHost); } catch (e) {}
      }
      var _setCommon = pane.querySelector("#ws-set-common");
      if (_setCommon) _setCommon.onchange = function () {
        try { if (_setCommon.checked) _ls.remove("hideCommon"); else _ls.set("hideCommon", "1"); } catch (e) {}
        _rebuildWs(); status(_setCommon.checked ? "Common shown" : "Common hidden");
      };
      var _setGuest = pane.querySelector("#ws-set-guest");
      if (_setGuest) _setGuest.onchange = function () {
        try { if (_setGuest.checked) _ls.remove("hideGuest"); else _ls.set("hideGuest", "1"); } catch (e) {}
        _rebuildWs(); status(_setGuest.checked ? "Guest shown" : "Guest hidden");
      };
    }

    var _initial = ["opts", "prefs", "view"].indexOf(initialTab) >= 0 ? initialTab : "types";
    if (window.AppUITabbedDialog && AppUITabbedDialog.open) {
      AppUITabbedDialog.open({
        title: "Preview & Settings", width: "480px", active: _initial,
        tabs: [
          { id: "types", labelHtml: "File types", render: _wireTypes },
          { id: "opts", labelHtml: "Rendering options", render: _wireOpts },
          { id: "prefs", labelHtml: "Preferences", render: _wirePrefs },
          { id: "view", labelHtml: "View", render: _wireView }
        ]
      });
      return;
    }

    // Fallback (older vendored AppUI without AppUITabbedDialog): hand-bound tabs.
    var box = document.createElement("div");
    box.innerHTML =
      '<div class="ai-tab-strip ws-rend-tabs" style="padding-left:0;padding-right:0;margin-bottom:10px">' +
        '<button class="ai-tab ws-rtab" data-tab="types">File types</button>' +
        '<button class="ai-tab ws-rtab" data-tab="opts">Rendering options</button>' +
        '<button class="ai-tab ws-rtab" data-tab="prefs">Preferences</button>' +
        '<button class="ai-tab ws-rtab" data-tab="view">View</button>' +
      '</div>' +
      '<div class="ws-rpane" data-tab="types"></div>' +
      '<div class="ws-rpane" data-tab="opts" style="display:none"></div>' +
      '<div class="ws-rpane" data-tab="prefs" style="display:none"></div>' +
      '<div class="ws-rpane" data-tab="view" style="display:none"></div>';
    var _paneByTab = {};
    box.querySelectorAll(".ws-rpane").forEach(function (p) { _paneByTab[p.getAttribute("data-tab")] = p; });
    var _wired = {};
    function _fillPane(id) {
      if (_wired[id]) return; _wired[id] = true;
      if (id === "types") _wireTypes(_paneByTab.types);
      else if (id === "opts") _wireOpts(_paneByTab.opts);
      else if (id === "prefs") _wirePrefs(_paneByTab.prefs);
      else if (id === "view") _wireView(_paneByTab.view);
    }
    var _tabStrip = box.querySelector(".ws-rend-tabs");
    var _panes = [].slice.call(box.querySelectorAll(".ws-rpane"));
    var _tabsApi = null;
    function _paintTabs(id) {
      box.querySelectorAll(".ws-rtab").forEach(function (b) {
        b.classList.toggle("is-active", b.getAttribute("data-tab") === id);
      });
      _panes.forEach(function (p) { p.style.display = (p.getAttribute("data-tab") === id) ? "" : "none"; });
    }
    function _activateTab(tab) {
      _fillPane(tab);
      if (_tabsApi && _tabsApi.switch) { _tabsApi.switch(tab); }
      _paintTabs(tab);
    }
    if (window.AppUITabs && AppUITabs.bind) {
      try {
        _tabsApi = AppUITabs.bind({ container: _tabStrip, panels: _panes,
          onSwitch: function (t) { var id = t && t.id; _fillPane(id); _paintTabs(id); } });
      } catch (e) { _tabsApi = null; }
    }
    box.querySelectorAll(".ws-rtab").forEach(function (b) {
      b.onclick = function () { _activateTab(b.getAttribute("data-tab")); };
    });
    _activateTab(_initial);
    AppUIDialog.show({ title: "Preview settings", width: "480px", body: box, buttons: [{ text: "Close" }] });
  }
  // Stable per-chat SESSION id (persisted per user) so the server's steering
  // inbox + job→conversation auto-resume target THIS chat. Reset on New chat.
  return { renderersDialog, _previewerManagerDialog };
}
