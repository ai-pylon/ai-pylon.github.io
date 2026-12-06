  function _ragSearch() {
    var host = _ragHost; if (!host) return;
    var q = (host.querySelector("#rag-q").value || "").trim();
    var out = host.querySelector("#rag-results");
    if (!q) { out.innerHTML = '<div class="ws-hint">type a query</div>'; return; }
    out.innerHTML = '<div class="ws-hint">searching\u2026</div>';
    var rerank = host.querySelector("#rag-rerank").checked;
    var ws = _ragWorkspaceArg();
    // When rerank is on, fetch the BASELINE (vector) order too so we can show the
    // rank movement rerank caused (visible, explained effect — not a silent flag).
    var basePromise = rerank
      ? _ragOp(_RAG_APP, "workspace_rag.semantic_search",
               _ragSearchArgs(ws, q, false)).catch(function () { return null; })
      : Promise.resolve(null);
    basePromise.then(function (baseRes) {
      var baseRankByNode = null;
      if (window.AppUIRagResults && AppUIRagResults.rankComparison) {
        baseRankByNode = AppUIRagResults.rankComparison(null, baseRes).baseRankByNode;
      } else if (baseRes && baseRes.ok) {
        baseRankByNode = {};
        (baseRes.results || []).forEach(function (h, i) {
          if (h.node_id != null) baseRankByNode[h.node_id] = i + 1;
        });
      }
      return _ragOp(_RAG_APP, "workspace_rag.semantic_search",
             _ragSearchArgs(ws, q, rerank)).then(function (r) {
        if (!r || !r.ok) { out.innerHTML = '<div class="ws-hint">search failed: ' + esc((r || {})._error) + '</div>'; return; }
        var hits = r.results || [];
        if (!hits.length) {
          out.innerHTML = '<div class="ws-hint">no matches'
            + (r.mode === "no_vectors" ? " \u2014 run Index first (no vectors yet)." : ".") + '</div>';
          return;
        }
        _ragRenderResults(out, r, hits, { rerankWanted: rerank, baseRankByNode: baseRankByNode });
      });
    }).catch(function (e) { out.innerHTML = '<div class="ws-hint">error: ' + esc(e && e.message) + '</div>'; });
  }

  function _ragRenderResults(out, r, hits, rr) {
    if (!window.AppUIRagResults) {
      _ragRenderer().then(function () { _ragRenderResults(out, r, hits, rr); })
        .catch(function () { out.textContent = "Search renderer could not load. Try again."; });
      return;
    }
    rr = rr || {};
    var reranked = /rerank/.test(r.mode || "");
    var banner = "";
    if (rr.rerankWanted) {
      var moved = 0;
      if (rr.baseRankByNode) {
        hits.forEach(function (h, i) {
          var was = rr.baseRankByNode[h.node_id];
          if (was != null && was !== (i + 1)) moved++;
        });
      }
      banner = '<div style="font-size:11px;line-height:1.5;color:var(--text-secondary,#c4ccd4);' +
        'background:rgba(216,182,90,.08);border:1px solid rgba(216,182,90,.3);border-radius:6px;' +
        'padding:7px 9px;margin-bottom:6px">' +
        (reranked
          ? '\uD83C\uDFAF <b>Reranked.</b> A cross-encoder re-scored the top vector matches by reading ' +
            'the query and each passage together (more accurate than cosine recall). ' +
            (moved ? ('Moved <b>' + moved + '</b> of ' + hits.length + ' results \u2014 the \u2191/\u2193 badge shows the change from the vector order.')
                   : 'Order was already optimal \u2014 nothing moved.')
          : '\u26A0 Rerank requested but the backend didn\u2019t apply it (reranker unavailable); showing vector order.') +
        '</div>';
    }
    // The KB semantic_search returns each hit's owning file INLINE
    // (rel_path/doc_name), so there's no per-hit kb.read round-trip (#16).
    // Fall back to the cached docs map only for a hit missing the inline field.
    var anyMissing = hits.some(function (h) { return !(h.rel_path || h.doc_name); });
    var mapPromise = anyMissing ? _ragLoadDocMap(r.namespace) : Promise.resolve({});
    mapPromise.then(function (docs) {
      Promise.all(hits.map(function (h) {
        var rel = h.rel_path || h.doc_name || "";
        if (rel) return Promise.resolve({ h: h, rel: rel });
        return _ragOp(_RAG_KB, "read", { node_id: h.node_id }).then(function (nd) {
          var docId = nd && nd.ok && nd.node && nd.node.doc_id;
          return { h: h, rel: (docId != null && docs[docId]) ? docs[docId] : "" };
        }).catch(function () { return { h: h, rel: "" }; });
      })).then(function (rows) {
        out.innerHTML = banner + rows.map(function (row, i) {
          var h = row.h, rel = row.rel;
          var line = (h.data && (h.type === "code_func" || h.type === "code_class")) ? h.data.line_start : null;
          // rerank visibility: cross-encoder score + movement vs vector order.
          // #17: render via the SHARED AppUIRagResults.hitCard when available
          // (identical cards on this page and the standalone workspace_rag page);
          // The renderer is resolved before rendering, including portable builds.
          if (window.AppUIRagResults && AppUIRagResults.hitCard) {
            var _was = rr.baseRankByNode ? rr.baseRankByNode[h.node_id] : null;
            return AppUIRagResults.hitCard(h, {
              rel: rel, line: line, reranked: reranked, wasRank: _was, nowRank: i + 1,
              openAttrs: rel ? ('data-rel="' + esc(rel) + '" data-path="' + esc(h.doc_path || "") + '"'
                                + (line ? ' data-line="' + esc(line) + '"' : "")) : "",
              contextAttrs: rel ? ('data-rel="' + esc(rel) + '" data-path="' + esc(h.doc_path || "") + '"'
                                   + (h.uri ? ' data-uri="' + esc(h.uri) + '"' : "")) : "",
            });
          }
        }).join("");
        [].forEach.call(out.querySelectorAll(".rag-open, .airag-open"), function (a) {
          a.onclick = function (e) { e.preventDefault(); _ragOpen(a.getAttribute("data-rel"), a.getAttribute("data-path"), a.getAttribute("data-line")); };
        });
        // #14: "💬 context" on a hit card → pin the hit's document to the chat
        // context (a 📌 chip, the same path the tree menu uses). Prefer
        // the real backend path (vfs/ssh/local), fall back to the rel.
        [].forEach.call(out.querySelectorAll(".airag-context"), function (a) {
          a.onclick = function (e) {
            e.preventDefault();
            var wsUri = a.getAttribute("data-uri") || "";
            var path = a.getAttribute("data-path") || "";
            var rel = a.getAttribute("data-rel") || "";
            // #10: prefer the portable ws:// uri (the chat context layer's
            // preferred key) over the raw backend path / rel.
            var pin = wsUri || path || rel;
            try {
              if (typeof useAsChatContext === "function") {
                useAsChatContext(pin, "file");
              } else if (pin) {
                _pinChatContext(pin, String(rel).split("/").pop() || "passage", "file");
              }
              a.textContent = "\u2713 added";
              a.style.color = "var(--ok,#2e8b57)";
            } catch (err) {}
          };
        });
      });
    });
  }

  function _ragLoadDocMap(ns) {
    if (_ragDocMap[ns]) return Promise.resolve(_ragDocMap[ns]);
    return _ragOp(_RAG_KB, "docs", { namespace: ns }).then(function (d) {
      var map = {};
      (d && d.documents || []).forEach(function (doc) {
        var meta = doc.metadata;
        if (typeof meta === "string") { try { meta = JSON.parse(meta); } catch (e) { meta = {}; } }
        var rel = (meta && meta.relPath) || "";
        if (!rel && doc.name && doc.name.indexOf(" :: ") >= 0) rel = doc.name.split(" :: ")[1];
        map[doc.id] = rel;
      });
      _ragDocMap[ns] = map;
      return map;
    }).catch(function () { return {}; });
  }

  // Open a result's file in the Workspace tree: join the workspace root with the
  // relPath and reuse the shared reveal entry point.
  // ``path`` is the document's REAL location as the index recorded it. It is
  // preferred over base + rel because a document from a repo LINKED into the
  // workspace has a rel of "<link>/…" that does not exist under the workspace
  // root: a real path inside the workspace is revealed in the tree, one outside
  // it (a linked local/remote repo) opens through the ?vfs= deep link.
  // #13: find a DECLARED file_handler with action:"preview" + a page url for a
  // file's extension, and open that app's view (new tab) with the vfs deep-link.
  // Returns true if it handled the open, else false (caller falls back). The
  // handler catalog is state._wfSurfaces.by_kind.file_handler (fetched once by
  // the endpoint tree build). A handler opts IN by declaring action:"preview"
  // and a `url` (its app page); `url` may contain {vfs}/{line} placeholders or
  // we append ?vfs=&line= when it has none.
