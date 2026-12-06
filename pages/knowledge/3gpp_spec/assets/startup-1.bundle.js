/* 3GPP Specs — embeddable SIDEBAR panel (AppUIPanelApp).
 *
 * A compact spec browser that embeds into ANY AppUI page (the workspace sidebar
 * gallery) as a right-sidebar tab: pick a series → list its specs → click a spec
 * to see its versions with download links. Reuses the knowledge/3gpp_spec ops over
 * the op edge (/v1/apps/knowledge/3gpp_spec/<op>). Mirrors the feedback app's
 * page⇄sidebar duality: it registers a sidebar TYPE and renders via mountSidebar;
 * loaded as an asset into a host page it only registers (never rebuilds the host
 * shell).
 */
(function () {
  var APP = "knowledge/3gpp_spec";

  function esc(s){ return String(s==null?"":s).replace(/[&<>"]/g, function(c){
    return {"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;"}[c]; }); }

  async function api(op, body) {
    var r = await fetch("/v1/apps/" + APP + "/" + op, {
      method:"POST", headers:{"Content-Type":"application/json"},
      body: JSON.stringify(body||{}) });
    return await r.json();
  }

  async function mountSidebar(host, ctx) {
    host.classList.add("g3-sb");
    host.innerHTML =
      '<style>' +
      '.g3-sb{display:flex;flex-direction:column;gap:8px;padding:10px;font-size:12px;height:100%;box-sizing:border-box;overflow:auto}' +
      '.g3-sb select,.g3-sb input{background:var(--bg-elevated,#2b2d31);color:var(--text-primary,#e3e5e8);' +
        'border:1px solid var(--border,#3f4147);border-radius:6px;padding:6px 8px;font-size:12px;width:100%;box-sizing:border-box}' +
      '.g3-sb .g3-h{font-weight:600;color:var(--text-secondary,#b5bac1);margin:2px 0}' +
      '.g3-sb .g3-list{border:1px solid var(--border,#3f4147);border-radius:6px;max-height:40vh;overflow:auto;background:var(--bg,#313338)}' +
      '.g3-sb .g3-row{padding:5px 8px;border-bottom:1px solid var(--border,#3f4147);cursor:pointer;' +
        'white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
      '.g3-sb .g3-row:hover{background:var(--bg-active,#393c41)}' +
      '.g3-sb .g3-ver{padding:5px 8px;border-bottom:1px solid var(--border,#3f4147);display:flex;justify-content:space-between;gap:8px}' +
      '.g3-sb a{color:var(--accent,#5865f2);text-decoration:none}' +
      '.g3-sb .empty{color:var(--text-muted,#949ba4);padding:10px;text-align:center}' +
      '</style>' +
      '<div class="g3-h">3GPP Specs</div>' +
      '<select class="g3-series"><option value="">loading series…</option></select>' +
      '<input class="g3-filter" placeholder="filter specs…" style="display:none">' +
      '<div class="g3-list g3-specs"><div class="empty">Pick a series.</div></div>' +
      '<div class="g3-h g3-det-h" style="display:none">Versions</div>' +
      '<div class="g3-list g3-det" style="display:none"></div>';

    var sel = host.querySelector(".g3-series");
    var filt = host.querySelector(".g3-filter");
    var specsEl = host.querySelector(".g3-specs");
    var detH = host.querySelector(".g3-det-h");
    var detEl = host.querySelector(".g3-det");
    var _allSpecs = [];

    var sr = await api("specs.series", {});
    if (sr.ok) {
      sel.innerHTML = '<option value="">— pick a series —</option>' +
        (sr.series||[]).map(function (s) {
          return '<option value="' + esc(s.id) + '">' + esc(s.id) + " — " + esc(s.name||"") + '</option>';
        }).join('');
    } else { sel.innerHTML = '<option>series error</option>'; }

    function renderSpecs() {
      var q = filt.value.trim().toLowerCase();
      var rows = _allSpecs.filter(function (s) {
        return !q || (s.number + " " + (s.title||"")).toLowerCase().indexOf(q) >= 0; });
      if (!rows.length) { specsEl.innerHTML = '<div class="empty">no specs</div>'; return; }
      specsEl.innerHTML = rows.map(function (s) {
        return '<div class="g3-row" data-spec="' + esc(s.number) + '" title="' + esc(s.title||"") + '">' +
          '<b>' + esc(s.number) + '</b> ' + esc(s.title||"") + '</div>';
      }).join('');
    }

    sel.addEventListener("change", async function () {
      var series = sel.value;
      detH.style.display = detEl.style.display = "none";
      if (!series) { specsEl.innerHTML = '<div class="empty">Pick a series.</div>'; filt.style.display="none"; return; }
      specsEl.innerHTML = '<div class="empty">loading specs…</div>';
      var r = await api("specs.list", { series: series });
      _allSpecs = (r.ok && r.specs) || [];
      filt.style.display = _allSpecs.length ? "block" : "none";
      renderSpecs();
    });
    filt.addEventListener("input", renderSpecs);

    specsEl.addEventListener("click", async function (e) {
      var row = e.target.closest(".g3-row[data-spec]"); if (!row) return;
      var spec = row.getAttribute("data-spec");
      detH.style.display = "block"; detEl.style.display = "block";
      detEl.innerHTML = '<div class="empty">loading versions of ' + esc(spec) + '…</div>';
      var r = await api("specs.versions", { spec: spec });
      if (!r.ok) { detEl.innerHTML = '<div class="empty">' + esc(r._error||"error") + '</div>'; return; }
      var vs = r.versions || [];
      detH.textContent = "Versions — " + spec;
      detEl.innerHTML = vs.length ? vs.map(function (v) {
        var dl = v.download_url ? '<a href="' + esc(v.download_url) + '" target="_blank" rel="noopener">ZIP</a>' : '';
        return '<div class="g3-ver"><span>v' + esc(v.version||"") + '</span>' + dl + '</div>';
      }).join('') : '<div class="empty">no versions</div>';
    });

    if (ctx && ctx.setStatus) ctx.setStatus("3GPP spec browser");
  }

  var DEF = {
    id: "knowledge/3gpp_spec",
    title: "3GPP Specs",
    sidebarType: "3gpp-specs",
    mount: function (host, ctx) { return mountSidebar(host, ctx); },
    mountSidebar: function (host, ctx) { return mountSidebar(host, ctx); },
  };

  // Register the sidebar type so ANY page (the workspace gallery) can embed it.
  // SAFE as a foreign-page asset: only registers + exposes the def.
  if (window.AppUIPanelApp) {
    try { window.AppUIPanelApp.registerSidebarType(DEF); } catch (_e) {}
  }
  window.ThreeGppSidebar = DEF;
})();

