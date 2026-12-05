/* Gallery demo for overflow-bar.js - shown by the AppUI Guide (platform/appui_guide) Components gallery.
 * Kept next to the component; the AppUI catalog (framework/appui_catalog.py) finds it by the .demo.js suffix.
 * demo(host, kit) mounts into host and may return a cleanup (function or {destroy}); kit = {el, btn, esc}. */
(function () {
  var kit = window.AppUIDemos.kit, el = kit.el, btn = kit.btn;
  AppUIDemos.register({
    name: "Overflow bar",
    global: "AppUIOverflowBar",
    what: "A one-row button bar that never scrolls sideways: buttons that do not fit move into a '\u22EF' menu",
    code: "const ob = AppUIOverflowBar.attach(bar, {label: 'More actions'});  // children with data-keep always stay\n// ob.update() after changing buttons by hand; ob.destroy() to undo",
    demo: function (host) {
      var out = el("div", {style: "font-size:12px;color:var(--text-muted);margin-top:6px"});
      var bar = el("div", {style: "display:flex;gap:6px;align-items:center;padding:6px;border:1px solid var(--border);resize:horizontal;overflow:hidden;width:420px;max-width:100%"});
      ["Check", "Coverage", "History", "Export", "Compare with\u2026", "Open in tab", "Copy link"].forEach(function (t) {
        bar.appendChild(btn(t, function () { out.textContent = "clicked: " + t; }));
      });
      var keep = btn("\uD83C\uDD95 New", function () { out.textContent = "clicked: New (kept)"; });
      keep.setAttribute("data-keep", "1");
      bar.appendChild(keep);
      host.appendChild(el("div", {style: "font-size:12px;margin-bottom:6px", text: "Drag the bar's bottom-right corner to make it narrower."}));
      host.appendChild(bar);
      host.appendChild(out);
      return AppUIOverflowBar.attach(bar, {label: "More actions"});
    },
  });
})();
