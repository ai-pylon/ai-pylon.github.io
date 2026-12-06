  // PylonDB structural preview, with transport reads supplied by the host.
  function _createPylonDbStructureRenderer({esc, _mountTable, readChildren, readNode, _pdbTablesFallback}) {
    // ---- Structural PylonDB renderer -------------------------------------
    function _pdbStatusColor(s) {
      return s === "full" ? "#1a7f37" : s === "parsed" ? "#7aa2f7" :
             s === "partial" ? "#faa61a" : s === "stub" ? "#949ba4" : "#949ba4";
    }
    function _pdbNodeRow(ctx, fileUrl, n, depth, onSelect, current) {
      var row = document.createElement("div");
      row.style.cssText = "display:flex;align-items:center;gap:6px;padding:2px 0 2px " + (8 + depth * 16) +
        "px;font-size:12px;cursor:pointer;border-radius:4px";
      var hasKids = n.childCount > 0;
      var tw = '<span class="pdb-tw" style="width:12px;flex:0 0 auto;color:var(--text-muted,#949ba4)">' + (hasKids ? "▸" : "") + '</span>';
      var typeChip = '<span style="font-size:10px;color:' + _pdbStatusColor(n.status) + '">' + esc(n.type || "?") + '</span>';
      var label = esc(n.key || n.preview || ("#" + n.id));
      row.innerHTML = tw +
        '<span style="flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--text-primary,#e3e5e8)">' + label + '</span>' +
        typeChip + (hasKids ? ('<span style="font-size:10px;color:var(--text-muted,#949ba4)">' + n.childCount + '</span>') : "");
      row.onmouseenter = function () { row.style.background = "var(--bg-hover,#2a2c31)"; };
      row.onmouseleave = function () { row.style.background = ""; };
      var kidsWrap = null, expanded = false, loading = false;
      var twEl = row.querySelector(".pdb-tw");
      function toggle(e) {
        if (e) e.stopPropagation();
        if (!hasKids || !current() || loading) return;
        if (expanded) { if (kidsWrap) kidsWrap.style.display = "none"; twEl.textContent = "▸"; expanded = false; return; }
        if (kidsWrap) { kidsWrap.style.display = ""; twEl.textContent = "▾"; expanded = true; return; }
        twEl.textContent = "…";
        loading = true;
        Promise.resolve().then(() => readChildren(ctx, fileUrl, n.id))
          .then(function (cj) {
            if (!current() || !row.parentNode) return;
            kidsWrap = document.createElement("div");
            (cj && cj.children || []).forEach(function (c) { kidsWrap.appendChild(_pdbNodeRow(ctx, fileUrl, c, depth + 1, onSelect, current)); });
            row.parentNode.insertBefore(kidsWrap, row.nextSibling);
            twEl.textContent = "▾"; expanded = true;
          }).catch(function () { if (!current()) return; twEl.textContent = "▸"; }).finally(function () { loading = false; });
      }
      twEl.onclick = toggle;
      row.onclick = function () { if (current()) onSelect(n); };   // clicking the row → Data view
      return row;
    }
    function _pdbRenderStructural(ctx, fileUrl, j) {
      var c = j.counts || {};
      var shell =
        '<div style="flex:0 0 auto;padding:8px 12px;font-size:12px;color:var(--text-primary,#e3e5e8);border-bottom:1px solid var(--border,#3f4147)">' +
          '🗂 <b>' + esc(ctx.name || "PylonDB") + '</b> <span style="color:var(--text-muted,#949ba4)">· ' +
          (c.nodes || 0) + ' nodes · ' + (c.types || 0) + ' types · ' + (c.edges || 0) + ' edges' +
          ((c.memos || 0) ? (' · ' + c.memos + ' memo' + (c.memos === 1 ? '' : 's')) : '') + '</span>' +
          '<span style="float:right"><a href="#" class="pdb-tabsview" style="font-size:11px;color:var(--text-muted,#949ba4)">SQLite tables ⤵</a></span></div>' +
        '<div class="pdb-nav" style="flex:0 0 auto;display:flex;gap:4px;padding:6px 12px;border-bottom:1px solid var(--border,#3f4147)">' +
          '<button class="pdb-nav-b" data-v="structure" style="font-size:12px;padding:3px 10px;border-radius:12px;cursor:pointer;border:1px solid var(--border,#3f4147);background:var(--accent,#5865f2);color:#fff">Structure</button>' +
          '<button class="pdb-nav-b" data-v="data" style="font-size:12px;padding:3px 10px;border-radius:12px;cursor:pointer;border:1px solid var(--border,#3f4147);background:var(--bg-elevated,#2b2d31);color:var(--text-primary,#e3e5e8)">Data</button>' +
          '<button class="pdb-nav-b" data-v="memo" style="font-size:12px;padding:3px 10px;border-radius:12px;cursor:pointer;border:1px solid var(--border,#3f4147);background:var(--bg-elevated,#2b2d31);color:var(--text-primary,#e3e5e8)">Memo' + ((c.memos || 0) ? (' (' + c.memos + ')') : '') + '</button></div>' +
        '<div class="pdb-view" style="flex:1 1 auto;min-height:0;overflow:auto"></div>';
      if (typeof _mountTable === "function") _mountTable(ctx, shell); else ctx.box.innerHTML = shell;
      var view = ctx.box.querySelector(".pdb-view");
      var selectedNode = null, generation = 0;
      function current() { return ctx.box.querySelector(".pdb-view") === view; }
      function setNav(v) {
        generation++;
        [].forEach.call(ctx.box.querySelectorAll(".pdb-nav-b"), function (b) {
          var on = b.getAttribute("data-v") === v;
          b.style.background = on ? "var(--accent,#5865f2)" : "var(--bg-elevated,#2b2d31)";
          b.style.color = on ? "#fff" : "var(--text-primary,#e3e5e8)";
        });
      }
      function showStructure() {
        if (!current()) return;
        setNav("structure"); view.innerHTML = "";
        // Type summary chips
        var types = document.createElement("div");
        types.style.cssText = "display:flex;flex-wrap:wrap;gap:5px;padding:10px 12px;border-bottom:1px solid var(--border,#3f4147)";
        types.innerHTML = (j.types || []).map(function (t) {
          return '<span style="font-size:11px;border:1px solid var(--border,#3f4147);border-radius:5px;padding:2px 8px">' +
            '<b>' + esc(t.name) + '</b> <span style="color:var(--text-muted,#949ba4)">' + t.count + '</span></span>';
        }).join("") || '<span class="ws-hint">no types</span>';
        view.appendChild(types);
        // Hierarchy tree (roots, lazy-expand)
        var tree = document.createElement("div");
        tree.style.cssText = "padding:6px 4px";
        (j.roots || []).forEach(function (n) { tree.appendChild(_pdbNodeRow(ctx, fileUrl, n, 0, onSelect, function () { return current() && view.contains(tree); })); });
        if (!(j.roots || []).length) tree.innerHTML = '<div class="ws-hint" style="padding:10px">no hierarchy nodes</div>';
        view.appendChild(tree);
      }
      function onSelect(n) {
        selectedNode = n; setNav("data"); showData();
      }
      function showData() {
        if (!current()) return;
        setNav("data"); view.innerHTML = "";
        if (!selectedNode) { view.innerHTML = '<div class="ws-hint" style="padding:12px">Click a node in Structure to see its content, metadata, and edges.</div>'; return; }
        view.innerHTML = '<div class="ws-hint" style="padding:12px">loading node…</div>';
        const version = generation, nodeId = selectedNode.id;
        Promise.resolve().then(() => readNode(ctx, fileUrl, nodeId))
          .then(function (nj) {
            if (!current() || generation !== version) return;
            if (!nj || !nj.ok) { view.innerHTML = '<div class="ws-hint" style="padding:12px;color:var(--color-danger,#ed4245)">' + esc((nj && nj.error) || "node read failed") + '</div>'; return; }
            var n = nj.node, meta = n.metadata || {};
            function kv(k, v) { return '<div style="display:flex;gap:8px;padding:3px 0"><span style="flex:0 0 32%;color:var(--text-muted,#949ba4)">' + esc(k) + '</span><span style="flex:1;min-width:0;word-break:break-word;color:var(--text-primary,#e3e5e8)">' + v + '</span></div>'; }
            var edgesHtml = "";
            var eo = (n.edges && n.edges.out) || [], ei = (n.edges && n.edges.in) || [];
            if (eo.length || ei.length) {
              edgesHtml = '<div style="margin-top:10px;font-size:11px;color:var(--text-muted,#949ba4)">Edges</div>' +
                eo.map(function (e) { return '<div style="font-size:12px">→ <span style="color:var(--accent,#7aa2f7)">' + esc(e.type) + '</span> ' + esc(e.targetKey || ("#" + e.target)) + '</div>'; }).join("") +
                ei.map(function (e) { return '<div style="font-size:12px">← <span style="color:var(--accent,#7aa2f7)">' + esc(e.type) + '</span> ' + esc(e.sourceKey || ("#" + e.source)) + '</div>'; }).join("");
            }
            var metaHtml = Object.keys(meta).length
              ? ('<div style="margin-top:10px;font-size:11px;color:var(--text-muted,#949ba4)">Metadata</div><pre style="font-size:11px;white-space:pre-wrap;word-break:break-word;background:var(--bg-elevated,#2b2d31);padding:8px;border-radius:6px;margin:4px 0 0">' + esc(JSON.stringify(meta, null, 2)) + '</pre>')
              : "";
            view.innerHTML = '<div style="padding:12px;font-size:13px">' +
              '<div style="font-weight:600;margin-bottom:6px">' + esc(n.key || ("#" + n.id)) + '</div>' +
              kv("type", esc(n.type) + ' <span style="color:var(--text-muted,#949ba4)">(' + esc(n.kind) + ')</span>') +
              kv("status", '<span style="color:' + _pdbStatusColor(n.status) + '">' + esc(n.status || "?") + '</span>') +
              (n.description ? kv("description", esc(n.description)) : "") +
              (n.content ? ('<div style="margin-top:10px;font-size:11px;color:var(--text-muted,#949ba4)">Content</div><pre style="font-size:12px;white-space:pre-wrap;word-break:break-word;background:var(--bg-elevated,#2b2d31);padding:8px;border-radius:6px;margin:4px 0 0;max-height:40vh;overflow:auto">' + esc(n.content) + '</pre>') : "") +
              metaHtml + edgesHtml + '</div>';
          }).catch(function (e) { if (!current() || generation !== version) return; view.innerHTML = '<div class="ws-hint" style="padding:12px;color:var(--color-danger,#ed4245)">node error: ' + esc(e && e.message) + '</div>'; });
      }
      function showMemo() {
        if (!current()) return;
        setNav("memo"); view.innerHTML = "";
        var memos = j.memos || [];
        if (!memos.length) { view.innerHTML = '<div class="ws-hint" style="padding:12px">No memos in this folder. Add them from the right-sidebar <b>Memo</b> tab (highlight text or point at an element in a preview).</div>'; return; }
        view.innerHTML = '<div style="padding:10px">' + memos.map(function (m) {
          var badge = m.kind === "element" ? "🎯" : "✎";
          var target = m.kind === "element" ? esc(m.selector || "(element)") : ('“' + esc((m.quote || "").slice(0, 80)) + '”');
          return '<div style="border:1px solid var(--border,#3f4147);border-radius:6px;padding:8px;margin-bottom:6px">' +
            '<div style="font-size:13px;white-space:pre-wrap;word-break:break-word">' + esc(m.comment || "") + '</div>' +
            '<div style="font-size:11px;color:var(--accent,#7aa2f7);margin-top:4px;word-break:break-all">' + badge + ' ' + target + '</div>' +
            '<div style="font-size:10px;color:var(--text-dim,#6b7280);margin-top:3px">' + esc(m.file || "") + (m.author ? (' · ' + esc(m.author)) : '') + (m.createdAt ? (' · ' + esc(m.createdAt)) : '') + '</div></div>';
        }).join("") + '</div>';
      }
      [].forEach.call(ctx.box.querySelectorAll(".pdb-nav-b"), function (b) {
        b.onclick = function () { var v = b.getAttribute("data-v"); if (v === "structure") showStructure(); else if (v === "data") showData(); else showMemo(); };
      });
      var tv = ctx.box.querySelector(".pdb-tabsview");
      if (tv) tv.onclick = function (e) { e.preventDefault(); if (!current()) return; _pdbTablesFallback(ctx, ""); };
      showStructure();
    }

    return {_pdbRenderStructural: _pdbRenderStructural};
  }