;
// Download dispatch and non-overlapping job event drains.
(function (global) {
  "use strict";
  function create(deps) {
    var api = deps.api, esc = deps.esc, switchTab = deps.switchTab;
// =================================================== streaming job tailer ==
// Poll a *_events drain op until done, rendering a progress log into `logEl`.
function tailJob(eventsOp, jid, logEl, fmt) {
  var after = 0, lines = ["job " + jid + " started"], poller;
  logEl.textContent = lines.join("\n");
  poller = deps.polling.create(async function (request) {
    var ev = await api(eventsOp, { job_id: jid, after: after });
    if (request.signal.aborted || !logEl.isConnected) return;
    if (!ev.ok) { lines.push(ev._error || "event drain error"); logEl.textContent = lines.join("\n");
      poller.stop(); return; }
    (ev.events || []).forEach(function (e) { lines.push(fmt(e)); });
    after = ev.next != null ? ev.next : after;
    logEl.textContent = lines.join("\n");
    logEl.scrollTop = logEl.scrollHeight;
    if (ev.done) { poller.stop(); }
  }, 1200, { pauseOnHidden: false, stopWhen: function () { return !logEl.isConnected; } });
  poller.start();
}

function fmtEvent(e) {
  if (e.type === "progress" && e.current != null) {
    return "[" + e.current + "/" + e.total + "] " + (e.spec || e.tdoc || e.file || "") +
      (e.version ? " v" + e.version : "") +
      (e.success === false ? " (failed: " + (e.error||"") + ")" : e.skipped ? " (skipped)" : "");
  }
  if (e.type === "done") {
    return "[done] downloaded " + (e.downloaded != null ? e.downloaded : e.processed) +
      "/" + (e.total != null ? e.total : "?") +
      (e.skipped != null ? ", skipped " + e.skipped : "") +
      (e.failed != null ? ", failed " + e.failed : "") +
      (e.folder ? "\n→ " + e.folder : "");
  }
  return "[" + (e.type || "?") + "] " + (e.message || e.file || JSON.stringify(e));
}

async function downloadSeries(series) {
  switchTab("specs");
  var det = deps.getContent().querySelector("#g-spec-detail");
  det.innerHTML = '<div class="g-h">Downloading series ' + esc(series) + ' (latest version of each spec)</div>' +
    '<pre class="g-log" id="g-dl-log">starting…</pre>';
  var logEl = det.querySelector("#g-dl-log");
  var r = await api("specs.download_series", { series: series, latest_only: true, confirm: true });
  if (!r.ok || !r.job_id) { logEl.textContent = r._error || "download failed to start"; return; }
  tailJob("specs.download_series_events", r.job_id, logEl, fmtEvent);
}

    return { downloadSeries: downloadSeries };
  }
  global.ThreeGppDownloads = { create: create };
})(window);

