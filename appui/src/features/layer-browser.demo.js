/* Gallery demo for layer-browser.js - shown by the AppUI Guide (platform/appui_guide) Components gallery.
 * Kept next to the component; the AppUI catalog (framework/appui_catalog.py) finds it by the .demo.js suffix.
 * demo(host, kit) mounts into host and may return a cleanup (function or {destroy}); kit = {el, btn, esc}. */
(function () {
  var kit = window.AppUIDemos.kit, el = kit.el;
  AppUIDemos.register({
    name: "LayerBrowser", global: "AppUILayerBrowser",
    needs: ["layerBrowser"],
    what: "One tree over the workspace layers - VFS files, VIS structured providers, VRS retrieval collections - served by platform/layers; Enter in the filter searches the layer, Link here records a node in the active workspace.",
    code: "var lb = AppUILayerBrowser.create(host, { layers: ['vfs', 'vis'], title: 'Pick a source',\n  onSelect: function (sel) { if (sel.action === 'use') use(sel.uri); } });\n// later: lb.destroy();",
    demo: function (host) {
      var box = el("div", { style: "width:100%;height:360px;border:1px solid var(--border);border-radius:6px;overflow:hidden" });
      var out = el("div", { style: "font:11px var(--font-mono,monospace);color:var(--text-muted);margin-top:6px" });
      host.appendChild(box);
      host.appendChild(out);
      out.textContent = "pick a node…";
      return AppUILayerBrowser.create(box, { title: "Layers (demo)", app_id: "platform/appui_guide",
        onSelect: function (sel) { out.textContent = sel.action + " · " + sel.layer + " · " + sel.uri; } });
    },
  });
})();
