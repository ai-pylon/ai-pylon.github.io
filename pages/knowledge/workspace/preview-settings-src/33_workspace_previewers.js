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