;
// Spec/TDoc detail views and acquisition into a workspace.
(function (global) {
  "use strict";
  function create(deps) {
    var api = deps.api, esc = deps.esc, switchTab = deps.switchTab;
// Cache the workspace list (fetched once).
var _wsCache = null;
async function loadWorkspaces() {
  if (_wsCache) return _wsCache;
  var r = await api("workspaces", {});
  _wsCache = (r.ok && r.workspaces) || [];
  return _wsCache;
}

// Render the "Acquire into workspace" control (workspace dropdown + a custom
// path field + action toggles + Acquire button). Shared by the spec-version
// view and the TDoc view.
function acquireBar(op, baseArgs) {
  return '<div class="g-acq">' +
    '<div class="g-h">Acquire into workspace</div>' +
    '<div class="g-bar">' +
      '<select class="g-acq-sel"><option value="">— pick a workspace —</option></select>' +
      '<input class="g-acq-ws grow" placeholder="…or a folder path / vfs:// url">' +
      '<label><input type="checkbox" class="g-acq-extract" checked> extract</label>' +
      '<label><input type="checkbox" class="g-acq-convert" checked> convert (twins)</label>' +
      '<button class="g-acq-go primary">Acquire</button></div>' +
    '<pre class="g-log g-acq-log" style="display:none"></pre></div>';
}

function wireAcquire(scope, op, baseArgs) {
  var go = scope.querySelector(".g-acq-go"); if (!go) return;
  // Populate the workspace dropdown (best-effort).
  var sel = scope.querySelector(".g-acq-sel");
  loadWorkspaces().then(function (list) {
    if (!sel) return;
    if (!list.length) { sel.options[0].textContent = "— no named workspaces (use a path) —"; return; }
    list.forEach(function (w) {
      var o = document.createElement("option");
      o.value = w.name; o.textContent = w.name + (w.current ? "  (current)" : "");
      sel.appendChild(o);
      if (w.current) o.selected = true;
    });
  });
  go.addEventListener("click", async function () {
    var picked = sel ? sel.value.trim() : "";
    var typed = scope.querySelector(".g-acq-ws").value.trim();
    var ws = typed || picked;      // a typed path/url overrides the dropdown pick
    var actions = [];
    if (scope.querySelector(".g-acq-extract").checked) actions.push("extract");
    if (scope.querySelector(".g-acq-convert").checked) actions.push("convert");
    var logEl = scope.querySelector(".g-acq-log");
    logEl.style.display = "block";
    logEl.textContent = "acquiring…";
    var args = Object.assign({}, baseArgs, { actions: actions, confirm: true });
    if (ws) {
      if (/[\\/]/.test(ws) || /^[a-zA-Z]:/.test(ws) || ws.toLowerCase().indexOf("vfs://") === 0)
        args.save_to = ws;
      else args.workspace = ws;
    }
    go.disabled = true;
    var r = await api(op, args);
    go.disabled = false;
    if (!r.ok) { logEl.textContent = "✗ " + (r._error || "acquire failed"); return; }
    var lines = ["✓ saved: " + (r.saved_to || "")];
    if ((r.extracted||[]).length) lines.push("extracted: " + r.extracted.length + " file(s)");
    (r.converted||[]).forEach(function (c) { lines.push("twin: " + c.stem + "  [" + (c.twins||[]).join(", ") + "]"); });
    if (r.index) lines.push("index: " + r.index);
    (r.errors||[]).forEach(function (e) { lines.push("⚠ " + e); });
    logEl.textContent = lines.join("\n");
  });
}

// Show a single TDoc's metadata (from the document-list xlsx) in the content area.
// ============================================================ spec detail ==
async function showVersions(spec, title) {
  var det = deps.getContent().querySelector("#g-spec-detail");
  det.innerHTML = '<div class="empty">Loading versions of ' + esc(spec) + '…</div>';
  var r = await api("specs.versions", { spec: spec });
  if (!r.ok) { det.innerHTML = '<div class="empty">' + esc(r._error||"error") + '</div>'; return; }
  var versions = r.versions || [];
  var head = '<div class="g-h">' + esc(spec) + (title ? " — " + esc(title) : "") +
    (r.portal_url ? '  <a class="g-link" href="' + esc(r.portal_url) + '" target="_blank" rel="noopener">portal</a>' : '') + '</div>';
  if (!versions.length) { det.innerHTML = head + '<div class="empty">No versions found.</div>'; return; }
  det.innerHTML = head + '<div class="g-list">' + versions.map(function (v) {
    var ver = v.version || "", fn = v.filename || "", url = v.download_url || "", etsi = v.etsi_url || "";
    var links = [];
    if (url) links.push('<a class="g-link" href="' + esc(url) + '" target="_blank" rel="noopener">ZIP</a>');
    if (etsi) links.push('<a class="g-link" href="' + esc(etsi) + '" target="_blank" rel="noopener">ETSI</a>');
    return '<div class="g-ver"><span>v' + esc(ver) + (fn ? '  <span class="g-rel">' + esc(fn) + '</span>' : '') +
      '</span><span>' + links.join(" · ") + '</span></div>';
  }).join('') + '</div>' +
    acquireBar("specs.acquire", {}) +
    '<div class="g-note" style="font-size:11px;color:var(--text-muted);padding:4px 2px">' +
    'Acquire fetches the LATEST version by default.</div>';
  wireAcquire(det.querySelector(".g-acq"), "specs.acquire", { spec: spec });
}

    return { showVersions: showVersions };
  }
  global.ThreeGppDocuments = { create: create };
})(window);

