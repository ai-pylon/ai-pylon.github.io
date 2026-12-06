import { renderScope } from "./workspaces.js";
import { runIndex } from "./indexing.js";
import { toggleAutoindex } from "./monitor.js";
import { doSearch, doAsk, openFile } from "./search.js";
import { openConvert } from "./convert.js";
import { S, els } from "./state.js";

  export function mount(el) {
    el.innerHTML =
      '<div class="wr-content">'
      + '<div class="wr-bar">'
      + '<span class="wr-lbl">Managing</span>'
      + '<b id="wr-ws-name" class="wr-grow wr-wsname" title="The workspace this page indexes — pick another in the left sidebar">…</b>'
      + '<button id="wr-update" class="wr-btn wr-primary" title="Index what changed: new and modified files are (re)indexed, deleted ones removed. Unchanged files are skipped.">Update index</button>'
      + '<button id="wr-rebuild" class="wr-btn" title="Convert Office/PDF documents to text (searchable right away, no index needed) — keep already-converted files or convert them again — and optionally rebuild the search index from scratch.">Convert / Rebuild…</button>'
      + '<label class="wr-check" title="Convert Office/PDF documents to text while indexing"><input type="checkbox" id="wr-office" checked> Office/PDF</label>'
      + '<label class="wr-check" id="wr-autoidx-wrap" title="Index-follows-files: automatically re-index this workspace (debounced) as files change while the Workspace tab is open."><input type="checkbox" id="wr-autoidx"> auto-index</label>'
      + '<span id="wr-stale" class="wr-stale" hidden></span>'
      + '</div>'
      + '<div id="wr-job" class="wr-job" hidden></div>'
      + '<div id="wr-note" class="wr-note" role="status" aria-live="polite"></div>'
      + '<div id="wr-scope" class="wr-scope"></div>'
      + '<div class="wr-bar">'
      + '<input type="text" id="wr-q" class="wr-grow" aria-label="Search query" placeholder="Search the workspaces ticked above (e.g. priority-based resource distribution)…">'
      + '<label class="wr-check" title="Return only code symbols (functions/classes), not prose"><input type="checkbox" id="wr-symbols"> symbols only</label>'
      + '<label class="wr-check" title="Re-score the top matches with a cross-encoder that reads the query and each passage together. More accurate on hard queries, slower."><input type="checkbox" id="wr-rerank"> rerank</label>'
      + '<button id="wr-search" class="wr-btn wr-primary">Search</button>'
      + '</div>'
      + '<div class="wr-bar">'
      + '<input type="text" id="wr-ask" class="wr-grow" aria-label="Ask a question" placeholder="Ask a question across the workspaces ticked above (grounded, cited answer)…">'
      + '<button id="wr-ask-btn" class="wr-btn wr-primary">Ask</button>'
      + '</div>'
      + '<div class="wr-hint"><b>Asking across workspaces:</b> tick workspaces in the left sidebar — Search, Ask and the assistant on the right then span all of them, each answer naming the workspace a source came from. <b>Save as links</b> remembers the selection (🔗), so it also applies in the Workspace app. Browse ranked passages above. For a conversational, multi-turn assistant (it searches docs + linked code across turns) use the <b>Workspace Assistant</b> panel on the right; the <b>Ask</b> bar here is a one-shot grounded answer for quick verification of the index/scope.</div>'
      + '<div id="wr-answer" class="wr-answer" hidden></div>'
      + '<div id="wr-results" class="wr-results"><div class="wr-empty">Pick a workspace and update its index once; then search here, or ask the Workspace Assistant on the right.</div></div>'
      + '</div>';
    ["ws-name", "update", "rebuild", "office", "autoidx", "stale", "job", "note", "scope", "q", "symbols", "rerank",
      "search", "ask", "ask-btn", "answer", "results"].forEach(function (id) {
      els[id.replace(/-(\w)/g, function (_m, c) { return c.toUpperCase(); })] =
        el.querySelector("#wr-" + id);
    });
    els.update.addEventListener("click", function () { runIndex("index"); });
    els.rebuild.addEventListener("click", openConvert);
    els.autoidx.addEventListener("change", function () { toggleAutoindex(els.autoidx.checked); });
    els.search.addEventListener("click", doSearch);
    els.q.addEventListener("keydown", function (e) { if (e.key === "Enter") doSearch(); });
    els.askBtn.addEventListener("click", doAsk);
    els.ask.addEventListener("keydown", function (e) { if (e.key === "Enter") doAsk(); });
    // one delegated handler for every "open this file" control on the page
    el.addEventListener("click", function (e) {
      var open = e.target.closest("[data-open]");
      if (open) { openFile(open.getAttribute("data-open"), open.getAttribute("data-line")); }
    });
    el.addEventListener("change", function (e) {
      var chip = e.target.closest("input[data-scope]");
      if (chip) S.scope[chip.getAttribute("data-scope")] = chip.checked;
      var mk = e.target.closest("input[data-mkdoc]");   // #13: toggle the mkdoc leg
      if (mk) { S.mkdocOff = !mk.checked; renderScope(); }
    });
  }

  // ------------------------------------------------------------ workspaces --
