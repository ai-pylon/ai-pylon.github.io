// 3GPP TDocs & Meetings — dedicated AppUI page (knowledge/3gpp_tdoc).
// Left tree: meetings → TDocs (lazy, via tdocs.meetings / tdocs.list). Content:
// the selected meeting's TDoc list + a download action.
var APP = "knowledge/3gpp_tdoc";

function esc(s){ return String(s==null?"":s).replace(/[&<>"]/g, function(c){
  return {"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;"}[c]; }); }

async function api(op, body) {
  var headers = {"Content-Type":"application/json"};
  if (body && body.confirm === true) headers["X-Confirm"] = "true";
  var response = await window.AppUIApi.requestResponse("/v1/apps/" + APP + "/" + op, body || {}, {
    method: "POST", timeout: null, headers: headers, decode: function (r) { return r.json(); }
  });
  return response.data;
}

var _els = {};

async function renderMeetingsTree(host) {
  _els.tree = host;
  host.classList.add("g-tree");
  host.innerHTML =
    '<div class="g-bar"><input id="t-filter" class="grow" placeholder="filter TB (e.g. RAN2)…">' +
      '<button id="t-reload">↻</button></div>' +
    '<div id="t-treehost" class="g-treehost"><div class="empty">loading meetings…</div></div>';
  var treeHost = host.querySelector("#t-treehost");
  host.querySelector("#t-reload").addEventListener("click", function () { load(); });
  host.querySelector("#t-filter").addEventListener("keydown", function (e) { if (e.key==="Enter") load(); });

  async function load() {
    treeHost.innerHTML = '<div class="empty">loading meetings…</div>';
    if (!(window.AppUITree && AppUITree.create)) { treeHost.innerHTML = '<div class="empty">AppUITree unavailable</div>'; return; }
    var tbf = host.querySelector("#t-filter").value.trim();
    var r = await api("tdocs.meetings", { tb_filter: tbf, days_back: 365 });
    var ms = (r.ok && r.meetings) || [];
    var tree = AppUITree.create({
      container: treeHost, storageKey: "3gpp-tdoc:tree",
      onExpand: async function (node, cb) {
        var d = node && node.data; if (!d || d.kind !== "meeting") { cb([]); return; }
        var lr = await api("tdocs.list", { meeting_id: d.id, limit: 500 });
        var tds = (lr.ok && (lr.tdocs || lr.rows)) || [];
        cb(tds.map(function (t) {
          var num = t.tdoc || t.number || t.id || "";
          return { name: num + (t.title ? "  " + t.title : ""), path: d.id + "/" + num,
                   icon: "📄", hasChildren: false, data: { kind: "tdoc", meeting: d.id, tdoc: num } };
        }));
      },
      onSelect: function (node) {
        var d = node && node.data; if (!d) return;
        if (d.kind === "meeting") showMeeting(d);
        else if (d.kind === "tdoc") showTdoc(d);
      },
    });
    tree.setRoots(ms.map(function (m) {
      var id = m.meeting_id || m.id;
      var nm = (m.tb || m.group || "") + " #" + (m.meeting_number || id) + (m.title ? "  " + m.title : "");
      return { name: nm.trim(), path: String(id), icon: "📁", hasChildren: true,
               data: { kind: "meeting", id: id, name: m.title || nm } };
    }));
    if (!ms.length) treeHost.innerHTML = '<div class="empty">No meetings' + (tbf ? ' for "'+esc(tbf)+'"' : '') + '.</div>';
  }
  load();
  return host;
}

function contentShell(el) {
  _els.content = el;
  el.innerHTML = '<div id="t-detail" class="g-detail" style="padding:12px">' +
    '<div class="empty">Pick a meeting to list its TDocs, then a TDoc.</div></div>';
  return el;
}

function showMeeting(d) {
  var det = _els.content.querySelector("#t-detail");
  det.innerHTML = '<div class="g-h">Meeting ' + esc(d.name || d.id) + '</div>' +
    '<div class="g-bar"><button id="t-dl" class="primary">⤓ Download all TDocs</button></div>' +
    '<div id="t-dllog" class="g-text"></div>';
  det.querySelector("#t-dl").addEventListener("click", async function () {
    var log = det.querySelector("#t-dllog"); log.textContent = "Starting download…";
    var r = await api("tdocs.download", { meeting_id: d.id, confirm: true });
    log.textContent = r.ok ? ("job " + r.job_id + " started — poll events") : (r._error || "error");
  });
}