;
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

;
// 3GPP Specs & TDocs — AppUI page (workspace-style shell). Served at
// /apps/knowledge/3gpp/. A left sidebar with TREE navigation (Specs tab:
// series → specs; Meetings tab: meeting list → TDocs), content TABS for the
// spec/search/graph views, and a status bar. Drives the v2 ops directly.
var APP = "knowledge/3gpp_spec";

function esc(s){ return String(s==null?"":s).replace(/[&<>"]/g, function(c){
  return {"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;"}[c]; }); }

window.addEventListener("error", function (e) {
  try { fetch("/v1/log", { method:"POST", headers:{"Content-Type":"application/json"},
    body: JSON.stringify({ level:"error", source:"3gpp.page", message:String(e.message||e) }) }); } catch(_){}
});

async function api(op, body) {
  var headers = {"Content-Type":"application/json"};
  if (body && body.confirm === true) headers["X-Confirm"] = "true";
  var response = await window.AppUIApi.requestResponse("/v1/apps/" + APP + "/" + op, body || {}, {
    method: "POST", timeout: null, headers: headers, decode: function (result) { return result.json(); }
  });
  return response.data;
}

var _app = null;
var _els = {};          // sidebar/content element refs, filled as tabs render
var _tab = "specs";     // active content tab

// ================================================================ content ==
function contentShell(el) {
  el.classList.add("g-content");
  el.innerHTML =
    '<div class="g-statsbar" id="g-stats"><span class="empty">loading…</span></div>' +
    '<div class="g-tabs">' +
      '<button class="g-tab active" data-tab="specs">Spec</button>' +
      '<button class="g-tab" data-tab="search">Search</button>' +
      '<button class="g-tab" data-tab="graph">Graph</button>' +
    '</div>' +

    '<div class="g-panel active" data-panel="specs">' +
      '<div id="g-spec-detail"><div class="empty">Pick a series then a spec from the left sidebar to see its versions + download links.</div></div></div>' +

    '<div class="g-panel" data-panel="search">' +
      '<div class="g-bar">' +
        '<input id="g-q" class="grow" placeholder="full-text search over downloaded specs (FTS5)…">' +
        '<label><input type="checkbox" id="g-sections"> section-level</label>' +
        '<button id="g-go" class="primary">Search</button></div>' +
      '<div class="g-list" id="g-search-results"><div class="empty">Search downloaded spec content.</div></div></div>' +

    '<div class="g-panel" data-panel="graph">' +
      '<div class="g-bar">' +
        '<input id="g-node" placeholder="TDoc or spec id…">' +
        '<button id="g-query" class="primary">Query</button>' +
        '<button id="g-build">Rebuild graph</button></div>' +
      '<div class="g-split">' +
        '<div class="g-list" id="g-graph-stats"><div class="empty">loading graph stats…</div></div>' +
        '<div class="g-detail" id="g-graph-detail"><div class="empty">Query a node or rebuild the graph.</div></div>' +
      '</div></div>';

  _els.content = el;
  wireContent(el);
  refreshStats();
  return el;
}

