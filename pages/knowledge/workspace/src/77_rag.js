  // ============================ Semantic search (RAG) =====================
  // Right-sidebar tab: SEMANTIC search over the CURRENT workspace's documents,
  // powered by the sibling app knowledge/workspace_rag (which ingests the
  // workspace folder into the knowledge_base hub under a per-workspace namespace
  // and embeds it via the platform bge-m3 seam). "Index" runs ingest+embed as a
  // background work_runner job; a result row opens the owning file in the tree.
  var _RAG_APP = "knowledge/workspace_rag";
  var _RAG_KB = "knowledge/knowledge_base";
  var _RAG_WR = "platform/work_runner";
  var _ragHost = null;
  var _ragBusy = false;
  var _ragJobId = null;    // #26: the running index job id (for Cancel), or null
  var _ragCancelled = false; // #26: set when the user cancels, to stop the poll
  var _ragDocMap = {};     // namespace -> {doc_id: relPath}
  var _ragLinked = [];     // linked code indexes for the workspace: ["code:ebb", …]
  var _ragScopeOn = {};    // {"code:ebb": true} — which linked indexes are included

  // Cross-app op POST (sibling app, absolute path — NOT the own-app jpost which
  // prefixes this page's base).
  function _ragOp(appId, op, body) {
    var headers = { "Content-Type": "application/json" };
    if (body && body.confirm === true) headers["X-Confirm"] = "true";
    return fetch("/v1/apps/" + appId + "/" + op, {
      method: "POST", credentials: "same-origin", headers: headers,
      body: JSON.stringify(body || {}) }).then(function (r) { return r.json(); });
  }

  // The current workspace path (what workspace_rag resolves against). Falls back
  // to letting workspace_rag pick the current workspace server-side (omit).
  function _ragWorkspaceArg() {
    try { return state.workspacePath || ""; } catch (e) { return ""; }
  }

  function renderRag(host) {
    _ragHost = host;
    state._rightTab = "rag";
    host.innerHTML =
      '<div style="padding:10px;display:flex;flex-direction:column;height:100%;min-height:0;gap:8px">' +
        '<div style="font-size:12px;color:var(--text-muted,#9aa0a6);line-height:1.5">' +
          'Semantic search over THIS workspace. <b>Update index</b> picks up new and changed ' +
          'documents (unchanged ones are skipped); then ask in natural language.</div>' +
        '<div style="display:flex;gap:6px;align-items:center">' +
          '<button id="rag-index" class="ai-btn" style="font-size:12px" title="Index new and changed documents, drop deleted ones (unchanged files are skipped). Shift+click = rebuild everything from scratch.">\u2699 Update index</button>' +
          '<button id="rag-cancel" class="ai-btn" style="font-size:12px;display:none" title="Stop the running index job">\u2715 Cancel</button>' +
          '<button id="rag-status" class="ai-btn" style="font-size:12px" title="Ingested docs + vectors">\u24d8 Status</button>' +
          '<label style="font-size:11px;color:var(--text-muted,#9aa0a6);display:flex;align-items:center;gap:3px" ' +
            'title="Re-rank the top vector matches with a cross-encoder (query+passage scored together) \u2014 more accurate, slower. Click ? to learn more.">' +
            '<input type="checkbox" id="rag-rerank"> rerank</label>' +
          '<button id="rag-rerank-help" class="ai-btn" style="font-size:11px;width:20px;height:20px;border-radius:50%;padding:0" title="What does rerank do?">?</button>' +
          '<label style="font-size:11px;color:var(--text-muted,#9aa0a6);display:flex;align-items:center;gap:3px" ' +
            'title="Return only code symbols (functions/classes), not prose passages">' +
            '<input type="checkbox" id="rag-symbols"> symbols only</label>' +
        '</div>' +
        '<div id="rag-scope" style="display:none;flex-wrap:wrap;gap:4px;font-size:11px;color:var(--text-muted,#9aa0a6)"></div>' +
        '<div id="rag-job" style="font-size:11px;color:var(--text-muted,#9aa0a6)"></div>' +
        '<div style="display:flex;gap:6px">' +
          '<input id="rag-q" placeholder="ask about this workspace\u2026" ' +
            'style="flex:1;font-size:12px;padding:6px 8px;border:1px solid var(--border,#3f4147);' +
            'border-radius:6px;background:var(--bg-elevated,#22272e);color:var(--text-primary,#e6edf3)">' +
          '<button id="rag-go" class="ai-btn ai-btn-primary" style="font-size:12px">Search</button>' +
        '</div>' +
        '<div id="rag-results" style="flex:1;min-height:0;overflow:auto"></div>' +
      '</div>';
    host.querySelector("#rag-index").onclick = function (e) { _ragIndex(!!(e && e.shiftKey)); };
    host.querySelector("#rag-cancel").onclick = _ragCancel;
    host.querySelector("#rag-status").onclick = _ragStatus;
    host.querySelector("#rag-go").onclick = _ragSearch;
    host.querySelector("#rag-q").onkeydown = function (e) { if (e.key === "Enter") _ragSearch(); };
    var rhelp = host.querySelector("#rag-rerank-help");
    if (rhelp) rhelp.onclick = _ragRerankHelp;
    _ragLoadLinked();   // #18: discover linked code indexes → scope chips
    _ragReattach();     // #20: follow an index run already in progress
    // #17: load the shared RAG-results component (help text / hit cards) so this
    // page and the standalone workspace_rag page share ONE implementation.
    try {
      if (window.AppUIAssets && AppUIAssets.load && !window.AppUIRagResults) {
        AppUIAssets.load("ragResults").catch(function () {});
      }
    } catch (e) {}
  }

  // #20: an index run may have been started by ANOTHER tab / before a reload,
  // and this page lost the work_runner job id (it lived only in a closure). On
  // tab open, ask workspace_rag.status whether an index is in progress; if so,
  // FOLLOW it (poll status.progress) until it finishes — so the progress line
  // re-appears instead of a silent running job. Best-effort; no-op when idle.
  function _ragReattach() {
    if (_ragBusy) return;   // we started one this session — already followed
    _ragOp(_RAG_APP, "workspace_rag.status", { workspace: _ragWorkspaceArg() })
      .then(function (s) {
        if (!s || !s.ok || !s.indexing) return;
        _ragSetJob("an index run is in progress (started elsewhere) \u2014 following\u2026");
        var tick = function () {
          _ragOp(_RAG_APP, "workspace_rag.status", { workspace: _ragWorkspaceArg() })
            .then(function (st) {
              if (!st || !st.ok) { return; }
              if (!st.indexing) {
                var v = (st.vectors && st.vectors.vectors) || 0;
                _ragSetJob("index finished \u00b7 " + v + " vectors");
                _ragDocMap = {};
                return;
              }
              var p = st.progress || {};
              if (p.phase === "ingesting" && p.total) {
                _ragSetJob("reading documents " + (p.done || 0) + " / " + p.total
                  + (p.current ? " \u00b7 " + String(p.current).split("/").pop() : ""));
              } else if (p.phase === "embedding") {
                _ragSetJob("embedding \u00b7 " + ((st.vectors && st.vectors.vectors) || 0) + " vectors so far");
              } else {
                _ragSetJob("indexing\u2026 " + (p.phase || ""));
              }
              setTimeout(tick, 2000);
            }).catch(function () {});
        };
        setTimeout(tick, 1500);
      }).catch(function () {});
  }

  // #18: fetch the code:<repo> indexes LINKED into this workspace
  // (workspace_rag.status {links:true} → linked_code) and render a chip per
  // index so the user can include them in the search scope (passed as
  // `workspaces`). Chips default ON (so a "how is X implemented" query reaches
  // code). Hidden entirely when the workspace has no linked code repos.
  function _ragLoadLinked() {
    _ragOp(_RAG_APP, "workspace_rag.status", { workspace: _ragWorkspaceArg(), links: true })
      .then(function (st) {
        _ragLinked = (st && st.ok && st.linked_code) || [];
        try { state._ragLinked = _ragLinked; } catch (e) {}   // the chat context reads it (70_feedback_c_surface)
        _ragLinked.forEach(function (ns) {
          if (!(ns in _ragScopeOn)) _ragScopeOn[ns] = true;   // default include
        });
        _ragRenderScope();
      }).catch(function () { /* best-effort — no chips */ });
  }

  function _ragRenderScope() {
    var el = _ragHost && _ragHost.querySelector("#rag-scope");
    if (!el) return;
    if (!_ragLinked.length) { el.style.display = "none"; el.innerHTML = ""; return; }
    el.style.display = "flex";
    el.innerHTML = '<span style="align-self:center">code:</span>' + _ragLinked.map(function (ns) {
      var on = !!_ragScopeOn[ns];
      var repo = ns.replace(/^code:/, "");
      return '<label class="rag-chip" data-ns="' + esc(ns) + '" style="display:inline-flex;align-items:center;gap:3px;' +
        'border:1px solid ' + (on ? 'var(--accent,#7aa2f7)' : 'var(--border,#3f4147)') + ';border-radius:10px;' +
        'padding:1px 7px;cursor:pointer;background:' + (on ? 'rgba(120,162,247,.14)' : 'transparent') + '">' +
        '<input type="checkbox" data-ns="' + esc(ns) + '"' + (on ? ' checked' : '') + ' style="margin:0">' +
        esc(repo) + '</label>';
    }).join("");
    [].forEach.call(el.querySelectorAll("input[data-ns]"), function (cb) {
      cb.onchange = function () { _ragScopeOn[cb.getAttribute("data-ns")] = cb.checked; _ragRenderScope(); };
    });
  }

  // #18: the extra scope the user turned ON (linked code:<repo> indexes).
  function _ragExtraScope() {
    return _ragLinked.filter(function (ns) { return _ragScopeOn[ns]; });
  }

  // #18: build the semantic_search args, folding in the selected linked code
  // indexes (workspaces) and the symbols-only node_types filter.
  function _ragSearchArgs(ws, q, rerank) {
    var a = { workspace: ws, query: q, limit: 10, rerank: rerank };
    var more = _ragExtraScope();
    if (more.length) a.workspaces = more;
    try {
      if (_ragHost && _ragHost.querySelector("#rag-symbols") &&
          _ragHost.querySelector("#rag-symbols").checked) a.node_types = "code_func";
    } catch (e) {}
    return a;
  }

  // Explain what rerank does (the ? button). Uses the SHARED AppUIRagResults
  // explainer (WORKSPACE_APP_TODO #17) when the component bundle is loaded, so
  // this page and the standalone workspace_rag page show identical help text.
  function _ragRerankHelp() {
    if (!_ragHost) return;
    var out = _ragHost.querySelector("#rag-results");
    if (!out) return;
    if (window.AppUIRagResults && AppUIRagResults.rerankHelpHtml) {
      out.innerHTML = AppUIRagResults.rerankHelpHtml();
      return;
    }
    _ragRenderer().then(function (renderer) {
      out.innerHTML = renderer.rerankHelpHtml();
    }).catch(function () { out.textContent = "Search renderer could not load. Try again."; });
  }

  function _ragRenderer() {
    if (window.AppUIRagResults) return Promise.resolve(window.AppUIRagResults);
    if (!window.AppUIAssets || !AppUIAssets.load) return Promise.reject(new Error("RAG renderer unavailable"));
    return AppUIAssets.load("ragResults").then(function () {
      if (!window.AppUIRagResults) throw new Error("RAG renderer unavailable");
      return window.AppUIRagResults;
    });
  }

