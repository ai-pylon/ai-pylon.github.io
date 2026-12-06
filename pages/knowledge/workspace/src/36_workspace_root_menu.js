  // Root-specific menu policy with host-provided workspace and endpoint services.
  function _buildWorkspaceRootMenu({ kind, node, be, isGitlab, isCommon, isSelfFs, _reRender, _gitlabLinks, _folderActionItems, newWorkspaceDialog, jpost, status, state, _dlgOpen, esc, _pushConfigItems, signInDialog, addGitlabLinkDialog, addGerritLinkDialog, removeProfile, profileKey, loadProfiles }) {
    // Root-level actions (remove a linked gitlab repo / hide Common / workspace).
    if (kind === "root" || kind === "roots") {
      // ENDPOINT ROOT (GitLab/Gerrit server, SSH host, remote-ws instance) — a
      // physical source, NOT an FS folder. Its absPath is a url/host, so the
      // FS-folder root actions (Register as workspace, summary, reveal) would
      // 400. Offer only endpoint-appropriate actions.
      var _rootBid = (be && be.__id) || "";
      var _rootEp = node && node.data && node.data.endpoint;
      if (/^vfs:(ep|codesrv):/.test(_rootBid) || (_rootEp && _rootEp !== "local")) {
        var _eitems = [];
        var _epHost = (node.data && node.data.epHost) || "";
        if (_rootEp === "ssh" && typeof signInDialog === "function" && !(node.data && node.data.connected)) {
          _eitems.push({ label: "🔌 Connect", action: function () { try { signInDialog({ host: _epHost || undefined }); } catch (e) {} } });
        }
        // #4: ADD A REPO ON THIS HOST — prefill the dialog's server from the
        // right-clicked server root (one-click 'add a repo here'). Gerrit gets an
        // add-project action too (previously only gitlab had one).
        if (_rootEp === "gitlab" && typeof addGitlabLinkDialog === "function") {
          _eitems.push({ label: "➕ Add a repo on " + (_epHost || "this host") + "…",
                         action: function () { try { addGitlabLinkDialog({ host: _epHost }); } catch (e) { try { addGitlabLinkDialog(); } catch (e2) {} } } });
        }
        if (_rootEp === "gerrit" && typeof addGerritLinkDialog === "function") {
          _eitems.push({ label: "➕ Add a project on " + (_epHost || "this host") + "…",
                         action: function () { try { addGerritLinkDialog(undefined, _epHost); } catch (e) { try { addGerritLinkDialog(); } catch (e2) {} } } });
        }
        // #3: REMOVE A DEAD SSH HOST — drop its connect profile so a stale/
        // unreachable host (only ever offering the sign-in hint) stops showing as
        // a permanent ○ root. Only for a NOT-connected, profile-backed host.
        if (_rootEp === "ssh" && _epHost && !(node.data && node.data.connected)) {
          _eitems.push({ label: "✕ Remove this host", danger: true, action: function () {
            var _removed = false;
            // Profiles are keyed user@host; we may not know the user, so filter
            // by host and drop each matching profile via the keyed removeProfile.
            try {
              if (typeof removeProfile === "function" && typeof profileKey === "function" && typeof loadProfiles === "function") {
                (loadProfiles() || []).forEach(function (p) {
                  if (p && String(p.host || "").toLowerCase() === String(_epHost).toLowerCase()) { removeProfile(profileKey(p)); _removed = true; }
                });
              }
            } catch (e) {}
            status(_removed ? ("removed SSH host " + _epHost) : ("no saved profile for " + _epHost));
            _reRender();
          } });
        }
        _eitems.push({ label: "↻ Refresh", action: function () { _reRender(); } });
        return _eitems;
      }
      if (isGitlab) {
        var _gpath = (be && be.repoPath) || (node && node.name) || "";
        return [{ label: "✕ Remove linked repo", action: function () {
          _gitlabLinks.remove(_gpath, function () { _reRender(); status("removed linked repo"); });
        } }];
      }
      if (isCommon) return [{ label: "✕ Remove Common from view", action: function () {
        try { _ls.set("hideCommon", "1"); } catch (e) {}
        _reRender(); status("Common hidden — restore via Settings ▸ Show Common");
      } }];
      // A registered WORKSPACE root (node.data.workspace): treat it as a NORMAL
      // FOLDER (add/attach/summary/index/search/reveal) PLUS its workspace
      // functions (sub-workspace / rename / set-active / move / remove / delete).
      var _ws = node && node.data && node.data.workspace;
      var _ritems = [];
      // Normal folder actions FIRST — resolve the root's own absolute path via
      // its backend (per-root backendRef; path "" = the root itself).
      var _wsAbs = "";
      try { _wsAbs = (be && be.absPath) ? be.absPath({ path: "" }) : ((_ws && _ws.path) || ""); } catch (e) { _wsAbs = (_ws && _ws.path) || ""; }
      if (_wsAbs) {
        _folderActionItems(_wsAbs, isSelfFs).forEach(function (it) { _ritems.push(it); });
        _ritems.push({ separator: true });
      }
      if (_ws && _ws.id) {
        _ritems.push({ label: "➕ New sub-workspace here…", action: function () { try { newWorkspaceDialog(_ws.id); } catch (e) {} } });
        // Inter-workspace: link ANOTHER workspace (a ws:// link at this root) so
        // every question on this one also searches it (workspace.link.add).
        if (typeof linkWorkspaceDialog === "function" && _ws.path) {
          _ritems.push({ label: "🗂 Link another workspace (ask across)…", action: function () {
            try { linkWorkspaceDialog(_ws.path, _ws.name || ""); } catch (e) { status("link failed: " + (e && e.message)); }
          } });
        }
        // RENAME — change the workspace's display name (route: /workspace/rename).
        _ritems.push({ label: "✎ Rename workspace…", action: function () {
          var _cur = _ws.name || "";
          var _nn = null;
          try { _nn = window.prompt("New name for this workspace:", _cur); } catch (e) { _nn = null; }
          if (_nn == null) return;
          _nn = String(_nn).trim();
          if (!_nn || _nn === _cur) return;
          jpost("/v1/ws/workspace/rename", { id: _ws.id, name: _nn }).then(function (r) {
            if (r.ok && r.j && r.j.ok) { status("workspace renamed to " + _nn); state._wsRegistry = null; _reRender(); }
            else status("rename failed: " + ((r.j && r.j.error) || r.status));
          }).catch(function (e) { status("rename failed: " + (e && e.message)); });
        } });
        // SET AS ACTIVE — switch kiro's active workspace (cwd) to this one.
        if (!_ws.current) {
          _ritems.push({ label: "🏠 Set as active workspace", action: function () {
            jpost("/v1/ws/workspace/set", { path: _ws.path }).then(function (r) {
              if (r.ok && r.j && r.j.ok) {
                status("active workspace → " + (_ws.name || _ws.path));
                state._wsRegistry = null; state._wsFeShape = null; state._wsfolderShape = null;
                try { state.workspacePath = r.j.current || _ws.path; } catch (e) {}
                try { if (state.selfFs) state.selfFs.workspace_dir = r.j.current || _ws.path; } catch (e) {}
                _reRender();
              } else status("switch failed: " + ((r.j && r.j.error) || r.status));
            }).catch(function (e) { status("switch failed: " + (e && e.message)); });
          } });
        }
        // MOVE UNDER… — re-parent this workspace (route: /workspace/reparent).
        // Choose a parent from the OTHER registered workspaces (or top-level).
        _ritems.push({ label: "⇄ Move under…", action: function () {
          var _reg = (state._wsRegistry || []).filter(function (w) { return w.id !== _ws.id; });
          if (typeof _dlgOpen !== "function") { status("dialog unavailable"); return; }
          _dlgOpen({
            title: "Move workspace under…", width: 460,
            render: function (body, dlg) {
              body.innerHTML =
                '<label class="ai-dialog-field"><span class="ai-dialog-label">New parent workspace</span>' +
                '<select id="mv-parent" class="ai-input"><option value="">(top level)</option>' +
                _reg.map(function (w) {
                  return '<option value="' + esc(w.id) + '"' + (w.id === _ws.parent ? ' selected' : '') + '>' + esc(w.name || w.path) + '</option>';
                }).join("") + '</select></label>' +
                '<div id="mv-stat" class="ws-hint" style="margin-top:6px"></div>';
              var st = body.querySelector("#mv-stat");
              dlg._save = function () {
                var par = body.querySelector("#mv-parent").value || undefined;
                st.textContent = "moving…";
                jpost("/v1/ws/workspace/reparent", { id: _ws.id, parent: par }).then(function (r) {
                  if (r.ok && r.j && r.j.ok) { status("workspace moved"); state._wsRegistry = null; _reRender(); try { dlg.close(); } catch (e) {} }
                  else { st.style.color = "var(--color-danger,#ed4245)"; st.textContent = "failed: " + ((r.j && r.j.error) || r.status); }
                }).catch(function (e) { st.style.color = "var(--color-danger,#ed4245)"; st.textContent = "failed: " + (e && e.message); });
                return false;
              };
            },
            actions: [
              { label: "Move", primary: true, onClick: function (dlg) { return dlg._save ? dlg._save() : true; } },
              { label: "Cancel" }
            ]
          });
        } });
        _ritems.push({ separator: true });
        _ritems.push({ label: "✕ Remove workspace (keep folder)", action: function () {
          jpost("/v1/ws/workspace/remove", { id: _ws.id }).then(function (r) {
            if (r.ok && r.j && r.j.ok) { status("workspace removed from the list"); state._wsRegistry = null; _reRender(); }
            else status("remove failed: " + ((r.j && r.j.error) || r.status));
          }).catch(function (e) { status("remove failed: " + (e && e.message)); });
        } });
        // DELETE FOLDER — unregister AND delete the real folder from disk. Guarded
        // by a typed confirm (destructive, not reversible). The active workspace
        // can't be deleted (switch away first).
        if (!_ws.current) {
          _ritems.push({ label: "🗑 Delete workspace FOLDER…", danger: true, action: function () {
            var _ok = false;
            try { _ok = window.confirm("DELETE the folder on disk?\n\n" + _ws.path +
              "\n\nThis unregisters the workspace AND permanently removes the folder and all its contents. This cannot be undone."); } catch (e) { _ok = false; }
            if (!_ok) return;
            // 1) unregister, then 2) delete the folder via the self-fs delete.
            jpost("/v1/ws/workspace/remove", { id: _ws.id }).then(function () {
              return jpost("/v1/vfs/delete", { url: "vfs://" + String(_ws.path).replace(/\\/g, "/") });
            }).then(function (r) {
              if (r.ok && r.j && r.j.ok) { status("workspace folder deleted: " + _ws.path); }
              else { status("unregistered, but folder delete failed: " + ((r.j && r.j.error) || (r.status || "?"))); }
              state._wsRegistry = null; _reRender();
            }).catch(function (e) { status("delete failed: " + (e && e.message)); state._wsRegistry = null; _reRender(); });
          } });
        }
        _ritems.push({ separator: true });
      }
      _ritems.push({ label: "➕ New workspace…", action: function () { try { newWorkspaceDialog(); } catch (e) {} } });
      // Config/management actions at the ROOT too (add source / download / mount
      // / data sources / credentials) — so a source can be added directly at a
      // workspace root. Origin prefilled from the root's own backend url when
      // available. Separator before them for grouping.
      _ritems.push({ separator: true });
      var _rootOrigin = "";
      try { _rootOrigin = (be && be.absPath) ? be.absPath({ path: "" }) : ""; } catch (e) {}
      _pushConfigItems(_ritems, _rootOrigin);
      return _ritems;
    }
    return [];
  }
