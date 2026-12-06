// providers/router — the endpoints of the provider layers (vfs / vis / vrs): owner app, aliases, health, naming
// conflicts, old-spelling usage, and an address box that resolves / normalizes / opens an address.
// Served at /apps/providers/router/. Every table is AppUIDataTable; the address grammar is AppUIProviderUri.
(function () {
  "use strict";
  var API = "/v1/apps/providers/router/";
  function api(op, args) {
    return fetch(API + op, {method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify(args || {})}).then(function (r) { return r.json(); });
  }
  function el(tag, css, text) {
    var n = document.createElement(tag);
    if (css) n.style.cssText = css;
    if (text != null) n.textContent = text;
    return n;
  }
  function section(host, title) {
    var h = el("h3", "margin:14px 0 6px;font-size:13px", title);
    var box = el("div", "min-height:40px");
    host.appendChild(h); host.appendChild(box);
    return box;
  }
  var STATE_ICON = {ok: "🟢 ok", slow: "🟡 slow", down: "🔴 down", pending: "⏳ probing"};

  window.AppUIReady.then(function () { return AppUIAssets.load("dataTable"); }).then(function () {
    AppUI.createApp({
      id: "providers-router",
      title: "Provider router",
      content: { render: function (root) {
        root.style.cssText = "padding:10px 14px;overflow:auto;height:100%;box-sizing:border-box";
        root.appendChild(el("div", "color:var(--text-muted);font-size:12px",
          "Grammar: <layer>://<endpoint>://<path> - vfs (files), vis (information), vrs (retrieval). " +
          "Old spellings (vis://p/x, vrs://p/c, vfs://app://<provider>/x) still resolve; store the canonical one."));

        // the address box
        var bar = el("div", "display:flex;gap:6px;margin:10px 0 4px");
        var inp = el("input", "flex:1;padding:4px 6px;font-family:monospace");
        inp.placeholder = "an address, e.g. vis://git/ih or vfs://app://repos/ih/master/README.md";
        inp.setAttribute("aria-label", "Address");
        var go = el("button", "", "Resolve");
        go.type = "button"; go.setAttribute("data-rt", "resolve");
        bar.appendChild(inp); bar.appendChild(go);
        root.appendChild(bar);
        var out = el("pre", "margin:0;padding:6px;border:1px solid var(--border);border-radius:4px;font-size:11px;white-space:pre-wrap;display:none");
        out.id = "rt-out"; out.setAttribute("aria-live", "polite");
        root.appendChild(out);
        function resolve() {
          var u = inp.value.trim();
          if (!u) return;
          Promise.all([api("resolve", {uri: u}), api("open_url", {uri: u}), api("equivalents", {uri: u})]).then(function (rs) {
            var r = rs[0], lines = [];
            if (!r.ok) lines.push("✗ " + (r.error || r._error));
            else {
              lines.push("canonical  " + r.canonical + (r.legacy ? "   (written in an old spelling)" : ""));
              lines.push("layer      " + r.layer + "   endpoint " + (r.endpoint || "-") + "   kind " + r.kind);
              lines.push("owner      " + (r.app_id || (r.known ? "file/vfs (native form)" : "unknown endpoint")));
              lines.push("path       " + (r.path || "(the endpoint root)"));
            }
            if (rs[1].open_url) lines.push("opens at   " + rs[1].open_url);
            (rs[2].equivalents || []).forEach(function (e) { lines.push("same as    " + e.uri + "  (" + e.app_id + ")"); });
            out.textContent = lines.join("\n");
            out.style.display = "";
          });
        }
        go.onclick = resolve;
        inp.addEventListener("keydown", function (e) { if (e.key === "Enter") resolve(); });

        var epBox = section(root, "Endpoints");
        var refresh = el("button", "margin-left:8px;font-size:11px", "Probe health again");
        epBox.previousSibling.appendChild(refresh);
        var table = AppUIDataTable.create({
          container: epBox, stateKey: "providers-router.endpoints", stickyHeader: true, maxRows: 500,
          getId: function (r) { return r.layer + ":" + r.endpoint; },
          empty: "No endpoints registered",
          columns: [
            {id: "layer", label: "Layer", width: "60px", sortable: true, filterable: true},
            {id: "root", label: "Root", sortable: true},
            {id: "app_id", label: "Owner app", sortable: true, filterable: true},
            {id: "label", label: "Label", sortable: true},
            {id: "aliases", label: "Aliases", render: function (r) { return (r.aliases || []).join(", "); }},
            {id: "registered_at", label: "Registered", width: "90px", sortable: true,
             render: function (r) { return r.registered_at ? new Date(r.registered_at * 1000).toLocaleTimeString() + " (runtime)" : ""; }},
            {id: "state", label: "Health", width: "90px", sortable: true, filterable: true,
             render: function (r) { return r.state ? (STATE_ICON[r.state] || r.state) : "…"; }},
            {id: "ms", label: "ms", width: "60px", sortable: true},
            {id: "error", label: "Error", render: function (r) { return r.error || ""; }},
          ],
          items: [],
        });
        var rows = [];
        function paintHealth(h) {
          var by = {};
          Object.keys(h.layers || {}).forEach(function (lay) {
            (h.layers[lay] || []).forEach(function (x) { by[lay + ":" + x.endpoint] = x; });
          });
          rows = rows.map(function (r) {
            var x = by[r.layer + ":" + r.endpoint];
            return x ? Object.assign({}, r, {state: x.state, ms: x.ms, error: x.error || ""}) : r;
          });
          table.setItems(rows);
        }
        // the server answers from its cache at once; while a layer is still being probed (refreshing) poll again
        function loadHealth(again, tries) {
          return api("health", {refresh: !!again}).then(function (h) {
            paintHealth(h);
            tries = tries || 0;
            if (h && h.refreshing && h.refreshing.length && tries < 20) setTimeout(function () { loadHealth(false, tries + 1); }, 3000);
          });
        }
        refresh.onclick = function () { loadHealth(true); };

        var confBox = section(root, "Naming conflicts");
        var conf = AppUIDataTable.create({
          container: confBox, maxRows: 200, empty: "No conflicts", getId: function (r, i) { return i; },
          columns: [{id: "layer", label: "Layer", width: "60px"}, {id: "endpoint", label: "Name"},
                    {id: "app_id", label: "App"}, {id: "problem", label: "Problem"}], items: [],
        });

        var useBox = section(root, "Old spellings parsed since the host started");
        var use = AppUIDataTable.create({
          container: useBox, maxRows: 200, empty: "None - every address arrived in the canonical form",
          getId: function (r) { return r.layer + r.endpoint + r.form; },
          columns: [{id: "layer", label: "Layer", width: "60px"}, {id: "endpoint", label: "Endpoint"},
                    {id: "form", label: "Spelling"}, {id: "count", label: "Count", width: "70px", sortable: true}],
          items: [],
        });

        api("endpoints", {}).then(function (r) {
          rows = [];
          Object.keys(r.layers || {}).forEach(function (lay) {
            (r.layers[lay] || []).forEach(function (e) { rows.push(Object.assign({layer: lay}, e)); });
          });
          table.setItems(rows);
          conf.setItems(r.conflicts || []);
          return loadHealth(false);
        });
        api("legacy_usage", {}).then(function (r) { use.setItems(r.rows || []); });

        // the git provider's caches (PROVIDERS_NEXT #14): sizes + hit counters, a prune of the memory LRUs
        var gitBox = section(root, "Git provider caches");
        var gitBtn = el("button", "margin-left:8px;font-size:11px", "Drop memory caches");
        gitBtn.type = "button";
        gitBox.previousSibling.appendChild(gitBtn);
        var gitTable = AppUIDataTable.create({
          container: gitBox, maxRows: 50, empty: "file/git is not loaded", getId: function (r) { return r.cache; },
          columns: [{id: "cache", label: "Cache"}, {id: "entries", label: "Entries / files", width: "120px"},
                    {id: "size", label: "Size", width: "110px"}, {id: "bound", label: "Bound", width: "110px"}],
          items: [],
        });
        var gitCounters = el("div", "font-size:11px;color:var(--text-muted);margin-top:4px");
        gitBox.appendChild(gitCounters);
        function mb(b) { return b == null ? "" : (b / 1048576).toFixed(b < 1048576 ? 2 : 1) + " MB"; }
        function loadGit() {
          return fetch("/v1/apps/file/git/cache_status", {method: "POST", headers: {"Content-Type": "application/json"}, body: "{}"})
            .then(function (r) { return r.json(); }).then(function (s) {
              if (!s || !s.ok) { gitTable.setItems([]); return; }
              var m = s.memory || {}, d = s.disk || {};
              gitTable.setItems([
                {cache: "memory: trees", entries: (m.trees || {}).entries, size: "", bound: (m.trees || {}).max + " entries"},
                {cache: "memory: blobs", entries: (m.blobs || {}).entries, size: mb((m.blobs || {}).bytes), bound: mb((m.blobs || {}).max_bytes)},
                {cache: "memory: name indexes", entries: (m.name_indexes || {}).entries, size: "", bound: (m.name_indexes || {}).max + " commits"},
                {cache: "memory: greps", entries: (m.greps || {}).entries, size: "", bound: (m.greps || {}).max + " entries"},
                {cache: "disk: trees", entries: (d.trees || {}).files, size: mb((d.trees || {}).bytes), bound: mb((d.trees || {}).max_bytes)},
                {cache: "disk: remote blobs", entries: (d.blobs || {}).files, size: mb((d.blobs || {}).bytes), bound: mb((d.blobs || {}).max_bytes)},
              ]);
              var c = s.counters || {};
              gitCounters.textContent = "since start - trees " + c.tree_hit + " hit / " + c.tree_miss + " miss, blobs " + c.blob_hit +
                " hit + " + c.blob_disk_hit + " disk / " + c.blob_miss + " miss, prefetched blobs " + c.prefetched_blobs +
                ", name indexes " + c.names_hit + " hit / " + c.names_built + " built, greps " + c.grep_hit + " hit / " + c.grep_miss +
                " miss, batch processes " + s.batches;
            }).catch(function () { gitTable.setItems([]); });
        }
        gitBtn.onclick = function () {
          fetch("/v1/apps/file/git/cache_prune", {method: "POST", headers: {"Content-Type": "application/json"},
            body: JSON.stringify({what: "memory", confirm: true})}).then(loadGit);
        };
        loadGit();
      } },
    });
  });
})();
