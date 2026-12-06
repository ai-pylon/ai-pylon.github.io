/* Example PlantUML diagrams for the gallery — small + diverse to show the
   renderer's diagram-type coverage. */
window.PLANTUML_EXAMPLES = [
  { name: 'Sequence', type: 'sequence',
    src: '@startuml\nAlice -> Bob: Authentication Request\nBob --> Alice: Authentication Response\nAlice -> Bob: Another request\nBob --> Alice: Another response\n@enduml' },
  { name: 'Class', type: 'class',
    src: '@startuml\nclass Animal {\n  +name: String\n  +eat(): void\n}\nclass Dog\nAnimal <|-- Dog\n@enduml' },
  { name: 'Activity', type: 'activity',
    src: '@startuml\nstart\n:read input;\nif (valid?) then (yes)\n  :process;\nelse (no)\n  :report error;\nendif\nstop\n@enduml' },
  { name: 'State', type: 'state',
    src: '@startuml\n[*] --> Idle\nIdle --> Running : start\nRunning --> Idle : stop\nRunning --> [*] : shutdown\n@enduml' },
  { name: 'Component', type: 'component',
    src: '@startuml\n[Web] --> [API]\n[API] --> [DB]\n@enduml' },
  { name: 'Usecase', type: 'usecase',
    src: '@startuml\nactor User\nUser --> (Login)\nUser --> (Search)\n@enduml' },
  { name: 'RANUC (macros)', type: 'sequence', needsMacros: true,
    src: '@startuml\n!include %getenv("MKDOC_MACRO_FILE")\ntitle RANUC.2872 NR - Start Automated RRP\nPART_operator\nbox "NR RAN"\n  PART_CMF\n  PART_LM_Node\n  PART_RPCF\nend box\nRANSF_BEGIN(967, NR, License Status Change, "operator, CMF, LM_Node, RPCF")\nAutomated Radio Resource Partitioning (CXC 401 2729)\nFeatureState::featureState changed from DEACTIVATED to ACTIVATED\nRANSF_END\nSFNUC_START(RPCF, 2875, Start Automated RRP)\nrnote over RPCF\n  Continuous evaluation started by this use case.\nend rnote\nSFNUC_STOP(RPCF)\n@enduml' }
];

;
// PlantUML (Python) — AppUI page (#6, #20, #27, #28, #29, #48, #50).
// Served at /apps/documents/plantuml_python/ ; ops at /v1/apps/documents/plantuml_python/<op>.
var APP = "documents/plantuml_python";

function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" }[c];
  });
}

window.addEventListener("error", function (e) {
  try {
    fetch("/v1/log", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        level: "error",
        source: "plantuml.page",
        message: String(e.message || e),
        fields: { at: "window.error" },
      }),
    });
  } catch (_) {}
});

var state = {
  format: "svg",
  macros: false,
  transparent: false,
  page: 1,
  pageCount: 1,
  lastSvg: "",
  lastPngB64: "",
  lastHash: "",
  lastError: "",
  lastErrorLine: null,
  diffBaseline: null,
  currentUrl: "",
  zoom: 1.0,
  timer: null,
  reqSeq: 0,
  abortCtrl: null,
};

async function callOp(op, body, signal) {
  var opts = {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body || {}),
  };
  if (signal) opts.signal = signal;
  var r = await fetch("/v1/apps/" + APP + "/" + op, opts);
  var data = await r.json();
  if (!r.ok) throw new Error(data._error || data.error || ("HTTP " + r.status));
  return data;
}

async function callAppOp(appId, op, body) {
  var r = await fetch("/v1/apps/" + appId + "/" + op, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body || {}),
  });
  return await r.json();
}

