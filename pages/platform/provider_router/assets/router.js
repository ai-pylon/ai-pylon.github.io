// platform/provider_router — the endpoints of the provider layers (vfs / vis / vrs): owner app, aliases, health, naming
// conflicts, old-spelling usage, and an address box that resolves / normalizes / opens an address.
// Served at /apps/platform/provider_router/. Every table is AppUIDataTable; the address grammar is AppUIProviderUri.
(function () {
  "use strict";
  var API = "/v1/apps/platform/provider_router/";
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
              if (r.pylon_form) lines.push("written    " + r.pylon_form + "   (another pylon-server's address)");
              if (r.alias) lines.push("alias      " + r.alias.name + " = " + r.alias.transport + " " + r.alias.address +
                (r.alias.credential ? "  credential " + r.alias.credential : ""));
              if (r.target) lines.push("leads to   " + r.target);
              if (r.alias_error) lines.push("✗ alias    " + r.alias_error);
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
        // the pylon hosts behind the pylon endpoint (providers/pylon.host_test, cached 60 s with the health answer)
        var plBox = section(root, "Pylon hosts");
        var plTable = AppUIDataTable.create({
          container: plBox, stateKey: "providers-router.pylon-hosts", maxRows: 100,
          empty: "No pylon hosts (providers/pylon)", getId: function (r) { return r.host; },
          columns: [
            {id: "host", label: "Host", sortable: true},
            {id: "transport", label: "Transport", width: "80px"},
            {id: "address", label: "Address"},
            {id: "state", label: "Health", width: "90px", sortable: true,
             render: function (r) { return r.state ? (STATE_ICON[r.state] || r.state) : "…"; }},
            {id: "ms", label: "ms", width: "60px", sortable: true},
            {id: "memory", label: "Memory", width: "120px", render: function (r) {
              var m = r.memory; return m && m.limit ? Math.round(m.used / 1048576) + " / " + Math.round(m.limit / 1048576) + " MB" : ""; }},
            {id: "error", label: "Error / warning", render: function (r) { return r.error || r.warning || ""; }},
          ],
          items: [],
        });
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
          if (h && h.pylon_hosts) plTable.setItems(h.pylon_hosts);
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

        // named routes <layer>://alias://<name>/<tail> (framework/layer_alias): transport + address + credential name
        var alBox = section(root, "Aliases");
        var alAdd = el("button", "margin-left:8px;font-size:11px", "Add alias…");
        alAdd.type = "button"; alAdd.setAttribute("data-rt", "alias-add");
        alBox.previousSibling.appendChild(alAdd);
        alBox.appendChild(el("div", "color:var(--text-muted);font-size:11px;margin-bottom:4px",
          "vfs://alias://<name>/<path> (and vis:// vrs:// for uri aliases): a name for a transport + address. " +
          "Credential = the NAME of a platform/credential entry or an ssh host, never a secret. " +
          "Builtin = from a host config (read-only)."));
        var alTable = AppUIDataTable.create({
          container: alBox, stateKey: "providers-router.aliases", maxRows: 500, empty: "No aliases",
          getId: function (r) { return r.name; },
          columns: [
            {id: "name", label: "Name", sortable: true, filterable: true},
            {id: "transport", label: "Transport", width: "80px", sortable: true, filterable: true},
            {id: "address", label: "Address", sortable: true, filterable: true},
            {id: "credential", label: "Credential", render: function (r) { return r.credential || ""; }},
            {id: "builtin", label: "Source", width: "120px",
             render: function (r) { return r.builtin ? r.builtin + (r.fallback ? " (" + r.fallback + ")" : "") : "registry"; }},
            {id: "_rm", label: "", width: "70px", render: function (r) {
              if (r.builtin) return "";
              var b = el("button", "font-size:11px", "Remove");
              b.type = "button";
              b.onclick = function () { removeAlias(r.name); };
              return b;
            }},
          ],
          items: [],
        });
        function loadAliases() {
          return api("alias_list", {}).then(function (r) { alTable.setItems((r && r.aliases) || []); });
        }
        function removeAlias(name) {
          AppUIDialog.confirmAsync("Remove the alias " + name + "? Addresses using vfs://alias://" + name +
            "/… stop resolving.", {danger: true, confirmText: "Remove"}).then(function (yes) {
            if (!yes) return;
            api("alias_remove", {name: name, confirm: true}).then(function (r) {
              if (!r.ok) AppUIToast.error(r.error || r._error || "remove failed"); else loadAliases();
            });
          });
        }
        alAdd.onclick = function () {
          AppUIDialog.form({
            title: "Add alias",
            note: "A name for a location: ssh / sftp / ftp / https (files) or uri - any vfs:// vis:// vrs:// address, " +
              "e.g. home-appforge · uri · vfs://pylon://appforge//home. Another pylon-server itself is a host of " +
              "providers/pylon. A name that exists is replaced.",
            fields: [
              {name: "name", label: "Name", type: "text", placeholder: "home-appforge"},
              {name: "transport", label: "Transport", type: "select",
               options: ["https", "ssh", "sftp", "ftp", "ftps", "http", "uri"].map(function (t) { return {value: t, label: t}; })},
              {name: "address", label: "Address", type: "text", placeholder: "ssh://host/path  ·  https://host/root  ·  vfs://pylon://appforge//home"},
              {name: "credential", label: "Credential name (optional)", type: "text"},
              {name: "label", label: "Label (optional)", type: "text"},
            ],
            onSubmit: function (v) {
              var args = {name: v.name, transport: v.transport, address: v.address, credential: v.credential,
                          label: v.label};
              api("alias_add", args).then(function (dry) {      // validate first (dry run), then store
                if (!dry.ok) throw new Error(dry._error || dry.error || "invalid alias");
                return api("alias_add", Object.assign(args, {confirm: true}));
              }).then(function (r) {
                if (!r.ok) throw new Error(r._error || r.error || "add failed");
                AppUIToast.success("Alias " + v.name + " saved");
                loadAliases();
              }).catch(function (e) { AppUIToast.error("Alias not saved: " + e.message); });
            },
          });
        };
        loadAliases();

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
