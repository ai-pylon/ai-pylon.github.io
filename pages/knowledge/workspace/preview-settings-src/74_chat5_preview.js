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
