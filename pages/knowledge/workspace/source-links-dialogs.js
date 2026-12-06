// source-links-dialogs — lazy feature (WORKSPACE_APP_TODO #12 code-split, slice 2).
// The "add a linked source" dialogs: addInstanceDialog (another remote-ws pod),
// addGerritLinkDialog (pin a Gerrit project as a virtual folder), and
// addGitlabLinkDialog (pin a GitLab repo). Previously eager in
// src/52_source_links.js (267 lines) — now loaded ON FIRST OPEN via
// AppUILazyFeature so it never parses at page load. Thin entry stubs stay in
// src/52_source_links.js. Built from source-links-src/*.js (page_assets, minified).
//
// Deps injected here (the single-IIFE scope doesn't cross the module boundary):
//   state/status/jget/esc/_ls (core) + the link-store singletons
//   _browseLinks/_gitlabLinks/_glProjects/_accounts (09_, stable var X=(function(){})())
//   + _folderPicker (44_) + _refreshTreesAfterMount (02_) + the render fns
//   renderWorkspace (37_) / renderWorkspaceFolder (15_) + credentialsDialog (67_,
//   itself a lazy stub). _wfHost is READ-only here so it comes via a getter
//   wfHost() over the eager closure var; the WRITE-shared workspace state it
//   touches (state._wfShape / state._wsFeShape / state._wsHost / state.instances
//   / state._cwd) is on the shared `state` object (the #12 _wf*->state promotion
//   is what made this group extractable). AppUIDialog/window/document are globals.
export function createSourceLinksDialogs(deps) {
  var state = deps.state, status = deps.status, jget = deps.jget, jpost = deps.jpost, esc = deps.esc,
      _ls = deps._ls, _folderPicker = deps._folderPicker,
      _refreshTreesAfterMount = deps._refreshTreesAfterMount,
      _browseLinks = deps._browseLinks, _gitlabLinks = deps._gitlabLinks,
      _glProjects = deps._glProjects, _accounts = deps._accounts,
      renderWorkspace = deps.renderWorkspace, renderWorkspaceFolder = deps.renderWorkspaceFolder,
      credentialsDialog = deps.credentialsDialog,
      wfHost = deps.wfHost;   // getter: returns the live _wfHost
  function addInstanceDialog() {
    function _commit(url) {
      url = String(url || "").trim().replace(/\/+$/, "");
      if (!url) return;
      if (!/^https?:\/\//i.test(url)) { status("enter a full http(s):// endpoint URL"); return; }
      state.instances = state.instances || [];
      if (state.instances.indexOf(url) < 0) {
        state.instances.push(url);
        try { _ls.set("instances", JSON.stringify(state.instances)); } catch (e) {}
      }
      state._wsFeShape = null;
      try { if (state._wsHost) renderWorkspace(state._wsHost); } catch (e) {}
      status("added remote-ws instance: " + url);
    }
    var ph = "https://apps.example.com/<ns>/remote-ws  OR  http://host:8767";
    var _dlgFn = window.AppUIDialog && (AppUIDialog.show || AppUIDialog.open);
    if (!_dlgFn) { var v = window.prompt("Remote-ws instance endpoint URL", ph); if (v) _commit(v); return; }
    var body = document.createElement("div");
    body.innerHTML =
      '<label class="ai-dialog-field"><span class="ai-dialog-label">Instance endpoint URL</span>' +
      '<input id="inst-url" class="ai-input" type="text" placeholder="' + esc(ph) + '" style="width:100%"></label>' +
      '<div class="ws-hint" style="margin-top:6px">The endpoint is that instance\'s VFS API base; files are read via its own /v1/vfs/* (cross-instance, read-only). Your request auth is passed per-call, never stored.</div>';
    _dlgFn.call(AppUIDialog, {
      title: "Add a remote-ws instance", width: "560px", body: body,
      buttons: [
        { text: "Add", action: function () { var el = body.querySelector("#inst-url"); _commit(el && el.value); } },
        { text: "Cancel" },
      ],
    });
  }

  // ADD A LINKED GERRIT PROJECT — prompt for the project/URL + branch, pin it as
  // a virtual folder (lazily browsed; files fetched+cached on click). Uses the
  // /v1/ws/gerrit/* routes (AD-auth REST) + persists as a 'gerrit' ref-node.
  function addGerritLinkDialog(presetDest, presetHost) {
    function _commit(url, ref, dest) {
      url = String(url || "").trim();
      if (!url) return;
      jpost("/v1/ws/gerrit/link", { url: url, ref: (ref || "").trim() || null, dest: (dest || "") })
        .then(function (r) {
          var j = r.j || {};
          if (!j.ok) { status("could not link Gerrit project: " + (j.error || "error")); return; }
          state._wsFeShape = null; state._wfShape = null;
          // #16: drop the cached Browse link set so the new Gerrit root shows now.
          try { if (typeof _browseLinks !== "undefined" && _browseLinks.invalidate) _browseLinks.invalidate(); } catch (e) {}
          try { if (state._wsHost) renderWorkspace(state._wsHost); } catch (e) {}
          try { if (wfHost()) renderWorkspaceFolder(wfHost()); } catch (e) {}
          status("linked Gerrit project added" + (j.dest ? (" under " + j.dest) : "") + (j.deduped ? " (already linked)" : ""));
        }).catch(function (e) { status("link failed: " + (e && e.message)); });
    }
    var ph = "project/path  OR  https://gerrit.example.com/plugins/gitiles/<project>/+/refs/heads/<branch>";
    // #4: when launched from a Gerrit SERVER root, hint that host in the
    // placeholder so the user knows which server the project will be added to.
    try {
      var _ph2 = String(presetHost || "").trim();
      if (_ph2) { var _hh = _ph2.replace(/^https?:\/\//, ""); ph = "project/path on " + _hh + "  OR  https://" + _hh + "/plugins/gitiles/<project>/+/refs/heads/<branch>"; }
    } catch (e) {}
    var _defDest = "";
    try { _defDest = (presetDest != null ? String(presetDest) : (state._wfCwd || state._cwd || "")).replace(/^__root\d+\//, "").replace(/^\/+|\/+$/g, ""); } catch (e) {}
    var _dlgFn = window.AppUIDialog && (AppUIDialog.show || AppUIDialog.open);
    if (!_dlgFn) { var v = window.prompt("Gerrit project (path or gitiles URL)", ph); if (v) _commit(v, "master", _defDest); return; }
    var body = document.createElement("div");
    body.innerHTML =
      '<label class="ai-dialog-field"><span class="ai-dialog-label">Gerrit project (path or gitiles URL)</span>' +
      '<input id="gerr-url" class="ai-input" type="text" placeholder="' + esc(ph) + '" style="width:100%"></label>' +
      '<label class="ai-dialog-field"><span class="ai-dialog-label">Branch</span>' +
      '<input id="gerr-ref" class="ai-input" type="text" value="master" style="width:100%"></label>' +
      '<label class="ai-dialog-field"><span class="ai-dialog-label">Mount under folder</span></label>' +
      '<div id="gerr-dest"></div>' +
      '<div class="ws-hint" style="margin-top:6px">Added as a virtual folder; files are fetched + cached locally on click (no clone). Uses your connect AD login for the authenticated Gerrit REST.</div>';
    var _destPick = null;
    _dlgFn.call(AppUIDialog, {
      title: "Add linked Gerrit project", width: "520px", body: body,
      buttons: [
        { text: "Add", action: function () {
            var el = body.querySelector("#gerr-url"), rf = body.querySelector("#gerr-ref");
            _commit(el && el.value, rf && rf.value, _destPick ? _destPick.get() : _defDest);
          } },
        { text: "Cancel" },
      ],
    });
    try { var dh = body.querySelector("#gerr-dest"); if (dh && typeof _folderPicker === "function") { _destPick = _folderPicker(wfHost(), _defDest); dh.appendChild(_destPick.el); } } catch (e) {}
  }

  // ADD A LINKED GITLAB REPO — prompt for the repo URL, pin it as a virtual
  // folder in the Workspace tree (lazily browsed; files fetched+cached on
  // click). Persists via _gitlabLinks + rebuilds the tree. Uses the shared
  // dialog when available, else a window.prompt fallback.
  function addGitlabLinkDialog(dlgOpts) {
    dlgOpts = dlgOpts || {};
    // #4: a prefill host from the right-clicked GitLab SERVER root ('add a repo
    // on THIS host') — seeds the server input so it's pre-selected.
    var _prefHost = String(dlgOpts.host || "").trim();
    function _commit(url, dest, opts) {
      url = String(url || "").trim();
      if (!url) return;
      if (!/^https?:\/\//i.test(url) && url.indexOf("/") < 0) {
        status("enter a GitLab repo URL (e.g. https://gitlab.example.com/group/repo)");
        return;
      }
      opts = opts || {};
      _gitlabLinks.add(url, { dest: dest || "", ref: opts.ref || "", path: opts.path || "" }, function (ok, j) {
        if (!ok) { status("could not link repo: " + ((j && j.error) || "error")); return; }
        _refreshTreesAfterMount();   // TODO #2: refresh BOTH trees now (no reload)
        if (state.shell && state.shell.activateLeftTab) state.shell.activateLeftTab("browse");
        var _where = (dest ? (" under " + dest) : "") + (opts.ref ? (" @" + opts.ref) : "") + (opts.path ? ("/" + opts.path) : "");
        status("linked repo added" + _where + " — see it in the Browse tree");
      });
    }
    var ph = "https://gitlab.example.com/group/repo";
    var _dlgFn = window.AppUIDialog && (AppUIDialog.show || AppUIDialog.open);
    if (!_dlgFn) {
      var v = window.prompt("GitLab repo URL", ph); if (v) _commit(v, ""); return;
    }
    var _defDest = "";
    try { _defDest = (state._wfCwd || state._cwd || "").replace(/^__root\d+\//, "").replace(/^\/+|\/+$/g, ""); } catch (e) {}
    // Known GitLab servers: the site's default (site settings) + saved GitLab ACCOUNTS (#7) +
    // any already-linked repo hosts → a datalist so you SELECT a server account
    // instead of typing it.
    var _glHosts = (state.siteSettings || {}).gitlab_host ? ["https://" + String(state.siteSettings.gitlab_host).replace(/^https?:\/\//, "")] : [];
    try {
      (_accounts.list("gitlab") || []).forEach(function (a) {
        if (a.host && _glHosts.indexOf(a.host) < 0) _glHosts.push(a.host);
      });
    } catch (e) {}
    try {
      (_gitlabLinks.list() || []).forEach(function (lk) {
        var m = /^(https?:\/\/[^/]+)/.exec(String(lk.url || ""));
        if (m && _glHosts.indexOf(m[1]) < 0) _glHosts.push(m[1]);
      });
    } catch (e) {}
    // #4: the right-clicked server host wins — add it + move it to the front so
    // the server input defaults to it.
    if (_prefHost) {
      _glHosts = [_prefHost].concat(_glHosts.filter(function (h) { return h !== _prefHost; }));
    }
    // ACCOUNT-FIRST + PICKERS: choose a GitLab SERVER, then PICK a repo from a
    // dropdown populated by /v1/ws/gitlab/projects (your membership repos on that
    // server). Typing a URL directly is still fully supported (optional).
    var body = document.createElement("div");
    body.innerHTML =
      '<label class="ai-dialog-field"><span class="ai-dialog-label">GitLab server (account)</span>' +
        '<input id="glink-host" class="ai-input" type="text" list="glink-hosts" style="width:100%" value="' + esc(_glHosts[0]) + '">' +
        '<datalist id="glink-hosts">' + _glHosts.map(function (h) { return '<option value="' + esc(h) + '">'; }).join("") + '</datalist></label>' +
      '<label class="ai-dialog-field" style="margin-top:6px"><span class="ai-dialog-label">Repository</span>' +
        '<div style="display:flex;gap:6px;align-items:center">' +
          '<input id="glink-search" class="ai-input" type="text" placeholder="filter repos (type to search)…" style="flex:0 0 40%">' +
          '<select id="glink-repo" class="ai-input" style="flex:1"><option value="">— type a URL below, or Load repos —</option></select>' +
          '<button type="button" id="glink-load" class="ai-btn" style="white-space:nowrap">Load repos</button>' +
          '<button type="button" id="glink-refresh" class="ai-btn" title="Refresh repo list (bypass cache)" style="white-space:nowrap">↻</button>' +
        '</div>' +
        '<div id="glink-repostat" class="ws-hint" style="font-size:11px;min-height:1.1em;margin-top:2px"></div></label>' +
      '<label class="ai-dialog-field" style="margin-top:6px"><span class="ai-dialog-label">…or GitLab repo URL (optional — typing supported)</span>' +
        '<input id="glink-url" class="ai-input" type="text" placeholder="' + esc(ph) + '" style="width:100%"></label>' +
      // #6: explicit BRANCH + SUBPATH so a mount can pin a branch and/or root at
      // a subfolder WITHOUT hand-crafting a /-/tree/<ref>/<path> URL. Both
      // optional; a /-/tree/… URL still works and pre-fills nothing here.
      '<div style="display:flex;gap:6px;margin-top:6px">' +
        '<label class="ai-dialog-field" style="flex:1;margin:0"><span class="ai-dialog-label">Branch / ref (optional)</span>' +
          '<input id="glink-ref" class="ai-input" type="text" placeholder="main" style="width:100%"></label>' +
        '<label class="ai-dialog-field" style="flex:1;margin:0"><span class="ai-dialog-label">Subpath in repo (optional)</span>' +
          '<input id="glink-subpath" class="ai-input" type="text" placeholder="docs/ or src/app" style="width:100%"></label>' +
      '</div>' +
      '<label class="ai-dialog-field" style="margin-top:6px"><span class="ai-dialog-label">Mount under folder</span></label>' +
      '<div id="glink-dest"></div>' +
      '<div class="ws-hint" style="margin-top:6px">Pick a server, Load repos, then choose one — or paste a repo URL. ' +
      'Added as a virtual folder; files fetched + cached on click (no clone). ' +
      'Set <b>Branch</b> to pin a ref and <b>Subpath</b> to root the mount at a subfolder ' +
      '(a <code>/-/tree/&lt;branch&gt;/&lt;path&gt;</code> URL does the same).</div>';
    var _destPick = null;
    function _effectiveUrl() {
      // The typed URL wins if present; else the selected repo's url.
      var u = (body.querySelector("#glink-url").value || "").trim();
      if (u) return u;
      var sel = body.querySelector("#glink-repo");
      return (sel && sel.value) || "";
    }
    _dlgFn.call(AppUIDialog, {
      title: "Add linked GitLab repo", width: "520px", body: body,
      buttons: [
        { text: "Add", action: function () {
            var _ref = ""; var _sub = "";
            try { _ref = (body.querySelector("#glink-ref").value || "").trim(); } catch (e) {}
            try { _sub = (body.querySelector("#glink-subpath").value || "").trim().replace(/^\/+|\/+$/g, ""); } catch (e) {}
            _commit(_effectiveUrl(), _destPick ? _destPick.get() : "", { ref: _ref, path: _sub });
          } },
        { text: "Cancel" },
      ],
    });
    try { setTimeout(function () {
      var hostEl = body.querySelector("#glink-host");
      var repoSel = body.querySelector("#glink-repo");
      var searchEl = body.querySelector("#glink-search");
      var loadBtn = body.querySelector("#glink-load");
      var refreshBtn = body.querySelector("#glink-refresh");
      var statEl = body.querySelector("#glink-repostat");
      var destHost = body.querySelector("#glink-dest");
      if (destHost && !_destPick) { try { _destPick = _folderPicker(destHost, _defDest); } catch (e) {} }
      var _loadSeq = 0;              // ignore out-of-order responses (fast typing)
      var _searchTimer = null;       // debounce search-as-you-type
      function _loadRepos(refresh) {
        var host = (hostEl.value || "").trim();
        if (!host) { statEl.textContent = "pick a server first"; return; }
        var seq = ++_loadSeq;
        var term = (searchEl.value || "").trim();
        statEl.style.color = "";
        statEl.textContent = (refresh ? "refreshing" : "loading") + " repos on " + host.replace(/^https?:\/\//, "") + (term ? " · “" + term + "”" : "") + "…";
        // #17: a forced refresh also drops the per-host Browse projects cache so
        // the server root re-enumerates fresh on its next (re)build.
        if (refresh) { try { if (typeof _glProjects !== "undefined" && _glProjects.invalidate) _glProjects.invalidate(host); } catch (e) {} }
        jpost("/v1/ws/gitlab/projects", { host: host, search: term, membership: true, refresh: !!refresh })
          .then(function (r) {
            if (seq !== _loadSeq) return;   // a newer search superseded this one
            var projects = (r.j && r.j.projects) || [];
            // Keep the current selection if it survives the new list.
            var _cur = repoSel.value;
            repoSel.innerHTML = '<option value="">— ' + (projects.length ? "select a repo" : "no repos found — type a URL") + " —</option>" +
              projects.map(function (p) {
                var u = p.web_url || (host + "/" + p.path_with_namespace);
                return '<option value="' + esc(u) + '"' + (u === _cur ? " selected" : "") + ">" + esc(p.path_with_namespace || p.name) + "</option>";
              }).join("");
            statEl.style.color = "var(--text-muted,#9aa0a6)";
            if (!projects.length) {
              // #4: a MISSING/EXPIRED PAT returns 0 repos silently — distinguish
              // it from a genuine empty list + deep-link to Accounts to fix it.
              if (r.j && r.j.auth_error) {
                statEl.style.color = "var(--color-danger,#ed4245)";
                statEl.innerHTML = "🔑 token expired/invalid for " + esc(host.replace(/^https?:\/\//, "")) +
                  " — <a href=\"#\" id=\"glink-fixauth\" style=\"color:var(--accent,#7aa2f7)\">fix in Accounts</a>";
                try {
                  var _fa = statEl.querySelector("#glink-fixauth");
                  if (_fa) _fa.onclick = function (ev) { ev.preventDefault(); try { if (typeof credentialsDialog === "function") credentialsDialog("accounts"); } catch (e) {} };
                } catch (e) {}
              } else {
                statEl.textContent = term ? ("no match for “" + term + "” — refine, or type a URL") : "no membership repos on this server; type a URL instead";
              }
            } else {
              // #13: a full first page → there may be more; prompt a search to
              // narrow rather than silently showing only the first page.
              statEl.textContent = projects.length + ((r.j && r.j.has_more) ? "+ repos (type to search server-side for more)" : " repo(s) — most recently active first");
            }
          }).catch(function () {
            if (seq !== _loadSeq) return;
            statEl.style.color = "var(--color-danger,#ed4245)"; statEl.textContent = "could not load repos — type a URL instead";
          });
      }
      if (loadBtn) loadBtn.onclick = function () { _loadRepos(false); };
      if (refreshBtn) refreshBtn.onclick = function () { _loadRepos(true); };
      // SEARCH-AS-YOU-TYPE: debounce 300ms, server-side filter via the `search`
      // param (GitLab-side name match). Enter loads immediately. Each reload is
      // sequence-guarded so a slow earlier response can't overwrite a newer one.
      if (searchEl) {
        searchEl.addEventListener("input", function () {
          if (_searchTimer) clearTimeout(_searchTimer);
          _searchTimer = setTimeout(function () { _searchTimer = null; _loadRepos(false); }, 300);
        });
        searchEl.addEventListener("keydown", function (e) {
          if (e.key === "Enter") { e.preventDefault(); if (_searchTimer) { clearTimeout(_searchTimer); _searchTimer = null; } _loadRepos(false); }
        });
      }
      if (repoSel) repoSel.addEventListener("change", function () { if (repoSel.value) { var u = body.querySelector("#glink-url"); if (u) u.value = ""; } });
      var i = body.querySelector("#glink-url"); if (i) i.focus();
    }, 30); } catch (e) {}
  }


  return { addInstanceDialog: addInstanceDialog, addGerritLinkDialog: addGerritLinkDialog, addGitlabLinkDialog: addGitlabLinkDialog };
}
