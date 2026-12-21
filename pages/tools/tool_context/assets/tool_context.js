// tools/tool_context - per-app AI context: layers (index, sizes, too-big warning), load one layer on demand,
// edit the system prompt and layer switches (owner, versioned) and restore a saved version.
// AppUI conventions: AppUI.createApp (left = app list, content = the selected app), AppUIRouter (?app=<group>/<app>),
// AppUI.services.api.operation for every op. Served at /apps/tools/tool_context/.
(function () {
  "use strict";
  var APP = "tools/tool_context", NS = "tool_context";
  var router = null, app = null, body = null, tree = null, apps = [];
  var LAYERS = [["system_prompt", "System prompt"], ["tools", "Recommended tools"], ["guide", "Tool guide"], ["docs", "App docs"],
                ["rules", "Engineering rules"], ["backend", "Backend context"], ["memory", "Kiro memory (personal)"]];

  function op(name, args) {
    return AppUI.services.api.operation(APP, name, args || {}).then(function (r) {
      if (r && r.ok === false) throw new Error(r.error || r._error || "request failed");
      return r;
    });
  }
  function el(tag, text, cls) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function status(t) { if (app && app.setStatus) app.setStatus(t); }
  function fail(e) { body.replaceChildren(el("p", "Failed: " + (e && e.message || e), "tc-bad")); }
  function kb(n) { return n >= 1024 ? (n / 1024).toFixed(1) + " KB" : n + " B"; }
  function when(t) { return t ? new Date(t * 1000).toLocaleString() : ""; }
  function selected() { return router.get("app") || ""; }

  // left sidebar: group > app > layer. Selecting an app shows its context; a layer also loads that layer on demand.
  // The same tree is the VIS provider vis://tool_context (vis_children / vis_node), so assistants browse it the same way.
  function go(appId, layer) {
    router.set("app", appId, {silent: true});
    router.set("layer", layer || "", {silent: true});
    syncTree();
    route();
  }
  function syncTree() {
    if (!tree) return;
    var id = selected(), layer = router.get("layer") || "";
    if (id) { try { tree.setActive(layer ? id + "#" + layer : id); } catch (_e) { /* not expanded yet */ } }
  }
  // Groups and apps start collapsed and load their children when opened (onExpand), so 100+ apps x 7 layers are not all in the DOM.
  function groupNodes() {
    var groups = {};
    apps.forEach(function (a) { var g = a.app.split("/")[0]; groups[g] = (groups[g] || 0) + 1; });
    return Object.keys(groups).sort().map(function (g) { return {name: g, path: "g:" + g, hasChildren: true, data: {count: groups[g]}}; });
  }
  function appNodes(g) {
    return apps.filter(function (a) { return a.app.split("/")[0] === g; }).map(function (a) {
      return {name: a.app.slice(g.length + 1), path: a.app, hasChildren: true,
              data: {app: a.app, version: a.version, custom: a.custom_prompt, changed: a.layers_changed.length}};
    });
  }
  function layerNodes(appId) {
    return LAYERS.map(function (l) { return {name: l[1], path: appId + "#" + l[0], hasChildren: false, data: {app: appId, layer: l[0]}}; });
  }
  function mountTree(host) {
    var box = el("div", null, "tc-side");
    host.appendChild(box);
    tree = AppUI.components.Tree.create({
      container: box, searchable: true, searchPlaceholder: "Filter apps...", storageKey: "tool_context.tree",
      decorateRow: function (node, row) {
        var d = node.data || {};
        if (d.count) row.appendChild(el("span", String(d.count), "tc-badge"));
        else if (d.version) row.appendChild(el("span", (d.custom ? "custom " : "") + "v" + d.version, "tc-badge"));
        else if (d.changed) row.appendChild(el("span", "switches", "tc-badge"));
      },
      onExpand: function (node, callback) {
        callback(node.path.indexOf("g:") === 0 ? appNodes(node.path.slice(2)) : layerNodes(node.path));
      },
      onSelect: function (node) {
        var d = node.data;
        if (d && d.app) go(d.app, d.layer || "");
      }});
    loadApps();
    return function () { if (tree) tree.destroy(); tree = null; };
  }
  function loadApps() {
    return op("list", {limit: 1000}).then(function (r) {
      apps = r.apps || [];
      if (tree) { tree.setRoots(groupNodes()); syncTree(); }
      status(apps.length + " apps");
    }).catch(fail);
  }

  function route() {
    var id = selected();
    if (!id) { body.replaceChildren(el("p", "Pick an app on the left to see the context an assistant gets for it.", "tc-dim")); return; }
    body.replaceChildren(el("p", "loading...", "tc-dim"));
    Promise.all([op("get", {app: id}), op("history", {app: id})]).then(function (rs) { view(id, rs[0], rs[1]); }).catch(fail);
  }

  function view(id, got, hist) {
    body.replaceChildren();
    var head = el("div", null, "tc-head");
    head.appendChild(el("h2", id));
    head.appendChild(el("span", "v" + got.version + " - " + kb(got.total_bytes) + " loaded in full (advised " + kb(got.budget) + ")", "tc-dim"));
    var bar = el("div", null, "tc-bar" + (got.over_budget ? " over" : "")), fill = el("span");
    fill.style.width = Math.min(100, Math.round(got.total_bytes * 100 / Math.max(1, got.budget))) + "%";
    bar.appendChild(fill);
    head.appendChild(bar);
    body.appendChild(head);
    (got.warnings || []).forEach(function (w) { body.appendChild(el("div", w, "tc-warn")); });

    var table = el("table", null, "tc-layers"), thead = el("thead"), hr = el("tr");
    ["On", "Layer", "Size", "Summary", ""].forEach(function (h) { hr.appendChild(el("th", h)); });
    thead.appendChild(hr); table.appendChild(thead);
    var tbody = el("tbody"), switches = {};
    got.layers.forEach(function (l) {
      var tr = el("tr"), td0 = el("td"), box = el("input");
      box.type = "checkbox"; box.checked = !!l.enabled; box.setAttribute("aria-label", "Include " + l.title);
      box.addEventListener("change", function () { switches[l.id] = box.checked; });
      td0.appendChild(box); tr.appendChild(td0);
      tr.appendChild(el("td", l.title + (l.custom ? " (custom)" : "") + (l.trusted ? "" : " - untrusted data")));
      tr.appendChild(el("td", kb(l.bytes), "n"));
      tr.appendChild(el("td", l.summary || "(empty)", "sum"));
      var tdv = el("td"), b = el("button", "Load");
      b.type = "button";
      b.addEventListener("click", function () { loadLayer(id, l.id, out); });
      tdv.appendChild(b); tr.appendChild(tdv);
      tbody.appendChild(tr);
    });
    table.appendChild(tbody); body.appendChild(table);
    var out = el("div"); body.appendChild(out);
    if (router.get("layer")) loadLayer(id, router.get("layer"), out);

    var actions = el("div", null, "tc-actions"), save = el("button", "Save layer switches");
    save.type = "button";
    save.addEventListener("click", function () { saveSettings(id, {layers: switches}, "layer switches"); });
    actions.appendChild(save);
    body.appendChild(actions);

    var edit = el("div", null, "tc-edit");
    edit.appendChild(el("h3", "System prompt"));
    var area = el("textarea"), cur = (got.layers.filter(function (l) { return l.id === "system_prompt"; })[0] || {});
    area.setAttribute("aria-label", "System prompt");
    area.value = "";
    edit.appendChild(area); body.appendChild(edit);
    op("get", {app: id, layer: "system_prompt"}).then(function (r) {
      area.value = ((r.layers || []).filter(function (l) { return l.id === "system_prompt"; })[0] || {}).text || "";
    });
    var note = el("input"); note.placeholder = "note (why)"; note.setAttribute("aria-label", "Note");
    var btnSave = el("button", "Save system prompt"), btnReset = el("button", "Back to default");
    btnSave.type = btnReset.type = "button";
    btnSave.addEventListener("click", function () { saveSettings(id, {system_prompt: area.value, note: note.value}, "system prompt"); });
    btnReset.addEventListener("click", function () {
      AppUI.components.Dialog.confirm("Reset the system prompt and layer switches of " + id + " to the defaults?", function () {
        saveSettings(id, {reset: true, note: note.value || "reset"}, "reset");
      });
    });
    var row = el("div", null, "tc-actions");
    [note, btnSave, btnReset].forEach(function (x) { row.appendChild(x); });
    body.appendChild(row);
    status(id + ": " + (cur.bytes || 0) + " B prompt");

    body.appendChild(el("h3", "History"));
    if (!(hist.history || []).length) body.appendChild(el("p", "No saved versions yet.", "tc-dim"));
    (hist.history || []).forEach(function (h) {
      var r = el("div", null, "tc-actions");
      r.appendChild(el("span", "v" + h.version + " - " + when(h.ts) + " - " + (h.by || "") + (h.note ? " - " + h.note : "")));
      var rb = el("button", "Restore"); rb.type = "button";
      rb.addEventListener("click", function () {
        AppUI.components.Dialog.confirm("Restore v" + h.version + " of " + id + "? It is saved as a new version.", function () {
          op("restore", {app: id, version: h.version, confirm: true}).then(function () { loadApps(); route(); status("restored v" + h.version); }).catch(fail);
        });
      });
      r.appendChild(rb); body.appendChild(r);
    });
  }

  function loadLayer(id, layer, host, offset) {
    host.replaceChildren(el("p", "loading...", "tc-dim"));
    op("get", {app: id, layer: layer, offset: offset || 0}).then(function (r) {
      var l = r.layers.filter(function (x) { return x.id === layer; })[0] || {};
      host.replaceChildren(el("h3", l.title + " (" + kb(l.bytes) + ")"), el("div", l.text || "(empty)", "tc-pre"));
      if (l.more) {
        var more = el("button", "Load next page"); more.type = "button";
        more.addEventListener("click", function () { loadLayer(id, layer, host, (offset || 0) + 16000); });
        host.appendChild(more);
      }
    }).catch(function (e) { host.replaceChildren(el("p", "Failed: " + e.message, "tc-bad")); });
  }

  function saveSettings(id, args, what) {
    op("set", Object.assign({app: id, confirm: true}, args)).then(function (r) {
      status(what + " saved as v" + r.version); loadApps(); route();
    }).catch(fail);
  }

  window.AppUIReady.then(function () { return AppUIAssets.load("tree"); }).then(function () {
    AppUIRouter.alias(NS, "app", "app");
    AppUIRouter.alias(NS, "layer", "layer");
    router = AppUIRouter.create(NS, function () { syncTree(); route(); });
    app = AppUI.createApp({
      id: "tools-tool_context", title: "Tool Context", menubar: {theme: true}, statusBar: {},
      menu: {View: [{id: "refresh", label: "Refresh"}]},
      onAction: function (_menu, id) { if (id === "refresh") { loadApps(); route(); } },
      leftSidebar: {width: 320, tabs: [{id: "apps", label: "Apps", active: true, render: mountTree}]},
      content: {body: function (host) { body = el("div", null, "tc-body"); host.replaceChildren(body); route(); }}
    });
  });
})();