function wireContent(el) {
  el.querySelectorAll(".g-tab").forEach(function (b) {
    b.addEventListener("click", function () { switchTab(b.getAttribute("data-tab")); }); });
  el.querySelector("#g-go").addEventListener("click", doSearch);
  el.querySelector("#g-q").addEventListener("keydown", function (e) { if (e.key === "Enter") doSearch(); });
  el.querySelector("#g-query").addEventListener("click", function () { graphQuery(); });
  el.querySelector("#g-node").addEventListener("keydown", function (e) { if (e.key === "Enter") graphQuery(); });
  el.querySelector("#g-build").addEventListener("click", graphBuild);
  el.querySelector("#g-graph-stats").addEventListener("click", function (e) {
    var row = e.target.closest(".g-row[data-node]"); if (!row) return;
    el.querySelector("#g-node").value = row.getAttribute("data-node");
    graphQuery(row.getAttribute("data-node")); });
}

function switchTab(name) {
  _tab = name;
  var el = _els.content; if (!el) return;
  el.querySelectorAll(".g-tab").forEach(function (b) {
    b.classList.toggle("active", b.getAttribute("data-tab") === name); });
  el.querySelectorAll(".g-panel").forEach(function (p) {
    p.classList.toggle("active", p.getAttribute("data-panel") === name); });
  if (name === "graph") graphStats();
}

async function refreshStats() {
  var el = _els.content && _els.content.querySelector("#g-stats"); if (!el) return;
  var s = await api("db.stats", {});
  if (s.ok) {
    el.innerHTML =
      '<span><b>' + esc(s.specs != null ? s.specs : "?") + '</b> specs</span>' +
      '<span><b>' + esc(s.versions != null ? s.versions : "?") + '</b> versions</span>' +
      '<span><b>' + esc(s.content != null ? s.content : "?") + '</b> content rows</span>' +
      '<span class="g-sub">' + esc(s.db_path || "") + '</span>';
  } else { el.textContent = s._error || "stats error"; }
}

