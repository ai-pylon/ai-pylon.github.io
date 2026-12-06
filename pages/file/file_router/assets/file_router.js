// File Router — AppUI page. Served at /apps/file/file_router/.
// Enter a file path → recognize + route (identity + plan); or a dir → scan.
var APP = "file/file_router";

function esc(s){ return String(s==null?"":s).replace(/[&<>"]/g, function(c){
  return {"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;"}[c]; }); }

window.addEventListener("error", function (e) {
  try { fetch("/v1/log", { method:"POST", headers:{"Content-Type":"application/json"},
    body: JSON.stringify({ level:"error", source:"file_router.page", message:String(e.message||e) }) }); } catch(_){}
});

async function api(op, body) {
  var r = await fetch("/v1/apps/" + APP + "/" + op, {
    method:"POST", headers:{"Content-Type":"application/json"}, body: JSON.stringify(body||{}) });
  return await r.json();
}

var _app = null, _root = null;

function renderOne(r) {
  if (!r.identity) {
    return '<div class="fr-card"><div class="fr-fn">' + esc(r.filename||"?") + '</div>' +
      '<div class="fr-meta">' + esc(r.mime_type||"") + ' · ' + (r.size_mb||0) + ' MB · <span class="fr-un">unrecognized</span></div></div>';
  }
  var id = r.identity, route = r.route || {};
  var meta = Object.keys(id.metadata||{}).slice(0,6).map(function(k){ return esc(k)+'='+esc(id.metadata[k]); }).join(', ');
  var plan = route.action ? ('<div class="fr-route">→ <b>' + esc(route.action) + '</b>' +
    (route.target ? ' : <code>' + esc(route.target) + '</code>' : '') + '</div>') : '';
  return '<div class="fr-card">' +
    '<div class="fr-fn">' + esc(r.filename) + '</div>' +
    '<div class="fr-meta"><span class="fr-type">' + esc(id.type||"?") + (id.subtype?('/'+esc(id.subtype)):'') + '</span>' +
    ' · ' + esc(r.mime_type||"") + ' · ' + (r.size_mb||0) + ' MB · conf ' + (id.confidence||0) + ' · ' + esc(id.plugin||"") + '</div>' +
    (meta ? '<div class="fr-kv">' + meta + '</div>' : '') +
    (id.suggested_name ? '<div class="fr-sug">suggested: ' + esc(id.suggested_name) + '</div>' : '') +
    plan + '</div>';
}

async function run(root) {
  var path = root.querySelector("#fr-path").value.trim();
  var out = root.querySelector("#fr-out");
  if (!path) { out.innerHTML = '<div class="empty">Enter a file or directory path.</div>'; return; }
  out.innerHTML = '<div class="empty">Analyzing…</div>';
  // Try route (single file); if it reports a dir-ish error, fall back to scan_route.
  var r = await api("route", { path: path });
  if (r.ok && r.filename) { out.innerHTML = renderOne(r); return; }
  var s = await api("scan_route", { path: path });
  if (!s.ok) { out.innerHTML = '<div class="empty">' + esc(s._error || r._error || "error") + '</div>'; return; }
  out.innerHTML = '<div class="fr-h">' + s.recognized + '/' + s.total + ' recognized · ' + s.routable + ' routable</div>' +
    (s.results||[]).map(renderOne).join('');
}

async function showPlugins(root) {
  var out = root.querySelector("#fr-out");
  var r = await api("plugins", {});
  if (!r.ok) { out.innerHTML = '<div class="empty">error</div>'; return; }
  out.innerHTML = Object.keys(r.plugins).map(function (name) {
    var p = r.plugins[name];
    return '<div class="fr-card"><div class="fr-fn">' + esc(name) + '</div>' +
      '<div class="fr-meta">' + esc(p.description||"") + '</div>' +
      '<div class="fr-kv">mime: ' + esc((p.mime_types||[]).join(", ")) + ' · ext: ' + esc((p.extensions||[]).join(", ")) + '</div></div>';
  }).join('');
}

function mountContent(el) {
  el.classList.add("fr-content");
  el.innerHTML =
    '<div class="fr-bar"><input id="fr-path" placeholder="file or directory path"><button id="fr-go" class="primary">Recognize / Route</button><button id="fr-plugins">Plugins</button></div>' +
    '<div class="fr-out" id="fr-out"><div class="empty">Enter a path to recognize + route a file (or scan a folder).</div></div>';
  return el;
}

window.AppUIReady.then(function () {
  _app = AppUI.createApp({
    id: "file-file-router",
    title: "File Router",
    content: { render: function (el) { _root = mountContent(el); } },
    statusbar: {},
  });
  function wire() {
    if (!_root) { setTimeout(wire, 20); return; }
    _root.querySelector("#fr-go").addEventListener("click", function () { run(_root); });
    _root.querySelector("#fr-path").addEventListener("keydown", function (e) { if (e.key === "Enter") run(_root); });
    _root.querySelector("#fr-plugins").addEventListener("click", function () { showPlugins(_root); });
    _app.setStatus("Plugin-based file recognition + routing.");
  }
  wire();
}).catch(function (e) {
  document.getElementById("app-content-body").innerHTML =
    '<div style="padding:18px">AppUI failed to load: ' + esc(e) + '</div>';
});
