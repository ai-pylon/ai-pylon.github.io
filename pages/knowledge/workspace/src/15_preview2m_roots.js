  // Endpoint root policy is separate from explorer construction.
  function _createBrowseRootBuilder({ state, _wsAbs, _epVfsBackend, _localDriveBackend, loadProfiles, _accounts, _glHostOf, window, localStorage, getLinks, getMounts, getSurfaces, getVisProviders, _visBackend, _visGroupBackend, getProviders, getTransports, getAliases }) {
    // Assemble the endpoint roots. `local` ALWAYS first (the self-FS drive root).
    // #5: MEMOIZE the per-endpoint backends across rebuilds (keyed by a stable
    // id) so a reconnect / account-change / poll re-render doesn't discard each
    // backend's in-memory list cache (_rec/_lrec) and re-list every expanded
    // endpoint from cold. The codeserver (gitlab/gerrit) backends capture their
    // per-host link set at construction, so their memo key includes a signature
    // of that set — a link add/remove rebuilds just the affected server backend.
    // Mirrors the Workspace tab's _repoBeByPath memo (#11-adjacent).
    if (!state._epBeCache) state._epBeCache = {};
    function _memoBe(key, make) {
      var c = state._epBeCache[key];
      if (c) return c;
      // Bound the memo so stale keys (old connect-state / links-signature
      // variants) can't accumulate across a long session. Drop arbitrary old
      // entries when over the cap — a dropped backend just rebuilds cold once.
      try {
        var _ks = Object.keys(state._epBeCache);
        if (_ks.length > 60) { for (var _i = 0; _i < 20; _i++) delete state._epBeCache[_ks[_i]]; }
      } catch (e) {}
      c = make(); state._epBeCache[key] = c; return c;
    }
    function _linksSig(links) {
      try { return (links || []).map(function (l) { return (l.url || "") + "@" + (l.ref || ""); }).sort().join("|"); }
      catch (e) { return String((links || []).length); }
    }
    // Which ROOT should be expanded on build? Only the LAST-USED one (persisted
    // by routePrefix); every other root starts COLLAPSED. A deep-link open sets
    // it to the owning root first (below), so the deep-linked root is the one
    // that opens — not local. Falls back to local ('wsfolder') when nothing was
    // used yet. (The user's ask: "expand only the one specific root lastly used,
    // keep the others collapsed".)
    var _lastRootPfx = "wsfolder";
    try { _lastRootPfx = localStorage.getItem("remote-ws.lastRoot") || "wsfolder"; } catch (e) {}
    // A deep-link (?vfs=) overrides the persisted last-root: the root that OWNS
    // the deep-linked url is the one to expand on this load.
    try {
      var _qp = new URLSearchParams(window.location.search);
      var _dlu = _qp.get("vfs") || _qp.get("path") || "";   // #10: ?path= alias
      if (_dlu) {
        var _dm2 = /^(?:vfs:\/\/)?(ssh|gitlab|gerrit|https?):\/\/([^/]+)/i.exec(_dlu);
        if (_dm2 && !/^vfs:\/\/[A-Za-z]:\//i.test(_dlu)) {
          // endpoint deep-link → resolved to its root prefix below once roots
          // exist; stash the host so we can match it.
          _lastRootPfx = "__dl_ep:" + (_dm2[2] || "").toLowerCase();
        } else if (/^(?:vfs:\/\/)?[A-Za-z]:\//i.test(_dlu.replace(/^vfs:\/\//i, ""))) {
          _lastRootPfx = "wsfolder";   // a self-FS drive deep-link → local root
        }
      }
    } catch (e) {}
    function _rootExpanded(routePrefix, epHost) {
      // Resolve a pending endpoint deep-link marker to the matching host root.
      if (_lastRootPfx && _lastRootPfx.indexOf("__dl_ep:") === 0) {
        var _h = _lastRootPfx.slice(8);
        var _rh = String(epHost || "").toLowerCase().replace(/^https?:\/\//, "");
        return !!(_rh && (_rh === _h || _h.indexOf(_rh) === 0 || _rh.indexOf(_h) === 0));
      }
      return routePrefix === _lastRootPfx;
    }
    function _buildBrowseRoots() {
      var roots = [];
      // LOCAL = the self-FS DRIVE ROOT (C:/ …), so you browse the whole machine
      // and can mark any folder a workspace. Derive the drive from the self-FS
      // workspace abs (C:/Users/…/workspace → C:); fall back to "C:".
      var _drive = "C:";
      try { var _dm = /^([A-Za-z]:)\//.exec(_wsAbs || ""); if (_dm) _drive = _dm[1]; } catch (e) {}
      roots.push({ name: "local (" + _drive + "/)", title: "This machine's filesystem (" + _drive + "/)",
                   path: "", icon: "💻", writable: true,
                   backend: _memoBe("localdrive:" + _drive.toLowerCase(), function () { return _localDriveBackend(_drive); }),
                   routePrefix: "wsfolder", expanded: _rootExpanded("wsfolder"),
                   data: { endpoint: "local" } });
      // LEGACY endpoint collections (ssh hosts, gitlab/gerrit workspace LINKS).
      // These are NOT file/vfs mounts — ssh hosts come from connect-state/
      // profiles/accounts, and gitlab/gerrit come from the workspace's pinned
      // LINKS (/v1/ws/*/links, backed by _epCodeServerBackend). We no longer push
      // them as their OWN top-level roots; instead we COLLECT them here and fold
      // them INTO the unified VFS group's matching plugin category (ssh/gitlab/
      // gerrit) below — so every reach of a given kind lives in one place. Each
      // keeps its OWN backend (the child node carries data.backendRef), so
      // browsing/opening behaves exactly as before.
      var _legacyByKind = { ssh: [], gitlab: [], gerrit: [] };
      try {
        var _seen = {}, _ssh = [];
        function _addSsh(h, tag, usr) { h = String(h || "").trim(); if (!h || _seen[h.toLowerCase()]) return; _seen[h.toLowerCase()] = 1; _ssh.push({ host: h, tag: tag, user: usr || "" }); }
        if (state.host) _addSsh(state.host, "connected", state.user);
        (typeof loadProfiles === "function" ? loadProfiles() : []).forEach(function (p) { if (p && p.host) _addSsh(p.host, "profile", p.user); });
        (_accounts.list ? (_accounts.list("ssh") || []) : []).forEach(function (a) { _addSsh(a.host || (a.endpoint || "").replace(/^ssh:\/\//i, ""), "account", a.user); });
        // ALSO list the hosts KNOWN TO platform/auth_ssh (its saved-host
        // registry, host_list) so the VFS.Transport > ssh category shows every
        // configured endpoint — not just the local connect profiles/accounts.
        // Read from the sync cache seeded by _authSshHosts.refresh() in the
        // parallel load; empty on first build until the fetch lands (then a
        // rebuild shows them). Tag with the alias so the title is informative.
        try {
          var _ash = (state._authSshHosts && state._authSshHosts.list) ? state._authSshHosts.list() : [];
          _ash.forEach(function (h) { _addSsh(h.host || h.alias, "connection:" + (h.alias || h.host || ""), h.user); });
        } catch (e) {}
        _ssh.forEach(function (s, i) {
          var _connected = !!(state.vfs && state.host && String(state.host).toLowerCase() === s.host.toLowerCase());
          var _bk = "ssh:" + s.host.toLowerCase() + ":" + (_connected ? "1" : "0") + ":" + (s.user || "");
          _legacyByKind.ssh.push({
            name: s.host + (_connected ? "" : " ○"),
            title: "SSH host " + s.host + (s.tag ? " (" + s.tag + ")" : "") + (_connected ? " — connected" : " — expand to auto-connect (id_rsa/config key)"),
            backend: _memoBe(_bk, (function (idx, host, usr, conn) { return function () { return _epVfsBackend("ssh-" + idx, "vfs://ssh://" + host, conn, host, usr); }; })(i, s.host, s.user, _connected)),
            routePrefix: "epssh" + i, data: { endpoint: "ssh", epHost: s.host, connected: _connected } });
        });
      } catch (e) {}
      try {
        // GitLab/Gerrit hosts: browse AVAILABLE projects (the groups/projects the
        // user can access via the API), NOT just explicitly-pinned links. Both
        // the tree expansion AND the folder preview now go through the ad-hoc VFS
        // https path (vfs://https://<host> → the gitlab/gerrit transport's
        // list_host), so they agree. We still derive the HOST set from the
        // pinned links (that's how we know which hosts to show) but list via VFS.
        var _glHosts = {};
        (getLinks() || []).forEach(function (lk) { if (lk.kind !== "gitlab") return; var h = _glHostOf(lk.url); if (h) _glHosts[h] = 1; });
        Object.keys(_glHosts).sort().forEach(function (h, i) {
          var _hostName = String(h).replace(/^https?:\/\//, "");
          _legacyByKind.gitlab.push({
            name: _hostName, title: "GitLab server: " + h + " (available projects)",
            backend: _memoBe("glvfs:" + _hostName,
              (function (idx, host) { return function () { return _epVfsBackend("gl-" + idx, "vfs://https://" + host, true); }; })(i, _hostName)),
            routePrefix: "epgl" + i, data: { endpoint: "gitlab", epHost: _hostName } });
        });
        var _geHosts = {};
        (getLinks() || []).forEach(function (lk) { if (lk.kind !== "gerrit") return; var h = _glHostOf(lk.url); if (h) _geHosts[h] = 1; });
        Object.keys(_geHosts).sort().forEach(function (h, i) {
          var _hostName2 = String(h).replace(/^https?:\/\//, "");
          _legacyByKind.gerrit.push({
            name: _hostName2, title: "Gerrit host: " + h + " (available projects)",
            backend: _memoBe("gevfs:" + _hostName2,
              (function (idx, host) { return function () { return _epVfsBackend("ge-" + idx, "vfs://https://" + host, true); }; })(i, _hostName2)),
            routePrefix: "epge" + i, data: { endpoint: "gerrit", epHost: _hostName2 } });
        });
      } catch (e) {}
      // Remote-ws instances (cross-pod) — kept as their own roots (not a vfs
      // transport kind, so they don't belong under a plugin category).
      try {
        (state.instances || []).forEach(function (ep, i) {
          var _h = String(ep || "").replace(/^https?:\/\//, "").split("/")[0];
          roots.push({ name: _h, title: "remote-ws instance: " + ep, path: "", icon: "🛰",
                       writable: false, expanded: _rootExpanded("epinst" + i, _h),
                       backend: _memoBe("inst:" + String(ep), (function (idx, endp) { return function () { return _epVfsBackend("inst-" + idx, "vfs://" + String(endp).replace(/\/+$/, ""), true); }; })(i, ep)),
                       routePrefix: "epinst" + i, data: { endpoint: "inst", epEndpoint: ep } });
        });
      } catch (e) {}
      // TRANSPORTS (grouped) — every registered reach backend (ssh/gitlab/github/
      // ftp/s3/confluence/httpindex/webdav/mediawiki/gerrit/sharepoint/teams) is
      // a CATEGORY node; the mounts (file/vfs.mounts aliases) of that kind are
      // its children, plus an "＋ add endpoint…" leaf. A transport whose KIND has
      // a dedicated provider app (gdrive, onedrive — shown under Providers) is
      // NOT listed as a transport category (rule: transport categories =
      // registered transports − provider-app kinds). This replaces the old flat
      // mount roots: a mount is now "an endpoint under its transport".
      // Design per the AppUIFileExplorer backend contract: ONE synthetic backend
      // (__id vfs:ep:transports) whose list("") → category nodes (virtual, routed
      // back to itself) and list("<kind>") → that kind's endpoint aliases (each
      // carrying its OWN real data.backendRef on vfs://mnt://<name>) + the add
      // leaf. The add leaf is intercepted in onSelect by its sentinel path.
      try {
        var _transports = (typeof getTransports === "function" ? getTransports() : null) || [];
        var _allMounts = (getMounts() || []).filter(function (m) { return m && m.mount; });
        var _MK_ICON = { confluence: "🗎", onedrive: "☁", sharepoint: "☁", teams: "☁",
                         gdrive: "📁", gitlab: "🦊", gerrit: "⎇", ssh: "🖥",
                         ftp: "📡", httpindex: "🌐", webdav: "📄", mediawiki: "📖",
                         github: "🐙", s3: "🪣", path: "🔗" };
        function _tIcon(k) { return _MK_ICON[k] || "🔗"; }
        // kinds that have a dedicated provider app → excluded from transports
        var _provKinds = {};
        ((typeof getProviders === "function" ? getProviders() : null) || [])
          .forEach(function (p) { if (p && p.name) _provKinds[p.name] = 1; });
        // the category list: every registered transport kind (minus provider-app
        // kinds), UNION any kind that already has a mount (so a mount of an
        // unlisted kind still shows). Keep a stable order.
        var _kindSet = {};
        _transports.forEach(function (t) { if (t && t.transport && !_provKinds[t.transport]) _kindSet[t.transport] = t; });
        // The `vfs.transports` catalog op was removed (TODO #3), so `_transports`
        // is now always empty — seed the category list with the KNOWN transport
        // kinds so the VFS.Transport group ALWAYS shows (with each kind's
        // "＋ add endpoint" leaf), even with no mounts / no connected ssh host /
        // no gitlab-gerrit links. Provider-app kinds (gdrive/onedrive/sharepoint/
        // teams) are EXCLUDED — they live under the Providers group. Each still
        // carries its example/hint/credential for the add-endpoint dialog.
        var _KNOWN_TRANSPORTS = {
          ssh:       { example: "ssh://host/home/you", hint: "A remote host over SSH/SFTP.", credential: "" },
          gitlab:    { example: "https://gitlab.example.com/group/repo", hint: "A GitLab repo/group/host.", credential: "gitlab" },
          gerrit:    { example: "https://gerrit.example.com/project", hint: "A Gerrit project.", credential: "gerrit" },
          github:    { example: "https://github.com/owner/repo", hint: "A GitHub repo.", credential: "github" },
          ftp:       { example: "ftp://ftp.example.com/pub", hint: "An FTP(S) host or sub-dir.", credential: "" },
          httpindex: { example: "httpidx://https://ftp.gnu.org/gnu/bash/", hint: "An HTTP directory index (autoindex).", credential: "" },
          webdav:    { example: "webdav://https://host/remote.php/dav/files/user/", hint: "A WebDAV/Nextcloud/ownCloud collection.", credential: "" },
          mediawiki: { example: "mediawiki://wiki.example.com/<title-prefix>", hint: "A MediaWiki page tree.", credential: "wiki" },
          s3:        { example: "s3://bucket/prefix", hint: "An S3 / S3-compatible bucket.", credential: "aws" },
          confluence:{ example: "https://intranet.example.com/pages/viewpage.action?spaceKey=KEY&title=Page", hint: "A Confluence space/page.", credential: "confluence" }
        };
        Object.keys(_KNOWN_TRANSPORTS).forEach(function (k) {
          if (!_provKinds[k] && !_kindSet[k]) _kindSet[k] = Object.assign({ transport: k }, _KNOWN_TRANSPORTS[k]);
        });
        _allMounts.forEach(function (m) { if (m.kind && !_provKinds[m.kind] && !_kindSet[m.kind]) _kindSet[m.kind] = { transport: m.kind }; });
        // fold the LEGACY collections in: a kind with ssh hosts / gitlab-or-
        // gerrit links must appear as a category even with no mount of that kind.
        Object.keys(_legacyByKind).forEach(function (k) {
          if (_legacyByKind[k] && _legacyByKind[k].length && !_provKinds[k] && !_kindSet[k]) _kindSet[k] = { transport: k };
        });
        // ALIASES by kind (the user ask): an alias of a TRANSPORT kind (gitlab /
        // gerrit / ssh / github / ftp / …) ALSO appears UNDER its transport
        // category, grouped by its target host — so a gitlab alias shows at
        // VFS.Transport → gitlab → <host> → …, not only in the flat Alias group.
        // A provider-app kind (gdrive/onedrive) stays out of transports. Keyed by
        // kind → [{name, url, label, host}].
        var _aliases = (typeof getAliases === "function" ? getAliases() : null) || [];
        var _aliasByKind = {};
        _aliases.forEach(function (a) {
          var k = String(a.kind || "").toLowerCase();
          if (!k || _provKinds[k]) return;
          var host = "";
          try { host = String(a.url || "").replace(/^vfs:\/\//i, "").replace(/^[a-z]+:\/\//i, "").split("/")[0]; } catch (e) {}
          (_aliasByKind[k] || (_aliasByKind[k] = [])).push({ name: a.name, url: a.url, label: a.label, host: host });
          if (!_kindSet[k]) _kindSet[k] = { transport: k };
        });
        function _aliasFor(k) { return _aliasByKind[k] || []; }
        var _kinds = Object.keys(_kindSet).sort();
        var _mountsByKind = {};
        _allMounts.forEach(function (m) { (_mountsByKind[m.kind] || (_mountsByKind[m.kind] = [])).push(m); });
        function _legacyFor(k) { return _legacyByKind[k] || []; }
        // #13: a signature of the MOUNTS + LEGACY endpoints the transports
        // backend closes over, so its _memoBe key changes when a mount/link is
        // added/removed — otherwise the memoized backend would keep serving the
        // stale set across rebuilds. Covers every kind's mount names + legacy
        // endpoint hosts.
        function _transportsSig() {
          try {
            var parts = [];
            Object.keys(_mountsByKind).sort().forEach(function (k) {
              parts.push(k + "=" + (_mountsByKind[k] || []).map(function (m) { return m.mount + (m.read_only ? "r" : "w"); }).sort().join(","));
            });
            Object.keys(_legacyByKind).sort().forEach(function (k) {
              parts.push("L" + k + "=" + (_legacyByKind[k] || []).map(function (e) { return (e.data && e.data.epHost) || e.name; }).sort().join(","));
            });
            Object.keys(_aliasByKind).sort().forEach(function (k) {
              parts.push("A" + k + "=" + (_aliasByKind[k] || []).map(function (a) { return a.name; }).sort().join(","));
            });
            return parts.join("|");
          } catch (e) { return String(_allMounts.length); }
        }

        // the ONE synthetic Transports backend (categories + endpoints + add-leaf)
        // Endpoint registry: "<kind>/<endpoint>" → the REAL backend (legacy ssh/
        // code-server, or a mount's _epVfsBackend), built lazily + memoized. The
        // category list routes a deep path through this (NOT a per-child
        // backendRef, which _buildEpChildNode clobbers).
        var _epCache = {};
        function _epRegistry(k, name) {
          var key = k + "/" + name;
          if (_epCache[key]) return _epCache[key];
          var be = null;
          var leg = _legacyFor(k).filter(function (ep) { return (ep.data && ep.data.epHost || ep.name) === name; })[0];
          if (leg) {
            be = leg.backend;   // ssh / gitlab / gerrit _epVfsBackend, rooted at ""
          } else {
            // an ALIAS endpoint → a backend rooted at the alias's TARGET url. This
            // is how a gitlab/gerrit/ssh alias browses under its transport
            // category (gitlab → <host> → projects/repo tree).
            var al = _aliasFor(k).filter(function (a) { return a.name === name; })[0];
            if (al && al.url) {
              var _u = String(al.url).replace(/^vfs:\/\//i, "").replace(/\/+$/, "");
              be = _memoBe("alias:" + k + ":" + name,
                (function (pfx) { return function () { return _epVfsBackend("alias-" + pfx, "vfs://" + pfx, true); }; })(_u))();
            }
          }
          if (!be) {
            var m = (_mountsByKind[k] || []).filter(function (x) { return x.mount === name; })[0];
            if (m) be = _memoBe("mnt:" + m.mount + ":" + k,
              (function (pfx) { return function () { return _epVfsBackend("mnt-" + pfx, pfx, true); }; })("vfs://mnt://" + m.mount))();
          }
          if (be) _epCache[key] = be;
          return be;
        }
        var _transBackend = {
          __id: "vfs:ep:transports", noPersistCache: true,
          caps: { rename: false, mkdir: false, upload: false },
          roots: function () { return Promise.resolve([{ name: "Transports", path: "" }]); },
          list: function (rel) {
            rel = String(rel && typeof rel === "object" ? (rel.path || "") : (rel || ""))
              .replace(/^__root\d+(?:\/|$)/, "").replace(/^\/+|\/+$/g, "");
            if (!rel) {
              // ROOT → one category per transport kind.
              return Promise.resolve({ entries: _kinds.map(function (k) {
                var cat = _kindSet[k] || {};
                return { name: k, type: "dir", path: k, hasChildren: true,
                         icon: _tIcon(k),
                         data: { endpoint: "transport_cat", transportKind: k,
                                 transportHint: cat.hint || "", transportExample: cat.example || "",
                                 transportCred: cat.credential || "",
                                 backendRef: _transBackend, virtual: true } };
              }) });
            }
            // a CATEGORY or DEEPER. `_transBackend` handles ALL depths by PATH
            // (not via a per-child backendRef — the shared _buildEpChildNode
            // CLOBBERS a child's backendRef with the parent's, so we must route
            // by path here, same as the Providers group). Build an endpoint
            // registry "<kind>/<endpoint>" → real backend once, lazily.
            var _seg = rel.split("/");
            var k = _seg[0];
            var cat = _kindSet[k] || {};
            // DEEP path "<kind>/<endpoint>[/sub]" → delegate to that endpoint's
            // real backend with the "<kind>/<endpoint>" prefix stripped.
            if (_seg.length >= 2 && _seg[1] !== "__add_endpoint__") {
              var _epName = _seg[1];
              var _epBase = k + "/" + _epName;
              var _real = _epRegistry(k, _epName);
              if (!_real) return Promise.resolve({ entries: [] });
              var _sub = (rel === _epBase) ? "" : rel.slice(_epBase.length + 1);
              return Promise.resolve(_real.list(_sub)).then(function (v) {
                // re-qualify child paths back under "<kind>/<endpoint>/" so the
                // next expand round-trips to the right endpoint; carry data.
                var ents = (v && v.entries) || [];
                return { entries: ents.map(function (e) {
                  var _cp = _epBase + "/" + (e.path != null ? String(e.path).replace(/^__root\d+\//, "") : e.name);
                  return Object.assign({}, e, { path: _cp, virtual: (e.type === "dir" || e.hasChildren) ? true : e.virtual,
                                                data: Object.assign({}, e.data, { backendRef: _transBackend, virtual: (e.type === "dir" || e.hasChildren) }) });
                }) };
              }).catch(function () { return { entries: [] }; });
            }
            // CATEGORY level → legacy endpoints + ALIASES + mount aliases + add-leaf.
            var out = _legacyFor(k).map(function (ep) {
              var _epName = ep.data && ep.data.epHost || ep.name;
              return { name: ep.name, type: "dir", path: k + "/" + _epName,
                       hasChildren: true, icon: _tIcon(k), writable: false,
                       data: Object.assign({}, ep.data, { virtual: true, backendRef: _transBackend, legacyEndpoint: true }) };
            });
            // ALIASES of this kind → one endpoint each, routed by "<kind>/<name>"
            // through _epRegistry (which builds a backend at the alias target
            // url). Skip an alias whose host duplicates a legacy endpoint already
            // listed (same dedup rule as mounts) so a host isn't shown twice.
            _aliasFor(k).forEach(function (a) {
              if (k === "gitlab" || k === "gerrit") {
                var _ah = String(a.host || "").toLowerCase();
                var _dup = _legacyFor(k).some(function (ep) {
                  var _eh = String((ep.data && ep.data.epHost) || ep.name || "").replace(/^https?:\/\//, "").split("/")[0].toLowerCase();
                  return _eh && _ah && _eh === _ah;
                });
                if (_dup) return;
              }
              out.push({ name: (a.label || a.name), type: "dir", path: k + "/" + a.name,
                         hasChildren: true, icon: _tIcon(k), writable: false,
                         iconBadge: "🔗",
                         data: { endpoint: "alias", aliasName: a.name, aliasKind: k,
                                 title: "alias " + a.name + " → " + (a.host || a.url),
                                 virtual: true, backendRef: _transBackend } });
            });
            (_mountsByKind[k] || []).forEach(function (m) {
              // Skip a gitlab/gerrit MOUNT only when its HOST duplicates a legacy
              // link endpoint already listed above (the "gitlab shown multiple
              // times" dup). #7: match on the actual host, not merely "any link
              // of this kind exists" — so a mount targeting a host NO link covers
              // still shows. The legacy endpoint browses that host's available
              // projects, so a same-host mount alias is the redundant one.
              if (k === "gitlab" || k === "gerrit") {
                var _mh = "";
                try { _mh = String(m.origin || m.source || "").replace(/^https?:\/\//, "").split("/")[0].toLowerCase(); } catch (e) {}
                var _covered = _legacyFor(k).some(function (ep) {
                  var _eh = String((ep.data && ep.data.epHost) || ep.name || "").replace(/^https?:\/\//, "").split("/")[0].toLowerCase();
                  return _eh && _mh && _eh === _mh;
                });
                if (_covered) return;
              }
              out.push({ name: m.mount, type: "dir", path: k + "/" + m.mount, hasChildren: true,
                       icon: _tIcon(k), writable: !m.read_only,
                       data: { endpoint: "mount", mountKind: k, virtual: true, backendRef: _transBackend } });
            });
            out.push({ name: "＋ add " + k + " endpoint…", type: "file",
                       path: k + "/__add_endpoint__", icon: "➕",
                       data: { addTransport: k, transportExample: cat.example || "",
                               transportHint: cat.hint || "", transportCred: cat.credential || "" } });
            return Promise.resolve({ entries: out });
          },
          read: function () { return Promise.resolve({ content: "", encoding: "text" }); },
          absPath: function (node) {
            // Map a "<kind>/<endpoint>[/sub]" node path → a listable url so the
            // folder-preview (onFolderSelect → _openFolderTable → /v1/vfs/list-tree)
            // works for a mount/legacy endpoint. A bare category ("gitlab") has no
            // single folder url → return "" (the caller skips it).
            var p = String(node && typeof node === "object" ? (node.path || "") : (node || ""))
              .replace(/^__root\d+(?:\/|$)/, "").replace(/^\/+|\/+$/g, "");
            var seg = p.split("/");
            if (seg.length < 2 || seg[1] === "__add_endpoint__") return "";   // category / add-leaf
            var k = seg[0], name = seg[1], sub = seg.slice(2).join("/");
            var real = _epRegistry(k, name);
            if (real && real.absPath) {
              // legacy ssh/code-server backend: delegate (it roots at "").
              var u = real.absPath(sub);
              if (u) return u;
            }
            // a mount endpoint → vfs://mnt://<name>[/sub]
            return "vfs://mnt://" + name + (sub ? "/" + sub : "");
          }
        };
        if (_kinds.length) {
          // expose the VFS group backend so a deep-link (56_source_restore) can
          // build a listVia for a gitlab/gerrit host folder table without the
          // builder scope.
          try { state._vfsGroupBackend = _transBackend; } catch (e) {}
          roots.push({ name: "VFS.Transport", title: "VFS transports — reach backends (ssh/gitlab/ftp/…); expand a kind to add an endpoint",
                       path: "", icon: "🗄", writable: false,
                       expanded: _rootExpanded("eptransports"),
                       backend: _memoBe("transports:" + _kinds.join(",") + ":" + _transportsSig(), function () { return _transBackend; }),
                       routePrefix: "eptransports",
                       data: { endpoint: "transport_cat", transportRoot: true } });
        }
      } catch (e) {}
      // VIS PROVIDERS (#42): each knowledge/vis provider (the tool catalog, the
      // corporate MOM, 3GPP messages, a registered PylonDB, …) is a browsable
      // ROOT of hierarchical INFORMATION — nodes carry descriptions and a leaf
      // previews as its content (vis.get_content). Read-only; backed by the
      // vis.* ops via _visBackend. Listed alongside the file endpoints so the
      // workspace sidebar + the user browse data and files through one tree.
      // ALL VIS providers under ONE "VIS" group root (tidier than N siblings):
      // the group's first level IS the providers; descending routes into each
      // provider's tree. Backed by _visGroupBackend.
      try {
        var _visProvs = (typeof getVisProviders === "function" ? getVisProviders() : null) || [];
        if (_visProvs.length && typeof _visGroupBackend === "function") {
          roots.push({
            name: "VIS",
            title: "VIS · hierarchical-information providers (" +
                   _visProvs.map(function (p) { return p && (p.label || p.name); }).filter(Boolean).join(", ") + ")",
            path: "", icon: "🧭", writable: false,
            expanded: _rootExpanded("epvisgrp"),
            backend: _memoBe("vis:__group__:" +
              _visProvs.map(function (p) { return p && p.name; }).filter(Boolean).sort().join(","),
              (function (provs) {
              return function () { return _visGroupBackend(provs); };
            })(_visProvs)),
            routePrefix: "epvisgrp",
            data: { endpoint: "vis", visGroup: true }
          });
        }
      } catch (e) {}
      // APP:// VFS PROVIDERS (VFS_PROVIDERS #4): every app that declares a
      // manifest `vfs_provider` block exposes a browsable filesystem at
      // vfs://app://<name>/…. ALL providers under ONE "Providers" group root
      // (mirrors the VFS + VIS groups): the group's first level IS the providers;
      // descending routes into each provider's own vfs://app://<name> backend. A
      // provider whose app ALSO declares a tree_root surface (vendor/cpi → "CPI
      // Store") is skipped here so it isn't listed twice.
      try {
        var _provs = (typeof getProviders === "function" ? getProviders() : null) || [];
        var _surfApps = {};
        try {
          var _sr = (getSurfaces() && getSurfaces().by_kind && getSurfaces().by_kind.tree_root) || [];
          _sr.forEach(function (s) { if (s && s.app_id) _surfApps[s.app_id] = 1; });
        } catch (e) {}
        var _provList = _provs.filter(function (p) {
          return p && p.name && !(p.app_id && _surfApps[p.app_id]);
        });
        if (_provList.length) {
          // vfs list/read for an absolute vfs:// url via the workspace's own
          // /v1/vfs proxy route (BASE-prefixed through jpost). Shaped to the
          // explorer entry form (child path = the entry's full vfs:// url).
          function _vfsListUrl(url) {
            return jpost("/v1/vfs/list", { url: url }).then(function (r) {
              var d = (r && r.j) || {};
              if (!d.ok) return { entries: [] };
              return { entries: (d.entries || []).map(function (e) {
                var _u = e.url || (url.replace(/\/+$/, "") + "/" + e.name);
                return { name: e.name, type: (e.kind === "dir" ? "dir" : "file"),
                         path: _u, size: e.size, hasChildren: e.kind === "dir",
                         icon: e.kind === "dir" ? "📂" : "📄",
                         data: { providerChild: true, virtual: e.kind === "dir",
                                 file: e.kind === "dir" ? undefined : { name: e.name, path: _u } } };
              }) };
            }).catch(function () { return { entries: [] }; });
          }
          function _vfsReadUrl(url) {
            return jpost("/v1/vfs/read", { url: url }).then(function (r) {
              var d = (r && r.j) || {};
              return { content: (d && d.text) || "", encoding: "text", truncated: !!(d && d.truncated) };
            }).catch(function () { return { content: "", encoding: "text" }; });
          }
          // ONE synthetic group backend (VIS-group style): list root → a node per
          // provider (child path = vfs://app://<name>); descend routes that uri
          // straight through /v1/vfs. No per-child backendRef (that shape didn't
          // render).
          var _provBackend = {
            __id: "vfs:ep:providers", noPersistCache: true,
            caps: { rename: false, mkdir: false, upload: false },
            roots: function () { return Promise.resolve([{ name: "Providers", path: "" }]); },
            list: function (rel) {
              var raw = String(rel && typeof rel === "object" ? (rel.path || "") : (rel || ""))
                .replace(/^__root\d+(?:\/|$)/, "");
              // GROUP ROOT → one node per provider (child path = the app:// uri,
              // VIS-group style so the explorer renders + re-routes on it).
              if (!raw || raw.indexOf("vfs://app://") !== 0) {
                return Promise.resolve({ entries: _provList.map(function (p) {
                  return { name: (p.label || p.name), type: "dir", hasChildren: true,
                           icon: p.icon || "📦", path: "vfs://app://" + p.name,
                           data: { endpoint: "provider", providerName: p.name, providerApp: p.app_id,
                                   providerChild: true, virtual: true } };
                }) });
              }
              // DESCEND into a provider: route the vfs://app://<name>[/sub] path
              // straight through the real vfs list op (file/vfs dispatches it).
              return _vfsListUrl(raw);
            },
            read: function (p) {
              var uri = String((p && p.path != null) ? p.path : (p || ""));
              return uri.indexOf("vfs://app://") === 0 ? _vfsReadUrl(uri)
                : Promise.resolve({ content: "", encoding: "text" });
            },
            absPath: function (p) {
              var uri = String((p && p.path != null) ? p.path : (p || ""));
              return uri.indexOf("vfs://app://") === 0 ? uri : "vfs://app://";
            }
          };
          roots.push({
            name: "VFS.Provider",
            title: "App-backed VFS providers (" + _provList.map(function (p) { return p.label || p.name; }).join(", ") + ")",
            path: "", icon: "📦", writable: false,
            expanded: _rootExpanded("epprovgrp"),
            backend: _memoBe("prov:__group__:" + _provList.map(function (p) { return p.name; }).sort().join(","),
              function () { return _provBackend; }),
            routePrefix: "epprovgrp",
            data: { endpoint: "provider", providerGroup: true }
          });
        }
      } catch (e) {}
      // ALIAS group: named shorthands for any vfs url (vfs://alias://<name> → a
      // gitlab path, a vis node, …). One group root; each alias is a child whose
      // path is its vfs://alias://<name> url, browsed via the normal vfs path
      // (the server resolves the alias to its target + dispatches). Not vfs-only:
      // an alias can target a vis:// node too.
      try {
        var _aliases = (typeof getAliases === "function" ? getAliases() : null) || [];
        {
          // vfs list/read for an absolute vfs:// url (same helpers the Providers
          // group uses; redefined here since that block's closures aren't in scope).
          var _aListUrl = function (url) {
            return jpost("/v1/vfs/list", { url: url }).then(function (r) {
              var d = (r && r.j) || {};
              if (!d.ok) return { entries: [] };
              return { entries: (d.entries || []).map(function (e) {
                var _u = e.url || (url.replace(/\/+$/, "") + "/" + e.name);
                return { name: e.name, type: (e.kind === "dir" ? "dir" : "file"),
                         path: _u, size: e.size, hasChildren: e.kind === "dir",
                         icon: e.kind === "dir" ? "📂" : "📄",
                         data: { aliasChild: true, virtual: e.kind === "dir",
                                 file: e.kind === "dir" ? undefined : { name: e.name, path: _u } } };
              }) };
            }).catch(function () { return { entries: [] }; });
          };
          var _aReadUrl = function (url) {
            return jpost("/v1/vfs/read", { url: url }).then(function (r) {
              var d = (r && r.j) || {};
              return { content: (d && d.text) || "", encoding: "text", truncated: !!(d && d.truncated) };
            }).catch(function () { return { content: "", encoding: "text" }; });
          };
          var _aliasBackend = {
            __id: "vfs:ep:aliases", noPersistCache: true,
            caps: { rename: false, mkdir: false, upload: false },
            roots: function () { return Promise.resolve([{ name: "Alias", path: "" }]); },
            list: function (rel) {
              var raw = String(rel && typeof rel === "object" ? (rel.path || "") : (rel || ""))
                .replace(/^__root\d+(?:\/|$)/, "");
              if (!raw || raw.indexOf("vfs://alias://") !== 0) {
                var _aents = _aliases.map(function (a) {
                  var _k = a.kind || "";
                  var _ic = (_k === "vis") ? "🧭" : (_k === "gitlab") ? "🦊" : (_k === "gerrit") ? "⎇"
                            : (_k === "ssh") ? "🖥" : (_k === "provider") ? "📦" : "🔗";
                  return { name: a.label || a.name, type: "dir", hasChildren: true, icon: _ic,
                           path: "vfs://alias://" + a.name,
                           data: { endpoint: "alias", aliasName: a.name, aliasTarget: a.url,
                                   aliasChild: true, virtual: true } };
                });
                // #2: an in-tree "+ add alias…" leaf, intercepted in onSelect by
                // its sentinel path (addAlias) → a small name+url prompt that
                // calls file/vfs.alias_add then refreshes the tree.
                _aents.push({ name: "＋ add alias…", type: "file", path: "__add_alias__",
                              icon: "➕", data: { addAlias: true } });
                return Promise.resolve({ entries: _aents });
              }
              return _aListUrl(raw);
            },
            read: function (p) {
              var uri = String((p && p.path != null) ? p.path : (p || ""));
              return uri.indexOf("vfs://alias://") === 0 ? _aReadUrl(uri)
                : Promise.resolve({ content: "", encoding: "text" });
            },
            absPath: function (p) {
              var uri = String((p && p.path != null) ? p.path : (p || ""));
              return uri.indexOf("vfs://alias://") === 0 ? uri : "vfs://alias://";
            }
          };
          roots.push({
            name: "Alias", title: "Named shorthands for any vfs url (" + _aliases.length + ") — expand to add one",
            path: "", icon: "🔖", writable: false,
            expanded: _rootExpanded("epaliasgrp"),
            backend: _memoBe("alias:__group__:" + _aliases.map(function (a) { return a.name; }).sort().join(",") + ":" + _aliases.length,
              function () { return _aliasBackend; }),
            routePrefix: "epaliasgrp",
            data: { endpoint: "alias", aliasGroup: true }
          });
        }
      } catch (e) {}
      // (Removed) DECLARED TREE-ROOT SURFACES: app-page launcher roots (CPI Store,
      // Credentials, Downloader, Knowledge Base, Login cases) are no longer shown
      // in the Endpoint tree — browsable data now lives under the VFS / Providers
      // / VIS groups, and the app-page shortcuts were noise here. (A provider that
      // happened to also declare a tree_root — e.g. vendor/cpi — is reachable
      // under Providers.) Open those apps from the app launcher instead.
      return roots;
    }

    return _buildBrowseRoots;
  }
