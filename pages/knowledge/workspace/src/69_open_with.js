  // ===== OPEN-WITH ACTION REGISTRY ==========================================
  // The file "Open with ▸" menu is DATA-DRIVEN: each action is a manifest
  // {id, label, applies(ctx)->bool, action(ctx)}. openWithMenu builds a `ctx`
  // (file + environment) and shows every action whose applies(ctx) is true, in
  // registration order. Add an action (e.g. "Open in Draw.io", "Validate JSON")
  // with ONE register() call — no edits to the menu builder. Public:
  // window.RemoteWsOpenWith.register({id,label,applies,action}).
  // ctx = { name, path, ext, isOffice, isImage, isMd, plantumlable, isArchiveExt,
  //         anchor, srcText, prevSel, sysdocBase, plantumlBase }.
  var OpenWithRegistry = makeRegistry({ fnFields: ["applies", "action"], required: ["id", "label", "action"] });
  OpenWithRegistry.registerAll([
    { id: "md-here", label: "📄 Markdown (here)",
      applies: function (c) { return !!c.prevSel && c.isMd; },
      action: function (c) { c.prevSel.value = "markdown"; c.prevSel.onchange(); } },
    { id: "puml-here", label: "🧩 PlantUML (here)",
      applies: function (c) { return !!c.prevSel && c.plantumlable; },
      action: function (c) { c.prevSel.value = "plantuml"; c.prevSel.onchange(); } },
    { id: "sysdoc-here", label: "🔍 sysdoc render (here)",
      applies: function (c) { return !!c.prevSel; },
      action: function (c) { c.prevSel.value = "sysdoc"; c.prevSel.onchange(); } },
    { id: "source-here", label: "📝 Source (here)",
      applies: function (c) { return !!c.prevSel; },
      action: function (c) { c.prevSel.value = "raw"; c.prevSel.onchange(); var l = document.getElementById("ws-layout"); if (l) { l.value = "source"; l.onchange(); } } },
    { id: "zip-here", label: "🗜 Zip table (here)",
      applies: function (c) { return c.isArchiveExt || c.isOffice; },
      action: function (c) {
        var box = document.getElementById("ws-prevbox");
        if (!box) { status("open a preview first"); return; }
        var layout = document.getElementById("ws-layout");
        if (layout) { try { layout.value = "rendered"; layout.onchange(); } catch (e) {} }
        var plugin = _plugin("zip");
        if (!plugin) { status("zip previewer unavailable"); return; }
        try {
          plugin.render({ name: c.name, path: c.path, box: box, api: api, sshUrl: sshUrl,
            fail: function (m) { box.innerHTML = '<div class="ws-hint" style="padding:10px;color:var(--color-danger,#ed4245)">' + esc(m) + '</div>'; },
            _renderZipTree: _renderZipTree, _renderZipTable: _renderZipTable });
        } catch (e) { status("zip view failed: " + e.message); }
      } },
    { id: "sysdoc-tab", label: "🖊️ Open in SysDoc editor (tab)",
      applies: function (c) { return !!c.sysdocBase && (c.isOffice || c.isMd); },
      action: function (c) { window.open(c.sysdocBase + "?src=" + encodeURIComponent(sshUrl(c.path)) + "&name=" + encodeURIComponent(c.name), "_blank"); } },
    { id: "puml-tab", label: "🧩 Open in PlantUML (tab)",
      applies: function (c) { return !!c.plantumlBase && c.plantumlable; },
      action: function (c) { window.open(c.plantumlBase + "?src=" + encodeURIComponent(sshUrl(c.path)), "_blank"); } },
    { id: "attach-chat", label: "📎 Ask the chat about this file",
      applies: function () { return true; },
      action: function (c) { attachToChat(sshUrl(c.path), c.name); } },
    { id: "download", label: "⬇ Download (original)",
      applies: function () { return true; },
      action: function (c) { downloadRemote(c.name, c.path); } },
    { id: "download-as", label: "⬇ Download as… (md/html/pptx/docx/pdf)",
      applies: function () { return true; },
      action: function (c) { downloadAsMenu(c.name, c.path, c.anchor); } }
  ]);
  try { window.RemoteWsOpenWith = OpenWithRegistry; } catch (e) {}

  function openWithMenu(name, path, ext, isOffice, isImage, anchor, srcText) {
    // The declared-surface catalog (file handlers from every app) is fetched by
    // the Endpoint tree build; a file opened straight from a ?vfs= link may get
    // here before that ran — fetch it first so declared handlers still show.
    if (!state._wfSurfaces && !state._wfSurfacesLoading && typeof jget === "function") {
      state._wfSurfacesLoading = true;
      return jget("/v1/ws/surfaces").then(function (r) {
        if (r && r.j && r.j.ok) state._wfSurfaces = r.j;
      }).catch(function () {}).then(function () {
        state._wfSurfacesLoading = false;
        if (!state._wfSurfaces) state._wfSurfaces = { by_kind: {} };   // don't refetch on every open
        openWithMenu(name, path, ext, isOffice, isImage, anchor, srcText);
      });
    }
    var isMd = /^(md|markdown)$/.test(ext) || /\.marp\.md$/i.test(name);
    var isDiagram = /^(puml|plantuml|wsd|iuml|mmd)$/.test(ext);
    var hasUml = /@startuml|```\s*(plantuml|puml|uml)/i.test(String(srcText || ""));
    var plantumlable = isDiagram || hasUml;
    var ctx = {
      name: name, path: path, ext: ext, isOffice: isOffice, isImage: isImage,
      isMd: isMd, plantumlable: plantumlable, isArchiveExt: _isArchiveName(name),
      anchor: anchor, srcText: srcText,
      prevSel: document.getElementById("ws-prevsel"),
      sysdocBase: _sysdocBase(), plantumlBase: _plantumlBase()
    };
    var targets = OpenWithRegistry.list().filter(function (a) {
      try { return typeof a.applies !== "function" || a.applies(ctx); } catch (e) { return false; }
    }).map(function (a) {
      return { label: a.label, action: function () { a.action(ctx); } };
    });
    // #24 CONTEXT-AWARE contributions from OTHER registries: any window.RemoteWs*
    // registry may expose an openWithActions(ctx) -> [{label, action}] to add
    // entries (e.g. a reachable PlantUML service, a matching data source). This
    // generalizes open-with so adding a contributor is one method, not an edit
    // to this builder. Contributions append after the built-in actions.
    try {
      Object.keys(window).forEach(function (k) {
        if (k.indexOf("RemoteWs") !== 0) return;
        var reg = window[k];
        if (reg && typeof reg.openWithActions === "function") {
          var extra = reg.openWithActions(ctx) || [];
          extra.forEach(function (a) {
            if (a && a.label && typeof a.action === "function") targets.push({ label: a.label, action: a.action });
          });
        }
      });
    } catch (e) { /* best-effort */ }
    // #14: fold declared workspace_surfaces (file_handler + kind:action on:file)
    // into the Open-with menu so a NEW file-opener/action from ANY app appears
    // without editing this list. Reads the already-fetched surface catalog
    // (state._wfSurfaces); each surface's op/url is invoked via _wfSurfaceInvoke.
    try {
      _wfFileSurfaceTargets(ctx).forEach(function (t) { targets.push(t); });
    } catch (e) { /* best-effort */ }
    _popupMenu(anchor, targets);
  }

  // #14: build Open-with entries from the declared surface catalog for THIS
  // file. file_handler surfaces whose ext matches ctx.ext, plus kind:action
  // surfaces with on:"file" (accepts omitted, or includes ctx.ext). Each entry's
  // action invokes the surface op (POST /v1/apps/<app>/<op>) or opens its url.
  // A declared file_handler `ext` matches when the file NAME ends with it, so a
  // multi-part extension works (".gpb.gz" for x.gpb.gz — the last extension
  // alone would be ".gz"). Returns the matched length (the longest declared
  // ext wins when several match), or 0 for no match.
  function _wsExtMatchLen(name, exts) {
    var low = String(name || "").toLowerCase(), best = 0;
    (exts || []).forEach(function (e) {
      e = String(e || "").toLowerCase();
      if (!e) return;
      if (e.charAt(0) !== ".") e = "." + e;
      if (low.length > e.length && low.slice(-e.length) === e && e.length > best) best = e.length;
    });
    return best;
  }
  try { if (typeof window !== "undefined") window._wsExtMatchLen = _wsExtMatchLen; } catch (e) {}

  function _wfFileSurfaceTargets(ctx, catOverride) {
    var out = [];
    var cat = catOverride || null;
    if (!cat) { try { cat = state._wfSurfaces; } catch (e) { cat = null; } }
    var byKind = (cat && cat.by_kind) || {};
    var want = "." + String(ctx.ext || "").replace(/^\./, "").toLowerCase();
    var fname = String(ctx.name || ctx.path || "");
    function _extMatch(list) {
      if (!list || !list.length) return true;   // no ext restriction → applies
      if (fname && _wsExtMatchLen(fname, list) > 0) return true;   // incl. ".gpb.gz"
      return list.map(function (e) { return String(e).toLowerCase(); }).indexOf(want) >= 0;
    }
    (byKind.file_handler || []).forEach(function (s) {
      // an action:"preview" surface IS the inline preview (registered as a
      // previewer in 15_preview2c_dispatch) — not an Open-with entry
      if (!s || s.action === "preview" || !_extMatch(s.ext)) return;
      var label = (s.icon ? s.icon + " " : "") + (s.label || ("Open with " + s.app_id));
      out.push({ label: label, action: function () { _wfSurfaceInvoke(s, ctx); } });
    });
    (byKind.action || []).forEach(function (s) {
      if (!s || (s.on && s.on !== "file")) return;
      if (s.accepts && !_extMatch(s.accepts)) return;
      var label = (s.icon ? s.icon + " " : "") + (s.label || s.id || s.app_id);
      out.push({ label: label, action: function () { _wfSurfaceInvoke(s, ctx); } });
    });
    return out;
  }

  // #14: invoke a declared surface against a file/folder context. A surface with
  // a `url` opens it in a new tab (with ?src=<vfs url>); a surface with an `op`
  // POSTs to /v1/apps/<app>/<op> passing the item url (+ a folder save_to for a
  // folder action). Best-effort + status-reported; never throws into the menu.
  function _wfSurfaceInvoke(s, ctx) {
    try {
      if (!s) return;
      var url = (ctx && ctx.path) ? sshUrl(ctx.path) : "";
      if (s.url) {
        var u = s.url + (s.url.indexOf("?") >= 0 ? "&" : "?") + "src=" + encodeURIComponent(url);
        window.open(u, "_blank");
        return;
      }
      var opId = s.op || "";
      if (!opId) { status("surface has no op/url"); return; }
      var appId = opId.indexOf("/") >= 0 ? opId.slice(0, opId.lastIndexOf(".")) : s.app_id;
      var op = opId.indexOf("/") >= 0 ? opId.slice(opId.lastIndexOf(".") + 1) : opId;
      // a folder action saves INTO the folder; a file handler acts ON the file.
      var body = (s.on === "folder")
        ? { save_to: url, url: "", confirm: true }
        : { url: url, confirm: true };
      status((s.label || op) + "…");
      fetch("/v1/apps/" + appId + "/" + op, {
        method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json", "X-Confirm": "true" },
        body: JSON.stringify(body)
      }).then(function (r) { return r.json(); }).then(function (j) {
        status((j && j.ok) ? ((s.label || op) + " done") : ((s.label || op) + " failed: " + ((j && (j._error || j.error)) || "error")));
      }).catch(function (e) { status((s.label || op) + " failed: " + (e && e.message)); });
    } catch (e) { try { status("surface action failed: " + e.message); } catch (e2) {} }
  }
  // expose for the folder context menu (#14 on:"folder" actions) + tests
  try { window.RemoteWsSurfaceInvoke = _wfSurfaceInvoke; } catch (e) {}
  try { window.RemoteWsFileSurfaceTargets = _wfFileSurfaceTargets; } catch (e) {}
  // Shared lightweight positioned menu (anchored under a button). targets:
  // [{label, action}]. Reused by openWithMenu + downloadAsMenu.
  function _popupMenu(anchor, targets) {
    var old = document.getElementById("ws-ow-menu"); if (old) old.remove();
    var menu = document.createElement("div"); menu.id = "ws-ow-menu";
    menu.style.cssText = "position:fixed;z-index:10000;background:var(--bg-elevated,#2b2d31);border:1px solid var(--border,#3f4147);border-radius:6px;padding:4px;box-shadow:0 8px 24px rgba(0,0,0,.4);min-width:200px";
    var r = anchor.getBoundingClientRect();
    menu.style.left = Math.max(4, r.right - 200) + "px";
    menu.style.top = (r.bottom + 4) + "px";
    targets.forEach(function (t) {
      var it = document.createElement("div");
      it.textContent = t.label;
      it.style.cssText = "padding:6px 10px;cursor:pointer;font-size:12px;border-radius:4px;white-space:nowrap";
      it.onmouseenter = function () { it.style.background = "var(--bg-hover,#313338)"; };
      it.onmouseleave = function () { it.style.background = ""; };
      it.onclick = function () { menu.remove(); try { t.action(); } catch (e) { status(e.message); } };
      menu.appendChild(it);
    });
    document.body.appendChild(menu);
    var close = function (ev) { if (!menu.contains(ev.target) && ev.target !== anchor) { menu.remove(); document.removeEventListener("mousedown", close); } };
    setTimeout(function () { document.addEventListener("mousedown", close); }, 0);
  }

