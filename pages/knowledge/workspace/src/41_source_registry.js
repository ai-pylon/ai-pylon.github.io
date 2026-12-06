  var _CODE_SEED = {
    gerrit: { label: "Gerrit", placeholder: "paste a change URL (…/c/…/+/NNN), a change number, or changes/?q=…", example: "" },
    fpt:    { label: "FPT (Feature & Product Tracker)", placeholder: "paste a full FPT URL, or BacklogItem/7202270", example: "" },
    mimer:  { label: "Mimer", placeholder: "api/…  — Mimer path", example: "" },
    plmws:  { label: "PLM-WS (PRIM)", placeholder: "api/…  — PLM-WS path", example: "" },
    jenkins: { label: "Jenkins", placeholder: "https://<instance>/job/<job>/api/json  — full URL or path", example: "" }
  };

  // ===== DATA-SOURCE REGISTRY ===============================================
  // The signed-in SSO services (_SSO_SEED) and the code/tracker services
  // (_CODE_SEED) are unified into ONE registry of source descriptors, so a
  // new internal service/tracker is added with a single register() call (or a
  // server manifest) instead of editing the dicts + the pickers. Each entry:
  //   { id, kind:"sso"|"code", label, start_url?, sentinel?, action?, ...,
  //     urlMatch? (RegExp|string-substring|fn(url)->bool) }
  // The literals below are the BUILT-IN SEED ONLY — fed into the SourceRegistry
  // once at init. NO consumer reads `_SSO_SEED[id]` / `_CODE_SEED[id]` directly
  // anymore (every SSO/code flow reads through SourceRegistry via the _ssoSvc/
  // _codeSvc/_ssoIds/_codeIds accessors), so the registry is the SINGLE
  // authoritative source: a server-registered source also appears in the sign-in
  // list + the code picker, and URL-sniffing (sniffUrl) works for all of them.
  // Public: window.RemoteWsSources.register({...}) / .sniffUrl(url).
  var SourceRegistry = (function () {
    var R = makeRegistry({ fnFields: [], required: ["id", "label"] });
    Object.keys(_SSO_SEED).forEach(function (id) {
      var s = _SSO_SEED[id]; var m = { id: id, kind: "sso" };
      for (var k in s) if (s.hasOwnProperty(k)) m[k] = s[k];
      R.register(m);
    });
    Object.keys(_CODE_SEED).forEach(function (id) {
      var s = _CODE_SEED[id];
      // A code id may also be an sso id (e.g. fpt/gerrit) — keep them distinct by
      // prefixing the code variant so both survive in the registry.
      var rid = R.get(id) ? ("code:" + id) : id;
      var m = { id: rid, codeId: id, kind: "code" };
      for (var k in s) if (s.hasOwnProperty(k)) m[k] = s[k];
      R.register(m);
    });
    return R;
  })();
  // Registry-backed ACCESSORS — the SSO/code flows read through THESE (not the
  // raw _SSO_SEED/_CODE_SEED literals), so the SourceRegistry is the single
  // authoritative source for consumers: a server-registered source (via
  // /v1/sources/manifest) ALSO appears in the SSO sign-in list + the code picker.
  // The literals above remain only as the built-in SEED fed into the registry.
  function _ssoSvc(id) {        // an sso-kind source by id → descriptor (or null)
    var s = SourceRegistry.get(id);
    return (s && s.kind === "sso") ? s : null;
  }
  function _codeSvc(id) {       // a code-kind source by id (handles the code: prefix)
    var s = SourceRegistry.get(id) || SourceRegistry.get("code:" + id);
    return (s && s.kind === "code") ? s : null;
  }
  function _codeIds() {         // ordered code-service ids (bare id, not code:…)
    return SourceRegistry.list().filter(function (s) { return s.kind === "code"; })
      .map(function (s) { return s.codeId || s.id; });
  }
  function _ssoIds() {          // ordered sso-service ids
    return SourceRegistry.list().filter(function (s) { return s.kind === "sso"; })
      .map(function (s) { return s.id; });
  }
  // Compile a urlMatch form (RegExp | substring | fn) → fn(url)->bool.
  function _srcUrlMatch(m) {
    if (!m) return function () { return false; };
    if (typeof m === "function") return function (u) { try { return !!m(u); } catch (e) { return false; } };
    if (m instanceof RegExp) return function (u) { return m.test(String(u || "")); };
    var sub = String(m).toLowerCase();
    return function (u) { return String(u || "").toLowerCase().indexOf(sub) >= 0; };
  }
  try {
    window.RemoteWsSources = {
      register: function (manifest) { return SourceRegistry.register(manifest); },
      get: function (id) { return SourceRegistry.get(id); },
      list: function () { return SourceRegistry.manifest(); },
      // Which source does a pasted URL belong to? First entry whose urlMatch (or
      // start_url host) matches. Returns the source manifest or null.
      sniffUrl: function (url) {
        var u = String(url || "");
        return SourceRegistry.find(function (s) {
          if (s.urlMatch && _srcUrlMatch(s.urlMatch)(u)) return true;
          // Fallback: match the start_url / example host if present.
          var ref = s.start_url || s.example || "";
          if (ref) { try { var h = new URL(ref).host; if (h && u.toLowerCase().indexOf(h.toLowerCase()) >= 0) return true; } catch (e) {} }
          return false;
        });
      }
    };
  } catch (e) {}

  // Render an FPT BacklogItem JSON as a readable formatted view (tables) — the
  // Item Hierarchy, key fields, and estimate — instead of raw JSON. Mirrors the
  // FPT web UI's sections. Returns an HTML string (all values escaped).
  // [#10] Memoized by a cheap content-hash of the item: re-opening the SAME item
  // (very common while navigating a hierarchy back-and-forth) returns the cached
  // HTML string instead of re-parsing + re-building the whole view. Small LRU so
  // the cache can't grow unbounded.
