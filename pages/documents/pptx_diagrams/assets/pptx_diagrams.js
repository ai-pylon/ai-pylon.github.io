// PPTX Diagrams — AppUI page. Served at /apps/documents/pptx_diagrams/.
// Pick a deck (local path or vfs:// url), inspect or process it (a work_runner job), browse past runs:
// every diagram region with its status / reason / labels, the clean image, and the before/after slide previews.
var APP = "documents/pptx_diagrams";
var LS_KEY = "pptx_diagrams.source";

function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
  return {"&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;"}[c]; }); }

var log = (window.AppUILogger && AppUILogger.create) ? AppUILogger.create(APP) : console;

function op(name, body) {
  if (window.AppUIApi && AppUIApi.operation) return AppUIApi.operation(APP, name, body || {});
  return fetch("/v1/apps/" + APP + "/" + name, {method: "POST", headers: {"Content-Type": "application/json"},
    body: JSON.stringify(body || {})}).then(function (r) { return r.json(); });
}

var S = {root: null, app: null, runs: [], sel: null, busy: false, imgCache: {}, slideImgs: {}, slideImgsLoading: {}};
var reviewBars = [];

function mountReviews(name, r, host) {
  reviewBars.forEach(function (bar) { bar.destroy(); }); reviewBars = [];
  host.querySelectorAll('[data-review]').forEach(function (el) {
    var x = (r.diagrams || [])[Number(el.getAttribute('data-review'))];
    if (!x) return;
    var decision = (x.review || {}).decision || 'pending';
    var bar = AppUIToolbar.create({container: el, variant: 'inline', label: 'Diagram review',
      items: [{type: 'segmented', value: decision,
        options: [{value: 'pending', label: 'Unreviewed'}, {value: 'accepted', label: 'Accept'}, {value: 'rejected', label: 'Reject'}],
        onChange: function (value) {
          el.style.pointerEvents = 'none';
          op('review', {run: name, slide: x.slide, diagram_id: x.diagram_id, decision: value, confirm: true})
            .then(function (result) {
              if (!result || !result.ok) throw new Error((result && (result.error || result._error)) || 'Review failed');
              x.review = result.review;
              note('Review saved: slide ' + x.slide + ' · ' + x.diagram_id + ' · ' + value);
            }).catch(function (e) { note(String(e.message || e), true); renderRun(name, r); })
            .finally(function () { el.style.pointerEvents = ''; });
        }}]});
    reviewBars.push(bar);
  });
}

function $(sel) { return S.root.querySelector(sel); }

function note(text, err) {
  var n = $("#pd-note"); n.textContent = text || ""; n.className = "pd-note" + (err ? " err" : "");
  try { S.app && S.app.setStatus(text || ""); } catch (e) { /* optional */ }
}

function setBusy(b) {
  S.busy = b;
  ["#pd-inspect", "#pd-process", "#pd-browse", "#pd-browse-dir", "#pd-folder"].forEach(function (id) { $(id).disabled = b; });
}

function isFolderRef(v) { return !!v && !/\.pptx$/i.test(v.trim()); }

function source() {
  var v = $("#pd-src").value.trim();
  if (!v) { note("choose a .pptx (Browse…, a local path or a vfs:// url)", true); return null; }
  try { localStorage.setItem(LS_KEY, v); } catch (e) { /* optional */ }
  return /^vfs:\/\//.test(v) ? {url: v} : {from_path: v};
}

function options() {
  return {detector: $("#pd-detector").value, mode: $("#pd-mode").value, renderer: $("#pd-renderer").value,
          separate_annotations: $("#pd-sep").checked};
}

// ---------------------------------------------------------------- capabilities
function showStatus() {
  op("status", {}).then(function (r) {
    if (!r || !r.ok) return;
    var su = r.detectors.surya || {}, lo = r.renderers.libreoffice || {}, sd = r.renderers.sysdoc || {}, office = r.renderers.office || {};
    var suOk = (su.python_exists || su.in_process) && !!su.llama_server;
    S.suryaOk = suOk;
    $("#pd-caps").innerHTML =
      '<span><b>geometry</b> <span class="on">ready</span></span>' +
      '<span><b>surya</b> <span class="' + (suOk ? "on" : "off") + '">' + (suOk ? "ready" : "not configured") + '</span></span>' +
      '<span><b>renderer sysdoc</b> <span class="' + (sd.available ? "on" : "off") + '">' + (sd.available ? "ready" : "unavailable") + '</span></span>' +
      '<span><b>PowerPoint</b> <span class="' + (office.available ? "on" : "off") + '">' + (office.available ? "ready" : "daemon unavailable") + '</span></span>' +
      '<span><b>libreoffice</b> <span class="' + (lo.available ? "on" : "off") + '">' + (lo.available ? "ready" : "not installed") + '</span></span>';
    var opt = $("#pd-detector").querySelector('option[value="surya"]');
    if (opt) { opt.disabled = !suOk; opt.textContent = "surya (layout model" + (suOk ? ", slow on CPU)" : " - not configured)"); }
  });
}

// ---------------------------------------------------------------- browse
function browse() {
  var go = function () {
    var cur = $("#pd-src").value.replace(/\\/g, "/");
    AppUIFileDialog.open({title: "Choose a PowerPoint deck", filter: [".pptx"],
      startPath: /^vfs:\/\//.test(cur) ? "" : cur.replace(/\/[^/]*$/, ""),
      onSelect: function (p) { $("#pd-src").value = p; inspect(); }});
  };
  if (window.AppUIFileDialog) go(); else AppUIAssets.load("fileDialog").then(go);
}

function browseFolder() {
  var go = function () {
    var cur = $("#pd-src").value.replace(/\\/g, "/");
    AppUIFileDialog.open({title: "Choose a folder of PowerPoint decks", allowFolders: true, filter: [".pptx"],
      startPath: /^vfs:\/\//.test(cur) || !cur ? "" : cur.replace(/\/[^/]*$/, ""),
      onSelect: function (p) { $("#pd-src").value = p; processFolder(); }});
  };
  if (window.AppUIFileDialog) go(); else AppUIAssets.load("fileDialog").then(go);
}

// ---------------------------------------------------------------- bulk: a folder of decks
function folderArgs(extra) {
  var src = source(); if (!src) return null;
  return Object.assign({}, src, options(), {recursive: ($("#pd-recursive") || {}).checked !== false}, extra || {});
}

function processFolder() {                       // 1) list what would be processed
  var args = folderArgs(); if (!args) return;
  setBusy(true); note("listing decks…");
  op("process_folder", args).then(function (r) {
    setBusy(false);
    if (!r || !r.ok) return note((r && (r.error || r._error)) || "could not list the folder", true);
    note(r.count + " deck(s) found" + (r.truncated ? " (list capped)" : ""));
    S.sel = null; markSelected();
    renderFolderPlan(r);
  }).catch(function (e) { setBusy(false); note(String(e.message || e), true); });
}

function renderFolderPlan(r) {
  var d = $("#pd-detail");
  var html = '<div class="pd-kv">' + chip("folder plan (nothing written)") + chip(r.count + " deck(s)", r.count ? "good" : "warn") +
    '<label class="pd-note"><input type="checkbox" id="pd-recursive"' + (($("#pd-recursive") || {checked: true}).checked !== false ? " checked" : "") +
    '> include subfolders</label>' +
    '<label class="pd-note"><input type="checkbox" id="pd-force"> rebuild unchanged decks</label>' +
    '<button class="pd-btn primary" id="pd-folder-go"' + (r.count ? "" : " disabled") + '>Process ' + esc(r.count) + ' deck(s)</button></div>';
  html += '<div class="pd-note" style="margin-top:6px">Each deck\'s outputs go into its own &lt;name&gt;_diagrams folder next to it. ' +
    'Decks whose content and settings did not change are skipped. A failing deck never stops the batch.</div>';
  html += r.count ? '<table class="pd-table" style="margin-top:10px"><tr><th>Deck</th><th>Size</th></tr>' + r.decks.map(function (x) {
    return "<tr><td>" + esc(x.rel) + "</td><td>" + esc(x.size != null ? Math.round(x.size / 1024) + " KB" : "") + "</td></tr>";
  }).join("") + "</table>" : '<div class="empty">No .pptx decks here.</div>';
  d.innerHTML = html;
  var go = d.querySelector("#pd-folder-go");
  if (go) go.addEventListener("click", function () { runFolder(); });
  var rec = d.querySelector("#pd-recursive");
  if (rec) rec.addEventListener("change", processFolder);
}

