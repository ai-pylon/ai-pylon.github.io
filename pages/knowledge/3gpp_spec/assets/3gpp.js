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
