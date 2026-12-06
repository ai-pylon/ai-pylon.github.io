  function _clearRouteParam(routeId, routeKey) {
    try {
      if (window.AppUIRouter && window.AppUIRouter.create) {
        window.AppUIRouter.create(routeId).set(routeKey, "", { replace: true, silent: true });
      }
      // Always also strip BOTH the verbose param AND the SHORT alias from the
      // address bar — AppUIRouter clears route state but leaves the short
      // ?lpath=/?wpath= alias in the URL, so a stale lpath lingered after the
      // workspace file (wpath) became the active deep-link.
      var url = new URL(window.location.href);
      url.searchParams.delete("appui." + routeId + "." + routeKey);
      url.searchParams.delete(routeKey);   // the short alias (lpath / wpath)
      history.replaceState(history.state, "", url.pathname + (url.search || "") + url.hash);
    } catch (e) { /* best-effort */ }
  }
  var _routeClearArmed = false;   // armed after the initial restore settles
  function _clearOtherRoute(active) {
    // No-op: deep-linking is now a single canonical ?vfs= param (no wpath/lpath
    // sibling to clear). previewFile owns the URL.
  }
  // The deep-link is a single canonical ?vfs= param; there is no verbose↔short
  // route-alias rewriting anymore (AppUI route-writing is OFF for this page).
  function _normalizeUrlToShort() { /* no-op: single ?vfs= param, nothing to shorten */ }
  // On load, the single canonical ?vfs= deep-link is read directly (see
  // _openDeepLink); there is no verbose↔short alias machinery anymore.
  (function _resolveLoadRoute() {
    if (window.__rwsRouteResolved) { _routeClearArmed = true; return; }
    window.__rwsRouteResolved = true;
    // Deep-linking is a single canonical ?vfs= param now — no wpath/lpath sibling
    // resolution needed.
    setTimeout(function () { _routeClearArmed = true; }, 2500);
  })();

  // --- URL-param → DOM field routing (uses the shared AppUIUrlFields) --------
  // The generic "param name IS the field id/selector" router now lives in the
  // AppUI framework (pylon/appui/src/runtime/url-fields.js → window.AppUIUrlFields).
  // Here we only supply remote_ws's CONFIG: friendly aliases (so plain-md +
  // arguments drives the convert without frontmatter), reserved names, and an
  // onSet hook that stashes the chosen template for the previewer. A tiny
  // fallback keeps the page working if the framework module isn't vendored yet.
  var URL_PARAM_RESERVED = { user: 1, f: 1, wpath: 1, lpath: 1, focus: 1 };
  var URL_PARAM_ALIASES = {
    show_hidden: "#ws-opt-hidden",
    previewer: "#ws-prevsel",
    layout: "#ws-layout",
    // Naming convention: a dedicated element id=template_file makes
    // ?template_file= work by plain id-resolution; `template` is a friendly alias.
    template_file: "#template_file",
    template: "#template_file"
  };
  // Stash the chosen template so the previewer can read it even before any
  // #template_file element exists (so ?template_file= works on first paint).
  function _onSetField(name, value /*, el */) {
    if (name === "template_file" || name === "template") {
      try { state._tmplArg = value || null; } catch (e) {}
    }
  }
  function _urlFieldOpts(root) {
    return { aliases: URL_PARAM_ALIASES, reserved: URL_PARAM_RESERVED,
             root: root || document, onSet: _onSetField };
  }
  // Fetch the Common sysdoc templates (.pptx/.docx) for the template dropdown.
  // Cached after the first fetch. cb receives [{value,label}] (blank-first).
  var _tmplChoiceCache = null;
  function _listCommonTemplates(cb) {
    if (_tmplChoiceCache) { cb(_tmplChoiceCache); return; }
    var blank = [{ value: "", label: "(none — use frontmatter / default)" }];
    try {
      var _shc = String((state && state.selfEndpoint) || "http://localhost");
      jpostDedup("/v1/vfs/list", { url: "vfs://" + _shc + "/common/sysdoc_editor/templates/" }).then(function (r) {
        var out = blank.slice();
        var ents = (r && r.j && r.j.entries) || [];
        ents.forEach(function (e) {
          if (e.kind !== "dir" && /\.(pptx?|docx?)$/i.test(e.name || "")) {
            out.push({ value: e.name, label: e.name });
          }
        });
        _tmplChoiceCache = out;
        cb(out);
      }).catch(function () { cb(blank); });
    } catch (e) { cb(blank); }
  }
  // Read / write a plain query param (shared-link friendly). _setUrlParam uses
  // replaceState (no history spam) and deletes the key when the value is blank.
  function _urlParam(name) {
    try { return new URLSearchParams(window.location.search).get(name); } catch (e) { return null; }
  }
  function _setUrlParam(name, value) {
    try {
      var u = new URL(window.location.href);
      if (value == null || value === "") u.searchParams.delete(name);
      else u.searchParams.set(name, String(value));
      history.replaceState(history.state, "", u.pathname + (u.search || "") + u.hash);
    } catch (e) { /* best-effort */ }
  }
  // ---- ?ws= deep-link: NAME/id/path → canonical workspace PATH -------------
  // The ?ws= param is a shareable workspace link. v1 accepted a workspace NAME
  // (e.g. ?ws=RRP); we keep that AND accept an id or a full path. A name/id is
  // resolved against the registry (state._wsRegistry: [{id,name,path}]) to the
  // real path that /v1/ws/workspace/set needs. A value that already looks like a
  // path (has a / or \) is returned as-is. Returns "" if unresolvable.
  function _resolveWsParam(value) {
    var v = String(value || "").trim();
    if (!v) return "";
    var reg = (state._wsRegistry && state._wsRegistry.length) ? state._wsRegistry : [];
    var norm = function (s) { return String(s || "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase(); };
    // 1) exact id match
    var hit = reg.filter(function (w) { return String(w.id) === v; })[0];
    // 2) case-insensitive NAME match (the v1-style ?ws=RRP)
    if (!hit) hit = reg.filter(function (w) { return String(w.name || "").toLowerCase() === v.toLowerCase(); })[0];
    // 3) path match (full path, any slash flavor)
    if (!hit) hit = reg.filter(function (w) { return norm(w.path) === norm(v); })[0];
    if (hit) return String(hit.path || "");
    // 4) looks like a path already → use verbatim (lets a bare path still work
    //    even before the registry has loaded).
    if (v.indexOf("/") >= 0 || v.indexOf("\\") >= 0) return v;
    return "";   // a bare name with no registry hit yet
  }
  // The nicest ?ws= VALUE for a given active path: the registered NAME when the
  // path is a named workspace (clean, shareable, machine-independent), else the
  // path. So switching to the "RRP" workspace writes ?ws=RRP, not a C:\… path.
  function _wsParamFor(path) {
    var p = String(path || "");
    if (!p) return "";
    var reg = (state._wsRegistry && state._wsRegistry.length) ? state._wsRegistry : [];
    var norm = function (s) { return String(s || "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase(); };
    var hit = reg.filter(function (w) { return norm(w.path) === norm(p); })[0];
    return (hit && hit.name) ? String(hit.name) : p;
  }
  // The chosen template value (element → stash → raw URL), sent as the convert
  // `template` arg so a PLAIN md (no frontmatter) renders against it.
  function _urlTemplate() {
    // URL ARGUMENT FIRST (most authoritative for a shared link): read
    // ?template_file= / ?template= directly. The early-init capture (state.
    // _tmplArg, set before the address bar is rewritten) is the fallback for
    // when the page has since stripped the param from the URL. Then the explicit
    // dropdown element, then the persisted previewer option.
    try {
      var q = new URLSearchParams(window.location.search);
      var qt = q.get("template_file") || q.get("template");
      if (qt) { state._tmplArg = qt; return qt; }
    } catch (e) {}
    if (state._tmplArg) return state._tmplArg;
    try { var el = document.getElementById("template_file"); if (el && el.value) return el.value; } catch (e) {}
    // Persisted sysdoc template option (set via the Preview settings → Rendering
    // options tab) survives a reload / dialog close.
    try { var po = _previewerOpts("sysdoc"); if (po && po.template_file) return po.template_file; } catch (e) {}
    return null;
  }
  function initUrlParamFields() {
    if (window.AppUIUrlFields && AppUIUrlFields.init) {
      try { return AppUIUrlFields.init(_urlFieldOpts(document)); } catch (e) {}
    }
    // Fallback (framework module absent): stash template args so the previewer
    // still works; non-template field prefill is skipped.
    try {
      new URLSearchParams(window.location.search).forEach(function (v, n) { _onSetField(n, v); });
    } catch (e) {}
  }
  window.RemoteWsUrlFields = {
    apply: function (root) { return window.AppUIUrlFields ? AppUIUrlFields.apply(_urlFieldOpts(root)) : []; },
    set: function (n, v, root) { return window.AppUIUrlFields ? AppUIUrlFields.set(n, v, _urlFieldOpts(root)) : false; },
    init: initUrlParamFields
  };

  function openRemoteFile(path, options) {
    var name = path.split("/").pop() || path;
    // PREVIEW ONLY — no implicit state.attached (see attachFile). Attaching to
    // chat is explicit via the 📎 menu.
    previewFile(name, path, options);
  }
  function loadDir(container, path, depth) {
    if (depth === 0) container.innerHTML = '<div class="ws-hint" style="padding:8px">Listing…</div>';
    jpostDedup("/v1/vfs/list", { url: sshUrl(path) }).then(function (r) {
      if (depth === 0) container.innerHTML = "";
      if (!r.ok || !r.j.ok) {
        var m = (r.j && r.j.need_cred) ? "Connect to browse the remote." : ((r.j && r.j.error) || "error");
        if (depth === 0) container.innerHTML = '<div class="ws-hint" style="padding:8px;color:var(--color-danger,#ed4245)">' + esc(m) + '</div>';
        return;
      }
      (r.j.entries || []).forEach(function (en) { container.appendChild(node(path, en, depth)); });
    });
  }
  function node(parent, en, depth) {
    var row = document.createElement("div");
    row.className = "ws-node"; row.style.paddingLeft = (6 + depth * 14) + "px";
    var full = parent.replace(/\/$/, "") + "/" + en.name;
    var icon = en.kind === "dir" ? "📁 " : "📄 ";
    row.innerHTML = '<span style="flex:1">' + icon + esc(en.name) + '</span>' +
      '<button class="ai-btn ws-add" title="Add to Workspace" style="font-size:10px;padding:0 6px">+</button>';
    row.querySelector(".ws-add").onclick = function (e) { e.stopPropagation(); addToWorkspace(full, en.kind); };
    if (en.kind === "dir") {
      var open = false, child = null;
      row.querySelector("span").onclick = function (e) {
        e.stopPropagation();
        if (open) { if (child) child.style.display = child.style.display === "none" ? "" : "none"; return; }
        open = true; child = document.createElement("div"); row.after(child); loadDir(child, full, depth + 1);
      };
    } else {
      row.querySelector("span").onclick = function (e) { e.stopPropagation(); attachFile(en, full); };
    }
    return row;
  }