function runFolder() {                           // 2) the batch, as one background job
  var args = folderArgs({confirm: true, background: false, force: !!($("#pd-force") || {}).checked,
                         concurrency: S.concurrency || 1});
  if (!args) return;
  var t0 = Date.now(), o = options();
  setBusy(true); note("processing folder… 0 s");
  var run = (window.AppUIApi && AppUIApi.runJob)
    ? AppUIApi.runJob(APP, "process_folder", args, {timeout: 6 * 3600, isolate: true,
        label: "pptx_diagrams folder " + (args.url || args.from_path),
        onProgress: function (p) {
          note("processing folder… " + (p && p.fraction != null ? Math.round(100 * p.fraction) + "% · " : "") +
               (p && p.detail ? p.detail + " · " : "") + Math.round((Date.now() - t0) / 1000) + " s");
        }})
    : op("process_folder", args);
  run.then(function (r) {
    setBusy(false);
    if (!r) return note("process failed", true);
    note(r.processed + " processed, " + r.unchanged + " unchanged, " + r.failed + " failed · " + r.transformed +
         " diagram(s) transformed, " + r.review_required + " for review · " + secs(r.elapsed_s), !!r.failed);
    renderFolderResult(r);
    loadRuns();
  }).catch(function (e) { setBusy(false); note(String(e.message || e), true); });
}

function renderFolderResult(r) {
  var d = $("#pd-detail");
  var html = '<div class="pd-kv">' + chip(r.count + " deck(s)") + chip(r.processed + " processed", "good") +
    chip(r.unchanged + " unchanged") + (r.failed ? chip(r.failed + " failed", "warn") : "") +
    chip(r.transformed + " diagrams transformed") + (r.review_required ? chip(r.review_required + " for review", "warn") : "") +
    chip(secs(r.elapsed_s)) + "</div>";
  html += '<table class="pd-table" style="margin-top:10px"><tr><th>Deck</th><th>Result</th><th>Transformed</th><th>Review</th><th>Time</th><th></th></tr>' +
    (r.results || []).map(function (x) {
      var st = !x.ok ? "failed: " + (x.error || "") : (x.skipped ? "unchanged (reused)" : "done");
      return "<tr><td>" + esc(x.deck) + '</td><td class="' + (x.ok ? "" : "err") + '">' + esc(st) + "</td><td>" + esc(x.transformed == null ? "" : x.transformed) +
        "</td><td>" + esc(x.review_required == null ? "" : x.review_required) + "</td><td>" + esc(secs(x.elapsed_s)) + "</td><td>" +
        (x.run ? '<a data-run="' + esc(x.run) + '">open run</a>' : "") + "</td></tr>";
    }).join("") + "</table>";
  var dup = r.duplicate_diagrams || [];
  if (dup.length) {
    html += '<div class="pd-h">Same diagram in several decks (' + dup.length + ')</div><table class="pd-table"><tr><th>Copies</th><th>Decks</th></tr>' +
      dup.map(function (x) { return "<tr><td>" + esc(x.count) + "</td><td>" + x.decks.map(esc).join(", ") + "</td></tr>"; }).join("") + "</table>";
  }
  d.innerHTML = html;
  d.querySelectorAll("a[data-run]").forEach(function (a) {
    a.addEventListener("click", function () { openRun(a.getAttribute("data-run")); });
  });
}

// ---------------------------------------------------------------- inspect / process
function inspect() {
  var src = source(); if (!src) return;
  if (isFolderRef($("#pd-src").value)) return processFolder();
  var o = options();
  if (o.detector === "surya") { note("inspect uses the geometry detector (Surya needs a full run)"); o.detector = "geometry"; }
  setBusy(true); note("finding diagram regions…");
  op("inspect", Object.assign({}, src, o, {scan_images: true})).then(function (r) {
    setBusy(false);
    if (!r.ok) return note(r.error || r._error || "inspect failed", true);
    note(r.planned + " of " + r.regions + " region(s) would be transformed on " + r.slides + " slide(s)");
    S.sel = null; markSelected();
    renderPlan(r);
  }).catch(function (e) { setBusy(false); note(String(e.message || e), true); });
}

function process() {
  var src = source(); if (!src) return;
  if (isFolderRef($("#pd-src").value)) return processFolder();
  var o = options();
  var args = Object.assign({}, src, o, {confirm: true, background: false});
  var t0 = Date.now();
  setBusy(true); note("processing… 0 s");
  var run = (window.AppUIApi && AppUIApi.runJob)
    ? AppUIApi.runJob(APP, "process", args, {timeout: o.detector === "surya" ? 6 * 3600 : 3600, isolate: true,
        label: "pptx_diagrams " + (src.url || src.from_path),
        onProgress: function (p) {
          var secs = Math.round((Date.now() - t0) / 1000);
          note("processing" + (o.detector === "surya" ? " with Surya" : "") + "… " +
               (p && p.fraction != null ? Math.round(100 * p.fraction) + "% · " : "") + secs + " s");
        }})
    : op("process", args);
  run.then(function (r) {
    setBusy(false);
    if (!r || !r.ok) return note((r && (r.error || r._error)) || "process failed", true);
    var ws = r.workspace && r.workspace.ok ? " · written to " + r.workspace.folder : "";
    note((r.skipped === true ? 'Unchanged deck: reused outputs. ' : '') + r.transformed + " diagram(s) transformed, " + r.review_required + " for review" + ws);
    loadRuns(r.run);
  }).catch(function (e) { setBusy(false); note(String(e.message || e), true); });
}

// ---------------------------------------------------------------- runs
function loadRuns(select) {
  return op("runs", {limit: 200}).then(function (r) {
    S.runs = (r && r.ok && r.runs) || [];
    var host = S.filesHost;
    if (!S.runs.length) { host.innerHTML = '<div class="empty">No runs yet.<br>Pick a deck and press Process.</div>'; return; }
    renderFiles();
    if (select) openRun(select); else markSelected();
  });
}

function runHtml(x) {
  var when = x.finished ? new Date(x.finished * 1000).toLocaleString() : "";
  return '<div class="pd-run" data-run="' + esc(x.run) + '"><div class="m">' + esc(x.detector) + (x.detections_from ? " (saved)" : "") + " · " + esc(x.mode) + " · " +
    esc(x.transformed) + " transformed · " + esc(x.review) + " review</div>" +
    (x.timings || x.elapsed_s != null ? '<div class="m">' + esc(timingText(x.timings, x.elapsed_s)) + "</div>" : "") +
    '<div class="m">' + esc(when) + "</div></div>";
}

function renderFiles() {                       // the file list: one row per deck, its runs under the open one
  var host = S.filesHost;
  var decks = {}, order = [];
  S.runs.forEach(function (x) {
    var k = x.input || "?";
    if (!decks[k]) { decks[k] = []; order.push(k); }
    decks[k].push(x);
  });
  var cur = S.runs.filter(function (x) { return x.run === S.sel; })[0];
  if (cur) S.openDeck = cur.input;
  if (!host) return;
  host.innerHTML = (order.length ? "" : '<div class="empty">No runs yet.<br>Pick a deck and press Process.</div>') + order.map(function (k) {
    var rs = decks[k], open = S.openDeck === k, tr = rs[0].transformed || 0;
    return '<div class="pd-deck' + (open ? " open" : "") + '" data-deck="' + esc(k) + '"><div class="t" title="' + esc(rs[0].source || k) + '">' +
      (open ? "▾ " : "▸ ") + esc(k) + '</div><div class="m">' + rs.length + " run" + (rs.length > 1 ? "s" : "") + " · " + esc(tr) + " diagram(s) in the latest</div></div>" +
      (open ? rs.map(runHtml).join("") : "");
  }).join("");
  host.querySelectorAll(".pd-deck").forEach(function (n) {
    n.addEventListener("click", function () {
      var k = n.getAttribute("data-deck");
      S.openDeck = S.openDeck === k && S.sel && (S.runs.filter(function (x) { return x.run === S.sel; })[0] || {}).input === k ? null : k;
      if (S.openDeck === k && !(S.runs.filter(function (x) { return x.run === S.sel && x.input === k; })[0])) openRun(decks[k][0].run);
      else renderFiles();
    });
  });
  host.querySelectorAll(".pd-run").forEach(function (n) {
    n.addEventListener("click", function (e) { e.stopPropagation(); openRun(n.getAttribute("data-run")); });
  });
  markSelected();
}

