// PPTX Diagrams — AppUI page. Served at /apps/documents/pptx_diagrams/.
// Pick a deck (local path or vfs:// url), inspect or process it (a work_runner job), browse past runs:
// every diagram region with its status / reason / labels, the clean image, and the before/after slide previews.
var APP = "documents/pptx_diagrams";
var LS_KEY = "pptx_diagrams.source";

function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
  return {"&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;"}[c]; }); }

var log = (window.AppUILogger && AppUILogger.create) ? AppUILogger.create(APP) : console;

function op(name, body) {
  var p = (window.AppUIApi && AppUIApi.operation) ? AppUIApi.operation(APP, name, body || {})
    : fetch("/v1/apps/" + APP + "/" + name, {method: "POST", headers: {"Content-Type": "application/json"},
        body: JSON.stringify(body || {})}).then(function (r) { return r.json(); });
  return p.then(function (r) { noteRoute(r); return r; });
}

// a frontend (AppForge) may run this app on a backend host (providers/pylon remote_apps): its replies say
// routed_to - the runs and their files are THERE, so files come through the routed run_file op, never the local mount
function noteRoute(r) { if (r && typeof r === "object" && r.routed_to) S.routed = String(r.routed_to); }
function onHost() { return S.routed ? " (on " + S.routed + ")" : ""; }

var S = {root: null, app: null, runs: [], sel: null, busy: false, imgCache: {}, slideImgs: {}, slideImgsLoading: {}, routed: null};
var reviewBars = [];

function mountReviews(name, r, host) {
  reviewBars.forEach(function (bar) { bar.destroy(); }); reviewBars = [];
  if (S.anonymous) return;                    // reviewing writes: signed-in users only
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
  op("status", {}).then(renderStatus);
}

function renderStatus(r) {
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
    if (!suOk) {
      var b = document.createElement("button");
      b.className = "pd-btn"; b.id = "pd-surya-install"; b.textContent = "Install Surya…";
      b.title = "Create a Surya venv on the host this app runs on and configure the app to use it";
      b.addEventListener("click", function () { installSuryaDialog(su); });
      $("#pd-caps").appendChild(b);
    }
}

// ---------------------------------------------------------------- install Surya (dialog -> work_runner job)
function installSuryaDialog(su) {
  var run = function () {
    op("surya_install", {}).then(function (plan) {            // no confirm: the plan only
      if (!plan || !plan.ok) return note((plan && (plan.error || plan._error)) || "could not plan the install", true);
      var p = plan.plan || {};
      var res = "Disk free where the venv goes: " + (p.free_gb == null ? "unknown" : p.free_gb + " GB") +
        " (needs " + p.min_free_gb + " GB)" + (p.mem_available_gb == null ? "" : "; memory available: " + p.mem_available_gb + " GB") + ".";
      if (plan.blocked) {
        AppUIDialog.show({title: "Install Surya", width: "520px", buttons: [{text: "Close", primary: true}],
          body: "<p>Not started: " + esc(plan.blocked) + "</p><p class='pd-note'>" + esc(res) + "</p>"});
        return;
      }
      AppUIDialog.form({
        title: "Install Surya",
        note: "Runs on the host this app runs on, as a background job (several minutes). " +
          "Creates a venv at " + p.venv_dir + ", installs " + (p.torch_index_url ? "CPU-only torch, then " : "") +
          p.package + " into it, then saves surya_python in this host's config. " + res +
          (su && su.llama_server ? "" :
          " Surya on CPU also needs llama.cpp's llama-server: none was found, give its path if it is installed."),
        fields: [
          {name: "llama_server", type: "text", label: "llama-server path (optional)", placeholder: "/usr/local/bin/llama-server"},
          {name: "index_url", type: "text", label: "pip index url (optional, for mirrored / offline hosts)", placeholder: "https://…/simple"},
          {name: "torch_index_url", type: "text", label: "torch wheel index (blank: " + (p.torch_index_url || "pip default") + ")", placeholder: p.torch_index_url || ""},
          {name: "venv_dir", type: "text", label: "venv folder (optional)", placeholder: p.venv_dir}
        ],
        onSubmit: function (v) {
          var args = {confirm: true};
          ["llama_server", "index_url", "torch_index_url", "venv_dir"].forEach(function (k) { if ((v[k] || "").trim()) args[k] = v[k].trim(); });
          runInstall(args);
        }
      });
    }).catch(function (e) { note(String(e.message || e), true); });
  };
  if (window.AppUIDialog && AppUIDialog.form) run(); else AppUIAssets.load("foundation").then(run);
}

