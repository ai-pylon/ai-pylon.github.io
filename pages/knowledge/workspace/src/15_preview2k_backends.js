  // Browse endpoint adapters. Host services are injected by the workspace builder.
  function _createBrowseEndpointBackends({ BASE, fetch, status, jpost, _vfsurl, _vfsWriteOps, _nodeArchiveUrl, sshUrl, asyncCache, _vfsListFetch = fetch }) {
    function _epVfsBackend(id, urlPrefix, reachable, sshHost, sshUser) {
      var _pfx = String(urlPrefix || "").replace(/\/+$/, "") + "/";
      // MORE_IMPROVEMENTS #30: never glue an already-absolute vfs:// URL onto _pfx.
      function _u(rel) {
        var s = String(rel || "").trim();
        if (/^vfs:\/\//i.test(s)) return s;
        return _pfx + s.replace(/^\/+/, "");
      }
      // Endpoint KIND for every node this backend yields, so the shared context
      // menu (_wsTreeContextMenu) recognises a child folder/file as an endpoint
      // node and offers the right actions (e.g. "🔗 Link into a workspace…" for
      // an SSH folder). Derived from the url scheme: vfs://ssh://… → "ssh",
      // otherwise a remote-ws instance → "inst". WITHOUT this, child folders had
      // data.endpoint=undefined → the SSH-link menu item never appeared (the
      // reported bug: no context menu to link vfs://ssh://…/ebb into a workspace).
      var _epKind = /^vfs:\/\/ssh:\/\//i.test(_pfx) ? "ssh" : "inst";
      var _inf = {}, _rec = {};
      var _autoTried = false, _autoOk = (reachable !== false);
      var _autoInflight = null;
      // Auto-connect the ssh host (server auto-detects the ~/.ssh/config User +
      // IdentityFile, else default keys). Resolves true when a session is (now)
      // available. We do NOT permanently cache a FAILURE — a later expand retries
      // (the user may have since added a key / the host came up). The connect
      // sends the user ONLY if we actually know one; otherwise the server resolves
      // it from ~/.ssh/config (so 'use my config' covers the username too).
      function _ensureSession() {
        if (_autoOk) return Promise.resolve(true);
        if (!sshHost) return Promise.resolve(false);
        if (_autoInflight) return _autoInflight;
        var _body = { host: sshHost };
        // Send ONLY a HOST-SPECIFIC user (the profile/account user for this
        // host). Do NOT fall back to the generic state.user — it can be a stale
        // placeholder (e.g. "testuser") that mismatches the host → /v1/connect
        // 401. With no user, the server resolves it from ~/.ssh/config.
        if (sshUser) _body.user = sshUser;
        _autoInflight = fetch(BASE + "/v1/connect", { method: "POST", credentials: "same-origin",
            headers: { "Content-Type": "application/json" }, body: JSON.stringify(_body) })
          .then(function (r) { return r.ok ? r.json() : { ok: false }; })
          .then(function (j) { _autoOk = !!(j && (j.ok || j.connected || j.user)); _autoInflight = null; return _autoOk; })
          .catch(function () { _autoInflight = null; return false; });
        return _autoInflight;
      }
      var _pfDone = {};   // rel -> 1 once a depth-1 lookahead has fired
      // #19: the depth-2 lookahead is a win for cheap reaches (ssh/local) but a
      // COST for API-metered reaches (gitlab/gerrit/github/s3/… over http): it
      // walks the whole subtree 2 levels on first expand, burning rate-limited
      // API calls the user may never navigate into. Detect those reaches from
      // the url prefix and skip the eager prefetch for them (they still lazy-list
      // on demand, cached server-side).
      var _apiMetered = /^vfs:\/\/(https?:\/\/|app:\/\/)|gitlab|gerrit|github|s3:\/\/|mnt:\/\//i.test(_pfx);
      function _prefetchChildren(rel, listed) {
        if (_apiMetered) return;
        if (_pfDone[rel]) return;
        _pfDone[rel] = 1;
        // cap the memo so a long browse can't leak
        try { var _ks = Object.keys(_pfDone); if (_ks.length > 200) delete _pfDone[_ks[0]]; } catch (e) {}
        // Only worth prefetching when the dir HAS child dirs.
        var dirs = ((listed && listed.entries) || []).filter(function (e) { return e.type === "dir"; });
        if (!dirs.length) return;
        // One depth-2 list-tree over this dir warms the backend cache for its
        // immediate children. Fire-and-forget; seed _rec for each child dir from
        // the nested result so the FE serves the next expand without a round-trip.
        fetch(BASE + "/v1/vfs/list-tree", { method: "POST", credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ url: _u(rel), depth: 2 }) })
          .then(function (r) { return r.ok ? r.json() : null; })
          .then(function (j) {
            if (!j || !j.ok || !j.children) return;
            Object.keys(j.children).forEach(function (nm) {
              var sub = j.children[nm];
              if (!sub || !Array.isArray(sub.entries)) return;
              var childRel = (rel ? rel + "/" + nm : nm);
              var ents = sub.entries.map(function (e) {
                var _po = { name: e.name, type: e.kind === "dir" ? "dir" : "file",
                         path: childRel + "/" + e.name, size: e.size,
                         data: { endpoint: _epKind, epHost: sshHost || undefined } };
                _carryListingMarkers(e, _po);
                return _po;
              });
              _rec[childRel] = { t: Date.now(), v: { entries: ents } };
            });
          })
          .catch(function () {});
      }
      return {
        __id: "vfs:ep:" + id, noPersistCache: true,
        caps: { rename: false, mkdir: false, upload: false, multiUser: true },
        roots: function () { return Promise.resolve([{ name: id, path: "" }]); },
        list: function (rel) {
          rel = String(rel || "").replace(/^\/+|\/+$/g, "");
          var k = rel, now = Date.now();
          if (_inf[k]) return _inf[k];
          var rc = _rec[k]; if (rc && (now - rc.t) < 2000) return Promise.resolve(rc.v);
          var p = _ensureSession().then(function (okSess) {
            if (!okSess) {
              // Could not auto-connect (no key / auth failed) → a single
              // sign-in hint, NO /v1/vfs/list (avoids the 409 retry-loop).
              return { entries: [{ name: "(sign in to browse this host)", type: "file",
                                   path: (rel ? rel + "/" : "") + "__connect_hint__",
                                   data: { connectHint: true } }] };
            }
            return _vfsListFetch(BASE + "/v1/vfs/list", { method: "POST", credentials: "same-origin",
                headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url: _u(rel), compact: true }) })
              .then(function (r) {
                if (!r.ok) {
                  // A 409 after a "successful" connect → the session dropped;
                  // show the hint rather than retry-loop.
                  if (r.status === 409) { _autoOk = false; return { entries: [{ name: "(sign in to browse this host)", type: "file", path: (rel ? rel + "/" : "") + "__connect_hint__", data: { connectHint: true } }] }; }
                  return { entries: [], unavailable: true };
                }
                return r.json().then(function (j) {
                  if (!j || !j.ok) return { entries: [], unavailable: true };
                  return { entries: (j.entries || []).map(function (e) {
                    var _isMount = !!(e.link || e.mount || e.ref);
                    var _isDir = (e.kind === "dir");
                    var _o = { name: e.name, type: _isDir ? "dir" : "file",
                             hasChildren: _isDir,
                             path: rel ? rel + "/" + e.name : e.name, size: e.size,
                             iconBadge: _isMount ? (e.badge || "🔗") : undefined,
                             data: _isMount ? { link: true, mount: !!e.mount, refKind: e.refKind, origin: e.origin, target: e.target } : undefined };
                    _carryListingMarkers(e, _o);
                    // #6b: a REMOTE folder with a .pylon-ws marker is a workspace
                    // too — badge it 🗂 + flag it so 'Open as workspace' applies
                    // to remote folders, not just local (self-FS already flags).
                    if (e.is_workspace) { _o.iconBadge = "🗂"; _o.data = Object.assign(_o.data || {}, { isWorkspace: true }); }
                    // A GIT REPO folder (.git present): flag it + badge 🌿 so the
                    // tree shows it's a repo and the context menu offers branch/
                    // checkout. A workspace badge (🗂) takes visual precedence.
                    if (e.is_git) { _o.data = Object.assign(_o.data || {}, { isGit: true }); if (!_o.iconBadge) _o.iconBadge = "🌿"; }
                    // Tag EVERY entry with the endpoint kind + host so the shared
                    // context menu treats a child folder as an endpoint node
                    // (enables "🔗 Link into a workspace…" on an SSH folder).
                    _o.data = Object.assign(_o.data || {}, { endpoint: _epKind, epHost: sshHost || undefined });
                    return _o;
                  }) };
                });
              }).catch(function () { return { entries: [], unavailable: true }; });
          });
          _inf[k] = p;
          p.then(function (v) {
            delete _inf[k];
            if (v && !v.unavailable) {
              _rec[k] = { t: Date.now(), v: v };
              // #23: DEPTH-1 LOOKAHEAD PREFETCH. After listing a dir, warm its
              // child DIRS in the background so the first click-to-descend into a
              // cloud/ssh mount is instant. One /v1/vfs/list-tree (depth 2) warms
              // the backend SWR cache (file/vfs _LCACHE) AND seeds this backend's
              // own _rec for each child dir. Fired once per (rel) and throttled so
              // a wide browse can't fan out; best-effort (failure is a silent
              // no-op — the child click just lists cold as before).
              try { _prefetchChildren(rel, v); } catch (e) {}
            }
          }, function () { delete _inf[k]; });
          return p;
        },
        read: function (node) {
          // The explorer passes a NAMESPACED node path (__rootN/<rel>) to read/
          // absPath — strip it so the ssh/http url is built from the real rel
          // (else vfs://ssh://host/__root1/etc/… → a wrong/no-open path, the
          // "remote file click does nothing / url not updated" bug).
          var rel = String(node && typeof node === "object" ? (node.path || "") : (node || "")).replace(/^__root\d+\//, "").replace(/^\/+/, "");
          // #1: AWAIT the auto-connect (same _ensureSession the list uses) BEFORE
          // the read, so the FIRST remote file click right after expanding a host
          // doesn't race a not-yet-staged session (the "no credential for user@
          // host — sign in" flash). If the session still can't be staged, surface
          // a clear hint instead of a raw 409.
          function _doRead() {
            return fetch(BASE + "/v1/vfs/read", { method: "POST", credentials: "same-origin",
                headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url: _u(rel), compact: true }) })
              .then(function (r) {
                // A 409 = session dropped/not staged. Try ONE more auto-connect
                // then re-read; if it still 409s, don't loop — report it.
                if (r.status === 409) {
                  _autoOk = false;
                  return _ensureSession().then(function (ok2) {
                    if (!ok2) return { __err: "sign in to this host to open its files" };
                    return fetch(BASE + "/v1/vfs/read", { method: "POST", credentials: "same-origin",
                        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url: _u(rel), compact: true }) })
                      .then(function (r2) { return r2.ok ? r2.json() : { __err: "could not read (HTTP " + r2.status + ")" }; });
                  });
                }
                return r.ok ? r.json() : { __err: "could not read (HTTP " + r.status + ")" };
              });
          }
          return _ensureSession().then(function () { return _doRead(); })
            .then(function (j) {
              if (j && j.__err) { try { if (typeof status === "function") status(j.__err); } catch (e) {} return { content: "", encoding: "text" }; }
              return { content: (j && j.text) || "", encoding: "text", truncated: !!(j && j.truncated) };
            })
            .catch(function () { return { content: "", encoding: "text" }; });
        },
        absPath: function (node) {
          var rel = String(node && typeof node === "object" ? (node.path || "") : (node || "")).replace(/^__root\d+\//, "").replace(/^\/+/, "");
          return _u(rel);
        },
      };
    }
    // (Removed, TODO #4) `_epCodeServerBackend` — a GitLab/Gerrit SERVER backend
    // rooted at the host's PINNED repos. gitlab/gerrit hosts now browse the
    // host's AVAILABLE projects through the ad-hoc VFS https transport
    // (`_epVfsBackend("vfs://https://<host>")`), so this bespoke backend had no
    // remaining caller (the roots builder switched to `_epVfsBackend`).
    // The LOCAL endpoint backend — the self-FS rooted at the DRIVE ROOT (e.g.
    // C:/), NOT the workspace subfolder. Browse = physical: you see the whole
    // machine filesystem and can mark ANY folder (with a .pylon-ws inside) a
    // workspace. Writable self-FS; carries the ref/link mount overlay so mounts
    // still render. Bare rels (the explorer namespaces under __rootN/).
    function _localDriveBackend(driveRootAbs) {
      var _root = String(driveRootAbs || "").replace(/\\/g, "/").replace(/\/+$/, "");   // e.g. C:
      var _dpfx = "vfs://" + _root + "/";
      function _du(rel) {
        var s = String(rel || "").trim();
        if (/^vfs:\/\//i.test(s)) return s;
        var u = _dpfx + s.replace(/^\/+/, "");
        try { if (_vfsurl && _vfsurl.toVfs) return _vfsurl.toVfs(u); } catch (e) {}
        return u;
      }
      var listingCache = asyncCache.create({ttlMs: 4000, cacheIf: value => !!value && !value.unavailable});
    try { if (typeof _registerListingCache === "function") _registerListingCache(listingCache); } catch (e) {}
      var _lwo = (typeof _vfsWriteOps === "function") ? _vfsWriteOps(_du, function () { listingCache.clear(); }) : {};
      var be = {
        __id: "vfs:localdrive:" + _root.toLowerCase(),
        noPersistCache: true,
        caps: { rename: true, mkdir: true, upload: true, multiUser: false },
        roots: function () { return Promise.resolve([{ name: _root, path: "", icon: "💻" }]); },
        absPath: function (node) {
          var rel = String(node && typeof node === "object" ? (node.path || "") : (node || "")).replace(/^\/+/, "");
          return _nodeArchiveUrl(node) || sshUrl(_du(rel));
        },
        list: function (rel) {
          rel = String(rel || "").replace(/^\/+|\/+$/g, "");
          return listingCache.get(rel, function () { return _vfsListFetch(BASE + "/v1/vfs/list", { method: "POST", credentials: "same-origin",
              headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url: _du(rel), compact: true }) })
            .then(function (r) { return r.ok ? r.json() : { ok: false }; })
            .then(function (j) {
              if ((!j || !j.ok) && !rel) return { entries: [], unavailable: true };
              return { entries: ((j && j.ok) ? (j.entries || []) : []).map(function (e) {
                var _o = { name: e.name, type: e.kind === "dir" ? "dir" : "file",
                           path: rel ? rel + "/" + e.name : e.name, size: e.size,
                           cloud: !!e.cloud, cloud_state: e.cloud_state || null, alt_url: e.alt_url || null };
                _carryListingMarkers(e, _o);
                // Mark a folder that IS a workspace (has .pylon-ws) — the backend
                // flags it (is_workspace) when it can; else the FE can't know
                // without a probe, so we just badge known mount/ref rows.
                if (e.is_workspace) { _o.iconBadge = "🗂"; _o.data = { isWorkspace: true }; }
                // A GIT REPO folder (.git present) → flag + 🌿 badge so the tree
                // shows it and the context menu offers branch/checkout. Merge (so
                // it co-exists with the workspace flag/badge above).
                if (e.is_git) { _o.data = Object.assign(_o.data || {}, { isGit: true }); if (!_o.iconBadge) _o.iconBadge = "🌿"; }
                if (e.link || e.mount || e.ref) {
                  _o.link = true; if (e.badge) _o.icon = e.badge;
                  _o.data = Object.assign(_o.data || {}, { link: true, mount: !!e.mount, refKind: e.refKind, origin: e.origin, target: e.target });
                }
                return _o; }), unavailable: !(j && j.ok) };
            }).catch(function () { return { entries: [], unavailable: true }; });
          });
        },
        read: function (node) {
          var rel = String(node && typeof node === "object" ? (node.path || "") : (node || "")).replace(/^\/+/, "");
          return fetch(BASE + "/v1/vfs/read", { method: "POST", credentials: "same-origin",
              headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url: _du(rel), compact: true }) })
            .then(function (r) { return r.ok ? r.json() : {}; })
            .then(function (j) { return { content: (j && j.text) || "", encoding: "text", truncated: !!(j && j.truncated) }; });
        },
        mkdir: _lwo.mkdir, write: _lwo.write, "delete": _lwo["delete"], rename: _lwo.rename,
      };
      return be;
    }
    return { _epVfsBackend, _localDriveBackend };
  }
