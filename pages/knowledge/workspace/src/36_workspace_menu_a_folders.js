    function _folderActionItems(absPath, selfFsFlag) {
      var _it = [];
      _it.push({ label: "➕ Add to Workspace", action: function () { try { addToWorkspace(absPath, "dir"); } catch (e) {} } });
      // #40: register THIS folder as its OWN workspace in ONE click — the
      // explicit, user-driven generalization of the deep-link auto-mount (which
      // only ever auto-registered a sibling of the active workspace). POSTs
      // /v1/ws/workspace/add with the folder's absolute path + leaf name, then
      // re-renders so the new workspace root appears. (Use "Add to Workspace"
      // above to reference it INTO the active workspace as a link instead.)
      _it.push({ label: "🗂 Register as workspace", action: function () {
        var _nm = String(absPath || "").replace(/[\\/]+$/, "").split(/[\\/]/).pop() || "workspace";
        status("registering " + _nm + " as a workspace…");
        jpost("/v1/ws/workspace/add", { path: absPath, name: _nm }).then(function (r) {
          if (r.ok && r.j && r.j.ok) {
            status(r.j.existing ? ("already a workspace — updated: " + _nm) : ("workspace registered: " + _nm));
            state._wsRegistry = null; state._wsFeShape = null; state._wsfolderShape = null;
            _reRender();
          } else {
            status("register failed: " + ((r.j && r.j.error) || r.status));
          }
        }).catch(function (e) { status("register failed: " + (e && e.message)); });
      } });
      _it.push({ label: "📎 Attach to chat", action: function () { try { attachWorkspacePath(absPath); } catch (e) {} } });
      _it.push({ label: "💬 Use as chat context", action: function () { try { useAsChatContext(absPath, "dir"); } catch (e) {} } });
      _it.push({ label: "📊 Folder summary", action: function () { try { _openFolderTable(sshUrl(absPath), (node && node.name) || "folder"); } catch (e) {} } });
      if (typeof indexFolder === "function") _it.push({ label: "🔎 Index this folder", action: function () { try { indexFolder(sshUrl(absPath)); } catch (e) {} } });
      if (typeof searchFolderDialog === "function") _it.push({ label: "🔍 Search this folder…", action: function () { try { searchFolderDialog(sshUrl(absPath)); } catch (e) {} } });
      // #14: declared kind:action surfaces with on:"folder" (e.g.
      // platform/downloader's "Download a URL here…") — folded in from the live
      // surface catalog so a NEW folder action from ANY app appears without
      // editing this builder. A folder action PROMPTS for a url and invokes the
      // surface op with save_to=<this folder>.
      try {
        var _cat = state._wfSurfaces;
        var _acts = (_cat && _cat.by_kind && _cat.by_kind.action) || [];
        _acts.forEach(function (s) {
          if (!s || s.on !== "folder") return;
          var _lbl = (s.icon ? s.icon + " " : "") + (s.label || s.id || s.app_id);
          _it.push({ label: _lbl, action: function () {
            try {
              var _url = window.prompt((s.label || "URL") + " — enter the URL to fetch into this folder:", "");
              if (!_url) return;
              var _opId = s.op || "";
              var _app = _opId.indexOf("/") >= 0 ? _opId.slice(0, _opId.lastIndexOf(".")) : s.app_id;
              var _op = _opId.indexOf("/") >= 0 ? _opId.slice(_opId.lastIndexOf(".") + 1) : _opId;
              status((s.label || _op) + "…");
              fetch("/v1/apps/" + _app + "/" + _op, {
                method: "POST", credentials: "same-origin",
                headers: { "Content-Type": "application/json", "X-Confirm": "true" },
                body: JSON.stringify({ url: _url, save_to: sshUrl(absPath), confirm: true })
              }).then(function (r) { return r.json(); }).then(function (j) {
                status((j && j.ok) ? ((s.label || _op) + " done") : ((s.label || _op) + " failed: " + ((j && (j._error || j.error)) || "error")));
                if (j && j.ok && typeof _reRender === "function") _reRender();
              }).catch(function (e) { status((s.label || _op) + " failed: " + (e && e.message)); });
            } catch (e) { try { status("action failed: " + e.message); } catch (e2) {} }
          } });
        });
      } catch (e) { /* best-effort — no surface catalog yet */ }
      // 🧹 Consolidate a legacy folder-root <Name>.pylondb + redundant stray
      // sub-indexes into the canonical {folder}/.pylon-ws/workspace.pylondb.
      if (typeof migrateCleanIndex === "function") _it.push({ label: "🧹 Consolidate index → .pylon-ws", action: function () { try { migrateCleanIndex(sshUrl(absPath)); } catch (e) {} } });
      if (selfFsFlag) {
        _it.push({ label: "🗔 Open in File Explorer", action: function () {
          jpost("/v1/vfs/reveal", { url: absPath }).then(function (r) {
            status(r && r.j && r.j.ok ? "revealed in File Explorer" : "could not reveal: " + ((r.j && r.j.error) || r.status));
          }).catch(function (e) { status("reveal failed: " + e.message); });
        } });
        // 🧹 FREE UP SPACE — only for a folder on OneDrive (Files-On-Demand).
        // Dehydrates hydrated files to online-only, reclaiming local disk. The
        // cloud copy stays; nothing is deleted. Gated on a OneDrive path segment.
        if (/[\\/]onedrive/i.test(String(absPath || "")) && typeof freeUpSpace === "function") {
          _it.push({ label: "🧹 Free up space (OneDrive)…", action: function () { try { freeUpSpace(absPath); } catch (e) {} } });
        }
      }
      return _it;
    }

    if (kind === "root" || kind === "roots") return _buildWorkspaceRootMenu({ kind, node, be, isGitlab, isCommon, isSelfFs, _reRender, _gitlabLinks, _folderActionItems, newWorkspaceDialog, jpost, status, state, _dlgOpen, esc, _pushConfigItems, signInDialog, addGitlabLinkDialog, addGerritLinkDialog, removeProfile, profileKey, loadProfiles });
    if (kind !== "folder" && kind !== "file") return [];

    // Resolve the node's REAL path via its OWN backend (self-FS/guest/common),
    // stripping the synthetic "__rootN/" tree-key prefix; fall back to wsBackend.
