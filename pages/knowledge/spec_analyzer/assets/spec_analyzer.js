// Spec Analyzer — AppUI page. Served at /apps/knowledge/spec_analyzer/.
// Enter a .docx path → analyze (clause tree preview) → optionally ingest into KB.
var APP = "knowledge/spec_analyzer";

function esc(s){ return String(s==null?"":s).replace(/[&<>"]/g, function(c){
  return {"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;"}[c]; }); }

window.addEventListener("error", function (e) {
  try { fetch("/v1/log", { method:"POST", headers:{"Content-Type":"application/json"},
    body: JSON.stringify({ level:"error", source:"spec_analyzer.page", message:String(e.message||e) }) }); } catch(_){}
});

async function api(op, body) {
  var r = await fetch("/v1/apps/" + APP + "/" + op, {
    method:"POST", headers:{"Content-Type":"application/json"}, body: JSON.stringify(body||{}) });
  return await r.json();
}

async function confirmDialog(title, bodyHtml, okText) {
  var D = window.AppUIDialog;
  if (!(D && D.confirmAsync)) return Promise.resolve(window.confirm(title.replace(/<[^>]+>/g, "")));
  var body = document.createElement("div"); body.innerHTML = bodyHtml;
  return D.confirmAsync(body, { title: title, width: "440px", cancelFirst: true,
    confirmText: okText || "OK", primary: true });
}

var _app = null, _root = null, _lastPath = "";

async function doAnalyze(root) {
  var path = root.querySelector("#sa-path").value.trim();
  var out = root.querySelector("#sa-out");
  if (!path) { out.innerHTML = '<div class="empty">Enter a .docx path.</div>'; return; }
  _lastPath = path;
  out.innerHTML = '<div class="empty">Parsing…</div>';
  var r = await api("analyze", { path: path });
  if (!r.ok) { out.innerHTML = '<div class="empty">' + esc(r._error||"error") + '</div>'; return; }
  var head = '<div class="sa-head"><b>' + esc(r.title) + '</b>' +
    (r.spec_number?(' · ' + esc(r.spec_number)):'') + (r.version?(' · v' + esc(r.version)):'') +
    ' · ' + r.clause_count + ' clauses</div>';
  var tree = (r.clauses||[]).slice(0, 400).map(function (c) {
    return '<div class="sa-clause" style="padding-left:' + (c.depth*16) + 'px">' +
      '<span class="sa-num">' + esc(c.number) + '</span> ' + esc(c.title) + '</div>';
  }).join('');
  out.innerHTML = head +
    '<div class="sa-actions"><button id="sa-ingest" class="primary">Ingest into Knowledge Base</button><span id="sa-msg" class="sa-note"></span></div>' +
    '<div class="sa-tree">' + tree + (r.clause_count>400?'<div class="empty">(showing first 400)</div>':'') + '</div>';
  var ib = root.querySelector("#sa-ingest");
  if (ib) ib.addEventListener("click", function () { doIngest(root); });
}

async function doIngest(root) {
  var msg = root.querySelector("#sa-msg");
  var ok = await confirmDialog("Ingest spec",
    "<div>Parse + store <code>" + esc(_lastPath) + "</code> into the knowledge base as a clause tree?</div>", "Ingest");
  if (!ok) return;
  msg.textContent = "Ingesting…";
  var r = await api("ingest", { path: _lastPath });
  msg.textContent = r.ok
    ? ("Ingested → KB doc " + r.doc_id + " (" + r.clauses + " clauses, " + r.reference_edges + " refs)")
    : ("Ingest failed: " + (r._error||"error"));
}

function mountContent(el) {
  el.classList.add("sa-content");
  el.innerHTML =
    '<div class="sa-bar"><input id="sa-path" placeholder="path to a 3GPP .docx spec"><button id="sa-go" class="primary">Analyze</button></div>' +
    '<div class="sa-bar"><input id="sa-folder" placeholder="folder of 3GPP .docx specs (ingest each as a background job)"><button id="sa-folder-go">Ingest folder</button></div>' +
    '<div class="sa-bar"><input id="sa-spec" placeholder="spec number, e.g. 23.501 (empty = every ingested spec)"><button id="sa-rel-go">Relations</button></div>' +
    '<div class="sa-out" id="sa-out"><div class="empty">Enter a .docx spec path to parse its clause hierarchy, or a spec number to see its relations.</div></div>';
  return el;
}

// ROUND4 #19: the spec -> spec graph (spec_analyzer.relations) as two linked lists; a click walks to that spec
function specLink(s, extra) {
  return '<a href="#" class="sa-spec" data-spec="' + esc(s) + '">' + esc(s) + '</a>' + (extra || '');
}

