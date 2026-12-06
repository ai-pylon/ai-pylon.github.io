// File Watch — AppUI page fronting cap:desktop.filewatch. Served at /apps/file/file_watch/.
var APP = "file/file_watch";

function esc(s){ return String(s==null?"":s).replace(/[&<>"]/g, function(c){
  return {"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;"}[c]; }); }

async function callOp(op, body) {
  var r = await fetch("/v1/apps/" + APP + "/" + op, {
    method: "POST", headers: {"Content-Type":"application/json"}, body: JSON.stringify(body||{}) });
  return r.json();
}

function mountContent(el) {
  el.classList.add("fw-content");
  el.innerHTML =
    '<div class="fw-add">' +
      '<input id="fw-folder" placeholder="Folder to watch, e.g. C:/work/inbox">' +
      '<input id="fw-pattern" class="fw-pat" placeholder="suffix (opt), e.g. .pptx">' +
      '<button id="fw-add">Watch</button>' +
    '</div>' +
    '<div class="fw-h">Watches</div><div id="fw-watches" class="fw-watches"></div>' +
    '<div class="fw-h">Recent changes <label class="fw-live"><input type="checkbox" id="fw-live" checked> live</label></div>' +
    '<div id="fw-events" class="fw-events"></div>';
  return el;
}

async function refreshWatches(root) {
  var r = await callOp("list", {});
  var box = root.querySelector("#fw-watches");
  var ws = (r && r.ok && r.watches) || [];
  box.innerHTML = ws.length ? "" : '<div class="fw-empty">No watches. Add a folder above.</div>';
  ws.forEach(function (w) {
    var row = document.createElement("div"); row.className = "fw-wrow";
    row.innerHTML = '<span class="fw-folder">' + esc(w.folder) + '</span>' +
      (w.pattern ? '<span class="fw-pill">' + esc(w.pattern) + '</span>' : '') +
      '<button class="fw-rm">remove</button>';
    row.querySelector(".fw-rm").addEventListener("click", async function () {
      await callOp("remove", { folder: w.folder }); refreshWatches(root);
    });
    box.appendChild(row);
  });
}

window.AppUIReady.then(function () {
  var contentEl = null, lastSeq = 0, liveTimer = null;
  var app = AppUI.createApp({
    id: "file-file-watch", title: "File Watch",
    menu: { View: [ { id: "refresh", label: "Refresh" } ] },
    onAction: function (_m, id) { if (id === "refresh" && contentEl) refreshWatches(contentEl); },
    content: { render: function (el) { contentEl = mountContent(el); } },
    statusbar: {},
  });
  function appendEvents(root, evs) {
    var box = root.querySelector("#fw-events");
    evs.forEach(function (e) {
      var row = document.createElement("div"); row.className = "fw-ev fw-ev-" + e.action;
      var t = new Date(e.ts * 1000).toLocaleTimeString();
      row.innerHTML = '<span class="fw-act">' + esc(e.action) + '</span>' +
        '<span class="fw-fn">' + esc(e.filename) + '</span>' +
        '<span class="fw-path">' + esc(e.folder) + '</span><span class="fw-t">' + t + '</span>';
      box.insertBefore(row, box.firstChild);
    });
    while (box.childElementCount > 200) box.removeChild(box.lastChild);
  }
  function wire() {
    if (!contentEl) { setTimeout(wire, 20); return; }
    var root = contentEl;
    root.querySelector("#fw-add").addEventListener("click", async function () {
      var folder = root.querySelector("#fw-folder").value.trim();
      var pattern = root.querySelector("#fw-pattern").value.trim();
      if (!folder) return;
      var r = await callOp("add", { folder: folder, pattern: pattern || undefined });
      app.setStatus(r && r.ok ? ("Watching " + folder) : ("Error: " + (r && r.error)));
      if (r && r.ok) { root.querySelector("#fw-folder").value = ""; refreshWatches(root); }
    });
    root.querySelector("#fw-live").addEventListener("change", function (e) {
      if (liveTimer) { clearInterval(liveTimer); liveTimer = null; }
      if (e.target.checked) liveTimer = setInterval(drain, 1500);
    });
    async function drain() {
      var r = await callOp("poll", { after: lastSeq });
      if (r && r.ok && r.events && r.events.length) { appendEvents(root, r.events); lastSeq = r.last_seq; }
    }
    refreshWatches(root);
    liveTimer = setInterval(drain, 1500);
    app.setStatus("Add a folder to watch.");
  }
  wire();
}).catch(function (e) {
  document.getElementById("app-content-body").innerHTML =
    '<div style="padding:18px">AppUI failed to load: ' + esc(e) + '</div>';
});
