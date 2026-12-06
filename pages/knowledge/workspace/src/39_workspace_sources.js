  function addToWorkspace(path, kind) {
    // Reference a Local (same-remote) path INTO the workspace as a symlink kiro
    // can follow. Ask WHERE in the workspace to put it (folder) and under what
    // NAME — the user chooses the location (not forced into sources/).
    var _canonUrl, _host, _absPath;
    try {
      _canonUrl = _vfsurl.toVfs(path);
      var _pu = _vfsurl.parse(_canonUrl);
      _host = _pu.host; _absPath = _pu.path;
    } catch (e) {
      _absPath = path.charAt(0) === "/" ? path : "/" + path;
      _host = state.host; _canonUrl = "vfs://" + state.host + _absPath;
    }
    var abs = _absPath;
    var _sameRemote = !!(state.vfs && state.host && _host &&
                         String(_host).toLowerCase() === String(state.host).toLowerCase());
    var defName = (abs.split("/").filter(Boolean).pop() || "ref");
    function _pinAndFinish(name) {
      try {
        _favorites.add(_canonUrl, { name: name, kind: kind || "dir" });
        if (typeof _paintFavorites === "function") _paintFavorites();
      } catch (e) {}
      if (state.shell && state.shell.activateLeftTab) state.shell.activateLeftTab("workspace");
    }
    function doAdd(folder, name) {
      folder = (folder || "").replace(/^\/+|\/+$/g, "");          // relative to workspace root
      name = (name || defName).replace(/^\/+|\/+$/g, "") || defName;
      var relLink = (folder ? folder + "/" : "") + name;
      if (!_sameRemote) {
        if (!state.mounts.some(function (m) { return m.path === _canonUrl; })) {
          state.mounts.push({ path: _canonUrl, kind: kind || "dir" }); saveMounts();
        }
        _pinAndFinish(name);
        status("pinned to Workspace: " + name + " (local/other-host source — not symlinked on the remote)");
        return;
      }
      // The classic same-host SYMLINK add (a 🔗 link into the workspace folder).
      function _doSymlink() {
        var link = workspaceRoot().replace(/\/$/, "") + "/" + relLink;
        status("adding " + name + " …");
        jpost("/v1/vfs/symlink", { url: "vfs://" + state.host + link, target: "vfs://" + state.host + abs })
          .then(function (r) {
            if (r.ok && r.j && r.j.ok) {
              if (!state.mounts.some(function (m) { return m.path === abs; })) {
                state.mounts.push({ path: abs, kind: kind || "dir" }); saveMounts();
              }
              _pinAndFinish(name);
              status("added to workspace: " + relLink);
              state._wsFeShape = null;   // force rebuild
              if (state._wsHost) { try { renderWorkspace(state._wsHost); } catch (e) {} }
              if (state._wsFe && state._wsFe.expandTo) { try { state._wsFe.expandTo(relLink); } catch (e) {} }
            } else {
              status("add failed: " + ((r.j && r.j.error) || r.status));
            }
          }).catch(function (e) { status("add failed: " + e.message); });
      }
      // ADOPT the target as a NESTED WORKSPACE (its own named root), parented
      // under the active workspace — the registry path the Mount dialog uses.
      function _doAdopt() {
        var _activeWsId = "";
        try { (state._wsRegistry || []).forEach(function (w) { if (w && w.current) _activeWsId = w.id; }); } catch (e) {}
        status("adopting workspace " + name + " …");
        jpost("/v1/ws/workspace/add", { path: abs, name: name || undefined,
                                        parent: _activeWsId || undefined }).then(function (r) {
          if (r.ok && r.j && r.j.ok) {
            status("adopted nested workspace: " + name);
            state._wsRegistry = null;   // force a registry refetch
            state._wsFeShape = null; if (state._wsHost) { try { renderWorkspace(state._wsHost); } catch (e) {} }
          } else {
            // Adopt failed → fall back to a plain symlink so the add still works.
            _doSymlink();
          }
        }).catch(function () { _doSymlink(); });
      }
      // Only a DIRECTORY can be a workspace — probe (best-effort) to auto-detect
      // and ADOPT a workspace target instead of symlinking it; a plain folder /
      // file / probe-failure falls through to the classic symlink add. A file
      // mount skips the probe entirely.
      if (kind === "file") { _doSymlink(); return; }
      jpost("/v1/ws/mount/probe", { target: abs }).then(function (r) {
        var j = r.j || {};
        if (j.ok && j.is_workspace) _doAdopt();
        else _doSymlink();
      }).catch(function () { _doSymlink(); });
    }
    // Destination folder. The CURRENT location is the default: _wfCwd (workspace
    // tree) or state._cwd (browse tree — a selected folder, or an opened file's
    // PARENT). PREFER the rich _folderPicker UI the gitlab/gerrit/save dialogs
    // use (a nested, filterable folder tree — handles deep paths natively);
    // degrade to a flat select / prompt only where that helper/dialog isn't
    // present.
    var _curDest = "";
    try { _curDest = String(state._wfCwd || state._cwd || "").replace(/^__root\d+\//, "").replace(/^\/+|\/+$/g, ""); } catch (e) { _curDest = ""; }
    var _defDest = _curDest || state._lastAddFolder || "";
    if (typeof _dlgOpen === "function" && typeof _folderPicker === "function") {
      _dlgOpen({
        title: "Add to workspace", width: 480,
        render: function (body, dlg) {
          body.innerHTML =
            '<label class="ai-dialog-field"><span class="ai-dialog-label">Name (symlink)</span>' +
            '<input id="aw-name" class="ai-input" value="' + esc(defName) + '" style="width:100%"></label>' +
            '<label class="ai-dialog-field"><span class="ai-dialog-label">Destination folder</span></label>' +
            '<div id="aw-pick"></div>';
          var nameEl = body.querySelector("#aw-name");
          var pick = _folderPicker(body.querySelector("#aw-pick"), _defDest);
          dlg._save = function () {
            var dir = pick.get();
            state._lastAddFolder = dir || "";
            doAdd(dir, (nameEl.value || "").trim() || defName);
            return true;
          };
        },
        actions: [
          { label: "Add", primary: true, onClick: function (dlg) { return dlg._save ? dlg._save() : true; } },
          { label: "Cancel" }
        ]
      });
      return;
    }
    // Fallback (no _folderPicker/_dlgOpen): a flat select of the root-level dirs
    // (+ the current nested folder injected) still defaulting to the current one.
    (state._wsBackend ? state._wsBackend.list("") : Promise.resolve({ entries: [] }))
      .then(function (res) {
        var folders = ["(workspace root)"];
        var vals = [""];
        (res && res.entries || []).forEach(function (e) {
          if (e.type === "dir") { folders.push(e.path); vals.push(e.path); }
        });
        if (_curDest && vals.indexOf(_curDest) < 0) { folders.push(_curDest); vals.push(_curDest); }
        var _sel = (_curDest && vals.indexOf(_curDest) >= 0) ? _curDest : (state._lastAddFolder || "");
        if (window.AppUIDialog && AppUIDialog.form) {
          AppUIDialog.form({
            title: "Add to workspace",
            fields: [
              { name: "folder", type: "select", label: "Destination folder",
                options: folders.map(function (f, i) { return { v: vals[i], l: f }; }),
                default: _sel },
              { name: "name", type: "text", label: "Name (symlink)", default: defName },
            ],
            onSubmit: function (v) { state._lastAddFolder = v.folder || ""; doAdd(v.folder, v.name); },
          });
        } else if (window.AppUIDialog && AppUIDialog.prompt) {
          AppUIDialog.prompt("Workspace folder for '" + defName + "' (blank = root)", _sel, function (folder) {
            if (folder == null) return; state._lastAddFolder = folder; doAdd(folder, defName);
          });
        } else {
          doAdd(_sel, defName);   // no dialog → current folder (else root)
        }
      }).catch(function () { doAdd("", defName); });
  }
  function saveMounts() { try { _ls.set("mounts", JSON.stringify(state.mounts)); } catch (e) {} }

  // ----- Multi-source "Add to Workspace" (sources manifest + resolvers) ------
  // A generalized Add dialog: the user picks a SOURCE KIND and the fields adapt.
  // Each add POSTs /v1/ws/add-source; the pod materializes it as REAL files /
  // symlink under the chosen workspace folder (kiro uses native FS). Secrets
  // (http auth header) are sent for the one fetch and NEVER stored.
  // Source kinds. `needsRemote` = the resolver runs on your remote host (needs an SSH
  // connection); `guestOk` = can materialize into the pod-local GUEST scratch
  // with NO connection. `desc` is shown in the dialog's availability list.
  // The page reads FLAGS, never kind names: netrc (a fetch that can reuse a ~/.netrc / site credential), file
  // (lands one previewable file), fetchable (an unfetched reference can be fetched later), doc (the site's
  // document-store kind: link import + its credential field `cred` {label}), creds_site (the credential-manager
  // site the kind preselects), link_re (a link of this kind), link_rank (classifier order), icon/label (mounts).
  // Kinds an app pack adds arrive with the server's plugin manifest (`kinds`, _applySiteKinds); _CONTRIB_KIND_UI
  // is the page's own UI for the optional kinds it knows, shown only when the server offers them.
  var SOURCE_KINDS = [
    { v: "upload", l: "📤 Upload a file from this browser", upload: true, guestOk: true,
      desc: "Pick a file from your computer. Works with no connection — lands in your Guest (temp) workspace; or your remote Workspace when connected.", file: true },
    { v: "folder", l: "📁 Upload a folder from this browser", upload: true, folder: true, guestOk: true,
      desc: "Pick a FOLDER from your computer — every file is uploaded, preserving the folder structure. Works with no connection (Guest workspace) or your remote Workspace when connected." },
    { v: "path",   l: "🔗 Same-host path (symlink)", originLabel: "Absolute remote path", originPh: "/proj/shared/docs",
      needsRemote: true, desc: "Symlink an existing path on your remote host into the workspace (no copy)." },
    { v: "gitlab", l: "🦊 Git repository (clone on remote)", originLabel: "Repo URL", originPh: "https://gitlab…/group/repo.git", ref: true,
      needsRemote: true, desc: "Clone/pull a Git repo directly on your remote host.", fetchable: true },
    { v: "http",   l: "🌐 HTTP / Artifactory download", originLabel: "URL", originPh: "https://…/artifact.zip", auth: true,
      needsRemote: true, desc: "Download a URL on your remote host (curl/wget). Optional auth header, never stored.", netrc: true, file: true, fetchable: true },
    { v: "webedge", l: "⚡ Web page (via local Edge)", originLabel: "Page URL", originPh: "https://contoso.sharepoint.com/…",
      guestOk: true, localEdge: true, desc: "Fetch a page's rendered HTML using YOUR local Edge session (the cookie daemon) — works for sites you're signed into, no remote needed. Lands the HTML in your workspace (Guest when not connected).", netrc: true }
  ];
  var _CONTRIB_KIND_UI = {
    fpt: { v: "fpt", l: "📋 FPT backlog item", originLabel: "FPT item URL / id", originPh: "7202270  or  https://fpt-bnew…/backlog_item/7202270",
      desc: "Fetch an FPT backlog item as JSON — reuses your signed-in FPT session (local Edge when running locally, or your enrolled browser on the remote). Sign in to FPT (🔐) once if prompted.", fetchable: true },
    wiki: { v: "wiki", l: "📖 Wiki page", originLabel: "Wiki page URL", originPh: "https://…/wiki/Page_Title",
      desc: "Fetch a MediaWiki page's wikitext. Uses a BOT PASSWORD saved to your remote ~/.netrc (Save wiki credential), or WIKI_BASIC/an explicit credential on the pod.", netrc: true, file: true, fetchable: true, creds_site: "wiki", link_re: "^https?://.*[./]wiki/.+" }
  };
  // Client-side link classifier: a link matching a kind's `link_re` is that kind (kinds by link_rank); anything
  // else is http. The document-store kind (`doc`) also gets its docno/objectId surfaced (parseLinkMeta).
  // When ON (DEFAULT), a fetch of a kind with a credential field ALWAYS shows that field for explicit
  // approve/override before the signed-in id/pw is sent — instead of reusing it silently. Toggle in
  // Settings ▸ Credentials.
  function _credAlwaysConfirm() {
    try { return _ls.get("credAlwaysConfirm") !== "0"; }
    catch (e) { return true; }
  }
  function _setCredAlwaysConfirm(on) {
    try { _ls.set("credAlwaysConfirm", on ? "1" : "0"); } catch (e) {}
  }
  function _kindMeta(v) {
    for (var i = 0; i < SOURCE_KINDS.length; i++) if (SOURCE_KINDS[i].v === v) return SOURCE_KINDS[i];
    return null;
  }
  function _kindFlag(v, f) { var k = _kindMeta(v); return !!(k && k[f]); }
  function _docKind() {               // the site's document-store kind id ("" when the server offers none)
    for (var i = 0; i < SOURCE_KINDS.length; i++) if (SOURCE_KINDS[i].doc) return SOURCE_KINDS[i].v;
    return "";
  }
  function _docKindLabel() { var k = _kindMeta(_docKind()); return (k && (k.label || k.v)) || "Document store"; }
  // The kinds the server offers (its plugin manifest's `kinds`: {v, guestOk, ...the kind's UI}): a kind the page
  // knows gets its UI from _CONTRIB_KIND_UI, overlaid by the server's; all go before the local-Edge kind and are
  // registered as mount/reference kinds too.
  function _applySiteKinds(list) {
    (list || []).forEach(function (s) {
      if (!s || !s.v || _kindMeta(s.v)) return;
      var k = {}, base = _CONTRIB_KIND_UI[s.v] || {}, x;
      for (x in base) if (base.hasOwnProperty(x)) k[x] = base[x];
      for (x in s) if (s.hasOwnProperty(x)) k[x] = s[x];
      k.l = k.l || k.v; k.desc = k.desc || "";
      var at = SOURCE_KINDS.length;
      for (var i = 0; i < SOURCE_KINDS.length; i++) if (SOURCE_KINDS[i].v === "webedge") { at = i; break; }
      SOURCE_KINDS.splice(at, 0, k);
      if (k.doc) state.docKind = k.v;
      try { if (k.icon && window.RemoteWsMounts && !window.RemoteWsMounts.get(k.v)) window.RemoteWsMounts.register({ id: k.v, label: k.label || k.v, icon: k.icon }); } catch (e) {}
    });
  }
  // netrc-identity (option A): after a successful connect, OFFER to save the
  // signed-in id/pw to the remote ~/.netrc so docstore/wiki/curl reuse it durably
  // (survives a pod restart). Tri-state pref: 'ask' (default, prompt once per
  // connect until the user chooses), '1' (always save silently), '0' (never).
  function _netrcIdentityPref() {
    try { return _ls.get("netrcIdentity") || "ask"; }
    catch (e) { return "ask"; }
  }
  function _setNetrcIdentityPref(v) {
    try { _ls.set("netrcIdentity", v); } catch (e) {}
  }
  function _saveNetrcIdentity(pw) {
    return jpost("/v1/ws/save-cred-identity", { password: pw }).then(function (r) {
      if (r.ok && r.j && r.j.ok) {
        if (window.AppUI && AppUI.toast) AppUI.toast("Saved your credential to ~/.netrc on your remote (" +
          ((r.j.saved || []).length) + " service host(s)). docstore/wiki reuse it across restarts.", "info");
      } else if (window.AppUI && AppUI.toast) {
        AppUI.toast("Could not save credential: " + ((r.j && r.j.error) || r.status), "warn");
      }
    }).catch(function () {});
  }
  function _maybeOfferNetrcIdentity(user, pw) {
    var pref = _netrcIdentityPref();
    if (pref === "0") return;                 // never
    if (pref === "1") { _saveNetrcIdentity(pw); return; }   // always, silent
    // 'ask' → prompt once with Save / Not now / Never.
    if (!(window.AppUIDialog && (AppUIDialog.show || AppUIDialog.open))) return;
    _dlgOpen({ title: "Remember your credential?", width: 440,
      render: function (body) {
        body.innerHTML =
          '<p style="font-size:12px;line-height:1.5">Save your signed-in id/pw to <code>~/.netrc</code> on your <b>remote</b> ' +
          '(chmod 600, never on the pod) so <b>document store</b> and <b>wiki</b> reuse it automatically — including after a pod restart?</p>' +
          '<p class="ai-dialog-hint" style="font-size:11px">Only the listed internal service hosts. Your SSH login still re-prompts on restart. Change anytime in Settings ▸ Credentials.</p>';
      },
      actions: [
        { label: "Never", onClick: function (dlg) { _setNetrcIdentityPref("0"); try { dlg.close(); } catch (e) {} } },
        { label: "Not now", onClick: function (dlg) { try { dlg.close(); } catch (e) {} } },
        { label: "Save", primary: true, onClick: function (dlg) {
            _setNetrcIdentityPref("1"); _saveNetrcIdentity(pw); try { dlg.close(); } catch (e) {} } },
      ],
    });
  }
  function detectLinkKind(href) {
    var h = href || "";
    var ks = SOURCE_KINDS.filter(function (k) { return k.link_re; })
      .sort(function (x, y) { return (x.link_rank || 50) - (y.link_rank || 50); });
    for (var i = 0; i < ks.length; i++) {
      try { if (new RegExp(ks[i].link_re, "i").test(h)) return ks[i].v; } catch (e) {}
    }
    return "http";
  }
  function parseLinkMeta(href) {
    // Extract {objectId, docno, format} from a document-store link (the shape the
    // site's resolver parses), for display + a sensible default name.
    var out = { objectId: "", docno: "", format: "" };
    var h = href || "";
    var mo = h.match(/objectId\/([0-9a-f]+)/i);
    if (mo) out.objectId = mo[1];
    try {
      var q = new URL(h).searchParams;
      out.docno = q.get("docno") || "";
      out.format = q.get("format") || "";
    } catch (e) {
      var md = h.match(/[?&]docno=([^&]+)/i); if (md) out.docno = decodeURIComponent(md[1]);
      var mf = h.match(/[?&]format=([^&]+)/i); if (mf) out.format = decodeURIComponent(mf[1]);
    }
    return out;
  }
  // Persistent inline banner shown at the top of the workspace tree while the
  // sources list is DEGRADED (remote slow/unreachable) — clearer than a one-shot
  // toast that scrolls away. Auto-removed when a good listing returns.
  function _setDegradedBanner(on, msg) {
    try {
      var host = state._wsTreeHost;
      if (!host) return;
      var el = host.querySelector("#ws-degraded-banner");
      if (!on) { if (el) el.remove(); return; }
      if (!el) {
        el = document.createElement("div");
        el.id = "ws-degraded-banner";
        el.style.cssText = "display:flex;gap:6px;align-items:center;padding:6px 8px;" +
          "font-size:11px;line-height:1.35;background:var(--color-warning-bg,#4a3a12);" +
          "color:var(--color-warning,#f0b429);border-bottom:1px solid var(--border,#3f4147)";
        // insert just under the toolbar (first child) if present, else at top
        var tb = host.firstChild;
        if (tb && tb.nextSibling) host.insertBefore(el, tb.nextSibling);
        else host.appendChild(el);
      }
      el.innerHTML = '<span>\u26A0\uFE0F</span><span style="flex:1">' + esc(msg || "Remote slow/unreachable.") +
        '</span><button class="ai-btn" id="ws-degraded-retry" style="font-size:10px;padding:0 6px">Retry</button>';
      var rb = el.querySelector("#ws-degraded-retry");
      if (rb) rb.onclick = function () { try { refreshSources(); } catch (e) {} };
    } catch (e) { /* best-effort */ }
  }
  function refreshSources() {
    // Load the manifest → map by local_path for tree badging. Best-effort.
    // Sources require a remote connection (the backend 401s a guest); skip the
    // call entirely when not connected so there's no 401 console noise.
    if (!_workspaceReady()) {
      state._wsSources = []; state._wsSourcesByPath = {};
      return Promise.resolve([]);
    }
    return jget("/v1/ws/sources").then(function (r) {
      var map = {};
      if (r.ok && r.j && r.j.ok) {
        (r.j.sources || []).forEach(function (s) { if (s.local_path) map[s.local_path] = s; });
        if (r.j.degraded) {
          if (!state._wsDegradedToast) {
            state._wsDegradedToast = true;
            if (window.AppUI && AppUI.toast) AppUI.toast(r.j.warning || "Remote slow/unreachable — sources list unavailable right now.", "warn");
          }
          _setDegradedBanner(true, r.j.warning || "Remote slow/unreachable — the sources list is temporarily unavailable. The tree will refresh when it recovers.");
        } else {
          state._wsDegradedToast = false;
          _setDegradedBanner(false);
        }
      }
      state._wsSources = (r.j && r.j.sources) || [];
      state._wsSourcesByPath = map;
      return state._wsSources;
    }).catch(function () { state._wsSources = []; state._wsSourcesByPath = {}; return []; });
  }
  function wsFolderOptions() {
    // Destination folders for the Add-source dialog.
    //   • SELF-FS mode (local OneDrive/disk workspace) → list the self-FS
    //     workspace root directly via /v1/vfs/list on its vfs:// url (returns
    //     200). Going through state._wsBackend.list("") built a remote/SSH url
    //     that 409'd "need_cred" (harmless — the dialog still opened via the
    //     catch below — but it logged a scary console 409 on every import).
    //   • connected remote → the remote Workspace backend.
    //   • guest/pod → the pod-local GUEST scratch.
    var _selfFs = !!(state.selfFs && state.selfFs.enabled && state.selfFs.workspace_dir);
    if (_selfFs) {
      var _root = String(state.selfFs.workspace_dir).replace(/\\/g, "/").replace(/\/+$/, "");
      return jpost("/v1/vfs/list", { url: "vfs://" + _root })
        .then(function (r) {
          var opts = [{ v: "", l: "(workspace root)" }];
          var ents = (r && r.j && r.j.entries) || [];
          ents.forEach(function (e) { if ((e.kind === "dir" || e.type === "dir")) opts.push({ v: e.name, l: e.name }); });
          return opts;
        }).catch(function () { return [{ v: "", l: "(workspace root)" }]; });
    }
    var connected = _workspaceReady();
    var be = connected ? state._wsBackend : _guestScratchBackend();
    return (be ? be.list("") : Promise.resolve({ entries: [] }))
      .then(function (res) {
        var opts = [{ v: "", l: connected ? "(workspace root)" : "(Guest root)" }];
        (res && res.entries || []).forEach(function (e) { if (e.type === "dir") opts.push({ v: e.path, l: e.path }); });
        return opts;
      }).catch(function () { return [{ v: "", l: connected ? "(workspace root)" : "(Guest root)" }]; });
  }
  // A minimal VFS backend over the pod-local GUEST scratch (local://guest/…) —
  // reused by the Data-sources upload path so an un-connected user can land a
  // file with no SSH. Mirrors the backend contract used elsewhere.
  function _guestScratchBackend() {
    var _shg = String((state && state.selfEndpoint) || "http://localhost");
    var pfx = "vfs://" + _shg + "/guest/";
    function j(path, body) {
      return fetch(api(path), { method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) })
        .then(function (r) { return r.json().then(function (jj) { return { ok: r.ok, j: jj }; }); });
    }
    return {
      list: function (rel) {
        return j("/v1/vfs/list", { url: pfx + String(rel || "").replace(/^\/+/, "") }).then(function (r) {
          var ents = (r.j && r.j.entries) || [];
          return { entries: ents.map(function (e) { return { path: (rel ? rel + "/" : "") + e.name, type: e.kind === "dir" ? "dir" : "file", name: e.name }; }) };
        });
      },
      write: function (rel, content, opts) {
        var b = { url: pfx + String(rel).replace(/^\/+/, "") };
        if (opts && opts.b64) b.content_b64 = content; else b.content = content;
        return j("/v1/vfs/write", b).then(function (r) { if (!r.ok) throw new Error((r.j && r.j.error) || "write failed"); return r.j; });
      },
    };
  }
  // ----- Folder upload (picker + drag-and-drop) ------------------------------
  // Upload a whole folder, PRESERVING its structure. Each entry is {rel, b64}
  // where rel includes the folder root (e.g. "myfolder/sub/a.txt"). When NOT
  // connected we write into the pod-local GUEST scratch; when connected we POST
  // each file to /v1/ws/add-source under dest_folder with its relative path.