// ---------------------------------------------------------------- slides of the open run (processed ones highlighted)
function renderSlides(name, r, current) {
  S.slideView = {name: name, r: r};
  var host = S.slidesHost;
  var m = r.manifest || {}, n = m.slide_count || 0;
  var per = {};
  (r.diagrams || []).forEach(function (x) {
    var s = per[x.slide] = per[x.slide] || {done: 0, other: 0};
    if (x.status === "transformed") s.done++; else s.other++;
  });
  var nDone = Object.keys(per).filter(function (k) { return per[k].done; }).length;
  var only = !!S.slidesOnlyProcessed;
  if (!host) return;
  var html = '<div class="pd-slides-bar"><span class="pd-note">' + n + " slides · " + nDone + ' processed</span>' +
    '<label class="pd-note"><input type="checkbox" id="pd-only-proc"' + (only ? " checked" : "") + '> processed only</label></div><div class="pd-thumbs">';
  for (var i = 1; i <= n; i++) {
    var s = per[i] || {done: 0, other: 0};
    if (only && !s.done && !s.other) continue;
    var cls = "pd-th" + (s.done ? " proc" : "") + (!s.done && s.other ? " rev" : "") + (i === current ? " cur" : "");
    var p = {original: ((r.previews || {})[String(i)] || {}).original || (S.slideImgs[name] || {})[i]};
    html += '<div class="' + cls + '" data-slide="' + i + '" title="slide ' + i + (s.done ? " · " + s.done + " diagram(s) transformed" : "") +
      (s.other ? " · " + s.other + " region(s) not transformed" : "") + '">' +
      (p.original ? '<img data-th="' + esc(p.original) + '" alt="slide ' + i + '">' : '<div class="ph"></div>') +
      '<span class="no">' + i + "</span>" + (s.done ? '<span class="bd">' + s.done + "</span>" : (s.other ? '<span class="bd rv">!</span>' : "")) + "</div>";
  }
  host.innerHTML = html + "</div>";
  S.curSlide = current;
  host.querySelector("#pd-only-proc").addEventListener("change", function (e) { S.slidesOnlyProcessed = e.target.checked; renderSlides(name, r, current); });
  host.querySelectorAll(".pd-th").forEach(function (el) {
    el.addEventListener("click", function () { openSlideMap(name, r, Number(el.getAttribute("data-slide"))); });
  });
  // thumbnails load as they scroll into view; a run without previews has them rendered on demand, a batch at a time
  var ths = host.querySelectorAll(".pd-th"), queue = [], timer = null;
  S.slideImgs[name] = S.slideImgs[name] || {};
  var fill = function (el, path) {
    var im = el.querySelector("img"), ph = el.querySelector(".ph");
    if (!im) { im = document.createElement("img"); im.alt = "slide " + el.getAttribute("data-slide"); if (ph) ph.replaceWith(im); else el.prepend(im); }
    if (!im.src) image(name, path, im);
  };
  var flush = function () {
    timer = null;
    var batch = queue.splice(0, 8);
    if (!batch.length) return;
    op("slide_images", {run: name, pages: batch}).then(function (x) {
      var imgs = (x && x.ok && x.images) || {};
      batch.forEach(function (n) {
        var el = host.querySelector('.pd-th[data-slide="' + n + '"]');
        if (imgs[n]) { S.slideImgs[name][n] = imgs[n]; if (el) { el.classList.remove("wait"); fill(el, imgs[n]); } }
        else if (el) el.classList.remove("wait");
      });
    }).catch(function () { /* thumbnails are optional */ });
    if (queue.length) timer = setTimeout(flush, 50);
  };
  var want = function (el) {
    var n = Number(el.getAttribute("data-slide")), known = (r.previews && (r.previews[String(n)] || {}).original) || S.slideImgs[name][n];
    if (known) return fill(el, known);
    if (el.classList.contains("wait")) return;
    el.classList.add("wait"); queue.push(n);
    if (!timer) timer = setTimeout(flush, 120);
  };
  if (window.IntersectionObserver) {
    var io = new IntersectionObserver(function (ents) {
      ents.forEach(function (en) { if (en.isIntersecting) { want(en.target); io.unobserve(en.target); } });
    }, {rootMargin: "120px"});
    ths.forEach(function (el) { io.observe(el); });
  } else ths.forEach(want);
  var cur = host.querySelector(".pd-th.cur");
  if (cur && cur.scrollIntoView) cur.scrollIntoView({block: "nearest"});
}

function markSelected() {
  S.root.querySelectorAll(".pd-run").forEach(function (n) {
    n.classList.toggle("sel", n.getAttribute("data-run") === S.sel);
  });
}

function fileUrl(run, path) {                // a run file served as a real file (ETag + browser cache)
  return "/apps/" + APP + "/files/" + encodeURIComponent(run) + "/" +
    String(path).replace(/\\/g, "/").split("/").map(encodeURIComponent).join("/");
}

function image(run, path, img) {
  var key = run + "|" + path;
  if (S.imgCache[key]) { img.src = S.imgCache[key]; return; }
  img.onerror = function () {                 // an older host without the files mount: the base64 op
    img.onerror = null;
    op("run_file", {run: run, path: path}).then(function (r) {
      if (r && r.ok) { S.imgCache[key] = "data:" + r.mime + ";base64," + r.content_b64; img.src = S.imgCache[key]; }
      else img.alt = "image unavailable";
    });
  };
  img.onload = function () { S.imgCache[key] = img.src; };
  img.src = fileUrl(run, path);
}

function secs(v) {
  if (v == null) return "?";
  return v >= 90 ? Math.floor(v / 60) + "m " + Math.round(v % 60) + "s" : (v >= 10 ? Math.round(v) : v.toFixed(1)) + " s";
}

function timingText(t, elapsed) {      // "detect 0.4 s · total 52 s" (saved detections: no detector ran)
  if (!t) return elapsed != null ? "total " + secs(elapsed) : "";
  var det = t.detections === "saved" ? "detect: saved" : "detect " + secs(t.detect_s);
  return det + " · total " + secs(elapsed != null ? elapsed : t.total_s);
}

function chip(text, cls) { return '<span class="pd-chip ' + (cls || "") + '">' + esc(text) + "</span>"; }

function openRun(name) {
  S.sel = name; renderFiles();
  var d = $("#pd-detail"); d.innerHTML = '<div class="empty">Loading…</div>';
  op("run", {run: name}).then(function (r) {
    if (!r || !r.ok) { d.innerHTML = '<div class="empty">' + esc((r && (r.error || r._error)) || "failed") + "</div>"; return; }
    renderRun(name, r);
  });
}