var treesController = null;
function renderSpecsTree(host) { return treesController.renderSpecsTree(host); }

var documentsController = null;
function showVersions(spec, title) { return documentsController.showVersions(spec, title); }

// ================================================================ search ===
async function doSearch() {
  var el = _els.content;
  var q = el.querySelector("#g-q").value.trim();
  var sections = el.querySelector("#g-sections").checked;
  var out = el.querySelector("#g-search-results");
  if (!q) { out.innerHTML = '<div class="empty">Enter a search query (FTS5 syntax).</div>'; return; }
  out.innerHTML = '<div class="empty">Searching…</div>';
  var r = await api("specs.search", { query: q, limit: 40, sections: sections });
  if (!r.ok) { out.innerHTML = '<div class="empty">' + esc(r._error||"error") + '</div>'; return; }
  var rows = r.results || [];
  if (!rows.length) { out.innerHTML = '<div class="empty">No matches for "' + esc(q) + '".</div>'; return; }
  out.innerHTML = rows.map(function (n) {
    var spec = n.spec || "", sect = n.section || "", snip = n.snippet || "";
    return '<div class="g-searchrow">' +
      '<div class="g-row" style="cursor:default">' +
        '<span class="g-id">' + esc(spec) + (sect ? " §" + esc(sect) : "") + '</span>' +
        '<span class="g-main">' + esc(n.heading || n.title || "") + '</span></div>' +
      (snip ? '<div class="g-snippet">' + esc(snip) + '</div>' : '') + '</div>';
  }).join('');
}

// ================================================================= graph ===
async function graphStats() {
  var out = _els.content && _els.content.querySelector("#g-graph-stats"); if (!out) return;
  var r = await api("graph.stats", {});
  if (!r.ok) { out.innerHTML = '<div class="empty">' + esc(r._error||"graph not built yet") + '</div>'; return; }
  var top = (r.top_specs || []).slice(0, 20);
  out.innerHTML =
    '<div class="g-h">Graph</div>' +
    '<div class="g-statsbar">' +
      '<span><b>' + esc(r.edge_count != null ? r.edge_count : "?") + '</b> edges</span>' +
      '<span><b>' + esc(r.tdoc_count != null ? r.tdoc_count : "?") + '</b> tdocs</span>' +
      '<span><b>' + esc(r.spec_count != null ? r.spec_count : "?") + '</b> specs</span>' +
      '<span><b>' + esc(r.meetings_scanned != null ? r.meetings_scanned : "?") + '</b> meetings</span></div>' +
    (top.length ? '<div class="g-h">Top connected specs</div>' + top.map(function (t) {
      return '<div class="g-row" data-node="' + esc(t.spec) + '">' +
        '<span class="g-id">' + esc(t.spec) + '</span>' +
        '<span class="g-sub">' + esc(t.tdoc_count + " tdocs") + '</span></div>';
    }).join('') : '');
}

async function graphQuery(nid) {
  var det = _els.content.querySelector("#g-graph-detail");
  nid = nid || _els.content.querySelector("#g-node").value.trim();
  if (!nid) { det.innerHTML = '<div class="empty">Enter a TDoc or spec id.</div>'; return; }
  det.innerHTML = '<div class="empty">Querying ' + esc(nid) + '…</div>';
  var r = await api("graph.query", { node_id: nid });
  if (!r.ok) { det.innerHTML = '<div class="empty">' + esc(r._error||"error") + '</div>'; return; }
  var related = r.related_tdocs || r.related_specs || [];
  var kind = r.related_tdocs ? "tdoc" : "spec";
  det.innerHTML =
    '<div class="g-h">' + esc(r.node || nid) + ' (' + esc(r.type || "node") + ') — ' +
      esc(r.count != null ? r.count : related.length) + ' linked</div>' +
    (related.length ? related.map(function (t) {
      return '<div class="g-edge">→ ' + esc(kind) + ' ' + esc(t) + '</div>';
    }).join('') : '<div class="empty">No connected nodes.</div>');
}

