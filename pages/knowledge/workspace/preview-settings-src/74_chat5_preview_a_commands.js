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