function renderRun(name, r) {
  var m = r.manifest || {}, c = m.counts || {}, v = r.validation || {}, info = r.info || {};
  var review = v.needs_visual_review || [];
  var html = '<div class="pd-kv">' + chip(m.input_file) + chip("detector: " + m.detector + (info.detections_from ? " (saved detections)" : "")) + chip("mode: " + m.mode) +
    chip("renderer: " + (m.renderer || "?")) + chip(c.transformed + " transformed", "good") +
    (c.review_required_or_failed ? chip(c.review_required_or_failed + " for review", "warn") : "") +
    chip(c.skipped + " skipped") +
    (m.timings ? chip(timingText(m.timings, info.elapsed_s)) : "") +
    (review.length ? chip("visual check: slides " + review.join(", "), "warn") : chip("visual check: " + (v.visual_validation || "-"))) +
    "</div>";
  if (info.source) html += '<div class="pd-note" style="margin-top:6px">source: ' + esc(info.source) + "</div>";
  if (info.detections_from) html += '<div class="pd-note">regions from saved detections: ' + esc(info.detections_from) + "</div>";
  if (m.timings) {
    var t = m.timings;
    html += '<div class="pd-note">time: load ' + secs(t.load_s) + " · detect " +
      (t.detections === "saved" ? "(saved, no detector run)" : secs(t.detect_s)) + " · transform " + secs(t.transform_s) +
      " · visual check " + secs(t.validate_s) + (info.elapsed_s != null ? " · whole run " + secs(info.elapsed_s) : "") + "</div>";
  }
  if ((m.warnings || []).length) html += '<div class="pd-note" style="margin-top:4px">' + m.warnings.map(esc).join("<br>") + "</div>";
  var others = S.runs.filter(function (x) { return x.input === m.input_file && x.run !== name; });
  if (others.length) {
    html += '<div class="pd-kv" style="margin-top:8px"><span class="pd-note">Compare with:</span>' + others.map(function (x) {
      return '<button class="pd-btn" data-vs="' + esc(x.run) + '">' + esc(x.detector) + (x.detections_from ? " (saved)" : "") +
        " · " + esc(x.transformed) + " transformed</button>";
    }).join("") + "</div>";
  }

  html += '<div class="pd-kv" style="margin-top:8px"><button class="pd-btn primary" data-map="1" title="The original slide with the shapes each detector grouped into a diagram">Slide map: geometry vs Surya</button></div>';
  var done = (r.diagrams || []).filter(function (x) { return x.status === "transformed"; });
  // doubtful regions first (low detector confidence, AI verdict suspect / bad), then by slide
  var rank = function (x) {
    var v = (x.ai || {}).verdict, c = x.confidence == null ? 1 : x.confidence;
    return (v === "bad" ? -2 : v === "suspect" ? -1 : 0) + (x.flags || []).length * -0.5 + c;
  };
  done = done.slice().sort(function (a, b) { return rank(a) - rank(b) || a.slide - b.slide; });
  var undecided = function (x) { return !x.review || x.review.decision === "pending"; };
  var nPending = done.filter(undecided).length;
  var nClean = done.filter(function (x) { return undecided(x) && !(x.flags || []).length; }).length;
  var nAiOk = done.filter(function (x) { return undecided(x) && (x.ai || {}).verdict === "ok"; }).length;
  html += '<div class="pd-h">Transformed diagrams (' + done.length + ")</div>";
  if (done.length) {
    html += '<div class="pd-kv" id="pd-bulk"><span class="pd-note">Review all at once:</span>' +
      '<button class="pd-btn" data-bulk="accepted:unflagged"' + (nClean ? "" : " disabled") + '>Accept ' + nClean + ' without doubts</button>' +
      '<button class="pd-btn" data-bulk="accepted:ai_ok"' + (nAiOk ? "" : " disabled") + '>Accept ' + nAiOk + ' AI-approved</button>' +
      '<button class="pd-btn" data-bulk="accepted:pending"' + (nPending ? "" : " disabled") + '>Accept all ' + nPending + ' pending</button>' +
      '<button class="pd-btn" data-bulk="rejected:pending"' + (nPending ? "" : " disabled") + '>Reject all pending</button>' +
      '<button class="pd-btn" data-bulk="pending:all">Reset all</button>' +
      '<button class="pd-btn primary" id="pd-aicheck" title="A multimodal model looks at every diagram image: one complete diagram, or blank / cut off / merged?">AI check images</button></div>';
  }
  html += done.length ? '<div class="pd-cards">' + done.map(function (x, i) {
    return '<div class="pd-card"><div class="hd"><span>Slide ' + esc(x.slide) + " · " + esc(x.diagram_id) + "</span>" +
      '<span><a data-map="' + esc(x.slide) + '">slide map</a> · <a data-compare="' + esc(x.slide) + '">before / after</a> · ' +
      '<a data-puml="' + esc(x.slide) + "|" + esc(x.diagram_id) + '" title="Transcribe this diagram to PlantUML (vision model + PlantUML check)">' +
      (x.plantuml ? "PlantUML again" : "to PlantUML") + "</a></span></div>" +
      (x.image ? '<img data-img="' + esc(String(x.image).replace(/\\/g, "/")) + '" alt="diagram">' : "") +
      (x.alt_text || (x.ai || {}).alt_text ? '<div class="alt">' + esc(x.alt_text || x.ai.alt_text) + "</div>" : "") +
      ((x.flags || []).length || x.confidence != null && x.confidence < 0.6 ?
        '<div class="ann">' + chip("confidence " + (x.confidence == null ? "?" : x.confidence), "warn") +
        (x.flags || []).map(function (f) { return chip(f.replace(/_/g, " "), "warn"); }).join("") + "</div>" : "") +
      (x.ai ? '<div class="ann">' + chip("AI: " + x.ai.verdict + (x.ai.category ? " · " + x.ai.category : "") + (x.ai.backend ? " · by " + x.ai.backend : ""), x.ai.verdict === "ok" ? "good" : "warn") +
        (x.ai.issue ? " " + esc(x.ai.issue) : "") + "</div>" : "") +
      ((x.annotations || []).length ? '<div class="ann">callouts kept as text: ' + x.annotations.map(esc).join(" · ") + "</div>" : "") +
      (x.plantuml && x.plantuml.file ? '<details class="ann" data-pumlfile="' + esc(x.plantuml.file) + '"><summary>PlantUML' +
        (x.plantuml.backend ? " · by " + esc(x.plantuml.backend) : "") + (x.plantuml.retried ? " · retried" : "") +
        (x.plantuml.defect ? " · " + esc(x.plantuml.defect) : "") + '</summary><pre class="pd-puml"></pre></details>' : "") +
      '<div class="ann">' + esc((x.shapes || []).length) + ' shapes</div><div data-review="' +
      (r.diagrams || []).indexOf(x) + '"></div></div>';
  }).join("") + "</div>" : '<div class="empty">No diagram was transformed.</div>';

  var rest = (r.diagrams || []).filter(function (x) { return x.status !== "transformed"; });
  if (rest.length) {
    html += '<div class="pd-h">Not transformed (' + rest.length + ')</div><table class="pd-table"><tr><th>Slide</th>' +
      "<th>Region</th><th>Status</th><th>Reason</th><th>Shapes</th><th>Review</th></tr>" + rest.map(function (x) {
        return "<tr><td>" + esc(x.slide) + "</td><td>" + esc(x.diagram_id) + "</td><td>" + esc(x.status) + "</td><td>" +
          esc(x.reason || "") + "</td><td>" + esc((x.shapes || []).length) + '</td><td><div data-review="' +
          (r.diagrams || []).indexOf(x) + '"></div></td></tr>';
      }).join("") + "</table>";
  }
  html += '<div id="pd-compare"></div>';
  var d = $("#pd-detail"); d.innerHTML = html;
  renderSlides(name, r, null);
  mountReviews(name, r, d);
  d.querySelectorAll("button[data-bulk]").forEach(function (b) {
    b.addEventListener("click", function () {
      var parts = b.getAttribute("data-bulk").split(":");
      bulkReview(name, parts[0], parts[1]);
    });
  });
  var ai = d.querySelector("#pd-aicheck");
  if (ai) ai.addEventListener("click", function () { aiCheck(name); });
  d.querySelectorAll("img[data-img]").forEach(function (img) {
    image(name, img.getAttribute("data-img"), img);
    img.addEventListener("click", function () { if (img.src) window.open(img.src, "_blank"); });
  });
  d.querySelectorAll("[data-map]").forEach(function (a) {
    a.addEventListener("click", function () {
      var s = Number(a.getAttribute("data-map"));
      openSlideMap(name, r, s > 1 || a.tagName === "A" ? s : (done[0] ? done[0].slide : 1));
    });
  });
  d.querySelectorAll("a[data-compare]").forEach(function (a) {
    a.addEventListener("click", function () { showCompare(name, r, a.getAttribute("data-compare")); });
  });
  d.querySelectorAll("a[data-puml]").forEach(function (a) {
    a.addEventListener("click", function () {
      var parts = a.getAttribute("data-puml").split("|");
      describeDiagram(name, Number(parts[0]), parts.slice(1).join("|"));
    });
  });
  d.querySelectorAll("details[data-pumlfile]").forEach(function (det) {
    det.addEventListener("toggle", function () {
      var pre = det.querySelector("pre");
      if (!det.open || pre.textContent) return;
      fetch(fileUrl(name, det.getAttribute("data-pumlfile"))).then(function (x) { return x.ok ? x.text() : Promise.reject(new Error("HTTP " + x.status)); })
        .then(function (t) { pre.textContent = t; }).catch(function (e) { pre.textContent = String(e.message || e); });
    });
  });
  d.querySelectorAll("button[data-vs]").forEach(function (b) {
    b.addEventListener("click", function () { compareRuns(name, r, b.getAttribute("data-vs")); });
  });
  if (done.length) showCompare(name, r, String(done[0].slide));
}

