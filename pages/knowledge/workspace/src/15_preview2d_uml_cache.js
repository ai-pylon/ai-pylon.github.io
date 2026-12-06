  // ----- PlantUML rendering (ported from file_storage plantuml-preview.js) ---
  // The /api/ base for the plantuml convert tool (platform: origin/api; AppForge:
  // under the page base). The STANDALONE (served at root '/', window.WS_PLATFORM)
  // serves its OWN /api/plantuml_python/convert (in-process engine), so it uses
  // the page BASE + "/api/" too.
  function _umlPlatformStyle() {
    try { if (window.WS_PLATFORM) return true; } catch (e) {}
    return /\/pages\//.test(window.location.pathname);
  }
  function _umlApiBase() {
    if (/\/pages\//.test(window.location.pathname)) return window.location.origin + "/api/";
    return BASE + "/api/";
  }
  // PlantUML rendering endpoint. On the ai-pylon platform the local tool
  // ``/api/plantuml_python/convert`` (JSON {code,format,macroArgs} → {svg|data})
  // handles it. On an AppForge pod there's NO such tool — DELEGATE to the
  // deployed plantuml-python app's ``/v1/render`` ({source,format:svg} → RAW
  // SVG bytes). _renderUml(src, macro) resolves to {svg} either way so callers
  // don't branch. Base from PLANTUML_URL (injected) else sibling app.
  function _plantumlBase() {
    try { if (window.PLANTUML_URL) return String(window.PLANTUML_URL).replace(/\/$/, ""); } catch (e) {}
    // Derive the sibling plantuml-python app from BASE (the page's own base,
    // already slash-stripped). On AppForge BASE is "/{ns}/{slug}" (e.g.
    // "/user1/remote-ws") OR, when the fleet proxy strips the namespace inside
    // the pod, just "/{slug}" (e.g. "/remote-ws"). In BOTH cases swap the LAST
    // segment (the slug) for "plantuml-python" — a single-segment base must NOT
    // collapse to "" (that produced the "no PlantUML service" error). On the
    // ai-pylon platform (BASE under /pages/…) there's no sibling app → "".
    if (/\/pages\//.test(BASE || window.location.pathname)) return "";
    var b = (BASE || "").replace(/\/$/, "");
    if (!b) return "";
    var i = b.lastIndexOf("/");
    var prefix = i >= 0 ? b.slice(0, i) : "";   // "" for a single-segment "/slug"→"slug"
    return window.location.origin + prefix + "/plantuml-python";
  }
  function _renderUml(src, macro) {
    // Returns a Promise<{svg}|{png_base64}>. Platform + STANDALONE: the JSON
    // convert tool at {base}/api/plantuml_python/convert (the standalone serves
    // it in-process). AppForge pod: the sibling plantuml-python /v1/render.
    if (_umlPlatformStyle()) {
      return fetch(_umlApiBase() + "plantuml_python/convert", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: src, format: "svg", macroArgs: macro })
      }).then(function (r) { return r.json(); })
        .then(function (j) { if (j && j._error) throw new Error(j._error); return { svg: j.svg || j.data, png_base64: j.png_base64, format: j.format }; });
    }
    var base = _plantumlBase();
    if (!base) return Promise.reject(new Error("no PlantUML service"));
    return fetch(base + "/v1/render", {
      method: "POST", headers: { "Content-Type": "application/json" },
      // Forward macroArgs (e.g. "-DMKDOC_MACRO_FILE=$ENV") so macro-based decks
      // (RANUC/RANSF/SFNUC `.puml` with `!include %getenv("MKDOC_MACRO_FILE")`)
      // resolve their includes. Without it the server renders macros-off and the
      // include fails. The server accepts macroArgs on /v1/render (capabilities).
      body: JSON.stringify({ source: src, format: "svg", macroArgs: macro })
    }).then(function (r) {
      if (!r.ok) return r.text().then(function (t) { throw new Error("render HTTP " + r.status + ": " + t.slice(0, 120)); });
      return r.text();   // raw SVG
    }).then(function (svg) {
      if (svg && svg.indexOf("<svg") >= 0) return { svg: svg };
      try { var j = JSON.parse(svg); return { svg: j.svg || j.data, png_base64: j.png_base64 }; } catch (e) {}
      throw new Error("unexpected render response");
    });
  }
  var _umlCache = {}, _umlGen = 0;
  function _umlKey(src, macro) { return (macro || "") + "\u0000" + String(src || ""); }

  // ---- Cross-session PlantUML render cache (localStorage) -------------------
  // Rendered SVG is DETERMINISTIC for a given (source, macroArgs), so a repeat
  // open AFTER A RELOAD can skip the network render. The in-memory _umlCache is
  // per-session (lost on reload); this persists across reloads/sessions. Keyed
  // by a compact FNV-1a hash of (macro\0src) so a huge source doesn't become the
  // storage key. Bounded by a total-byte budget with LRU-ish eviction (oldest
  // `at` first); best-effort — a disabled/full localStorage is just a no-op, the
  // live render still runs. Opt out by clearing the key (Settings could expose).
  // Bumped v1 → v2: the PlantUML engine's fragment-body fill changed from an
  // opaque #FEFFFF to transparent (loop/opt/alt/box no longer hide the
  // lifelines), and note widths grew — so a v1-cached SVG is visually stale
  // (shows the OLD opaque loop background). A version bump invalidates every
  // persisted entry so the fixed render is used; the old blob is purged once.
  // v2→v3 (2026-11): engine fixes to render_ported.py (actor label centering,
  // note "\n" line-breaks, nested-group horizontal inset) change the SVG output,
  // so stale v2 entries would show the old (mis-positioned label / literal \n /
  // flush nested loop) render. v3→v4: leftmost-actor label pinned to margin to
  // match the jar exactly (was 3px off); engine output changed again. v4→v5:
  // actor label re-centred under figure (user), A1-duplicate removed, group
  // frames widened to contain their labels — engine output changed again.
  // v5→v6: note-inside-frame containment margin widened (notes no longer break
  // the loop/alt border). v6→v7: gap added before an `else` divider so the last
  // branch object (esp. after a nested loop) isn't cramped against it.
  var _UML_PERSIST_KEY = "remote_ws.umlCache.v7";
  try { _ls.remove("umlCache.v1"); } catch (e) {}
  try { _ls.remove("umlCache.v2"); } catch (e) {}
  try { _ls.remove("umlCache.v3"); } catch (e) {}
  try { _ls.remove("umlCache.v4"); } catch (e) {}
  try { _ls.remove("umlCache.v5"); } catch (e) {}
  try { _ls.remove("umlCache.v6"); } catch (e) {}
  var _UML_PERSIST_MAX_BYTES = 2 * 1024 * 1024;   // ~2MB of the ~5MB quota
  var _UML_PERSIST_ENTRY_MAX = 256 * 1024;        // don't persist a single huge SVG
  function _fnv1a(str) {
    var h = 0x811c9dc5;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
    }
    return ("0000000" + h.toString(16)).slice(-8);
  }
  function _umlHash(key) { return _fnv1a(key) + ":" + key.length; }   // + length lowers collisions
  // BATCHED persistence (#37): load the store ONCE into memory, mutate it there,
  // and flush to localStorage on a debounce (or pagehide). Previously every
  // get(touch)/set did a full JSON.parse + JSON.stringify of the whole store, so
  // a doc with N diagrams paid N full (de)serializations. Now reads/writes hit
  // the in-memory object and a single debounced flush coalesces the writes.
  var _umlStore = null, _umlDirty = false, _umlFlushTimer = null;
  function _umlPersistRead() {
    if (_umlStore) return _umlStore;
    try { _umlStore = JSON.parse(localStorage.getItem(_UML_PERSIST_KEY) || "{}") || {}; }
    catch (e) { _umlStore = {}; }
    return _umlStore;
  }
  function _umlPersistFlush() {
    if (!_umlDirty) return;
    _umlDirty = false;
    try {
      var store = _umlPersistRead();
      var json = JSON.stringify(store);
      if (json.length > _UML_PERSIST_MAX_BYTES) {
        var keys = Object.keys(store).sort(function (a, b) { return (store[a].at || 0) - (store[b].at || 0); });
        while (keys.length && json.length > _UML_PERSIST_MAX_BYTES) {
          delete store[keys.shift()];
          json = JSON.stringify(store);
        }
      }
      localStorage.setItem(_UML_PERSIST_KEY, json);
    } catch (e) { /* quota / disabled → skip; live render already succeeded */ }
  }
  function _umlPersistSchedule() {
    _umlDirty = true;
    if (_umlFlushTimer) return;
    _umlFlushTimer = setTimeout(function () { _umlFlushTimer = null; _umlPersistFlush(); }, 600);
  }
  try { window.addEventListener("pagehide", _umlPersistFlush); window.addEventListener("beforeunload", _umlPersistFlush); } catch (e) {}
  function _umlPersistGet(key) {
    try {
      var store = _umlPersistRead();
      var rec = store[_umlHash(key)];
      if (rec && typeof rec.svg === "string") {
        rec.at = Date.now();          // LRU touch — in memory only; flush is debounced
        _umlPersistSchedule();
        return rec.svg;
      }
    } catch (e) {}
    return null;
  }
  function _umlPersistSet(key, svg) {
    if (typeof svg !== "string" || !svg || svg.length > _UML_PERSIST_ENTRY_MAX) return;
    try {
      var store = _umlPersistRead();
      store[_umlHash(key)] = { svg: svg, at: Date.now() };
      _umlPersistSchedule();          // eviction + write happen on the debounced flush
    } catch (e) { /* skip */ }
  }
  function _umlPersistDel(key) {
    try {
      var store = _umlPersistRead();
      var hk = _umlHash(key);
      if (store[hk] != null) { delete store[hk]; _umlPersistSchedule(); }
    } catch (e) { /* skip */ }
  }
  // Read-through the two cache tiers: memory first, then persistent. Returns the
  // cached SVG html or null. Populates memory on a persistent hit.
  function _umlCacheGet(key) {
    var v = _umlCache[key];
    if (v == null) {
      var p = _umlPersistGet(key);
      if (p != null) { _umlCache[key] = p; v = p; }
    }
    // SELF-HEAL: a previously-cached ENGINE ERROR SVG ("Render Error" /
    // "requires MKDOC macros") must NOT be served as a hit — it would make an
    // old transient failure stick forever. Evict it + return null so the caller
    // re-renders (the fixed backend now succeeds), and purge it from storage.
    if (v != null && /&gt;Render Error&lt;|>Render Error<|requires MKDOC macros/.test(v)) {
      try { delete _umlCache[key]; } catch (e) {}
      try { _umlPersistDel && _umlPersistDel(key); } catch (e) {}
      return null;
    }
    return (v == null) ? null : v;
  }
  // Bound the in-memory map (same unbounded-growth class as _zipEntryCache).
  var _UML_MEM_MAX = 64;
  function _umlCacheSet(key, html) {
    _umlCache[key] = html;
    var mk = Object.keys(_umlCache);
    if (mk.length > _UML_MEM_MAX) { delete _umlCache[mk[0]]; }   // drop oldest insertion
    _umlPersistSet(key, html);
  }
