  // Workspace-specific adapters. AppUI owns generic promise caching; this
  // factory owns workspace URLs, reference metadata and transport policy.
  function _createWorkspaceTreeBackends({ state, BASE, listingCache,
    _prefetchTake, _prefetchPending, _nodeArchiveUrl, sshUrl, _vfsWriteOps,
    _ensureSshSession, _wsGitCache, _wsGitProbe, _vfsListFetch = fetch }) {
    function listPage(url, options) {
      var body = JSON.parse(options.body);
      if (body.limit == null) body.limit = 200;
      return _vfsListFetch(url, Object.assign({}, options, {body: JSON.stringify(body)}));
    }
    // NEXT4 #24: tree PAGING for big folders. /v1/vfs/list pages (default 500
    // entries) and reports truncated/has_more + total; a truncated level gets a
    // synthetic "… N more" DIR row whose path is <rel> + _MORE_SEP + <next offset>.
    // Expanding it lists that page (entries keep their REAL <rel>/<name> paths).
    var _MORE_SEP = "\u0000more@";
    // a LINK STUB entry (the server's pylon 'link' marker for <name>.<layer>.pylon) -> its target as a vfs url, or "" (not a
    // stub / a vis or vrs target / an ssh link, which has its own reroute)
    function _linkTargetOf(e) {
      var pl = e && e.pylon;
      if (!pl || (e.pylon_kind || pl.kind) !== "link" || !pl.target || e.refKind === "ssh") return "";
      var LS = window.AppUILinkStub;
      if (!LS) return "";
      var r = LS.route({ layer: ((LS.parseName(pl.stub || "") || {}).layer) || "", target: pl.target, address: pl.target });
      return (r && r.vfsUrl) ? String(r.vfsUrl).replace(/\/+$/, "") : "";
    }
    function _splitMorePath(rel) {
      var i = String(rel || "").indexOf(_MORE_SEP);
      if (i < 0) return { rel: rel, offset: 0 };
      return { rel: rel.slice(0, i).replace(/\/+$/, ""),
               offset: parseInt(rel.slice(i + _MORE_SEP.length), 10) || 0 };
    }
    function _appendMoreRow(out, j, baseRel, offset) {
      var got = ((j && j.entries) || []).length;
      if (!(j && (j.truncated || j.has_more)) || !got) return out;
      var next = (offset || 0) + got;
      var left = (typeof j.total === "number") ? Math.max(0, j.total - next) : null;
      out.entries.push({ name: "… " + (left != null ? left + " more" : "more") + " — load next page",
                         type: "dir", hasChildren: true, icon: "⋯",
                         path: (baseRel ? baseRel + "/" : "") + _MORE_SEP + next,
                         data: { morePager: true, offset: next } });
      return out;
    }
    function remoteScopeBackend(rootAbs, writable) {
      var root = "/" + String(rootAbs || "/").replace(/^\/+|\/+$/g, "");
      // Remote SSH host → endpoint-qualified: vfs://ssh://{host}/{abs}.
      var pfx = "vfs://ssh://" + (state.host || "remote") + (root === "/" ? "/" : root + "/");
      var cacheUser = String(state.user || "");
      // a stub's target is relative to the host the stub lives on (file/vfs entry_link): file:///p or /p on THIS remote
      // workspace is vfs://ssh://<host>/p; an explicit vfs://ssh:// / pylon:// target is used as routed
      function _stubTargetOf(e) {
        var t = _linkTargetOf(e);
        if (!t) return "";
        var m = /^vfs:\/\/(?:file:\/\/)?(\/[^\/].*)$/i.exec(t);
        return m ? "vfs://ssh://" + (state.host || "remote") + m[1] : t;
      }
      // link STUBS in the remote tree (the server's pylon 'link' entries): tree path -> target vfs url; a path AT or UNDER
      // a stub lists / reads its target (longest prefix), as selfWsBackend's ssh-link reroute does
      var _linkTargets = {}, _linkIsStub = {};
      function _linkFor(rel) {
        rel = String(rel || "").replace(/^\/+|\/+$/g, "");
        var best = "";
        for (var mp in _linkTargets) {
          if (Object.prototype.hasOwnProperty.call(_linkTargets, mp) && (rel === mp || rel.indexOf(mp + "/") === 0) && mp.length > best.length) best = mp;
        }
        if (!best) return "";
        return rel === best ? _linkTargets[best] : _linkTargets[best].replace(/\/+$/, "") + "/" + rel.slice(best.length + 1);
      }
      function _absOf(rel) { return _linkFor(rel) || (pfx + String(rel || "").replace(/^\/+/, "")); }
      var be = {
        __id: "vfs:remote:" + root,
        caps: { rename: !!writable, mkdir: !!writable, upload: !!writable, multiUser: true },
        roots: function () { return Promise.resolve([{ name: state.host || "remote", path: "" }]); },
        list: function (rel) {
          rel = String(rel || "").replace(/^\/+|\/+$/g, "");
          // NEXT4 #24: a big remote folder is listed a PAGE at a time (the route
          // pages at REMOTE_WS_LIST_PAGE=500); the "… N more" row's path carries
          // the next offset, and expanding it lists that page with the REAL paths.
          var _pg = _splitMorePath(rel);
          rel = _pg.rel;
          var _off = _pg.offset;
          var _url = _absOf(rel);
          return listingCache.get(cacheUser + "\u0000" + _url + (_off ? "\u0000" + _off : ""), function () {
          function _map(j) {
            return _appendMoreRow({ entries: (j.entries || []).map(function (e) {
              var _isDir = (e.kind === "dir");
              var _isMount = !!(e.link || e.mount);
              var _ePath = rel ? rel + "/" + e.name : e.name;
              var _stubT = _stubTargetOf(e);
              if (_stubT) { _linkTargets[_ePath] = _stubT; _linkIsStub[_ePath] = true; _isDir = true; }
              return _carryListingMarkers(e, { name: e.name, type: _isDir ? "dir" : "file",
                       path: rel ? rel + "/" + e.name : e.name, size: e.size,
                       // Unified mount identity straight from the backend overlay
                       // (_merge_ref_nodes / _MOUNT_BADGES) — one source of truth
                       // for link/mount/badge, so the FE doesn't re-derive it (#11).
                       // A mount shows its normal dir/file icon with the transport
                       // badge as a CORNER OVERLAY (iconBadge) so an ssh/gitlab/…
                       // mount still reads as a browsable FOLDER, not replaced by
                       // the emoji. (Was icon:e.badge, which hid the folder icon.)
                       iconBadge: _isMount ? (e.badge || "🔗") : undefined,
                       iconBadgeClass: _isMount ? ("mount-" + (e.refKind || "ref")) : undefined,
                       data: (_stubT ? { link: true, stub: true, mount: false, refKind: "vfs", origin: "vfs",
                                         target: _stubT, stubFile: (e.pylon && e.pylon.stub) || null }
                              : _isMount ? { link: true, mount: !!e.mount,
                                         badge: e.badge, cached: !!e.cached,
                                         target: e.target, ref: e.ref,
                                         refKind: e.refKind, origin: e.origin } : undefined) }); }) }, j, rel, _off);
          }
          function _fromPf(entries) { return _map({ entries: entries }); }
          function _doFetch() {
            return listPage(BASE + "/v1/vfs/list", { method: "POST", credentials: "same-origin",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(_off ? { url: _url, offset: _off, compact: true } : { url: _url, compact: true }) })
              .then(function (r) { return r.ok ? r.json() : { ok: false }; })
              .then(function (j) {
                if ((!j || !j.ok) && _linkIsStub[rel] && j && /not a directory/i.test(String(j.error || ""))) {
                  // a stub to a FILE: its one child is the file itself (an exact reroute of child -> target)
                  var _fname = String(_url).replace(/\/+$/, "").split("/").pop() || "target";
                  _linkTargets[rel + "/" + _fname] = _url;
                  return { entries: [{ name: _fname, type: "file", path: rel + "/" + _fname }] };
                }
                return (j && j.ok) ? _map(j) : { entries: [], unavailable: true };
              })
              .catch(function () { return { entries: [], unavailable: true }; });

          }
          var _pf = _off ? null : _prefetchTake(_url);
          if (_pf) return Promise.resolve(_fromPf(_pf));
          var _pending = _off ? null : _prefetchPending(_url);
          if (_pending) return _pending.then(function () { var again = _prefetchTake(_url); return again ? _fromPf(again) : _doFetch(); });
          return _doFetch();
          });
        },
        read: function (node) {
          var rel = String(node && typeof node === "object" ? (node.path || "") : (node || "")).replace(/^\/+/, "");
          return fetch(BASE + "/v1/vfs/read", { method: "POST", credentials: "same-origin",
              headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url: _absOf(rel) }) })
            .then(function (r) { return r.ok ? r.json() : {}; })
            .then(function (j) { return { content: (j && j.text) || "", encoding: "text", truncated: !!(j && j.truncated) }; });
        },
        absPath: function (node) { return _nodeArchiveUrl(node) || sshUrl(_absOf(String(node && typeof node === "object" ? (node.path || "") : (node || "")))); },
      };
      if (writable) {
        var _rwo = _vfsWriteOps(_absOf, function () { listingCache.clear(); });
        be.mkdir = _rwo.mkdir; be.write = _rwo.write; be["delete"] = _rwo["delete"]; be.rename = _rwo.rename;
      }
      return be;
    }

    function selfWsBackend(wpAbs, writable) {
      var _root = String(wpAbs || "").replace(/\\/g, "/").replace(/\/+$/, "");
      var _pfx = "vfs://" + _root + "/";
      function _abs(rel) { return _pfx + String(rel || "").replace(/^\/+/, ""); }
      var _listingCache = AppUIAsyncCache.create({ ttlMs: 1500,
        cacheIf: function (value) { return value && !value.unavailable; } });
    try { if (typeof _registerListingCache === "function") _registerListingCache(_listingCache); } catch (e) {}
      // #ssh-link-reroute: a child surfaced by the listing as an ssh REF node
      // (refKind='ssh') is a LINK whose real content lives on another host
      // (target = vfs://ssh://host2/abs). Expanding/opening it (or anything under
      // it) must address host2 — NOT vfs://C:/<ws>/<rel> (which 404s "not a
      // directory", the reported ran_sysdoc bug). We remember each ssh link's
      // relPath→target as listings reveal them, then reroute list/read/absPath
      // for any path AT or UNDER a link (longest-prefix). Mirrors the Endpoint
      // tab's wsSelfBackend._sshMountUrlFor.
      var _sshTargets = {};   // workspace-rel link path -> vfs://ssh://host2/abs
      // #vis-link-tree: a VIS link (refKind='vis', target vis://…) is browsed
      // like the Endpoint tab's VIS group — expanded level by level through the
      // VIS provider (knowledge/vis.expand) and previewed by the VIS previewer
      // (absPath = the vis:// uri) — not read as a file. Every VIS node the tree
      // shows (the link itself and each child) is remembered by its tree path.
      var _visTargets = {};   // workspace-rel tree path -> vis://provider/path
      // link STUBS rerouted through _sshTargets (their target may be a FILE: listing it then shows that one file)
      var _stubTargets = {};
      function _visListRel(rel) {
        var uri = _visTargets[rel];
        if (typeof _visPost !== "function") return Promise.resolve({ entries: [], unavailable: true });
        return _visPost("expand", { uri: uri, depth: 1 }).then(function (r) {
          var j = (r && r.j) || {};
          if (!j.ok) return { entries: [], unavailable: true };
          var used = {};
          var entries = (j.children || []).map(function (c) {
            var cu = c.uri || ((typeof _visUri === "function" && typeof providerOf === "function")
              ? _visUri(providerOf(uri), c.path) : window.AppUIProviderUri.format("vis", window.AppUIProviderUri.providerOf(uri), c.path));
            var hasc = !!(c.has_children || (c.child_count && c.child_count > 0));
            var nm = String(c.title || c.path || "(node)").replace(/\//g, "∕");
            if (used[nm]) nm = nm + " (" + (++used[nm]) + ")"; else used[nm] = 1;
            var path = rel + "/" + nm;
            _visTargets[path] = cu;
            return { name: nm, path: path, type: hasc ? "dir" : "file", hasChildren: hasc,
                     icon: (typeof _visKindIcon === "function") ? _visKindIcon(c.kind, hasc) : (hasc ? "📁" : "📄"),
                     data: { vis: true, visUri: cu, visKind: c.kind || "", hint: c.description || "",
                             title: c.description || c.title } };
          });
          var more = (typeof j.more === "number") ? j.more : 0;
          if (more > 0) {
            entries.push({ name: "… " + more + " more — open " + (j.title || "this node") + " to page through", type: "file",
                           path: rel + "/__more__", icon: "⋯", data: { vis: true, visUri: uri } });
            _visTargets[rel + "/__more__"] = uri;
          }
          return { entries: entries };
        }).catch(function () { return { entries: [], unavailable: true }; });
      }
      function _sshTargetFor(rel) {
        rel = String(rel || "").replace(/^\/+|\/+$/g, "");
        var best = "", bestTgt = "";
        for (var mp in _sshTargets) {
          if (!Object.prototype.hasOwnProperty.call(_sshTargets, mp)) continue;
          if (rel === mp || rel.indexOf(mp + "/") === 0) {
            if (mp.length > best.length) { best = mp; bestTgt = _sshTargets[mp]; }
          }
        }
        if (!best) return "";
        var tail = (rel === best) ? "" : rel.slice(best.length + 1);
        var base = String(bestTgt).replace(/\/+$/, "");
        return tail ? (base + "/" + tail) : base;
      }
      // a write (mkdir/write/delete/rename/drag-move) must drop this backend's short listing cache, else the
      // explorer's refresh right after it re-renders the pre-write listing (a moved group stayed in its old folder)
      var _wwo = (typeof _vfsWriteOps === "function") ? _vfsWriteOps(_abs, function () { try { _listingCache.clear(); } catch (e) {} }) : {};
      return {
        __id: "vfs:selffs:ws:" + _root.toLowerCase(),
        noPersistCache: true,
        caps: { rename: !!writable, mkdir: !!writable, upload: !!writable, multiUser: false },
        roots: function () { return Promise.resolve([{ name: _root.split("/").pop() || _root, path: "" }]); },
        list: function (rel) {
          rel = String(rel || "").replace(/^\/+|\/+$/g, "");
          if (_visTargets[rel]) return _visListRel(rel);       // #vis-link-tree
          var _pg = _splitMorePath(rel);                         // NEXT4 #24 paging
          rel = _pg.rel;
          var _off = _pg.offset;
          // #ssh-link-reroute: if rel is AT or UNDER an ssh link, list host2.
          var _st = _sshTargetFor(rel);
          if (_st) {
            // Ensure a session for host2 first (cold open of an ssh-link folder
            // otherwise 409s "no credential"). The helper is a no-op/true when
            // already staged; non-ssh urls resolve true immediately.
            var _doListSt = function () {
              return listPage(BASE + "/v1/vfs/list", { method: "POST", credentials: "same-origin",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify(_off ? { url: _st, offset: _off, compact: true } : { url: _st, compact: true }) })
                .then(function (r) { return r.ok ? r.json() : { ok: false }; })
                .then(function (j) {
                  if ((!j || !j.ok) && _stubTargets[rel] && j && /not a directory/i.test(String(j.error || ""))) {
                    // a stub to a FILE: its one child is the file itself (an exact reroute of child -> target)
                    var _fname = String(_st).replace(/\/+$/, "").split("/").pop() || "target";
                    var _cp = rel + "/" + _fname;
                    _sshTargets[_cp] = _st;
                    return { entries: [{ name: _fname, type: "file", path: _cp, hasChildren: false }] };
                  }
                  if (!j || !j.ok) return { entries: [], unavailable: true };
                  return _appendMoreRow({ entries: (j.entries || []).map(function (e) {
                    var _so = { name: e.name, type: e.kind === "dir" ? "dir" : "file",
                             path: rel ? rel + "/" + e.name : e.name, size: e.size,
                             hasChildren: (e.kind === "dir") };
                    _carryListingMarkers(e, _so);
                    return _so; }) }, j, rel, _off);
                }).catch(function () { return { entries: [], unavailable: true }; });
            };
            return (typeof _ensureSshSession === "function" ? _ensureSshSession(_st) : Promise.resolve(true))
              .then(_doListSt);
          }
          // EFIT NEXT3 #33: a file opened as a folder (expanded inline) lists INTO it (<file>!/); its children are
          // <path>!/<name>, a nested opened file inside is entered through its own <url>!/ (as the Browse backend does)
          var _openedUrl = null;
          try { _openedUrl = (state._wsOpenedRel || {})[rel] || null; } catch (e) { _openedUrl = null; }
          var _childSep = _openedUrl && !/!\/?$/.test(rel) ? "!/" : "/";
          var _listUrl = _openedUrl || _abs(rel);
          return _listingCache.get(rel + (_off ? "\u0000" + _off : ""), function () { return listPage(BASE + "/v1/vfs/list", { method: "POST", credentials: "same-origin",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(_off ? { url: _listUrl, offset: _off, compact: true } : { url: _listUrl, compact: true }) })
            .then(function (r) { return r.ok ? r.json() : { ok: false }; })
            .then(function (j) {
              if (!j || !j.ok) return { entries: [], unavailable: true };
              return _appendMoreRow({ entries: (j.entries || []).map(function (e) {
                var o = { name: e.name, type: e.kind === "dir" ? "dir" : "file",
                          path: rel ? rel + _childSep + e.name : e.name, size: e.size,
                          cloud: !!e.cloud, cloud_state: e.cloud_state || null, alt_url: e.alt_url || null };
                _carryListingMarkers(e, o);
                // a LINK STUB (<name>.<layer>.pylon) the server shows as a folder-like link (pylon kind 'link'): expanding
                // it must list its TARGET, not <ws>/<rel>/<name> (which does not exist - the tree showed an empty folder).
                // Same reroute as an ssh link; a vis target browses as the VIS subtree.
                try {
                  var _lt = _linkTargetOf(e), _pl = e.pylon;
                  if (_lt || (_pl && (e.pylon_kind || _pl.kind) === "link" && /^vis:\/\//i.test(String(_pl.target || "")) && e.refKind !== "ssh")) {
                    _lt = _lt || String(_pl.target).replace(/\/+$/, "");
                    o.data = Object.assign(o.data || {}, { link: true, stub: true, refKind: /^vis:/i.test(_lt) ? "vis" : "vfs",
                                                           origin: /^vis:/i.test(_lt) ? "vis" : "vfs", target: _pl.target,
                                                           stubFile: _pl.stub || null, title: _pl.title || null });
                    o.iconBadge = "\uD83D\uDD17";
                    if (/^vis:\/\//i.test(_lt)) {
                      _visTargets[o.path] = _lt;
                      o.type = "dir"; o.hasChildren = true; o.data.vis = true; o.data.visUri = _lt;
                    } else {
                      _sshTargets[o.path] = _lt;
                      _stubTargets[o.path] = true;
                      o.type = "dir"; o.hasChildren = true;
                    }
                  }
                } catch (exLk) {}
                // a file an app opens (not an archive: those keep the client-side zip tree) expands inline
                try {
                  var _isArch = (typeof _isArchiveName === "function") && _isArchiveName(e.name);
                  var _ow = o.open_with;
                  if ((_ow && _ow.length && o.type === "file" && !_isArch) || o.opened_url) {
                    state._wsOpenedRel = state._wsOpenedRel || {};
                    state._wsOpenedRel[o.path] = o.opened_url || _ow[0].url;
                    o.hasChildren = true;
                    o.data = o.data || {};
                    o.data.open_with = _ow || null;
                    o.data.opened = true;
                  }
                } catch (exOw) {}
                // Surface the backend's workspace/git markers so the tree can
                // badge them (a REAL local folder is flagged by the listing).
                if (e.is_workspace) { o.data = Object.assign(o.data || {}, { isWorkspace: true }); if (!o.icon) o.icon = "🗂"; }
                if (e.is_git) { o.data = Object.assign(o.data || {}, { isGit: true }); o.icon = "🌿"; }
                if (e.link || e.mount || e.ref) {
                  o.link = true; if (e.badge && !o.icon) o.icon = e.badge;
                  // Carry ref fields BOTH top-level AND in data: the shared
                  // explorer core (_refData) reads `entry.refKind`/`entry.target`
                  // at the TOP LEVEL first (entry.data is a fallback) — if they
                  // live only in o.data they were dropped, so the node reached
                  // the context menu with link:true but NO refKind/target → it
                  // rendered as a plain local folder (no git / no link actions).
                  o.ref = true; o.mount = !!e.mount; o.refKind = e.refKind; o.origin = e.origin; o.target = e.target;
                  o.data = Object.assign(o.data || {}, { link: true, mount: !!e.mount, refKind: e.refKind, origin: e.origin, target: e.target });
                  // Remember an SSH link's target so expanding it (or a child)
                  // reroutes to host2 instead of a (nonexistent) local path.
                  if (e.refKind === "ssh" && e.target) {
                    _sshTargets[o.path] = String(e.target).replace(/\/+$/, "");
                    if (e.kind === "dir") o.hasChildren = true;
                  }
                  // #vis-link-tree: a VIS link expands as its VIS subtree
                  if (/^vis:\/\//i.test(String(e.target || ""))) {
                    _visTargets[o.path] = String(e.target).replace(/\/+$/, "");
                    o.type = "dir"; o.hasChildren = true;
                    o.data.vis = true; o.data.visUri = _visTargets[o.path];
                  }
                  // Carry the git target for an ssh/path dir link so the context
                  // menu's "🌿 Git branch…" item can run against it. Also lazily
                  // probe whether the target is a git repo and badge the row 🌿.
                  if ((e.refKind === "ssh" || e.refKind === "path") && e.kind === "dir" && e.target) {
                    o.gitTarget = e.target; o.data.gitTarget = e.target;
                    if (_wsGitCache[e.target] === true) { o.isGit = true; o.data.isGit = true; o.icon = "🌿"; }
                    else if (_wsGitCache[e.target] === undefined && typeof _wsGitProbe === "function") { _wsGitProbe(e.target); }
                  }
                }
                return o; }) }, j, rel, _off);
            }).catch(function () { return { entries: [], unavailable: true }; });
          });
        },
        read: function (node) {
          var rel = String(node && typeof node === "object" ? (node.path || "") : (node || "")).replace(/^\/+/, "");
          if (_visTargets[rel] && typeof _visPost === "function") {        // #vis-link-tree
            var _vu = _visTargets[rel];
            return _visPost("open", { uri: _vu, render: true }).then(function (r) {
              var j = (r && r.j) || {};
              var body = j.rendered || ((j.title ? j.title + "\n" : "") + (j.description ? j.description + "\n\n" : "") + (j.content || ""));
              return { content: (body || "") + "\n\n— " + _vu, encoding: "text", meta: { visUri: _vu, kind: j.kind, title: j.title } };
            });
          }
          var _st = _sshTargetFor(rel);
          var _u = _st || _abs(rel);
          return fetch(BASE + "/v1/vfs/read", { method: "POST", credentials: "same-origin",
              headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url: _u }) })
            .then(function (r) { return r.ok ? r.json() : {}; })
            .then(function (j) { return { content: (j && j.text) || "", encoding: "text", truncated: !!(j && j.truncated) }; });
        },
        absPath: function (node) {
          var _rel = String(node && typeof node === "object" ? (node.path || "") : (node || "")).replace(/^\/+/, "");
          if (_visTargets[_rel]) return _visTargets[_rel];        // #vis-link-tree → VIS previewer
          var _st = _sshTargetFor(_rel);
          if (_st) return _st;
          return _nodeArchiveUrl(node) || sshUrl(_abs(_rel));
        },
        mkdir: _wwo.mkdir, write: _wwo.write, "delete": _wwo["delete"], rename: _wwo.rename,
      };
    }
    return { remoteScopeBackend, selfWsBackend };
  }
