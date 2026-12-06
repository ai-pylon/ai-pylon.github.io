  // APP-PAGE TABS — a file shown by an app's previewer page in its OWN content
  // tab (path "app-page:<page url>"), e.g. the parquet open in the Parquet
  // Viewer in one tab and the same file charted by analytics/charts with a SQL
  // in another. The chat opens one with a fenced ```ws-open {…}``` block in its reply
  // (every backend; _wsChatResponse below) — or a host UI tool call (CAP.onToolCall → _wsChatToolCall).
  var _APP_PAGE = "app-page:";

  // previewer specs (GET /v1/previewers, cached by _loadAppPreviewers) whose
  // ext matches the file name
  function _wsPreviewersFor(name) {
    return (state._appPreviewers || []).filter(function (s) {
      return typeof _wsExtMatchLen === "function" && _wsExtMatchLen(String(name || ""), s.ext || []) > 0;
    });
  }
  function _wsAppPageUrl(spec, src, params) {
    var q = ["src=" + encodeURIComponent(src)];
    Object.keys(params || {}).forEach(function (k) {
      var v = params[k];
      if (v != null && v !== "" && typeof v !== "object") q.push(encodeURIComponent(k) + "=" + encodeURIComponent(String(v)));
    });
    return spec.url + (spec.url.indexOf("?") >= 0 ? "&" : "?") + q.join("&");
  }
  // the header + iframe an app previewer renders in (inline preview AND tabs)
  function _wsAppFrameHtml(s, page) {
    return '<div style="display:flex;flex-direction:column;height:100%;min-height:420px">' +
      '<div style="flex:0 0 auto;display:flex;gap:8px;align-items:center;padding:4px 8px;font-size:11px;' +
      'color:var(--text-muted,#949ba4);border-bottom:1px solid var(--border,#3f4147)">' +
      '<span>' + esc((s.icon ? s.icon + " " : "") + (s.label || s.app_id)) + ' · ' + esc(s.app_id || "") + '</span>' +
      '<a href="' + esc(page) + '" target="_blank" rel="noopener" style="margin-left:auto;color:var(--accent,#5865f2);text-decoration:none">↗ open full</a></div>' +
      '<iframe src="' + esc(page + "&embed=1") + '" title="' + esc(s.label || s.app_id || "preview") + '" ' +
      'style="flex:1 1 auto;width:100%;border:0;min-height:0;background:var(--bg-primary,#1e1e1e)"></iframe></div>';
  }
  // the app now SHOWING a file → the chat binds its declared tools (viewer_*)
  function _wsSetActiveViewer(s, src, path, box) {
    state._activeViewer = { app_id: s.app_id, label: s.label || s.app_id, src: src, path: path,
                            tools: (s.chat && s.chat.tools) || [], about: (s.chat && s.chat.about) || "",
                            frame: box.querySelector("iframe"), state: null };
  }
  function _wsOpenAppPageTab(spec, src, params, title) {
    var url = _wsAppPageUrl(spec, src, params);
    var name = title || ((spec.icon ? spec.icon + " " : "") + (spec.label || spec.app_id) + " · " + String(src).split("/").pop());
    previewFile(name, _APP_PAGE + url);
  }
  // previewFile routes an "app-page:" path here (also on tab switch / restore)
  function _wsRenderAppPageTab(name, path) {
    var url = String(path).slice(_APP_PAGE.length);
    var host = _contentBody() || state._contentHost || document.querySelector("#app-content");
    if (!host) return;
    try {
      var tb = _contentTabs.ensure(host);
      _contentTabs.openTab(name, path);
      if (tb) host = tb.body;
    } catch (e) {}
    // like a folder tab: the strip lives in the fixed top band, and the previous
    // file's header (#ws-header: title + previewer select) must not linger above
    // an app page, which brings its own header.
    try {
      if (state._contentTop) {
        var bar = state._contentTabs.barEl && state._contentTabs.barEl();
        if (bar && bar.parentNode !== state._contentTop) state._contentTop.insertBefore(bar, state._contentTop.firstChild);
        var sh = state._contentTop.querySelector("#ws-header");
        if (sh) sh.parentNode.removeChild(sh);
      }
    } catch (e) {}
    var base = url.split("?")[0], src = "";
    try { src = new URLSearchParams(url.split("?")[1] || "").get("src") || ""; } catch (e) {}
    var spec = (state._appPreviewers || []).filter(function (s) { return s.url === base; })[0]
            || { app_id: "", label: name, url: base };
    host.innerHTML = _wsAppFrameHtml(spec, url);
    if (spec.app_id) _wsSetActiveViewer(spec, src, path, host);
  }

  // The chat's UI tools (performed here). Called for each streamed tool frame
  // (running + completed) → de-duplicate by name+args.
  var _wsToolSeen = Object.create(null);
  function _wsChatToolCall(name, args) {
    if (name !== "ui_open_tab" && name !== "ui_set_view") return;
    var a = args || {};
    if (typeof a === "string") { try { a = JSON.parse(a); } catch (e) { a = {}; } }
    var sig = name + "|" + JSON.stringify(a), now = Date.now();
    if (_wsToolSeen[sig] && now - _wsToolSeen[sig] < 30000) return;
    _wsToolSeen[sig] = now;
    if (name === "ui_set_view") return _wsSetView(a);
    var av = (typeof _wsActiveViewer === "function") ? _wsActiveViewer() : null;
    var src = String(a.src || (av && av.src) || "");
    if (!src) {
      try { var c = _currentViewContext(); src = (c && c.current_file) || ""; } catch (e) {}
    }
    if (!src) { try { status("chat: no file to open"); } catch (e) {} return; }
    if (!/^vfs:\/\//i.test(src)) src = "vfs://" + src.replace(/\\/g, "/");
    var fname = src.split("/").pop();
    if (a.app_id) {
      var spec = _wsPreviewersFor(fname).filter(function (s) { return s.app_id === a.app_id; })[0];
      if (!spec) { try { status("chat: " + a.app_id + " can't preview " + fname); } catch (e) {} return; }
      _wsOpenAppPageTab(spec, src, (a.params && typeof a.params === "object") ? a.params : {}, a.title || "");
    } else {
      previewFile(fname, src);
    }
    try { status("chat opened a tab: " + (a.app_id || "") + " " + fname); } catch (e) {}
  }
  try { window._wsChatToolCall = _wsChatToolCall; } catch (e) {}
  // fill the SHOWN viewer's SQL / filter box (it runs only with run:true)
  function _wsSetView(a) {
    var v = (typeof _wsActiveViewer === "function") ? _wsActiveViewer() : null;
    // a page that lists `accepts` gets only those; one that doesn't (an older
    // page) is still sent the command — it ignores what it can't do
    var acc = (v && v.state && v.state.accepts) || null;
    var cmd = {};
    if (typeof a.sql === "string" && (!acc || acc.indexOf("sql") >= 0)) cmd.sql = a.sql;
    else if (typeof a.where === "string" && (!acc || acc.indexOf("where") >= 0)) cmd.where = a.where;
    // report viewer: ```ws-view {"id":"C3","change":"make it per cell"|{set:…}}``` / {"id":"C3","explain":true} / {"focus":"C3"}
    // open the page's own Apply dialog (a dry-run preview; nothing is written before the user clicks Apply)
    else if (a.change != null && a.id && acc && acc.indexOf("change") >= 0) { cmd.change = a.change; cmd.id = String(a.id); if (a.after) cmd.after = String(a.after); }
    else if (a.explain && a.id && acc && acc.indexOf("explain") >= 0) { cmd.explain = String(a.id); }
    else if (a.focus && acc && acc.indexOf("focus") >= 0) { cmd.focus = String(a.focus); }
    var _known = cmd.sql != null || cmd.where != null || cmd.change != null || cmd.explain != null || cmd.focus != null;
    if (!v || !v.frame || !_known) {
      try { status("chat: the shown view has no " + (a.sql != null ? "SQL" : "filter") + " box to fill"); } catch (e) {}
      return;
    }
    cmd.run = !!a.run;
    try { v.frame.contentWindow.postMessage({ type: "appui:view-command", command: cmd }, location.origin); } catch (e) {}
    try { status("chat filled the " + (cmd.sql != null ? "SQL" : "filter") + " box" + (cmd.run ? " and ran it" : "")); } catch (e) {}
  }
  // The chat asks for a tab / a filled viewer box with a fenced
  // ```ws-open {app_id, params, src?, title?}``` / ```ws-view {sql|where, run?}``` block in its reply.
  function _wsChatResponse(reply) {
    var re = /```ws-(open|view)\s*\n?([\s\S]*?)```/g, m, n = 0;
    while ((m = re.exec(String(reply || ""))) && n < 3) {
      try { _wsChatToolCall(m[1] === "open" ? "ui_open_tab" : "ui_set_view", JSON.parse(m[2])); n++; } catch (e) {}
    }
  }
  try { window._wsChatResponse = _wsChatResponse; } catch (e) {}
