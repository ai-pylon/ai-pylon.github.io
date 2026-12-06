  // ---- what the Workspace gives the shared chat surface each turn (TOOL_PLATFORM #1) -------------------------
  // Build a compact "current view" context dict from what the user is looking at (open file / open folder).
  // Listings are name-only + capped; filled async so a turn never blocks. Returns null when nothing is open.
  function _currentViewContext() {
    var _curFile = state._lastPreviewPath
      ? (typeof sshUrl === "function" ? sshUrl(state._lastPreviewPath) : String(state._lastPreviewPath))
      : null;
    var _curFolder = state._lastFolderPath || null;
    if (!_curFolder && _curFile) {
      var _sl = String(_curFile).lastIndexOf("/");
      if (_sl > 0) _curFolder = String(_curFile).slice(0, _sl);
    }
    if (!_curFile && !_curFolder) return null;
    var _root = "";
    try { _root = (typeof workspaceRoot === "function" ? workspaceRoot() : "") || state.workspacePath || ""; } catch (e) { _root = state.workspacePath || ""; }
    var ctx = { root: _root || null, current_file: _curFile, current_folder: _curFolder,
                root_files: null, current_folder_files: null };
    // the cwd listing: served from a per-folder cache (fresh for 30 s; any live file-watch change drops it -
    // 15_preview2h_watch calls _wsFolderListDrop) so a turn neither waits for nor repeats a /v1/vfs/list; refreshed in the background
    try {
      if (_curFolder) {
        var _c = _wsFolderListCache[_curFolder];
        if (_c) ctx.current_folder_files = _c.names;
        if (!_c || (Date.now() - _c.at) > 30000) {
          jpost("/v1/vfs/list", { url: _curFolder, limit: 100 }).then(function (r) {
            var j = (r && r.j) || {};
            if (r.ok && Array.isArray(j.entries)) {
              var names = j.entries.map(function (e) {
                if (!(e && e.name)) return null;
                var nm = e.name + (e.kind === "dir" ? "/" : "");
                if (e.link || e.mount || e.ref || e.refKind) nm += " [vfs-mount]";
                return nm;
              }).filter(Boolean).slice(0, 100);
              _wsFolderListCache[_curFolder] = { at: Date.now(), names: names };
              ctx.current_folder_files = names;
            }
          }).catch(function () {});
        }
      }
    } catch (e) {}
    return ctx;
  }
  var _wsFolderListCache = Object.create(null);
  function _wsFolderListDrop(folder) {
    try { if (folder) delete _wsFolderListCache[folder]; else _wsFolderListCache = Object.create(null); } catch (e) {}
  }

  // The APP showing the open file declares read-only analysis ops (manifest previewers[].chat.tools): this
  // turn may use them. They are ordinary catalog tools "<app_id>.<op>"; the page context names the file to pass
  // as `src` (and the on-screen view). The surface adds them to the turn's extra_scope (CAP.turnScope).
  function _wsViewerToolIds() {
    try {
      var av = (typeof window._wsActiveViewer === "function") ? window._wsActiveViewer() : null;
      if (!av || !av.app_id) return [];
      return (av.tools || []).filter(Boolean).map(function (t) { return av.app_id + "." + t; });
    } catch (e) { return []; }
  }

  // ...and the shown file is BOUND as their `src` (the server forces it onto the model's calls of that app's
  // tools; apphost applies it only to ops that declare a `src` param), so a call can't target another file.
  function _wsViewerBind() {
    try {
      var av = (typeof window._wsActiveViewer === "function") ? window._wsActiveViewer() : null;
      if (!av || !av.app_id || !av.src) return null;
      var b = {}; b[av.app_id] = { src: String(av.src) };
      return b;
    } catch (e) { return null; }
  }

  // 🔗 Save a LIVE link to this conversation into a workspace folder: a kind='chat' reference node whose target
  // is the canonical saved transcript (.pylon-ws/chats/<id>.json, kept current by the history provider), so the
  // link always opens the latest state. The surface passes its exported transcript; the session id + messages
  // come from the surface itself.
  function linkChatToFolder() {
    var sb = state._wsChatSurface && state._wsChatSurface.surface;
    var hist = [];
    try { hist = (sb && sb.chat && sb.chat.getHistory) ? sb.chat.getHistory() : []; } catch (e) { hist = []; }
    hist = (hist || []).filter(function (m) { return m && (m.role === "user" || m.role === "assistant") && m.content; })
      .map(function (m) { return { role: m.role, text: m.content }; });
    if (!hist.length) { status("nothing to link yet — send a message first"); return; }
    if (typeof _workspaceReady === "function" && !_workspaceReady()) {
      status("workspace not available — connect to the remote, or run locally"); return;
    }
    var sess = (sb && sb.sessionId) || _wsNewChatId();
    var u0 = hist.filter(function (m) { return m.role === "user"; })[0];
    var title = (u0 ? String(u0.text) : "Conversation").replace(/\s+/g, " ").trim().slice(0, 60) || "Conversation";
    if (typeof _dlgOpen !== "function" || typeof _folderPicker !== "function") { status("link dialog unavailable here"); return; }
    var defFolder = String(state._wfCwd || state._cwd || "").replace(/^__root\d+\//, "").replace(/^\/+|\/+$/g, "");
    _dlgOpen({
      title: "Link conversation to a folder", width: 480,
      render: function (body, dlg) {
        body.innerHTML =
          '<label class="ai-dialog-field"><span class="ai-dialog-label">Link name</span>' +
          '<input id="cl-name" class="ai-input" value="' + esc(title) + '"></label>' +
          '<label class="ai-dialog-field"><span class="ai-dialog-label">Destination folder</span></label>' +
          '<div id="cl-pick"></div>' +
          '<div class="ws-hint" style="margin-top:6px">A live link (🔗) — always opens the latest state of this conversation.</div>' +
          '<div id="cl-stat" class="ws-hint" style="margin-top:4px"></div>';
        var nameEl = body.querySelector("#cl-name"), clStat = body.querySelector("#cl-stat");
        var pick = _folderPicker(body.querySelector("#cl-pick"), defFolder);
        dlg._save = function () {
          var nm = (nameEl.value || "").trim() || title;
          var dir = pick.get();
          clStat.style.color = ""; clStat.textContent = "linking…";
          jpost("/v1/ws/chat/link", { session: sess, dest_folder: dir, name: nm, title: title,
                                      backend: (typeof activeBackend === "function" ? activeBackend() : ""), history: hist })
            .then(function (r) {
              if (r.ok && r.j && r.j.ok) {
                status("🔗 linked conversation → " + r.j.path);
                try { if (state._wsFe && state._wsFe.refresh) state._wsFe.refresh(dir); } catch (e) {}
                try { if (typeof _wfFe !== "undefined" && _wfFe && _wfFe.refresh) _wfFe.refresh(dir); } catch (e) {}
                dlg.close();
              }
              else { clStat.style.color = "var(--color-danger,#ed4245)"; clStat.textContent = "link failed: " + ((r.j && r.j.error) || r.status); }
            }).catch(function (e) { clStat.style.color = "var(--color-danger,#ed4245)"; clStat.textContent = "link failed: " + (e && e.message); });
          return false;   // keep the dialog open until the async result
        };
      },
      actions: [
        { label: "Link", primary: true, onClick: function (dlg) { return dlg._save ? dlg._save() : true; } },
        { label: "Cancel" }
      ]
    });
  }
  function _wsNewChatId() {
    return "wsc-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
  }
