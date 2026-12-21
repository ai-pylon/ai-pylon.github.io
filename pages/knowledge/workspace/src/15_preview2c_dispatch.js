  function _plugin(id) { return PreviewerRegistry.get(id); }
  function _pluginMatches(p, name) { return PreviewerRegistry.matches(p, name); }

  // Resolve a previewer's RENDER function at dispatch time. A built-in carries
  // its own render fn. A SERVER-declared (JSON-only) previewer may instead carry:
  //   kind:      alias another previewer's renderer (e.g. {kind:"data"} → reuse
  //              the JSON/YAML renderer with this id's match/label/options)
  //   renderUrl: a script to lazy-load; that script calls
  //              window.RemoteWsPreviewers.register({id:<same>}, fn) to attach a
  //              real render fn (replacing the declaration in place). While it
  //              loads we show a spinner, then re-dispatch.
  // Returns a fn(ctx) or null (caller falls back to raw).
  var _renderUrlLoaded = {};
  function _resolveRenderer(p) {
    if (!p) return null;
    if (typeof p.render === "function") return p.render;
    if (p.kind) { var k = _plugin(p.kind); if (k && typeof k.render === "function") return k.render; }
    if (p.renderUrl) {
      var id = p.id, url = p.renderUrl;
      return function (ctx) {
        if (_renderUrlLoaded[url] === "error") { ctx.fail("previewer '" + id + "' failed to load"); return; }
        ctx.box.innerHTML = '<div class="ws-hint" style="padding:10px">Loading previewer…</div>';
        if (!_renderUrlLoaded[url]) {
          _renderUrlLoaded[url] = window.AppUIScriptLoader.load(url)
            .catch(function () { throw new Error("load " + url); });
        }
        Promise.resolve(_renderUrlLoaded[url]).then(function () {
          var np = _plugin(id);
          if (np && typeof np.render === "function") { try { np.render(ctx); } catch (e) { ctx.fail("preview failed: " + e.message); } }
          else ctx.fail("previewer '" + id + "' loaded but registered no renderer");
        }).catch(function (e) { _renderUrlLoaded[url] = "error"; ctx.fail("previewer load failed: " + (e.message || e)); });
      };
    }
    return null;
  }

  // Pull the SERVER-declared previewer manifest once (the API-driven path) and
  // register each entry. Best-effort + non-blocking: a missing endpoint / empty
  // list just leaves the built-ins. Server entries can OVERRIDE a built-in id
  // (register replaces in place) or add new ones. Fires after the built-ins are
  // registered so `before/after` anchors resolve against them.
  function _loadServerPreviewers() {
    try {
      jget("/v1/preview/manifest")
        .then(function (r) { return (r && r.ok) ? r.j : null; })
        .then(function (j) {
          var items = (j && j.previewers) || [];
          items.forEach(function (m) { try { window.RemoteWsPreviewers.register(m); } catch (e) {} });
        })
        .catch(function () {});
    } catch (e) {}
  }
  try { _loadServerPreviewers(); } catch (e) {}

  // APP-DECLARED PREVIEWS: an app that declares, in its manifest,
  //   "previewers": [{ext:[…], url:"<its page or endpoint>", label, icon, stream?}]
  // (aggregated by the framework — apphost.previewers(), GET /v1/previewers)
  // previews those files ITSELF — the Workspace preview pane hosts its page
  // inline (<url>?src=<vfs url>&embed=1; AppUI pages drop their window chrome
  // under ?embed=1). Each such surface is registered as a previewer AHEAD of
  // the page's own plugins, so the app's viewer is the default for its file
  // types while the built-ins stay selectable in the previewer dropdown. The app
  // owns the rendering — no workspace-side plugin per file type.
  // The ACTIVE app viewer (the app previewer currently on screen) + the view
  // state its embedded page posts (AppUIEmbed → {type:"appui:view-state"}).
  // The chat reads it (currentLocation.viewer) and the chat request carries it
  // (viewer=…) so the server binds that app's declared analysis tools
  // (manifest previewers[].chat.tools) to exactly this file and view.
  function _wsActiveViewer() {
    var v = state._activeViewer;
    if (!v || !v.frame || !document.body.contains(v.frame)) return null;   // replaced by another preview
    return v;
  }
  try { window._wsActiveViewer = _wsActiveViewer; } catch (e) {}
  // An embedded app page (analytics/report: clicking an id badge) asks the host to put text into the chat box:
  // `{type:"appui:chat-insert", text}` AND `chat_insert` + `chat_insert_seq` in its posted view state. Only the viewer
  // frame on screen is honoured; the same text arriving twice within a moment (message + state) is inserted once.
  // The text is APPENDED to what is already typed (a half-typed question keeps its words).
  var _wsInsertLast = { text: "", at: 0, seq: -1 };
  function _wsChatInsert(text, seq) {
    text = String(text == null ? "" : text);
    if (!text) return false;
    var now = Date.now();
    if (seq != null && seq === _wsInsertLast.seq) return false;
    if (text === _wsInsertLast.text && now - _wsInsertLast.at < 1500) { if (seq != null) _wsInsertLast.seq = seq; return false; }
    _wsInsertLast = { text: text, at: now, seq: seq != null ? seq : _wsInsertLast.seq };
    try { if (state.shell && state.shell.activateRightTab) state.shell.activateRightTab("chat"); } catch (e) {}
    var inp = document.querySelector("#app-right .ai-chat-input") || document.querySelector(".ai-chat-input");
    if (!inp) { try { status("chat: no input box to insert " + text); } catch (e) {} return false; }
    var cur = String(inp.value || "");
    inp.value = cur && !/\s$/.test(cur) ? cur + " " + text : cur + text;
    try { inp.dispatchEvent(new Event("input", { bubbles: true })); } catch (e) {}
    try { inp.focus(); inp.selectionStart = inp.selectionEnd = inp.value.length; } catch (e) {}
    return true;
  }
  try { window._wsChatInsert = _wsChatInsert; } catch (e) {}
  try {
    window.addEventListener("message", function (e) {
      var d = e && e.data;
      if (!d || e.origin !== location.origin) return;
      var v = state._activeViewer;
      if (!(v && v.frame && e.source === v.frame.contentWindow)) return;
      if (d.type === "appui:chat-insert") _wsChatInsert(d.text);
      else if (d.type === "appui:view-state" && d.state && d.state.chat_insert != null) _wsChatInsert(d.state.chat_insert, d.state.chat_insert_seq);
    });
  } catch (e) {}
  try {
    window.addEventListener("message", function (e) {
      var d = e && e.data;
      if (!d || d.type !== "appui:view-state" || e.origin !== location.origin) return;
      var v = state._activeViewer;
      if (!(v && v.frame && e.source === v.frame.contentWindow)) return;
      v.state = d.state || null;
      // the frame may have moved on to ANOTHER app's view (a converter preview
      // hands over to the DuckDB viewer) → bind the chat to the app now showing
      try {
        var mm = /^\/apps\/([^/]+\/[^/]+)\//.exec(e.source.location.pathname || "");
        if (mm && mm[1] !== v.app_id) {
          var sp = (state._appPreviewers || []).filter(function (s) { return s.app_id === mm[1]; })[0];
          if (sp) {
            v.app_id = sp.app_id; v.label = sp.label || sp.app_id;
            v.tools = (sp.chat && sp.chat.tools) || []; v.about = (sp.chat && sp.chat.about) || "";
            if (d.state && d.state.src) v.src = d.state.src;
          }
        }
      } catch (e2) {}
    });
  } catch (e) {}
  function _loadAppPreviewers() {
    try {
      // host-root framework route (not the workspace app's BASE)
      // the page's ONE shared list (AppUIPreviewers: also what AppUIAddressPreview uses), else the direct request
      var _src = window.AppUIPreviewers
        ? AppUIPreviewers.load().then(function (list) { return { ok: true, previewers: list }; })
        : Promise.resolve(fetch("/v1/previewers", { credentials: "same-origin" }))
            .then(function (r) { return (r && r.ok) ? r.json() : null; });
      _src
        .then(function (j) {
          if (!j || !j.ok) return;
          state._appPreviewers = j.previewers || [];
          // already ordered by priority — register in reverse so each lands
          // before the previous, keeping the framework's order at the front
          (j.previewers || []).slice().reverse().forEach(function (s) {
            if (!s || !s.url || !(s.ext || []).length) return;
            var first = (PREVIEWER_PLUGINS[0] || {}).id;
            var id = "app:" + (s.app_id || s.url) + (s.url ? "#" + s.url.split("/").pop() : "");
            var _m = function (n) { return typeof _wsExtMatchLen === "function" ? _wsExtMatchLen(n, s.ext) > 0 : false; };
            // priority >= 0: the DEFAULT for its files (registered ahead of the
            // built-ins). priority < 0: an ALTERNATIVE (e.g. a .log/.xml/.zip a
            // converter can also read) — appended, so the built-in stays the
            // default and this one is offered in the previewer dropdown. It is
            // "binary" only where a built-in binary previewer claims the ext,
            // so it lands in the right dropdown (binary vs text files).
            var alt = (s.priority || 0) < 0;
            var bin = !alt || (s.ext || []).some(function (e) {
              return PREVIEWER_PLUGINS.some(function (p) { return p.archive && p.source !== "app" && _pluginMatches(p, "x" + e); });
            });
            window.RemoteWsPreviewers.register({
              id: id, label: (s.icon ? s.icon + " " : "") + (s.label || s.app_id), archive: bin, source: "app",
              match: _m, applies: _m
            }, function (ctx) {
              var src = ctx.sshUrl(ctx.path);
              var page = s.url + (s.url.indexOf("?") >= 0 ? "&" : "?") + "src=" + encodeURIComponent(src);
              ctx.box.innerHTML = _wsAppFrameHtml(s, page);
              _wsSetActiveViewer(s, src, ctx.path, ctx.box);
            }, (!alt && first) ? { before: first } : undefined);
            try { _PREVIEWER_LABELS[id] = (s.icon ? s.icon + " " : "") + (s.label || s.app_id); } catch (e) {}
          });
        })
        .catch(function () {});
    } catch (e) {}
  }
  try { _loadAppPreviewers(); } catch (e) {}
  // Previewer config DERIVED from the plugin registry (per-ext default +
  // applicable set + session override). Ported-from-file_storage semantics.
  var _PREVIEWER_LABELS = (function () { var o = {}; PREVIEWER_PLUGINS.forEach(function (p) { o[p.id] = p.label; }); return o; })();
  function _prevExtOf(name) {
    name = String(name || "");
    if (/\.marp\.md$/i.test(name)) return ".marp.md";
    var i = name.lastIndexOf("."); return i >= 0 ? name.slice(i).toLowerCase() : "";
  }
  // Per-open SELECTION MEMO: _defaultPreviewer / _applicablePreviewers are called
  // repeatedly on every open (and _previewerFor calls them again). Cache their
  // results keyed on the file name, invalidated whenever the registry mutates
  // (rev bump on register/registerAll) so a late server/user plugin is honored.
  var _selMemoCache = { rev: -1, def: {}, app: {} };
  function _selMemo() {
    var r = (PreviewerRegistry && PreviewerRegistry.rev) ? PreviewerRegistry.rev() : 0;
    if (_selMemoCache.rev !== r) { _selMemoCache = { rev: r, def: {}, app: {} }; }
    return _selMemoCache;
  }
  function _defaultPreviewer(name) {
    var c = _selMemo(); var k = String(name || "");
    if (c.def.hasOwnProperty(k)) return c.def[k];
    var r = "raw";
    for (var i = 0; i < PREVIEWER_PLUGINS.length; i++) if (_pluginMatches(PREVIEWER_PLUGINS[i], name)) { r = PREVIEWER_PLUGINS[i].id; break; }
    c.def[k] = r; return r;
  }
  // Archive handling is DERIVED from the registry: the id of the first
  // `archive:true` previewer whose match claims `name`, else null. This keeps the
  // archive extension list in ONE place (the zip plugin's manifest) instead of a
  // duplicated regex in previewFile / the tree augmentor. A server-registered
  // archive previewer (archive:true) is picked up automatically.
  function _archivePreviewerFor(name) {
    var list = PREVIEWER_PLUGINS;
    for (var i = 0; i < list.length; i++) {
      if (list[i].archive && _pluginMatches(list[i], name)) return list[i].id;
    }
    return null;
  }
  function _isArchiveName(name) { return !!_archivePreviewerFor(name); }
  // APPLICABLE PREVIEWERS FOR A BINARY/ARCHIVE file — every previewer whose match
  // claims the name (so e.g. a .pylondb offers PylonDB + SQLite; a .pdf offers
  // PDF + sysdoc), with the ARCHIVE default (_archivePreviewerFor) first, and a
  // universal "raw" bytes viewer appended as a last resort. Deduped. Powers the
  // previewer <select> for binary files (previously a forced single previewer).
  function _applicableBinary(name) {
    var out = [], seen = {};
    var def = _archivePreviewerFor(name);
    if (def) { out.push(def); seen[def] = 1; }
    var list = PREVIEWER_PLUGINS;
    for (var i = 0; i < list.length; i++) {
      var p = list[i];
      if (!p || !p.id || seen[p.id]) continue;
      // a previewer applies to this binary if its match claims the name AND it
      // is itself a binary/archive-capable reader (archive:true) OR the generic
      // raw viewer. (A pure text renderer like markdown is NOT offered for a
      // binary — it would garble bytes; 'raw' covers "just show me the bytes".)
      if ((p.archive || p.id === "raw") && _pluginMatches(p, name)) { out.push(p.id); seen[p.id] = 1; }
    }
    // Always offer raw as a universal fallback even if its match didn't claim it.
    if (!seen["raw"] && _plugin && _plugin("raw")) { out.push("raw"); }
    return out;
  }
  // TREE-EXPANDABLE archive: a previewer that is not just binary/preview-only
  // (archive:true) but can actually be expanded into MEMBERS in the tree
  // (expandable:true — zip-family via zip_list). sqlite/.pylondb are archive:true
  // but NOT expandable, so they must NOT get a ▸ expand twisty. Registry-driven
  // (no duplicated extension list) — aligns the tree with the preview plugins.
  function _expandableArchiveFor(name) {
    var list = PREVIEWER_PLUGINS;
    for (var i = 0; i < list.length; i++) {
      if (list[i].expandable && _pluginMatches(list[i], name)) return list[i].id;
    }
    return null;
  }
  function _isExpandableArchive(name) { return !!_expandableArchiveFor(name); }
  function _applicablePreviewers(name) {
    var c = _selMemo(); var k = String(name || "");
    if (c.app.hasOwnProperty(k)) return c.app[k].slice();   // return a copy; callers may mutate
    // Office/binary files: the sysdoc converter previews them, AND any binary
    // previewer (archive:true) whose match claims this name is ALSO offered — so
    // Office/binary files: SYSDOC is the DEFAULT previewer (it converts Excel,
    // Word, PowerPoint, PDF). The dedicated binary previewers (SheetJS "xlsx",
    // pdf.js) are OFFERED in the dropdown too, but NOT the default — the user
    // picks them explicitly. So sysdoc is listed FIRST; matching binary
    // previewers follow.
    if (/\.(doc[xm]?|ppt[xmsb]?|xls[xmb]?|xlt[xm]|pdf|msg|rtf)$/i.test(name || "")) {
      var _off = ["sysdoc"];
      for (var _oi = 0; _oi < PREVIEWER_PLUGINS.length; _oi++) {
        var _op = PREVIEWER_PLUGINS[_oi];
        if (_op.archive && _op.id !== "zip" && _op.id !== "sysdoc" && _pluginMatches(_op, name) && _off.indexOf(_op.id) < 0) _off.push(_op.id);
      }
      c.app[k] = _off; return _off.slice();
    }
    // Text files: offer non-office/non-archive plugins. A plugin MAY declare an
    // `applies(name)` predicate to restrict WHEN it's offered in the dropdown
    // (format-specific previewers like csv/diff/log use it so they only appear
    // for their own files); a plugin WITHOUT `applies` is a GENERAL option
    // (markdown/data/html/raw/…) offered for any text file. The default previewer
    // for this file is always offered (even if its applies() is narrow) + sorted first.
    var def = _defaultPreviewer(name);
    var out = PREVIEWER_PLUGINS.filter(function (p) {
      if (p.office || p.archive) return false;
      if (p.id === def) return true;                         // the default always qualifies
      if (typeof p.applies === "function") { try { return !!p.applies(name); } catch (e) { return false; } }
      return true;                                           // no applies → general option
    }).map(function (p) { return p.id; });
    if (out.indexOf(def) > 0) out = [def].concat(out.filter(function (p) { return p !== def; }));
    out = out.filter(function (p, i) { return out.indexOf(p) === i; });
    c.app[k] = out; return out.slice();
  }
  function _previewerFor(name) {
    var app = _applicablePreviewers(name), ov = null;
    // PATH-SCOPED FORCE (deep link): a ?previewer= on a shared link is seeded by
    // _openDeepLink as state._forcePreviewer = {path, id} and honored ONLY for
    // that exact path (not the whole ext — so a plain .json opened later this
    // session isn't wrongly stuck on the forced previewer). Above everything
    // except the open-with sysdoc force below. Guarded by applicability.
    try {
      var _fp = state._forcePreviewer;
      if (_fp && _fp.path && _fp.path === state._lastPreviewPath && _fp.id && app.indexOf(_fp.id) >= 0) {
        return _fp.id;
      }
    } catch (e) {}
    // Open-with FORCE: a binary opened as text (no extension) can't be inferred,
    // so the binary placeholder's "Open with ▸ Document" sets this flag to route
    // THIS path through the sysdoc converter regardless of the (missing) ext.
    try {
      if (state._forceSysdocPath && state._forceSysdocPath === state._lastPreviewPath) {
        return "sysdoc";
      }
    } catch (e) {}
    // HIGHEST precedence: when a TEMPLATE is active (e.g. ?template_file= in the
    // URL), a DOCUMENT file must render through the SYSDOC converter — that's the
    // only path that applies a template. SCOPED to doc types (md/marp/office) so
    // a template param on a .puml / image / code file does NOT wrongly force
    // sysdoc (which would try to convert it as a document → 502 / no editor).
    try {
      var _isDocType = /\.(md|markdown|doc[xm]?|ppt[xmsb]?|xls[xmb]?|xlt[xm]|pdf)$/i.test(name || "");
      if (_isDocType && _urlTemplate() && app.indexOf("sysdoc") >= 0) return "sysdoc";
    } catch (e) {}
    // A ?previewer= URL param pins the renderer for a shared link (only if it's
    // applicable to this file). Below template (template needs sysdoc) but above
    // the session/persistent defaults.
    try {
      var up = _urlParam("previewer");
      if (up && app.indexOf(up) >= 0) return up;
    } catch (e) {}
    // Precedence: a one-off SESSION override (the dropdown choice this session)
    // → a PERSISTENT user default per ext (Settings ▸ Renderers) → the plugin
    // default. Each is honored only if it's actually applicable to this file.
    try { ov = (JSON.parse(sessionStorage.getItem("remote_ws.previewer") || "{}"))[_prevExtOf(name)]; } catch (e) {}
    if (ov && app.indexOf(ov) >= 0) return ov;
    var pd = _rendererDefault(_prevExtOf(name));
    if (pd && app.indexOf(pd) >= 0) return pd;
    var def = _defaultPreviewer(name);
    return app.indexOf(def) >= 0 ? def : (app[0] || "raw");
  }
  // CONTENT-AWARE selection: like _previewerFor(name) but, when the file's source
  // TEXT is known, lets a plugin's declarative sniff(text,name) win over the
  // plain FILENAME default — so content, not just the name, picks the previewer
  // (e.g. an FPT item saved under a non-FPT filename still gets the FPT view).
  // Precedence is preserved: an EXPLICIT choice (force/template/URL ?previewer=/
  // session dropdown/persistent default) is respected and NOT overridden by
  // sniff; sniff only upgrades the case where the active choice IS the plain
  // filename default. Size-capped so a huge file never pays a heavy sniff.
  var _SNIFF_MAX = 512 * 1024;   // don't sniff beyond ~512 KB of source
  function _previewerForContent(name, text) {
    var chosen = _previewerFor(name);
    try {
      // Only reconsider when the chosen previewer is exactly the FILENAME default
      // (i.e. no explicit user/URL/template override is steering it).
      if (chosen !== _defaultPreviewer(name)) return chosen;
      if (text == null || text.length === 0 || text.length > _SNIFF_MAX) return chosen;
      var app = _applicablePreviewers(name);
      var hit = PreviewerRegistry.sniff(text, name, app);
      if (hit && app.indexOf(hit) >= 0) return hit;
    } catch (e) { /* best-effort — fall back to the name-based choice */ }
    return chosen;
  }
  // Persistent per-ext default renderer (configured in Settings ▸ Renderers).
  function _rendererDefaults() {
    try { return JSON.parse(_ls.get("rendererDefaults") || "{}") || {}; } catch (e) { return {}; }
  }
  function _rendererDefault(ext) { return _rendererDefaults()[ext] || null; }
  function _setRendererDefault(ext, id) {
    try { var m = _rendererDefaults(); if (id) m[ext] = id; else delete m[ext]; _ls.set("rendererDefaults", JSON.stringify(m)); } catch (e) {}
  }
  // Persistent per-renderer OPTIONS (e.g. sysdoc show_hidden), set in Settings ▸
  // Renderers and sent with every preview request.
  // Renderer options are PER-PREVIEWER: { <previewerId>: { <key>: val } }. A
  // legacy flat {show_hidden} map (pre per-previewer) is migrated under 'sysdoc'
  // (the only previewer that had an option) on first read.
  function _allPreviewerOpts() {
    var m;
    try { m = JSON.parse(_ls.get("rendererOpts") || "{}") || {}; }
    catch (e) { m = {}; }
    // Migrate: a legacy flat {show_hidden:…} → { sysdoc:{show_hidden:…} }.
    if (m && typeof m.show_hidden !== "undefined" && !m.sysdoc) {
      m = { sysdoc: { show_hidden: !!m.show_hidden } };
      try { _ls.set("rendererOpts", JSON.stringify(m)); } catch (e) {}
    }
    return m;
  }
  function _previewerOpts(id) {
    var m = _allPreviewerOpts();
    return (m && m[id] && typeof m[id] === "object") ? m[id] : {};
  }
  function _setPreviewerOpt(id, key, val) {
    try {
      var m = _allPreviewerOpts();
      if (!m[id] || typeof m[id] !== "object") m[id] = {};
      m[id][key] = val;
      _ls.set("rendererOpts", JSON.stringify(m));
    } catch (e) {}
  }
  // Back-compat shim: existing callers read _rendererOpts().show_hidden expecting
  // the sysdoc previewer's options → return the sysdoc option bag. A ?show_hidden=
  // URL param (1/true/yes → on, 0/false/no → off) OVERRIDES the stored option for
  // the current view, so a deep link can reproduce the "Show hidden text/slides"
  // rendering option exactly (same precedence model as ?previewer/?layout/
  // ?template_file). Absent/invalid param → fall back to the stored option.
  function _urlBool(name) {
    var v = null;
    try { v = _urlParam(name); } catch (e) { return null; }
    if (v == null || v === "") return null;
    v = String(v).toLowerCase();
    if (v === "1" || v === "true" || v === "yes" || v === "on") return true;
    if (v === "0" || v === "false" || v === "no" || v === "off") return false;
    return null;
  }
  function _rendererOpts() {
    var o = _previewerOpts("sysdoc");
    var urlHidden = _urlBool("show_hidden");
    if (urlHidden !== null) {
      // Don't mutate the stored bag — return a shallow copy with the override.
      var merged = {}; for (var k in o) merged[k] = o[k];
      merged.show_hidden = urlHidden;
      return merged;
    }
    return o;
  }
  function _setRendererOpt(key, val) { _setPreviewerOpt("sysdoc", key, val); }
  function _rememberPreviewer(name, mode) {
    try { var m = JSON.parse(sessionStorage.getItem("remote_ws.previewer") || "{}"); m[_prevExtOf(name)] = mode; sessionStorage.setItem("remote_ws.previewer", JSON.stringify(m)); } catch (e) {}
  }
