  // One listing source for trees, previews and destination pickers. Keep raw
  // Responses private: each consumer receives a clone before applying overlays.
  var _vfsRequestCache = null;
  function _clearVfsRequests(dir) {
    if (!_vfsRequestCache) return;
    if (!dir) { _vfsRequestCache.clear(); return; }
    var changed = String(dir).replace(/\/+$/, '').toLowerCase();
    _vfsRequestCache.clearWhere(function (key) {
      var listed = String(JSON.parse(key)[3].url || '').replace(/\/+$/, '').toLowerCase();
      return listed === changed || changed.indexOf(listed + '/') === 0;
    });
  }
  function _copyPayload(value) { return typeof structuredClone === 'function' ? structuredClone(value) : JSON.parse(JSON.stringify(value)); }
  function _vfsListFetch(url, options) {
    if (!_vfsRequestCache) {
      _vfsRequestCache = window.AppUIAsyncCache.create({ ttlMs: 10000, maxEntries: 128, maxBytes: 8 * 1024 * 1024,
        sizeOf: function (r) { return r.bytes; },
        cacheIf: function (r) { return r.cacheable; } });
    }
    var body = JSON.parse(options.body || "{}");
    var canonical = {};
    Object.keys(body).sort().forEach(function (k) { canonical[k] = body[k]; });
    if (typeof _vfsurl === 'object' && _vfsurl.toVfs) canonical.url = _vfsurl.toVfs(body.url);
    if (/^vfs:\/\/[a-z]:\//i.test(canonical.url || '')) canonical.url = canonical.url.toLowerCase();
    if ((canonical.url || '').length > 8) canonical.url = canonical.url.replace(/\/+$/, '');
    // Keep an omitted limit distinct: the server can configure its default.
    canonical.limit = body.limit == null ? null : body.limit;
    canonical.offset = body.offset == null ? 0 : body.offset;
    canonical.compact = !!body.compact;
    canonical = Object.fromEntries(Object.keys(canonical).sort().map(function (k) { return [k, canonical[k]]; }));
    var scope = typeof workspaceRoot === "function" ? workspaceRoot() : "";
    var identity = typeof state === "object" ? [state.user, state.host] : [];
    var key = JSON.stringify([url, scope, identity, canonical, options.headers || {}]);
    return _vfsRequestCache.get(key, function () {
      return fetch(url, options).then(function (r) {
        return r.json().then(function (j) {
          return { payload: j, ok: r.ok, status: r.status, bytes: JSON.stringify(j).length * 2,
            cacheable: r.ok && j.ok !== false && !j.unavailable && !j.need_cred };
        });
      });
    }).then(function (entry) {
      function response() { return {ok: entry.ok, status: entry.status, json: function () { return Promise.resolve(_copyPayload(entry.payload)); }, clone: response}; }
      return response();
    });
  }
  var _wsBootstrapCache = null;
  var _WS_BOOT_PATHS = ['/v1/ws/workspace/registry', '/v1/ws/workspace/list', '/v1/ws/sources',
    '/v1/ws/gitlab/links', '/v1/preview/manifest', '/v1/plugins/manifest', '/v1/ws/previewer-overrides'];
  function _clearWsBootstrap() { if (_wsBootstrapCache) _wsBootstrapCache.clear(); }
  var _bootstrapReconcile = null;
  function _reconcileWsBootstrap() {
    if (_bootstrapReconcile) return _bootstrapReconcile;
    _clearWsBootstrap();
    _bootstrapReconcile = _wsBootstrap().then(function () {
      if (typeof _loadServerPreviewers === 'function') _loadServerPreviewers();
      if (typeof _loadServerManifests === 'function') _loadServerManifests();
      if (typeof renderWorkspace === 'function' && state._wsHost) { state._wsFeShape = null; renderWorkspace(state._wsHost); }
    }).catch(function () {}).finally(function () { _bootstrapReconcile = null; });
    return _bootstrapReconcile;
  }
  if (typeof document !== 'undefined') {
    var _bootstrapHiddenAt = 0;
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) _bootstrapHiddenAt = Date.now();
      else if (_bootstrapHiddenAt && Date.now() - _bootstrapHiddenAt > 60000) { _bootstrapHiddenAt = 0; _reconcileWsBootstrap(); }
    });
  }
  function _storeWsBootstrap(key, value) {
    try {
      var prefix = 'ws.bootstrap.', now = Date.now(), rows = [];
      for (var i = 0; i < sessionStorage.length; i++) {
        var name = sessionStorage.key(i);
        if (name && name.indexOf(prefix) === 0) rows.push(name);
      }
      rows.forEach(function (name) {
        try { var saved = JSON.parse(sessionStorage.getItem(name)); if (!saved.at || now - saved.at > 1800000) sessionStorage.removeItem(name); }
        catch (_) { sessionStorage.removeItem(name); }
      });
      rows = rows.filter(function (name) { return name !== prefix + key && sessionStorage.getItem(name); });
      rows.sort(function (a, b) { return JSON.parse(sessionStorage.getItem(a)).at - JSON.parse(sessionStorage.getItem(b)).at; });
      while (rows.length >= 4) sessionStorage.removeItem(rows.shift());
      var data = JSON.stringify(Object.assign({at: now}, value));
      try { sessionStorage.setItem(prefix + key, data); }
      catch (_) { rows.forEach(function (name) { sessionStorage.removeItem(name); }); sessionStorage.setItem(prefix + key, data); }
    } catch (_) {} // Storage denial never blocks the current request.
  }
  async function _fetchWsBootstrap(headers) {
    for (var attempt = 0; attempt < 2; attempt++) {
      var ctl = typeof AbortController === 'function' ? new AbortController() : null, timer;
      try {
        return await Promise.race([
          fetch(api('/v1/ws/bootstrap'), {credentials: 'same-origin', headers: headers, signal: ctl && ctl.signal}).then(async function (r) {
            if (r.status >= 500) throw new Error('Workspace bootstrap ' + r.status);
            if (!r.ok || r.status === 304) return r;
            var body = await r.json();
            return {ok: r.ok, status: r.status, headers: r.headers, json: function () { return Promise.resolve(body); }};
          }),
          new Promise(function (_, reject) { timer = setTimeout(function () { if (ctl) ctl.abort(); reject(new Error('Bootstrap timeout')); }, 15000); })
        ]);
      } catch (error) { if (attempt) throw error; }
      finally { clearTimeout(timer); }
    }
  }
  function _wsBootstrap() {
    if (!window.AppUIAsyncCache) return Promise.resolve(window.AppUIReady).then(function () {
      if (!window.AppUIAsyncCache) throw new Error('AppUI cache unavailable');
      return _wsBootstrap();
    });
    if (!_wsBootstrapCache) _wsBootstrapCache = window.AppUIAsyncCache.create({ttlMs: 300000, maxEntries: 4,
      cacheIf: function (j) { return j && j.ok && Object.keys(j.entries || {}).every(function (p) { return j.entries[p].status < 500; }); }});
    var identity = typeof state === 'object' ? [state.user, state.host, typeof workspaceRoot === 'function' ? workspaceRoot() : ''] : [];
    var key = JSON.stringify([api('/v1/ws/bootstrap'), identity]);
    return _wsBootstrapCache.get(key, function () {
      var stored = null;
      try { stored = JSON.parse(sessionStorage.getItem('ws.bootstrap.' + key) || 'null'); } catch (_) {}
      if (stored && stored.at && Date.now() - stored.at > 1800000) stored = null;
      return _fetchWsBootstrap(stored && stored.etag ? {'If-None-Match': stored.etag} : {})
        .then(function (r) {
          if (r.status === 304 && stored) return stored.body;
          if (!r.ok) throw new Error('Workspace bootstrap ' + r.status);
          return r.json().then(function (body) {
            _storeWsBootstrap(key, {etag: r.headers.get('ETag'), body: body});
            return body;
          });
        });
    });
  }
  function jget(p) {
    if (_WS_BOOT_PATHS.indexOf(p) >= 0) {
      return _wsBootstrap().then(function (body) {
        var entry = body.entries[p];
        return {ok: entry.status >= 200 && entry.status < 300, status: entry.status, j: JSON.parse(JSON.stringify(entry.j))};
      }).catch(function () { return jgetT(p, 5000); });
    }
    return _jgetDirect(p);
  }
  function _jgetDirect(p) { return fetch(api(p), { credentials: "same-origin" }).then(r => r.json().then(j => ({ ok: r.ok, status: r.status, j }))); }
  // Timeout-bounded GET — so a slow/hung backend route (e.g. /v1/ws/status while
  // the remote SSH is degraded) can NEVER hang the UI. Resolves to a synthetic
  // {ok:false, status:0, timedOut:true} if it exceeds ``ms``.
  function jgetT(p, ms) {
    var ctl = (typeof AbortController !== "undefined") ? new AbortController() : null;
    var to = setTimeout(function () { try { ctl && ctl.abort(); } catch (e) {} }, ms || 2500);
    var opt = { credentials: "same-origin" };
    if (ctl) opt.signal = ctl.signal;
    return fetch(api(p), opt)
      .then(function (r) { return r.json().then(function (j) { clearTimeout(to); return { ok: r.ok, status: r.status, j: j }; }); })
      .catch(function () { clearTimeout(to); return { ok: false, status: 0, j: {}, timedOut: true }; });
  }
  function jpost(p, b) {
    if (p === '/v1/ws/gitlab/links') return jget(p);
    var send = p === "/v1/vfs/list" ? _vfsListFetch : fetch;
    if (/^\/v1\/vfs\/(write|mkdir|delete|rename|copy|move|upload)/.test(p)) {
      var targets = b && [b.url, b.to].filter(function (url) { return typeof url === 'string' && /^vfs:\/\//.test(url); });
      if (targets && targets.length) targets.forEach(function (url) { _clearVfsRequests(typeof _vfsurl === 'object' ? _vfsurl.toVfs(url) : url); });
      else _clearVfsRequests();
    }
    return send(api(p), { method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify(b || {}) })
      .then(r => r.json().then(j => {
        if (r.ok && /^\/v1\/ws\/(workspace|set-workspace|add-source|gitlab|mount|previewer-overrides)/.test(p)) _clearWsBootstrap();
        return { ok: r.ok, status: r.status, j };
      }));
  }
  // PROVIDERS_NEXT #11: a provider's RECOVERY offer. A failed read / listing may carry `prepare`
  // {app, op, args, label, confirm} (file/git: "repo X is not cloned here - clone <url>?"). Offer it as a
  // button; it runs ONLY after the user confirms (never silently), then `onDone` retries the view.
  function _wsPrepareOffer(host, j, onDone) {
    var pr = j && j.prepare;
    if (!host || !pr || typeof pr !== "object" || !pr.app || !pr.op) return false;
    var box = document.createElement("div");
    box.style.cssText = "padding:0 12px 12px;display:flex;gap:8px;align-items:center";
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn";
    btn.setAttribute("data-ws-prepare", pr.app + "." + pr.op);
    btn.textContent = pr.label || ("Run " + pr.app + "." + pr.op);
    var note = document.createElement("span");
    note.className = "ws-hint";
    box.appendChild(btn); box.appendChild(note);
    host.appendChild(box);
    function run() {
      btn.disabled = true;
      note.textContent = "working… (" + pr.app + "." + pr.op + ")";
      fetch("/v1/apps/" + pr.app + "/" + pr.op, { method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.assign({}, pr.args || {}, pr.confirm ? { confirm: true } : {})) })
        .then(function (r) { return r.json(); })
        .then(function (r) {
          if (r && r.ok && !r.dry_run) { note.textContent = "done"; if (typeof onDone === "function") onDone(r); }
          else { btn.disabled = false; note.textContent = "failed: " + ((r && (r.error || r._error)) || "no result"); }
        }, function (e) { btn.disabled = false; note.textContent = "failed: " + e; });
    }
    btn.onclick = function () {
      var q = (pr.label || (pr.app + "." + pr.op)) + "?";
      if (window.AppUIDialog && typeof AppUIDialog.confirm === "function") AppUIDialog.confirm(q, run);
      else if (window.confirm(q)) run();
    };
    return true;
  }
  // #16: SHARED "sign-in needed" affordance. Many borrowed surfaces (cpistore,
  // confluence, graph, gitlab) return a standard { need_cred:true, product:"…" }
  // (and/or needs_login) when they can't act for lack of a credential. Instead of
  // each surface rendering its own error text, this turns that result into ONE
  // consistent inline banner with a one-click "Sign in / open Credentials" action
  // that deep-links to the Credential app (optionally pre-filtered to the
  // product). `res` is the op result; returns an HTMLElement or null (not a
  // need_cred result). `onDone` (optional) is called after the user opens the
  // credential app, so a caller can offer a "retry" once they return.
  function needCredBanner(res, opts) {
    opts = opts || {};
    var need = res && (res.need_cred || res.needs_login
                       || (res.category === "unavailable" && res.product));
    if (!need) return null;
    var product = (res && res.product) || opts.product || "";
    var msg = (res && (res._error || res.error)) || "Sign in to use this.";
    var el = document.createElement("div");
    el.className = "ws-needcred";
    el.setAttribute("style",
      "margin:8px 0;padding:10px 12px;border:1px solid var(--color-warning,#e0a500);" +
      "border-radius:8px;background:rgba(224,165,0,0.08);font-size:13px;" +
      "display:flex;align-items:center;gap:10px;justify-content:space-between");
    var txt = document.createElement("span");
    txt.textContent = "🔑 " + msg;
    var btn = document.createElement("button");
    btn.textContent = "Sign in…";
    btn.setAttribute("style", "white-space:nowrap;cursor:pointer");
    btn.addEventListener("click", function () {
      var u = "/apps/platform/credential/" + (product ? ("?product=" + encodeURIComponent(product)) : "");
      try { window.open(u, "_blank", "noopener"); } catch (e) { location.href = u; }
      if (typeof opts.onDone === "function") { try { opts.onDone(); } catch (e) {} }
    });
    el.appendChild(txt); el.appendChild(btn);
    return el;
  }
  try { window.AppUINeedCred = needCredBanner; } catch (e) {}
  // Ensure an SSH SESSION is staged for the host of a ``vfs://ssh://host/…`` url
  // BEFORE a remote read/list — so a COLD DEEP-LINK to a remote folder/file
  // doesn't fail with "no credential for user@host" (the reported bug). Fires
  // ONE /v1/connect {host} (the server auto-detects the key from ~/.ssh/config
  // IdentityFile + User, same as the Endpoint tab's auto-connect); deduped per
  // host so a burst of opens shares one connect. Resolves true once a session is
  // (now) available, false if it can't be staged. A non-ssh url resolves true
  // immediately (nothing to stage). Best-effort; never throws.
  var _sshEnsureInflight = {};   // host(lower) -> Promise<bool>
  var _sshEnsureOk = {};         // host(lower) -> true once staged
  function _ensureSshSession(url) {
    try {
      var u = String(url || "");
      var m = /^(?:vfs:\/\/)?ssh:\/\/([^/]+)/i.exec(u);
      if (!m) return Promise.resolve(true);          // not an ssh url → nothing to stage
      var host = (m[1] || "").toLowerCase();
      if (!host) return Promise.resolve(true);
      if (_sshEnsureOk[host]) return Promise.resolve(true);
      if (_sshEnsureInflight[host]) return _sshEnsureInflight[host];
      // Send ONLY the host — let the server resolve the User from ~/.ssh/config
      // (the remote host → user1). Do NOT pass state.user: it can be a stale/placeholder
      // identity (e.g. "testuser") that doesn't match the host's real SSH user,
      // which made /v1/connect 401 "authentication failed". The server's config
      // auto-detect is the correct source for an auto-connect.
      var body = { host: host };
      var p = fetch(BASE + "/v1/connect", { method: "POST", credentials: "same-origin",
          headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
        .then(function (r) { return r.ok ? r.json() : { ok: false }; })
        .then(function (j) {
          var ok = !!(j && (j.ok || j.connected || j.user));
          if (ok) _sshEnsureOk[host] = true;
          delete _sshEnsureInflight[host];
          return ok;
        })
        .catch(function () { delete _sshEnsureInflight[host]; return false; });
      _sshEnsureInflight[host] = p;
      return p;
    } catch (e) { return Promise.resolve(false); }
  }
