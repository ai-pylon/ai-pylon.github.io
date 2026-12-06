// Doc Studio — AppUI page. Served at /apps/documents/doc_studio/.
// Enter a DOCX/PPTX template path → parse → show chapter/section structure.
var APP = "documents/doc_studio";

function esc(s){ return String(s==null?"":s).replace(/[&<>"]/g, function(c){
  return {"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;"}[c]; }); }

window.addEventListener("error", function (e) {
  try { fetch("/v1/log", { method:"POST", headers:{"Content-Type":"application/json"},
    body: JSON.stringify({ level:"error", source:"doc_studio.page", message:String(e.message||e) }) }); } catch(_){}
});

async function api(op, body) {
  var r = await fetch("/v1/apps/" + APP + "/" + op, {
    method:"POST", headers:{"Content-Type":"application/json"}, body: JSON.stringify(body||{}) });
  return await r.json();
}

var _app = null, _root = null;

async function parse(root) {
  var path = root.querySelector("#ds-path").value.trim();
  var out = root.querySelector("#ds-out");
  if (!path) { out.innerHTML = '<div class="empty">Enter a .docx/.pptx template path.</div>'; return; }
  out.innerHTML = '<div class="empty">Parsing…</div>';
  var r = await api("parse_template", { path: path });
  if (!r.ok) { out.innerHTML = '<div class="empty">' + esc(r._error||"error") + '</div>'; return; }
  var html = '<div class="ds-h">' + esc(r.template) + ' · ' + esc(r.format) + ' · ' + r.total_chapters + ' chapters</div>';
  (r.chapters||[]).forEach(function (ch) {
    html += '<div class="ds-ch"><span class="ds-t">' + esc(ch.title) + '</span>' +
      (ch.instructions ? '<div class="ds-instr">' + esc(ch.instructions.slice(0,200)) + (ch.instructions.length>200?'…':'') + '</div>' : '') + '</div>';
    (ch.sections||[]).forEach(function (sec) {
      html += '<div class="ds-sec"><span class="ds-t">' + esc(sec.title) + '</span>' +
        (sec.instructions ? '<div class="ds-instr">' + esc(sec.instructions.slice(0,160)) + '</div>' : '') + '</div>';
    });
  });
  out.innerHTML = html;
}

function mountContent(el) {
  el.classList.add("ds-content");
  el.innerHTML =
    '<div class="ds-bar"><input id="ds-path" placeholder="path to a .docx or .pptx template"><button id="ds-go" class="primary">Parse template</button></div>' +
    '<div class="ds-out" id="ds-out"><div class="empty">Parse a template to see its chapter/section structure + authoring instructions.</div></div>';
  return el;
}

window.AppUIReady.then(function () {
  _app = AppUI.createApp({
    id: "documents-doc-studio",
    title: "Doc Studio",
    content: { render: function (el) { _root = mountContent(el); } },
    statusbar: {},
  });
  function wire() {
    if (!_root) { setTimeout(wire, 20); return; }
    _root.querySelector("#ds-go").addEventListener("click", function () { parse(_root); });
    _root.querySelector("#ds-path").addEventListener("keydown", function (e) { if (e.key === "Enter") parse(_root); });
    _app.setStatus("Office-template document authoring.");
    mountAssistant();
  }
  wire();
}).catch(function (e) {
  document.getElementById("app-content-body").innerHTML =
    '<div style="padding:18px">AppUI failed to load: ' + esc(e) + '</div>';
});

// AI assistant declared in the MANIFEST (chat_profile
// "documents/doc_studio.assistant" + sidebars_shown). Register only the live
// hook (current template path as context) + mount what the manifest declares.
function mountAssistant() {
  if (window.AppUIHostHooks && window.AppUIHostHooks.register) {
    window.AppUIHostHooks.register("doc_studio.assistant", {
      context: function () {
        var p = _root && _root.querySelector("#ds-path");
        var path = p ? p.value.trim() : "";
        return path ? ("Current template path: " + path) : "No template loaded yet.";
      },
    });
  }
  if (window.AppUIAssets && window.AppUIAssets.load) {
    window.AppUIAssets.load("feedback", "aiSidebar")
      .then(function () {
        if (window.AppUIPanelApp && window.AppUIPanelApp.mountDeclaredSidebars) {
          return window.AppUIPanelApp.mountDeclaredSidebars({ appId: APP });
        }
      })
      .catch(function () {});
  }
}
