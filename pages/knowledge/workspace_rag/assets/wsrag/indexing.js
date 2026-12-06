import { esc, opCall, api, note, toast, ask, vecs } from "./utils.js";
import { selectWorkspace, renderScope } from "./workspaces.js";
import { refreshStale } from "./monitor.js";
import { APP, WR, S, els } from "./state.js";

  export function planText(d) {
    return d.to_ingest + " to index · " + d.unchanged + " unchanged · " + d.to_remove + " to remove";
  }

  // kind: "index" (incremental update) | "reindex" (full rebuild). Dry-run first
  // (cheap: one walk) to show the plan, then run as ONE background job.
  // opts.skipConfirm: the caller already asked (the Convert / Rebuild dialog).
  export function runIndex(kind, opts) {
    opts = opts || {};
    if (S.busy || !S.ws) { if (!S.ws) note("Pick a workspace first.", "err"); return; }
    var ws = S.ws, args = { workspace: ws, convert_office: els.office.checked };
    setBusy(true);
    note("Checking what changed…");
    api(kind, args).then(function (pre) {
      var d = pre && pre.dry_run;
      if (!d) throw new Error((pre && pre._error) || "could not plan the index run");
      if (d.problem) throw new Error(d.problem);
      if (kind === "index" && !d.to_ingest && !d.to_remove && vecs(S.status) > 0) {
        note("Index is up to date (" + d.unchanged + " documents unchanged).", "ok");
        return null;
      }
      var q = null;
      if (kind === "reindex" && !opts.skipConfirm) {
        q = ask("Rebuild the index of “" + ws + "” from scratch?\n\nAll " + d.documents
          + " documents are re-read and re-converted. The current index stays searchable "
          + "while this runs; text that did not change keeps its vectors.",
          { title: "Rebuild index", confirmText: "Rebuild" });
      } else if (d.large) {
        q = ask(d.to_ingest + " documents need indexing — this can take a long time.\n\n"
          + "It runs in the background and you can keep searching meanwhile.",
          { title: "Large update", confirmText: "Index " + d.to_ingest + " documents" });
      }
      return (q || Promise.resolve(true)).then(function (go) {
        if (!go) { note("Cancelled.", ""); return null; }
        if (d.link_errors && d.link_errors.length) {
          toast("warn", "Linked repo not reachable: " + d.link_errors.map(function (e) { return e.link; }).join(", "));
        }
        args.confirm = true;
        showJob(ws, kind === "reindex" ? "Rebuilding" : "Updating", planText(d));
        return opCall(WR, "submit", {
          kind: "op", app: APP, op: "workspace_rag." + kind, args: args,
          label: "workspace_rag." + kind + " " + ws, timeout: 4 * 3600, confirm: true,
        }).then(function (sub) {
          var jid = sub && sub.job && sub.job.id;
          if (!sub || !sub.ok || !jid) throw new Error((sub && sub._error) || "could not start the index job");
          return pollJob(jid, ws);
        }).then(function (job) { finishIndex(ws, job); });
      });
    }).catch(function (e) {
      els.job.hidden = true;
      note("Index failed: " + ((e && e.message) || e), "err");
    }).then(function () { setBusy(false); });
  }

  export function setBusy(b) {
    S.busy = b;
    els.update.disabled = b;
    els.rebuild.disabled = b;
  }

  // noun: what is being worked on (default "index of"); a non-index job (the
  // conversion) gets no Cancel button — cancel_index only stops index runs.
  export function showJob(ws, verb, detail, noun) {
    els.job.hidden = false;
    els.job.innerHTML = '<div class="wr-job-head"><span>' + esc(verb) + ' ' + esc(noun || "index of") + ' <b>' + esc(ws) + '</b></span>'
      + (noun ? '' : '<button type="button" id="wr-job-cancel" class="wr-btn wr-job-cancel" title="Stop this index run at the next safe point; the previous index is kept.">Cancel</button>') + '</div>'
      + '<div class="wr-job-phase" id="wr-job-phase">' + esc(detail || "starting…") + '</div>'
      + '<div class="wr-job-bar"><div class="wr-job-fill indeterminate" id="wr-job-fill"></div></div>';
    var cb = document.getElementById("wr-job-cancel");
    if (cb) cb.addEventListener("click", function () { cancelIndex(ws, cb); });
  }

  // Cooperative cancel (#11): ask the server to stop the running index at the
  // next window boundary (workspace_rag.cancel_index). The run itself ends via
  // the normal poll/watch loop (job → cancelled, or status.indexing clears), so
  // this only flips the flag + reflects it in the UI.
  export function cancelIndex(ws, btn) {
    if (btn) { btn.disabled = true; btn.textContent = "Cancelling…"; }
    api("cancel_index", { workspace: ws }).then(function (r) {
      var phase = document.getElementById("wr-job-phase");
      if (r && r.ok && r.was_running) {
        if (phase) phase.textContent = "cancelling — stopping at the next window…";
      } else {
        if (btn) { btn.disabled = false; btn.textContent = "Cancel"; }
        note((r && r.note) || "no index run is in progress to cancel", "");
      }
    }).catch(function (e) {
      if (btn) { btn.disabled = false; btn.textContent = "Cancel"; }
      toast("warn", "Could not cancel: " + ((e && e.message) || e));
    });
  }

  // #19: autoindex (index-follows-files) toggle + status. The op is opt-in +
  // confirm-gated; status is a cheap poll of the subscriber's snapshot.
  export function renderProgress(st) {
    var phase = document.getElementById("wr-job-phase");
    var fill = document.getElementById("wr-job-fill");
    if (!phase || !fill || !st) return;
    var p = st.progress || {};
    var text = p.phase || "working";
    if (p.phase === "ingesting" && p.total) {
      fill.classList.remove("indeterminate");
      fill.style.width = Math.round(100 * (p.done || 0) / p.total) + "%";
      text = "reading documents " + (p.done || 0) + " / " + p.total
        + (p.failed ? " · " + p.failed + " failed" : "")
        + (p.current ? " · " + p.current : "");
    } else {
      fill.style.width = "";
      fill.classList.add("indeterminate");
      if (p.phase === "embedding") text = "embedding · " + vecs(st) + " vectors so far";
    }
    phase.textContent = text;
  }

  export function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  export function pollJob(jobId, ws) {
    var deadline = Date.now() + 4 * 3600 * 1000;
    // ROUND3 #9: long-poll the job (wait returns at completion or after 3 s),
    // then read status so the progress shown is fresh.
    function tick() {
      if (Date.now() > deadline) return { status: "error", error: "timed out waiting for the index job" };
      var job = null;
      return opCall(WR, "wait", { job_id: jobId, timeout_s: 3 }).then(function (w) {
        job = w && w.ok && w.job;
        if (!(w && w.ok)) return sleep(2000).then(function () { return null; });
        return api("status", { workspace: ws });
      }).then(function (st) {
        if (st && st.ok) renderProgress(st);
        if (job && (job.status === "done" || job.status === "error" || job.status === "cancelled")) return job;
        return tick();
      });
    }
    return tick();
  }

  // An index run started elsewhere (another tab, the assistant, a reload):
  // follow it through the status op until it finishes.
  export function watchIndexing(ws) {
    if (S.busy) return;
    setBusy(true);
    showJob(ws, "Updating", "in progress…");
    (function tick() {
      sleep(2000).then(function () { return api("status", { workspace: ws }); }).then(function (st) {
        if (S.ws !== ws) { els.job.hidden = true; setBusy(false); return; }
        if (st && st.ok && st.indexing) { renderProgress(st); tick(); return; }
        els.job.hidden = true;
        setBusy(false);
        selectWorkspace(ws);
      });
    })();
  }

  export function finishIndex(ws, job) {
    els.job.hidden = true;
    if (job && job.status === "cancelled") {
      note("Index of “" + ws + "” cancelled — the previous index is unchanged.", "");
      if (S.ws === ws) selectWorkspace(ws);
      return;
    }
    var r = job && job.op_result;
    if (!r || !r.ok) {
      note("Index failed: " + ((r && r._error) || (job && (job.error || job.stderr)) || "unknown error")
        + ((r && r.kept_previous) ? " The previous index is untouched." : ""), "err");
      return;
    }
    var ing = r.ingest || {};
    var bits = [(ing.ingested || 0) + " indexed"];
    if (ing.unchanged) bits.push(ing.unchanged + " unchanged");
    if (ing.removed) bits.push(ing.removed + " replaced/removed");
    if (ing.failed) bits.push(ing.failed + " failed");
    if (r.embedded != null) bits.push(r.embedded + " vectors embedded");
    note("“" + ws + "”: " + bits.join(" · ") + ".", ing.failed ? "" : "ok");
    if (ing.failed && ing.errors && ing.errors.length) {
      toast("warn", ing.failed + " file(s) could not be indexed (first: " + ing.errors[0].file
        + " — " + ing.errors[0].error + "). Their previous version was kept.");
    }
    if (r.warning || ing.warning) toast("warn", r.warning || ing.warning);
    if (S.ws === ws) {
      api("status", { workspace: ws, links: true }).then(function (st) {
        if (st && st.ok) { S.status = st; S.linked = st.linked_code || []; S.prebuilt = st.prebuilt_code || []; renderScope(); }
      });
      refreshStale(ws);   // #20: an index just ran → refresh/clear the badge
    }
  }

  // ---------------------------------------------------------------- search --
