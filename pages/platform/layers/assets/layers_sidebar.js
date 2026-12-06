// platform/layers - the LAYERS sidebar: browse VFS (files), VIS (structured providers) and VRS (retrieval
// collections) from any app page, grouped by the app that supplies each endpoint (the host app's own first).
//
// A thin wrapper over the shared AppUI component AppUILayerBrowser (framework/appui/src/features/layer-browser.js,
// bundle "layerBrowser") - a page that needs the same browser OUTSIDE a sidebar creates that component directly.
//
// A page shows the sidebar with a manifest line:
//   "sidebars_shown": [{"type": "layers", "host_hooks": "<my.hooks>", "config": {"layers": ["vfs", "vis", "vrs"]}}]
// and (optional) receives what the user picks:
//   AppUIHostHooks.register("<my.hooks>", { onSelect: function (sel) { ... } })
//   sel = {action: "select" | "use", layer, uri, name, kind, app_id, node}
// Every pick is also a DOM event on window: "layers:selected" / "layers:use" with the same detail.
// config: layers (which tabs, default all), title, use_label (the Use button), accept (vfs only: [".pptx", ...] -
// files the Use button takes; folders are always taken).
(function () {
  "use strict";
  function mountSidebar(outer, ctx) {
    var handle = null, dead = false;
    outer.innerHTML = '<div style="padding:10px;color:var(--text-muted)">Loading layers…</div>';
    (window.AppUILayerBrowser ? Promise.resolve() : window.AppUIAssets.load("layerBrowser")).then(function () {
      if (dead) return;
      handle = window.AppUILayerBrowser.create(outer, (ctx && ctx.config) || {});
    }).catch(function (e) {
      if (!dead) outer.textContent = "Layers unavailable: " + ((e && e.message) || e);
    });
    return function cleanup() {
      dead = true;
      try { if (handle) handle.destroy(); } catch (_e) { /* already gone */ }
    };
  }

  var DEF = {id: "platform/layers", title: "Layers", sidebarType: "layers", mount: mountSidebar, mountSidebar: mountSidebar};
  if (window.AppUIPanelApp) { try { window.AppUIPanelApp.registerSidebarType(DEF); } catch (_e) { /* shell not ready */ } }
  window.LayersSidebar = DEF;
})();
