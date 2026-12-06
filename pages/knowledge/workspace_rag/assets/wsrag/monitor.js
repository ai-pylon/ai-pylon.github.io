import { opCall, api, toast } from "./utils.js";
import { APP, els } from "./state.js";

  export function toggleAutoindex(on) {
    var act = on ? "start" : "stop";
    opCall(APP, "workspace_rag.autoindex", { action: act, confirm: true }).then(function (r) {
      if (!r || !r.ok) {
        els.autoidx.checked = !on;         // revert on failure
        toast("warn", "Could not " + act + " auto-index: " + ((r || {})._error || "?"));
        return;
      }
      renderAutoindex(r.status || {});
    });
  }
  export function refreshAutoindex() {
    opCall(APP, "workspace_rag.autoindex", { action: "status" }).then(function (r) {
      if (r && r.ok) renderAutoindex(r.status || {});
    });
  }
  export function renderAutoindex(st) {
    var running = !!st.running;
    if (els.autoidx) els.autoidx.checked = running;
    var bits = [];
    if (running) {
      bits.push("auto-index on");
      if (st.runs != null) bits.push(st.runs + " run" + (st.runs === 1 ? "" : "s"));
      if (st.channels != null) bits.push(st.channels + " watched");
      if (st.last_error) bits.push("last error: " + String(st.last_error).slice(0, 60));
    }
    if (els.autoidx && els.autoidx.parentNode) {
      els.autoidx.parentNode.title = running
        ? "Index-follows-files ON — " + bits.join(" · ")
        : "Index-follows-files: automatically re-index (debounced) as files change while the Workspace tab is open.";
    }
  }

  // #20: a staleness badge near the Update button — 'N files changed · Nd behind'
  // — from workspace_rag.status stale=true (one cheap walk + diff).
  export function refreshStale(ws) {
    api("status", { workspace: ws, stale: true }).then(function (st) {
      var s = st && st.ok && st.staleness;
      if (!els.stale) return;
      if (!s || s.up_to_date || (!s.changed && !s.new && !s.removed)) {
        els.stale.hidden = true;
        return;
      }
      var parts = [];
      var ch = (s.changed || 0) + (s.new || 0) + (s.removed || 0);
      if (ch) parts.push(ch + " file" + (ch === 1 ? "" : "s") + " changed");
      if (s.days_behind != null && s.days_behind > 0) parts.push(s.days_behind + "d behind");
      els.stale.textContent = "⚠ " + (parts.join(" · ") || "index stale");
      els.stale.title = s.summary || ("changed " + (s.changed || 0) + ", new " + (s.new || 0)
        + ", removed " + (s.removed || 0) + "; last indexed " + (s.last_indexed || "?"));
      els.stale.hidden = false;
    }).catch(function () { if (els.stale) els.stale.hidden = true; });
  }

  // Render REAL progress from workspace_rag.status (phase + done/total while
  // ingesting; the vector count while embedding, which has no known total).