function mountContent(el) {
  el.classList.add("pml-content");
  el.innerHTML =
    '<div class="pml-split">' +
      '<section class="pml-editor">' +
        '<div class="pml-toolbar">' +
          '<label>Format ' +
            '<select id="pml-format"><option value="svg">SVG</option><option value="png">PNG</option></select>' +
          '</label>' +
          '<label>Theme ' +
            '<select id="pml-theme"><option value="">Default</option></select>' +
          '</label>' +
          '<label>Snippet ' +
            '<select id="pml-snippet">' +
              '<option value="">Insert…</option>' +
              '<option value="alt">alt / else</option>' +
              '<option value="loop">loop</option>' +
              '<option value="note">note over</option>' +
              '<option value="entity">ER entity</option>' +
              '<option value="state">state</option>' +
              '<option value="gantt">gantt</option>' +
              '<option value="newpage">newpage</option>' +
            '</select>' +
          '</label>' +
          '<label class="pml-macros"><input type="checkbox" id="pml-macros"> MKDOC macros</label>' +
          '<label class="pml-macros"><input type="checkbox" id="pml-transparent"> Transparent</label>' +
          '<span class="pml-spacer"></span>' +
          '<button id="pml-open" title="Open .puml from workspace">Open</button>' +
          '<button id="pml-save" title="Save .puml to workspace">Save</button>' +
          '<button id="pml-copy" title="Copy SVG markup">Copy SVG</button>' +
          '<button id="pml-share" title="Copy shareable link with diagram">Share</button>' +
          '<button id="pml-render" class="pml-primary">Render</button>' +
          '<button id="pml-download">Download</button>' +
          '<button id="pml-dl-html" title="Download standalone interactive HTML viewer">HTML</button>' +
        '</div>' +
        '<div id="pml-err-banner" class="pml-err-banner" title="Click to jump to error line" hidden></div>' +
        '<div class="pml-editor-wrap">' +
          '<pre id="pml-gutter" class="pml-gutter" aria-hidden="true">1</pre>' +
          '<textarea id="pml-src" spellcheck="false" placeholder="Type, paste, or drop a .puml file here (@startuml … @enduml)"></textarea>' +
        '</div>' +
      '</section>' +
      '<div id="pml-resizer" class="pml-resizer" title="Drag to resize editor/preview"></div>' +
      '<section class="pml-preview">' +
        '<div class="pml-preview-bar">' +
          '<button id="pml-zoom-out" title="Zoom out">−</button>' +
          '<span id="pml-zoom-lbl" class="pml-zoom-lbl">100%</span>' +
          '<button id="pml-zoom-in" title="Zoom in">+</button>' +
          '<button id="pml-zoom-fit" title="Fit diagram to preview width">Fit</button>' +
          '<button id="pml-zoom-reset" title="Reset zoom">100%</button>' +
          '<button id="pml-diff-pin" title="Pin current source as diff baseline (click again to clear)">Pin Diff</button>' +
          '<button id="pml-from-mermaid" title="Convert Mermaid source in editor to PlantUML">Mermaid→PUML</button>' +
          '<input id="pml-search" class="pml-search" type="search" placeholder="Find in SVG…" title="Highlight matching labels in rendered SVG">' +
          '<span id="pml-pager" class="pml-pager" hidden>' +
            '<button id="pml-page-prev" title="Previous page">◀</button>' +
            '<span id="pml-page-lbl">1 / 1</span>' +
            '<button id="pml-page-next" title="Next page">▶</button>' +
          '</span>' +
          '<span id="pml-lint-badge" class="pml-lint-badge" hidden></span>' +
          '<span class="pml-spacer"></span>' +
          '<span id="pml-meta" class="pml-meta"></span>' +
        '</div>' +
        '<div id="pml-diff-panel" class="pml-diff-panel" hidden></div>' +
        '<div id="pml-preview-body" class="pml-preview-body"><div class="pml-empty">Render output appears here.</div></div>' +
      '</section>' +
    '</div>';
  return el;
}

function applyZoom(root) {
  var wrap = root.querySelector(".pml-svg-wrap");
  if (wrap) {
    wrap.style.transform = "scale(" + state.zoom.toFixed(2) + ")";
    wrap.style.transformOrigin = "top left";
  }
  var lbl = root.querySelector("#pml-zoom-lbl");
  if (lbl) lbl.textContent = Math.round(state.zoom * 100) + "%";
}

function setErrorBanner(root, msg, line) {
  var el = root.querySelector("#pml-err-banner");
  if (!el) return;
  if (!msg) {
    el.hidden = true;
    el.textContent = "";
    state.lastError = "";
    state.lastErrorLine = null;
    return;
  }
  state.lastError = msg;
  state.lastErrorLine = line || null;
  el.hidden = false;
  el.textContent = (line ? "Line " + line + ": " : "") + msg;
}

function setPreviewSvg(root, body, svg) {
  body.innerHTML = '<div class="pml-svg-wrap"></div>';
  var wrap = body.querySelector(".pml-svg-wrap");
  wrap.innerHTML = svg;
  // Open rendered SVG hyperlinks safely in a new tab (#7)
  wrap.querySelectorAll("a[href], a[xlink\\:href]").forEach(function (a) {
    a.setAttribute("target", "_blank");
    a.setAttribute("rel", "noopener noreferrer");
  });
  // Click-in-preview -> jump to source line (#3)
  wrap.querySelectorAll("[data-source-line]").forEach(function (el) {
    el.style.cursor = "pointer";
    el.addEventListener("click", function () {
      var ln = Number(el.getAttribute("data-source-line"));
      var srcEl = root.querySelector("#pml-src");
      if (!srcEl || !ln || ln < 1) return;
      var lines = srcEl.value.split("\n");
      var pos = 0;
      for (var i = 0; i < Math.min(ln - 1, lines.length); i++) pos += lines[i].length + 1;
      srcEl.focus();
      srcEl.setSelectionRange(pos, pos + (lines[ln - 1] || "").length);
    });
  });
  applyZoom(root);
}

