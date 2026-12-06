// 3GPP Messages & IEs — dedicated AppUI page (knowledge/3gpp_message).
// Left TREE: interface spec → Messages / IEs groups → definitions (lazy, via
// specs.ie_list). Content: the structured IE/message view (3gpp-ie.js) with
// clickable references for message→IE→sub-IE drill-down.
var APP = "knowledge/3gpp_message";
var APP_ID = "knowledge-3gpp-message";   // AppUI app id (router param namespace)
var _curNrm = null;   // {spec, name, section, iocpath} of the NRM IOC on screen (for the AI assistant context)

function esc(s){ return String(s==null?"":s).replace(/[&<>"]/g, function(c){
  return {"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;"}[c]; }); }

window.addEventListener("error", function (e) {
  try { fetch("/v1/log", { method:"POST", headers:{"Content-Type":"application/json"},
    body: JSON.stringify({ level:"error", source:"3gpp-message.page", message:String(e.message||e) }) }); } catch(_){}
});

async function api(op, body) {
  var headers = {"Content-Type":"application/json"};
  if (body && body.confirm === true) headers["X-Confirm"] = "true";
  var response = await window.AppUIApi.requestResponse("/v1/apps/" + APP + "/" + op, body || {}, {
    method: "POST", timeout: null, headers: headers, decode: function (r) { return r.json(); }
  });
  return response.data;
}

var INTERFACE_SPECS = [
  { id: "38.413", label: "NGAP (38.413)" },
  { id: "38.423", label: "XnAP (38.423)" },
  { id: "38.473", label: "F1AP (38.473)" },
  { id: "38.463", label: "E1AP (38.463)" },
  { id: "38.331", label: "RRC (38.331)" },
  { id: "24.501", label: "NAS-5GS (24.501)" },
  { id: "24.301", label: "NAS-EPS (24.301)" },
];

// 28-series OAM specs whose NRM (managed object classes) can be treed.
var NRM_SPECS = [
  { id: "28.541", label: "5G NRM (28.541)" },
  { id: "28.540", label: "5G NRM views (28.540)" },
  { id: "28.622", label: "Generic NRM IRP (28.622)" },
  { id: "28.623", label: "Generic NRM solution (28.623)" },
  { id: "28.312", label: "Intent NRM (28.312)" },
];

var _els = {};
var ie = null;   // the 3gpp-ie.js controller (renders into content)