async function graphBuild() {
  var det = _els.content.querySelector("#g-graph-detail");
  det.innerHTML = '<div class="empty">Building graph…</div>';
  var r = await api("graph.build", { meeting_id: 0, confirm: true });
  if (!r.ok) { det.innerHTML = '<div class="empty">' + esc(r._error||"build error") + '</div>'; return; }
  det.innerHTML = '<div class="g-h">Graph built</div><pre class="g-text">' +
    esc(JSON.stringify({ edges: r.edge_count, tdocs: r.tdoc_count, specs: r.spec_count,
      meetings_scanned: r.meetings_scanned }, null, 2)) + '</pre>';
  graphStats();
}

var downloadsController = null;
function downloadSeries(series) { return downloadsController.downloadSeries(series); }

// ================================================================== mount ==
window.AppUIReady.then(function () {
  treesController = ThreeGppTrees.create({
    api: api, esc: esc, elements: _els, switchTab: switchTab,
    showVersions: showVersions, downloadSeries: downloadSeries
  });
  downloadsController = ThreeGppDownloads.create({
    api: api, esc: esc, switchTab: switchTab, polling: AppUIPollRefresh,
    getContent: function () { return _els.content; }
  });
  documentsController = ThreeGppDocuments.create({
    api: api, esc: esc, switchTab: switchTab,
    getContent: function () { return _els.content; }
  });
  _app = AppUI.createApp({
    id: "knowledge-3gpp-spec",
    title: "3GPP Specs",
    leftSidebar: { width: 360, tabs: [
      { id: "specs", label: "Specs", active: true, render: renderSpecsTree },
    ]},
    // RIGHT sidebar via the DYNAMIC framework (dynamic_sidebars in the manifest):
    // its tabs are closable (right-click → Close / Close others) and the View ▸
    // "Sidebar Gallery…" adds any app's panel here as a closable tab — the same
    // engine the workspace uses, now shared. Seed it with this app's OWN
    // embeddable spec panel so the page dog-foods its gallery sidebar.
    rightSidebar: { width: 340, tabs: [
      { id: "g3-specs", label: "📡 Spec browser", closable: true,
        render: function (host) {
          if (window.ThreeGppSidebar && window.ThreeGppSidebar.mountSidebar) {
            window.ThreeGppSidebar.mountSidebar(host, { mode: "sidebar" });
          } else { host.textContent = "spec browser loading…"; }
        } },
      { id: "g3-ai", label: "🤖 Assistant", closable: true,
        render: function (host) {
          // AI chat as a 2nd right-sidebar TAB (3gpp owns its tabbed right
          // sidebar, so mount into the tab host rather than #app-right). STATIC
          // half (prompt + scope) is the manifest chat_profile
          // "knowledge/3gpp.assistant"; the LIVE context is supplied here.
          host.textContent = "Loading assistant…";
          if (!(window.AppUIAssets && window.AppUIAssets.load)) return;
          window.AppUIAssets.load("feedback", "aiSidebar").then(function () {
            if (!(window.AppUIChatPanel && window.AppUIChatPanel.mountProfile)) {
              host.textContent = "Assistant unavailable."; return;
            }
            host.textContent = "";
            window.AppUIChatPanel.mountProfile(host, "knowledge/3gpp_spec.assistant", {
              context: function () { return "Active view: " + (_tab || "specs"); },
            });
          }).catch(function () { host.textContent = "Assistant failed to load."; });
        } },
    ]},
    content: { render: contentShell },
    statusbar: {},
  });
  if (_app && _app.setStatus) {
    _app.setStatus("3GPP specs, full-text search, TDoc↔Spec graph, meeting + whole-series downloads.");
  }
}).catch(function (e) {
  document.getElementById("app-content-body").innerHTML =
    '<div style="padding:18px">AppUI failed to load: ' + esc(e) + '</div>';
});
