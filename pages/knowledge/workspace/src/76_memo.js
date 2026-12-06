  // ---------- right sidebar: Memo (per-folder annotations) ---------- //
  // A memo is a user comment anchored to EITHER a text selection (a quote, with
  // a best-effort re-locate anchor) OR a pointed-at element (a CSS selector,
  // via the shared pickElement picker). Memos persist per-FOLDER in that
  // folder's DIR.pylondb (backend memo_store / routes_memo) so they travel with
  // the workspace. The tab lists memos for the CURRENT folder, lets you add one
  // from the current preview, click a memo to re-locate/highlight it, or delete.

  // Current file's vfs url + its parent FOLDER url (memos are per-folder).
  function _memoFileUrl() {
    try {
      var p = state._lastPreviewPath;
      if (!p) return "";
      var u = sshUrl(p);
      return (/^vfs:\/\//.test(u)) ? u : "";
    } catch (e) { return ""; }
  }
  function _memoFolderUrl(fileUrl) {
    fileUrl = fileUrl || _memoFileUrl();
    if (!fileUrl) return "";
    // strip any ?query + the last /segment → the parent folder url
    var base = String(fileUrl).split("?")[0].replace(/\/+$/, "");
    var slash = base.lastIndexOf("/");
    return slash > ("vfs://".length) ? base.slice(0, slash) : base;
  }
  function _memoFileName(fileUrl) {
    var base = String(fileUrl || "").split("?")[0].replace(/\/+$/, "");
    return base.slice(base.lastIndexOf("/") + 1) || base;
  }

  // Capture the live text selection INSIDE the preview content as {quote, anchor}.
  // anchor is a best-effort re-locate hint (the containing element's selector +
  // the quote), used to re-highlight on click; never required for persistence.
  function _memoSelection() {
    try {
      var sel = window.getSelection && window.getSelection();
      if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
      var quote = String(sel.toString() || "").trim();
      if (!quote) return null;
      var host = (typeof _contentBody === "function") ? _contentBody() : null;
      var node = sel.anchorNode;
      // ensure the selection is within the preview content (not the sidebar)
      if (host && node && !host.contains(node.nodeType === 1 ? node : node.parentNode)) return null;
      var el = (node && node.nodeType === 1) ? node : (node && node.parentNode);
      var anchor = {};
      try {
        if (el && el.closest) {
          var blk = el.closest("p,li,h1,h2,h3,h4,td,th,pre,div");
          if (blk) anchor.block = (typeof _memoCssSelector === "function") ? _memoCssSelector(blk) : "";
        }
      } catch (e) {}
      anchor.quote = quote.slice(0, 200);
      return { quote: quote.slice(0, 4000), anchor: anchor };
    } catch (e) { return null; }
  }

  // A compact CSS-selector builder (mirrors the feedback picker's) for the
  // selection's containing block, so text memos can also re-locate on click.
  function _memoCssSelector(el) {
    try {
      if (el.id) return "#" + el.id;
      var parts = [], node = el, depth = 0;
      while (node && node.nodeType === 1 && node !== document.body && depth < 4) {
        var sel = node.tagName.toLowerCase();
        var parent = node.parentNode;
        if (parent) {
          var sibs = [].slice.call(parent.children).filter(function (c) { return c.tagName === node.tagName; });
          if (sibs.length > 1) sel += ":nth-of-type(" + (sibs.indexOf(node) + 1) + ")";
        }
        parts.unshift(sel);
        if (node.id) { parts[0] = "#" + node.id; break; }
        node = node.parentNode; depth++;
      }
      return parts.join(" > ");
    } catch (e) { return ""; }
  }

  // Prompt for a comment then POST the memo. ``cap`` = {kind, quote?, selector?,
  // anchor?} from a selection or a pick. Re-renders the tab on success.
  function _memoSave(cap) {
    var fileUrl = _memoFileUrl();
    var dir = _memoFolderUrl(fileUrl);
    if (!dir) { status("open a file first — memos attach to the current folder"); return; }
    var what = cap.kind === "element" ? ("element " + (cap.selector || "")) : ('"' + (cap.quote || "").slice(0, 60) + '"');
    var comment = window.prompt("Memo on " + what + "\n\nComment:", "");
    if (comment == null) return;             // cancelled
    comment = comment.trim(); if (!comment) return;
    jpost("/v1/ws/memo/add", {
      dir: dir, fileUrl: fileUrl, file: _memoFileName(fileUrl),
      comment: comment, kind: cap.kind,
      quote: cap.quote || "", selector: cap.selector || "", anchor: cap.anchor || {}
    }).then(function (r) {
      if (r && r.j && r.j.ok) { status("memo saved"); _memoRefresh(); }
      else { status("memo save failed" + ((r && r.j && r.j.error) ? (": " + r.j.error) : "")); }
    }).catch(function (e) { status("memo save error: " + (e && e.message)); });
  }

  // Add from the CURRENT text selection (if any) — the primary entry point.
  function _memoAddSelection() {
    var s = _memoSelection();
    if (!s) { status("select some text in the preview first, then click ✎ Add memo"); return; }
    _memoSave({ kind: "text", quote: s.quote, anchor: s.anchor });
  }
  // Add by POINTING at an element (reuses the shared feedback picker).
  function _memoAddElement() {
    if (typeof pickElement !== "function") { status("element picker unavailable"); return; }
    state._fbPicking = true;
    pickElement(function (p) {
      state._fbPicking = false;
      if (!p) return;
      _memoSave({ kind: "element", selector: p.selector, anchor: { quote: (p.text || "").slice(0, 200) } });
    });
  }

  // Re-locate + flash a memo's target in the preview (best-effort).
  function _memoLocate(m) {
    try {
      var host = (typeof _contentBody === "function") ? _contentBody() : null;
      if (!host) return;
      var sel = m.selector || (m.anchor && m.anchor.block) || "";
      var el = sel ? host.querySelector(sel) : null;
      if (!el && m.quote) {
        // text fallback: find the first element containing the quote
        var all = host.querySelectorAll("p,li,h1,h2,h3,h4,td,th,pre,span,div");
        for (var i = 0; i < all.length; i++) {
          if ((all[i].textContent || "").indexOf(m.quote.slice(0, 40)) >= 0) { el = all[i]; break; }
        }
      }
      if (!el) { status("couldn't locate this memo's target in the current view"); return; }
      el.scrollIntoView({ block: "center", behavior: "smooth" });
      var _bg = el.style.background, _tr = el.style.transition;
      el.style.transition = "background .2s"; el.style.background = "var(--accent-bg,rgba(88,101,242,0.28))";
      setTimeout(function () { el.style.background = _bg; el.style.transition = _tr; }, 1400);
    } catch (e) { status("locate error"); }
  }

  function _memoDelete(m) {
    var dir = _memoFolderUrl(m.fileUrl) || _memoFolderUrl();
    if (!dir) return;
    jpost("/v1/ws/memo/delete", { dir: dir, id: m.id }).then(function (r) {
      if (r && r.j && r.j.ok) { status("memo deleted"); _memoRefresh(); }
    }).catch(function () {});
  }

  var _memoHost = null;
  function _memoRefresh() { if (_memoHost && _memoHost.isConnected) renderMemo(_memoHost); }

  function renderMemo(host) {
    _memoHost = host;
    state._rightTab = "memo";
    var fileUrl = _memoFileUrl();
    var dir = _memoFolderUrl(fileUrl);
    var fname = _memoFileName(fileUrl);
    var head =
      '<div style="padding:10px;display:flex;flex-direction:column;height:100%;min-height:0">' +
        '<div style="font-size:12px;color:var(--text-muted,#9aa0a6);margin-bottom:8px;line-height:1.5">' +
          'Memos are saved per-folder in <code>' + esc(dir ? (_memoFileName(dir) + ".pylondb") : "DIR.pylondb") + '</code>. ' +
          'Select text in the preview then <b>✎ Add</b>, or <b>🎯 Point</b> at an element.</div>' +
        '<div style="display:flex;gap:6px;margin-bottom:8px">' +
          '<button id="memo-add" class="ai-btn ai-btn-primary" style="font-size:12px"' + (dir ? '' : ' disabled') + '>✎ Add (selection)</button>' +
          '<button id="memo-point" class="ai-btn" style="font-size:12px"' + (dir ? '' : ' disabled') + '>🎯 Point</button>' +
          '<button id="memo-refresh" class="ai-btn" style="font-size:12px" title="reload">↻</button></div>' +
        (fileUrl ? ('<div style="font-size:11px;color:var(--text-dim,#6b7280);margin-bottom:6px">current: ' + esc(fname) + '</div>') :
                   '<div class="ws-hint" style="margin-bottom:6px">open a file to add memos for its folder</div>') +
        '<div id="memo-list" style="flex:1;min-height:0;overflow:auto"></div>' +
      '</div>';
    host.innerHTML = head;
    host.querySelector("#memo-add").onclick = _memoAddSelection;
    host.querySelector("#memo-point").onclick = _memoAddElement;
    host.querySelector("#memo-refresh").onclick = _memoRefresh;
    var listEl = host.querySelector("#memo-list");
    if (!dir) { listEl.innerHTML = ''; return; }
    listEl.innerHTML = '<div class="ws-hint">loading…</div>';
    // List ALL memos in the folder (not just the current file) so you see the
    // whole folder's annotations; the current file's are marked.
    jget("/v1/ws/memo/list?dir=" + encodeURIComponent(dir)).then(function (r) {
      var memos = (r && r.j && r.j.memos) || [];
      if (!memos.length) { listEl.innerHTML = '<div class="ws-hint">no memos in this folder yet</div>'; return; }
      listEl.innerHTML = memos.map(function (m) {
        var badge = m.kind === "element" ? "🎯" : "✎";
        var target = m.kind === "element" ? esc(m.selector || "(element)") : ('“' + esc((m.quote || "").slice(0, 80)) + '”');
        var onThis = (m.fileUrl && m.fileUrl === fileUrl);
        return '<div class="memo-item" data-id="' + esc(m.id) + '" style="border:1px solid var(--border,#3f4147);border-radius:6px;padding:8px;margin-bottom:6px;' +
            (onThis ? 'border-left:3px solid var(--accent,#5865f2);' : '') + '">' +
          '<div style="font-size:13px;white-space:pre-wrap;word-break:break-word">' + esc(m.comment || "") + '</div>' +
          '<div style="font-size:11px;color:var(--accent,#7aa2f7);margin-top:4px;word-break:break-all">' + badge + ' ' + target + '</div>' +
          '<div style="font-size:10px;color:var(--text-dim,#6b7280);margin-top:3px;display:flex;justify-content:space-between;align-items:center">' +
            '<span>' + esc(m.file || _memoFileName(m.fileUrl)) + (m.author ? (' · ' + esc(m.author)) : '') + '</span>' +
            '<span><a href="#" class="memo-loc" style="color:var(--accent,#7aa2f7);margin-right:8px">locate</a>' +
            '<a href="#" class="memo-del" style="color:var(--color-danger,#ed4245)">delete</a></span></div>' +
        '</div>';
      }).join("");
      [].forEach.call(listEl.querySelectorAll(".memo-item"), function (el) {
        var id = el.getAttribute("data-id");
        var m = memos.filter(function (x) { return x.id === id; })[0];
        var loc = el.querySelector(".memo-loc"), del = el.querySelector(".memo-del");
        if (loc) loc.onclick = function (e) { e.preventDefault(); _memoLocate(m); };
        if (del) del.onclick = function (e) { e.preventDefault(); if (window.confirm("Delete this memo?")) _memoDelete(m); };
      });
    }).catch(function (e) { listEl.innerHTML = '<div class="ws-hint" style="color:var(--color-danger,#ed4245)">load error: ' + esc(e && e.message) + '</div>'; });
  }
