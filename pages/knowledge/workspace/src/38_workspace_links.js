  function attachWorkspacePath(abs) {
    var nm = String(abs || "").replace(/[\\/]+$/, "").split(/[\\/]/).pop() || "file";
    attachToChat(sshUrl(abs), nm);
  }

  // The AI sidebar's INPUT (the shared AppUIChatSurface) - prefill it with an editable starter (only when empty;
  // never clobber a half-typed message), caret at the end.
  function _prefillChatInput(text) {
    try {
      var inp = document.querySelector("#app-right .ai-chat-input") || document.querySelector(".ai-chat-input");
      if (inp && !String(inp.value || "").trim()) {
        inp.value = text;
        inp.dispatchEvent(new Event("input", { bubbles: true }));
        try { inp.focus(); inp.selectionStart = inp.selectionEnd = inp.value.length; } catch (e) {}
      }
    } catch (e) {}
  }
  // Pin a node as CHAT CONTEXT: a 📌 chip in the chat's context row (the shared AppUIChatSurface chips), sent
  // with every turn; the model reads / outlines / searches it with the workspace tools on demand. For a
  // folder/link it scopes workspace.rag.search to that subtree. Pins made before the chat mounted are queued
  // in state._chatContextUris and handed to the surface when it mounts.
  function _pinChatContext(uri, nm, kind) {
    var sb = state._wsChatSurface && state._wsChatSurface.surface;
    if (sb && typeof sb.addContextChip === "function") {
      sb.addContextChip({ uri: uri, name: nm, kind: kind || "file" }).catch(function (e) { status("pin failed: " + (e && e.message || e)); });
    } else {
      state._chatContextUris = state._chatContextUris || [];
      if (!state._chatContextUris.some(function (e) { return e.uri === uri; })) {
        state._chatContextUris.push({ uri: uri, name: nm, kind: kind || "file" });
      }
    }
    try { if (state.shell && state.shell.activateRightTab) state.shell.activateRightTab("chat"); } catch (e) {}
    try { status("added " + nm + " as chat context (" + uri + ")"); } catch (e) {}
  }
  function useAsChatContext(abs, kind) {
    if (!abs) return;
    var nm = String(abs).replace(/[\\/]+$/, "").split(/[\\/]/).pop() || "item";
    var _add = function (uri) {
      _pinChatContext(uri || sshUrl(abs), nm, kind);
      var verb = (kind === "folder" || kind === "link") ? "Search" : "Summarize";
      setTimeout(function () { _prefillChatInput(verb + " " + (uri || nm) + " — "); }, 0);
    };
    try {
      fetch("/v1/apps/knowledge/workspace/workspace.resolve_uri", {
        method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ from_path: sshUrl(abs) })
      }).then(function (r) { return r.json(); })
        .then(function (j) { _add((j && j.ok && j.uri) || null); })
        .catch(function () { _add(null); });
    } catch (e) { _add(null); }
  }
  // "Ask about this file": pin it as context and seed the prompt. The assistant reads it with the workspace
  // tools (file/vfs read, workspace.rag.read for the .md twin of an office/pdf document) - nothing is inlined.
  function attachToChat(url, name) {
    if (!url) return;
    var nm = name || String(url).replace(/[\\/]+$/, "").split(/[\\/]/).pop() || "file";
    _pinChatContext(url, nm, "file");
    setTimeout(function () { _prefillChatInput("About " + nm + ": "); }, 0);
  }
  // --- shared-path tracking (for the tree 🔗 badge) --------------------------
  // We badge a tree row as "shared" from a per-user set rather than a per-row
  // getfacl (which would be a slow SSH call on every listing). The set is seeded
  // whenever the Share dialog reads a path's real ACLs (authoritative) and
  // updated on share/unshare; persisted so the badge survives reloads.
  function _sharedKey() { return "remote_ws.shared." + (state.user || "guest") + "." + (state.host || ""); }
  function _loadShared() {
    try { return new Set(JSON.parse(localStorage.getItem(_sharedKey()) || "[]")); }
    catch (e) { return new Set(); }
  }
  function _saveShared(set) {
    try { localStorage.setItem(_sharedKey(), JSON.stringify([].slice.call(set))); } catch (e) {}
  }
  function _markShared(absPath, isShared) {
    var set = _loadShared();
    var key = (absPath || "").replace(/\/+$/, "");
    if (isShared) set.add(key); else set.delete(key);
    _saveShared(set);
    state._wsShared = set;
  }
  function _isSharedPath(treePath) {
    // treePath is the explorer's relative key; compare against stored ABS paths
    // by suffix (the stored keys are workspace-absolute).
    var set = state._wsShared || (state._wsShared = _loadShared());
    if (!set.size) return false;
    var p = "/" + (treePath || "").replace(/^\/+/, "").replace(/\/+$/, "");
    var it = set.values(), v;
    while (!(v = it.next()).done) { if (v.value === p || v.value.endsWith(p)) return true; }
    return false;
  }

  // Share a REMOTE folder/file with other Linux users/groups via POSIX ACL
  // (/v1/vfs/share). Shows the current grants + a form to add/revoke. The path
  // is passed as a VFS url the server resolves to the absolute remote path.
  function shareDialog(node, abs) {
    if (!(window.AppUIDialog && AppUIDialog.show)) { status("dialog unavailable"); return; }
    var url = sshUrl(abs);
    var nm = (node && node.name) || abs.split("/").filter(Boolean).pop() || abs;
    var body = document.createElement("div");
    body.innerHTML = '<div class="ws-hint" style="padding:6px">Loading…</div>';
    AppUIDialog.show({ title: "Share " + nm, width: "520px", body: body, buttons: [{ text: "Close" }] });
    function render(acl) {
      var cur = (acl || []).filter(function (e) {
        // Only show NAMED grants (user:bob / group:team), not the base owner/mask/other rows.
        return /^(user|group):[^:]/.test(e.who || "");
      });
      var curHtml = cur.length
        ? cur.map(function (e) {
            return '<div style="display:flex;align-items:center;gap:8px;padding:4px 0;border-bottom:1px solid var(--border,#3f4147)">' +
              '<code style="flex:1">' + esc(e.who) + '</code>' +
              '<span class="ws-hint" style="font-size:11px">' + esc(e.perm) + '</span>' +
              '<button class="ai-btn sh-rm" data-who="' + esc(e.who) + '" style="font-size:11px">Revoke</button></div>';
          }).join("") +
          '<div style="text-align:right;margin-top:6px"><button id="sh-rm-all" class="ai-btn" style="font-size:11px">Stop sharing (all ' + cur.length + ')</button></div>'
        : '<p class="ai-dialog-hint">Not shared with anyone yet.</p>';
      body.innerHTML =
        '<p class="ai-dialog-hint" style="margin:0 0 8px">Share <b>' + esc(nm) + '</b> with other users on <b>' + esc(state.host || "the remote") + '</b> using Linux ACLs. Folders are shared recursively and new files inherit the grant.</p>' +
        '<div style="margin:6px 0"><b style="font-size:12px">Current shares</b>' + curHtml + '</div>' +
        '<div style="display:flex;gap:6px;align-items:flex-end;margin-top:10px">' +
          '<label class="ai-dialog-field" style="flex:1"><span class="ai-dialog-label">User (or g:group)</span><input id="sh-who" class="ai-input" list="sh-groups" placeholder="e.g. user1  or  g:bnew"><datalist id="sh-groups"></datalist></label>' +
          '<label class="ai-dialog-field"><span class="ai-dialog-label">Access</span><select id="sh-perm" class="ai-input"><option value="r">Read-only</option><option value="rw">Read &amp; write</option></select></label>' +
          '<button id="sh-add" class="ai-btn ai-btn-primary">Share</button>' +
        '</div>';
      body.querySelectorAll(".sh-rm").forEach(function (b) {
        b.onclick = function () {
          jpost("/v1/vfs/share", { url: url, who: b.getAttribute("data-who"), remove: true }).then(function (r) {
            if (r.ok || (r.j && r.j.ok)) { status("revoked"); load(); }
            else { status("revoke failed: " + ((r.j && r.j.error) || r.status)); }
          });
        };
      });
      var rmAll = body.querySelector("#sh-rm-all");
      if (rmAll) rmAll.onclick = function () {
        rmAll.disabled = true; rmAll.textContent = "stopping…";
        // Revoke every current named grant sequentially, then reload.
        var chain = Promise.resolve();
        cur.forEach(function (e) {
          chain = chain.then(function () {
            return jpost("/v1/vfs/share", { url: url, who: e.who, remove: true });
          });
        });
        chain.then(function () { status("stopped sharing " + nm); load(); })
             .catch(function () { status("stop-sharing failed"); load(); });
      };
      body.querySelector("#sh-add").onclick = function () {
        var who = (body.querySelector("#sh-who").value || "").trim();
        var perm = body.querySelector("#sh-perm").value;
        if (!who) { status("enter a user or group"); return; }
        var btn = body.querySelector("#sh-add"); btn.disabled = true; btn.textContent = "sharing…";
        jpost("/v1/vfs/share", { url: url, who: who, perm: perm }).then(function (r) {
          btn.disabled = false; btn.textContent = "Share";
          if (r.ok || (r.j && r.j.ok)) { status("shared " + nm + " with " + who); load(); }
          else { status("share failed: " + ((r.j && r.j.error) || r.status)); }
        });
      };
      // Offer the user's remote groups as autocomplete (g:<group>) so they pick
      // instead of guessing. Fetched once, then reused on re-render.
      function fillGroups(groups) {
        var dl = body.querySelector("#sh-groups");
        if (!dl || !groups || !groups.length) return;
        dl.innerHTML = groups.map(function (g) { return '<option value="g:' + esc(g) + '">'; }).join("");
      }
      if (shareDialog._groups) { fillGroups(shareDialog._groups); }
      else {
        jget("/v1/vfs/groups").then(function (r) {
          var gs = (r.j && r.j.groups) || [];
          shareDialog._groups = gs; fillGroups(gs);
        }).catch(function () {});
      }
    }
    function load() {
      jget("/v1/vfs/share?url=" + encodeURIComponent(url)).then(function (r) {
        var acl = (r.j && r.j.acl) || [];
        // Authoritative: badge this path iff it has ≥1 NAMED grant. Refresh the
        // tree row so the 🔗 appears/disappears immediately after a change.
        var named = acl.filter(function (e) { return /^(user|group):[^:]/.test(e.who || ""); });
        _markShared(abs, named.length > 0);
        try { if (state._wsFe && state._wsFe.refresh) state._wsFe.refresh(); } catch (e) {}
        render(acl);
      }).catch(function (e) { body.innerHTML = '<p class="ai-dialog-hint">Share unavailable: ' + esc(e.message) + '</p>'; });
    }
    load();
  }
  // LINK AN ENDPOINT SOURCE INTO A WORKSPACE (the logical-layer link). Drives
  // BOTH entry points: the Endpoints tab's right-click "🔗 Link into a
  // workspace…" on an SSH folder / GitLab-Gerrit repo, AND the Workspace tab's
  // "⬇ Import from endpoint…". Lets the user choose WHICH registered workspace
  // (e.g. RRP) + a destination subfolder + name, then POSTs
  // /v1/ws/link-to-workspace so the 🔗 ref node lands in THAT workspace's DB
  // (cached/browsed on open). `target` is the endpoint vfs/ssh url; `kind` is
  // ssh|gitlab|gerrit|http|path (auto-derived server-side when omitted).
  // THE link writer for the page (the one the LLM's workspace.link.add also
  // uses): a LOCAL (self-FS) workspace gets the canonical kind:link entry in the
  // folder's .index.pylon.json through the hub op workspace.link.add — which
  // infers role (a repo → code) and link_kind, validates a ws:// workspace link
  // and refreshes the hub caches. A REMOTE workspace (its links live in its
  // vfs.db) keeps the /v1/ws/link-to-workspace route. o = {target, kind?,
  // wpath?, wid?, destDir?, name, notes?, ref?}. Resolves {ok, workspace, error}.
  function _wsLinkWrite(o) {
    var local = !!(state.selfFs && state.selfFs.enabled);
    if (local) {
      var body = { target: o.target, name: o.name, confirm: true };
      if (o.wpath) body.workspace = o.wpath;
      if (o.destDir) body.folder = o.destDir;
      if (o.kind) body.link_kind = o.kind;
      if (o.notes) body.notes = o.notes;
      if (o.ref) body.ref = o.ref;
      return fetch("/v1/apps/knowledge/workspace/workspace.link.add", {
        method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json", "X-Confirm": "true" },
        body: JSON.stringify(body)
      }).then(function (r) { return r.json(); }).then(function (j) {
        return { ok: !!(j && j.ok), workspace: (j && j.workspace) || o.wpath || "",
                 error: j && (j._error || j.error) };
      });
    }
    return jpost("/v1/ws/link-to-workspace", {
      target: o.target, kind: o.kind || undefined,
      workspace_id: o.wid || undefined, workspace_path: o.wpath || undefined,
      dest_dir: o.destDir || undefined, name: o.name,
      notes: o.notes || undefined, ref: o.ref || undefined
    }).then(function (r) {
      var j = (r && r.j) || {};
      return { ok: !!(r.ok && j.ok), workspace: j.workspace || "", error: j.error || r.status };
    });
  }
  try { if (typeof window !== "undefined") window._wsLinkWrite = _wsLinkWrite; } catch (e) {}

  // Pick one of the vfs ALIASES (file/vfs named locations — they replaced the
  // legacy mounts) and link it into a workspace.
  function linkAliasDialog() {
    fetch("/v1/apps/knowledge/workspace/workspace.vfs.locations", {
      method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: "{}"
    }).then(function (r) { return r.json(); }).then(function (j) {
      var al = ((j && j.locations) || []).filter(function (x) { return x.origin === "alias"; });
      if (!al.length) { status("no aliases yet — add one in the Endpoint tab (Alias ▸ ＋ add alias…)"); return; }
      var pick = function (name) {
        var a = al.filter(function (x) { return x.name === name; })[0];
        if (a) linkEndpointToWorkspaceDialog(a.url, "alias", a.name);
      };
      if (window.AppUIDialog && AppUIDialog.form) {
        AppUIDialog.form({ title: "🏷 Link an alias into a workspace", submitLabel: "Next…",
          note: "An alias is a named location (an ssh folder, a repo, a OneDrive folder, a vis node…).",
          fields: [{ name: "alias", type: "select", label: "Alias", default: al[0].name,
                     options: al.map(function (a) { return { v: a.name, l: a.name + "  →  " + (a.target || a.label || "") }; }) }],
          onSubmit: function (v) { pick(v.alias); } });
      } else {
        var n = null; try { n = window.prompt("Alias to link (" + al.map(function (a) { return a.name; }).join(", ") + "):", al[0].name); } catch (e) {}
        if (n) pick(String(n).trim());
      }
    }).catch(function (e) { status("could not list aliases: " + (e && e.message)); });
  }
  try { if (typeof window !== "undefined") window.linkAliasDialog = linkAliasDialog; } catch (e) {}

  // "🏷 Create alias…" for an endpoint (ssh folder / repo url): a named location
  // (file/vfs alias — vfs://alias://<name>) usable from every workspace and the
  // Endpoint tab's Alias group. Confirm-gated write in file/vfs.
  function _createAliasItem(url, defName) {
    return { label: "🏷 Create alias…", action: function () {
      var n = null;
      try { n = window.prompt("Alias name for\n" + url + "\n(becomes vfs://alias://<name>):",
                              String(defName || "").replace(/[^A-Za-z0-9_.-]+/g, "_")); } catch (e) { n = null; }
      if (n == null) return;
      n = String(n).trim();
      if (!n) return;
      fetch("/v1/apps/file/vfs/alias_add", {
        method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json", "X-Confirm": "true" },
        body: JSON.stringify({ name: n, url: url, confirm: true })
      }).then(function (r) { return r.json(); }).then(function (j) {
        if (j && j.ok) {
          status("🏷 alias " + n + " → " + url);
          try { if (typeof _refreshTreesAfterMount === "function") _refreshTreesAfterMount(); } catch (e) {}
        } else status("alias failed: " + ((j && (j.error || j._error)) || "?"));
      }).catch(function (e) { status("alias failed: " + (e && e.message)); });
    } };
  }
  try { if (typeof window !== "undefined") window._createAliasItem = _createAliasItem; } catch (e) {}

  // Link ANOTHER registered workspace into `wsPath` (a ws://<name> link): every
  // search / ask on this workspace then spans that one too (searched in place,
  // nothing copied). Saved at the workspace ROOT — that is where retrieval reads it.
  function linkWorkspaceDialog(wsPath, wsName) {
    jget("/v1/ws/workspace/registry").then(function (r) {
      var wss = ((r && r.j && r.j.workspaces) || []).filter(function (w) {
        return w.name && String(w.path || "").toLowerCase() !== String(wsPath || "").toLowerCase();
      });
      if (!wss.length) { status("no other registered workspace to link"); return; }
      var save = function (name) {
        if (!name) return;
        status("linking workspace " + name + " into " + (wsName || "workspace") + "…");
        _wsLinkWrite({ target: "ws://" + encodeURIComponent(name), kind: "workspace", wpath: wsPath, name: name,
                       notes: "workspace link — searched together with " + (wsName || "this workspace") })
          .then(function (res) {
            if (res.ok) {
              status("🔗 " + name + " linked: questions on " + (wsName || "this workspace") + " now span it too");
              try { if (typeof _refreshTreesAfterMount === "function") _refreshTreesAfterMount(); } catch (e) {}
            } else status("link failed: " + (res.error || "?"));
          }).catch(function (e) { status("link failed: " + (e && e.message)); });
      };
      if (window.AppUIDialog && AppUIDialog.form) {
        AppUIDialog.form({ title: "🗂 Link another workspace into " + (wsName || "this workspace"), submitLabel: "Link",
          note: "Search, context and ask on " + (wsName || "this workspace") + " will also cover the linked workspace (in place — nothing is copied).",
          fields: [{ name: "ws", type: "select", label: "Workspace", default: wss[0].name,
                     options: wss.map(function (w) { return { v: w.name, l: w.name }; }) }],
          onSubmit: function (v) { save(v.ws); } });
      } else {
        var n = null; try { n = window.prompt("Workspace to link (" + wss.map(function (w) { return w.name; }).join(", ") + "):", wss[0].name); } catch (e) {}
        if (n) save(String(n).trim());
      }
    }).catch(function (e) { status("could not list workspaces: " + (e && e.message)); });
  }
  try { if (typeof window !== "undefined") window.linkWorkspaceDialog = linkWorkspaceDialog; } catch (e) {}

  function linkEndpointToWorkspaceDialog(target, kind, presetName) {
    target = String(target || "").trim();
    if (!target) { status("no endpoint target to link"); return; }
    var _defName = presetName || (target.replace(/\/+$/, "").split("/").pop() || "link");
    var _wssCache = [];
    function _commit(opts) {
      status("linking into workspace…");
      var _wp = opts.wpath || ((_wssCache.filter(function (w) { return opts.wid && w.id === opts.wid; })[0] || {}).path) || "";
      _wsLinkWrite({ target: target, kind: kind || "", wpath: _wp, wid: opts.wid,
                     destDir: opts.destDir, name: (opts.name || _defName) }).then(function (j) {
        if (j.ok) {
          status("🔗 linked " + (opts.name || _defName) + " → " + (j.workspace || "workspace"));
          // Refresh BOTH trees so the new link shows (in the target workspace).
          try { if (typeof _refreshTreesAfterMount === "function") _refreshTreesAfterMount(); } catch (e) {}
        } else {
          status("link failed: " + (j.error || "?"));
        }
      }).catch(function (e) { status("link failed: " + (e && e.message)); });
    }
    // Load the registered workspaces for the chooser (default = active).
    jget("/v1/ws/workspace/registry").then(function (r) {
      var wss = (r && r.j && r.j.workspaces) || [];
      _wssCache = wss;
      var _active = (wss.filter(function (w) { return w.current; })[0] || wss[0] || {});
      if (typeof _dlgOpen !== "function") {
        _commit({ wid: _active.id, destDir: "", name: _defName }); return;
      }
      var _destPick = null;
      _dlgOpen({
        title: "🔗 Link endpoint into a workspace", width: 540,
        render: function (body, dlg) {
          body.innerHTML =
            '<div class="ws-hint" style="margin-bottom:8px;word-break:break-all">Source: <code>' + esc(target) + '</code></div>' +
            '<label class="ai-dialog-field"><span class="ai-dialog-label">Name</span>' +
              '<input id="lw-name" class="ai-input" value="' + esc(_defName) + '" style="width:100%"></label>' +
            '<div class="ai-dialog-field" style="margin-top:8px">' +
              '<span class="ai-dialog-label">Target workspace &amp; folder</span>' +
              '<div id="lw-dest" style="margin-top:3px"></div></div>' +
            '<div class="ws-hint" style="margin-top:6px">Added as a 🔗 link (no copy); browsed on demand + cached on open.</div>';
          // The SHARED workspace+folder picker: a workspace selector + that
          // workspace's folder tree (filterable). Replaces the old flat <select>
          // + free-text subfolder input so you VISUALLY pick the target workspace
          // AND drill into its destination folder.
          try {
            var _destHost = body.querySelector("#lw-dest");
            if (_destHost && typeof _folderPicker === "function") {
              _destPick = _folderPicker(_destHost, "");
            }
          } catch (e) {}
          dlg._save = function () {
            var nm = (body.querySelector("#lw-name").value || "").trim() || _defName;
            if (!_destPick) { _commit({ wid: _active.id, destDir: "", name: nm }); return true; }
            var _wpath = "";
            try { _wpath = _destPick.workspacePath ? _destPick.workspacePath() : ""; } catch (e) {}
            // .get() returns a workspace-RELATIVE dest for the active workspace,
            // but an ABSOLUTE path (<wsPath>/<rel>) for a NON-active one. The
            // backend wants dest_dir RELATIVE to workspace_path, so strip the
            // workspace-path prefix when .get() returned absolute.
            var _raw = "";
            try { _raw = (_destPick.get() || "").trim(); } catch (e) {}
            var _wp = String(_wpath || "").replace(/\\/g, "/").replace(/\/+$/, "");
            var _dest = String(_raw).replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
            if (_wp && _dest.toLowerCase().indexOf(_wp.toLowerCase() + "/") === 0) {
              _dest = _dest.slice(_wp.length + 1);
            } else if (_wp && _dest.toLowerCase() === _wp.toLowerCase()) {
              _dest = "";
            }
            // Pass workspace_path (authoritative) so the backend targets the
            // SELECTED workspace regardless of which is active.
            _commit({ wpath: _wp || undefined, wid: (_wp ? undefined : _active.id), destDir: _dest, name: nm });
            return true;
          };
        },
        actions: [
          { label: "Create link", primary: true, onClick: function (dlg) { return dlg._save ? dlg._save() : true; } },
          { label: "Cancel" }
        ]
      });
    }).catch(function () { _commit({ wid: "", destDir: "", name: _defName }); });
  }
  try { if (typeof window !== "undefined") window.linkEndpointToWorkspaceDialog = linkEndpointToWorkspaceDialog; } catch (e) {}

  // GIT BRANCH dialog for a folder flagged is_git. Fetches the repo's branches
  // (/v1/ws/git/branches), lists local + remote with the current one marked,
  // and checks out the picked branch (/v1/ws/git/checkout). Also offers a "new
  // branch" box (create from current HEAD). ``repoUrl`` is the folder's vfs url
  // (local or vfs://ssh://…); ``repoName`` just labels the dialog.
