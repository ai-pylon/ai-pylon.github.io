/* Gallery demo for tree-select.js - shown by the AppUI Guide (platform/appui_guide) Components gallery.
 * Kept next to the component; the AppUI catalog (framework/appui_catalog.py) finds it by the .demo.js suffix. */
(function () {
  var kit = window.AppUIDemos.kit, el = kit.el;
  AppUIDemos.register({
    name: "Tree select",
    global: "AppUITreeSelect",
    what: "A filterable, folded tree of choices (sub-items under their parent) with tick boxes: a name picks only that one, its box adds one. Builds rows in windows, so 800+ choices stay cheap. Used by the request dialog and the FPT page's Programs field.",
    code: "var t = AppUITreeSelect.create({ choices: [{value:'1',label:'RAN'},{value:'11',label:'Tribe A',parent:'1'}],\n  selected: function () { return chosen; },\n  onPick: function (v) { chosen = [v]; t.paint(); }, onTick: function (v) { toggle(v); t.paint(); } });\nhost.appendChild(t.el);",
    demo: function (host) {
      var chosen = ["11"];
      var choices = [{ value: "1", label: "RAN" }, { value: "11", label: "RAN Tribe A", parent: "1" }, { value: "12", label: "RAN Tribe B", parent: "1" },
        { value: "121", label: "Tribe B - Energy", parent: "12" }, { value: "2", label: "Core" }, { value: "21", label: "Core Tribe C", parent: "2" }];
      var out = el("div", "font-size:11px;color:var(--text-muted);margin-top:6px");
      function said() { out.textContent = "chosen: " + (chosen.join(", ") || "none"); }
      var t = AppUITreeSelect.create({ choices: choices, key: "demo", selected: function () { return chosen; },
        onPick: function (v) { chosen = [String(v)]; t.paint(); said(); },
        onTick: function (v) { var i = chosen.indexOf(String(v)); if (i >= 0) chosen.splice(i, 1); else chosen.push(String(v)); t.paint(); said(); } });
      var box = el("div", "max-width:360px;border:1px solid var(--border);border-radius:6px;padding:6px");
      box.appendChild(t.el);
      host.appendChild(box);
      host.appendChild(out);
      said();
    },
  });
})();
