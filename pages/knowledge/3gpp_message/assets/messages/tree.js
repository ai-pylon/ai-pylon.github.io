// ----------------------------------------------------------------- tree ---
async function renderTree(host) {
  _els.tree = host;
  host.classList.add("g-tree");
  host.innerHTML = '<div id="msg-treehost" class="g-treehost"><div class="empty">loading…</div></div>';
  var treeHost = host.querySelector("#msg-treehost");
  if (!(window.AppUITree && AppUITree.create)) {
    treeHost.innerHTML = '<div class="empty">AppUITree unavailable</div>'; return;
  }
  var tree = AppUITree.create({
    route: false, // navigation.js owns the app's IE deep link
    container: treeHost,
    storageKey: "3gpp-message:tree",
    onExpand: async function (node, cb) {
      var d = node && node.data; if (!d) { cb([]); return; }
      if (d.kind === "spec") {
        // spec → two group nodes (Messages, IEs). Clause numbering differs by
        // family (RAN3 9.2/9.3, NAS 8/9, RRC ASN.1) so the labels stay generic;
        // the group='message'|'ie' filter is clause-agnostic server-side.
        cb([
          { name: "Messages", path: d.spec + "/msg", icon: "📨", hasChildren: true,
            data: { kind: "group", spec: d.spec, group: "message" } },
          { name: "IEs", path: d.spec + "/ie", icon: "🔩", hasChildren: true,
            data: { kind: "group", spec: d.spec, group: "ie" } },
        ]);
      } else if (d.kind === "group") {
        var r = await api("specs.ie_list", { spec: d.spec, group: d.group });
        var defs = (r.ok && r.definitions) || [];
        cb(defs.map(function (x) {
          return { name: x.section + "  " + x.name, path: d.spec + "/" + x.section,
                   icon: d.group === "message" ? "📨" : "🔩", hasChildren: false,
                   data: { kind: "def", spec: d.spec, section: x.section, name: x.name } };
        }));
      } else { cb([]); }
    },
    onSelect: function (node) {
      var d = node && node.data; if (!d || d.kind !== "def") return;
      // set the spec selector + open the definition in the content view
      var sel = _els.content && _els.content.querySelector("#ie-spec");
      if (sel) sel.value = d.spec;
      if (ie && ie.openSection) ie.openSection(d.spec, d.section, true, d.name);
    },
  });
  tree.setRoots(INTERFACE_SPECS.map(function (s) {
    return { name: s.label, path: s.id, icon: "📡", hasChildren: true,
             data: { kind: "spec", spec: s.id } };
  }));
  return host;
}