function bulkReview(name, decision, scope) {
  var args = {run: name, decision: decision, scope: scope};
  op("review_many", args).then(function (p) {            // dry run first: tell the user how many it touches
    if (!p || !p.ok) throw new Error((p && (p.error || p._error)) || "failed");
    if (!p.would_set) { note("nothing to change"); return null; }
    if (decision !== "pending" && p.would_set > 10 &&
        !window.confirm(decision + " " + p.would_set + " diagram(s)?")) return null;
    return op("review_many", Object.assign({confirm: true}, args));
  }).then(function (r) {
    if (!r) return;
    if (!r.ok) throw new Error(r.error || r._error || "failed");
    note(r.updated + " diagram(s) " + decision);
    openRun(name);
  }).catch(function (e) { note(String(e.message || e), true); });
}

function aiCheck(name) {
  var t0 = Date.now();
  setBusy(true); note("AI is looking at the diagram images…");
  var tick = setInterval(function () { note("AI is looking at the diagram images… " + Math.round((Date.now() - t0) / 1000) + " s"); }, 2000);
  // a background job: a big run is many model calls, and the page may be closed meanwhile
  var run = (window.AppUIApi && AppUIApi.runJob)
    ? AppUIApi.runJob(APP, "ai_check", {run: name, confirm: true}, {timeout: 3600, label: "pptx_diagrams AI check " + name})
    : op("ai_check", {run: name, confirm: true});
  run.then(function (r) {
    clearInterval(tick); setBusy(false);
    if (!r || !r.ok) return note((r && (r.error || r._error)) || "AI check failed", true);
    var v = r.verdicts || {};
    note("AI check" + ((r.backends || []).length ? " (" + r.backends.join(", ") + ")" : "") + ": " +
         (v.ok || 0) + " ok, " + (v.suspect || 0) + " suspect, " + (v.bad || 0) + " bad" +
         (v.unknown ? ", " + v.unknown + " unknown (vision model unavailable?)" : "") +
         " · " + (r.model_calls || 0) + " model call(s)" + (r.reused ? ", " + r.reused + " unchanged image(s) reused" : "") +
         (r.skipped_over_limit ? " · " + r.skipped_over_limit + " not checked (limit)" : ""), !!(v.bad || v.unknown));
    openRun(name);
  }).catch(function (e) { clearInterval(tick); setBusy(false); note(String(e.message || e), true); });
}

function describeDiagram(name, slide, did) {
  var t0 = Date.now();
  setBusy(true); note("transcribing slide " + slide + " · " + did + " to PlantUML…");
  var args = {run: name, slide: slide, diagram_id: did, confirm: true};
  var run = (window.AppUIApi && AppUIApi.runJob)
    ? AppUIApi.runJob(APP, "describe", args, {timeout: 900, label: "pptx_diagrams PlantUML " + did,
        onProgress: function () { note("transcribing to PlantUML… " + Math.round((Date.now() - t0) / 1000) + " s"); }})
    : op("describe", args);
  run.then(function (r) {
    setBusy(false);
    var x = ((r && r.results) || [])[0] || {};
    if (!r || !r.ok) return note(x.error || (r && (r.error || r._error)) || "PlantUML transcription failed", true);
    note("PlantUML for slide " + slide + " · " + did + (x.backend ? " by " + x.backend : "") + (x.retried ? " (retried: " + x.retry_reason + ")" : "") +
         (x.defect ? " · still: " + x.defect : ""), !!x.defect);
    openRun(name);
  }).catch(function (e) { setBusy(false); note(String(e.message || e), true); });
}

// ---------------------------------------------------------------- slide map: original slide + how each detector grouped it
var DET_COLOR = {geometry: "#2b7de9", surya: "#e8830c"};
var MAP = {show: {geometry: true, surya: true, shapes: true, members: true}, sel: null};

function polyPoints(poly) { return poly.map(function (p) { return p[0] + "," + p[1]; }).join(" "); }

function shapeSvg(s, attrs) {                 // a rotated shape is its polygon; otherwise its box
  if (s.polygon_emu) return '<polygon points="' + polyPoints(s.polygon_emu) + '" ' + attrs + "/>";
  var b = s.bbox_emu; if (!b) return "";
  return '<rect x="' + b[0] + '" y="' + b[1] + '" width="' + (b[2] - b[0]) + '" height="' + (b[3] - b[1]) + '" ' + attrs + "/>";
}

function openSlideMap(name, r, slide) {
  var d = $("#pd-detail");
  d.innerHTML = '<div class="empty">Loading slide ' + esc(slide) + "…</div>";
  MAP.sel = null;
  op("slide_map", {run: name, slide: slide}).then(function (m) {
    if (!m || !m.ok) { d.innerHTML = '<div class="empty">' + esc((m && (m.error || m._error)) || "failed") +
      '</div><button class="pd-btn" id="pd-back">← back</button>'; $("#pd-back").addEventListener("click", function () { renderRun(name, r); }); return; }
    renderSlideMap(name, r, m);
  }).catch(function (e) { d.innerHTML = '<div class="empty">' + esc(String(e.message || e)) + "</div>"; });
}

