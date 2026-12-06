  // ===== SERVER-MANIFEST MERGE (all plugin registries) ======================
  // Fetch each registry's server-declared manifest (GET /v1/<name>/manifest) and
  // register the entries over the FE built-ins — the SAME API-driven extension
  // path previewers already use, generalized to sources/mounts/open-with/
  // diagrams/exports. Runs ONCE, late (every RemoteWs* global is defined by now),
  // best-effort + non-blocking: a missing endpoint / empty list just leaves the
  // built-ins. Each server entry is a JSON manifest; executable bits (render/run/
  // serialize) are NOT shipped — the FE binds them by id (an entry may carry a
  // `kind` alias to a built-in impl, resolved per-registry at use time).
  function _loadServerManifests() {
    var specs = [
      { path: "/v1/mounts/manifest",   key: "mounts",   reg: "RemoteWsMounts" },
      { path: "/v1/sources/manifest",  key: "sources",  reg: "RemoteWsSources" },
      { path: "/v1/openwith/manifest", key: "actions",  reg: "RemoteWsOpenWith" },
      { path: "/v1/diagrams/manifest", key: "diagrams", reg: "RemoteWsDiagrams" },
      { path: "/v1/exports/manifest",  key: "exports",  reg: "RemoteWsExports" }
    ];
    function _apply(spec, items) {
      var reg = window[spec.reg];
      if (!reg || typeof reg.register !== "function") return;
      (items || []).forEach(function (m) { try { reg.register(m); } catch (e) {} });
    }
    function _fetch(path) {
      return jget(path)
        .then(function (r) { return (r && r.ok) ? r.j : null; })
        .catch(function () { return null; });
    }
    // #39: prefer ONE aggregated endpoint so a page load makes a SINGLE request
    // instead of five. /v1/plugins/manifest returns {mounts,sources,actions,
    // diagrams,exports:[...]}. If it's absent (older server / 404 → null), fall
    // back to the per-registry fetches so nothing regresses.
    _fetch("/v1/plugins/manifest").then(function (agg) {
      if (agg && typeof agg === "object") {
        specs.forEach(function (s) { _apply(s, agg[s.key] || []); });
        try { _applySite(agg.site || {}); } catch (e) {}
        try { _applySiteKinds(agg.kinds || []); } catch (e) {}
        try { _loadPageModules(agg.page_modules || []); } catch (e) {}
        return;
      }
      // Fallback: individual endpoints (best-effort, non-blocking).
      specs.forEach(function (s) {
        _fetch(s.path).then(function (j) { _apply(s, (j && (j[s.key] || j.items)) || []); });
      });
    });
  }
  // This site's page settings (the plugin manifest's `site`): fpt_base, gitlab_host, cred_sites, cred_site_urls,
  // issue_report_url, ... Read through state.siteSettings.
  function _applySite(s) {
    state.siteSettings = (s && typeof s === "object") ? s : {};
    if (state.siteSettings.fpt_base) _FPT_BASE_DEFAULT = String(state.siteSettings.fpt_base).replace(/\/+$/, "");
  }
  // Page extension point for the page modules app packs contribute (plugin manifest `page_modules`, served by
  // /v1/ws/page-modules/<name>): a module calls WorkspaceExt.register({chatBackend: {...}}) and may use
  // WorkspaceExt.api (the page's helpers).
  try {
    window.WorkspaceExt = window.WorkspaceExt || {
      chatBackend: null,
      api: { jget: jget, jpost: jpost, esc: esc, status: status, state: state, ls: _ls, dlgOpen: _dlgOpen },
      register: function (ext) { if (ext && ext.chatBackend) this.chatBackend = ext.chatBackend; }
    };
  } catch (e) {}
  // Once per page: the manifests reload on reconnect and on watch refreshes, a module registers once.
  var _pageModulesLoaded = {};
  function _loadPageModules(list) {
    (list || []).forEach(function (m) {
      if (!m || !m.src || _pageModulesLoaded[m.src]) return;
      _pageModulesLoaded[m.src] = true;
      try { var s = document.createElement("script"); s.src = api(m.src); s.async = false; document.head.appendChild(s); } catch (e) {}
    });
  }
  try { _loadServerManifests(); } catch (e) {}
  // Re-apply the user's persisted previewer overrides (expandable/archive/ext/
  // priority) — built-ins re-register from code each load, so the patch must
  // re-run after registration + server manifests.
  // Register user-DEFINED previewers (create-from-UI) FIRST, then apply the
  // data-field overrides on top (so an override can still tune a user previewer).
  try { if (window.RemoteWsPreviewers && window.RemoteWsPreviewers.applyUserPreviewers) window.RemoteWsPreviewers.applyUserPreviewers(); } catch (e) {}
  try { if (window.RemoteWsPreviewers && window.RemoteWsPreviewers.applyOverrides) window.RemoteWsPreviewers.applyOverrides(); } catch (e) {}
  // Then pull the SERVER-persisted overrides (cross-device source of truth) and
  // adopt them over the local cache — async, best-effort, re-applies on arrival.
  try { if (window.RemoteWsPreviewers && window.RemoteWsPreviewers.syncFromServer) window.RemoteWsPreviewers.syncFromServer(); } catch (e) {}
})();
