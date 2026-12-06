// Office Verify — AppUI page. Served at /apps/documents/office_verify/.
// Shows current baselines + recent regression alerts + run history.
var APP = "documents/office_verify";

function esc(s){ return String(s==null?"":s).replace(/[&<>"]/g, function(c){
  return {"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;"}[c]; }); }

window.addEventListener("error", function (e) {
  try { fetch("/v1/log", { method:"POST", headers:{"Content-Type":"application/json"},
    body: JSON.stringify({ level:"error", source:"office_verify.page", message:String(e.message||e) }) }); } catch(_){}
});

async function api(op, body) {
  var r = await fetch("/v1/apps/" + APP + "/" + op, {
    method:"POST", headers:{"Content-Type":"application/json"}, body: JSON.stringify(body||{}) });
  return await r.json();
}

var _app = null, _root = null;

async function refresh(root) {
  var bl = await api("baselines", {});
  var hist = await api("regression_history", { limit: 15 });
  var runs = await api("run_history", { limit: 15 });
  var out = root.querySelector("#ov-out");
  var b = (bl.ok && bl.baselines) ? bl.baselines : {};
  var bkeys = Object.keys(b);
  var html = '<div class="ov-h">Baselines (' + bkeys.length + ')</div>';
  html += bkeys.length ? '<div class="ov-grid">' + bkeys.map(function (k) {
    return '<div class="ov-cell"><span class="ov-name">' + esc(k) + '</span><span class="ov-val">' + esc(b[k]) + '</span></div>';
  }).join('') + '</div>' : '<div class="empty">No baselines set.</div>';

  var alerts = (hist.ok && hist.alerts) ? hist.alerts : [];
  html += '<div class="ov-h">Recent regressions (' + alerts.length + ')</div>';
  html += alerts.length ? alerts.map(function (al) {
    return '<div class="ov-alert"><span class="ov-name">' + esc(al.name) + '</span>' +
      '<span class="ov-drop">' + esc(al.baseline) + ' → ' + esc(al.score) + ' (−' + esc(al.drop_pct) + '%)</span></div>';
  }).join('') : '<div class="empty">No regressions logged.</div>';

  var rl = (runs.ok && runs.runs) ? runs.runs : [];
  html += '<div class="ov-h">Run history (' + rl.length + ')</div>';
  html += rl.length ? rl.map(function (r) {
    return '<div class="ov-run"><span class="ov-time">' + esc(r.time) + '</span>' +
      '<span>avg ' + esc(r.average) + '</span><span>' + esc(r.tests) + ' tests</span>' +
      '<span class="ov-mm">' + esc(r.min) + '–' + esc(r.max) + '</span></div>';
  }).join('') : '<div class="empty">No runs recorded.</div>';
  out.innerHTML = html;
}

function mountContent(el) {
  el.classList.add("ov-content");
  el.innerHTML =
    '<div class="ov-bar"><button id="ov-refresh" class="primary">↻ Refresh</button>' +
      '<span class="ov-note">Score + position regression tracking for document rendering quality.</span></div>' +
    '<div class="ov-out" id="ov-out"><div class="empty">Loading…</div></div>';
  return el;
}

window.AppUIReady.then(function () {
  _app = AppUI.createApp({
    id: "documents-office-verify",
    title: "Office Verify",
    content: { render: function (el) { _root = mountContent(el); } },
    statusbar: {},
  });
  function wire() {
    if (!_root) { setTimeout(wire, 20); return; }
    _root.querySelector("#ov-refresh").addEventListener("click", function () { refresh(_root); });
    refresh(_root);
    _app.setStatus("Render-and-verify quality tracking.");
  }
  wire();
}).catch(function (e) {
  document.getElementById("app-content-body").innerHTML =
    '<div style="padding:18px">AppUI failed to load: ' + esc(e) + '</div>';
});
