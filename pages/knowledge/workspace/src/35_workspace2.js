  // ----- Workspace tab: the user's remote workspace as a WRITABLE FILE TREE ---
  // kiro's cwd/save area on the remote. The user organizes it like any file tree
  // — create folders to GROUP related info, add/rename/delete files. (Reference
  // "mounts" the user picks from the Local tab are still tracked for the chat
  // context and shown via the mounts strip at the bottom.)
  function workspaceRoot() {
    // LOCAL self-FS: the real, writable workspace is the self-host's workspace
    // dir (e.g. C:/Users/<user>/remote-ws/workspace) — the backend only allows
    // writes under THAT path. Use it so Save targets the writable workspace,
    // not the pod default /home/<user>/remote-ws (which is outside it → the
    // "self-FS is read-only" refusal).
    if (state.selfFs && state.selfFs.enabled && state.selfFs.workspace_dir) {
      return String(state.selfFs.workspace_dir).replace(/\\/g, "/").replace(/\/+$/, "");
    }
    // Prefer the explicit workspace path; else the agent default (~/remote-ws).
    return state.workspacePath || ("/home/" + (state.user || "") + "/remote-ws");
  }

  // LAZY GIT-REPO PROBE for ssh/path DIR LINKS in the Workspace tree. The dir
  // listing can't cheaply check whether a link's remote target is a git repo, so
  // we verify ONCE per target via /v1/ws/git/branches (reliable: uses the
  // request's SSH session), cache it, and — on a positive result — directly set
  // the matching tree row's icon to 🌿 (a direct DOM patch; re-rendering through
  // the backend hit its own short list-cache and showed stale icons). Keyed by
  // the workspace-rel node path so we can find the row. _wsGitCache[target] =
  // true|false; undefined = not probed.
  var _wsGitCache = {};
  var _wsGitInflight = {};
  function _wsGitMarkRows(target) {
    // Direct DOM patch: find link rows whose leaf name matches the git target's
    // basename and currently show the plain 🔗 icon, and flip them to 🌿. The
    // explorer owns the row DOM (node.data isn't exposed as attributes), and the
    // backend list-cache serves stale icons on re-render — so a targeted DOM
    // update is the reliable way to reflect "this link is a git repo". Matching
    // by basename is safe here (a workspace rarely has two links with the same
    // leaf name; a false match would only add a 🌿 to another same-named link).
    try {
      var leaf = String(target).replace(/\/+$/, "").split("/").pop();
      if (!leaf) return false;
      var rows = document.querySelectorAll(".tree-row");
      var hit = false;
      [].forEach.call(rows, function (r) {
        var nm = r.querySelector(".tree-name");
        var ic = r.querySelector(".tree-icon");
        if (!nm || !ic) return;
        if ((nm.textContent || "").trim() !== leaf) return;
        hit = true;   // found the row (whether or not it still needs the flip)
        if (ic.textContent === "\uD83D\uDD17") { ic.textContent = "🌿"; }   // 🔗 → 🌿
      });
      return hit;
    } catch (e) { return false; }
  }
  function _wsGitProbe(target) {
    target = String(target || "");
    if (!target || _wsGitInflight[target] || _wsGitCache[target] !== undefined) return;
    _wsGitInflight[target] = 1;
    // Use the dedicated /is-repo PROBE endpoint: it returns 200 {is_repo:bool}
    // ALWAYS (a non-repo is a normal negative, not a 400) so expanding a plain
    // ssh folder doesn't spam the console with "400 Bad Request" (the reported
    // noise from firing /branches on every dir-link expand).
    jpost("/v1/ws/git/is-repo", { url: target }).then(function (r) {
      var j = (r && r.j) || {};
      delete _wsGitInflight[target];
      if (r.ok && j.ok && j.is_repo) {
        _wsGitCache[target] = true;
        // Patch the live row icon 🔗→🌿 directly (no full re-render — that fights
        // the double-buffered swap). The row may not be rendered yet when the
        // probe resolves (it fires during list(), before the tree paints), so
        // RETRY the patch a few times with backoff until the row exists.
        var _mk = 0;
        var _markTick = function () {
          _mk++;
          var hit = _wsGitMarkRows(target);
          if (!hit && _mk < 8) setTimeout(_markTick, 250);   // ~2s of retries
        };
        _markTick();
      }
      else if (r.ok && j.ok && j.is_repo === false && j.checked !== false) { _wsGitCache[target] = false; }
      // is_repo:false with checked:false (session down) OR a transport failure
      // leaves the target UNPROBED (undefined) so a later render retries once the
      // session is back — avoids caching a false negative while offline.
    }).catch(function () { delete _wsGitInflight[target]; });
  }

  // ----- Inter-workspace drag-and-drop handlers (shared by both trees) -------
  // Resolve a tree NODE's absolute vfs url via its own backend. `_strip` drops
  // any synthetic "__rootN/" tree-key prefix first (never a real path segment).
  function _dndAbsOf(be, node) {
    try {
      var n = node;
      if (node && typeof node === "object") {
        var p = String(node.path || "").replace(/^__root\d+\//, "").replace(/^__root\d+$/, "");
        n = { path: p, data: node.data };
      }
      var u = (be && be.absPath) ? be.absPath(n) : null;
      return (u && String(u).indexOf("[object Object]") < 0) ? sshUrl(u) : null;
    } catch (e) { return null; }
  }
  // Resolve a destination FOLDER (a tree-relative path string) to its abs vfs
  // url via the destination backend.
  function _dndDestDirUrl(dstBe, destDir) {
    try {
      var p = String(destDir || "").replace(/^__root\d+\//, "").replace(/^__root\d+$/, "");
      var u = (dstBe && dstBe.absPath) ? dstBe.absPath({ path: p }) : null;
      return (u && String(u).indexOf("[object Object]") < 0) ? sshUrl(u) : null;
    } catch (e) { return null; }
  }
  // MOVE/COPY a node across workspaces (different backends) — server does the
  // binary-safe transfer. Returns a Promise (the explorer refreshes on resolve).
  function _dndCrossMove(src, destDir, dstBe, ctx) {
    ctx = ctx || {};
    var srcUrl = _dndAbsOf(ctx.srcBackend, src);
    var destUrl = _dndDestDirUrl(dstBe, destDir);
    var nm = (src && src.name) || (srcUrl ? srcUrl.split("/").pop() : "");
    if (!srcUrl || !destUrl || !nm) { status("could not resolve drag paths"); return Promise.reject(new Error("unresolved")); }
    var copy = !!ctx.copy;
    status((copy ? "copying " : "moving ") + nm + " across workspaces…");
    return jpost("/v1/vfs/transfer", { src: srcUrl, dest_dir: destUrl, name: nm, copy: copy })
      .then(function (r) {
        if (r.ok && r.j && r.j.ok) { status((copy ? "copied " : "moved ") + nm); }
        else { var e = (r.j && r.j.error) || r.status; status("transfer failed: " + e); throw new Error(e); }
      });
  }
  // LINK a node into a destination workspace folder (a reference, no byte copy).
  function _dndLink(src, destDir, dstBe, ctx) {
    ctx = ctx || {};
    var srcUrl = _dndAbsOf(ctx.srcBackend, src);
    var destUrl = _dndDestDirUrl(dstBe, destDir);
    var nm = (src && src.name) || (srcUrl ? srcUrl.split("/").pop() : "");
    if (!srcUrl || !destUrl || !nm) { status("could not resolve link paths"); return Promise.reject(new Error("unresolved")); }
    status("linking " + nm + "…");
    return jpost("/v1/ws/link", { src: srcUrl, dest_dir: destUrl, name: nm })
      .then(function (r) {
        if (r.ok && r.j && r.j.ok) { status("linked " + nm); }
        else { var e = (r.j && r.j.error) || r.status; status("link failed: " + e); throw new Error(e); }
      });
  }

  // Resolve which REGISTERED workspace a given file path belongs to — so an
  // action triggered FROM a previewed file (e.g. right-click → Import link in
  // the Add-source dialog) targets the file's OWN workspace, not whichever
  // workspace is merely ACTIVE in the tree. Returns {id,name,path,root} of the
  // best (longest-prefix) match, or null when the path is under no registered
  // workspace. Path forms are normalized (vfs://, ssh://host, file://, http
  // host, backslashes, trailing slash) before comparing.
  function _normWsPath(s) {
    s = String(s || "").split("?")[0].replace(/\\/g, "/").replace(/\/+$/, "");
    s = s.replace(/^vfs:\/\//i, "");
    s = s.replace(/^ssh:\/\/[^/]+\/?/i, "");
    s = s.replace(/^file:\/\/+/i, "");
    s = s.replace(/^https?:\/\/[^/]+\//i, "");
    return s.replace(/^\/+/, "").toLowerCase();
  }
  function _workspaceForPath(path) {
    var p = _normWsPath(path);
    if (!p) return null;
    var reg = (state._wsRegistry || []);
    var best = null, bestLen = -1;
    reg.forEach(function (w) {
      var wr = _normWsPath(w && (w.path || w.root || ""));
      if (!wr) return;
      if (p === wr || p.indexOf(wr + "/") === 0) {
        if (wr.length > bestLen) { bestLen = wr.length; best = w; }
      }
    });
    if (best) return { id: best.id, name: best.name, path: best.path || best.root, root: _normWsPath(best.path || best.root) };
    return null;
  }

  // ===== CREATE a new WORKSPACE (registry) ================================
  // A workspace = a REAL folder + its logical augmentation layer, registered
  // (named) + optionally nested under a PARENT workspace. Opens a dialog to pick/
  // name the folder (+ parent), POSTs /v1/ws/workspace/add, then re-renders the
  // tree so the new workspace appears as a (nested) named root. parentId pre-sets
  // the parent (from a "Create sub-workspace here" on a workspace root).
  function newWorkspaceDialog(parentId) {
    if (typeof _dlgOpen !== "function") { status("dialog unavailable"); return; }
    var _reg = (state._wsRegistry || []);
    _dlgOpen({
      title: parentId ? "New sub-workspace" : "New workspace", width: 520,
      render: function (body, dlg) {
        var _parentOpts = _reg.map(function (w) {
          return '<option value="' + esc(w.id) + '"' + (w.id === parentId ? ' selected' : '') + '>' + esc(w.name || w.path) + '</option>';
        }).join("");
        body.innerHTML =
          '<label class="ai-dialog-field"><span class="ai-dialog-label">Workspace name</span>' +
          '<input id="nw-name" class="ai-input" placeholder="e.g. RRP, MR1321, …"></label>' +
          '<label class="ai-dialog-field"><span class="ai-dialog-label">Parent workspace (optional — for a hierarchy)</span>' +
          '<select id="nw-parent" class="ai-input"><option value="">(top level)</option>' + _parentOpts + '</select></label>' +
          // LOCATION block — only relevant for a TOP-LEVEL workspace. When a
          // parent workspace is chosen the new workspace is created DIRECTLY
          // UNDER it (<parent>/<name>), so the location picker is hidden.
          '<div id="nw-loc">' +
            '<label class="ai-dialog-field"><span class="ai-dialog-label">Location — pick/type a folder; the workspace is created there</span></label>' +
            '<div id="nw-pick"></div>' +
          '</div>' +
          '<div id="nw-under" class="ws-hint" style="display:none;margin-top:4px"></div>' +
          '<div id="nw-stat" class="ws-hint" style="margin-top:6px"></div>';
        var nameEl = body.querySelector("#nw-name"), parEl = body.querySelector("#nw-parent"), st = body.querySelector("#nw-stat");
        var locBox = body.querySelector("#nw-loc"), underEl = body.querySelector("#nw-under");
        // VFS-BASED location picker: browse the real filesystem — "This computer"
        // (drives) AND the connected remote host — pick ANY folder, type a direct
        // path, or create a new folder. Returns an ABSOLUTE path. Falls back to
        // the workspace-relative picker only if the VFS picker isn't available.
        var pick = (typeof _vfsFolderPicker === "function")
          ? _vfsFolderPicker(body.querySelector("#nw-pick"), "", { workspaceLabel: "Location" })
          : (typeof _folderPicker === "function" ? _folderPicker(body.querySelector("#nw-pick"), "",
              { workspaceLabel: "Location (base folder)", rootLabel: "(base folder root)" }) : null);
        // Map parent id → its registered path (for "create directly under parent").
        function _parentPath(pid) {
          var w = _reg.filter(function (x) { return String(x.id) === String(pid); })[0];
          return w ? String(w.path || "").replace(/\\/g, "/").replace(/\/+$/, "") : "";
        }
        // Toggle Location vs. "created under <parent>" based on the Parent select.
        function _syncParentMode() {
          var pid = parEl.value || "";
          if (pid) {
            locBox.style.display = "none";
            var pp = _parentPath(pid);
            underEl.style.display = "";
            underEl.textContent = "Created directly under the selected workspace" + (pp ? (": " + pp + "/<name>") : ".");
          } else {
            locBox.style.display = "";
            underEl.style.display = "none";
          }
        }
        parEl.addEventListener("change", _syncParentMode);
        _syncParentMode();
        dlg._save = function () {
          var nm = (nameEl.value || "").trim();
          if (!nm) { st.style.color = "var(--color-danger,#ed4245)"; st.textContent = "enter a workspace name"; return false; }
          var pid = parEl.value || "";
          var abs, _remoteCreate = false;
          if (pid) {
            // PARENT chosen → create DIRECTLY under the parent workspace folder.
            var pp = _parentPath(pid);
            if (!pp) { st.style.color = "var(--color-danger,#ed4245)"; st.textContent = "parent workspace path unknown"; return false; }
            abs = pp + "/" + nm;
          } else {
            // TOP-LEVEL → use the VFS location picker's absolute path.
            var val = pick ? String(pick.get() || "").replace(/\\/g, "/").replace(/\/+$/, "") : "";
            _remoteCreate = !!(pick && typeof pick.isRemote === "function" && pick.isRemote());
            if (pick && pick.isAbsolute) {
              if (val) {
                var _leaf = val.split("/").pop();
                abs = (_leaf.toLowerCase() === nm.toLowerCase()) ? val : (val + "/" + nm);
              } else {
                st.style.color = "var(--color-danger,#ed4245)"; st.textContent = "pick a location (or a parent workspace)"; return false;
              }
            } else {
              // fallback workspace-relative picker
              var root = String((typeof workspaceRoot === "function" ? workspaceRoot() : "") || "").replace(/\/+$/, "");
              abs = val ? (root + "/" + val) : (root + "/" + nm);
            }
          }
          st.style.color = ""; st.textContent = "creating…";
          var _payload = { path: abs, name: nm, parent: (pid || undefined) };
          // A REMOTE-root location → tell the backend to create it on the remote
          // host (not this machine). getUrl() carries the vfs://ssh://host/… url.
          if (_remoteCreate && pick && typeof pick.getUrlFor === "function") {
            try { _payload.url = pick.getUrlFor(abs); _payload.remote = true; } catch (e) {}
          }
          jpost("/v1/ws/workspace/add", _payload)
            .then(function (r) {
              if (r.ok && r.j && r.j.ok) {
                status(r.j.existing ? ("that folder is already a workspace — updated: " + (nm || abs))
                                    : ("workspace added: " + (nm || abs)));
                state._wsRegistry = null;
                _refreshTreesAfterMount();   // TODO #2: refresh BOTH trees + clear prefetch
                dlg.close();
              } else {
                st.style.color = "var(--color-danger,#ed4245)"; st.textContent = "failed: " + ((r.j && r.j.error) || r.status);
              }
            }).catch(function (e) { st.style.color = "var(--color-danger,#ed4245)"; st.textContent = "failed: " + (e && e.message); });
          return false;
        };
      },
      actions: [
        { label: "Create", primary: true, onClick: function (dlg) { return dlg._save ? dlg._save() : true; } },
        { label: "Cancel" }
      ]
    });
  }

  // ===== FREE UP SPACE (OneDrive Files-On-Demand) =========================
  // Reclaim local disk by dehydrating the HYDRATED (downloaded) OneDrive files
  // under a folder back to online-only placeholders — the UI equivalent of
  // Explorer's "Free up space". Does a DRY-RUN first to show how much would be
  // freed, confirms, then applies. The cloud copy is untouched; nothing is
  // deleted. Backend: GET /v1/ws/free-space?dir=<url>[&dry=1]. Windows+OneDrive.
  function _fmtBytes(n) {
    n = Number(n) || 0;
    var u = ["B", "KB", "MB", "GB", "TB"], i = 0;
    while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
    return (i === 0 ? n : n.toFixed(1)) + " " + u[i];
  }
  function freeUpSpace(absPath) {
    var _u = (typeof sshUrl === "function") ? sshUrl(absPath) : String(absPath);
    var _name = String(absPath || "").replace(/[\\/]+$/, "").split(/[\\/]/).pop() || "folder";
    status("scanning " + _name + " for downloaded OneDrive files…");
    // 1) DRY-RUN: measure.
    jget("/v1/ws/free-space?dry=1&dir=" + encodeURIComponent(_u)).then(function (r) {
      var j = (r && r.j) || {};
      if (!j.ok) {
        var msg = j.code === "not_onedrive" ? "This folder isn't on OneDrive — nothing to free."
                : (j.error || "could not scan folder");
        status(msg);
        if (window.AppUI && AppUI.toast) AppUI.toast(msg, "warn");
        return;
      }
      if (!j.freed) {
        status("Nothing to free — no downloaded OneDrive files under " + _name + ".");
        if (window.AppUI && AppUI.toast) AppUI.toast("Nothing to free up in " + _name + " (already online-only).", "info");
        return;
      }
      var human = j.freed + " file" + (j.freed === 1 ? "" : "s") + " · ~" + _fmtBytes(j.bytes_freed);
      var _doApply = function () {
        status("freeing space in " + _name + "…");
        jget("/v1/ws/free-space?dir=" + encodeURIComponent(_u)).then(function (r2) {
          var j2 = (r2 && r2.j) || {};
          if (!j2.ok) { status("free up failed: " + (j2.error || "error")); return; }
          var done = "Freed " + _fmtBytes(j2.bytes_freed) + " (" + j2.freed + " file" + (j2.freed === 1 ? "" : "s") + " now online-only)"
                   + (j2.errors ? (" · " + j2.errors + " could not be freed") : "");
          status(done);
          if (window.AppUI && AppUI.toast) AppUI.toast(done, j2.errors ? "warn" : "success");
          // Re-list so the tree/summary reflects the now-dehydrated files.
          try { if (typeof _refreshTreesAfterMount === "function") _refreshTreesAfterMount(); } catch (e) {}
        }).catch(function (e) { status("free up failed: " + (e && e.message)); });
      };
      var _prompt = "Free up space in “" + _name + "”?\n\nThis makes " + human +
        " of downloaded OneDrive files ONLINE-ONLY (kept in the cloud, removed from this disk). "
        + "They re-download automatically when opened. Nothing is deleted from OneDrive.";
      if (window.AppUIDialog && AppUIDialog.confirm) {
        AppUIDialog.confirm(_prompt, _doApply);
      } else if (typeof window.confirm === "function") {
        if (window.confirm(_prompt)) _doApply();
      } else { _doApply(); }
    }).catch(function (e) { status("scan failed: " + (e && e.message)); });
  }



  // ===== SHARED workspace-tree CONTEXT MENU ================================
  // One builder for BOTH live trees (the Workspace tab = renderWorkspaceFolder,
  // and the Browse tab = renderWorkspace) so their right-click menus can't drift
  // apart again (they did: reveal/run existed in one tree but not the other).
  // `wsBackend` is the tree's workspace backend (for absPath fallback).
  // `opts` carries the small per-tree differences + the re-render callback:
  //   opts.reRender()          → rebuild THIS tree (used by root-remove actions)
  //   opts.folderExtras:bool   → add "Index this folder" + "Search this folder…"
  //                              (the Workspace tab offers these; Browse doesn't)
  // Preserves the UNION of actions the audit catalogued.
  //
  // BACKGROUND right-click: the shared file-explorer only fires contextMenuItems
  // on a NODE, so a right-click on the tree's EMPTY area (blank space below the
  // rows) gives nothing. _installTreeBgMenu attaches a container-level listener
  // that, when the right-click is NOT on a .tree-row, shows the config/management
  // menu (mount/download/add-source/folder/workspace/accounts) — so the blank
  // space is a first-class place to start those actions.