function renderSlideMap(name, r, m) {
  var d = $("#pd-detail"), W = m.size_emu[0], H = m.size_emu[1];
  renderSlides(name, r, m.slide);
  var byZ = {}; m.shapes.forEach(function (s) { byZ[s.z] = s; });
  var dets = m.detectors || {};
  var names = ["geometry", "surya"];
  var opts = ""; for (var i = 1; i <= m.slides; i++) opts += '<option value="' + i + '"' + (i === m.slide ? " selected" : "") + ">slide " + i + "</option>";
  var html = '<div class="pd-kv"><button class="pd-btn" id="pd-back">← run</button>' +
    '<button class="pd-btn" id="pd-prev"' + (m.slide <= 1 ? " disabled" : "") + '>◀</button>' +
    '<select id="pd-slide" class="pd-btn">' + opts + '</select>' +
    '<button class="pd-btn" id="pd-next"' + (m.slide >= m.slides ? " disabled" : "") + '>▶</button>' +
    names.map(function (n) {
      var dd = dets[n] || {}, c = (dd.regions || []).length;
      return '<label class="pd-legend"><input type="checkbox" data-show="' + n + '"' + (MAP.show[n] ? " checked" : "") + (dd.available ? "" : " disabled") + '>' +
        '<i style="border-color:' + DET_COLOR[n] + ";" + (n === "surya" ? "border-style:dashed" : "") + '"></i>' + n + " (" + (dd.available ? c : "no run") + ")</label>";
    }).join("") +
    '<label class="pd-legend"><input type="checkbox" data-show="members"' + (MAP.show.members ? " checked" : "") + '> grouped shapes</label>' +
    '<label class="pd-legend"><input type="checkbox" data-show="shapes"' + (MAP.show.shapes ? " checked" : "") + '> all shapes</label></div>';
  var suBtn = '<button class="pd-btn" id="pd-surya-slide"' + (S.suryaOk ? "" : ' disabled title="Surya is not configured on this host"') +
    '>Run Surya on this slide</button>';
  if (!(dets.surya || {}).available || dets.surya.covered === false)
    html += '<div class="pd-kv" style="margin-top:6px"><span class="pd-note">No Surya result for this slide yet' +
      ((dets.surya || {}).available ? " (Surya run " + esc(dets.surya.run) + " did not look at it)" : "") + ".</span>" + suBtn +
      '<span class="pd-note">(a background job: minutes per slide on CPU; or process the deck with detector “surya”)</span></div>';
  else
    html += '<div class="pd-kv" style="margin-top:6px"><span class="pd-note">Surya regions from run ' + esc(dets.surya.run) + ".</span>" + suBtn + "</div>";
  html += '<div class="pd-map"><div class="pd-stage" id="pd-stage" style="aspect-ratio:' + W + " / " + H + '"><img alt="slide ' + esc(m.slide) + '"><svg id="pd-svg" viewBox="0 0 ' + W + " " + H +
    '" preserveAspectRatio="none"></svg></div><div class="pd-side" id="pd-side"></div></div>';
  d.innerHTML = html;
  if (m.image) image(name, m.image, d.querySelector("#pd-stage img"));
  else d.querySelector("#pd-stage").insertAdjacentHTML("afterbegin", '<div class="empty" style="position:absolute;inset:0">' + esc(m.image_missing || "no slide image") + "</div>");

  function draw() {
    var svg = "";
    if (MAP.show.shapes) m.shapes.forEach(function (s) {
      svg += shapeSvg(s, 'class="pd-shp" vector-effect="non-scaling-stroke"');
    });
    names.forEach(function (n) {
      if (!MAP.show[n] || !(dets[n] || {}).available) return;
      var col = DET_COLOR[n];
      (dets[n].regions || []).forEach(function (rg) {
        var on = MAP.sel && MAP.sel.det === n && MAP.sel.id === rg.id;
        if (MAP.show.members || on) (rg.members || []).forEach(function (z) {
          if (byZ[z]) svg += shapeSvg(byZ[z], 'fill="' + col + '" fill-opacity="' + (on ? 0.32 : 0.14) + '" stroke="' + col + '" stroke-width="' + (on ? 2.5 : 1.2) + '" vector-effect="non-scaling-stroke"');
        });
        if (on) (rg.review || []).forEach(function (z) {
          if (byZ[z]) svg += shapeSvg(byZ[z], 'fill="none" stroke="' + col + '" stroke-dasharray="2 3" stroke-width="2" vector-effect="non-scaling-stroke"');
        });
        var b = rg.bbox_emu;
        svg += '<rect class="pd-reg" data-det="' + n + '" data-id="' + esc(rg.id) + '" x="' + b[0] + '" y="' + b[1] + '" width="' + (b[2] - b[0]) + '" height="' + (b[3] - b[1]) +
          '" fill="' + col + '" fill-opacity="' + (on ? 0.08 : 0.01) + '" stroke="' + col + '" stroke-width="' + (on ? 4 : 2.5) + '"' +
          (n === "surya" ? ' stroke-dasharray="10 6"' : "") + ' vector-effect="non-scaling-stroke"><title>' + esc(n + " " + rg.id) + "</title></rect>";
      });
    });
    d.querySelector("#pd-svg").innerHTML = svg;
    d.querySelectorAll(".pd-reg").forEach(function (el) {
      el.addEventListener("click", function () { MAP.sel = {det: el.getAttribute("data-det"), id: el.getAttribute("data-id")}; draw(); side(); });
    });
  }

  function side() {
    var h = "";
    var runDet = ((r.manifest || {}).detector || "").replace(/-saved$/, "");
    // the open run's own diagram for a region of its detector: same id, else the best-overlapping box on the slide
    var runDiagram = function (rg) {
      var mine = (r.diagrams || []).filter(function (q) { return q.slide === m.slide; });
      var hit = mine.filter(function (q) { return q.diagram_id === rg.id; })[0];
      if (hit) return hit;
      var best = null, bo = 0.8;
      mine.forEach(function (q) { var o = overlap(q.bbox_emu, rg.bbox_emu); if (o >= bo) { bo = o; best = q; } });
      return best;
    };
    // agreement: shapes grouped by one detector only, by both
    var sets = {};
    names.forEach(function (n) {
      sets[n] = {}; ((dets[n] || {}).regions || []).forEach(function (rg) { (rg.members || []).forEach(function (z) { sets[n][z] = 1; }); });
    });
    if ((dets.surya || {}).available) {
      var both = 0, g = 0, s = 0;
      Object.keys(byZ).forEach(function (z) { var a = !!sets.geometry[z], b = !!sets.surya[z]; if (a && b) both++; else if (a) g++; else if (b) s++; });
      h += '<div class="pd-kv">' + chip("grouped by both: " + both, "good") + chip("geometry only: " + g, g ? "warn" : "") + chip("Surya only: " + s, s ? "warn" : "") + "</div>";
    }
    names.forEach(function (n) {
      var dd = dets[n] || {};
      if (!dd.available) return;
      h += '<div class="pd-h" style="color:' + DET_COLOR[n] + '">' + esc(n) + " · " + (dd.regions || []).length + " region(s)</div>";
      if (!(dd.regions || []).length) h += '<div class="pd-note">nothing grouped on this slide</div>';
      (dd.regions || []).forEach(function (rg) {
        var on = MAP.sel && MAP.sel.det === n && MAP.sel.id === rg.id;
        var dg = n === runDet ? runDiagram(rg) : null, rv = dg && dg.review ? dg.review.decision : null;
        h += '<div class="pd-regcard' + (on ? " sel" : "") + '" data-det="' + n + '" data-id="' + esc(rg.id) + '"><div>' + esc(rg.id) + " · " + (rg.members || []).length + " shape(s)" +
          (rg.confidence != null ? " · conf " + rg.confidence : "") + "</div>" +
          (rg.flags || []).map(function (f) { return chip(f.replace(/_/g, " "), "warn"); }).join("") +
          (rg.ambiguous ? chip("overlaps another region", "warn") : "") +
          ((rg.review || []).length ? chip((rg.review.length) + " partly inside", "") : "");
        if (dg) h += '<div class="pd-kv">' + chip("in this run: " + dg.status, dg.status === "transformed" ? "good" : "") +
          (dg.ai ? chip("AI: " + dg.ai.verdict, dg.ai.verdict === "ok" ? "good" : "warn") : "") +
          chip("review: " + (rv || "pending"), rv === "accepted" ? "good" : rv === "rejected" ? "warn" : "") +
          ["accepted", "rejected", "pending"].map(function (dec) {
            return '<button class="pd-btn" data-rv="' + dec + '" data-did="' + esc(dg.diagram_id) + '"' + (rv === dec || !rv && dec === "pending" ? " disabled" : "") + ">" +
              {accepted: "Accept", rejected: "Reject", pending: "Reset"}[dec] + "</button>";
          }).join("") + "</div>";
        if (on) h += '<table class="pd-table">' + (rg.members || []).map(function (z) {
          var s = byZ[z] || {};
          return "<tr><td>" + esc(z) + "</td><td>" + esc(s.kind) + (s.preset ? " · " + esc(s.preset) : "") + "</td><td>" + esc(s.name || "") + "</td><td>" + esc(s.text || "") + "</td></tr>";
        }).join("") + "</table>";
        h += "</div>";
      });
    });
    d.querySelector("#pd-side").innerHTML = h || '<div class="empty">No detector results.</div>';
    d.querySelectorAll("button[data-rv]").forEach(function (b) {
      b.addEventListener("click", function (e) {
        e.stopPropagation();
        var did = b.getAttribute("data-did"), dec = b.getAttribute("data-rv");
        op("review", {run: name, slide: m.slide, diagram_id: did, decision: dec, confirm: true}).then(function (x) {
          if (!x || !x.ok) return note((x && (x.error || x._error)) || "review failed", true);
          (r.diagrams || []).forEach(function (q) { if (q.slide === m.slide && q.diagram_id === did) q.review = x.review; });
          note("slide " + m.slide + " · " + did + ": " + dec);
          side();
        }).catch(function (err) { note(String(err.message || err), true); });
      });
    });
    d.querySelectorAll(".pd-regcard").forEach(function (el) {
      el.addEventListener("click", function () {
        MAP.sel = {det: el.getAttribute("data-det"), id: el.getAttribute("data-id")}; draw(); side();
      });
    });
  }
  draw(); side();

  var sb = d.querySelector("#pd-surya-slide");
  if (sb) sb.addEventListener("click", function () {
    sb.disabled = true;
    var t0 = Date.now();
    note("Surya is looking at slide " + m.slide + "…");
    var job = (window.AppUIApi && AppUIApi.runJob)
      ? AppUIApi.runJob(APP, "surya_slide", {run: name, slides: [m.slide], background: false, confirm: true},
          {timeout: 2 * 3600, isolate: true, label: "pptx_diagrams Surya slide " + m.slide,
           onProgress: function () { note("Surya is looking at slide " + m.slide + "… " + Math.round((Date.now() - t0) / 1000) + " s"); }})
      : op("surya_slide", {run: name, slides: [m.slide], background: false, confirm: true});
    job.then(function (x) {
      if (!x || !x.ok) { sb.disabled = false; return note((x && (x.error || x._error)) || "Surya failed", true); }
      note("Surya done for slide " + m.slide + " (run " + x.run + ")");
      loadRuns(); go(m.slide);
    }).catch(function (e) { sb.disabled = false; note(String(e.message || e), true); });
  });
  function go(n) { openSlideMap(name, r, n); }
  d.querySelector("#pd-back").addEventListener("click", function () { renderRun(name, r); });
  d.querySelector("#pd-prev").addEventListener("click", function () { go(m.slide - 1); });
  d.querySelector("#pd-next").addEventListener("click", function () { go(m.slide + 1); });
  d.querySelector("#pd-slide").addEventListener("change", function (e) { go(Number(e.target.value)); });
  d.querySelectorAll("input[data-show]").forEach(function (c) {
    c.addEventListener("change", function () { MAP.show[c.getAttribute("data-show")] = c.checked; draw(); });
  });
}

