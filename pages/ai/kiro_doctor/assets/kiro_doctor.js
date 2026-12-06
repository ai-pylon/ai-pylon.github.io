// Kiro Doctor — AppUI page. Served at /apps/ai/kiro_doctor/.
// Diagnoses kiro-cli session locks and clears STALE ones (owner PID dead).
// fix is safety=confirm; the page confirms via AppUIDialog before clearing.
var APP = "ai/kiro_doctor";

function esc(s){ return String(s==null?"":s).replace(/[&<>"]/g, function(c){
  return {"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;"}[c]; }); }

window.addEventListener("error", function (e) {
  try { fetch("/v1/log", { method:"POST", headers:{"Content-Type":"application/json"},
    body: JSON.stringify({ level:"error", source:"kiro_doctor.page", message:String(e.message||e) }) }); } catch(_){}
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
  return D.confirmAsync(body, { title: title, width: "460px", cancelFirst: true,
    confirmText: okText || "Clear", primary: true, danger: true });
}

function render(root, d, mode) {
  var out = root.querySelector("#out");
  if (!d || !d.ok) { out.innerHTML = '<div class="empty">' + esc((d && d._error) || "error") + '</div>'; return; }

  // Count-only (instant load): show total lock files + a Classify button.
  if (mode === "count") {
    var n = d.lock_files || 0;
    out.innerHTML =
      '<div class="kd-verdict">' + n + ' session lock file' + (n===1?'':'s') + ' in the store.' +
        (n > 2000 ? ' Classifying stale vs active reads every file and may take ~10–20s.' : '') + '</div>' +
      '<div class="kd-dir">store: <code>' + esc(d.sessions_dir) + '</code>' + (d.exists ? "" : " (missing)") + '</div>' +
      '<div class="kd-actions">' +
        '<button id="kd-classify" class="primary">Classify (stale vs active)</button>' +
      '</div><div id="kd-msg"></div>';
    var cb = root.querySelector("#kd-classify");
    if (cb) cb.addEventListener("click", function () { load(root, "diagnose"); });
    return;
  }

  // Full classification (diagnose): verdict + counts + actions.
  var html = '<div class="kd-verdict">' + esc(d.verdict || "") + '</div>' +
    '<div class="kd-dir">store: <code>' + esc(d.sessions_dir) + '</code>' + (d.exists ? "" : " (missing)") + '</div>';
  html += '<div class="kd-counts">' +
    '<span class="kd-ct kd-stale"><b>' + (d.stale_count||0) + '</b> stale</span>' +
    '<span class="kd-ct kd-active"><b>' + (d.active_count||0) + '</b> active</span>' +
    '<span class="kd-ct"><b>' + (d.total_count != null ? d.total_count : (d.locks||[]).length) + '</b> total</span>' +
    '</div>';
  var hasStale = d.stale_count > 0;
  html += '<div class="kd-actions">' +
    '<button id="kd-refresh">↻ Rescan</button>' +
    '<button id="kd-list">Show locks</button>' +
    '<button id="kd-fix" class="danger"' + (hasStale ? "" : " disabled") + '>Clear ' + (d.stale_count||0) + ' stale lock' + (d.stale_count===1?'':'s') + '</button>' +
    '</div><div id="kd-msg"></div><div id="kd-locks"></div>';
  out.innerHTML = html;

  var rf = root.querySelector("#kd-refresh");
  if (rf) rf.addEventListener("click", function () { load(root, "diagnose"); });

  var ls = root.querySelector("#kd-list");
  if (ls) ls.addEventListener("click", async function () {
    var box = root.querySelector("#kd-locks");
    box.innerHTML = '<div class="empty">Loading up to 500 locks…</div>';
    var r = await api("scan", { details: "true", limit: 500 });
    if (!r.ok) { box.innerHTML = '<div class="empty">' + esc(r._error||"error") + '</div>'; return; }
    var locks = r.locks || [];
    if (!locks.length) { box.innerHTML = '<div class="empty">No lock files.</div>'; return; }
    box.innerHTML = '<div class="kd-list">' + locks.map(function (l) {
      var tag = l.stale ? "STALE" : (l.alive ? "ACTIVE" : "orphan");
      var cls = l.stale ? "stale" : (l.alive ? "active" : "orphan");
      return '<div class="kd-row kd-' + cls + '">' +
        '<span class="kd-tag">' + tag + '</span>' +
        '<span class="kd-sid">' + esc(l.session_id) + '</span>' +
        '<span class="kd-pid">pid ' + esc(l.pid) + '</span></div>';
    }).join('') + '</div>' + (r.truncated ? '<div class="kd-dir">(showing first 500 of ' + r.total_count + ')</div>' : '');
  });

  var fx = root.querySelector("#kd-fix");
  if (fx) fx.addEventListener("click", async function () {
    var ok = await confirmDialog("Clear stale locks",
      "<div>Remove <b>" + (d.stale_count||0) + "</b> stale session lock(s) (owner process is dead)?</div>" +
      "<div style=\"margin-top:6px;color:var(--text-muted);font-size:12px\">Each is backed up to &lt;lock&gt;.bak first. Active locks are never touched. (Scans all locks; may take a moment.)</div>");
    if (!ok) return;
    var m = root.querySelector("#kd-msg");
    if (m) m.innerHTML = '<div class="empty">Clearing…</div>';
    var r = await api("fix", {});
    if (m) m.innerHTML = r.ok
      ? '<div class="kd-okmsg">Removed ' + (r.removed_count||0) + ' lock(s)' + (r.skipped_active&&r.skipped_active.length ? ', skipped ' + r.skipped_active.length + ' active' : '') + '.</div>'
      : '<div class="empty">Fix failed: ' + esc(r._error || "error") + '</div>';
    load(root, "diagnose");
  });
}

var _app = null, _root = null;
async function load(root, mode) {
  mode = mode || "count";
  if (_app) _app.setStatus(mode === "count" ? "Counting locks…" : "Classifying locks…");
  try { render(root, await api(mode === "count" ? "count" : "diagnose", {}), mode); }
  catch (e) { root.querySelector("#out").innerHTML = '<div class="empty">' + esc(String(e)) + '</div>'; }
  finally { if (_app) _app.setStatus("Ready"); }
}

function mountContent(el) {
  el.classList.add("kd-content");
  el.innerHTML = '<div class="kd-out" id="out"><div class="empty">Loading…</div></div>';
  return el;
}

window.AppUIReady.then(function () {
  _app = AppUI.createApp({
    id: "system-kiro-doctor",
    title: "Kiro Doctor",
    content: { render: function (el) { _root = mountContent(el); } },
    statusbar: {},
  });
  function wire() {
    if (!_root) { setTimeout(wire, 20); return; }
    _app.setStatus("Diagnose kiro-cli session locks.");
    load(_root, "count");
  }
  wire();
}).catch(function (e) {
  document.getElementById("app-content-body").innerHTML =
    '<div style="padding:18px">AppUI failed to load: ' + esc(e) + '</div>';
});
