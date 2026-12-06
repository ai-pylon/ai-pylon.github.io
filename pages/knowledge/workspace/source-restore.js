export function createSourceRestore(host) {
  const {state, jget, jpost, status, workspaceRoot, previewFile, _showIntro, _visRevealInTree, _contentBody, _parseArchiveMember, _revealInWorkspaceTree, _afterWorkspaceSwitch, _autoWorkspaceForOutsidePath, _ownFolderWorkspace, _urlParam, _openFolderTable, _wsPrepareOffer} = host;
  function _openDeepLink(fUrl) {
    fUrl = String(fUrl || "");
    if (!fUrl) { _showIntro(); return; }
    // VIS deep-link: a vis://<provider>/<path> uri is NOT a VFS file/folder — it
    // addresses a node in the VIS layer. Route it to the VIS reveal/opener
    // (16_vis_endpoints.js _visRevealInTree) which validates it, reveals it in
    // the Endpoint tree (under the VIS group), and previews it via vis.open —
    // instead of falling into the VFS folder/file path (which 404s a vis:// uri
    // as "not a directory", the reported ?vfs=vis://mom/ bug).
    if (/^vis:\/\//i.test(fUrl)) {
      try {
        if (typeof _visRevealInTree === "function") { _visRevealInTree(fUrl); return; }
      } catch (e) { /* fall through to a plain preview below */ }
      try { if (typeof previewFile === "function") previewFile(fUrl, fUrl); } catch (e) {}
      return;
    }
    // ALIAS / APP-PROVIDER deep-link (vfs://alias://<name>/… or vfs://app://
    // <provider>/…): a VIRTUAL vfs namespace, NOT a drive/remote-host path. Must
    // be handled HERE — the generic _isFolder/file logic below runs the url
    // through drive-aware host parsing (/^vfs:\/\/([^/]+)\/…/ captures "alias:" /
    // "app:" as the host) and mangles it to C:/… / s:/ (the reported ?vfs=s:/ bug
    // when clicking alias://remote, and the empty gdrive folder). Open it as a
    // NORMAL vfs folder/file: a trailing slash (or a known-dir) → the folder
    // table listing via the /v1/vfs proxy (the server resolves the alias / app
    // provider + lists); otherwise preview the leaf. The id-based path is opaque,
    // so we never try to workspace-match or reveal it as a local relpath.
    // A PROVIDER ENDPOINT address (vfs://<endpoint>://..., framework/layer_uri: vfs://git://<repo>/<ref>/<path>,
    // vfs://3gpp://...) is a virtual namespace too - never a local path (it was read as '/<repo>/<ref>' and
    // REGISTERED as the workspace C:\<repo>, PROVIDERS_NEXT #11). ssh / http(s) / file / gitlab / gerrit / mnt keep
    // their own handling below.
    var _isEndpointAddr = (typeof AppUIProviderUri !== "undefined" && AppUIProviderUri.split(fUrl) &&
                           AppUIProviderUri.split(fUrl).endpoint) &&
                          !/^vfs:\/\/(ssh|https?|file|gitlab|gerrit|mnt):\/\//i.test(fUrl);
    if (/^vfs:\/\/(alias|app):\/\//i.test(fUrl) || _isEndpointAddr) {
      var _virtFolder = /\/$/.test(fUrl) || !/\.[A-Za-z0-9]{1,8}$/.test(fUrl.replace(/\/+$/, ""));
      var _vurl = fUrl.replace(/\/+$/, "");
      var _vname = decodeURIComponent(_vurl.split("/").pop() || _vurl);
      if (_virtFolder) {
        var _vListVia = function (rel) {
          var _u = _vurl + (rel ? "/" + String(rel).replace(/^\/+|\/+$/g, "") : "");
          return jpost("/v1/vfs/list", { url: _u }).then(function (r) {
            var j = (r && r.j) || {};
            if (!j.ok) return { entries: [] };
            return { entries: (j.entries || []).map(function (e) {
              return { name: e.name, type: (e.kind === "dir" ? "dir" : "file"),
                       // carry the server's real (id-based) url so a drill/open
                       // uses it, not a name-derived path.
                       path: e.url || (_vurl + "/" + e.name), size: e.size,
                       hasChildren: e.kind === "dir" }; }) };
          }).catch(function () { return { entries: [] }; });
        };
        var _vDrill = function (sub) {
          // sub is the child entry's real path (its vfs:// url) — open it directly.
          try { _openDeepLink(/^vfs:\/\//i.test(String(sub)) ? String(sub) : (_vurl + "/" + String(sub).replace(/^\/+/, ""))); } catch (e) {}
        };
        (function _openVirtWhenReady(attempt) {
          var _host = (typeof _contentBody === "function" && _contentBody()) ||
                      document.getElementById("ws-prevbox") || document.querySelector("#app-content");
          if (!_host) { if (attempt < 20) setTimeout(function () { _openVirtWhenReady(attempt + 1); }, 250 + attempt * 120); return; }
          // probe first: a failed listing shows ITS error (+ a provider's recovery offer, e.g. "Clone <url>"),
          // not an empty folder table (the listVia below maps a failure to no entries)
          jpost("/v1/vfs/list", { url: _vurl }).then(function (r) {
            var j = (r && r.j) || {};
            if (j.ok === false) {
              var esc0 = function (s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return {"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"}[c]; }); };
              _host.innerHTML = '<div class="ws-hint" style="padding:12px;color:var(--color-danger,#ed4245)">Could not read ' +
                esc0(_vname) + ': ' + esc0(j.error || "unreadable") + '</div>';
              if (typeof _wsPrepareOffer === "function") _wsPrepareOffer(_host, j, function () { _openDeepLink(fUrl); });
              return;
            }
            try { _openFolderTable(_vurl, _vname, { listVia: _vListVia, onDrill: _vDrill }); } catch (e) {}
          }, function () { try { _openFolderTable(_vurl, _vname, { listVia: _vListVia, onDrill: _vDrill }); } catch (e) {} });
        })(0);
      } else {
        try { if (typeof previewFile === "function") previewFile(_vname, _vurl); } catch (e) {}
      }
      return;
    }
    // CODE-HOST deep-link (gitlab/gerrit/http), REGARDLESS of a trailing slash.
    // A gitlab/gerrit repo url has NO trailing slash (…/user1/ai-pylon), so it
    // must be handled HERE — not inside the _isFolder block below (which only
    // fires for a trailing-slash folder marker). Both the host AND a repo path
    // are browsable vfs folders via the ad-hoc https transport; open the folder
    // table (listVia the /v1/vfs proxy) + reveal the VFS.Transport tree path.
    // (The reported bug: ?vfs=…/user1/ai-pylon left the pane on the intro.)
    try {
      var _chk0 = String(fUrl).replace(/^vfs:\/\//i, "");
      var _isCodeHost0 = /^(gitlab|gerrit):\/\//i.test(_chk0) ||
        /^https?:\/\/[^/]*(gitlab|gerrit)/i.test(_chk0);
      if (_isCodeHost0) {
        var _chUrl = _chk0;
        if (!/^https?:\/\//i.test(_chUrl)) _chUrl = "https://" + _chUrl.replace(/^(gitlab|gerrit)\//i, "");
        var _chVfs = ("vfs://" + _chUrl).replace(/\/+$/, "");
        var _chListVia = function (rel) {
          var _u = _chVfs + (rel ? "/" + String(rel).replace(/^\/+|\/+$/g, "") : "");
          // Use jpost — /v1/vfs/list is a WORKSPACE-OWN route under this app's
          // ASGI mount, so it must be BASE-prefixed (a bare fetch('/v1/vfs/list')
          // would hit the origin root, which has no such route → empty listing;
          // that was the "empty folder" bug). This is the OPPOSITE of a cross-app
          // op (file/vfs/vis), which must be a bare origin-relative fetch.
          return jpost("/v1/vfs/list", { url: _u }).then(function (r) {
            var j = (r && r.j) || {};
            if (!j.ok) return { entries: [] };
            return { entries: (j.entries || []).map(function (e) {
              return { name: e.name, type: (e.kind === "dir" ? "dir" : "file"),
                       path: (rel ? rel + "/" : "") + e.name, size: e.size,
                       hasChildren: e.kind === "dir" }; }) };
          }).catch(function () { return { entries: [] }; });
        };
        var _chDrill = function (sub) {
          try { _openDeepLink(_chVfs + "/" + String(sub).replace(/^\/+/, "")); } catch (e) {}
        };
        (function _openWhenReady(attempt) {
          var _host = (typeof _contentBody === "function" && _contentBody()) ||
                      document.getElementById("ws-prevbox") || document.querySelector("#app-content");
          var _fe2 = (typeof state !== "undefined") ? (state._wfFe || state._wsFe) : null;
          if (!_host || !_fe2) {
            if (attempt < 20) setTimeout(function () { _openWhenReady(attempt + 1); }, 250 + attempt * 120);
            return;
          }
          try {
            _openFolderTable(_chVfs, _chUrl.replace(/^https?:\/\//, "").split("/").slice(-1)[0] || _chUrl,
                             { listVia: _chListVia, onDrill: _chDrill });
          } catch (e) {}
          try {
            var _route = (typeof state !== "undefined" && state._wfRouteForUrl) ? state._wfRouteForUrl(_chVfs) : null;
            if (_route && _fe2.goToPath) _fe2.goToPath(_route.prefix + (_route.rel ? "/" + _route.rel : ""));
          } catch (e) {}
        })(0);
        return;
      }
    } catch (e) { /* fall through */ }
    // FOLDER deep-link: a trailing slash marks a folder-summary view (written by
    // _openFolderTable). Restore it by opening the folder table, not previewFile.
    // Strip the marker slash before handing the url to _openFolderTable; switch
    // to the owning workspace first if needed (reuse the same switch logic below
    // by falling through with a folder flag).
    var _isFolder = /\/$/.test(fUrl.replace(/^vfs:\/\/[^/]+/, "")) && !/!/.test(fUrl);
    if (_isFolder) {
      // #folder-deeplink-highlight: a FOLDER deep-link must highlight the FOLDER,
      // not a file inside it. But revealing/expanding the folder re-expands any
      // previously-expanded convertible-source groups within it, and their
      // onExpandChildren handler auto-setActive()s the group's .htm twin — which
      // then STEALS the highlight onto an arbitrary .htm (the reported bug: a
      // link to …/MR5006-SP1/ highlighted a .htm inside it, varying per run by
      // whichever group's expand settled last). Suppress that auto-select for a
      // short window while this folder reveal runs; the folder's own goToPath
      // (below) is the only thing that should set the active node.
      try { state._suppressDerivedAutoSelect = Date.now() + 13000; } catch (e) {}
      var _furl = fUrl.replace(/\/+$/, "");
      var _fname = (_furl.split("/").pop()) || _furl;
      // A REMOTE/ENDPOINT folder deep-link (ssh/gitlab/gerrit/http) is NOT a
      // local-FS path — don't match/switch it against local workspaces (and
      // NEVER auto-register it; that 400s on /v1/ws/workspace/set|add).
      //  • ssh / http(s)-index CAN list via /v1/vfs/list-tree → open the folder table.
      //  • gitlab / gerrit are CODE-SERVER endpoints (repos load via /v1/ws/<k>/tree,
      //    NOT list-tree — a bare host 404s "not a directory"). So REVEAL the host
      //    in the Endpoint tree (under VFS → gitlab/gerrit) instead of a folder table.
      try {
        var _fchk = String(_furl).replace(/^vfs:\/\//i, "");
        var _fIsCodeHost = /^(gitlab|gerrit):\/\//i.test(_fchk) ||
          /^https?:\/\/[^/]*(gitlab|gerrit)/i.test(_fchk);
        if (_fIsCodeHost) {
          // The VFS https handler lists a gitlab/gerrit host as a real directory
          // (ad-hoc transport), so open it as a NORMAL vfs folder with the clean
          // https:// url. No page-side code-server special-casing.
          var _cleanUrl = _furl.replace(/^vfs:\/\//i, "");
          if (!/^https?:\/\//i.test(_cleanUrl)) _cleanUrl = "https://" + _cleanUrl.replace(/^(gitlab|gerrit)\//i, "");
          var _vfsFolderUrl = "vfs://" + _cleanUrl;
          // #8: list EXPLICITLY via the workspace /v1/vfs proxy (which delegates
          // to file/vfs's ad-hoc https transport). Passing listVia makes
          // _openFolderTable render the repo/host contents directly rather than
          // relying on its default list-tree path (which left the pane on the
          // intro for a bare gitlab repo url — the reported empty-preview bug).
          var _ghListVia = function (rel) {
            var _u = _vfsFolderUrl.replace(/\/+$/, "") + (rel ? "/" + String(rel).replace(/^\/+|\/+$/g, "") : "");
            return jpost("/v1/vfs/list", { url: _u }).then(function (r) {
                var j = (r && r.j) || {};
                if (!j.ok) return { entries: [] };
                return { entries: (j.entries || []).map(function (e) {
                  return { name: e.name, type: (e.kind === "dir" ? "dir" : "file"),
                           path: (rel ? rel + "/" : "") + e.name, size: e.size,
                           hasChildren: e.kind === "dir" }; }) };
              }).catch(function () { return { entries: [] }; });
          };
          var _ghDrill = function (sub) {
            try { _openDeepLink(_vfsFolderUrl.replace(/\/+$/, "") + "/" + String(sub).replace(/^\/+/, "")); } catch (e) {}
          };
          // #8: the content host + the Workspace explorer (_wfFe) can be COLD at
          // initial page load (the deep-link restore runs before they finish
          // building), which left the gitlab repo preview on the intro and the
          // tree reveal partial. RETRY on a short settle backstop until both the
          // content body and the explorer exist, then open the folder table AND
          // reveal the tree path — mirroring _revealFolderDeepLink's approach for
          // local folders.
          (function _openCodeHostWhenReady(attempt) {
            var _host = (typeof _contentBody === "function" && _contentBody()) ||
                        document.getElementById("ws-prevbox") || document.querySelector("#app-content");
            var _fe2 = (typeof state !== "undefined") ? (state._wfFe || state._wsFe) : null;
            if (!_host || !_fe2) {
              if (attempt < 20) { setTimeout(function () { _openCodeHostWhenReady(attempt + 1); }, 250 + attempt * 120); }
              return;
            }
            try {
              _openFolderTable(_vfsFolderUrl, _cleanUrl.replace(/^https?:\/\//, "").split("/").slice(-1)[0] || _cleanUrl,
                               { listVia: _ghListVia, onDrill: _ghDrill });
            } catch (e) {}
            // ALSO reveal + expand the path in the Endpoint tree (VFS.Transport →
            // <kind> → <host> → <sub…>). goToPath lazily expands each level.
            try {
              var _route = (typeof state !== "undefined" && state._wfRouteForUrl)
                ? state._wfRouteForUrl(_vfsFolderUrl) : null;
              if (_route && _fe2.goToPath) _fe2.goToPath(_route.prefix + (_route.rel ? "/" + _route.rel : ""));
            } catch (e) {}
          })(0);
          return;
        }
        var _fIsEp = /^(?:vfs:\/\/)?(ssh|https?):\/\//i.test(_furl)
                     && !/^vfs:\/\/[A-Za-z]:\//i.test(_furl);
        if (_fIsEp) { try { _openFolderTable(_furl, decodeURIComponent(_fname)); } catch (e) {} return; }
      } catch (e) {}
      // A FOLDER view carries NO file view-state — scrub any stale previewer/
      // slide/etc. left over from a previously-opened FILE (the reported bug: a
      // folder link kept ?previewer=text&slide=155 from the prior deck). The
      // restore path suppresses _writeDeepLink, so clear them directly here.
      try {
        var _fu2 = new URL(window.location.href);
        ["previewer", "slide", "template_file", "template", "layout", "show_hidden", "_cb"]
          .forEach(function (k) { _fu2.searchParams.delete(k); });
        history.replaceState(history.state, "", _fu2.pathname + (_fu2.search || "") + _fu2.hash);
      } catch (e) { /* best-effort */ }
      var _openF = function () {
        try { _openFolderTable(_furl, decodeURIComponent(_fname)); } catch (e) {}
        // ALSO reveal + highlight the folder in the Workspace tree (the reported
        // bug: a ?vfs=…/RRP/ deep-link opened the summary but never highlighted
        // RRP). Use the explorer's goToPath — it resolves the OWNING root itself
        // (via the "workspace" routePrefix) and activates the node, so we don't
        // hardcode a root index. Falls back to expandTo with the REAL relpath on
        // an older explorer without goToPath (single-root keys by real path now).
        try {
          var _root = String((typeof workspaceRoot === "function" ? workspaceRoot() : "") || "").replace(/^vfs:\/\/[^/]+\//, "").replace(/^\/+|\/+$/g, "").toLowerCase();
          var _rl = String(_fabs || "").replace(/^\/+|\/+$/g, "");
          if (_root && _rl.toLowerCase().indexOf(_root + "/") === 0) _rl = _rl.slice(_root.length + 1);
          else if (_root && _rl.toLowerCase() === _root) _rl = "";
          if (_rl) setTimeout(function () {
            try {
              // #1/#10 EVENT-DRIVEN folder reveal: hand off to the shared
              // _revealFolderDeepLink (60_content.js) which highlights the FOLDER
              // row in whichever tree is live (Browse _wfFe / Workspace _wsFe),
              // driven by the files/changed EventBus + a few short settle
              // backstops — replacing the former ~12s/200ms DOM-scanning poll.
              if (state._revealFolderDeepLink) { state._revealFolderDeepLink(_rl); return; }
              // Fallback (older build without the shared helper): one expand +
              // goToPath on the live tree, no busy-poll.
              var _fe0 = state._wfFe || state._wsFe;
              if (_fe0 && _fe0.goToPath) { try { _fe0.goToPath((_fe0 === state._wfFe ? "wsfolder/" : "workspace/") + _rl); } catch (e) {} }
              else if (_fe0 && _fe0.expandTo) { try { _fe0.expandTo(_rl, { includeSelf: true }); } catch (e) {} }
            } catch (e) {}
          }, 300);
        } catch (e) {}
      };
      // DRIVE-AWARE abs path (mirrors the file branch's fileAbs): a self-FS url
      // is vfs://C:/Users/… where "C:" is the url HOST — the naive strip drops
      // the drive, so _fabs then can't prefix-match the workspace root (which
      // KEEPS C:/…) and the folder reveal gets the wrong relpath. Reconstruct:
      // keep "C:/…" for a drive-letter host; strip only a real remote host.
      var _fabs;
      try {
        var _fm = /^vfs:\/\/([^/]+)\/(.*)$/.exec(_furl);
        if (_fm && /^[A-Za-z]:$/.test(_fm[1])) _fabs = _fm[1] + "/" + _fm[2];   // drive-letter self-FS
        else _fabs = _furl.replace(/^vfs:\/\/[^/]+\//, "");                      // remote host
        _fabs = decodeURIComponent(_fabs).replace(/^\/+/, "");
      } catch (e) { _fabs = _furl.replace(/^vfs:\/\/[^/]+\//, "").replace(/^\/+/, ""); }
      jget("/v1/ws/workspace/list").then(function (r) {
        var j = (r && r.j) || {}, opts = j.options || [];
        var norm = function (p) { return String(p || "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase(); };
        var ap = norm(_fabs), match = null;
        opts.forEach(function (o) { var root = norm(o.path); if (root && ap.indexOf(root + "/") === 0 && !o.current) { if (!match || root.length > norm(match.path).length) match = o; } });
        if (match) { jpost("/v1/ws/workspace/set", { path: match.path }).then(function () { _afterWorkspaceSwitch(match.path); setTimeout(_openF, 200); }).catch(_openF); }
        else { _openF(); }
      }).catch(_openF);
      return;
    }
    // ARCHIVE MEMBER deep-link ({archive}!{member}): open the member directly via
    // previewFile (which routes it to the member extractor). Use the member leaf
    // as the name; no workspace-switch needed (the archive carries its own host).
    try {
      if (fUrl.indexOf("!") >= 0 && _parseArchiveMember(fUrl)) {
        var _am = _parseArchiveMember(fUrl);
        var _mn = String(_am.member).split("/").pop() || _am.member;
        previewFile(decodeURIComponent(_mn), fUrl);
        return;
      }
    } catch (e) { /* fall through */ }
    var nm = fUrl.split("/").pop() || fUrl;
    // the abs path portion (after vfs://host/)
    var absPath = fUrl.replace(/^vfs:\/\/[^/]+\//, "").replace(/^\/+/, "");
    // DRIVE-AWARE absolute path for workspace matching: a self-FS url is
    // vfs://C:/Users/… where "C:" is the url HOST — the naive strip above drops
    // the drive, so it can never prefix-match a workspace path like
    // "C:/Users/…/Intent". Reconstruct the real absolute path: for a drive-letter
    // host keep "C:/…"; for a real remote host fall back to the stripped path.
    var fileAbs = absPath;
    try {
      var _m = /^vfs:\/\/([^/]+)\/(.*)$/.exec(fUrl);
      if (_m) {
        var _host2 = _m[1], _rest = _m[2];
        if (/^[A-Za-z]:$/.test(_host2)) fileAbs = _host2 + "/" + _rest;   // drive-letter self-FS
        else fileAbs = _rest;                                             // remote host
      }
      fileAbs = decodeURIComponent(fileAbs);
    } catch (e) { fileAbs = absPath; }
    // FORCE the deep-link's ?previewer= BEFORE opening: previewFile strips the
    // per-file `previewer` URL param (path-change clear + the _writeDeepLink
    // _PERFILE_VIEW_PARAMS scrub) BEFORE _previewerFor reads it, so a shared link
    // like ?previewer=explainer was lost on restore. Record a PATH-SCOPED force
    // (not the ext-wide session default — that would stick the previewer onto
    // every later .json too); _previewerFor honors state._forcePreviewer for
    // exactly this path. previewFile sets state._lastPreviewPath = fUrl, which is
    // the key the force matches on.
    try {
      var _dlPrev = (typeof _urlParam === "function") ? _urlParam("previewer") : null;
      if (_dlPrev) { state._forcePreviewer = { path: fUrl, id: _dlPrev }; }
    } catch (e) {}
    var _doOpen = function () {
      try { previewFile(decodeURIComponent(nm), fUrl); } catch (e) {}
      // WORKSPACE REVEAL on load: previewFile → _syncTreeSelection calls the bare
      // _revealOpenFileInWorkspace with NO retry, but on a cold deep-link the
      // Workspace tree (state._wsFe) + registry aren't built yet, so that reveal
      // returns false and never re-attempts → the workspace stayed collapsed.
      // Drive the RETRYING reveal (_revealInWorkspaceTree waits for _wsFe) for a
      // self-FS url so RRP/MR5006-SP1/… actually expands. Don't switch tabs here
      // (don't yank focus from the content) — only reveal if the Workspace tab is
      // already/later shown; _revealInWorkspaceTree activates it, which is the
      // expected behavior for a deep link that names ?ws=.
      try {
        var _selfFs = /^vfs:\/\/[A-Za-z]:\//i.test(fUrl) || !/^(?:vfs:\/\/)?(?:ssh|gitlab|gerrit|https?):\/\//i.test(fUrl);
        if (_selfFs && typeof _revealInWorkspaceTree === "function") {
          setTimeout(function () { try { _revealInWorkspaceTree(fUrl); } catch (e) {} }, 400);
        }
      } catch (e) {}
    };
    // A REMOTE/ENDPOINT deep-link (ssh/gitlab/gerrit/http) is NOT a local-FS
    // path — it must NOT be matched against local workspaces or auto-registered
    // as one (that POSTed a remote ssh path to /v1/ws/workspace/add|set → 400).
    // Just open it: previewFile ensures the SSH session + reads over the wire.
    try {
      var _isEp = /^(?:vfs:\/\/)?(ssh|gitlab|gerrit|https?):\/\//i.test(fUrl)
                  && !/^vfs:\/\/[A-Za-z]:\//i.test(fUrl);
      if (_isEp) { _doOpen(); return; }
    } catch (e) {}
    // If it's under a remembered workspace that isn't active, switch there first.
    jget("/v1/ws/workspace/list").then(function (r) {
      var j = (r && r.j) || {}, cur = j.current || "", opts = j.options || [];
      var norm = function (p) { return String(p || "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase(); };
      var ap = norm(fileAbs);
      var match = null;
      var _containedByActive = false;
      opts.forEach(function (o) {
        var root = norm(o.path);
        if (!root) return;
        if (ap.indexOf(root + "/") === 0 || ap === root) {
          // The deep-linked path is INSIDE (or is) this registered workspace.
          if (o.current) {
            // Already the active workspace → it contains the path; just OPEN it.
            // Do NOT fall through to auto-register (which created an empty
            // `.pylon-ws` workspace at e.g. …/RRP/ebb and shadowed the real SSH
            // link — the reported "ebb became an empty folder" bug).
            _containedByActive = true;
          } else if (!match || root.length > norm(match.path).length) {
            match = o;   // deepest NON-active containing root → switch to it
          }
        }
      });
      if (_containedByActive && !match) {
        // Inside the ACTIVE workspace already — no switch, no register, just open.
        _doOpen();
        return;
      }
      if (match) {
        jpost("/v1/ws/workspace/set", { path: match.path }).then(function () {
          _afterWorkspaceSwitch(match.path); setTimeout(_doOpen, 200);
        }).catch(_doOpen);
      } else {
        // NO known workspace contains this file. If it sits BESIDE the active
        // workspace (a sibling under the same parent, e.g. …/remote-ws/RRP/… when
        // the active workspace is …/remote-ws/Intent), AUTO-REGISTER that sibling
        // top-level folder as a workspace + switch to it — so the file, its
        // converted twins, and live file-watch all work (the server watcher
        // re-bases to the ACTIVE workspace, so the folder must become one). This
        // is why opening a deep-link outside the active workspace previously
        // showed "nothing created" in the tree. Best-effort; falls back to a
        // bare open if we can't derive/register a sibling workspace.
        var _auto = _autoWorkspaceForOutsidePath(fileAbs, cur, opts);
        if (_auto) {
          status("opening " + (_auto.name || "folder") + " as a workspace…");
          jpost("/v1/ws/workspace/add", { path: _auto.path, name: _auto.name }).then(function () {
            return jpost("/v1/ws/workspace/set", { path: _auto.path });
          }).then(function () {
            // Registry changed → force a fresh registry + tree rebuild so the new
            // workspace root appears, then switch-follow + open + reveal.
            state._wsRegistry = null; state._wsRegistryAt = 0;
            _afterWorkspaceSwitch(_auto.path);
            setTimeout(_doOpen, 250);
          }).catch(_doOpen);
        } else {
          // #36: the file is NOT a sibling of any known workspace (it lives
          // ELSEWHERE on disk). Rather than a bare open that never reveals, mount
          // the file's OWN containing folder as a workspace so its tree, twins,
          // and live file-watch all work. Only for the self-FS local case with a
          // real path we can derive a folder from; otherwise fall back to the
          // plain open (remote/unknown scope — mounting an arbitrary remote path
          // isn't safe to assume).
          var _ownFolder = _ownFolderWorkspace(fileAbs);
          // a drive-less path on a host whose workspaces all have drive letters is not a local folder (a provider
          // address read as a path) - never register it (PROVIDERS_NEXT #11)
          var _allDrive = opts.length && opts.every(function (o) { return /^[A-Za-z]:[\\/]/.test(String((o && o.path) || "")); });
          if (_ownFolder && _allDrive && !/^[A-Za-z]:[\\/]/.test(String(_ownFolder.path))) _ownFolder = null;
          if (_ownFolder && state.selfFs && state.selfFs.enabled) {
            status("opening " + (_ownFolder.name || "folder") + " as a workspace…");
            jpost("/v1/ws/workspace/add", { path: _ownFolder.path, name: _ownFolder.name }).then(function () {
              return jpost("/v1/ws/workspace/set", { path: _ownFolder.path });
            }).then(function () {
              state._wsRegistry = null; state._wsRegistryAt = 0;
              _afterWorkspaceSwitch(_ownFolder.path);
              setTimeout(_doOpen, 250);
            }).catch(_doOpen);
          } else {
            _doOpen();
          }
        }
      }
    }).catch(_doOpen);
  }


  return {openDeepLink: _openDeepLink};
}
