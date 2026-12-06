  // ======================= Outline / Related (NEXT5 #14) ====================
  // Tree context-menu consumers of workspace_rag.outline + .neighbors (the
  // context-tool-family verbs, #14). "📑 Outline" shows a document's heading /
  // symbol tree (each row opens the file at that line); "🔀 Related" shows its
  // group twins (original + converted), cross-doc references, and — for a code
  // symbol — callers/callees. Both are READ-ONLY ops on knowledge/workspace_rag.

  // Map a backend abs path → {workspace, rel} for the workspace_rag ops. The
  // workspace is the current root's NAME (its last path segment); rel is the
  // path below that root. Returns null when the file is outside the workspace.
  function _wsDocScope(abs) {
    var root = "";
    try { root = (typeof workspaceRoot === "function" ? workspaceRoot() : "") || state.workspacePath || ""; } catch (e) {}
    var norm = function (s) { return String(s || "").replace(/^vfs:\/\//i, "").replace(/\\/g, "/").replace(/\/+$/, ""); };
    var a = norm(abs), r = norm(root);
    if (!r || a.toLowerCase().indexOf(r.toLowerCase() + "/") !== 0) return null;
    return { workspace: (state.workspacePath || root), name: r.split("/").pop() || "", rel: a.slice(r.length + 1) };
  }

  // PURE: outline rows → HTML (indent by level; a row with a line is openable).
  function _wsOutlineHTML(res) {
    var rows = (res && res.outline) || [];
    if (!rows.length) {
      return '<div style="color:var(--text-muted,#888);font-size:12px">'
        + esc((res && res.note) || "No outline (the document may not be indexed yet \u2014 run Update index).") + '</div>';
    }
    var minLv = rows.reduce(function (m, n) { return Math.min(m, Number(n.level) || 0); }, 99);
    return '<div class="ws-outline" style="font-size:12px;line-height:1.7;max-height:60vh;overflow:auto">'
      + rows.map(function (n) {
        var lv = Math.max(0, (Number(n.level) || 0) - minLv);
        var t = n.title || ("(" + (n.type || "node") + ")");
        var ln = n.line ? ('<span style="color:var(--text-muted,#888)"> :' + esc(String(n.line)) + '</span>') : "";
        return '<div class="ws-outline-row" data-line="' + esc(String(n.line || "")) + '"'
          + ' style="padding-left:' + (lv * 14) + 'px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis"'
          + ' title="' + esc(t) + '">' + esc(t) + ln
          + (n.type ? ' <span style="color:var(--text-muted,#888);font-size:10px">' + esc(n.type) + '</span>' : "")
          + '</div>';
      }).join("") + '</div>';
  }

  // PURE: neighbors result → HTML sections (group / references / callers / callees).
  function _wsRelatedHTML(res) {
    res = res || {};
    var sec = function (title, items, fmt) {
      if (!items || !items.length) return "";
      return '<div style="margin:6px 0 2px;font-weight:600;font-size:12px">' + esc(title)
        + ' <span style="color:var(--text-muted,#888);font-weight:400">(' + items.length + ')</span></div>'
        + items.map(fmt).join("");
    };
    var row = function (rel, label, line, extra) {
      return '<div class="ws-related-row" data-rel="' + esc(rel || "") + '"'
        + (line ? ' data-line="' + esc(String(line)) + '"' : "")
        + ' style="font-size:12px;cursor:pointer;padding-left:10px">' + esc(label || rel || "?")
        + (extra ? ' <span style="color:var(--text-muted,#888);font-size:10px">' + extra + '</span>' : "") + '</div>';
    };
    var html = sec("Group (original + twins)", res.group, function (g) {
      return row(g.rel, g.rel, null, g.original ? "original" : "twin");
    }) + sec("References", res.references, function (h) {
      var rel = h.file || h.rel_path || "";
      return row(rel, (h.title ? h.title + " \u2014 " : "") + rel, h.line || (h.data && h.data.line_start), "");
    }) + sec("Callers", res.callers, function (c) {
      return row(c.file || c.path || "", (c.name || c.symbol || "") + (c.file ? " \u2014 " + c.file : ""), c.line, "");
    }) + sec("Callees", res.callees, function (c) {
      return row(c.file || c.path || "", (c.name || c.symbol || "") + (c.file ? " \u2014 " + c.file : ""), c.line, "");
    });
    return html || '<div style="color:var(--text-muted,#888);font-size:12px">No related items found '
      + '(no group twins, no cross-references, no call graph for this file).</div>';
  }

  function _wsDocDialog(title, abs, fetchRes, renderHTML) {
    var sc = _wsDocScope(abs);
    if (!sc) { try { status("open a file inside the current workspace"); } catch (e) {} return; }
    _dlgOpen({
      title: title + " \u2014 " + (sc.rel.split("/").pop() || sc.rel),
      render: function (body) {
        body.innerHTML = '<div style="font-size:12px;color:var(--text-muted,#888)">Loading\u2026</div>';
        fetchRes(sc).then(function (res) {
          if (!res || res.ok === false) {
            body.innerHTML = '<div style="color:var(--color-error,#d92d3a);font-size:12px">'
              + esc((res && (res._error || res.error)) || "request failed") + '</div>';
            return;
          }
          body.innerHTML = renderHTML(res);
          [].forEach.call(body.querySelectorAll(".ws-outline-row"), function (el) {
            el.onclick = function () { _ragOpen(sc.rel, abs, el.getAttribute("data-line")); };
          });
          [].forEach.call(body.querySelectorAll(".ws-related-row"), function (el) {
            el.onclick = function () {
              var r = el.getAttribute("data-rel") || "";
              if (r) _ragOpen(r, "", el.getAttribute("data-line"));
            };
          });
        }).catch(function (e) {
          body.innerHTML = '<div style="color:var(--color-error,#d92d3a);font-size:12px">' + esc(e && e.message || e) + '</div>';
        });
      },
      actions: [{ label: "Close" }]
    });
  }

  function _wsOutlineDialog(abs) {
    _wsDocDialog("\ud83d\udcd1 Outline", abs, function (sc) {
      return _ragOp(_RAG_APP, "outline", { workspace: sc.workspace, rel: sc.rel });
    }, _wsOutlineHTML);
  }

  function _wsRelatedDialog(abs) {
    _wsDocDialog("\ud83d\udd00 Related", abs, function (sc) {
      return _ragOp(_RAG_APP, "neighbors", { workspace: sc.workspace, rel: sc.rel });
    }, _wsRelatedHTML);
  }

  // Export the PURE pieces for the hermetic browser QA (tools/test_ws_outline_qa.py);
  // export-only, zero behaviour change.
  try {
    if (typeof window !== "undefined") {
      window._wsOutlineHTML = _wsOutlineHTML;
      window._wsRelatedHTML = _wsRelatedHTML;
      window._wsDocScope = _wsDocScope;
      window._wsTreeContextMenu = _wsTreeContextMenu;
    }
  } catch (e) {}