async function doRelations(root, spec) {
  var out = root.querySelector("#sa-out");
  if (spec != null) root.querySelector("#sa-spec").value = spec;
  spec = root.querySelector("#sa-spec").value.trim();
  out.innerHTML = '<div class="empty">Loading relations…</div>';
  var r = await api("relations", spec ? {spec: spec} : {});
  if (!r.ok) {
    out.innerHTML = '<div class="empty">' + esc(r._error || "error") +
      (r.ingested ? '<br>Ingested: ' + r.ingested.map(function (s) { return specLink(s); }).join(", ") : '') + '</div>';
  } else if (!spec) {
    var by = {};
    (r.edges || []).forEach(function (e) { (by[e.from] = by[e.from] || []).push(e); });
    out.innerHTML = '<div class="sa-head"><b>' + r.specs + ' ingested spec(s)</b> · ' + r.edge_count + ' citation edge(s)</div>' +
      Object.keys(by).sort().map(function (f) {
        return '<div class="sa-clause">' + specLink(f) + ' cites ' + by[f].length + ': ' +
          by[f].slice(0, 30).map(function (e) { return specLink(e.to); }).join(", ") + (by[f].length > 30 ? ' …' : '') + '</div>';
      }).join('');
  } else {
    var row = function (e, ing) {
      return '<div class="sa-clause">' + specLink(e.spec, (e.kind ? ' <span class="sa-note">' + esc(e.kind) + '</span>' : '')) +
        (e.title ? ' ' + esc(e.title) : (e.name ? ' ' + esc(e.name) : '')) +
        ' <span class="sa-note">' + (e.mentions || 0) + ' mention(s)' + (ing ? '' : (e.ingested ? ' · ingested' : ' · not ingested')) + '</span></div>';
    };
    out.innerHTML = '<div class="sa-head"><b>' + esc(r.spec) + '</b>' + (r.version ? ' · v' + esc(r.version) : '') +
      (r.ingested ? '' : ' · <i>not ingested itself (cited by others)</i>') + '</div>' +
      '<div class="sa-rel"><div><h4>Depends on (' + r.dependency_count + ')</h4>' +
      ((r.dependencies || []).map(function (e) { return row(e, false); }).join('') || '<div class="empty">none</div>') +
      '</div><div><h4>Cited by (' + r.dependent_count + ')</h4>' +
      ((r.dependents || []).map(function (e) { return row(e, true); }).join('') || '<div class="empty">none</div>') + '</div></div>';
  }
  Array.prototype.forEach.call(out.querySelectorAll("a.sa-spec"), function (a) {
    a.addEventListener("click", function (ev) { ev.preventDefault(); doRelations(root, a.getAttribute("data-spec")); });
  });
}

async function doIngestFolder(root) {
  var folder = root.querySelector("#sa-folder").value.trim();
  var out = root.querySelector("#sa-out");
  if (!folder) { out.innerHTML = '<div class="empty">Enter a folder.</div>'; return; }
  var dry = await api("ingest_folder", {folder: folder});
  if (!dry.ok) { out.innerHTML = '<div class="empty">' + esc(dry._error || "error") + '</div>'; return; }
  if (!dry.count) { out.innerHTML = '<div class="empty">No .docx files in ' + esc(folder) + '.</div>'; return; }
  var ok = await confirmDialog("Ingest folder",
    "<div>Queue <b>" + dry.count + "</b> background ingest job(s) into namespace <code>" + esc(dry.namespace) +
    "</code>?</div><div class='sa-note'>" + dry.files.slice(0, 12).map(esc).join(", ") + (dry.count > 12 ? " …" : "") + "</div>", "Queue");
  if (!ok) return;
  var r = await api("ingest_folder", {folder: folder, confirm: true});
  out.innerHTML = '<div class="sa-head"><b>' + (r.queued || 0) + ' job(s) queued</b>' +
    ((r.errors || []).length ? ' · ' + r.errors.length + ' failed to queue' : '') + '</div>' +
    (r.jobs || []).map(function (j) { return '<div class="sa-clause">' + esc(j.file) + ' <span class="sa-note">' + esc(j.job_id) + '</span></div>'; }).join('') +
    '<div class="sa-note">Progress: the work_runner jobs list. When they finish, use Relations.</div>';
}

window.AppUIReady.then(function () {
  _app = AppUI.createApp({
    id: "knowledge-spec-analyzer",
    title: "Spec Analyzer",
    content: { render: function (el) { _root = mountContent(el); } },
    statusbar: {},
  });
  function wire() {
    if (!_root) { setTimeout(wire, 20); return; }
    _root.querySelector("#sa-go").addEventListener("click", function () { doAnalyze(_root); });
    _root.querySelector("#sa-path").addEventListener("keydown", function (e) { if (e.key === "Enter") doAnalyze(_root); });
    _root.querySelector("#sa-rel-go").addEventListener("click", function () { doRelations(_root); });
    _root.querySelector("#sa-spec").addEventListener("keydown", function (e) { if (e.key === "Enter") doRelations(_root); });
    _root.querySelector("#sa-folder-go").addEventListener("click", function () { doIngestFolder(_root); });
    _app.setStatus("3GPP DOCX → clause tree → knowledge base.");
  }
  wire();
}).catch(function (e) {
  document.getElementById("app-content-body").innerHTML =
    '<div style="padding:18px">AppUI failed to load: ' + esc(e) + '</div>';
});
