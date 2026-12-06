  function _ragSetJob(t) {
    if (_ragHost) { var j = _ragHost.querySelector("#rag-job"); if (j) j.textContent = t || ""; }
  }

  // #26: show/hide the Cancel button + track the active index job id. The RAG
  // index runs as a platform/work_runner kind=op job (see _ragIndex), so Cancel
  // targets work_runner.cancel with the tracked job id — force=true DEAD-LETTERS
  // a job already RUNNING (the runaway-guard escape hatch added in #29), which is
  // the common case here since embedding is well underway by the time a user
  // hits Cancel. No workspace_rag cooperative-cancel op is required.
  function _ragSetCancelable(jobId) {
    _ragJobId = jobId || null;
    var b = _ragHost && _ragHost.querySelector("#rag-cancel");
    if (b) b.style.display = _ragJobId ? "" : "none";
  }

  function _ragCancel() {
    if (!_ragJobId) return;
    var jid = _ragJobId;
    var b = _ragHost && _ragHost.querySelector("#rag-cancel");
    if (b) b.disabled = true;
    _ragSetJob("cancelling\u2026");
    // force=true so a RUNNING job (not just pending/claimed) is dropped.
    _ragOp(_RAG_WR, "cancel", { job_id: jid, force: true, confirm: true })
      .then(function (r) {
        _ragCancelled = true;              // stop the poll loop on its next tick
        if (r && r.ok) _ragSetJob("index cancelled");
        else _ragSetJob("cancel failed: " + ((r && (r._error || r.error)) || "unknown"));
      })
      .catch(function (e) { _ragSetJob("cancel error: " + (e && e.message)); })
      .then(function () {
        if (b) b.disabled = false;
        _ragSetCancelable(null);
        _ragBusy = false;
        var ib = _ragHost && _ragHost.querySelector("#rag-index");
        if (ib) ib.disabled = false;
      });
  }

  // full=false (default): INCREMENTAL update (workspace_rag.index) — only new /
  // changed files are converted + embedded, deleted ones are dropped. full=true
  // (Shift+click): rebuild every document (workspace_rag.reindex). Either way the
  // current index stays searchable while the job runs.
  function _ragIndex(full) {
    if (_ragBusy) return;
    _ragBusy = true;
    var btn = _ragHost && _ragHost.querySelector("#rag-index");
    if (btn) btn.disabled = true;
    var op = full ? "workspace_rag.reindex" : "workspace_rag.index";
    _ragSetJob(full ? "rebuilding the whole index\u2026" : "checking what changed\u2026");
    var ws = _ragWorkspaceArg();
    var args = { workspace: ws, convert_office: true, confirm: true };
    // Run as a background work_runner op job so a big workspace doesn't block.
    _ragOp(_RAG_WR, "submit", {
      kind: "op", app: _RAG_APP, op: op, args: args,
      label: op, timeout: 4 * 3600, confirm: true
    }).then(function (sub) {
      var jid = sub && sub.job && sub.job.id;
      if (!sub || !sub.ok || !jid) throw new Error((sub && sub._error) || "could not enqueue");
      _ragCancelled = false;
      _ragSetCancelable(jid);          // #26: allow Cancel while the job runs
      return _ragPoll(jid);
    }).then(function (job) {
      var r = job && job.op_result;
      if (r && r.ok) {
        var ing = r.ingest || {}, emb = r.embed || {};
        var bits = [(ing.ingested || 0) + " indexed"];
        if (ing.unchanged) bits.push(ing.unchanged + " unchanged");
        if (ing.removed) bits.push(ing.removed + " replaced/removed");
        if (ing.failed) bits.push(ing.failed + " failed (previous version kept)");
        bits.push((emb.embedded != null ? emb.embedded : 0) + " vectors embedded");
        _ragSetJob(ing.up_to_date ? "index is up to date (" + (ing.unchanged || 0) + " documents)" : bits.join(" \u00b7 "));
        _ragDocMap = {};   // corpus changed → drop cached doc→path map
        try { status("Workspace indexed for semantic search"); } catch (e) {}
      } else {
        _ragSetJob("index failed: " + ((r && r._error) || (job && job.error) || "unknown")
          + ((r && r.kept_previous) ? " \u2014 the previous index is untouched" : ""));
      }
    }).catch(function (e) {
      _ragSetJob("index error: " + (e && e.message));
    }).then(function () {
      _ragBusy = false; if (btn) btn.disabled = false;
      _ragSetCancelable(null);          // #26: job ended → hide Cancel
    });
  }

  function _ragPoll(jobId) {
    var ws = _ragWorkspaceArg();
    return new Promise(function (resolve) {
      var n = 0;
      // Live progress: poll workspace_rag.status alongside the job so the job
      // line shows the rebuild advancing (converting docs → embedding vectors)
      // instead of a static 'this can take a while'.
      var showProgress = function (job) {
        _ragOp(_RAG_APP, "workspace_rag.status", { workspace: ws }).then(function (s) {
          if (!s || !s.ok) return;
          var v = (s.vectors && s.vectors.vectors) || 0;
          // REAL progress from the running job (phase + done/total), not a
          // guess from counts (vectors exist throughout an incremental update).
          var p = s.progress || {};
          if (p.phase === "ingesting" && p.total) {
            _ragSetJob("reading documents " + (p.done || 0) + " / " + p.total
              + (p.failed ? " \u00b7 " + p.failed + " failed" : "")
              + (p.current ? " \u00b7 " + String(p.current).split("/").pop() : ""));
          } else if (p.phase === "embedding") {
            _ragSetJob("embedding \u00b7 " + v + " vectors so far");
          } else {
            _ragSetJob((p.phase || "working") + "\u2026");
          }
        }).catch(function () {});
      };
      var tick = function () {
        n++;
        if (_ragCancelled) { resolve({ status: "cancelled" }); return; }  // #26
        // ROUND3 #9: long-poll (wait returns at completion or after 3 s), so a
        // finished job is seen at once and the progress line still refreshes.
        _ragOp(_RAG_WR, "wait", { job_id: jobId, timeout_s: 3 }).then(function (g) {
          var job = g && g.ok && g.job;
          if (job && (job.status === "done" || job.status === "error" || job.status === "cancelled")) {
            resolve(job); return;
          }
          showProgress(job);
          if (n < 1800) setTimeout(tick, 100);
          else resolve({ status: "error", error: "timed out" });
        }).catch(function () { if (n < 1800) setTimeout(tick, 2000); else resolve({ status: "error", error: "poll failed" }); });
      };
      setTimeout(tick, 1500);
    });
  }

  function _ragStatus() {
    _ragOp(_RAG_APP, "workspace_rag.status", { workspace: _ragWorkspaceArg() }).then(function (r) {
      if (!r || !r.ok) { _ragSetJob("status failed: " + ((r || {})._error || "")); return; }
      var v = (r.vectors && r.vectors.vectors) || 0;
      _ragSetJob("ns " + r.namespace + ": " + (r.documents || 0) + " docs \u00b7 " + v + " vectors"
        + (r.documents ? "" : " \u2014 run Index first"));
    });
  }

