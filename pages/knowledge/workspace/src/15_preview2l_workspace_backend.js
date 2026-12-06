  // Writable workspace adapter with live mount/link providers.
  function _createScopedWorkspaceBackend({ state, BASE, fetch, _host, _absOf, _vfsWriteOps, _GLSRV_PFX, _wfGlGroupsAtRoot, _glHostOf, _nodeArchiveUrl, sshUrl, _mountKindIcon, _glTreeKey, _glTreeCache, _GL_TREE_TTL, _glTreePut, jpost, getLinks, getLinksByDest, asyncCache, _vfsListFetch = fetch }) {
    var listingCache = asyncCache.create({ ttlMs: 10000, cacheIf: function (v) { return !!v && !v.unavailable; } });
    try { if (typeof _registerListingCache === "function") _registerListingCache(listingCache); } catch (e) {}   // #9: cleared on an index/metadata change
    // SSH MOUNT (#6) helper: longest-prefix match `rel` against the discovered
    // ssh mount points; return the host2 target url for rel (mount.target + tail)
    // or "" if rel is not under any ssh mount.
    function _sshMountUrlFor(rel) {
      rel = String(rel || "").replace(/^\/+|\/+$/g, "");
      // Exact file-mount leaf (kind='file') → its own target url (no tail).
      try {
        var fm = state._sshFileMounts || {};
        if (Object.prototype.hasOwnProperty.call(fm, rel)) return fm[rel];
      } catch (e) {}
      var mounts = (state._sshMounts || {});
      var best = "";
      for (var mp in mounts) {
        if (!Object.prototype.hasOwnProperty.call(mounts, mp)) continue;
        if (rel === mp || rel.indexOf(mp + "/") === 0) {
          if (mp.length > best.length) best = mp;
        }
      }
      if (!best) return "";
      var tail = (rel === best) ? "" : rel.slice(best.length + 1);
      var base = mounts[best];                 // vfs://ssh://host2/abs (no trailing /)
      return tail ? (base + "/" + tail) : base;
    }
    function wsSelfBackend() {
      // Write ops resolve their url via an SSH-mount-aware abs fn so mkdir/write/
      // rename/delete on a path UNDER an ssh mount hit host2 (full RW, #6), else
      // the normal self-fs workspace url.
      function _absForWrite(rel) {
        var _st = _sshMountUrlFor(String(rel || "").replace(/^\/+/, ""));
        return _st || _absOf(rel);
      }
      var _wsWO = _vfsWriteOps(_absForWrite, function () { listingCache.clear(); });
      var be = {
        __id: "vfs:wsfolder:" + _host,
        noPersistCache: true,
        caps: { rename: true, mkdir: true, upload: true, multiUser: false },
        roots: function () { return Promise.resolve([{ name: "Workspace", path: "", icon: "🗂" }]); },
        absPath: function (node) {
          var _rel0 = String(node && typeof node === "object" ? (node.path || "") : (node || "")).replace(/^\/+/, "");
          // A GitLab SERVER-GROUP node ('__glsrv/<host>') or a node under it is a
          // VIRTUAL gitlab MOUNT, not a self-FS path. Resolve it to a vfs://gitlab
          // url (vfs://gitlab://<host>/<project>[/<sub>]) so Properties reads it as
          // a GitLab mount with a vfs path — NOT "📁 Actual folder" at a raw https
          // URL (the reported bug). Mirrors the ssh mount's vfs target.
          if (_rel0 === _GLSRV_PFX.replace(/\/$/, "") || _rel0.indexOf(_GLSRV_PFX) === 0) {
            var _rest = _rel0.indexOf(_GLSRV_PFX) === 0 ? _rel0.slice(_GLSRV_PFX.length) : "";
            var _sl = _rest.indexOf("/");
            var _gh = _sl < 0 ? _rest : _rest.slice(0, _sl);
            var _tail = _sl < 0 ? "" : _rest.slice(_sl + 1);
            if (!_tail) return "vfs://gitlab://" + _gh;   // server group node
            var _grp = _wfGlGroupsAtRoot(getLinks())[_gh] || [];
            var _lk = null, _best2 = "";
            _grp.forEach(function (l) {
              var rp = (l.path || l.name || "");
              if (rp && (_tail === rp || _tail.indexOf(rp + "/") === 0) && rp.length > _best2.length) { _best2 = rp; _lk = l; }
            });
            if (_lk) {
              var _ghost = _glHostOf(_lk.url) || _gh;
              var _proj = _lk.project || _lk.path || _lk.name || "";
              var _sub = _tail.slice(_best2.length).replace(/^\/+/, "");
              return "vfs://gitlab://" + _ghost + "/" + _proj + (_sub ? "/" + _sub : "");
            }
            return "vfs://gitlab://" + _gh;
          }
          // SSH MOUNT (#6): a path under an ssh mount addresses host2 directly.
          var _st = _sshMountUrlFor(_rel0);
          if (_st) return _st;
          return _nodeArchiveUrl(node) || sshUrl(_absOf(_rel0));
        },
        list: function (rel) {
          rel = String(rel || "").replace(/^\/+|\/+$/g, "");
          // TODO #1: a synthetic GitLab SERVER-GROUP node ('__glsrv/<host>') and
          // everything UNDER it. Its children are the root-pinned repos on that
          // host, keyed by a COMPOSITE path '__glsrv/<host>/<repoPath>' so the
          // explorer nests them correctly; deeper paths ('__glsrv/<host>/<repo>/
          // <sub>') list the repo tree. We short-circuit here (before the _lkHit
          // scan, which keys off the real lk.path) and route to the gitlab tree
          // by resolving which pinned repo owns the composite tail.
          if (rel === _GLSRV_PFX.replace(/\/$/, "") || rel.indexOf(_GLSRV_PFX) === 0) {
            var _rest = rel.indexOf(_GLSRV_PFX) === 0 ? rel.slice(_GLSRV_PFX.length) : "";
            // _rest = "<host>" | "<host>/<repoPath>[/<sub>]"
            var _slash = _rest.indexOf("/");
            var _gh = _slash < 0 ? _rest : _rest.slice(0, _slash);
            var _tail = _slash < 0 ? "" : _rest.slice(_slash + 1);
            var _grp = _wfGlGroupsAtRoot(getLinks())[_gh] || [];
            if (!_tail) {
              // SERVER ROOT → one child per pinned repo on this host.
              return Promise.resolve({ entries: _grp.map(function (lk) {
                // vfs identity for a gitlab mount: vfs://gitlab://<host>/<project>
                // (so Properties shows a vfs path + a git kind, not a raw https
                // URL / "Actual folder"). Mirrors the ssh mount's target contract.
                var _ghost = _glHostOf(lk.url) || _gh;
                var _tgt = "vfs://gitlab://" + _ghost + "/" + (lk.project || lk.path || lk.name || "");
                return { name: lk.name || (lk.path || "repo"),
                         type: "dir", path: _GLSRV_PFX + _gh + "/" + (lk.path || lk.name || ""),
                         icon: "📁", iconBadge: _mountKindIcon("gitlab"), hasChildren: true,
                         link: true, writable: false,
                         data: { gitlabLink: lk, glServerChild: true, virtual: true,
                                 link: true, mount: true, refKind: "gitlab", isGit: true,
                                 origin: lk.url, target: _tgt, writable: false } };
              }) });
            }
            // INSIDE a repo: longest-prefix match the pinned repo path, list its
            // tree at the in-repo subpath via /v1/ws/gitlab/tree.
            var _repoLk = null, _best = "";
            _grp.forEach(function (lk) {
              var rp = (lk.path || lk.name || "");
              if (rp && (_tail === rp || _tail.indexOf(rp + "/") === 0) && rp.length > _best.length) { _best = rp; _repoLk = lk; }
            });
            if (!_repoLk) return Promise.resolve({ entries: [] });
            var _inRepo2 = _tail.slice(_best.length).replace(/^\/+/, "");
            var _base2 = _GLSRV_PFX + _gh + "/" + _best;
            // #6: prepend the repo link's base_path (subpath-rooted mount).
            var _bp2 = (_repoLk.base_path || "").replace(/^\/+|\/+$/g, "");
            var _reqPath2 = _bp2 ? (_inRepo2 ? _bp2 + "/" + _inRepo2 : _bp2) : _inRepo2;
            function _mapGlEntries(entries) {
              return (entries || []).map(function (e) {
                var _isDir = (e.kind === "dir"), _isSub = (e.kind === "submodule");
                return { name: e.name, type: (_isDir ? "dir" : "file"),
                         path: _base2 + "/" + (_inRepo2 ? _inRepo2 + "/" : "") + e.name, size: e.size,
                         icon: _isSub ? "📦" : undefined, hasChildren: _isDir,
                         data: { gitlabLink: _repoLk, glServerChild: true, virtual: _isDir, submodule: _isSub,
                                 gitlabFile: (!_isDir && !_isSub),
                                 // #6: full in-repo path (base_path + tail) so the
                                 // file FETCH resolves inside a subpath-rooted mount.
                                 gitlabRepoPath: (_reqPath2 ? _reqPath2 + "/" : "") + e.name } };
              });
            }
            // #15: serve a fresh-enough (url,path,ref) tree from the cache so a
            // collapse→reopen is instant (no auth-proxy round-trip).
            var _gk = _glTreeKey(_repoLk.url, _reqPath2, _repoLk.ref || "");
            var _gc = _glTreeCache[_gk];
            if (_gc && (Date.now() - _gc.t) < _GL_TREE_TTL) {
              return Promise.resolve({ entries: _mapGlEntries(_gc.entries) });
            }
            return jpost("/v1/ws/gitlab/tree", { url: _repoLk.url, path: _reqPath2, ref: _repoLk.ref || "" }).then(function (r) {
              var entries = (r && r.j && r.j.entries) || [];
              // Cache the RAW backend entries (pre-mapping) keyed by (url,path,ref).
              try { _glTreePut(_gk, entries); } catch (e) {}
              return { entries: _mapGlEntries(entries) };
            }).catch(function () { return { entries: [] }; });
          }
          // If rel is AT or UNDER a GitLab link node, serve the REPO tree via the
          // gitlab backend — the real self-FS path doesn't exist (it 404'd), the
          // link is a virtual folder. Route to /v1/ws/gitlab/tree instead.
          var _lkHit = null, _inRepo = "";
          (getLinks() || []).forEach(function (lk) {
            var lp = (lk.path || lk.name || "");
            if (rel === lp) { _lkHit = lk; _inRepo = ""; }
            else if (lp && rel.indexOf(lp + "/") === 0) { _lkHit = lk; _inRepo = rel.slice(lp.length + 1); }
          });
          if (_lkHit) {
            var _ep = (_lkHit.kind === "gerrit") ? "/v1/ws/gerrit/tree" : "/v1/ws/gitlab/tree";
            // #6: prepend the link's in-repo BASE_PATH so a subpath-rooted mount
            // lists UNDER that subfolder at every level (the backend only applies
            // base_path when path is empty; for a descend we must send the full
            // in-repo path = base_path + "/" + rel-tail).
            var _bp = (_lkHit.base_path || "").replace(/^\/+|\/+$/g, "");
            var _reqPath = _bp ? (_inRepo ? _bp + "/" + _inRepo : _bp) : _inRepo;
            return jpost(_ep, { url: _lkHit.url, path: _reqPath, ref: _lkHit.ref || "" }).then(function (r) {
              var entries = (r && r.j && r.j.entries) || [];
              return { entries: entries.map(function (e) {
                var _isDir = (e.kind === "dir"), _isSub = (e.kind === "submodule");
                return { name: e.name, type: (_isDir ? "dir" : "file"),
                         path: rel + "/" + e.name, size: e.size,
                         icon: _isSub ? "📦" : undefined,
                         hasChildren: _isDir,
                         data: { gitlabLink: _lkHit, virtual: _isDir, submodule: _isSub,
                                 gitlabFile: (!_isDir && !_isSub),
                                 gitlabRepoPath: (_reqPath ? _reqPath + "/" : "") + e.name } };
              }) };
            }).catch(function () { return { entries: [] }; });
          }
          // SSH MOUNT (#6): if rel is AT or UNDER an ssh mount point, list host2
          // directly via its target url (vfs://ssh://host2/abs/tail) — _vfs_backend
          // routes reach()=='ssh' → vfs_data on that host (its creds come from the
          // mount's ssh account). Mirrors the gitlab/gerrit reroute above.
          var _sshTarget = _sshMountUrlFor(rel);
          if (_sshTarget) {
            return _vfsListFetch(BASE + "/v1/vfs/list", { method: "POST", credentials: "same-origin",
                headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url: _sshTarget, compact: true }) })
              .then(function (r) { return r.ok ? r.json() : { ok: false }; })
              .then(function (j) {
                var ents = (j && j.ok) ? (j.entries || []).map(function (e) {
                  var _so = { name: e.name, type: e.kind === "dir" ? "dir" : "file",
                           path: rel + "/" + e.name, size: e.size, hasChildren: (e.kind === "dir") };
                  _carryListingMarkers(e, _so);
                  return _so;
                }) : [];
                return { entries: ents };
              }).catch(function () { return { entries: [], unavailable: true }; });
          }
          // #22: a file opened as a folder (expanded inline): list INTO it (<file>!/) - its children are
          // <path>!/<name>, and a nested opened file inside is entered through its own <url>!/
          var _openedUrl = null;
          try { _openedUrl = (state._wsOpenedRel || {})[rel] || null; } catch (e) { _openedUrl = null; }
          var _childSep = _openedUrl && !/!\/?$/.test(rel) ? "!/" : "/";
          return listingCache.get(rel, function () {
            return _vfsListFetch(BASE + "/v1/vfs/list", { method: "POST", credentials: "same-origin",
              headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url: _openedUrl || _absOf(rel), compact: true }) })
            .then(function (r) { return r.ok ? r.json() : { ok: false }; })
            .then(function (j) {
              // A FAILED list at the ROOT ("") must NOT be cached as a real empty
              // folder — on a cold deep-link the first root list can race backend
              // readiness; caching [] left the tree permanently empty. Mark it
              // unavailable so it's not cached + re-fetches. (Only for the root:
              // a real empty SUBfolder should cache normally — marking a subfolder
              // unavailable broke the derived-group expand, which lists a folder.)
              if ((!j || !j.ok) && !rel) { return { entries: [], unavailable: true }; }
              var ents = (j && j.ok) ? (j.entries || []).map(function (e) {
                var _o = { name: e.name, type: e.kind === "dir" ? "dir" : "file",
                         path: rel ? rel + _childSep + e.name : e.name, size: e.size,
                         cloud: !!e.cloud, cloud_state: e.cloud_state || null,
                         alt_url: e.alt_url || null };
                _carryListingMarkers(e, _o);
                // #22: a file an app opens (not an archive - those keep the client-side zip tree) expands inline
                try {
                  var _isArch = (typeof _isArchiveName === "function") && _isArchiveName(e.name);
                  var _ow = _o.open_with;
                  if ((_ow && _ow.length && _o.type === "file" && !_isArch) || _o.opened_url) {
                    state._wsOpenedRel = state._wsOpenedRel || {};
                    state._wsOpenedRel[_o.path] = _o.opened_url || _ow[0].url;
                    _o.hasChildren = true;
                    _o.data = _o.data || {};
                    _o.data.open_with = _ow || null;
                    _o.data.opened = true;
                  }
                } catch (exOw) {}
                // Preserve REFERENCE/LINK node fields from the backend's ref-node
                // merge (chat links, http/gerrit/gitlab/docstore/path mounts) so
                // they render as 🔗 links here too — tree #1 previously dropped
                // these (the Workspace tab showed no links; Browse did). icon is
                // the per-kind badge; data carries link/mount/refKind/origin.
                if (e.link || e.mount || e.ref) {
                  _o.link = true;
                  if (e.badge) _o.icon = e.badge;
                  _o.data = { link: true, mount: !!e.mount, refKind: e.refKind,
                              origin: e.origin, target: e.target };
                  // SSH MOUNT (#6): remember mountRelPath -> target so a later
                  // list/read of a path UNDER it reroutes to host2 (step 3). A
                  // FOLDER mount (kind=='dir') registers as a browsable prefix;
                  // a FILE mount (kind=='file') is a LEAF — openable via its
                  // target but NOT a folder prefix (so it doesn't swallow siblings).
                  if (e.refKind === "ssh" && e.target) {
                    var _isFileMount = (e.kind === "file" || _o.type === "file");
                    if (_isFileMount) {
                      _o.type = "file"; _o.hasChildren = false;
                    } else {
                      _o.hasChildren = true;
                      try { state._sshMounts[_o.path] = String(e.target).replace(/\/+$/, ""); } catch (ex) {}
                    }
                    // Either way, record the exact-path target so read/absPath of
                    // THIS node opens host2 (a file leaf needs this; a folder uses
                    // the prefix map above, which also covers the folder itself).
                    try { (state._sshFileMounts = state._sshFileMounts || {})[_o.path] = String(e.target).replace(/\/+$/, ""); } catch (ex) {}
                  }
                }
                return _o; }) : [];
              // OVERLAY: gitlab link nodes whose dest == this folder → 📁🔗 virtual
              // dirs (their children come from the gitlab backend on expand).
              // O(1) via the dest index instead of scanning all links per folder.
              // DEDUPE: the backend's ref-node merge now ALSO emits the gitlab
              // link as a row (refKind=gitlab), so skip any link already present
              // in `ents` by name — else the node renders TWICE (the reported
              // doubled '🦊 ai-pylon'). A link the backend DIDN'T merge still gets
              // its FE overlay row (e.g. a dest the merge skipped).
              // Browse = physical endpoints. GitLab/Gerrit servers are their OWN
              // top-level ROOTS now (not nested under local). So at the LOCAL root
              // DROP backend-merged root-pinned gitlab/gerrit ref rows (they'd
              // otherwise show loose inside local). A ref mounted INTO a workspace
              // sub-folder keeps its folder-dest overlay below.
              if (rel === "") {
                var _rootPin = {};
                (getLinks() || []).forEach(function (lk) {
                  if ((lk.kind === "gitlab" || lk.kind === "gerrit") && (lk.dest || "") === "") {
                    var nm = lk.name || (lk.path || ""); if (nm) _rootPin[nm] = 1;
                  }
                });
                if (Object.keys(_rootPin).length) {
                  ents = ents.filter(function (e) {
                    return !(e && e.data && (e.data.refKind === "gitlab" || e.data.refKind === "gerrit") && _rootPin[e.name]);
                  });
                }
              }
              var _haveNames = {};
              ents.forEach(function (e) { if (e && e.name) _haveNames[e.name] = 1; });
              // Folder-dest overlay: a gitlab/gerrit link EXPLICITLY mounted into a
              // workspace sub-folder still shows there as a 📁🔗 virtual dir.
              if (rel !== "") {
                (getLinksByDest()[rel] || []).forEach(function (lk) {
                  if (_haveNames[lk.name]) return;   // already merged by the backend
                  ents.push({ name: lk.name, type: "dir", path: rel + "/" + lk.name,
                              icon: "📁", iconBadge: _mountKindIcon(lk.kind), hasChildren: true,
                              data: { gitlabLink: lk, virtual: true } });
                });
              }
              return { entries: ents };
            }).catch(function () { return { entries: [], unavailable: true }; });
          });
        },
        read: function (node) {
          var rel = String(node && typeof node === "object" ? (node.path || "") : (node || "")).replace(/^\/+/, "");
          // SSH MOUNT (#6): read the file from host2 via its target url.
          var _st = _sshMountUrlFor(rel);
          var _u = _st || _absOf(rel);
          return fetch(BASE + "/v1/vfs/read", { method: "POST", credentials: "same-origin",
              headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url: _u }) })
            .then(function (r) { return r.ok ? r.json() : {}; })
            .then(function (j) { return { content: (j && j.text) || "", encoding: "text", truncated: !!(j && j.truncated) }; });
        },
        mkdir: _wsWO.mkdir, write: _wsWO.write, "delete": _wsWO["delete"], rename: _wsWO.rename,
      };
      return be;
    }
    return wsSelfBackend();
  }