function runInstall(args) {
  var wr = function (name, body) { return AppUIApi.operation("platform/work_runner", name, body); };
  AppUIDialog.job({
    title: "Install Surya", history: true, pollInterval: 3000,
    submit: function () {
      return op("surya_install", args).then(function (r) {
        if (!r || !r.ok || !r.job_id) throw new Error((r && (r.error || r._error)) || "could not start the install");
        return r.job_id;
      });
    },
    getJob: function (id) {
      return wr("get", {job_id: id}).then(function (r) {
        if (r && r.job) return r.job;
        // the host lost the job (restarted / wiped) or the runner is gone: stop with a clear state, not "undefined"
        return {status: "error", error: (r && (r.error || r._error)) ||
          "the host no longer knows this job (it may have restarted)"};
      });
    },
    cancelJob: function (id) { return wr("cancel", {job_id: id, confirm: true}); },
    resultText: function (rec) {
      var r = rec.op_result || {};
      if (!r.ok) return null;
      return r.llama_server ? "Surya is installed and configured." :
        "Surya is installed, but no llama-server was found: set its path and run the install again.";
    },
    onComplete: function () { showStatus(); }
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
          note("processing folder" + onHost() + "… " + (p && p.fraction != null ? Math.round(100 * p.fraction) + "% · " : "") +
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
  var run = appJob("process", args, {timeout: o.detector === "surya" ? 6 * 3600 : 3600, isolate: true,
        label: "pptx_diagrams " + (src.url || src.from_path),
        onProgress: function (p) {
          var secs = Math.round((Date.now() - t0) / 1000);
          note("processing" + (o.detector === "surya" ? " with Surya" : "") + onHost() + "… " +
               (p && p.fraction != null ? Math.round(100 * p.fraction) + "% · " : "") + secs + " s");
        }});
  run.then(function (r) {
    setBusy(false);
    if (!r || !r.ok) return note((r && (r.error || r._error)) || "process failed", true);
    var ws = r.workspace && r.workspace.ok ? " · written to " + r.workspace.folder : "";
    note((r.skipped === true ? 'Unchanged deck: reused outputs. ' : '') + r.transformed + " diagram(s) transformed, " + r.review_required + " for review" + ws);
    if (S.anonymous) { loadSharedDecks(); if (r.run) openRun(r.run); } else loadRuns(r.run);
  }).catch(function (e) { setBusy(false); note(String(e.message || e), true); });
}

// A long op as a job: signed in, AppUIApi.runJob (platform/work_runner); without sign-in the op queues its own job
// (background) and the page follows it through this app's job_status - work_runner itself needs a sign-in.
function appJob(name, args, opts) {
  if (!S.anonymous && window.AppUIApi && AppUIApi.runJob) return AppUIApi.runJob(APP, name, args, opts);
  if (!S.anonymous) return op(name, args);
  var t0 = Date.now(), limit = 1000 * ((opts && opts.timeout) || 3600);
  return op(name, Object.assign({}, args, {background: true})).then(function (r) {
    if (!r || !r.ok || !r.job_id) return r;
    return new Promise(function (resolve) {
      (function poll() {
        op("job_status", {job_id: r.job_id}).then(function (s) {
          var j = (s && s.job) || {};
          if (s && s.ok && ["pending", "claimed", "running"].indexOf(j.status) >= 0 && Date.now() - t0 < limit) {
            try { if (opts && opts.onProgress) opts.onProgress(j.progress || null, j); } catch (e) { /* page hook */ }
            return setTimeout(poll, 3000);
          }
          if (!s || !s.ok) return resolve(s);
          resolve(j.op_result && typeof j.op_result === "object" ? j.op_result
                  : {ok: j.status === "done", error: j.error || "job " + j.status});
        }, function (e) { resolve({ok: false, error: String((e && e.message) || e)}); });
      })();
    });
  });
}

// ---------------------------------------------------------------- URL route (deep link, refresh, back / forward)
// The open view is in the address bar: ?file=<the deck's path or vfs url>&run=<run>&slide=<n>. AppUIRouter with
// short aliases (as the shared file explorer); a sidebar click pushes a history entry, opening a URL restores the view.
var ROUTE = {router: null, applying: false, started: false};

function router() {
  if (ROUTE.router || !window.AppUIRouter || !AppUIRouter.create) return ROUTE.router;
  try { ["file", "run", "slide"].forEach(function (k) { AppUIRouter.alias(APP, k, k); }); } catch (e) { /* aliases optional */ }
  try {                                       // old links: the Layers sidebar's tab (one layer here, never routed now)
    var u = new URL(location.href), drop = [];
    u.searchParams.forEach(function (v, k) { if (/^layers:.+\.layer$/.test(k)) drop.push(k); });
    if (drop.length) { drop.forEach(function (k) { u.searchParams.delete(k); }); history.replaceState(history.state, "", u); }
  } catch (e) { /* best effort */ }
  ROUTE.router = AppUIRouter.create(APP, function () { applyRoute(); });     // back / forward
  return ROUTE.router;
}

function runRow(name) { return S.runs.filter(function (x) { return x.run === name; })[0] || null; }

function routeTo(name, slide) {               // the view on screen -> the URL (one history entry per change)
  var rt = router();
  if (!rt) return;
  var row = runRow(name) || {};
  var file = row.source || row.input || "";
  // run= only when it is NOT the deck's newest run (?file= alone opens that one)
  var newest = S.runs.filter(function (x) { return (x.source || x.input) === file; })[0];
  var want = {file: file, run: newest && newest.run === name ? "" : name || "", slide: slide ? String(slide) : ""};
  var same = ["file", "run", "slide"].every(function (k) { return (rt.get(k) || "") === want[k]; });
  if (same) return;
  var first = !ROUTE.applying;                 // a view restored FROM the URL only normalizes it (no new history entry)
  ["file", "run", "slide"].forEach(function (k) {
    rt.set(k, want[k], {replace: !first, silent: true});      // the first write pushes, the rest join that entry
    first = false;
  });
}

function applyRoute(prefetched) {             // the URL -> the view (page load, back / forward)
  var rt = router();
  if (!rt || !S.runs.length) return;
  var run = rt.get("run") || "", file = rt.get("file") || "", slide = parseInt(rt.get("slide") || "", 10) || 0;
  var row = run ? runRow(run) : null;
  if (!row && file) {                         // a deck path without a (known) run: its newest run
    row = S.runs.filter(function (x) {
      return x.source === file || x.input === file || (x.source && file && x.source.split("/").pop() === file.split("/").pop());
    })[0] || null;
  }
  if (!row) {
    if (file) { $("#pd-src").value = file; note("no run of " + file + " here yet - Inspect or Process it"); }
    return;
  }
  ROUTE.applying = true;
  try { openRun(row.run, slide, prefetched && prefetched.name === row.run ? prefetched.reply : null); }
  finally { ROUTE.applying = false; }
}

// ---------------------------------------------------------------- runs
function loadRuns(select) {
  return op("runs", {limit: 200}).then(function (r) { applyRuns(r, select); });
}

function applyRuns(r, select, prefetched) {   // prefetched: {name, reply} of the run page_open already loaded
    S.runs = (r && r.ok && r.runs) || [];
    var host = S.filesHost;
    if (!S.runs.length) { if (host) host.innerHTML = '<div class="empty">No runs yet.<br>Pick a deck and press Process.</div>'; return; }
    renderFiles();
    if (select) openRun(select);
    else if (!ROUTE.started) { ROUTE.started = true; applyRoute(prefetched); if (!S.sel) markSelected(); }
    else markSelected();
}

// REMOTE_BACKEND_TODO #19: the first paint (status + runs + the URL's run) is ONE page_open op - routed through a
// frontend each op is a full round trip. An older backend without page_open: the separate ops as before.
function pageOpen() {
  var rt = router();
  var args = {limit: 200, run: rt ? rt.get("run") || "" : "", file: rt ? rt.get("file") || "" : ""};
  if (window.__PYLON_ANONYMOUS__) { openAnonymous(args); return; }   // signed out (gateway flag): no page_open probe
  op("page_open", args).then(function (r) {
    if (r && r.ok === false && isAuthRefusal(r)) { openAnonymous(args); return; }
    if (!r || !r.ok || !Array.isArray(r.runs)) { showStatus(); loadRuns(); return; }
    renderStatus(r.status);
    applyRuns(r, null, r.run_name && r.run ? {name: r.run_name, reply: r.run} : null);
  }, function (e) {
    if (isAuthRefusal(e)) openAnonymous(args); else { showStatus(); loadRuns(); }
  });
}

// A visitor WITHOUT sign-in (the app's manifest: access anonymous + anonymous_ops): only a run the URL names opens -
// its name is the capability; the run list, Inspect / Process / review and the capabilities stay for signed-in users.
function isAuthRefusal(x) {
  var s = x && (x.status || x.httpStatus || (x.response && x.response.status));
  return s === 401 || !!(x && x.login) || (x && (x.category === "auth" || x.error_category === "auth")) ||
    /\b401\b|sign in|sign-in|unauthori[sz]ed/i.test(String((x && (x.error || x._error || x.message)) || ""));
}

function openAnonymous(args) {
  S.anonymous = true;
  S.root.classList.add("pd-anonymous");
  loadSharedDecks();
  // without sign-in: the open deck is the source (read only); options, Inspect and Process work for decks of a folder
  // that allows it (the server checks) - no browsing, no folder runs
  ["#pd-browse", "#pd-browse-dir", "#pd-folder"].forEach(function (id) { var n = $(id); if (n) n.disabled = true; });
  var srcBox = $("#pd-src");
  if (srcBox) { srcBox.readOnly = true; srcBox.value = ""; srcBox.placeholder = "the open deck (a shared folder's deck)"; }
  S.suryaOk = true;                           // the server answers when Surya is not set up there
  if (!args.run) {
    if (args.file) return openSharedDeck(args);
    anonMessage("Sign in to see the runs.");
    note("Sign in to browse runs or process a deck - a link with a run (…&run=…) opens that run without signing in.");
    return;
  }
  var file = args.file || "";
  showSharedRun(args.run, file);
  // ANONYMOUS_ACCESS_TODO #11: the run, its slide map and the slide's picture in ONE op (shared_open); an older backend
  // without it: run -> slide_map -> run_files as before
  op("shared_open", {run: args.run, slide: sharedSlide()}).then(function (r) { openShared(args.run, r); },
                                                               function () { openShared(args.run, null); });
}

function sharedSlide() { return parseInt((router() && router().get("slide")) || "", 10) || 0; }

function showSharedRun(run, file) {
  S.sharedRow = {run: run, source: file, input: file ? file.replace(/\\/g, "/").split("/").pop() : run};
  if (!S.runs.some(function (x) { return x.run === run; })) S.runs = [S.sharedRow].concat(S.runs);
  renderFiles();
  ROUTE.started = true;
  note("Viewing a shared run without signing in (read-only).");
}

function openShared(run, r) {                 // r: a shared_open / shared_deck reply (null: the separate ops)
  var slide = sharedSlide();
  var open = function (reply, map) {
    ROUTE.applying = true;
    try { openRun(run, slide, reply, map); }
    finally { ROUTE.applying = false; }
  };
  if (!r || !r.ok || !r.run) return (r && r.category === "not_found") ? open(r) : open();
  var name = r.run_name || run;
  (r.files || []).forEach(function (f) {
    if (f && f.ok && f.content_b64) S.imgCache[name + "|" + f.path] = "data:" + f.mime + ";base64," + f.content_b64;
  });
  open(r.run, r.slide_map && r.slide_map.ok ? r.slide_map : null);
}

// ANONYMOUS_ACCESS_TODO #1: a deck link without a run (?file=<deck>) - the deck's newest run, when its folder is shared
// for reading without sign-in (a .access.pylon.json rule there); otherwise the sign-in message
function anonMessage(html) {                  // a signed-out view's messages go to the detail pane
  var d = $("#pd-detail");
  if (d) d.innerHTML = '<div class="empty">' + html + "</div>";
}

// ANONYMOUS_ACCESS_TODO #1: without sign-in the Files list holds the decks of folders shared for LISTING (a
// .access.pylon.json rule allowing "list"); the open shared run stays in it even when its folder is not listed
function loadSharedDecks() {
  if (S.filesHost) S.filesHost.innerHTML = '<div class="empty">Loading shared decks…</div>';
  op("shared_decks", {}).then(function (r) {
    var rows = (r && r.ok && r.runs) || [];
    var cur = S.sharedRow;
    if (cur && !rows.some(function (x) { return x.run === cur.run; })) rows = [cur].concat(rows);
    S.runs = rows;
    if (!S.filesHost) return;
    if (!rows.length) { S.filesHost.innerHTML = '<div class="empty">No folder is shared for browsing without sign-in.</div>'; return; }
    renderFiles();
  }, function () { if (S.filesHost) S.filesHost.innerHTML = '<div class="empty">Sign in to see the decks.</div>'; });
}

function openSharedDeck(args) {
  anonMessage("Loading…");
  op("shared_deck", {file: args.file, slide: sharedSlide()}).then(function (r) {
    if (!r || !r.ok || !r.run_name) {
      anonMessage(r && r.category === "not_found" ? "This deck has no run on the server yet."
        : "Sign in to see the runs of " + esc(args.file) + ".");
      note("Sign in to browse runs or process a deck - a link with a run (…&run=…) opens that run without signing in.");
      return;
    }
    showSharedRun(r.run_name, args.file);
    openShared(r.run_name, r);
  }, function () {
    anonMessage("Sign in to see the runs of " + esc(args.file) + ".");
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
    if (!im.src) image(name, path, im, 360);       // the sidebar shows ~130 px: a 360 px copy when routed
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

function runFile(run, path) {                 // the base64 op: routed to the backend host like every op
  return op("run_file", {run: run, path: path});
}

// Routed run files (S.routed): each image is a run_file op through the frontend to the backend host - no browser cache,
// a few hundred KB of base64 each. Opening a 300-slide deck fired ~220 of them at once and the NEXT selection's run op
// waited behind them (live on AppForge: 11.8 s instead of 0.3 s). So: an image loads only when it nears the viewport,
// at most IMGQ.max at a time, and a new view (another deck / run / slide map) drops the old view's queued and in-flight
// requests (an image of the old view still on the page is loaded again when it scrolls into view).
var IMGQ = {gen: 0, active: 0, max: 4, batch: 8, queue: [], live: [], pending: [], wired: false, sweepTimer: null,
  inflight: {}, pumpSoon: false, noBatch: false};

function newView() {
  IMGQ.gen++;
  var dropped = IMGQ.queue.concat(IMGQ.live.reduce(function (a, b) { return a.concat(b.jobs); }, []));
  IMGQ.queue = [];
  IMGQ.live.forEach(function (b) { if (b.ctrl) b.ctrl.abort(); });
  IMGQ.live = [];
  IMGQ.inflight = {};
  // the slots belong to the NEW view now: an aborted request may never settle, so it must not hold one
  // (it did: after a click during loading the 4 slots stayed taken and the slide map's image never loaded)
  IMGQ.active = 0;
  dropped.forEach(function (job) { if (job.img.isConnected && !job.img.src) { job.img.__pdQueued = false; lazy(job.img); } });
}

// REMOTE_BACKEND_TODO #22: a run's files never change once written, but routed images (data: URLs from run_files) had no
// HTTP cache - every visit fetched them again. They are kept in the browser's Cache API by (backend host, run, path)
// and shown as object URLs; reopening a run already seen makes no request. Best effort: no Cache API (an insecure
// origin) or an error = the network path. The cache is trimmed to RUNCACHE.max entries (oldest first) at start.
var RUNCACHE = {name: "pptx_diagrams-run-files-v1", max: 3000, trimmed: false};

function runCacheKey(run, path) {
  return location.origin + "/__pptx_diagrams_run_cache/" + encodeURIComponent(S.routed || "here") + "/" +
    encodeURIComponent(run) + "/" + String(path).replace(/\\/g, "/").split("/").map(encodeURIComponent).join("/");
}

function runCacheOpen() {
  if (!window.caches || !window.isSecureContext) return Promise.resolve(null);
  return caches.open(RUNCACHE.name).then(function (c) {
    if (!RUNCACHE.trimmed) {
      RUNCACHE.trimmed = true;
      c.keys().then(function (ks) { ks.slice(0, Math.max(0, ks.length - RUNCACHE.max)).forEach(function (k) { c.delete(k); }); })
        .catch(function () { /* trimming is optional */ });
    }
    return c;
  }).catch(function () { return null; });
}

function runCacheGet(run, path) {             // -> an object URL, or null
  return runCacheOpen().then(function (c) {
    return c ? c.match(runCacheKey(run, path)) : null;
  }).then(function (resp) {
    return resp ? resp.blob().then(function (b) { return URL.createObjectURL(b); }) : null;
  }).catch(function () { return null; });
}

function runCachePut(run, path, mime, b64) {
  runCacheOpen().then(function (c) {
    if (!c) return;
    var bin = atob(b64), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return c.put(runCacheKey(run, path), new Response(new Blob([bytes], {type: mime}), {headers: {"Content-Type": mime}}));
  }).catch(function () { /* quota / private mode: the memory cache still serves this visit */ });
}

function schedulePump() {                     // one pump after a whole sweep queued its images: full batches
  if (IMGQ.pumpSoon) return;
  IMGQ.pumpSoon = true;
  // a short timer, not a microtask: each image first asks the Cache API (async), so the misses of one sweep arrive
  // over a few ms - pumping at the first one sent batches of one
  setTimeout(function () { IMGQ.pumpSoon = false; pumpImages(); }, 20);
}

// REMOTE_BACKEND_TODO #20 / #13: the visible images go up to IMGQ.batch per run_files call (one round trip for 8, not
// 8), and an image already in flight (the sidebar's thumbnail, then the slide map's) is requested once - the later
// <img> waits for the same reply.
function pumpImages() {
  while (IMGQ.active < IMGQ.max && IMGQ.queue.length) {
    var jobs = [], run = null, max = 0, rest = [], limit = IMGQ.noBatch ? 1 : IMGQ.batch;
    IMGQ.queue.forEach(function (job) {
      if (job.gen !== IMGQ.gen || !job.img.isConnected) return;
      if (S.imgCache[job.key]) { job.img.src = S.imgCache[job.key]; return; }
      if (IMGQ.inflight[job.key]) { IMGQ.inflight[job.key].push(job); return; }
      if (jobs.length < limit && (run === null || (job.run === run && (job.max || 0) === max))) {
        run = job.run; max = job.max || 0;
        IMGQ.inflight[job.key] = [job];
        jobs.push(job);
      } else rest.push(job);
    });
    IMGQ.queue = rest;
    if (!jobs.length) break;
    startBatch(jobs);
  }
}

function settleKey(key, gen, url) {           // every <img> waiting for this key (same view) gets the image
  var waiting = IMGQ.inflight[key] || [];
  delete IMGQ.inflight[key];
  waiting.forEach(function (job) {
    if (job.gen !== gen || gen !== IMGQ.gen) return;
    if (url) job.img.src = url; else job.img.alt = "image unavailable";
  });
}

function startBatch(jobs) {
  IMGQ.active++;
  var b = {jobs: jobs, gen: IMGQ.gen, ctrl: window.AbortController ? new AbortController() : null};
  IMGQ.live.push(b);
  var opts = b.ctrl ? {signal: b.ctrl.signal} : {};
  var call = function (name, args) {
    return (window.AppUIApi && AppUIApi.operation) ? AppUIApi.operation(APP, name, args, opts) : op(name, args);
  };
  var single = IMGQ.noBatch;                  // run_files even for one image: it takes max_px (run_file does not)
  var p = single
    ? call("run_file", {run: jobs[0].run, path: jobs[0].path}).then(function (r) {
        return r && r.ok ? {ok: true, files: [{path: jobs[0].path, ok: true, mime: r.mime, content_b64: r.content_b64}]} : r;
      })
    : call("run_files", Object.assign({run: jobs[0].run, paths: jobs.map(function (j) { return j.path; })},
                                      jobs[0].max ? {max_px: jobs[0].max} : {}));
  p.then(function (r) {
    if (b.gen !== IMGQ.gen) return;
    if (!r || !r.ok || !Array.isArray(r.files)) {
      if (!single && r && /unknown op|no such op|has no op|not found/i.test(String(r.error || r._error || ""))) {
        IMGQ.noBatch = true;                  // an older backend without run_files: one image per call
        jobs.forEach(function (j) { (IMGQ.inflight[j.key] || []).forEach(function (w) { w.img.__pdQueued = false; lazy(w.img); }); delete IMGQ.inflight[j.key]; });
        return;
      }
      jobs.forEach(function (j) { settleKey(j.key, b.gen, null); });
      return;
    }
    var byPath = {};
    r.files.forEach(function (f) { byPath[f.path] = f; });
    jobs.forEach(function (j) {
      var f = byPath[j.path];
      if (f && f.ok) {
        S.imgCache[j.key] = "data:" + f.mime + ";base64," + f.content_b64;
        runCachePut(j.run, j.cpath || j.path, f.mime, f.content_b64);
        settleKey(j.key, b.gen, S.imgCache[j.key]);
      } else if (f && f.deferred) {           // past the reply's byte budget: ask again
        (IMGQ.inflight[j.key] || []).forEach(function (w) { IMGQ.queue.push(w); });
        delete IMGQ.inflight[j.key];
      } else settleKey(j.key, b.gen, null);
    });
  }, function () { /* aborted by a new view, or a network error: the images stay empty */
    if (b.gen === IMGQ.gen) jobs.forEach(function (j) { delete IMGQ.inflight[j.key]; });
  })
    .then(function () {
      if (b.gen === IMGQ.gen) {               // a batch of an earlier view no longer holds a slot (newView reset them)
        IMGQ.active = Math.max(0, IMGQ.active - 1);
        IMGQ.live = IMGQ.live.filter(function (x) { return x !== b; });
      }
      pumpImages();
      scheduleSweep();                        // a loaded image moves the layout: others may now be in view
    });
}

function lazy(img) {                          // queue the image's request once it is near the viewport (see sweepImages)
  IMGQ.pending = IMGQ.pending || [];
  if (IMGQ.pending.indexOf(img) < 0) IMGQ.pending.push(img);
  if (!IMGQ.wired) {
    IMGQ.wired = true;
    window.addEventListener("scroll", scheduleSweep, true);     // capture: the scrolls of every container too
    window.addEventListener("resize", scheduleSweep);
    setInterval(function () { if (IMGQ.pending.length) scheduleSweep(); }, 1000);   // layout shifts no event reports
  }
  scheduleSweep();
}

function scheduleSweep() {
  if (IMGQ.sweepTimer) return;
  IMGQ.sweepTimer = setTimeout(sweepImages, 60);
}

// The waiting images near the viewport start loading. Measured on each sweep rather than with an
// IntersectionObserver: a view rendered while the page was still scrolled for the previous one, then snapped back,
// left visible images whose observer never fired (live on AppForge, v18).
function sweepImages() {
  IMGQ.sweepTimer = null;
  var vh = window.innerHeight || document.documentElement.clientHeight, margin = 400, keep = [];
  (IMGQ.pending || []).forEach(function (img) {
    if (!img.isConnected || img.src) return;                     // gone with its view, or already shown
    var rects = img.getClientRects();
    if (!rects.length) { keep.push(img); return; }               // hidden (display:none): wait until it is shown
    var b = img.getBoundingClientRect();
    if (b.bottom >= -margin && b.top <= vh + margin) { if (img.__pdLoad) img.__pdLoad(); } else keep.push(img);
  });
  IMGQ.pending = keep;
}

function image(run, path, img, maxPx) {       // maxPx: a list-size copy when routed (REMOTE_BACKEND_TODO #21)
  var key = run + "|" + path + (maxPx ? "|" + maxPx : "");
  var cpath = path + (maxPx ? "@" + maxPx : "");
  if (S.imgCache[key]) { img.src = S.imgCache[key]; return; }
  function viaOp() {
    runFile(run, path).then(function (r) {
      if (r && r.ok) { S.imgCache[key] = "data:" + r.mime + ";base64," + r.content_b64; img.src = S.imgCache[key]; }
      else img.alt = "image unavailable";
    });
  }
  if (S.routed) {                             // the run lives on the backend: this host's files mount has other runs
    img.__pdLoad = function () {
      if (S.imgCache[key]) { img.src = S.imgCache[key]; return; }
      if (img.__pdQueued) return;
      img.__pdQueued = true;
      var gen = IMGQ.gen;
      runCacheGet(run, cpath).then(function (url) {
        if (url) { S.imgCache[key] = url; img.src = url; return; }        // seen before: no request
        if (gen !== IMGQ.gen) { img.__pdQueued = false; if (img.isConnected && !img.src) lazy(img); return; }
        IMGQ.queue.push({run: run, path: path, key: key, cpath: cpath, max: maxPx || 0, img: img, gen: IMGQ.gen});
        schedulePump();
      });
    };
    lazy(img);
    return;
  }
  img.onerror = function () {                 // an older host without the files mount: the base64 op
    img.onerror = null;
    viaOp();
  };
  img.onload = function () { S.imgCache[key] = img.src; };
  img.src = fileUrl(run, path);
}

function openFull(run, path, img) {           // a run image at full size in a new tab (routed: fetched on demand)
  if (!S.routed) { if (img && img.src) window.open(img.src, "_blank"); return; }
  var key = run + "|" + path;
  var w = window.open("", "_blank");          // opened now (a click), filled when the image is here: no popup block
  var show = function (url) {                 // a data: URL cannot be opened as a page: as a blob: URL
    if (/^data:/.test(url)) return fetch(url).then(function (x) { return x.blob(); }).then(function (b) { show(URL.createObjectURL(b)); });
    if (w) w.location.href = url; else window.open(url, "_blank");
  };
  if (S.imgCache[key]) return show(S.imgCache[key]);
  runCacheGet(run, path).then(function (url) {
    if (url) { S.imgCache[key] = url; return show(url); }
    return op("run_files", {run: run, paths: [path]}).then(function (r) {
      var f = r && r.ok && r.files && r.files[0];
      if (!f || !f.ok) { if (w) w.close(); return note((r && (r.error || r._error)) || "image unavailable", true); }
      runCachePut(run, path, f.mime, f.content_b64);
      S.imgCache[key] = "data:" + f.mime + ";base64," + f.content_b64;
      var bin = atob(f.content_b64), bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      show(URL.createObjectURL(new Blob([bytes], {type: f.mime})));
    });
  });
}

function runText(run, path) {                 // a run's text file (PlantUML): the files mount, or the op when routed
  if (!S.routed)
    return fetch(fileUrl(run, path)).then(function (x) { return x.ok ? x.text() : Promise.reject(new Error("HTTP " + x.status)); });
  return runFile(run, path).then(function (r) {
    if (!r || !r.ok) throw new Error((r && (r.error || r._error)) || "file unavailable");
    var bin = atob(r.content_b64), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder("utf-8").decode(bytes);
  });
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

function openRun(name, slide, reply, map) {    // slide: open straight into that slide's map (a URL with &slide=)
  newView();                                  // the old view's image requests are not wanted any more
  S.sel = name; renderFiles();
  var d = $("#pd-detail"); d.innerHTML = '<div class="empty">Loading…</div>'; d.scrollTop = 0;   // a new run starts at its top
  var applying = ROUTE.applying;
  (reply ? Promise.resolve(reply) : op("run", {run: name})).then(function (r) {
    if (!r || !r.ok) {                        // REMOTE_BACKEND_TODO #12: the error with a Retry of the same request
      if (S.anonymous && r && r.category === "not_found") {
        d.innerHTML = '<div class="empty">This run is not on the server any more (a newer run of the deck may have ' +
          'replaced it).<br>Sign in to see the deck\'s runs.</div>';
        return;
      }
      d.innerHTML = '<div class="empty">' + esc((r && (r.error || r._error)) || "failed") +
        '<br><button class="pd-btn" id="pd-retry">Retry</button></div>';
      var b = d.querySelector("#pd-retry");
      if (b) b.addEventListener("click", function () {
        var was = ROUTE.applying; ROUTE.applying = applying;
        try { openRun(name, slide); } finally { ROUTE.applying = was; }
      });
      return;
    }
    var was = ROUTE.applying;
    ROUTE.applying = applying;                // a view restored FROM the URL does not write the URL again
    if (S.anonymous) {                        // the open deck is the source of Inspect / Process (a plain path)
      var row = runRow(r.run_name || name), src = String((row && row.source) || (r.info || {}).source || "");
      var bare = src.replace(/^[A-Za-z][\w+.-]*:(?=\/(?!\/))/, "");
      if (bare && /\.pptx$/i.test(bare) && $("#pd-src")) $("#pd-src").value = bare;
    } else {
      // the Source box follows the OPEN run: it kept the last source from localStorage (another deck), so Inspect /
      // Process on the deck on screen read that other path ("from_path is not a file: C:\ai\838-...")
      var orow = runRow(r.run_name || name), osrc = String((orow && orow.source) || (r.info || {}).source || "");
      if (osrc && /\.pptx$/i.test(osrc) && $("#pd-src")) $("#pd-src").value = osrc;
    }
    if (r.replaced && r.run_name && r.run_name !== name) {
      // the link's run is gone (retention / a re-run): the server answered the newest run of the same deck + options
      var old = name;
      name = r.run_name;
      S.runs.forEach(function (x) { if (x.run === old) x.run = name; });
      S.sel = name; renderFiles();
      ROUTE.applying = false;                   // write the CURRENT run into the URL
      note("The link's run was replaced by a newer run of the deck - showing that one" +
           (S.anonymous ? " (read-only)." : "."));
    }
    try { if (slide) openSlideMap(name, r, slide, map && map.slide === slide ? map : null); else renderRun(name, r); } finally { ROUTE.applying = was; }
  });
}

function renderRun(name, r) {
  routeTo(name, null);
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
    return '<div class="pd-card" data-slide="' + esc(x.slide) + '" data-label="Slide ' + esc(x.slide) + " · " + esc(x.diagram_id) + '"><div class="hd"><span>Slide ' + esc(x.slide) + " · " + esc(x.diagram_id) + "</span>" +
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
    var path = img.getAttribute("data-img");
    image(name, path, img, 960);              // routed: a 960 px copy in the list (REMOTE_BACKEND_TODO #21) ...
    img.title = "Click: describe it in the Describe panel · double-click: open the full image";
    img.addEventListener("click", function (e) {            // ... the Describe panel's target; the full image on demand
      if (e.ctrlKey || e.metaKey) return openFull(name, path, img);
      var card = img.closest(".pd-card") || img.parentNode, slideNo = Number(card && card.getAttribute("data-slide"));
      if (slideNo) describeRunSlide(name, r, slideNo, path);
      else describeTarget({run: name, path: path, label: (card && card.getAttribute("data-label")) || "Diagram image"});
    });
    img.addEventListener("dblclick", function () { openFull(name, path, img); });
  });
  d.querySelectorAll("[data-map]").forEach(function (a) {
    a.addEventListener("click", function () {
      var s = Number(a.getAttribute("data-map"));
      openSlideMap(name, r, s > 1 || a.tagName === "A" ? s : (done[0] ? done[0].slide : 1));
    });
  });
  d.querySelectorAll("a[data-compare]").forEach(function (a) {
    a.addEventListener("click", function () { showCompare(name, r, a.getAttribute("data-compare"), true); });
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
      runText(name, det.getAttribute("data-pumlfile"))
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

function openSlideMap(name, r, slide, preloaded) {   // preloaded: the slide_map reply shared_open already brought
  newView();
  var d = $("#pd-detail");
  d.innerHTML = '<div class="empty">Loading slide ' + esc(slide) + "…</div>";
  MAP.sel = null;
  (preloaded ? Promise.resolve(preloaded) : op("slide_map", {run: name, slide: slide})).then(function (m) {
    if (!m || !m.ok) { d.innerHTML = '<div class="empty">' + esc((m && (m.error || m._error)) || "failed") +
      '</div><button class="pd-btn" id="pd-retry">Retry</button> <button class="pd-btn" id="pd-back">← back</button>';
      $("#pd-retry").addEventListener("click", function () { openSlideMap(name, r, slide); });
      $("#pd-back").addEventListener("click", function () { renderRun(name, r); }); return; }
    renderSlideMap(name, r, m);
  }).catch(function (e) { d.innerHTML = '<div class="empty">' + esc(String(e.message || e)) + "</div>"; });
}

function renderSlideMap(name, r, m) {
  routeTo(name, m.slide);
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
    // the Describe panel follows the slide: the whole slide + each grouped figure (a region's transformed image) as
    // separate targets; the picked region's figure is the selected one
    var figs = [], selPath = null;
    ((dets[runDet] || {}).regions || []).forEach(function (g) {
      var dg = runDiagram(g);
      if (dg && dg.image && !figs.some(function (f) { return f.path === String(dg.image).replace(/\\/g, "/"); }))
        figs.push({path: String(dg.image).replace(/\\/g, "/"), label: "Figure " + dg.diagram_id, box: g.bbox_emu});
    });
    var selRg = MAP.sel && ((dets[MAP.sel.det] || {}).regions || []).filter(function (g) { return g.id === MAP.sel.id; })[0];
    var selDg = selRg && MAP.sel.det === runDet ? runDiagram(selRg) : null;
    if (selDg && selDg.image) selPath = String(selDg.image).replace(/\\/g, "/");
    describeTarget({run: name, slide: m.slide, image: m.image, size: m.size_emu, figures: figs}, selPath);
    renderTarget({run: name, slide: m.slide});
  }
  draw(); side();

  var sb = d.querySelector("#pd-surya-slide");
  if (sb) sb.addEventListener("click", function () {
    sb.disabled = true;
    var t0 = Date.now();
    note("Surya is looking at slide " + m.slide + "…");
    var job = appJob("surya_slide", {run: name, slides: [m.slide], background: false, confirm: true},
          {timeout: 2 * 3600, isolate: true, label: "pptx_diagrams Surya slide " + m.slide,
           onProgress: function () { note("Surya is looking at slide " + m.slide + "… " + Math.round((Date.now() - t0) / 1000) + " s"); }});
    job.then(function (x) {
      if (!x || !x.ok) { sb.disabled = false; return note((x && (x.error || x._error)) || "Surya failed", true); }
      note("Surya done for slide " + m.slide + " (run " + x.run + ")");
      if (S.anonymous) loadSharedDecks(); else loadRuns();
      go(m.slide);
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
  newView();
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

function showCompare(name, r, slide, reveal) {   // reveal: scroll it into view (a click), not on the run's first paint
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
      showCompare(name, r, slide, reveal);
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
  if (reveal) host.scrollIntoView({block: "nearest"});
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

// ---------------------------------------------------------------- the Describe panel (right sidebar, for anyone)
// Image to text by the vision model (pptx_diagrams.explain_image: no tools, only the run's own pictures, answers cached
// per image + prompt + backend, anonymous calls rate limited on the server). On a slide map the panel offers the WHOLE
// slide and each grouped FIGURE (a region's transformed image) as separate targets: a figure on its own reads better
// than the same figure inside a busy slide. "Describe all" does the whole slide, then each figure, one after the
// other. The instruction (system prompt) and the backend (kiro by default) are set in the panel and kept per browser.
// the server default (core._DESCRIBE_PROMPT - test_describe_eval keeps them equal): three machine-readable sections
var DESC_DEFAULT_PROMPT = "Convert this image (a presentation slide or one diagram from it) into machine-readable text, so that a program or another model can understand its full content WITHOUT the image. Copy every text exactly as written. Never invent an element, label or connection that is not visible; mark what you cannot read as [unreadable]. Answer with exactly these three sections, in this order, and nothing else:\n## PlantUML\nOne @startuml ... @enduml block modelling the content: every box / node / participant with its exact label in quotes, every connection with its direction (-->) and its label, containment as package / rectangle / frame, a sequence as participants and messages in order. Slide text that is not part of a diagram goes into a note.\n## ASCII art\nA plain-ASCII drawing in a ``` block (at most 100 columns) that keeps the layout: relative positions, containment, arrows (-->, <--, |, v) and the labels.\n## Description\nAn in-depth, structured description: the title and all text verbatim (bullets as a list); every element with its label, position and the visual cues that carry meaning (colour, crossed out, dashed, highlighted); every relation as 'A -> B: label'; then what the image conveys, in two or three sentences.";
var DESC_OLD_PROMPTS = ["Describe this image in clear plain text for someone who cannot see it: what it shows, its parts and labels, and how they connect or flow. Only what is visible; no speculation."];   // a saved former default follows the new one
var DESC_LS = "pptx_diagrams-describe";
var DESC = {host: null, items: [], sel: 0, busy: false, log: {}, settings: null};

function descSettings() {
  if (!DESC.settings) {
    var s = {};
    try { s = JSON.parse(localStorage.getItem(DESC_LS) || "{}") || {}; } catch (e) { s = {}; }
    DESC.settings = {prompt: typeof s.prompt === "string" && s.prompt.trim() && DESC_OLD_PROMPTS.indexOf(s.prompt) < 0
                       ? s.prompt : DESC_DEFAULT_PROMPT,
                     backend: s.backend === "auto" ? "auto" : "kiro"};
  }
  return DESC.settings;
}

function descSaveSettings() {
  try { localStorage.setItem(DESC_LS, JSON.stringify(DESC.settings)); } catch (e) { /* optional */ }
}

function descKey(t) { return t.run + "|" + t.path; }

// t: one image {run, path, label}; or a slide {run, slide, image, figures: [{path, label}]} -> whole slide + figures
function describeTarget(t, selPath) {
  var items = !t ? [] : t.figures ? [{run: t.run, path: t.image, label: "Whole slide " + t.slide, whole: true, size: t.size,
                                      slide: t.slide}]
    .filter(function (x) { return x.path; })
    .concat(t.figures.map(function (f) { return {run: t.run, path: f.path, label: f.label, box: f.box, size: t.size}; })) : [t];
  var same = items.length === DESC.items.length && items.every(function (x, i) { return descKey(x) === descKey(DESC.items[i]); });
  var sel = selPath ? Math.max(0, items.map(function (x) { return x.path; }).indexOf(selPath)) : (same ? DESC.sel : 0);
  if (same) { if (sel !== DESC.sel) { DESC.sel = sel; renderDescribe(); } return; }
  DESC.items = items; DESC.sel = sel; renderDescribe();
}

function descLatest(item) {                    // the newest plain description (not a question) of an item, or null
  var l = (item && DESC.log[descKey(item)]) || [];
  for (var i = l.length - 1; i >= 0; i--) if (!l[i].q && (l[i].a || l[i].err || l[i].a == null)) return l[i];
  return null;
}

function descText(e) { return esc(e.a).replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>"); }

function descBoxHtml(f, size, on) {            // a figure's region outlined on the slide picture (EMU -> %)
  var b = f && f.box, s = size;
  if (!b || !s || !s[0] || !s[1]) return "";
  return '<span class="pd-desc-box' + (on ? " on" : "") + '" title="' + esc(f.label) + '" style="left:' + (100 * b[0] / s[0]) +
    "%;top:" + (100 * b[1] / s[1]) + "%;width:" + (100 * (b[2] - b[0]) / s[0]) + "%;height:" + (100 * (b[3] - b[1]) / s[1]) + '%"></span>';
}

function descEntryHtml(e) {                    // one answer: thinking / error / the text (+ backend, cache)
  if (e.a == null && !e.err) return '<div class="pd-desc-busy">Describing…</div>';
  if (e.err) return '<div class="pd-desc-err">' + esc(e.err) + "</div>";
  return '<div class="pd-desc-a">' + descText(e) + '</div><div class="pd-desc-meta">' + esc(e.backend || "") +
    (e.cached ? " · from cache" : "") + "</div>";
}

// One image as a card: a head (title + its Describe button), the picture (a slide: its figures outlined) and the text.
// opts: {main, pick (index to select on the title), small (a list thumbnail), outline (the figure to outline on a slide)}
function descCardHtml(item, i, opts) {
  var last = descLatest(item), log = DESC.log[descKey(item)] || [];
  var title = opts.pick != null ? '<button type="button" class="pd-link" data-pick="' + opts.pick + '">' + esc(item.label) + "</button>"
                                : '<span class="pd-dcard-t">' + esc(item.label) + "</span>";
  var boxes = item.whole ? (opts.outline ? descBoxHtml(opts.outline, item.size, true)
                                         : DESC.items.slice(1).map(function (f) { return descBoxHtml(f, item.size); }).join("")) : "";
  var body = opts.main ? log.map(function (e) {
    return '<div class="pd-desc-e">' + (e.q ? '<div class="pd-desc-q">' + esc(e.q) + "</div>" : "") + descEntryHtml(e) + "</div>";
  }).join("") : (last ? descEntryHtml(last) : "");
  return '<section class="pd-dcard' + (opts.main ? " main" : "") + (opts.small ? " small" : "") + '">' +
    '<div class="pd-dcard-h">' + title + '<button type="button" class="pd-btn' + (opts.main ? " primary" : "") +
    '" data-go="' + i + '"' + (DESC.busy ? " disabled" : "") + ">" + (last && last.a ? "Describe again" : "Describe") + "</button></div>" +
    '<div class="pd-desc-fig"><img data-i="' + i + '" alt="' + esc(item.label) + '" title="Double-click: the full image">' + boxes + "</div>" +
    (body ? '<div class="pd-dcard-b"' + (opts.main ? ' id="pd-desc-log" aria-live="polite"' : "") + ">" + body + "</div>"
          : '<div class="pd-desc-none">Not described yet.</div>') +
    (opts.main ? '<form class="pd-desc-ask" id="pd-desc-ask"><input id="pd-desc-q" maxlength="300" autocomplete="off" ' +
      'placeholder="Ask about this image…" aria-label="Question about ' + esc(item.label) + '">' +
      '<button class="pd-btn" type="submit"' + (DESC.busy ? " disabled" : "") + ">Ask</button></form>" : "") + "</section>";
}

function renderDescribe() {
  var h = DESC.host, cfg = descSettings();
  if (!h) return;
  if (!DESC.items.length) {
    h.innerHTML = '<div class="pd-desc"><div class="pd-desc-none">Open a slide, or click a diagram image: the figure and ' +
      "its whole slide are described here in text - each on its own, to compare.</div></div>";
    return;
  }
  var t = DESC.items[DESC.sel] || DESC.items[0], whole = DESC.items[0].whole ? DESC.items[0] : null;
  var html = '<div class="pd-desc">';
  if (DESC.items.length > 1) {
    html += '<div class="pd-desc-bar"><div class="pd-desc-targets" role="radiogroup" aria-label="What to describe">' +
      DESC.items.map(function (x, i) {
        var done = descLatest(x) && descLatest(x).a;
        return '<button type="button" role="radio" class="pd-seg' + (i === DESC.sel ? " on" : "") + '" aria-checked="' +
          (i === DESC.sel) + '" data-pick="' + i + '">' + esc(x.whole ? x.label : x.label.replace(/^Figure /, "")) +
          (done ? ' <span class="pd-seg-ok" aria-label="described">✓</span>' : "") + "</button>";
      }).join("") + '</div><button type="button" class="pd-btn small" id="pd-desc-all" title="The whole slide, then each figure on its own"' +
      (DESC.busy ? " disabled" : "") + ">Describe all</button></div>";
  }
  if (whole) html += descEvalHtml(whole);
  html += descCardHtml(t, DESC.sel, {main: true});
  if (whole && !t.whole) {
    html += '<div class="pd-desc-sub">In its slide - compare</div>' +
      descCardHtml(whole, 0, {pick: 0, outline: t});
  } else if (whole && DESC.items.length > 1) {
    html += '<div class="pd-desc-sub">Each figure on its own - compare</div>' +
      DESC.items.slice(1).map(function (f, j) { return descCardHtml(f, j + 1, {pick: j + 1, small: true}); }).join("");
  }
  html += '<details class="pd-desc-cfg"' + (DESC.cfgOpen ? " open" : "") + '><summary>Model &amp; prompt</summary>' +
    '<label>Backend <select id="pd-desc-backend"><option value="kiro">kiro</option><option value="auto">auto (host priority)</option></select></label>' +
    '<label for="pd-desc-prompt">System prompt (the instruction for every description)</label>' +
    '<textarea id="pd-desc-prompt" rows="6" maxlength="2000"></textarea>' +
    '<div class="pd-kv"><button type="button" class="pd-btn" id="pd-desc-reset">Default prompt</button></div></details></div>';
  h.innerHTML = html;
  h.querySelectorAll(".pd-desc-fig img[data-i]").forEach(function (img) {
    var it = DESC.items[Number(img.getAttribute("data-i"))];
    image(it.run, it.path, img, 640);
    img.addEventListener("dblclick", function () { openFull(it.run, it.path, img); });
  });
  h.querySelectorAll("[data-pick]").forEach(function (b) {
    b.addEventListener("click", function () { DESC.sel = Number(b.getAttribute("data-pick")); renderDescribe(); });
  });
  h.querySelectorAll("[data-go]").forEach(function (b) {
    b.addEventListener("click", function () { askDescribe(DESC.items[Number(b.getAttribute("data-go"))], ""); });
  });
  var all = h.querySelector("#pd-desc-all");
  if (all) all.addEventListener("click", describeAll);
  var ev = h.querySelector("#pd-desc-eval");
  if (ev) ev.addEventListener("click", function () { runDescribeEval(whole); });
  var q = h.querySelector("#pd-desc-q");
  if (q) {
    q.value = DESC.draft || "";
    q.addEventListener("input", function () { DESC.draft = q.value; });
    h.querySelector("#pd-desc-ask").addEventListener("submit", function (e) {
      e.preventDefault();
      if (q.value.trim()) { var text = q.value.trim(); DESC.draft = ""; askDescribe(t, text); }
    });
  }
  var det = h.querySelector(".pd-desc-cfg");
  det.addEventListener("toggle", function () { DESC.cfgOpen = det.open; });
  var be = h.querySelector("#pd-desc-backend"), pr = h.querySelector("#pd-desc-prompt");
  be.value = cfg.backend; pr.value = cfg.prompt;
  be.addEventListener("change", function () { cfg.backend = be.value; descSaveSettings(); });
  pr.addEventListener("change", function () { cfg.prompt = pr.value.trim() || DESC_DEFAULT_PROMPT; descSaveSettings(); });
  h.querySelector("#pd-desc-reset").addEventListener("click", function () {
    cfg.prompt = DESC_DEFAULT_PROMPT; pr.value = cfg.prompt; descSaveSettings();
  });
  var log = h.querySelector("#pd-desc-log");
  if (log) log.scrollTop = log.scrollHeight;
}

// A diagram clicked in the RUN view: the same whole slide + figures targets as on its slide map (that diagram picked).
// The slide's picture: the run's preview, else the one the sidebar already has, else rendered on demand (slide_images).
function describeRunSlide(name, r, slide, path) {
  var figs = (r.diagrams || []).filter(function (x) { return x.slide === slide && x.status === "transformed" && x.image; })
    .map(function (x) { return {path: String(x.image).replace(/\\/g, "/"), label: "Figure " + x.diagram_id, box: x.bbox_emu}; });
  var size = (r.manifest || {}).slide_size_emu;
  var known = ((r.previews || {})[String(slide)] || {}).original || (S.slideImgs[name] || {})[slide];
  var show = function (img) { describeTarget({run: name, slide: slide, image: img, size: size, figures: figs}, path); };
  renderTarget({run: name, slide: slide});
  if (known) return show(known);
  show(null);                                  // the figures at once; the slide joins when its picture is there
  op("slide_images", {run: name, pages: [slide]}).then(function (x) {
    var img = x && x.ok && (x.images || {})[slide];
    if (img) { (S.slideImgs[name] = S.slideImgs[name] || {})[slide] = img; show(img); }
  }).catch(function () { /* the figures stay describable */ });
}

// ---- Compare quality: the whole slide described once vs GROUP-AWARE (the slide's native text + each geometry /
// Surya region described on its own), scored against the slide's own shapes (pptx_diagrams.describe_eval)
DESC.evals = {};

function descEvalHtml(whole) {
  var k = whole.run + "|" + whole.slide, e = DESC.evals[k];
  var head = '<section class="pd-dcard pd-eval"><div class="pd-dcard-h"><span class="pd-dcard-t">Quality: whole slide vs group-aware</span>' +
    '<button type="button" class="pd-btn small" id="pd-desc-eval"' + (e && e.busy ? " disabled" : "") + ">" +
    (e && e.r ? "Run again" : "Compare") + "</button></div>";
  if (!e) return head + '<div class="pd-desc-none">Describes the whole slide once and each group on its own, then counts ' +
    "how much of the slide's own text and connections each text carries.</div></section>";
  if (e.busy) return head + '<div class="pd-desc-busy">Describing and scoring… ' + esc(e.progress || "") + "</div></section>";
  if (e.err) return head + '<div class="pd-desc-err">' + esc(e.err) + "</div></section>";
  var r = e.r, names = {whole: "Whole slide (1 picture)", whole_marked: "Whole slide, groups marked", geometry: "Group-aware · geometry", geometry_crop: "Group-aware · geometry crops",
                        surya: "Group-aware · Surya"};
  var pct = function (x) { return x && x.total ? Math.round(100 * x.recall) + "%" + ' <span class="pd-desc-meta">' + x.found + "/" + x.total + "</span>" : "-"; };
  var order = ["whole", "whole_marked", "geometry", "geometry_crop", "surya"].filter(function (v) { return r.variants[v]; });
  // one row per variant, plus its FIGURES-ONLY score (no native slide text / callouts): the focus effect alone
  var rows = [];
  order.forEach(function (v) {
    var x = r.variants[v];
    rows.push({v: v, name: names[v], sc: x.score, x: x});
    if (x.score_vision) rows.push({v: v, name: names[v] + " · figures only", sc: x.score_vision, x: x, sub: true});
  });
  var best = function (key) {
    var m = -1; rows.forEach(function (w) { var y = w.sc[key]; if (y && y.recall != null && y.recall > m) m = y.recall; });
    return m;
  };
  var cell = function (w, key) {
    var y = w.sc[key], top = y && y.recall != null && y.recall === best(key) && rows.length > 1;
    return "<td" + (top ? ' class="pd-eval-best"' : "") + ">" + pct(y) + "</td>";
  };
  return head + '<table class="pd-eval-t"><thead><tr><th scope="col"></th><th scope="col" title="the slide\'s labelled shapes found in the text">Labels</th>' +
    '<th scope="col" title="labels inside the groups found">In groups</th><th scope="col" title="connectors whose two ends are named on one line">Relations</th>' +
    '<th scope="col" title="PlantUML blocks that pass the PlantUML check">PlantUML</th>' +
    '<th scope="col" title="quoted PlantUML names that are on the slide (the rest is invented)">Not invented</th>' +
    '<th scope="col" title="PlantUML blocks that keep ONE group (not several figures mixed in one diagram)">Separate</th></tr></thead><tbody>' +
    rows.map(function (w) {
      var x = w.x;
      return '<tr' + (w.sub ? ' class="pd-eval-sub"' : "") + '><th scope="row">' + esc(w.name) + (w.sub ? "" : '<div class="pd-desc-meta">' + x.calls + " picture(s)" +
        (x.groups ? " · " + x.groups + " group(s)" : "") + (x.errors && x.errors.length ? " · " + x.errors.length + " failed" : "") + "</div>") + "</th>" +
        cell(w, "labels") + cell(w, "group_labels") + cell(w, "relations") +
        "<td>" + w.sc.plantuml_valid + "/" + w.sc.plantuml_blocks + "</td>" + cell(w, "plantuml_names") + cell(w, "separation") + "</tr>";
    }).join("") + "</tbody></table>" +
    '<div class="pd-desc-meta">' + r.truth.labels + " labelled shapes, " + r.truth.relations + " connections on the slide · " +
    esc(r.backend) + " · " + r.elapsed_s + " s" + (r.prompt_default ? "" : " · custom prompt") + "</div>" +
    order.map(function (v) {
      var x = r.variants[v];
      return '<details class="pd-eval-txt"><summary>' + esc(names[v]) + " - the text" +
        (x.score.missed_labels.length ? " (missed: " + esc(x.score.missed_labels.slice(0, 6).join(", ")) + ")" : "") +
        ((x.score.invented || []).length ? " (invented: " + esc(x.score.invented.slice(0, 6).join(", ")) + ")" : "") +
        "</summary><pre>" + esc(x.text) + "</pre></details>";
    }).join("") + "</section>";
}

function runDescribeEval(whole) {
  var k = whole.run + "|" + whole.slide, cfg = descSettings();
  if (DESC.evals[k] && DESC.evals[k].busy) return;
  var e = DESC.evals[k] = {busy: true}, t0 = Date.now();
  renderDescribe();
  var args = {run: whole.run, slide: whole.slide, backend: cfg.backend};
  if (cfg.prompt && cfg.prompt !== DESC_DEFAULT_PROMPT) args.prompt = cfg.prompt;
  appJob("describe_eval", args, {timeout: 3600, isolate: true, label: "pptx_diagrams describe eval slide " + whole.slide,
    onProgress: function () { e.progress = Math.round((Date.now() - t0) / 1000) + " s"; renderDescribe(); }})
    .then(function (r) { if (r && r.ok && r.variants) e.r = r; else e.err = (r && (r.error || r._error)) || "no result"; },
          function (err) { e.err = String((err && err.message) || err); })
    .then(function () { e.busy = false; renderDescribe(); });
}

function askDescribe(t, q) {                   // -> a promise settled when the answer is in
  if (!t || DESC.busy) return Promise.resolve();
  var cfg = descSettings(), e = {q: q, a: null}, k = descKey(t);
  (DESC.log[k] = DESC.log[k] || []).push(e);
  DESC.busy = true; renderDescribe();
  var args = {run: t.run, path: t.path, question: q, backend: cfg.backend};
  if (cfg.prompt && cfg.prompt !== DESC_DEFAULT_PROMPT) args.prompt = cfg.prompt;
  return op("explain_image", args).then(function (r) {
    if (r && r.ok) { e.a = r.text; e.backend = r.backend; e.cached = r.cached; }
    else e.err = (r && (r.error || r._error)) || "no answer";
  }, function (err) { e.err = String((err && err.message) || err); })
    .then(function () { DESC.busy = false; renderDescribe(); });
}

function describeAll() {                       // the whole slide, then each figure on its own, one after the other
  var items = DESC.items.slice(), i = 0;
  (function next() {
    if (i >= items.length || DESC.items[0] !== items[0]) return;   // done, or another slide opened meanwhile
    var t = items[i++];
    if ((DESC.log[descKey(t)] || []).some(function (e) { return !e.q && e.a; })) return next();
    askDescribe(t, "").then(next);
  })();
}

// ---------------------------------------------------------------- the Rendering tab (right sidebar)
// The open slide rendered by sysdoc (the default here), LibreOffice (documents/libreoffice) and real PowerPoint
// (documents/msoffice on the Windows machine, reading the deck over VFS) side by side - where a renderer goes wrong.
var RENDER = {host: null, run: null, slide: 0, results: {}, busy: {}, heat: {}, reports: {}};

// the issue tracker page next to this one (same origin and base path: /<base>/apps/platform/issue_report/?id=ISS-n)
function issueLink(ref) {
  var base = location.pathname.replace(/apps\/documents\/pptx_diagrams\/.*$/, "");
  return base + "apps/platform/issue_report/?id=" + encodeURIComponent(ref || "");
}

// this page's link to the slide in the Rendering tab (stored with a report so the issue opens the case)
function renderingLink() {
  try {
    var u = new URL(location.href);
    u.searchParams.set("slide", String(RENDER.slide)); u.searchParams.set("tab", "rendering");
    return u.toString();
  } catch (e) { return ""; }
}

function reportRendering() {
  var run = RENDER.run, slide = RENDER.slide, k = run + "|" + slide, n = RENDER.host && RENDER.host.querySelector("#pd-rc-note");
  RENDER.reports[k] = {busy: true}; renderRendering();
  op("report_render", {run: run, slide: slide, note: n ? n.value.trim() : "", page_url: renderingLink(), confirm: true})
    .then(function (r) { RENDER.reports[k] = r && r.ok ? r : {error: (r && (r.error || r._error)) || "report failed"}; },
      function (e) { RENDER.reports[k] = {error: String((e && e.message) || e)}; })
    .then(function () {
      var r = RENDER.reports[k];
      if (r.ok) note((r.existing ? "Already reported as " : "Reported as ") + r.ref + " - open it in Issue Report to work on it.");
      if (RENDER.run === run && RENDER.slide === slide) renderRendering();
    });
}

// the open right-sidebar tab is in the URL (&tab=rendering), so a link opens the slide in the Rendering tab
function setTabParam(tab) {
  try {
    var u = new URL(location.href);
    if (tab) u.searchParams.set("tab", tab); else u.searchParams.delete("tab");
    if (u.toString() !== location.href) history.replaceState(history.state, "", u.toString());
  } catch (e) { /* optional */ }
}
var RENDER_NAMES = {sysdoc: "sysdoc (this app's default)", libreoffice: "LibreOffice", office: "Microsoft PowerPoint (COM)"};

function renderTarget(t) {
  if (RENDER.run === t.run && RENDER.slide === t.slide) return;
  RENDER.run = t.run; RENDER.slide = t.slide;
  renderRendering();
  if (RENDER.host && RENDER.host.offsetParent !== null) runRenderCompare();   // the tab is open: render at once
}

function renderRendering() {
  var h = RENDER.host;
  if (!h) return;
  if (!RENDER.run) { h.innerHTML = '<div class="pd-desc"><div class="pd-desc-none">Open a slide: it is rendered here by sysdoc, ' +
    "LibreOffice and Microsoft PowerPoint, to compare.</div></div>"; return; }
  var k = RENDER.run + "|" + RENDER.slide, r = RENDER.results[k], busy = RENDER.busy[k];
  var html = '<div class="pd-desc"><div class="pd-desc-bar"><span class="pd-dcard-t">Slide ' + esc(RENDER.slide) +
    " - three renderers</span>" + '<button type="button" class="pd-btn small" id="pd-rc-go"' + (busy ? " disabled" : "") + ">" +
    (busy ? "Rendering…" : r ? "Render again" : "Render") + "</button></div>";
  if (!r && !busy) html += '<div class="pd-desc-none">Renders this slide with each renderer (cached per deck; PowerPoint ' +
    "runs on the Windows machine).</div>";
  if (r && !r.ok) html += '<div class="pd-desc-err">' + esc(r.error || r._error || "failed") + "</div>";
  // each renderer's difference to PowerPoint (render_compare's diff): the closest one named, a flagged one marked
  var dif = (r && r.diff) || {}, sc = dif.scores || {};
  if (dif.closest) html += '<div class="pd-desc-meta pd-rc-sum">Closest to PowerPoint: <b>' + esc(RENDER_NAMES[dif.closest] || dif.closest) +
    "</b>" + (Object.keys(sc).some(function (n) { return sc[n].off; }) ? " · red = a renderer that differs in structure" : "") + "</div>";
  else if (r && r.ok && !dif.ref) html += '<div class="pd-desc-meta pd-rc-sum">No PowerPoint picture - no difference scores.</div>';
  // report the case (sysdoc vs PowerPoint) to platform/issue_report: the pictures, scores and this slide's link
  var rs = RENDER.reports[k], canReport = r && r.ok && r.renders && (r.renders.sysdoc || {}).ok && (r.renders.office || {}).ok && !S.anonymous;
  if (canReport) html += '<div class="pd-rc-rep">' + (rs && rs.ok ? '<span class="pd-desc-meta">' + (rs.existing ? "Already reported: " : "Reported: ") +
      '<a href="' + esc(issueLink(rs.ref)) + '" target="_blank" rel="noopener">' + esc(rs.ref) + "</a>" + (rs.host && rs.host !== "here" ? " (on " + esc(rs.host) + ")" : "") + "</span>"
    : '<input type="text" id="pd-rc-note" class="pd-rc-note" placeholder="What is wrong (optional)" aria-label="What is wrong (optional)">' +
      '<button type="button" class="pd-btn small" id="pd-rc-report"' + (rs && rs.busy ? " disabled" : "") +
      ' title="File this slide as a rendering issue (sysdoc vs PowerPoint) with the pictures attached">' + (rs && rs.busy ? "Reporting…" : "Report issue") + "</button>" +
      (rs && rs.error ? '<span class="pd-desc-err">' + esc(rs.error) + "</span>" : "")) + "</div>";
  ["sysdoc", "libreoffice", "office"].forEach(function (n) {
    var x = r && r.renders && r.renders[n], s = sc[n], heatOn = RENDER.heat[n] && s && s.heat_b64;
    var badge = s && s.area != null ? '<span class="pd-rc-score' + (s.off ? " off" : " ok") + '" title="Share of the slide that differs ' +
      "from PowerPoint in structure (boxes, fills, text blocks; font differences ignored) - mean pixel difference " +
      (s.mean * 100).toFixed(1) + '%">' + (s.off ? "differs " : "close ") + (s.area * 100).toFixed(1) + "%</span>"
      : n === dif.ref ? '<span class="pd-rc-score ok" title="The other renderers are scored against this picture">reference</span>' : "";
    var tools = s && s.heat_b64 ? '<button type="button" class="pd-btn small" data-heat="' + n + '" aria-pressed="' + (heatOn ? "true" : "false") +
      '" title="Show where it differs from PowerPoint">' + (heatOn ? "Picture" : "Differences") + "</button>" : "";
    var sel = $("#pd-renderer"), inUse = sel && sel.value === n;
    if (x && x.ok && sel) tools += '<button type="button" class="pd-btn small" data-use="' + n + '"' +
      (inUse ? ' disabled title="The renderer used for processing"' : ' title="Process the next runs with this renderer"') + ">" +
      (inUse ? "In use" : "Use") + "</button>";
    html += '<section class="pd-dcard"><div class="pd-dcard-h"><span class="pd-dcard-t">' + esc(RENDER_NAMES[n]) +
      (dif.closest === n ? " ★" : "") + "</span>" + badge +
      '<span class="pd-desc-meta">' + (x && x.ok ? (x.cached ? "cached" : (x.ms / 1000).toFixed(1) + " s") : "") + "</span>" + tools + "</div>" +
      (!x ? '<div class="pd-desc-busy">' + (busy ? "rendering…" : "") + "</div>"
        : x.ok ? '<div class="pd-desc-fig"><img data-r="' + n + '" alt="slide ' + esc(RENDER.slide) + " rendered by " + esc(RENDER_NAMES[n]) +
                 (heatOn ? ", differences to PowerPoint in red" : "") + '" title="Double-click: full size" src="data:image/png;base64,' +
                 (heatOn ? s.heat_b64 : x.png_b64) + '"></div>'
        : '<div class="pd-desc-err">' + esc(x.error || x._error || "failed") + "</div>") + "</section>";
  });
  h.innerHTML = html + "</div>";
  h.querySelector("#pd-rc-go").addEventListener("click", function () { runRenderCompare(true); });
  var rep = h.querySelector("#pd-rc-report");
  if (rep) rep.addEventListener("click", function () { reportRendering(); });
  h.querySelectorAll("button[data-heat]").forEach(function (b) {
    b.addEventListener("click", function () { var n = b.getAttribute("data-heat"); RENDER.heat[n] = !RENDER.heat[n]; renderRendering(); });
  });
  h.querySelectorAll("button[data-use]").forEach(function (b) {
    b.addEventListener("click", function () {
      var sel = $("#pd-renderer"), n = b.getAttribute("data-use");
      if (!sel) return;
      sel.value = n; sel.dispatchEvent(new Event("change", {bubbles: true}));
      note("Renderer for the next processing: " + (RENDER_NAMES[n] || n) + " - process the deck again to use it.");
      renderRendering();
    });
  });
  h.querySelectorAll("img[data-r]").forEach(function (img) {
    img.addEventListener("dblclick", function () {
      var w = window.open("", "_blank");
      fetch(img.src).then(function (x) { return x.blob(); }).then(function (b) { if (w) w.location.href = URL.createObjectURL(b); });
    });
  });
}

function runRenderCompare(force) {
  var run = RENDER.run, slide = RENDER.slide, k = run + "|" + slide;
  if (!run || RENDER.busy[k] || (RENDER.results[k] && !force)) return;
  RENDER.busy[k] = true; renderRendering();
  op("render_compare", {run: run, slide: slide}).then(function (r) { RENDER.results[k] = r || {ok: false, error: "no reply"}; },
    function (e) { RENDER.results[k] = {ok: false, error: String((e && e.message) || e)}; })
    .then(function () { RENDER.busy[k] = false; if (RENDER.run === run && RENDER.slide === slide) renderRendering(); });
}

window.AppUIReady.then(function () {
  S.app = AppUI.createApp({
    id: "documents-pptx-diagrams",
    title: "PPTX Diagrams",
    // the shared AppUI left sidebar: collapsible sections - the decks (files) and the open run's slides
    leftSidebar: {width: 300, tabs: [{id: "nav", label: "Decks", type: "sections", config: {
      storageKey: "pptx_diagrams-left", hashRouting: false,
      sections: [
        // the deck list: signed in, every run; without sign-in, the decks of folders shared for listing (shared_decks)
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
    // the Describe panel: the selected image in text (and questions about it), for anyone who can open the run
    rightSidebar: {width: 340, title: "Describe", tabs: [{id: "describe", label: "Describe", active: true,
      render: function (h) {
        // the panel's OWN element: the shell may move the page's sidebar content into a tab (a manifest sidebar
        // joins the right side), so writing into the region itself wiped that tab host - and Describe vanished
        var box = document.createElement("div");
        box.className = "pd-desc-host";
        h.appendChild(box);
        DESC.host = box; renderDescribe();
      }},
      {id: "rendering", label: "Rendering", render: function (h) {
        var box = document.createElement("div");
        box.className = "pd-desc-host";
        h.appendChild(box);
        RENDER.host = box; renderRendering();
        if (RENDER.run) setTimeout(function () { if (box.offsetParent !== null) runRenderCompare(); }, 0);
      }}]},
    statusbar: {},
  });
  function wire() {
    if (!S.root || !S.filesHost) { setTimeout(wire, 20); return; }
    // the right sidebar's tab <-> &tab= in the URL: a link with tab=rendering opens the Rendering tab
    try {
      if (new URLSearchParams(location.search).get("tab") === "rendering") (function open(n) {
        // the full shell: sidebars.activate(position, id) (activateSidebarTab on the AppUI app object); the
        // portable shim: activateRightTab(id)
        var a = S.app || {};
        var ok = a.sidebars && a.sidebars.activate ? a.sidebars.activate("right", "rendering")
          : a.activateSidebarTab ? a.activateSidebarTab("right", "rendering")
          : a.activateRightTab ? a.activateRightTab("rendering") : false;
        if (!ok && n < 20) setTimeout(function () { open(n + 1); }, 100);
      })(0);
    } catch (e) { /* optional */ }
    var right = document.getElementById("app-right");
    if (right) right.addEventListener("click", function (ev) {
      var t = ev.target && ev.target.closest && ev.target.closest('[role="tab"]');
      if (!t) return;
      var label = (t.textContent || "").trim();
      if (label === "Rendering") setTabParam("rendering"); else if (label === "Describe") setTabParam("");
    });
    // the shared Layers sidebar (manifest sidebars_shown, mounted by the AppUI shell): a picked VFS deck / folder
    // becomes the source. The page used to mount it again itself - two sidebars, each writing its layer to the URL.
    if (window.AppUIHostHooks) AppUIHostHooks.register("pptx_diagrams.layers", {onSelect: function (sel) {
      if (!sel || sel.action !== "use" || sel.layer !== "vfs") return;
      $("#pd-src").value = sel.uri;
      if (/\.pptx$/i.test(sel.uri)) inspect(); else processFolder();
    }});
    $("#pd-browse").addEventListener("click", browse);
    $("#pd-browse-dir").addEventListener("click", browseFolder);
    $("#pd-folder").addEventListener("click", processFolder);
    $("#pd-inspect").addEventListener("click", inspect);
    $("#pd-process").addEventListener("click", process);
    $("#pd-src").addEventListener("keydown", function (e) { if (e.key === "Enter") inspect(); });
    pageOpen();
  }
  wire();
}).catch(function (e) {
  (log.error || console.error).call(log, "AppUI failed to load", e);
  document.getElementById("app-content-body").innerHTML =
    '<div style="padding:18px">AppUI failed to load: ' + esc(e) + "</div>";
});
