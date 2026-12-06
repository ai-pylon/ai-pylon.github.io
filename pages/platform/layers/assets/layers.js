// platform/layers - the app's own page: a test bench for the Layers sidebar it supplies. The sidebar is mounted
// exactly the way any other app gets it (this app's manifest `sidebars_shown` + AppUIPanelApp.mountDeclaredSidebars),
// and every pick it reports through the host hook / the DOM events is listed here.
(function () {
  "use strict";
  var APP = "platform/layers";
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
    return {"&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;"}[c]; }); }
  var log = [];

  function render(el) {
    el.innerHTML = '<div style="padding:14px 18px;max-width:900px;font-size:13px;line-height:1.5">' +
      "<h2 style=\"margin:0 0 6px\">🧭 Layers</h2>" +
      "<p>The sidebar on the right browses the workspace layers - <b>VFS</b> (files), <b>VIS</b> (structured " +
      "providers) and <b>VRS</b> (retrieval collections) - grouped by the app that supplies each endpoint. Any app " +
      "shows it with one manifest line:</p>" +
      '<pre style="background:var(--bg-elevated);padding:8px;border-radius:6px;overflow:auto">"sidebars_shown": [{"type": "layers", ' +
      '"host_hooks": "my.layers", "config": {"layers": ["vfs", "vis", "vrs"]}}]</pre>' +
      "<p>and gets what the user picks through <code>AppUIHostHooks.register(\"my.layers\", {onSelect})</code> or the " +
      "window events <code>layers:selected</code> / <code>layers:use</code>.</p>" +
      '<h3 style="margin:14px 0 4px">Picks</h3><div id="ly-log" style="font-family:var(--font-mono,monospace);font-size:12px">' +
      '<span style="color:var(--text-muted)">Select a node in the sidebar…</span></div></div>';
  }
  function note(sel) {
    log.unshift(sel);
    log = log.slice(0, 30);
    var el = document.getElementById("ly-log");
    if (el) el.innerHTML = log.map(function (s) {
      return "<div>" + esc(s.action) + " · " + esc(s.layer) + " · " + esc(s.uri) + (s.app_id ? " <span style=\"color:var(--text-muted)\">(" +
        esc(s.app_id) + ")</span>" : "") + "</div>";
    }).join("");
  }

  window.AppUIReady.then(function () {
    AppUI.createApp({id: "platform-layers", title: "Layers", content: {render: render}, statusbar: {}});
    if (window.AppUIHostHooks) AppUIHostHooks.register("layers.page", {onSelect: note});
    AppUIAssets.load("feedback").then(function () {
      if (window.AppUIPanelApp && AppUIPanelApp.mountDeclaredSidebars) return AppUIPanelApp.mountDeclaredSidebars({appId: APP});
    }).catch(function (e) { console.warn("layers: sidebar not mounted", e); });
  });
})();