function setPreviewPng(root, body, b64) {
  body.innerHTML = '<div class="pml-svg-wrap"><img alt="rendered diagram" src="data:image/png;base64,' + b64 + '"></div>';
  applyZoom(root);
}

function formatMeta(res) {
  var parts = [];
  if (res.diagram_type) parts.push(res.diagram_type);
  if (res.renderer) parts.push(res.renderer);
  if (res.width && res.height) parts.push(Math.round(res.width) + "×" + Math.round(res.height));
  if (typeof res.elapsed_ms === "number") parts.push(res.elapsed_ms.toFixed(1) + "ms");
  if (res.cache_hit) parts.push("cached");
  return parts.join(" · ");
}

async function doRender(app, root, opts) {
  opts = opts || {};
  var isLive = !!opts.live;
  var src = root.querySelector("#pml-src").value;
  if (!src.trim()) {
    app.setStatus("Enter PlantUML source.");
    return;
  }
  // #20: live typing ALWAYS previews SVG; PNG only on explicit Render / Download
  var targetFmt = isLive ? "svg" : state.format;
  var body = root.querySelector("#pml-preview-body");
  var macroArgs = state.macros ? "-DMKDOC_MACRO_FILE=$ENV" : "";

  // #20: Abort previous in-flight render and track monotonic sequence ID
  if (state.abortCtrl) {
    try { state.abortCtrl.abort(); } catch (_) {}
  }
  state.abortCtrl = new AbortController();
  var seq = ++state.reqSeq;

  var req = { source: src, format: targetFmt, macro_args: macroArgs, page: state.page, transparent: state.transparent };
  if (targetFmt === "png") {
    // #48: preview PNG uses min(2, devicePixelRatio); Download uses 3.0
    var dpr = window.devicePixelRatio || 1;
    req.png_scale = Math.min(2, Math.max(1, dpr));
  }
  if (targetFmt === "svg" && state.lastHash) {
    req.if_none_match = state.lastHash;
  }

  app.setStatus("Rendering " + targetFmt.toUpperCase() + "…");
  try {
    var res = await callOp("render", req, state.abortCtrl.signal);
    if (seq !== state.reqSeq) return; // stale response discarded (#20)
    if (!res.ok) {
      var errMsg = res._error || res.error || "render failed";
      setErrorBanner(root, errMsg, res.line);
      app.setStatus("Error: " + errMsg);
      return;
    }
    if (res.unchanged) {
      app.setStatus("Unchanged · " + formatMeta(res));
      return;
    }
    if (res.error) {
      setErrorBanner(root, res.message || "Render error", res.line);
    } else {
      setErrorBanner(root, "", null);
    }
    var metaEl = root.querySelector("#pml-meta");
    if (metaEl) metaEl.textContent = formatMeta(res);
    // Multi-page pager (#1)
    state.pageCount = res.page_count || 1;
    state.page = res.page || 1;
    var pagerEl = root.querySelector("#pml-pager");
    if (pagerEl) {
      pagerEl.hidden = state.pageCount <= 1;
      var plbl = root.querySelector("#pml-page-lbl");
      if (plbl) plbl.textContent = state.page + " / " + state.pageCount;
    }

    if (res.format === "png" && res.png_base64) {
      state.lastPngB64 = res.png_base64;
      setPreviewPng(root, body, res.png_base64);
      app.setStatus("Rendered PNG · " + formatMeta(res));
    } else {
      state.lastSvg = res.svg || "";
      state.lastHash = res.hash || "";
      setPreviewSvg(root, body, state.lastSvg);
      app.setStatus("Rendered SVG · " + state.lastSvg.length + " B · " + formatMeta(res));
    }
  } catch (e) {
    if (e && e.name === "AbortError") return;
    if (seq !== state.reqSeq) return;
    setErrorBanner(root, e.message || String(e), null);
    app.setStatus("Request failed: " + (e.message || e));
  }
}

function scheduleRender(app, root) {
  if (state.timer) clearTimeout(state.timer);
  state.timer = setTimeout(function () { doRender(app, root, { live: true }); }, 350);
}

