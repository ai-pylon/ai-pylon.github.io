// Spec/TDoc detail views and acquisition into a workspace.
(function (global) {
  "use strict";
  function create(deps) {
    var api = deps.api, esc = deps.esc, switchTab = deps.switchTab;
// Cache the workspace list (fetched once).
var _wsCache = null;
async function loadWorkspaces() {
  if (_wsCache) return _wsCache;
  var r = await api("workspaces", {});
  _wsCache = (r.ok && r.workspaces) || [];
  return _wsCache;
}

// Render the "Acquire into workspace" control (workspace dropdown + a custom
// path field + action toggles + Acquire button). Shared by the spec-version
// view and the TDoc view.
function acquireBar(op, baseArgs) {
  return '<div class="g-acq">' +
    '<div class="g-h">Acquire into workspace</div>' +
    '<div class="g-bar">' +
      '<select class="g-acq-sel"><option value="">— pick a workspace —</option></select>' +
      '<input class="g-acq-ws grow" placeholder="…or a folder path / vfs:// url">' +
      '<label><input type="checkbox" class="g-acq-extract" checked> extract</label>' +
      '<label><input type="checkbox" class="g-acq-convert" checked> convert (twins)</label>' +
      '<button class="g-acq-go primary">Acquire</button></div>' +
    '<pre class="g-log g-acq-log" style="display:none"></pre></div>';
}

function wireAcquire(scope, op, baseArgs) {
  var go = scope.querySelector(".g-acq-go"); if (!go) return;
  // Populate the workspace dropdown (best-effort).
  var sel = scope.querySelector(".g-acq-sel");
  loadWorkspaces().then(function (list) {
    if (!sel) return;
    if (!list.length) { sel.options[0].textContent = "— no named workspaces (use a path) —"; return; }
    list.forEach(function (w) {
      var o = document.createElement("option");
      o.value = w.name; o.textContent = w.name + (w.current ? "  (current)" : "");
      sel.appendChild(o);
      if (w.current) o.selected = true;
    });
  });
  go.addEventListener("click", async function () {
    var picked = sel ? sel.value.trim() : "";
    var typed = scope.querySelector(".g-acq-ws").value.trim();
    var ws = typed || picked;      // a typed path/url overrides the dropdown pick
    var actions = [];
    if (scope.querySelector(".g-acq-extract").checked) actions.push("extract");
    if (scope.querySelector(".g-acq-convert").checked) actions.push("convert");
    var logEl = scope.querySelector(".g-acq-log");
    logEl.style.display = "block";
    logEl.textContent = "acquiring…";
    var args = Object.assign({}, baseArgs, { actions: actions, confirm: true });
    if (ws) {
      if (/[\\/]/.test(ws) || /^[a-zA-Z]:/.test(ws) || ws.toLowerCase().indexOf("vfs://") === 0)
        args.save_to = ws;
      else args.workspace = ws;
    }
    go.disabled = true;
    var r = await api(op, args);
    go.disabled = false;
    if (!r.ok) { logEl.textContent = "✗ " + (r._error || "acquire failed"); return; }
    var lines = ["✓ saved: " + (r.saved_to || "")];
    if ((r.extracted||[]).length) lines.push("extracted: " + r.extracted.length + " file(s)");
    (r.converted||[]).forEach(function (c) { lines.push("twin: " + c.stem + "  [" + (c.twins||[]).join(", ") + "]"); });
    if (r.index) lines.push("index: " + r.index);
    (r.errors||[]).forEach(function (e) { lines.push("⚠ " + e); });
    logEl.textContent = lines.join("\n");
  });
}

// Show a single TDoc's metadata (from the document-list xlsx) in the content area.
// ============================================================ spec detail ==
async function showVersions(spec, title) {
  var det = deps.getContent().querySelector("#g-spec-detail");
  det.innerHTML = '<div class="empty">Loading versions of ' + esc(spec) + '…</div>';
  var r = await api("specs.versions", { spec: spec });
  if (!r.ok) { det.innerHTML = '<div class="empty">' + esc(r._error||"error") + '</div>'; return; }
  var versions = r.versions || [];
  var head = '<div class="g-h">' + esc(spec) + (title ? " — " + esc(title) : "") +
    (r.portal_url ? '  <a class="g-link" href="' + esc(r.portal_url) + '" target="_blank" rel="noopener">portal</a>' : '') + '</div>';
  if (!versions.length) { det.innerHTML = head + '<div class="empty">No versions found.</div>'; return; }
  det.innerHTML = head + '<div class="g-list">' + versions.map(function (v) {
    var ver = v.version || "", fn = v.filename || "", url = v.download_url || "", etsi = v.etsi_url || "";
    var links = [];
    if (url) links.push('<a class="g-link" href="' + esc(url) + '" target="_blank" rel="noopener">ZIP</a>');
    if (etsi) links.push('<a class="g-link" href="' + esc(etsi) + '" target="_blank" rel="noopener">ETSI</a>');
    return '<div class="g-ver"><span>v' + esc(ver) + (fn ? '  <span class="g-rel">' + esc(fn) + '</span>' : '') +
      '</span><span>' + links.join(" · ") + '</span></div>';
  }).join('') + '</div>' +
    acquireBar("specs.acquire", {}) +
    '<div class="g-note" style="font-size:11px;color:var(--text-muted);padding:4px 2px">' +
    'Acquire fetches the LATEST version by default.</div>';
  wireAcquire(det.querySelector(".g-acq"), "specs.acquire", { spec: spec });
}

    return { showVersions: showVersions };
  }
  global.ThreeGppDocuments = { create: create };
})(window);