function showTdoc(d) {
  var det = _els.content.querySelector("#t-detail");
  det.innerHTML = '<div class="g-h">' + esc(d.tdoc) + '</div>' +
    '<div class="g-bar"><button id="t-one" class="primary">⤓ Download this TDoc</button></div>' +
    '<div id="t-onelog" class="g-text"></div>' +
    // Acquire-to-workspace (extract + twin-convert) — #4
    '<div class="g-acq" style="margin-top:14px">' +
      '<div class="g-h">Acquire into workspace</div>' +
      '<div class="g-bar">' +
        '<input id="t-ws" class="grow" placeholder="workspace name or folder path / vfs:// url (blank = TDoc workspace)">' +
        '<label><input type="checkbox" id="t-extract" checked> extract</label>' +
        '<label><input type="checkbox" id="t-convert" checked> convert (twins)</label>' +
        '<button id="t-acq" class="primary">Acquire</button></div>' +
      '<pre class="g-log" id="t-acqlog" style="display:none"></pre>' +
      '<div id="t-preview"></div></div>';

  det.querySelector("#t-one").addEventListener("click", async function () {
    var log = det.querySelector("#t-onelog"); log.textContent = "Downloading " + d.tdoc + "…";
    var r = await api("tdocs.download_one", { meeting_id: d.meeting, tdoc: d.tdoc, confirm: true });
    log.textContent = r.ok ? ("✓ " + (r.skipped ? "already present" : "downloaded") + " → " + (r.folder||"")) : (r._error || "error");
  });

  det.querySelector("#t-acq").addEventListener("click", async function () {
    var log = det.querySelector("#t-acqlog");
    var prev = det.querySelector("#t-preview");
    var ws = det.querySelector("#t-ws").value.trim();
    var actions = [];
    if (det.querySelector("#t-extract").checked) actions.push("extract");
    if (det.querySelector("#t-convert").checked) actions.push("convert");
    var args = { meeting_id: d.meeting, tdoc: d.tdoc, actions: actions, confirm: true };
    if (ws) {
      if (/[\\/]/.test(ws) || /^[a-zA-Z]:/.test(ws) || ws.toLowerCase().indexOf("vfs://") === 0) args.save_to = ws;
      else args.workspace = ws;
    }
    log.style.display = "block"; log.textContent = "acquiring…"; prev.innerHTML = "";
    var r = await api("tdocs.acquire", args);
    if (!r.ok) { log.textContent = "✗ " + (r._error || "acquire failed"); return; }
    var lines = ["✓ saved: " + (r.saved_to || "")];
    if ((r.extracted||[]).length) lines.push("extracted: " + r.extracted.length + " file(s)");
    (r.converted||[]).forEach(function (c) { lines.push("twin: " + c.stem + "  [" + (c.twins||[]).join(", ") + "]"); });
    (r.errors||[]).forEach(function (e) { lines.push("⚠ " + e); });
    log.textContent = lines.join("\n");
    // Twin preview: show the converted markdown of the first twin, if any.
    renderTwinPreview(prev, r);
  });
}

// Show a quick preview of an acquired TDoc's converted .md twin (#4). Reads the
// twin back through file/vfs read_bytes against the acquire's index parent.
async function renderTwinPreview(host, acq) {
  var conv = (acq.converted || [])[0];
  if (!conv || !acq.index) { return; }
  var parent = acq.index.replace(/\/[^/]*$/, "");       // strip .index.pylon.json
  var mdName = (conv.twins || []).filter(function (t) { return /\.md$/i.test(t); })[0];
  if (!mdName) return;
  host.innerHTML = '<div class="g-h" style="margin-top:12px">Preview — ' + esc(conv.stem) + '.md</div>' +
    '<div class="empty" id="t-prev-body">loading twin…</div>';
  var body = host.querySelector("#t-prev-body");
  try {
    var r = await api("vfs.read_bytes", { url: parent + "/" + mdName, max_bytes: 40000 });
    // vfs may live on the spec app; try the message/spec vfs handler via file/vfs
    // op edge instead — here we fetch through THIS app's op proxy if present.
    if (r && r.ok && r.b64) {
      var txt = decodeURIComponent(escape(window.atob(r.b64)));
      body.className = "g-snippet"; body.textContent = txt.slice(0, 8000);
    } else {
      body.textContent = "twin written; open it in the workspace to preview.";
    }
  } catch (e) {
    body.textContent = "twin written; open it in the workspace to preview.";
  }
}

window.AppUIReady.then(function () {
  var app = AppUI.createApp({
    id: "knowledge-3gpp-tdoc",
    title: "3GPP TDocs & Meetings",
    leftSidebar: { width: 380, tabs: [
      { id: "meetings", label: "Meetings / TDocs", active: true, render: renderMeetingsTree },
    ]},
    content: { render: contentShell },
    statusbar: {},
  });
  if (app && app.setStatus) app.setStatus("Browse 3GPP meetings → TDocs; download a meeting or a single TDoc.");
}).catch(function (e) {
  document.getElementById("app-content-body").innerHTML =
    '<div style="padding:18px">AppUI failed to load: ' + esc(e) + '</div>';
});