async function download(app, root) {
  var src = root.querySelector("#pml-src").value;
  var blob, name;
  if (state.format === "png") {
    // #48: Download always rasterises PNG at full 3.0 scale
    app.setStatus("Generating high-res PNG (3x)…");
    try {
      var macroArgs = state.macros ? "-DMKDOC_MACRO_FILE=$ENV" : "";
      var res = await callOp("render", { source: src, format: "png", macro_args: macroArgs, png_scale: 3.0 });
      if (!res.ok || !res.png_base64) {
        app.setStatus("PNG export failed: " + (res._error || res.error || "unavailable"));
        return;
      }
      var bin = atob(res.png_base64), n = bin.length, u8 = new Uint8Array(n);
      for (var i = 0; i < n; i++) u8[i] = bin.charCodeAt(i);
      blob = new Blob([u8], { type: "image/png" });
      name = "diagram.png";
      app.setStatus("Downloaded diagram.png");
    } catch (e) {
      app.setStatus("PNG download failed: " + e.message);
      return;
    }
  } else if (state.lastSvg) {
    blob = new Blob([state.lastSvg], { type: "image/svg+xml" });
    name = "diagram.svg";
  } else {
    return;
  }
  var url = URL.createObjectURL(blob);
  var a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
}

async function copySvg(app) {
  if (!state.lastSvg) { app.setStatus("Nothing to copy yet."); return; }
  try {
    await navigator.clipboard.writeText(state.lastSvg);
    app.setStatus("Copied SVG (" + state.lastSvg.length + " chars) to clipboard.");
  } catch (e) {
    app.setStatus("Copy failed: " + e.message);
  }
}

async function openWorkspaceFile(app, root) {
  var url = window.prompt("Open .puml from workspace (VFS URL or path):", state.currentUrl || "");
  if (!url) return;
  try {
    var rd = await callAppOp("file/vfs", "read", { url: url });
    if (!rd.ok) { app.setStatus("Open failed: " + (rd._error || rd.error || "error")); return; }
    state.currentUrl = url;
    root.querySelector("#pml-src").value = rd.content || rd.text || "";
    state.lastHash = "";
    doRender(app, root, { live: false });
  } catch (e) {
    app.setStatus("Open failed: " + e.message);
  }
}

async function saveWorkspaceFile(app, root) {
  var url = window.prompt("Save .puml to workspace (VFS URL or path):", state.currentUrl || "diagram.puml");
  if (!url) return;
  try {
    var src = root.querySelector("#pml-src").value;
    var wr = await callAppOp("file/vfs", "write", { url: url, content: src, confirm: true });
    if (!wr.ok) { app.setStatus("Save failed: " + (wr._error || wr.error || "error")); return; }
    state.currentUrl = url;
    app.setStatus("Saved " + url);
  } catch (e) {
    app.setStatus("Save failed: " + e.message);
  }
}

function renderExamples(el, onPick) {
  el.classList.add("pml-examples");
  var items = (window.PLANTUML_EXAMPLES || []).map(function (ex, i) {
    return '<button class="pml-ex" data-i="' + i + '">' + esc(ex.name) + "</button>";
  }).join("");
  el.innerHTML = '<div class="pml-ex-title">Examples</div>' + items;
  el.querySelectorAll(".pml-ex").forEach(function (b) {
    b.addEventListener("click", function () {
      var ex = window.PLANTUML_EXAMPLES[Number(b.dataset.i)];
      if (ex) onPick(ex);
    });
  });
}

