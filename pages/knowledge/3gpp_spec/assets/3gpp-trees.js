// Lazy specs/meeting trees backed by the shared AppUI tree component.
(function (global) {
  "use strict";
  function create(deps) {
    var api = deps.api, esc = deps.esc, _els = deps.elements, switchTab = deps.switchTab;
    var showVersions = deps.showVersions, downloadSeries = deps.downloadSeries;
// ================================================================= trees ===
// Uses the shared AppUITree component (file-explorer style, lazy onExpand).

// ---- Specs tab (series → specs) -----------------------------------------
async function renderSpecsTree(host) {
  _els.specsTree = host;
  host.classList.add("g-tree");
  host.innerHTML =
    '<div class="g-sidebar-bar g-bar">' +
      '<button id="g-dl-series" class="primary" disabled title="Select a series node, then download the latest version of every spec in it">⤓ Download latest (series)</button>' +
    '</div>' +
    '<div id="g-specs-treehost" class="g-treehost"><div class="empty">loading series…</div></div>';
  var treeHost = host.querySelector("#g-specs-treehost");
  var dlBtn = host.querySelector("#g-dl-series");

  var r = await api("specs.series", {});
  if (!r.ok) { treeHost.innerHTML = '<div class="empty">series error</div>'; return; }

  // series node → tree node; its children (specs) load lazily via onExpand.
  function seriesNodes() {
    return (r.series || []).map(function (s) {
      var num = s.id || s.series || s.number;
      var name = s.name || s.description || "";
      return { name: num + (name ? "  " + name : ""), path: "series/" + num,
               icon: "📁", hasChildren: true,
               data: { kind: "series", series: num } };
    });
  }

  if (!(window.AppUITree && AppUITree.create)) {
    treeHost.innerHTML = '<div class="empty">AppUITree unavailable</div>'; return;
  }
  var tree = AppUITree.create({
    container: treeHost,
    storageKey: "3gpp:specs-tree",
    onExpand: async function (node, cb) {
      var d = node && node.data;
      if (!d || d.kind !== "series") { cb([]); return; }
      var lr = await api("specs.list", { series: d.series });
      var specs = (lr.ok && lr.specs) || [];
      cb(specs.map(function (sp) {
        return { name: sp.number + (sp.title ? "  " + sp.title : ""),
                 path: "series/" + d.series + "/" + sp.number, icon: "📄",
                 hasChildren: false,
                 data: { kind: "spec", spec: sp.number, title: sp.title || "" } };
      }));
    },
    onSelect: function (node) {
      var d = node && node.data; if (!d) return;
      if (d.kind === "series") {
        _selectedSeries = d.series;
        dlBtn.disabled = false;
        dlBtn.textContent = "⤓ Download latest — series " + d.series;
      } else if (d.kind === "spec") {
        switchTab("specs");
        showVersions(d.spec, d.title);
      }
    },
  });
  tree.setRoots(seriesNodes());

  dlBtn.addEventListener("click", function () {
    if (_selectedSeries) downloadSeries(_selectedSeries);
  });
}

var _selectedSeries = null;

    return { renderSpecsTree: renderSpecsTree };
  }
  global.ThreeGppTrees = { create: create };
})(window);
