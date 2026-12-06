// Download dispatch and non-overlapping job event drains.
(function (global) {
  "use strict";
  function create(deps) {
    var api = deps.api, esc = deps.esc, switchTab = deps.switchTab;
// =================================================== streaming job tailer ==
// Poll a *_events drain op until done, rendering a progress log into `logEl`.
function tailJob(eventsOp, jid, logEl, fmt) {
  var after = 0, lines = ["job " + jid + " started"], poller;
  logEl.textContent = lines.join("\n");
  poller = deps.polling.create(async function (request) {
    var ev = await api(eventsOp, { job_id: jid, after: after });
    if (request.signal.aborted || !logEl.isConnected) return;
    if (!ev.ok) { lines.push(ev._error || "event drain error"); logEl.textContent = lines.join("\n");
      poller.stop(); return; }
    (ev.events || []).forEach(function (e) { lines.push(fmt(e)); });
    after = ev.next != null ? ev.next : after;
    logEl.textContent = lines.join("\n");
    logEl.scrollTop = logEl.scrollHeight;
    if (ev.done) { poller.stop(); }
  }, 1200, { pauseOnHidden: false, stopWhen: function () { return !logEl.isConnected; } });
  poller.start();
}

function fmtEvent(e) {
  if (e.type === "progress" && e.current != null) {
    return "[" + e.current + "/" + e.total + "] " + (e.spec || e.tdoc || e.file || "") +
      (e.version ? " v" + e.version : "") +
      (e.success === false ? " (failed: " + (e.error||"") + ")" : e.skipped ? " (skipped)" : "");
  }
  if (e.type === "done") {
    return "[done] downloaded " + (e.downloaded != null ? e.downloaded : e.processed) +
      "/" + (e.total != null ? e.total : "?") +
      (e.skipped != null ? ", skipped " + e.skipped : "") +
      (e.failed != null ? ", failed " + e.failed : "") +
      (e.folder ? "\n→ " + e.folder : "");
  }
  return "[" + (e.type || "?") + "] " + (e.message || e.file || JSON.stringify(e));
}

async function downloadSeries(series) {
  switchTab("specs");
  var det = deps.getContent().querySelector("#g-spec-detail");
  det.innerHTML = '<div class="g-h">Downloading series ' + esc(series) + ' (latest version of each spec)</div>' +
    '<pre class="g-log" id="g-dl-log">starting…</pre>';
  var logEl = det.querySelector("#g-dl-log");
  var r = await api("specs.download_series", { series: series, latest_only: true, confirm: true });
  if (!r.ok || !r.job_id) { logEl.textContent = r._error || "download failed to start"; return; }
  tailJob("specs.download_series_events", r.job_id, logEl, fmtEvent);
}

    return { downloadSeries: downloadSeries };
  }
  global.ThreeGppDownloads = { create: create };
})(window);