// ---------------------------------------------------------------- run vs run (same deck, two detectors)
function overlap(a, b) {        // EMU boxes [x1,y1,x2,y2]: intersection over the smaller box
  if (!a || !b) return 0;
  var w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]), h = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
  if (w <= 0 || h <= 0) return 0;
  var area = function (x) { return (x[2] - x[0]) * (x[3] - x[1]); };
  return (w * h) / Math.max(1, Math.min(area(a), area(b)));
}

function compareRuns(aName, a, bName) {
  var d = $("#pd-detail"); d.innerHTML = '<div class="empty">Loading the other run…</div>';
  op("run", {run: bName}).then(function (b) {
    if (!b || !b.ok) { d.innerHTML = '<div class="empty">' + esc((b && (b.error || b._error)) || "failed") + "</div>"; return; }
    var label = function (r) {
      return (r.manifest || {}).detector + ((r.info || {}).detections_from ? " (saved)" : "");
    };
    var la = label(a), lb = label(b);
    var td = function (r) { return (r.diagrams || []).filter(function (x) { return x.status === "transformed"; }); };
    var A = td(a), B = td(b), slides = {};
    A.forEach(function (x) { (slides[x.slide] = slides[x.slide] || {a: [], b: []}).a.push(x); });
    B.forEach(function (x) { (slides[x.slide] = slides[x.slide] || {a: [], b: []}).b.push(x); });
    var keys = Object.keys(slides).map(Number).sort(function (x, y) { return x - y; });
    var both = 0, onlyA = 0, onlyB = 0, rows = [];
    keys.forEach(function (k) {
      var s = slides[k], usedB = {};
      s.a.forEach(function (x) {
        var best = -1, bestO = 0;
        s.b.forEach(function (y, j) { var o = overlap(x.bbox_emu, y.bbox_emu); if (!usedB[j] && o > bestO) { bestO = o; best = j; } });
        if (best >= 0 && bestO >= 0.5) { usedB[best] = true; both++; rows.push({slide: k, a: x, b: s.b[best], kind: "both"}); }
        else { onlyA++; rows.push({slide: k, a: x, b: null, kind: "a"}); }
      });
      s.b.forEach(function (y, j) { if (!usedB[j]) { onlyB++; rows.push({slide: k, a: null, b: y, kind: "b"}); } });
    });
    var filt = (S.cmpFilter = S.cmpFilter || "all");
    var cell = function (run, x) {
      if (!x) return '<td class="pd-cmp-none">not transformed</td>';
      return '<td>' + (x.image ? '<img data-run="' + esc(run) + '" data-img="' + esc(String(x.image).replace(/\\/g, "/")) + '" alt="diagram">' : "") +
        '<div class="alt">' + esc(x.alt_text || "") + '</div><div class="ann">' + esc((x.shapes || []).length) + " shapes" +
        ((x.annotations || []).length ? " · " + x.annotations.length + " callout(s) kept as text" : "") + "</div></td>";
    };
    var html = '<div class="pd-kv">' + chip((a.manifest || {}).input_file) + chip("both: " + both, "good") +
      chip("only " + la + ": " + onlyA) + chip("only " + lb + ": " + onlyB) +
      chip(la + ": " + timingText((a.manifest || {}).timings, (a.info || {}).elapsed_s)) +
      chip(lb + ": " + timingText((b.manifest || {}).timings, (b.info || {}).elapsed_s)) +
      '<button class="pd-btn" id="pd-back">← back to ' + esc(la) + " run</button></div>" +
      '<div class="pd-kv" style="margin-top:8px">' + ["all", "both", "a", "b"].map(function (f) {
        var t = {all: "all", both: "found by both", a: "only " + la, b: "only " + lb}[f];
        return '<button class="pd-btn' + (f === filt ? " primary" : "") + '" data-f="' + f + '">' + esc(t) + "</button>";
      }).join("") + "</div>" +
      '<table class="pd-table pd-cmp"><tr><th>Slide</th><th>' + esc(la) + "</th><th>" + esc(lb) + "</th></tr>" +
      rows.filter(function (r) { return filt === "all" || r.kind === filt; }).map(function (r) {
        return '<tr><td class="pd-cmp-slide">' + esc(r.slide) + "</td>" + cell(aName, r.a) + cell(bName, r.b) + "</tr>";
      }).join("") + "</table>";
    d.innerHTML = html;
    d.querySelectorAll("img[data-img]").forEach(function (img) {
      image(img.getAttribute("data-run"), img.getAttribute("data-img"), img);
      img.addEventListener("click", function () { if (img.src) window.open(img.src, "_blank"); });
    });
    $("#pd-back").addEventListener("click", function () { renderRun(aName, a); });
    d.querySelectorAll("button[data-f]").forEach(function (btn) {
      btn.addEventListener("click", function () { S.cmpFilter = btn.getAttribute("data-f"); compareRuns(aName, a, bName); });
    });
  });
}

