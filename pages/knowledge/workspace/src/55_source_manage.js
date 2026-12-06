  function manageSourcesDialog() {
    if (!(window.AppUIDialog && (AppUIDialog.show || AppUIDialog.open))) return;
    refreshSources().then(function (sources) {
      var kindIcon = { gitlab: "🦊", http: "🌐", [_docKind()]: "📑", upload: "📤", path: "🔗" };
      var connected = _workspaceReady();
      _dlgOpen({ title: "Data sources", width: 580,
      render: function (body, dlg) {
        // 1) AVAILABLE data sources — always shown, so the user can SEE what's
        //    possible (and that some work with no connection). Each row is
        //    clickable to start that kind; remote-only kinds are marked +
        //    disabled when not connected.
        var avail = '<div class="ai-dialog-label" style="margin-bottom:4px">Available sources</div>' +
          SOURCE_KINDS.map(function (k) {
            var usable = !k.needsRemote || connected;
            var badge = k.guestOk ? '<span class="ws-hint" style="color:var(--accent,#7aa2f7)">no connection needed</span>'
                      : (connected ? '<span class="ws-hint">remote</span>'
                                   : '<span class="ws-hint" style="color:var(--text-muted,#888)">needs connection</span>');
            return '<div class="ws-srcpick" data-kind="' + esc(k.v) + '" ' +
              'style="display:flex;gap:8px;align-items:flex-start;padding:7px 8px;border:1px solid var(--border,#3f4147);' +
              'border-radius:6px;margin-bottom:6px;cursor:' + (usable ? "pointer" : "default") + ';opacity:' + (usable ? "1" : ".55") + '">' +
              '<div style="flex:1;min-width:0">' +
                '<div style="font-weight:600">' + esc(k.l) + '</div>' +
                '<div class="ws-hint" style="font-size:11px">' + esc(k.desc || "") + '</div>' +
              '</div>' + '<div style="white-space:nowrap;font-size:11px">' + badge + '</div>' +
            '</div>';
          }).join("");
        if (!connected) {
          avail += '<p class="ai-dialog-hint" style="margin:4px 0 10px">Not connected — ' +
            '<b>Upload</b> lands in your Guest (temp) workspace. ' +
            '<a href="#" id="src-connect">Connect to a remote</a> to enable the others.</p>';
        }

        // 2) ADDED sources (the manifest). Only populated when connected (the
        //    manifest lives on the remote); for guest we show a short note.
        var added = '<div class="ai-dialog-label" style="margin:12px 0 4px">Added to workspace</div>';
        if (!sources.length) {
          added += '<p class="ai-dialog-hint" style="margin:0">' +
            (connected ? "None yet — pick a source above."
                       : "Guest uploads appear directly in the Guest (temp) tree.") + '</p>';
        } else {
          added += sources.map(function (s) {
            var resyncable = s.kind !== "upload";
            return '<div class="ws-src-row" data-id="' + esc(s.id) + '" style="display:flex;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid var(--border,#3f4147)">' +
              '<span style="font-size:16px">' + (kindIcon[s.kind] || "📦") + '</span>' +
              '<div style="flex:1;min-width:0">' +
                '<div style="font-weight:600;overflow:hidden;text-overflow:ellipsis">' + esc(s.local_path || s.name || "") + '</div>' +
                '<div class="ws-hint" style="font-size:11px;overflow:hidden;text-overflow:ellipsis">' + esc(s.kind) + " · " + esc(s.origin || "") + (s.ref ? " @" + esc(s.ref) : "") + (s.sha ? " (" + esc(s.sha) + ")" : "") + '</div>' +
                (s.comment ? ('<div style="font-size:11px;color:var(--accent,#7aa2f7);white-space:pre-wrap;word-break:break-word;margin-top:2px">💬 ' + esc(s.comment) + '</div>') : "") +
                (s.imported_from ? ('<div class="ws-hint" style="font-size:10px;color:var(--text-dim,#6b7280);overflow:hidden;text-overflow:ellipsis;margin-top:1px" title="' + esc(s.imported_from) + '">↩ from ' + esc(String(s.imported_from).split("/").pop() || s.imported_from) + '</div>') : "") +
              '</div>' +
              (resyncable ? '<button class="ai-btn ws-src-resync" style="font-size:11px">↻</button>' : "") +
              '<button class="ai-btn ws-src-del" title="Remove (keep files)" style="font-size:11px">🗑</button>' +
              '<button class="ai-btn ws-src-delf ai-dialog-danger" title="Remove + delete files" style="font-size:11px">⌫</button>' +
            '</div>';
          }).join("");
        }
        body.innerHTML = avail + added;

        // Wire the available-source picker rows.
        body.querySelectorAll(".ws-srcpick").forEach(function (row) {
          var kind = row.getAttribute("data-kind");
          var k = SOURCE_KINDS.filter(function (x) { return x.v === kind; })[0];
          var usable = !(k && k.needsRemote) || connected;
          if (!usable) return;
          row.onclick = function () {
            if (state._menuTarget) state._menuTarget = Object.assign({}, state._menuTarget);
            dlg.close(); addSourceDialog(kind);
          };
        });
        var cx = body.querySelector("#src-connect");
        if (cx) cx.onclick = function (e) { e.preventDefault(); dlg.close(); signInDialog(); };

        function afterChange() {
          dlg.close(); refreshSources().then(function () {
            state._wsFeShape = null; if (state._wsHost) { try { renderWorkspace(state._wsHost); } catch (e) {} }
          });
        }
        body.querySelectorAll(".ws-src-row").forEach(function (row) {
          var id = row.getAttribute("data-id");
          var rs = row.querySelector(".ws-src-resync");
          if (rs) rs.onclick = function () { status("resyncing …"); jpost("/v1/ws/source/" + encodeURIComponent(id) + "/resync", {}).then(function (r) { status(r.ok && r.j && r.j.ok ? "resynced" : ("resync failed: " + ((r.j && r.j.error) || r.status))); afterChange(); }); };
          row.querySelector(".ws-src-del").onclick = function () { jmethod("DELETE", "/v1/ws/source/" + encodeURIComponent(id)).then(function () { status("source removed"); afterChange(); }); };
          row.querySelector(".ws-src-delf").onclick = function () { jmethod("DELETE", "/v1/ws/source/" + encodeURIComponent(id) + "?files=1").then(function () { status("source + files removed"); afterChange(); }); };
        });
      },
      actions: [{ label: "Close" }], });
    });
  }
  function attachFile(en, full) {
    // PREVIEW ONLY — do NOT set state.attached here. Clicking a file to VIEW it
    // must not silently attach it to the next chat message (that made a plain
    // "hi" look like the user shared a document). Attaching is an EXPLICIT action
    // via the tree's 📎 "Attach to chat" menu (attachWorkspacePath).
    previewFile(en.name, full);
    status("previewing " + en.name);
  }

  // Content area: read + preview a remote file's text (like file-storage's
  // content pane). Big files are truncated; binary shows a notice.
  function _loadingHtml(label) {
    // Inject the spin keyframes once (shared by content + split areas).
    if (!document.getElementById("ws-spin-css")) {
      var st = document.createElement("style");
      st.id = "ws-spin-css";
      st.textContent = "@keyframes ws-spin{to{transform:rotate(360deg)}}" +
        ".ws-spin{display:inline-block;width:22px;height:22px;border:2.5px solid var(--border,#4b4e55);" +
        "border-top-color:var(--accent,#7aa2f7);border-radius:50%;animation:ws-spin .7s linear infinite}" +
        ".ws-dirty{box-shadow:0 0 0 1px var(--accent,#7aa2f7) inset;font-weight:600}" +
        ".tree-icon-badge.idx-ok{color:var(--accent,#7aa2f7);filter:none;opacity:.9}" +
        ".tree-icon-badge.idx-fail{color:var(--color-warning,#e0a23b)}";
      document.head.appendChild(st);
    }
    return '<div class="ws-loading" style="display:flex;flex-direction:column;align-items:center;' +
      'justify-content:center;gap:10px;height:100%;min-height:120px;color:var(--text-muted,#949ba4)">' +
      '<span class="ws-spin"></span><span style="font-size:12px">' + (label || "Loading…") + '</span></div>';
  }
