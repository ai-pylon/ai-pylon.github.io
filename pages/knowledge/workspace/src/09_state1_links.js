  // "Add to Workspace" pins; the tab renders the pins. Persisted per connection
  // scope. Keyed by the CANONICAL vfs:// url (via _vfsurl.toVfs) so a pin dedups
  // across legacy/host forms. Each pin: {url, name, kind, host, at}. Pure data
  // layer (unit-testable); the tab render + wiring sit on top.
  var _favorites = (function () {
    function _key() { return "remote_ws.favorites." + ((typeof _connScope === "function") ? _connScope() : "x"); }
    function _read() { try { var a = JSON.parse(localStorage.getItem(_key()) || "[]"); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
    function _write(a) { try { localStorage.setItem(_key(), JSON.stringify(a)); } catch (e) {} }
    function _canon(url) { try { return _vfsurl.toVfs(url); } catch (e) { return String(url || ""); } }
    function list() { return _read(); }
    function has(url) { var c = _canon(url); return _read().some(function (p) { return p.url === c; }); }
    function add(url, meta) {
      var c = _canon(url); if (!c) return false;
      var a = _read(); if (a.some(function (p) { return p.url === c; })) return false;
      var pu = _vfsurl.parse(c);
      var nm = (meta && meta.name) || (String(pu.path || c).replace(/\/+$/, "").split("/").pop()) || c;
      a.push({ url: c, name: nm, kind: (meta && meta.kind) || "file",
               host: pu.host, local: _vfsurl.isSelfHost(pu.host), at: Date.now() });
      _write(a); return true;
    }
    function remove(url) {
      var c = _canon(url); var a = _read().filter(function (p) { return p.url !== c; });
      _write(a); return true;
    }
    function rename(url, newName) {
      // Give a pin a custom display name (empty → reset to the basename). The URL
      // is unchanged — only the label the Workspace tab shows.
      var c = _canon(url); var a = _read(); var changed = false;
      a.forEach(function (p) {
        if (p.url === c) {
          if (newName && String(newName).trim()) { p.name = String(newName).trim().slice(0, 120); }
          else {
            try { var pu = _vfsurl.parse(c); p.name = (String(pu.path || c).replace(/\/+$/, "").split("/").pop()) || c; }
            catch (e) { p.name = c; }
          }
          changed = true;
        }
      });
      if (changed) _write(a);
      return changed;
    }
    function move(fromIdx, toIdx) {
      var a = _read(); if (fromIdx < 0 || fromIdx >= a.length) return;
      var it = a.splice(fromIdx, 1)[0]; toIdx = Math.max(0, Math.min(toIdx, a.length));
      a.splice(toIdx, 0, it); _write(a);
    }
    function clear() { _write([]); }
    return { list: list, has: has, add: add, remove: remove, rename: rename, move: move, clear: clear };
  })();

  // GITLAB LINKED REPOS — persisted list of GitLab repo URLs pinned as VIRTUAL
  // FOLDERS in the Workspace tree. Each link: {url, name}. On expand the tree
  // lists the repo via /v1/ws/gitlab/tree; on a file click it fetches+caches via
  // /v1/ws/gitlab/fetch and previews from the local cache. Persisted per
  // connection scope (same key scheme as _favorites). Pure data layer.
  // GitLab links are PERSISTED in the workspace VFS DB (vfs_nodedb) via the
  // /v1/ws/gitlab/link|links|unlink routes — NOT localStorage — so the mount
  // info lives with the workspace. We keep a small SYNC in-memory cache so the
  // (synchronous) tree builder can read it; refresh() reloads it from the DB.
  var _gitlabLinks = (function () {
    var _cache = [];
    var _loaded = false;
    function list() { return _cache.slice(); }
    function has(url) { var u = String(url || "").trim(); return _cache.some(function (l) { return l.url === u; }); }
    function refresh(cb) {
      jpost("/v1/ws/gitlab/links", {}).then(function (r) {
        var ll = (r && r.j && r.j.links) || [];
        _cache = ll; _loaded = true;
        // #16: the gitlab link set changed → drop the combined Browse-links cache
        // so a subsequent Browse rebuild re-fetches (sees the add/remove).
        try { if (typeof _browseLinks !== "undefined" && _browseLinks.invalidate) _browseLinks.invalidate(); } catch (e) {}
        if (typeof cb === "function") cb(_cache);
      }).catch(function () { if (typeof cb === "function") cb(_cache); });
    }
    function loaded() { return _loaded; }
    function add(url, dest, cb) {
      if (typeof dest === "function") { cb = dest; dest = ""; }
      // #6: dest may be a plain folder string (legacy) OR an options object
      // {dest, ref, path} so a mount can pin a BRANCH + root at a SUBPATH.
      var _dest = "", _ref = "", _subpath = "";
      if (dest && typeof dest === "object") {
        _dest = dest.dest || ""; _ref = dest.ref || ""; _subpath = dest.path || "";
      } else { _dest = dest || ""; }
      jpost("/v1/ws/gitlab/link", { url: String(url || "").trim(), dest: _dest,
                                    ref: _ref || undefined, path: _subpath || undefined }).then(function (r) {
        var ok = !!(r && r.j && r.j.ok);
        refresh(function () { if (typeof cb === "function") cb(ok, (r && r.j) || {}); });
      }).catch(function (e) { if (typeof cb === "function") cb(false, { error: e.message }); });
    }
    function remove(name, cb) {
      jpost("/v1/ws/gitlab/unlink", { name: name }).then(function () {
        refresh(function () { if (typeof cb === "function") cb(true); });
      }).catch(function () { if (typeof cb === "function") cb(false); });
    }
    return { list: list, has: has, add: add, remove: remove, refresh: refresh, loaded: loaded };
  })();

  // #16 LAZY/CACHED Browse endpoint links. The Browse tab needs the COMBINED
  // gitlab + gerrit link set to decide WHICH server roots to show — but it was
  // re-fetching both (/v1/ws/gitlab/links + /v1/ws/gerrit/links) on EVERY render
  // (tab-switch, SSH poll, connect/disconnect), even while every endpoint root
  // was collapsed and never touched. That's two network calls per render with no
  // user-visible change. Cache the combined list (in-memory + sessionStorage,
  // short TTL) so a re-render within the window reuses it → a fresh Browse render
  // issues only the ONE local-root list, zero endpoint calls. `peek()` returns
  // the cached array synchronously (or null when cold/stale) so the builder can
  // paint server roots immediately on a hit; `get()` resolves the cache on a hit
  // or fetches once on a miss; `invalidate()` drops it after a link add/remove.
  var _browseLinks = (function () {
    var TTL = 20000;                         // 20s — survives a poll/connect burst
    var SKEY = "remote-ws.browselinks";
    var _mem = null, _memAt = 0, _inflight = null;
    function _fresh(at) { return at && (Date.now() - at) < TTL; }
    function _readSession() {
      try {
        var raw = sessionStorage.getItem(SKEY); if (!raw) return null;
        var o = JSON.parse(raw);
        if (o && Array.isArray(o.links) && _fresh(o.t)) return o;
      } catch (e) {}
      return null;
    }
    function _writeSession(links) {
      try { sessionStorage.setItem(SKEY, JSON.stringify({ t: Date.now(), links: links })); } catch (e) {}
    }
    // Synchronous best-effort: in-memory first, then a fresh sessionStorage copy.
    // Returns a links array (gitlab+gerrit, each tagged .kind) or null if cold.
    function peek() {
      if (_mem && _fresh(_memAt)) return _mem.slice();
      var s = _readSession();
      if (s) { _mem = s.links; _memAt = s.t; return _mem.slice(); }
      return null;
    }
    function _fetch() {
      return Promise.all([
        jpost("/v1/ws/gitlab/links", {}).then(function (r) { return ((r && r.j && r.j.links) || []).map(function (l) { l.kind = "gitlab"; return l; }); }).catch(function () { return []; }),
        jpost("/v1/ws/gerrit/links", {}).then(function (r) { return ((r && r.j && r.j.links) || []).map(function (l) { l.kind = "gerrit"; return l; }); }).catch(function () { return []; })
      ]).then(function (both) {
        var links = both[0].concat(both[1]);
        _mem = links; _memAt = Date.now(); _writeSession(links);
        return links.slice();
      });
    }
    // Resolve fresh cache on a hit; otherwise fetch once (coalesced).
    function get() {
      var p = peek(); if (p) return Promise.resolve(p);
      if (_inflight) return _inflight;
      _inflight = _fetch().then(function (v) { _inflight = null; return v; },
                               function (e) { _inflight = null; throw e; });
      return _inflight;
    }
    // Drop the cache (call after a link add/remove so the next render re-fetches).
    function invalidate() { _mem = null; _memAt = 0; try { sessionStorage.removeItem(SKEY); } catch (e) {} }
    return { peek: peek, get: get, invalidate: invalidate };
  })();

  // #17: per-HOST GitLab projects-list cache (sessionStorage, short TTL). The
  // Browse GitLab server root enumerates /v1/ws/gitlab/projects on first expand
  // and again on every tree rebuild (connect/account-change nulls the in-memory
  // _projPromise memo), re-hitting the auth proxy each time. Persisting the list
  // per host for a short window lets a rebuild within it reuse the result with no
  // network. get(host) resolves cached-or-fetches; invalidate() drops on demand.
  var _glProjects = (function () {
    var TTL = 60000;                         // 1 min — projects change rarely
    function _skey(host) { return "remote-ws.glproj." + String(host || ""); }
    function peek(host) {
      try {
        var raw = sessionStorage.getItem(_skey(host)); if (!raw) return null;
        var o = JSON.parse(raw);
        if (o && Array.isArray(o.projects) && o.t && (Date.now() - o.t) < TTL) return o.projects;
      } catch (e) {}
      return null;
    }
    function get(host) {
      var p = peek(host);
      if (p) return Promise.resolve(p);
      return fetch(BASE + "/v1/ws/gitlab/projects", { method: "POST", credentials: "same-origin",
          headers: { "Content-Type": "application/json" }, body: JSON.stringify({ host: host, membership: true }) })
        .then(function (r) { return r.ok ? r.json() : { projects: [] }; })
        .catch(function () { return { projects: [] }; })
        .then(function (j) {
          var projs = (j && j.projects) || [];
          try { sessionStorage.setItem(_skey(host), JSON.stringify({ t: Date.now(), projects: projs })); } catch (e) {}
          return projs;
        });
    }
    function invalidate(host) {
      try {
        if (host) { sessionStorage.removeItem(_skey(host)); return; }
        for (var i = sessionStorage.length - 1; i >= 0; i--) {
          var k = sessionStorage.key(i);
          if (k && k.indexOf("remote-ws.glproj.") === 0) sessionStorage.removeItem(k);
        }
      } catch (e) {}
    }
    return { peek: peek, get: get, invalidate: invalidate };
  })();

  // ACCOUNTS (#7): a small sync cache of the saved typed accounts (ssh/site/
  // gitlab) from /v1/ws/accounts, so UI consumers (the connect profile picker,
  // the GitLab server datalist) can OFFER saved accounts without each
  // re-fetching. Refreshed on demand (after the Accounts tab edits, and lazily
  // on first use). Secrets are never present here (the API masks them).
  var _accounts = (function () {
    var _cache = [];
    var _loaded = false;
    function list(kind) { return kind ? _cache.filter(function (a) { return a.kind === kind; }) : _cache.slice(); }
    function loaded() { return _loaded; }
    function refresh(cb) {
      jget("/v1/ws/accounts").then(function (r) {
        _cache = (r && r.j && r.j.accounts) || [];
        _loaded = true;
        if (typeof cb === "function") cb(_cache);
      }).catch(function () { if (typeof cb === "function") cb(_cache); });
    }
    return { list: list, loaded: loaded, refresh: refresh };
  })();
  // Saved SSH hosts known to platform/auth_ssh (its host_list registry) — a SYNC
  // cache (mirrors _accounts) so _buildBrowseRoots can list them under the
  // VFS.Transport > ssh category without an async hop. Fed by a cross-app call to
  // auth_ssh.host_list (a HOST-ROOT op, so a BARE origin-relative fetch — NOT
  // jpost, which would reparent it under the workspace mount → 405). Secrets are
  // never present. Best-effort; empty on failure.
  var _authSshHosts = (function () {
    var _cache = [];
    var _loaded = false;
    function list() { return _cache.slice(); }
    function loaded() { return _loaded; }
    function refresh(cb) {
      try {
        fetch("/v1/apps/platform/auth_ssh/host_list", {
          method: "POST", credentials: "same-origin",
          headers: { "Content-Type": "application/json" }, body: "{}" })
          .then(function (r) { return r.ok ? r.json() : { hosts: [] }; })
          .then(function (j) { _cache = (j && j.hosts) || []; _loaded = true; if (typeof cb === "function") cb(_cache); })
          .catch(function () { _loaded = true; if (typeof cb === "function") cb(_cache); });
      } catch (e) { if (typeof cb === "function") cb(_cache); }
    }
    return { list: list, loaded: loaded, refresh: refresh };
  })();
  try { state._authSshHosts = _authSshHosts; } catch (e) {}
  // the change on their next open. Defined here (shared scope) so 65_content2's
  // Accounts section can call it. Best-effort.
  function _refreshAccountConsumers() { try { _accounts.refresh(); } catch (e) {} try { _authSshHosts.refresh(); } catch (e) {} }

  // HISTORY — a bounded list of recently OPENED files (most-recent first), fed by
  // _rememberVisited on every preview. Distinct from Workspace (favorites, curated
  // pins) + Opened (currently-open tabs): History is the trail of what you've
  // looked at. Canonical-vfs keyed (dedup → move to front), capped, per scope.
  var _history = (function () {
    var MAX = 200;
    function _key() { return "remote_ws.history." + ((typeof _connScope === "function") ? _connScope() : "x"); }
    function _read() { try { var a = JSON.parse(localStorage.getItem(_key()) || "[]"); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
    function _write(a) { try { localStorage.setItem(_key(), JSON.stringify(a.slice(0, MAX))); } catch (e) {} }
    function _canon(url) { try { return _vfsurl.toVfs(url); } catch (e) { return String(url || ""); } }
    function list() { return _read(); }
    function push(url, meta) {
      var c = _canon(url); if (!c) return;
      if (/getting-started\.htm/.test(c)) return;   // don't log the intro doc
      var a = _read().filter(function (e) { return e.url !== c; });   // dedup
      var pu = _vfsurl.parse(c);
      var nm = (meta && meta.name) || (String(pu.path || c).replace(/\/+$/, "").split("/").pop()) || c;
      a.unshift({ url: c, name: nm, host: pu.host, local: _vfsurl.isSelfHost(pu.host), at: Date.now() });
      _write(a);
    }
    function remove(url) { var c = _canon(url); _write(_read().filter(function (e) { return e.url !== c; })); }
    function clear() { _write([]); }
    return { list: list, push: push, remove: remove, clear: clear };
  })();

