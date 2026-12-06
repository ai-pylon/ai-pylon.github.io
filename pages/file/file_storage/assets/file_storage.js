// File Storage — AppUI page. Served at /apps/file/file_storage/ (formerly
// /apps/documents/file_storage/, still served via the manifest former_ids alias).
// List/put/delete the current user's files; shows usage (logical vs deduped).
var APP = "file/file_storage";

function esc(s){ return String(s==null?"":s).replace(/[&<>"]/g, function(c){
  return {"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;"}[c]; }); }

window.addEventListener("error", function (e) {
  try { fetch("/v1/log", { method:"POST", headers:{"Content-Type":"application/json"},
    body: JSON.stringify({ level:"error", source:"file_storage.page", message:String(e.message||e) }) }); } catch(_){}
});

async function api(op, body) {
  var response = await window.AppUIApi.requestResponse("/v1/apps/" + APP + "/" + op, body || {}, {
    method: "POST", timeout: null, decode: function (result) { return result.json(); }
  });
  return response.data;
}

async function confirmDialog(title, bodyHtml, okText) {
  var D = window.AppUIDialog;
  if (!(D && D.confirmAsync)) return Promise.resolve(window.confirm(title.replace(/<[^>]+>/g, "")));
  var body = document.createElement("div"); body.innerHTML = bodyHtml;
  return D.confirmAsync(body, { title: title, width: "420px", cancelFirst: true,
    confirmText: okText || "OK", primary: true, danger: true });
}

function kb(n){ return (n==null)?"":((n/1024).toFixed(n<1024?2:0) + " KB"); }

var _app = null, _root = null;

async function refresh(root) {
  var u = await api("usage", {});
  var sb = root.querySelector("#fs-usage");
  if (u.ok) sb.innerHTML = '<span><b>' + u.files + '</b> files</span><span>logical <b>' + kb(u.logical_bytes) +
    '</b></span><span>stored <b>' + kb(u.physical_bytes) + '</b> (deduped)</span>';
  var r = await api("list", {});
  var box = root.querySelector("#fs-list");
  if (!r.ok) { box.innerHTML = '<div class="empty">' + esc(r._error||"error") + '</div>'; return; }
  var files = r.files || [];
  if (!files.length) { box.innerHTML = '<div class="empty">No files yet.</div>'; return; }
  box.innerHTML = files.map(function (f) {
    return '<div class="fs-row" data-id="' + esc(f.id) + '">' +
      '<span class="fs-name">' + esc(f.name) + '</span>' +
      '<span class="fs-sz">' + kb(f.size) + '</span>' +
      '<span class="fs-sha" title="content hash">' + esc((f.sha256||"").slice(0,10)) + '</span>' +
      '<button class="fs-del" data-id="' + esc(f.id) + '" data-name="' + esc(f.name) + '">✕</button>' +
      '</div>';
  }).join('');
}

async function putText(root) {
  var name = root.querySelector("#fs-name").value.trim();
  var text = root.querySelector("#fs-text").value;
  var msg = root.querySelector("#fs-msg");
  if (!name) { msg.textContent = "Enter a name."; return; }
  var r = await api("put", { name: name, content: text, content_type: "text/plain" });
  msg.textContent = r.ok ? ("Saved " + r.file.name + " (" + kb(r.file.size) + ")") : ("Put failed: " + (r._error||"error"));
  refresh(root);
}

function mountContent(el) {
  el.classList.add("fs-content");
  el.innerHTML =
    '<div class="fs-usage" id="fs-usage"><span class="empty">loading…</span></div>' +
    '<div class="fs-put"><input id="fs-name" placeholder="file name (e.g. notes/todo.txt)">' +
      '<button id="fs-save" class="primary">Save text</button></div>' +
    '<textarea id="fs-text" class="fs-text" rows="4" placeholder="text content to store…"></textarea>' +
    '<div id="fs-msg" class="fs-note"></div>' +
    '<div class="fs-list" id="fs-list"><div class="empty">Loading…</div></div>';
  return el;
}

window.AppUIReady.then(function () {
  _app = AppUI.createApp({
    id: "documents-file-storage",
    title: "File Storage",
    content: { render: function (el) { _root = mountContent(el); } },
    statusbar: {},
  });
  function wire() {
    if (!_root) { setTimeout(wire, 20); return; }
    _root.querySelector("#fs-save").addEventListener("click", function () { putText(_root); });
    _root.querySelector("#fs-list").addEventListener("click", async function (e) {
      var d = e.target.closest(".fs-del"); if (!d) return;
      var ok = await confirmDialog("Delete file", "<div>Delete <b>" + esc(d.getAttribute("data-name")) + "</b>?</div>", "Delete");
      if (!ok) return;
      await api("delete", { id: d.getAttribute("data-id") }); refresh(_root);
    });
    refresh(_root);
    _app.setStatus("Content-addressed, deduped user file store.");
  }
  wire();
}).catch(function (e) {
  document.getElementById("app-content-body").innerHTML =
    '<div style="padding:18px">AppUI failed to load: ' + esc(e) + '</div>';
});