window.AppUIReady.then(function () {
  var contentEl = null, leftEl = null;
  var app = AppUI.createApp({
    id: "documents-plantuml-python",
    title: "PlantUML (Python)",
    menu: {
      File: [
        { id: "open", label: "Open .puml from workspace" },
        { id: "save", label: "Save .puml to workspace" },
        { id: "copy_svg", label: "Copy SVG" },
        { id: "download", label: "Download diagram" },
      ],
      View: [
        { id: "render", label: "Render", shortcut: "Ctrl+Enter" },
        { id: "zoom_in", label: "Zoom In" },
        { id: "zoom_out", label: "Zoom Out" },
        { id: "zoom_reset", label: "Reset Zoom" },
      ],
    },
    onAction: function (_menu, id) {
      if (!contentEl) return;
      if (id === "render") doRender(app, contentEl, { live: false });
      else if (id === "download") download(app, contentEl);
      else if (id === "copy_svg") copySvg(app);
      else if (id === "open") openWorkspaceFile(app, contentEl);
      else if (id === "save") saveWorkspaceFile(app, contentEl);
      else if (id === "zoom_in") { state.zoom = Math.min(4, state.zoom + 0.15); applyZoom(contentEl); }
      else if (id === "zoom_out") { state.zoom = Math.max(0.25, state.zoom - 0.15); applyZoom(contentEl); }
      else if (id === "zoom_reset") { state.zoom = 1.0; applyZoom(contentEl); }
    },
    leftSidebar: { width: 180, render: function (el) { leftEl = el; } },
    content: { render: function (el) { contentEl = mountContent(el); } },
    statusbar: {},
  });

  // Expose chat context + replace-editor action for chat_profile (#28)
  window.PLANTUML_PAGE_API = {
    getContext: function () {
      return {
        source: contentEl ? contentEl.querySelector("#pml-src").value : "",
        lastError: state.lastError,
        lastErrorLine: state.lastErrorLine,
        url: state.currentUrl,
      };
    },
    replaceSource: function (newSrc) {
      if (!contentEl) return;
      contentEl.querySelector("#pml-src").value = String(newSrc || "");
      state.lastHash = "";
      doRender(app, contentEl, { live: false });
    },
  };

  function wire() {
    if (!contentEl) { setTimeout(wire, 20); return; }
    var root = contentEl;
    var srcEl = root.querySelector("#pml-src");
    root.querySelector("#pml-render").addEventListener("click", function () { doRender(app, root, { live: false }); });
    root.querySelector("#pml-download").addEventListener("click", function () { download(app, root); });
    root.querySelector("#pml-dl-html").addEventListener("click", function () {
      if (!state.lastSvg) { app.setStatus("Render an SVG first."); return; }
      var htmlDoc =
        '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>PlantUML Diagram</title>' +
        '<style>body{margin:0;background:#fafbfc;display:flex;justify-content:center;align-items:flex-start;min-height:100vh;padding:24px;box-sizing:border-box}svg{max-width:100%;height:auto}</style>' +
        '</head><body>' + state.lastSvg + '</body></html>';
      var blob = new Blob([htmlDoc], { type: "text/html;charset=utf-8" });
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a"); a.href = url; a.download = "diagram.html";
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
      app.setStatus("Downloaded diagram.html");
    });
    root.querySelector("#pml-transparent").addEventListener("change", function (e) {
      state.transparent = e.target.checked;
      state.lastHash = "";
      doRender(app, root, { live: false });
    });
    // Synced line-number gutter (#4)
    var gutterEl = root.querySelector("#pml-gutter");
    function updateGutter() {
      if (!gutterEl) return;
      var n = (srcEl.value.match(/\n/g) || []).length + 1;
      var nums = [];
      for (var i = 1; i <= n; i++) nums.push(i);
      gutterEl.textContent = nums.join("\n");
    }
    srcEl.addEventListener("scroll", function () { if (gutterEl) gutterEl.scrollTop = srcEl.scrollTop; });
    srcEl.addEventListener("input", updateGutter);
    setTimeout(updateGutter, 50);
    root.querySelector("#pml-copy").addEventListener("click", function () { copySvg(app); });
    root.querySelector("#pml-share").addEventListener("click", async function () {
      try {
        var b64 = btoa(unescape(encodeURIComponent(srcEl.value)));
        var shareUrl = window.location.origin + window.location.pathname + "#src=" + encodeURIComponent(b64);
        await navigator.clipboard.writeText(shareUrl);
        app.setStatus("Copied share link to clipboard.");
      } catch (e) {
        app.setStatus("Share link copy failed: " + e.message);
      }
    });
    function persistLocal() {
      try {
        localStorage.setItem("plantuml_python_state_v1", JSON.stringify({
          src: srcEl.value, format: state.format, macros: state.macros
        }));
      } catch (_) {}
    }
    root.querySelector("#pml-open").addEventListener("click", function () { openWorkspaceFile(app, root); });
    root.querySelector("#pml-save").addEventListener("click", function () { saveWorkspaceFile(app, root); });
    root.querySelector("#pml-zoom-in").addEventListener("click", function () { state.zoom = Math.min(4, state.zoom + 0.15); applyZoom(root); });
    root.querySelector("#pml-zoom-out").addEventListener("click", function () { state.zoom = Math.max(0.25, state.zoom - 0.15); applyZoom(root); });
    root.querySelector("#pml-zoom-reset").addEventListener("click", function () { state.zoom = 1.0; applyZoom(root); });
    root.querySelector("#pml-page-prev").addEventListener("click", function () {
      if (state.page > 1) { state.page--; state.lastHash = ""; doRender(app, root, { live: false }); }
    });
    root.querySelector("#pml-page-next").addEventListener("click", function () {
      if (state.page < state.pageCount) { state.page++; state.lastHash = ""; doRender(app, root, { live: false }); }
    });
    // Interactive Pin Diff mode (#3)
    var diffBtn = root.querySelector("#pml-diff-pin");
    var diffPanel = root.querySelector("#pml-diff-panel");
    async function refreshDiff() {
      if (!diffPanel) return;
      if (state.diffBaseline === null) { diffPanel.hidden = true; return; }
      try {
        var d = await callOp("diff", {
          before: state.diffBaseline,
          after: srcEl.value,
          macro_args: state.macros ? "-DMKDOC_MACRO_FILE=$ENV" : "",
        });
        if (!d.ok) { diffPanel.hidden = true; return; }
        diffPanel.hidden = false;
        if (!d.changed) {
          diffPanel.innerHTML = "Diff vs pinned baseline: <strong>no structural changes</strong>";
          return;
        }
        var lines = ["Diff vs pinned baseline (" + esc(d.summary) + "):"];
        Object.keys(d.added || {}).forEach(function (k) {
          (d.added[k] || []).forEach(function (v) { lines.push('<span class="add">+ [' + esc(k) + '] ' + esc(v) + "</span>"); });
        });
        Object.keys(d.removed || {}).forEach(function (k) {
          (d.removed[k] || []).forEach(function (v) { lines.push('<span class="rem">- [' + esc(k) + '] ' + esc(v) + "</span>"); });
        });
        diffPanel.innerHTML = lines.join("\n");
      } catch (_) {}
    }
    diffBtn.addEventListener("click", function () {
      if (state.diffBaseline === null) {
        state.diffBaseline = srcEl.value;
        diffBtn.textContent = "Clear Diff";
        refreshDiff();
      } else {
        state.diffBaseline = null;
        diffBtn.textContent = "Pin Diff";
        if (diffPanel) diffPanel.hidden = true;
      }
    });
    srcEl.addEventListener("input", function () { if (state.diffBaseline !== null) refreshDiff(); });
    // Mermaid -> PlantUML button + auto-detect on paste (#2)
    async function convertMermaidInEditor() {
      var raw = srcEl.value.trim();
      if (!raw) return;
      try {
        var res = await callOp("from_mermaid", { source: raw, render: false });
        if (res.ok && res.plantuml) {
          srcEl.value = res.plantuml;
          state.lastHash = "";
          persistLocal();
          updateGutter();
          doRender(app, root, { live: false });
          app.setStatus("Converted Mermaid → PlantUML");
        }
      } catch (e) {
        app.setStatus("Mermaid conversion failed: " + e.message);
      }
    }
    root.querySelector("#pml-from-mermaid").addEventListener("click", convertMermaidInEditor);
    srcEl.addEventListener("paste", function (e) {
      var txt = (e.clipboardData && e.clipboardData.getData("text")) || "";
      if (/^\s*(?:sequenceDiagram|classDiagram|stateDiagram(?:-v2)?|flowchart\s|graph\s)/i.test(txt) && !/@start/i.test(txt)) {
        setTimeout(convertMermaidInEditor, 30);
      }
    });
    // In-preview SVG text search & highlight (#3)
    var searchEl = root.querySelector("#pml-search");
    searchEl.addEventListener("input", function () {
      var q = searchEl.value.trim().toLowerCase();
      var wrap = root.querySelector(".pml-svg-wrap");
      if (!wrap) return;
      var first = null;
      var hits = 0;
      wrap.querySelectorAll("text").forEach(function (t) {
        var match = q && (t.textContent || "").toLowerCase().indexOf(q) !== -1;
        if (match) {
          t.classList.add("pml-svg-hit");
          hits++;
          if (!first) first = t;
        } else {
          t.classList.remove("pml-svg-hit");
        }
      });
      if (first && first.scrollIntoView) first.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });
      if (q) app.setStatus("Found " + hits + ' match(es) for "' + searchEl.value + '"');
    });
    // Populate bundled !theme dropdown (#2)
    var themeSel = root.querySelector("#pml-theme");
    callOp("capabilities", {}).then(function (c) {
      var themes = (c && c.capabilities && c.capabilities.themes) || [];
      themes.forEach(function (th) {
        var opt = document.createElement("option");
        opt.value = th; opt.textContent = th;
        themeSel.appendChild(opt);
      });
    }).catch(function () {});
    themeSel.addEventListener("change", function () {
      var th = themeSel.value;
      var lines = srcEl.value.split("\n").filter(function (l) { return !/^\s*!theme\b/i.test(l); });
      if (th) {
        var idx = lines.findIndex(function (l) { return /^\s*@start/i.test(l); });
        lines.splice(idx >= 0 ? idx + 1 : 0, 0, "!theme " + th);
      }
      srcEl.value = lines.join("\n");
      state.lastHash = "";
      persistLocal();
      doRender(app, root, { live: false });
    });
    // Quick-insert snippet palette (#2)
    var SNIPPETS = {
      alt: "alt success\n  A -> B: OK\nelse failure\n  A -> B: Error\nend\n",
      loop: "loop 3 times\n  A -> B: Retry\nend\n",
      note: "note over A, B\n  Details here\nend note\n",
      entity: "entity User {\n  * id : int\n  name : text\n}\nentity Order {\n  * id : int\n}\nUser ||--o{ Order\n",
      state: "[*] --> Idle\nIdle --> Active : start\nActive --> [*] : stop\n",
      gantt: "@startgantt\n[Design] lasts 5 days\n[Build] lasts 10 days\n[Build] starts at [Design]'s end\n@endgantt\n",
      newpage: "\nnewpage Next Page\n",
    };
    var snipSel = root.querySelector("#pml-snippet");
    snipSel.addEventListener("change", function () {
      var snip = SNIPPETS[snipSel.value];
      snipSel.value = "";
      if (!snip) return;
      var s = srcEl.selectionStart, end = srcEl.selectionEnd;
      srcEl.value = srcEl.value.substring(0, s) + snip + srcEl.value.substring(end);
      srcEl.selectionStart = srcEl.selectionEnd = s + snip.length;
      state.lastHash = "";
      persistLocal();
      doRender(app, root, { live: false });
    });
    root.querySelector("#pml-zoom-fit").addEventListener("click", function () {
      var pb = root.querySelector("#pml-preview-body");
      var el = pb && pb.querySelector(".pml-svg-wrap svg, .pml-svg-wrap img");
      if (!pb || !el) return;
      var natW = el.getBoundingClientRect().width / Math.max(0.01, state.zoom);
      if (natW > 10) {
        state.zoom = Math.max(0.25, Math.min(2.5, (pb.clientWidth - 36) / natW));
        applyZoom(root);
      }
    });
    // Click error banner to jump to offending line in editor
    root.querySelector("#pml-err-banner").addEventListener("click", function () {
      var ln = state.lastErrorLine;
      if (!ln || ln < 1) return;
      var lines = srcEl.value.split("\n");
      var pos = 0;
      for (var i = 0; i < Math.min(ln - 1, lines.length); i++) pos += lines[i].length + 1;
      srcEl.focus();
      srcEl.setSelectionRange(pos, pos + (lines[ln - 1] || "").length);
    });
    // Drag-and-drop .puml file onto editor
    srcEl.addEventListener("dragover", function (e) { e.preventDefault(); srcEl.classList.add("drag-over"); });
    srcEl.addEventListener("dragleave", function () { srcEl.classList.remove("drag-over"); });
    srcEl.addEventListener("drop", function (e) {
      e.preventDefault();
      srcEl.classList.remove("drag-over");
      var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (!f) return;
      var reader = new FileReader();
      reader.onload = function () {
        srcEl.value = String(reader.result || "");
        state.lastHash = "";
        doRender(app, root, { live: false });
      };
      reader.readAsText(f);
    });
    // Draggable split-pane resizer
    var resizer = root.querySelector("#pml-resizer");
    var editorPane = root.querySelector(".pml-editor");
    var splitEl = root.querySelector(".pml-split");
    if (resizer && editorPane && splitEl) {
      resizer.addEventListener("mousedown", function (e) {
        e.preventDefault();
        resizer.classList.add("dragging");
        function onMove(ev) {
          var rect = splitEl.getBoundingClientRect();
          var pct = Math.max(20, Math.min(75, ((ev.clientX - rect.left) / Math.max(1, rect.width)) * 100));
          editorPane.style.flex = "0 0 " + pct.toFixed(1) + "%";
        }
        function onUp() {
          resizer.classList.remove("dragging");
          window.removeEventListener("mousemove", onMove);
          window.removeEventListener("mouseup", onUp);
        }
        window.addEventListener("mousemove", onMove);
        window.addEventListener("mouseup", onUp);
      });
    }
    // Live check lint badge (debounced alongside render)
    var lintTimer = null;
    function scheduleLint() {
      if (lintTimer) clearTimeout(lintTimer);
      lintTimer = setTimeout(async function () {
        var badge = root.querySelector("#pml-lint-badge");
        if (!badge) return;
        try {
          var chk = await callOp("check", { source: srcEl.value, macro_args: state.macros ? "-DMKDOC_MACRO_FILE=$ENV" : "" });
          var nErr = (chk.errors || []).length;
          var nWarn = (chk.warnings || []).length;
          if (nErr > 0) {
            badge.hidden = false;
            badge.className = "pml-lint-badge err";
            badge.textContent = nErr + " err";
            badge.title = (chk.errors || []).map(function (x) { return "L" + x.line + ": " + x.message; }).join("\n");
          } else if (nWarn > 0) {
            badge.hidden = false;
            badge.className = "pml-lint-badge";
            badge.textContent = nWarn + " warn";
            badge.title = (chk.warnings || []).map(function (x) { return "L" + x.line + ": " + x.message; }).join("\n");
          } else {
            badge.hidden = true;
          }
        } catch (_) {}
      }, 600);
    }
    srcEl.addEventListener("input", scheduleLint);
    root.querySelector("#pml-format").addEventListener("change", function (e) {
      state.format = e.target.value;
      state.lastHash = "";
      doRender(app, root, { live: false });
    });
    root.querySelector("#pml-macros").addEventListener("change", function (e) {
      state.macros = e.target.checked;
      state.lastHash = "";
      doRender(app, root, { live: false });
    });
    srcEl.addEventListener("input", function () { persistLocal(); scheduleRender(app, root); });
    srcEl.addEventListener("keydown", function (e) {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        doRender(app, root, { live: false });
      } else if (e.key === "Tab" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        var s = srcEl.selectionStart, end = srcEl.selectionEnd;
        srcEl.value = srcEl.value.substring(0, s) + "  " + srcEl.value.substring(end);
        srcEl.selectionStart = srcEl.selectionEnd = s + 2;
        persistLocal();
      }
    });
    var prevBody = root.querySelector("#pml-preview-body");
    prevBody.addEventListener("wheel", function (e) {
      if (e.ctrlKey) {
        e.preventDefault();
        state.zoom = Math.max(0.25, Math.min(4, state.zoom + (e.deltaY < 0 ? 0.1 : -0.1)));
        applyZoom(root);
      }
    }, { passive: false });
    // Click-drag panning on preview body
    prevBody.addEventListener("mousedown", function (e) {
      if (e.button !== 0 || e.target.closest("a")) return;
      prevBody.classList.add("panning");
      var sx = e.clientX, sy = e.clientY, sl = prevBody.scrollLeft, st = prevBody.scrollTop;
      function onMove(ev) {
        prevBody.scrollLeft = sl - (ev.clientX - sx);
        prevBody.scrollTop = st - (ev.clientY - sy);
      }
      function onUp() {
        prevBody.classList.remove("panning");
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
      }
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    });

    if (leftEl) {
      renderExamples(leftEl, function (ex) {
        srcEl.value = ex.src;
        state.lastHash = "";
        if (ex.needsMacros) {
          state.macros = true;
          root.querySelector("#pml-macros").checked = true;
        }
        doRender(app, root, { live: false });
      });
    }
    var seeded = false;
    // 1) Check #src=<base64> URL hash first (#7)
    try {
      var hash = window.location.hash || "";
      if (hash.indexOf("#src=") === 0) {
        srcEl.value = decodeURIComponent(escape(atob(decodeURIComponent(hash.slice(5)))));
        seeded = true;
      }
    } catch (_) {}
    // 2) Restore from localStorage if available
    if (!seeded) {
      try {
        var saved = JSON.parse(localStorage.getItem("plantuml_python_state_v1") || "null");
        if (saved && saved.src) {
          srcEl.value = saved.src;
          if (saved.format === "svg" || saved.format === "png") {
            state.format = saved.format;
            root.querySelector("#pml-format").value = saved.format;
          }
          if (typeof saved.macros === "boolean") {
            state.macros = saved.macros;
            root.querySelector("#pml-macros").checked = saved.macros;
          }
          seeded = true;
        }
      } catch (_) {}
    }
    if (!seeded) {
      var first = (window.PLANTUML_EXAMPLES || [])[0];
      if (first) srcEl.value = first.src;
    }
    if (srcEl.value.trim()) {
      doRender(app, root, { live: true });
    }
    app.setStatus("Type PlantUML, or pick an example. Ctrl+Enter to render.");
  }
  wire();
}).catch(function (e) {
  document.getElementById("app-content-body").innerHTML =
    '<div style="padding:18px">AppUI failed to load: ' + esc(e) + "</div>";
});
