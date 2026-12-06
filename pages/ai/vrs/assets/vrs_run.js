/* ai/vrs - the page side of the BACKEND-orchestrated fan-out (VRS_TODO #16 UI, #4/#5 streaming UI).
 *
 * Several ticked collections are asked with ONE ai/vrs.ask_many call (orchestrate + stream + synthesize, named by a run_id);
 * while it runs the page polls ai/vrs.run_status for the per-collection state, each collection's growing partial answer
 * and the streamed summary, and steers the run with ai/vrs.run_control (stop one collection, retry one, stop all = keep the
 * answers that arrived and summarize them). AppUIRetrievalChat takes it as `orchestrator` + `rowActions`:
 *
 *   AppUIRetrievalChat.create({... VrsRun.options(t) ...})        // t(key, params): optional UI-string translator
 *   VrsRun.start(targets, text, {language, convo, onRun}) · VrsRun.poll(runId, state) · VrsRun.control(runId, action, uri)
 * Contract: apps/ai/vrs/VRS.md (run_status / run_control). A structured request (Form-a-request) keeps the per-ask path.
 */
(function () {
  "use strict";
  if (window.VrsRun) return;
  var APP = "ai/vrs";
  function op(name, body) {
    return fetch("/v1/apps/" + APP + "/" + name, { method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) })
      .then(function (r) { return r.json().catch(function () { return { ok: false, _error: "HTTP " + r.status }; }); })
      .catch(function (e) { return { ok: false, _error: String(e && e.message || e) }; });
  }
  function newId() { return "r" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

  function start(targets, text, o) {
    o = o || {};
    var runId = newId(), args = { uris: targets.map(function (c) { return c.uri; }), question: text, synthesize: true,
      orchestrate: true, stream: true, run_id: runId };
    if (o.language) args.language = o.language;
    if (o.convo && Object.keys(o.convo).length) args.conversation_ids = o.convo;
    if (o.onRun) { try { o.onRun(runId); } catch (e) { /* caller hook */ } }
    return op("ask_many", args).then(function (r) {
      if (!r || r.ok === false && !(r.answers || []).length) return { ok: false, _error: (r && (r._error || r.error)) || "ask failed", run_id: runId, answers: [] };
      var s = r.synthesis || {};
      return { ok: !!r.ok, run_id: runId, answers: r.answers || [], summary: s, _error: r._error };
    });
  }
  // run_status: rows + partial answers + the summary so far (only the new text of it comes back: since / tail)
  function poll(runId, st) {
    st = st || {}; st.acc = st.acc || "";
    var q = { run_id: runId, partials: true };
    if (st.acc) { q.since = st.acc.length; q.tail = st.acc.slice(-32); }
    return op("run_status", q).then(function (r) {
      if (!r || !r.ok) return null;
      if (typeof r.summary_delta === "string" && r.summary_delta) st.acc += r.summary_delta;
      else if (typeof r.summary_partial === "string" && r.summary_partial.length >= st.acc.length) st.acc = r.summary_partial;
      return { rows: r.collections || [], phase: r.phase, state: r.state, summary: st.acc, stop_reason: r.stop_reason };
    });
  }
  function control(runId, action, uri) {
    var a = { run_id: runId, action: action, confirm: true };
    if (uri) a.uri = uri;
    return op("run_control", a).then(function (r) {
      if (window.VrsPage && r && (r.ok === false || r.ignored)) window.VrsPage.status("Run: " + (r._error || r.error || r.ignored));
      return r;
    });
  }
  // Retry on a failed / stopped row; the label comes from the optional translator
  function rowActions(t) {
    return function (row, i, ctx) {
      if (row.state !== "err" || !ctx || !ctx.runId) return [];
      return [{ label: ctx.compact ? "\u21bb" : (t ? t("rc.retry") : "Retry"), title: "Ask this collection again",
        run: function () { control(ctx.runId, "retry_collection", row.uri); } }];
    };
  }
  function options(t) {
    return { orchestrator: { start: start, poll: poll, control: control, enabled: function () { return window.VrsRun.available(); } }, rowActions: rowActions(t && function (k) { var v = t(k); return v === k ? "Retry" : v; }) };
  }
  // does this host have the run ops? (a host without them - a stub, an old server - keeps the per-collection ask path)
  var avail = null;
  function flagOn() {                  // ?orchestrate=0 or localStorage vrs.orchestrate=0 keeps the per-collection ask path (debugging, tests)
    try { if (new URLSearchParams(location.search).get("orchestrate") === "0" || localStorage.getItem("vrs.orchestrate") === "0") return false; } catch (e) { /* default on */ }
    return true;
  }
  op("run_status", { run_id: "__probe__" }).then(function (r) { avail = !!(r && r.category === "not_found"); }, function () { avail = false; });
  window.VrsRun = { start: start, poll: poll, control: control, rowActions: rowActions, options: options, available: function () { return avail === true && flagOn(); } };
})();
