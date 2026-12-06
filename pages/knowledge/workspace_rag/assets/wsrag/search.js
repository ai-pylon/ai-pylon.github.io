import { esc, api, note } from "./utils.js";
import { extraScope, scopedWorkspaces, noteMkdoc } from "./workspaces.js";
import { CODE_EXT, S, els } from "./state.js";

  export function searchArgs(query, extra) {
    // scope:"workspace" — the page states the EXACT member set (the ticked chips),
    // so a linked workspace the user unticked is really left out.
    var a = { workspace: S.ws, query: query, limit: 10, scope: "workspace" };
    var more = extraScope();
    if (more.length) a.workspaces = more;
    if (els.symbols.checked) a.node_types = "code_func";
    if (S.mkdocOff) a.mkdoc = false;        // #13: the mkdoc chip is unticked
    for (var k in (extra || {})) a[k] = extra[k];
    return a;
  }

  export function doSearch() {
    var q = els.q.value.trim();
    if (!S.ws) { note("Pick a workspace first.", "err"); return; }
    if (!q) { note("Type something to search for.", "err"); return; }
    S.lastQuery = q;
    var rerank = els.rerank.checked;
    els.results.innerHTML = '<div class="wr-empty">Searching…</div>';
    note("");
    // With rerank on, fetch the plain vector order too, so each result can show
    // how far reranking moved it.
    // An explicit Search searches the linked code repos too (with_code=true skips the
    // ask-style "does this look like a code question?" routing: "fast ca" is prose-shaped
    // but may well be a feature name in the code). The Ask bar keeps the routing.
    var base = rerank ? api("semantic_search", searchArgs(q, { rerank: false, remote_code: false })) : Promise.resolve(null);
    Promise.all([base, api("semantic_search", searchArgs(q, { rerank: rerank, with_code: true }))]).then(function (rs) {
      var r = rs[1];
      if (!r || !r.ok) {
        els.results.innerHTML = '<div class="wr-empty">Search failed: ' + esc((r || {})._error) + '</div>';
        return;
      }
      var hits = r.results || [];
      if (!hits.length) {
        els.results.innerHTML = '<div class="wr-empty">'
          + (r.mode === "no_vectors" ? "This workspace has no index yet — click Update index."
            : (r.mode === "text"
              ? "No keyword matches in the workspace's text files (no index yet — this was a plain text search for: "
                + esc(((r.text_search || {}).terms || []).join(", ")) + ")."
                + (((r.text_search || {}).unconverted) ? " " + r.text_search.unconverted
                  + " Office/PDF document(s) are not converted yet — use Convert / Rebuild…" : "")
              : "No matches. Try different words" + (els.symbols.checked ? ", or untick “symbols only”" : "") + "."))
          + '</div>';
        return;
      }
      var was = null;
      var applied = /rerank/.test(r.mode || "");
      if (window.AppUIRagResults && AppUIRagResults.rankComparison) {
        var comparison = AppUIRagResults.rankComparison(r, rs[0]);
        was = comparison.baseRankByNode;
        applied = comparison.applied;
      } else if (rs[0] && rs[0].ok) {
        was = {};
        (rs[0].results || []).forEach(function (h, i) { if (h.node_id != null) was[h.node_id] = i + 1; });
      }
      els.results.innerHTML = hits.map(function (h, i) {
        return renderHit(h, applied && was ? { now: i + 1, was: was[h.node_id] } : null);
      }).join("");
      note(hits.length + " results" + (r.mode === "text" ? " · keyword text search (no index yet)" : "")
        + (/keyword_fallback/.test(r.mode || "") ? " · KEYWORD results — the embedding service is unavailable, so this is not a semantic search" : "")
        + (rerank ? (applied ? " · reranked" : " · rerank unavailable, showing vector order") : "")
        + ((r.workspaces || []).length > 1 ? " · across " + r.workspaces.join(" + ")
          : ((r.namespaces || []).length > 1 ? " · across " + r.namespaces.length + " corpora" : ""))
        + unsearched(r.members) + codeNote(r), "ok");
    });
  }

  // What the prebuilt code leg did for this search (semantic_search_op).
  function codeNote(r) {
    var rc = r.remote_code;
    if (!rc) return "";
    var repos = (rc.repos || []).join(", ");
    if (rc.state === "skipped") return " · code (" + repos + ") not searched: " + ((r.code_route || {}).reason || "no code signal");
    var s = " · code: " + repos + " (" + (rc.hits || 0) + ")";
    if (rc.state && rc.state !== "ok") s += " " + rc.state + ((rc.failed_repos || []).length ? ": " + rc.failed_repos.join(", ") : "");
    if ((rc.kb_fallback || []).length) s += " · KB fallback " + rc.kb_fallback.join(", ");
    return s;
  }

  // #28: the one-shot ASK bar (the workspace_rag page is the RAG TEST BENCH —
  // owner note 2026-11-11). Calls workspace_rag.ask and renders the grounded
  // ANSWER + numbered SOURCES, each citation openable via the page's existing
  // data-open delegated handler. This is a verification surface, NOT the main
  // chat (that's the Workspace Assistant panel); no follow-ups, no_cache so a
  // re-ask reflects a fresh index.
  export function doAsk() {
    var q = els.ask.value.trim();
    if (!S.ws) { note("Pick a workspace first.", "err"); return; }
    if (!q) { note("Type a question to ask.", "err"); return; }
    var a = searchArgs(q, { no_cache: true });
    delete a.limit; delete a.node_types;
    els.answer.hidden = false;
    els.answer.innerHTML = '<div class="wr-empty">Asking…</div>';
    note("");
    api("ask", a).then(function (r) {
      if (!r || !r.ok) {
        els.answer.innerHTML = '<div class="wr-empty">Ask failed: ' + esc((r || {})._error) + '</div>';
        return;
      }
      if (r.note && !(r.sources || []).length) {
        els.answer.innerHTML = '<div class="wr-empty">' + esc(r.answer || "No grounded answer.") + '</div>';
        note(r.note === "not_indexed" ? "This workspace has no index yet — click Update index." : "", "");
        return;
      }
      var srcs = (r.sources || []);
      var cites = srcs.map(function (s, i) {
        var n = s.n || (i + 1);
        var label = esc(wsTag(s.workspace) + (s.file || s.title || ("source " + n)) + (s.line ? (":" + s.line) : ""));
        var open = s.path || s.file || "";
        var attrs = open ? (' data-open="' + esc(open) + '"' + (s.line ? ' data-line="' + esc(s.line) + '"' : "")
                            + ' style="cursor:pointer;text-decoration:underline"') : "";
        return '<li><span' + attrs + ' title="open">[' + n + '] ' + label + '</span>'
          + (s.title && s.file ? ' <span class="wr-muted">— ' + esc(s.title) + '</span>' : '') + '</li>';
      }).join("");
      var rv = r.retrieval || {};
      noteMkdoc(rv);     // #13: refresh the mkdoc scope chip from this retrieval
      var foot = [];
      if ((rv.members || []).length > 1) {
        foot.push("workspaces: " + esc(rv.members.map(function (m) {
          return m.workspace + (m.ok ? " (" + (m.passages || 0) + ")" : " (failed)");
        }).join(", ")));
      }
      if (rv.mode === "text" || (rv.members || []).some(function (m) { return m.mode === "text"; })) {
        foot.push("keyword text search (no index yet)");
      }
      if ((rv.namespaces || []).length) foot.push("searched: " + esc(rv.namespaces.join(", ")));
      if ((rv.links || []).length) {
        foot.push("links: " + esc(rv.links.map(function (l) {
          return l.link + " (" + l.leg + (l.hits != null ? " " + l.hits : "")
            + (l.state && l.state !== "ok" ? ", " + l.state : "") + ")";
        }).join(", ")));
      }
      if ((rv.providers || []).length) foot.push("providers: " + esc(rv.providers.join(", ")));
      if ((rv.mkdoc_targets || []).length) foot.push("mkdoc: " + esc(rv.mkdoc_targets.join(", ")));
      if ((rv.skipped || []).length) foot.push("skipped: " + esc(rv.skipped.map(function (s) {
        return s.leg === "workspace" ? (s.workspace + " — " + s.reason) : (s.leg + (s.workspace ? "@" + s.workspace : ""));
      }).join(", ")));
      els.answer.innerHTML =
        '<div class="wr-answer-body">' + esc(r.answer || "").replace(/\n/g, "<br>") + '</div>'
        + (cites ? '<div class="wr-answer-src"><b>Sources</b><ol>' + cites + '</ol></div>' : "")
        + (foot.length ? '<div class="wr-answer-foot wr-muted">' + foot.join(" · ") + '</div>' : "");
      note((srcs.length || 0) + " sources", "ok");
    }).catch(function (e) {
      els.answer.innerHTML = '<div class="wr-empty">Ask error: ' + esc(e && e.message) + '</div>';
    });
  }

  // "<workspace> ▸ " for a hit/source from a workspace OTHER than the selected
  // one (inter-workspace scope); "" otherwise.
  export function wsTag(ws) {
    return (ws && ws !== S.ws && scopedWorkspaces().length) ? (ws + " ▸ ") : "";
  }
  function unsearched(members) {
    var bad = (members || []).filter(function (m) { return !m.ok || m.mode === "no_vectors"; });
    return bad.length ? " · not searched: " + bad.map(function (m) { return m.workspace; }).join(", ") : "";
  }

  export function isSymbol(h) {
    return h.type === "code_func" || h.type === "code_class"
      || (!h.type && h.title && h.title.indexOf(" ") === -1 && CODE_EXT.test(h.file || ""));
  }
  // The real location of a hit: a code:<repo> symbol lives next to its index
  // artifact (<repo root>/<relPath>); anything else is the document itself.
  export function hitPath(h) {
    var d = h.data || {}, p = h.doc_path || "";
    if (d.repo && /\.pylondb$/i.test(p) && d.relPath) return p.replace(/[\\/][^\\/]*$/, "") + "/" + d.relPath;
    return p;
  }
  export function renderHit(h, rr) {
    // Shared component (AppUIRagResults.hitCard) renders the card — WORKSPACE_APP
    // _TODO #25. We keep wsrag's OWN click wiring by passing openAttrs with the
    // data-open/data-line the page's delegated handler already listens for; the
    // component only produces the markup (score/rerank badges, code/prose card,
    // snippet). The renderer is loaded before the page mounts.
    var file = h.file || h.rel_path || h.doc_name || "";
    var sym = isSymbol(h), d = h.data || {};
    var line = sym ? d.line_start : null;
    var path = hitPath(h);
    if (window.AppUIRagResults && window.AppUIRagResults.hitCard) {
      var openAttrs = path
        ? 'data-open="' + esc(path) + '"' + (line ? ' data-line="' + esc(line) + '"' : "")
        : "";
      return window.AppUIRagResults.hitCard(h, {
        rel: wsTag(h.workspace) + file, line: line,
        reranked: !!rr, wasRank: rr ? rr.was : null, nowRank: rr ? rr.now : null,
        openAttrs: openAttrs,
      });
    }

  }

  // Open a file in the Workspace app. Routes through the SHARED opener
  // AppUIWorkspaceNav.open (#60) so the ?vfs= deep-link building lives in ONE
  // place; falls back to the hand-built URL when the shared helper isn't loaded.
  export function openFile(path, line) {
    if (!path) return;
    if (window.AppUIWorkspaceNav && AppUIWorkspaceNav.open) {
      AppUIWorkspaceNav.open({ vfs: path, line: line, newTab: true });
      return;
    }
    var p = String(path).replace(/\\/g, "/").replace(/^vfs:\/\//i, "");
    var ln = parseInt(line || 0, 10);
    var lnq = (isFinite(ln) && ln > 0) ? ("&line=" + ln) : "";
    window.open("/apps/knowledge/workspace/?vfs=" + encodeURIComponent(p) + lnq, "_blank", "noopener");
  }

  // ------------------------------------------------------------- assistant --
  // Static half (system prompt, tool scope, backend) = manifest chat_profile.
  // Here: only the LIVE hooks — what is selected right now, and applying the
  // one page action the profile may emit (fill + run a search; read-only).
