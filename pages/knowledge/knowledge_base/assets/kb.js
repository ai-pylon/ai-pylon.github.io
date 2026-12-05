// Knowledge Base — AppUI page. Served at /apps/knowledge/knowledge_base/.
// Stats header + FTS search; click a result to read its content + graph edges.
var APP = "knowledge/knowledge_base";

function esc(s){ return String(s==null?"":s).replace(/[&<>"]/g, function(c){
  return {"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;"}[c]; }); }

window.addEventListener("error", function (e) {
  try { fetch("/v1/log", { method:"POST", headers:{"Content-Type":"application/json"},
    body: JSON.stringify({ level:"error", source:"kb.page", message:String(e.message||e) }) }); } catch(_){}
});

async function api(op, body) {
  var r = await fetch("/v1/apps/" + APP + "/" + op, {
    method:"POST", headers:{"Content-Type":"application/json"}, body: JSON.stringify(body||{}) });
  return await r.json();
}

var _app = null, _root = null, _curQuery = "", _curNode = null;

async function refreshStats(root) {
  var el = root.querySelector("#kb-stats");
  var s = await api("stats", {});
  if (s.ok) {
    el.innerHTML = '<span><b>' + s.documents + '</b> docs</span>' +
      '<span><b>' + s.nodes + '</b> nodes</span>' +
      '<span><b>' + s.edges + '</b> edges</span>' +
      '<span><b>' + s.node_types + '</b> node types</span>';
  } else {
    el.textContent = s._error || "stats error";
  }
}

async function doSearch(root) {
  var q = root.querySelector("#kb-q").value.trim();
  _curQuery = q;
  var out = root.querySelector("#kb-results");
  if (!q) { out.innerHTML = '<div class="empty">Enter a search query.</div>'; return; }
  out.innerHTML = '<div class="empty">Searching…</div>';
  var r = await api("search", { query: q, limit: 30 });
  if (!r.ok) { out.innerHTML = '<div class="empty">' + esc(r._error||"error") + '</div>'; return; }
  var rows = r.results || [];
  if (!rows.length) { out.innerHTML = '<div class="empty">No matches for "' + esc(q) + '".</div>'; return; }
  out.innerHTML = rows.map(function (n) {
    return '<div class="kb-row" data-nid="' + esc(n.id) + '">' +
      '<span class="kb-nid">#' + esc(n.id) + '</span>' +
      '<span class="kb-title">' + esc(n.title || "(untitled)") + '</span>' +
      '<span class="kb-doc">doc ' + esc(n.doc_id) + '</span></div>';
  }).join('');
}

async function openNode(root, nid) {
  var det = root.querySelector("#kb-detail");
  det.innerHTML = '<div class="empty">Loading node ' + esc(nid) + '…</div>';
  var r = await api("read", { node_id: nid });
  if (!r.ok) { det.innerHTML = '<div class="empty">' + esc(r._error||"error") + '</div>'; return; }
  var n = r.node || {};
  _curNode = { id: n.id, title: n.title };
  var rel = await api("related", { node_id: nid });
  var edgesHtml = "";
  if (rel.ok) {
    var out = (rel.outgoing||[]).map(function (e) { return '→ ' + esc(e.edge_type) + ' #' + esc(e.target_id); });
    var inc = (rel.incoming||[]).map(function (e) { return '← ' + esc(e.edge_type) + ' #' + esc(e.source_id); });
    var all = out.concat(inc);
    if (all.length) edgesHtml = '<div class="kb-edges"><div class="kb-h">Edges</div>' +
      all.map(function (x) { return '<div class="kb-edge">' + x + '</div>'; }).join('') + '</div>';
  }
  det.innerHTML =
    '<div class="kb-h">Node #' + esc(n.id) + ' — ' + esc(n.title || "(untitled)") + '</div>' +
    '<pre class="kb-text">' + esc(n.text || "(no text content)") + '</pre>' +
    edgesHtml;
}

function mountContent(el) {
  el.classList.add("kb-content");
  el.innerHTML =
    '<div class="kb-statsbar" id="kb-stats"><span class="empty">loading…</span></div>' +
    '<div class="kb-searchbar"><input id="kb-q" placeholder="full-text search (FTS5)…"><button id="kb-go" class="primary">Search</button></div>' +
    '<div class="kb-split">' +
      '<div class="kb-results" id="kb-results"><div class="empty">Search the knowledge graph.</div></div>' +
      '<div class="kb-detail" id="kb-detail"><div class="empty">Select a node to read it + its edges.</div></div>' +
    '</div>';
  return el;
}

window.AppUIReady.then(function () {
  _app = AppUI.createApp({
    id: "knowledge-knowledge-base",
    title: "Knowledge Base",
    content: { render: function (el) { _root = mountContent(el); } },
    statusbar: {},
  });
  function wire() {
    if (!_root) { setTimeout(wire, 20); return; }
    refreshStats(_root);
    _root.querySelector("#kb-go").addEventListener("click", function () { doSearch(_root); });
    _root.querySelector("#kb-q").addEventListener("keydown", function (e) { if (e.key === "Enter") doSearch(_root); });
    _root.querySelector("#kb-results").addEventListener("click", function (e) {
      var row = e.target.closest(".kb-row[data-nid]"); if (!row) return;
      openNode(_root, Number(row.getAttribute("data-nid")));
    });
    _app.setStatus("Local SQLite document-graph knowledge base.");
    mountAssistant();
  }
  wire();
}).catch(function (e) {
  document.getElementById("app-content-body").innerHTML =
    '<div style="padding:18px">AppUI failed to load: ' + esc(e) + '</div>';
});

// The AI assistant is declared in the MANIFEST (chat_profile
// "knowledge/knowledge_base.assistant" + sidebars_shown) — the static half
// (system prompt + tool scope + backend) lives there, server-side. Here we only
// register the LIVE hooks (current query / open node as context; a kb.open
// action that opens a node in the detail pane) and mount what the manifest
// declares.
function mountAssistant() {
  if (window.AppUIHostHooks && window.AppUIHostHooks.register) {
    window.AppUIHostHooks.register("kb.assistant", {
      context: function () {
        var parts = [];
        if (_curQuery) parts.push('Current search query: "' + _curQuery + '"');
        if (_curNode && _curNode.id != null) parts.push("Open node: #" + _curNode.id + (_curNode.title ? " (" + _curNode.title + ")" : ""));
        return parts.length ? parts.join("\n") : "No search or node open yet.";
      },
      onAction: function (type, payload) {
        if (type === "kb.open" && _root) {
          var nid = payload && (payload.node_id != null ? payload.node_id : payload.id);
          if (nid != null) openNode(_root, Number(nid));
        }
      },
    });
  }
  if (window.AppUIAssets && window.AppUIAssets.load) {
    // panel-app.js (mountDeclaredSidebars) ships in the 'feedback' bundle;
    // aiSidebar provides the chat surface. Load both, then mount.
    window.AppUIAssets.load("feedback", "aiSidebar")
      .then(function () {
        if (window.AppUIPanelApp && window.AppUIPanelApp.mountDeclaredSidebars) {
          return window.AppUIPanelApp.mountDeclaredSidebars({ appId: APP });
        }
      })
      .catch(function () {});
  }
}
