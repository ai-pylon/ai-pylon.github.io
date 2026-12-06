// -------------------------------------------------------------- NRM tree --
// 28-series Network Resource Model: managed object classes (IOCs) in a
// containment tree; selecting one shows its attributes in the content area.
async function renderNrmTree(host) {
  host.classList.add("g-tree");
  host.innerHTML = '<div id="nrm-treehost" class="g-treehost"><div class="empty">loading NRM…</div></div>';
  var treeHost = host.querySelector("#nrm-treehost");
  if (!(window.AppUITree && AppUITree.create)) {
    treeHost.innerHTML = '<div class="empty">AppUITree unavailable</div>'; return;
  }
  var tree = AppUITree.create({
    route: false, // navigation.js owns ?nrm= navigation
    container: treeHost,
    storageKey: "3gpp-nrm:tree",
    onExpand: async function (node, cb) {
      var d = node && node.data; if (!d) { cb([]); return; }
      if (d.kind === "spec") {
        var roots = await nrmSpecRoots(d.spec);
        if (!roots.length) {
          cb([{ name: "(no NRM IOCs — spec not ingested yet?)", path: d.spec + "/none",
                icon: "⚠", hasChildren: false, data: { kind: "info" } }]);
          return;
        }
        cb(roots.map(function (n) { return nrmNode(d.spec, n, ""); }));
      } else if (d.kind === "ioc") {
        cb((d.children || []).map(function (c) { return nrmNode(d.spec, c, d.iocpath); }));
      } else { cb([]); }
    },
    onSelect: function (node) {
      var d = node && node.data; if (!d || d.kind !== "ioc") return;
      showIoc(d.spec, d.name, d.section, d.iocpath);
    },
  });
  tree.setRoots(NRM_SPECS.map(function (s) {
    return { name: s.label, path: s.id, icon: "🗂", hasChildren: true,
             data: { kind: "spec", spec: s.id } };
  }));
  _els.nrmTree = tree;
  // if a deep link was applied before the tree existed, reveal now.
  if (_pendingNrmReveal) { var pr = _pendingNrmReveal; _pendingNrmReveal = null; revealNrm(pr.spec, pr.iocpath); }
  return host;
}

// Auto-expand the NRM tree down to a deep-linked leaf, then highlight + scroll
// it into view, via the shared AppUITree.revealPath primitive. The NRM tree is
// lazy, so revealPath injects each level's children (from the in-memory spec
// tree) as it descends. `iocpath` is the containment path e.g.
// "ManagedElement/GNBDUFunction/RRMPolicyRatio" (no spec prefix).
var _pendingNrmReveal = null;
async function revealNrm(spec, iocpath) {
  var tree = _els.nrmTree;
  if (!tree) { _pendingNrmReveal = { spec: spec, iocpath: iocpath }; return; }
  var roots = await nrmSpecRoots(spec);
  if (!roots.length) return;
  // children-provider: find the ancestor node in the in-memory tree and return
  // its child nodes (shaped via nrmNode). ancestorPath is "<spec>" for level 0,
  // then "<spec>/<seg0>/…". We resolve against the roots by walking names.
  function _childrenAt(ancestorPath) {
    var rel = ancestorPath === spec ? "" : String(ancestorPath).slice(spec.length + 1);
    var segs = rel ? rel.split("/") : [];
    var level = roots, node = null, parentPath = "";
    for (var i = 0; i < segs.length; i++) {
      node = null;
      for (var j = 0; j < level.length; j++) { if (level[j].name === segs[i]) { node = level[j]; break; } }
      if (!node) return [];
      parentPath = parentPath ? parentPath + "/" + segs[i] : segs[i];
      level = node.children || [];
    }
    return level.map(function (c) { return nrmNode(spec, c, parentPath); });
  }
  var leafPath = spec + "/" + iocpath;
  await tree.revealPath(leafPath, { rootPath: spec, getChildren: _childrenAt });
}

function nrmNode(spec, n, parentPath) {
  var kids = n.children || [];
  var label = n.name + (n.attributes ? "  (" + n.attributes + " attrs)" : "");
  // iocpath is the CONTAINMENT path (e.g. GNBDUFunction/RRMPolicyRatio) so a
  // deep link / breadcrumb shows where the IOC sits, not just its bare name.
  var iocpath = (parentPath ? parentPath + "/" : "") + n.name;
  return { name: label, path: spec + "/" + iocpath, icon: kids.length ? "📦" : "🔧",
           hasChildren: kids.length > 0,
           data: { kind: "ioc", spec: spec, name: n.name, section: n.section,
                   iocpath: iocpath, children: kids } };
}

// Client-side cache of nrm.tree roots per spec (TODO #31): the whole-spec tree is
// immutable for the session, so re-expanding a spec node (or collapse→re-expand)
// reuses the fetched roots instead of re-calling nrm.tree. Keyed by spec id.
var _nrmTreeCache = {};
async function nrmSpecRoots(spec) {
  if (_nrmTreeCache[spec]) return _nrmTreeCache[spec];
  var r = await api("nrm.tree", { spec: spec });
  var roots = (r.ok && r.roots) || [];
  if (roots.length) _nrmTreeCache[spec] = roots;   // don't cache an empty/failed fetch
  return roots;
}

