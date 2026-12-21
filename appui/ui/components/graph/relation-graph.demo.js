/* Gallery demo for relation-graph.js - shown by the AppUI Guide (platform/appui_guide) Components gallery.
 * Kept next to the component; the AppUI catalog (framework/appui_catalog.py) finds it by the .demo.js suffix.
 * demo(host, kit) mounts into host and may return a cleanup (function or {destroy}); kit = {el, btn, esc}. */
(function () {
  var kit = window.AppUIDemos.kit;
  AppUIDemos.register({
    name: "RelationGraph",
    global: "AppUIRelationGraph",
    what: "Interactive relation graph: a focus box in the centre that grows top/bottom/left/right via expand handles (collapse, per-box attribute lists, double-click to re-centre, pan/zoom). The host answers onExpand with neighbour items.",
    code: "await AppUIAssets.load('graphInteractions');\nconst g = AppUIRelationGraph.create({container: host, height: 320,\n  onExpand: (node, dir) => [{id: node.id + '.' + dir, label: dir + ' of ' + node.label, edge: {label: 'via', dashed: dir === 'right'}}],\n  onFocus: (node) => g.setFocus({id: node.id, label: node.label})});\ng.setFocus({id: 'A', label: 'A'});",
    demo: function (host) {
      var box = kit.el("div"); box.style.height = "340px"; host.appendChild(box);
      var g;
      AppUIAssets.load("graphInteractions").then(function () {
        g = AppUIRelationGraph.create({
          container: box,
          directions: { top: { label: "parents" }, bottom: { label: "children" }, left: { label: "referenced by" }, right: { label: "references" } },
          onExpand: function (node, dir) {
            return [1, 2].map(function (i) {
              return { id: node.id + "." + dir[0] + i, label: node.label + "." + dir[0] + i,
                       edge: { label: dir === "left" || dir === "right" ? "ref" + i : "", dashed: dir === "left" || dir === "right",
                               reverse: dir === "left" || dir === "top", diamond: dir === "top" || dir === "bottom" } };
            });
          },
          onFocus: function (node) { g.setFocus({ id: node.id, label: node.label }); },
          onAttrs: function () { return [{ name: "id", type: "int32", key: true }, { name: "ownerRef", type: "moRef:Owner", ref: true }, { name: "userLabel", type: "string" }]; }
        });
        g.setFocus({ id: "NRCellDU", label: "NRCellDU", sub: "demo" });
      }).catch(function (e) { box.textContent = "RelationGraph demo unavailable: " + e; });
      return { destroy: function () { if (g) g.destroy(); } };
    },
  });
})();