function showCompare(name, r, slide) {
  var p = (r.previews || {})[slide] || {};
  var host = $("#pd-compare");
  var hasT = (r.diagrams || []).some(function (x) { return String(x.slide) === String(slide) && x.status === "transformed"; });
  // the run skipped its visual check (or only rendered changed slides): render this slide's pair on demand
  if ((!p.original && !p.transformed || hasT && !p.transformed) && !p.pairTried) {
    host.innerHTML = '<div class="pd-h">Slide ' + esc(slide) + '</div><div class="empty">Rendering the slide…</div>';
    op("slide_pair", {run: name, slide: Number(slide)}).then(function (x) {
      if (S.sel !== name || !$("#pd-compare")) return;
      if (!x || !x.ok || (!x.original && !x.transformed)) {
        host.innerHTML = '<div class="pd-h">Slide ' + esc(slide) + '</div><div class="empty">Could not render this slide (is documents/sysdoc_converter available?).</div>';
        return;
      }
      r.previews = r.previews || {};
      r.previews[slide] = {original: x.original, transformed: x.transformed, pairTried: true};
      showCompare(name, r, slide);
    }).catch(function (e) { host.innerHTML = '<div class="empty">' + esc(String(e.message || e)) + "</div>"; });
    return;
  }
  var cmp = (r.comparisons || {})[slide] || {};
  host.innerHTML = '<div class="pd-h">Slide ' + esc(slide) + " — before / after" +
    (cmp.mean_absolute_rgb_normalized != null ? " (difference " + (100 * cmp.mean_absolute_rgb_normalized).toFixed(2) + "%)" : "") +
    '</div><div class="pd-compare"><figure><figcaption>original</figcaption><img data-p="o"></figure>' +
    '<figure><figcaption>' + (p.transformed ? "transformed (diagram is one image)" : hasT ? "transformed picture unavailable" : "unchanged (no diagram transformed on this slide)") +
    '</figcaption><img data-p="t"></figure></div>';
  if (p.original) image(name, p.original, host.querySelector('img[data-p="o"]'));
  if (p.transformed) image(name, p.transformed, host.querySelector('img[data-p="t"]'));
  else if (p.original && !hasT) image(name, p.original, host.querySelector('img[data-p="t"]'));
  host.scrollIntoView({block: "nearest"});
}

function renderPlan(r) {
  var ds = r.diagrams || [];
  var html = '<div class="pd-kv">' + chip("plan only (nothing written)") + chip("detector: " + r.detector) +
    chip(r.planned + " would be transformed", "good") + chip(r.regions + " regions") + "</div>";
  html += '<table class="pd-table" style="margin-top:10px"><tr><th>Slide</th><th>Region</th><th>Status</th><th>Reason</th>' +
    "<th>Shapes</th><th>Callouts</th></tr>" + ds.map(function (x) {
      return "<tr><td>" + esc(x.slide) + "</td><td>" + esc(x.diagram_id) + "</td><td>" + esc(x.status) + "</td><td>" +
        esc(x.reason || "") + "</td><td>" + esc((x.shapes || []).length) + "</td><td>" + esc((x.annotations || []).length) +
        "</td></tr>";
    }).join("") + "</table>";
  if (!ds.length) html += '<div class="empty">No diagram regions found.</div>';
  var ras = r.raster || null;
  if (ras) {
    html += '<div class="pd-h">Pictures that look like diagrams (' + esc(ras.count || 0) + " of " + esc(ras.scanned || 0) + " embedded images)</div>";
    html += (ras.candidates || []).length ? '<div class="pd-note">Raster pictures are not changed by Process (it works on native shapes); ' +
      "they are listed so you can check them.</div>" +
      '<table class="pd-table"><tr><th>Slides</th><th>Picture</th><th>Size</th><th>Lines (H / V)</th><th></th></tr>' +
      ras.candidates.map(function (x) {
        return "<tr><td>" + esc((x.slides || []).join(", ") || "-") + "</td><td>" + esc(String(x.media).replace(/^ppt\/media\//, "")) + "</td><td>" +
          esc(x.w + "×" + x.h) + "</td><td>" + esc(x.hlines + " / " + x.vlines) + "</td><td>" +
          (x.duplicate_of ? esc("same as " + String(x.duplicate_of).replace(/^ppt\/media\//, "")) : "") + "</td></tr>";
      }).join("") + "</table>" : '<div class="empty">No embedded picture looks like a diagram.</div>';
  }
  $("#pd-detail").innerHTML = html;
}

// ---------------------------------------------------------------- mount
function mountContent(el) {
  el.classList.add("pd-content");
  var last = "";
  try { last = localStorage.getItem(LS_KEY) || ""; } catch (e) { /* optional */ }
  el.innerHTML =
    '<div class="pd-bar">' +
      '<input type="text" id="pd-src" placeholder="C:\\path\\deck.pptx or vfs://… (a workspace deck: outputs go next to it)" value="' + esc(last) + '">' +
      '<button class="pd-btn" id="pd-browse">Browse…</button>' +
      '<button class="pd-btn" id="pd-browse-dir" title="Choose a folder: every deck in it is processed">Folder…</button>' +
      '<select id="pd-detector" title="How diagram regions are found">' +
        '<option value="geometry">geometry (shapes + connectors)</option><option value="surya">surya (layout model)</option></select>' +
      '<select id="pd-mode" title="What a diagram becomes"><option value="rasterize">one image</option>' +
        '<option value="tagged-xml">native group (experimental)</option></select>' +
      '<select id="pd-renderer" title="Final diagram renderer"><option value="sysdoc">sysdoc</option>' +
        '<option value="office">PowerPoint (Office)</option><option value="libreoffice">LibreOffice</option></select>' +
      '<label title="Keep callouts out of the image, as native text"><input type="checkbox" id="pd-sep" checked> callouts as text</label>' +
      '<button class="pd-btn" id="pd-inspect">Inspect</button>' +
      '<button class="pd-btn primary" id="pd-process">Process</button>' +
      '<button class="pd-btn" id="pd-folder" title="Process every deck in the folder named above">Process folder</button>' +
    "</div>" +
    '<div class="pd-caps" id="pd-caps"></div>' +
    '<div class="pd-note" id="pd-note">Turns diagrams drawn with native PowerPoint shapes into one clean image each, in a copy of the deck.</div>' +
    '<div class="pd-main">' +
    '<div class="pd-detail" id="pd-detail"><div class="empty">Pick a run on the left, or a deck above.</div></div></div>';
  return el;
}

window.AppUIReady.then(function () {
  S.app = AppUI.createApp({
    id: "documents-pptx-diagrams",
    title: "PPTX Diagrams",
    // the shared AppUI left sidebar: collapsible sections - the decks (files) and the open run's slides
    leftSidebar: {width: 300, tabs: [{id: "nav", label: "Decks", type: "sections", config: {
      storageKey: "pptx_diagrams-left", hashRouting: false,
      sections: [
        {id: "files", label: "Files", render: function (panel) {
          S.filesHost = panel; panel.classList.add("pd-files");
          panel.innerHTML = '<div class="empty">Loading…</div>'; if (S.runs.length) renderFiles();
        }},
        {id: "slides", label: "Slides", render: function (panel) {
          S.slidesHost = panel;
          panel.innerHTML = '<div class="empty">Select a file to see its slides.</div>';
          if (S.slideView) renderSlides(S.slideView.name, S.slideView.r, S.curSlide);
        }}]}}]},
    content: { render: function (el) { S.root = mountContent(el); } },
    statusbar: {},
  });
  function wire() {
    if (!S.root || !S.filesHost) { setTimeout(wire, 20); return; }
    // the shared Layers sidebar (manifest sidebars_shown): a picked VFS deck / folder becomes the source
    if (window.AppUIHostHooks) AppUIHostHooks.register("pptx_diagrams.layers", {onSelect: function (sel) {
      if (!sel || sel.action !== "use" || sel.layer !== "vfs") return;
      $("#pd-src").value = sel.uri;
      if (/\.pptx$/i.test(sel.uri)) inspect(); else processFolder();
    }});
    AppUIAssets.load("feedback").then(function () {
      if (window.AppUIPanelApp && AppUIPanelApp.mountDeclaredSidebars) return AppUIPanelApp.mountDeclaredSidebars({appId: APP});
    }).catch(function (e) { (log.warn || console.warn).call(log, "layers sidebar not mounted", e); });
    $("#pd-browse").addEventListener("click", browse);
    $("#pd-browse-dir").addEventListener("click", browseFolder);
    $("#pd-folder").addEventListener("click", processFolder);
    $("#pd-inspect").addEventListener("click", inspect);
    $("#pd-process").addEventListener("click", process);
    $("#pd-src").addEventListener("keydown", function (e) { if (e.key === "Enter") inspect(); });
    showStatus();
    loadRuns();
  }
  wire();
}).catch(function (e) {
  (log.error || console.error).call(log, "AppUI failed to load", e);
  document.getElementById("app-content-body").innerHTML =
    '<div style="padding:18px">AppUI failed to load: ' + esc(e) + "</div>";
});
