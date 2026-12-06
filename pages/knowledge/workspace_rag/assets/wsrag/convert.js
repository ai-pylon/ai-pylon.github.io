// "Convert / Rebuild…": convert the workspace's Office/PDF documents to text
// twins (documents/sysdoc_converter via workspace_rag.convert) — which makes them
// searchable WITHOUT an index — and optionally rebuild the search index after.
// The user chooses whether already-converted files are kept as they are or
// converted again and overwritten.
import { opCall, api, note, toast, vecs } from "./utils.js";
import { runIndex, setBusy, showJob, pollJob } from "./indexing.js";
import { APP, WR, S, els } from "./state.js";

function plan(ws, mode) {
  return api("convert", { workspace: ws, mode: mode }).then(function (r) {
    if (r && r.dry_run) return r.dry_run;
    throw new Error((r && r._error) || "could not plan the conversion");
  });
}

function chooseOptions(ws, d) {
  var fresh = d.documents - d.converted_already;
  var hasIndex = vecs(S.status) > 0;
  var fields = [
    { name: "mode", type: "select", label: "Converted documents (.md / .htm twins)",
      options: [
        { v: "keep", l: d.converted_already
            ? "Keep the " + d.converted_already + " converted file(s) as they are — convert only the " + fresh + " new"
            : "Convert the " + fresh + " document(s)" },
        { v: "overwrite", l: "Convert all " + d.documents + " again and overwrite" },
        { v: "none", l: "Don't convert anything" },
      ],
      default: fresh ? "keep" : "none" },
    { name: "reindex", type: "checkbox", default: hasIndex,
      label: "Then rebuild the search index (needed for meaning-based search; slower)" },
  ];
  var text = d.documents
    ? d.documents + " Office/PDF document(s) in “" + ws + "” · " + d.converted_already + " already converted. "
      + "Converted text is searchable right away, even without an index."
    : "“" + ws + "” has no Office/PDF documents to convert.";
  if (window.AppUIDialog && AppUIDialog.form) {
    return new Promise(function (resolve) {
      var done = false;
      var overlay = AppUIDialog.form({
        title: "Convert / rebuild “" + ws + "”", note: text, fields: fields,
        submitLabel: "Start", width: "460px",
        onSubmit: function (v) { done = true; resolve(v); },
        onClose: function () { if (!done) resolve(null); },
      });
      if (!overlay) resolve(null);
    });
  }
  // No dialog component: convert the new documents only (the safe default).
  return Promise.resolve(window.confirm(text + "\n\nConvert the new documents now?")
    ? { mode: fresh ? "keep" : "none", reindex: false } : null);
}

function runConvert(ws, mode, todo) {
  showJob(ws, "Converting", todo + " document(s) → text", "documents of");
  return opCall(WR, "submit", {
    kind: "op", app: APP, op: "workspace_rag.convert",
    args: { workspace: ws, mode: mode, confirm: true },
    label: "workspace_rag.convert " + ws, timeout: 4 * 3600, confirm: true,
  }).then(function (sub) {
    var jid = sub && sub.job && sub.job.id;
    if (!sub || !sub.ok || !jid) throw new Error((sub && sub._error) || "could not start the conversion");
    return pollJob(jid, ws);
  }).then(function (job) {
    els.job.hidden = true;
    var r = (job && job.op_result) || {};
    if (!r.ok) throw new Error(r._error || (job && job.error) || "conversion failed");
    var bits = [(r.converted || 0) + " converted"];
    if (r.skipped) bits.push(r.skipped + " unchanged");
    if (r.failed_count) bits.push(r.failed_count + " failed");
    note("“" + ws + "”: " + bits.join(" · ") + " — the text is searchable now.", r.failed_count ? "" : "ok");
    if (r.failed_count && r.failed && r.failed.length) {
      toast("warn", r.failed_count + " document(s) could not be converted (first: "
        + r.failed[0].rel + " — " + r.failed[0].error + ").");
    }
    return r;
  });
}

export function openConvert() {
  if (S.busy || !S.ws) { if (!S.ws) note("Pick a workspace first.", "err"); return; }
  var ws = S.ws;
  setBusy(true);
  note("Looking for Office/PDF documents…");
  plan(ws, "keep").then(function (d) {
    note("");
    setBusy(false);
    return chooseOptions(ws, d).then(function (v) {
      if (!v) { note("Cancelled.", ""); return; }
      var todo = v.mode === "overwrite" ? d.documents : (v.mode === "keep" ? d.documents - d.converted_already : 0);
      var step = todo > 0
        ? (setBusy(true), runConvert(ws, v.mode, todo).catch(function (e) {
            els.job.hidden = true;
            note("Conversion failed: " + ((e && e.message) || e), "err");
          }).then(function () { setBusy(false); }))
        : Promise.resolve();
      return step.then(function () {
        if (v.reindex) runIndex("reindex", { skipConfirm: true });
      });
    });
  }).catch(function (e) {
    setBusy(false);
    note("Convert failed: " + ((e && e.message) || e), "err");
  });
}
