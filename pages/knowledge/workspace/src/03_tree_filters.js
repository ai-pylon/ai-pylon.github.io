  // A reusable FILTER WIDGET for a tree toolbar: a mode dropdown (Filter | Find)
  // + a text input. This REPLACES the old 🔎 Search button.
  //   • FILTER (default): live client-side filter of the VISIBLE tree rows by
  //     name (hides non-matching .tree-row rows + keeps their ancestors) — no
  //     round-trip, instant as you type. Supports a plain substring or /regex/.
  //   • FIND: on Enter, runs the full-text folder-index search via findFn()
  //     (the content search the Search button used to open).
  // Returns the toolbar fragment's root element; caller appends it. feHostGetter
  // returns the live tree host element (rows are queried fresh each keystroke so
  // it works after re-renders). findFn(query) is optional (Find mode).
  function _treeFilterWidget(feHostGetter, findFn, opts) {
    opts = opts || {};
    // opts.dirRel()  -> the workspace-relative dir to scope name/text search to
    //                   ("" = root). opts.openRel(rel, isDir) -> open/reveal a hit.
    var wrap = document.createElement("div");
    wrap.style.cssText = "display:flex;flex-direction:column;gap:0;flex:1 1 auto;min-width:0";
    wrap.innerHTML =
      '<div class="tf-row" style="display:flex;align-items:center;gap:0;min-width:0">' +
        '<select class="tf-mode ai-input" title="Filter = hide non-matching EXPANDED rows live. ' +
          'Find name = search file/folder NAMES across the workspace subtree. ' +
          'Find text = search file CONTENTS (PylonDB index, or file-read)." ' +
          'style="flex:0 0 auto;font-size:12px;padding:3px 4px;border-top-right-radius:0;border-bottom-right-radius:0;border-right:0">' +
          '<option value="filter">Filter</option>' +
          '<option value="name">Find name</option>' +
          '<option value="text">Find text</option>' +
        '</select>' +
        '<input class="tf-input ai-input" type="text" placeholder="filter by name (/regex/ ok)" ' +
          'style="flex:1 1 auto;min-width:0;font-size:12px;padding:3px 6px;border-top-left-radius:0;border-bottom-left-radius:0">' +
        '<button class="tf-go ai-btn" type="button" title="Search / apply filter" ' +
          'style="flex:0 0 auto;font-size:12px;padding:3px 9px;margin-left:4px">🔎</button>' +
      '</div>' +
      '<div class="tf-opts" style="display:flex;align-items:center;gap:10px;padding:3px 2px;font-size:11px;color:var(--text-muted,#9aa0a6)">' +
        '<label style="display:flex;align-items:center;gap:4px;cursor:pointer" title="Match case exactly"><input type="checkbox" class="tf-case"> case sensitive</label>' +
        '<label style="display:flex;align-items:center;gap:4px;cursor:pointer" title="Show dot files and folders (.pylon-ws, .git, ...)"><input type="checkbox" class="tf-hidden"> show hidden</label>' +
        '<label class="tf-subf-wrap" style="display:none;align-items:center;gap:4px;cursor:pointer"><input type="checkbox" class="tf-subf" checked> include subfolders</label>' +
        '<label class="tf-fileread-wrap" style="display:none;align-items:center;gap:4px;cursor:pointer"><input type="checkbox" class="tf-fileread"> search by file read (no index)</label>' +
      '</div>' +
      '<div class="tf-results" style="display:none;max-height:260px;overflow:auto;border:1px solid var(--border,#d0d7de);border-radius:4px;margin-top:3px;font-size:12px"></div>';
    var modeEl = wrap.querySelector(".tf-mode"), inp = wrap.querySelector(".tf-input");
    var goEl = wrap.querySelector(".tf-go");
    var optsEl = wrap.querySelector(".tf-opts"), subfEl = wrap.querySelector(".tf-subf");
    var caseEl = wrap.querySelector(".tf-case"), subfWrap = wrap.querySelector(".tf-subf-wrap");
    var fileReadEl = wrap.querySelector(".tf-fileread"), fileReadWrap = wrap.querySelector(".tf-fileread-wrap");
    var resEl = wrap.querySelector(".tf-results");
    function _mkMatch(q) {
      q = String(q || "").trim();
      if (!q) return null;
      var cs = caseEl && caseEl.checked;   // case sensitive?
      var m = q.match(/^\/(.*)\/([a-z]*)$/);
      if (m) {
        // Regex: honor explicit flags; else default-insensitive UNLESS the
        // case-sensitive box is ticked.
        var flags = m[2] || (cs ? "" : "i");
        try { var re = new RegExp(m[1], flags); return function (s) { return re.test(s); }; } catch (e) {}
      }
      if (cs) { return function (s) { return String(s || "").indexOf(q) >= 0; }; }
      var lc = q.toLowerCase();
      return function (s) { return String(s || "").toLowerCase().indexOf(lc) >= 0; };
    }
    var _rowCache = null, _rowCacheHost = null, _rowCacheAt = 0;
    var _ROW_CACHE_TTL = 400;
    function _rows(host) {
      var now = Date.now();
      if (_rowCache && _rowCacheHost === host && (now - _rowCacheAt) < _ROW_CACHE_TTL) return _rowCache;
      _rowCache = host.querySelectorAll(".tree-row");
      _rowCacheHost = host; _rowCacheAt = now;
      return _rowCache;
    }
    function _applyFilter() {
      if (modeEl.value !== "filter") return;
      var host = feHostGetter && feHostGetter();
      if (!host) return;
      var _t0 = (window.performance && performance.now) ? performance.now() : Date.now();
      var match = _mkMatch(inp.value);
      var rows = _rows(host);
      if (!match) { [].forEach.call(rows, function (r) { r.style.display = ""; }); return; }
      var shown = Object.create(null), hidden = [];
      [].forEach.call(rows, function (r) {
        var p = r.getAttribute("data-path") || "";
        var leaf = p ? p.split("/").pop() : "";
        var hit = match(r.textContent || "") || (leaf && match(leaf));
        if (hit) { r.style.display = ""; if (p) shown[p] = true; }
        else { r.style.display = "none"; if (p) hidden.push({ row: r, path: p }); }
      });
      var shownPaths = Object.keys(shown);
      if (shownPaths.length) {
        for (var i = 0; i < hidden.length; i++) {
          var hp = hidden[i].path + "/";
          for (var j = 0; j < shownPaths.length; j++) {
            if (shownPaths[j].indexOf(hp) === 0) { hidden[i].row.style.display = ""; break; }
          }
        }
      }
      try {
        var _t1 = (window.performance && performance.now) ? performance.now() : Date.now();
        _recordClientMetric("tree_filter_ms", _t1 - _t0);
      } catch (e) {}
    }
    function _clearFilter() {
      var host = feHostGetter && feHostGetter();
      if (!host) return;
      _rowCache = null;
      [].forEach.call(host.querySelectorAll(".tree-row"), function (r) { r.style.display = ""; });
    }
    // --- server-side NAME / TEXT(file-read) search → results panel -----------
    function esc2(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
    function _showResults(html) { resEl.innerHTML = html; resEl.style.display = html ? "" : "none"; }
    function _runNameOrGrep() {
      var q = (inp.value || "").trim();
      if (!q) { _showResults(""); return; }
      var dir = (typeof opts.dirRel === "function" ? (opts.dirRel() || "") : "");
      var sub = subfEl.checked ? "1" : "0";
      _showResults('<div style="padding:6px 8px;color:var(--text-muted,#9aa0a6)">searching…</div>');
      var isText = (modeEl.value === "text" && fileReadEl.checked);
      // 'text' mode without file-read → delegate to the PylonDB index dialog (findFn).
      if (modeEl.value === "text" && !fileReadEl.checked) {
        _showResults("");
        if (typeof findFn === "function") findFn(q);
        return;
      }
      var ep = (modeEl.value === "name" ? "/v1/ws/fs/find-name" : "/v1/ws/fs/grep") +
        "?q=" + encodeURIComponent(q) + "&dir=" + encodeURIComponent(dir) + "&subfolders=" + sub +
        "&case=" + (caseEl && caseEl.checked ? "1" : "0");
      jget(ep).then(function (r) {
        var j = (r && r.j) || {};
        if (!j.ok) { _showResults('<div style="padding:6px 8px;color:var(--color-danger,#cf222e)">' + esc2(j.error || "search failed") + '</div>'); return; }
        var hits = j.hits || [];
        // #3: hide dot-entries in results unless 'Show hidden files' is on.
        try {
            if (typeof showHiddenFiles !== "function" || !showHiddenFiles()) {
                hits = hits.filter(function (h) {
                    var nm = h.name || (h.rel || "").split("/").pop() || "";
                    if (nm.charAt(0) === ".") return false;
                    // also drop anything living under a dot-dir (e.g. .pylon-ws/*)
                    return (h.rel || "").split("/").every(function (seg) { return seg.charAt(0) !== "."; });
                });
            }
        } catch (e) {}
        if (!hits.length) { _showResults('<div style="padding:6px 8px;color:var(--text-muted,#9aa0a6)">no matches</div>'); return; }
        // #14: scope indicator — is the search the whole workspace or this folder?
        var scopeLabel = dir ? ("in /" + esc2(dir)) : "whole workspace";
        var head = '<div style="padding:4px 8px;color:var(--text-muted,#64748b);border-bottom:1px solid var(--border,#d0d7de)">' +
          hits.length + (j.truncated ? "+" : "") + " match" + (hits.length === 1 ? "" : "es") +
          (isText && j.scanned != null ? (" · " + j.scanned + " files read") : "") +
          ' <span style="color:var(--text-dim,#94a3b8)">· ' + scopeLabel + '</span>' +
          (j.instancesQueried != null ? (' <span style="color:var(--text-dim,#94a3b8)">· ' + (j.instancesHit || 0) + "/" + j.instancesQueried + " pods" + (j.partial ? " (partial)" : "") + '</span>') : "") +
          "</div>";
        var rows = hits.map(function (h, i) {
          var loc = isText ? ('<span style="color:var(--text-dim,#6b7280)">:' + (h.line || "") + "</span>") : "";
          var sub2 = isText ? ('<div style="font-size:11px;color:var(--text-muted,#64748b);margin-top:1px">' + esc2((h.snippet || "").slice(0, 160)) + "</div>") : "";
          var icon = (h.is_dir ? "📁" : "📄");
          // #6: source badge for a hit that came from a mounted instance / named index.
          var srcBadge = "";
          if (h.instance) srcBadge = '<span title="' + esc2(h.instance) + '" style="margin-left:6px;font-size:9px;padding:1px 4px;border-radius:3px;background:var(--bg-accent,#eef2ff);color:var(--text-accent,#4338ca)">🛰 ' + esc2((h.instance || "").replace(/^https?:\/\//, "").split("/")[0]) + "</span>";
          else if (h.indexName && h.indexName !== "workspace") srcBadge = '<span style="margin-left:6px;font-size:9px;padding:1px 4px;border-radius:3px;background:var(--bg-subtle,#f3f4f6);color:var(--text-muted,#6b7280)">' + esc2(h.indexName) + "</span>";
          return '<div class="tf-hit" data-rel="' + esc2(h.rel || "") + '" data-dir="' + (h.is_dir ? "1" : "0") + '" ' +
            'style="padding:5px 8px;cursor:pointer;border-bottom:1px solid var(--border,#eceff2)">' +
            '<div style="font-weight:600;color:var(--text-primary,#1a1a1a)">' + icon + " " + esc2(h.name || h.rel) + loc + srcBadge + "</div>" +
            '<div style="font-size:10px;color:var(--text-dim,#6b7280)">' + esc2(h.rel || "") + "</div>" + sub2 + "</div>";
        }).join("");
        _showResults(head + rows);
        [].forEach.call(resEl.querySelectorAll(".tf-hit"), function (el) {
          el.onmouseenter = function () { el.style.background = "var(--bg-hover,rgba(0,0,0,.05))"; };
          el.onmouseleave = function () { el.style.background = ""; };
          el.onclick = function () {
            var rel = el.getAttribute("data-rel"), isDir = el.getAttribute("data-dir") === "1";
            try { if (typeof opts.openRel === "function") opts.openRel(rel, isDir); } catch (e) {}
          };
        });
      }).catch(function (e) { _showResults('<div style="padding:6px 8px;color:var(--color-danger,#cf222e)">' + esc2(String(e)) + '</div>'); });
    }
    var _deb = null;
    inp.addEventListener("input", function () {
      if (modeEl.value !== "filter") return;
      if (_deb) clearTimeout(_deb);
      _deb = setTimeout(_applyFilter, 120);
    });
    inp.addEventListener("keydown", function (e) {
      if (e.key !== "Enter") return;
      if (modeEl.value === "name" || modeEl.value === "text") _runNameOrGrep();
    });
    goEl.addEventListener("click", function () {
      if (modeEl.value === "filter") _applyFilter();
      else _runNameOrGrep();
    });
    // ONE dot-entry policy (see 08_hidden_entries.js): the toggle re-lists both trees.
    var hiddenEl = wrap.querySelector(".tf-hidden");
    if (hiddenEl) {
      try { hiddenEl.checked = showHiddenFiles(); } catch (e) {}
      hiddenEl.addEventListener("change", function () {
        try { setShowHiddenFiles(hiddenEl.checked); } catch (e) {}
        if (inp.value.trim() && modeEl.value !== "filter") _runNameOrGrep();
      });
    }
    subfEl.addEventListener("change", function () { if (inp.value.trim() && modeEl.value !== "filter") _runNameOrGrep(); });
    fileReadEl.addEventListener("change", function () { if (inp.value.trim() && modeEl.value === "text") _runNameOrGrep(); });
    caseEl.addEventListener("change", function () {
      // Case toggle re-applies: live filter, or re-runs an active name/text search.
      if (modeEl.value === "filter") { if (inp.value.trim()) _applyFilter(); }
      else if (inp.value.trim()) _runNameOrGrep();
    });
    function _syncMode() {
      var m = modeEl.value;
      goEl.style.display = "";          // Search button present in ALL modes
      optsEl.style.display = "flex";    // opts row always shown (case checkbox lives here)
      subfWrap.style.display = (m === "filter") ? "none" : "flex";   // subfolders: find modes only
      fileReadWrap.style.display = (m === "text") ? "flex" : "none"; // file-read: text mode only
      if (m === "filter") {
        _showResults("");
        inp.placeholder = "filter by name (/regex/ ok)"; _applyFilter();
      } else {
        _clearFilter();
        inp.placeholder = (m === "name")
          ? "find files/folders by name — Enter or 🔎"
          : "find text in files — Enter or 🔎";
      }
    }
    modeEl.addEventListener("change", _syncMode);
    // PERSIST the selected MODE per tab (opts.persistKey), so reopening the
    // filter restores the last mode (Filter / Find name / Find text) the user
    // chose on that tab — alongside the collapse state (_collapsibleFilterBar).
    try {
      if (opts.persistKey) {
        var _mk = "remote_ws.filterMode." + opts.persistKey;
        var _saved = null; try { _saved = localStorage.getItem(_mk); } catch (e) {}
        if (_saved && /^(filter|name|text)$/.test(_saved)) { modeEl.value = _saved; }
        modeEl.addEventListener("change", function () { try { localStorage.setItem(_mk, modeEl.value); } catch (e) {} });
        // Apply the restored mode's UI (placeholder/opts rows) on build.
        try { _syncMode(); } catch (e) {}
      }
    } catch (e) {}
    return wrap;
  }

  // Wrap a filter/search element in a COLLAPSIBLE bar: a thin always-visible
  // header (🔍 Filter) that toggles the inner filter's visibility to SAVE SPACE.
  // Collapse state is persisted per ``key`` so each tab remembers it. Returns the
  // container to append; the inner filter is created lazily on first expand (via
  // ``buildInner`` → an Element) so a collapsed pane costs nothing until opened.
  // Used by the Workspace/Endpoint trees AND the Opened/History tabs.
  function _collapsibleFilterBar(buildInner, key, placement) {
    var storeKey = "remote_ws.filterCollapsed." + (key || "default");
    var collapsed = true;
    try { collapsed = localStorage.getItem(storeKey) !== "0"; } catch (e) { collapsed = true; }  // default COLLAPSED
    var bottom = (placement === "bottom");
    var box = document.createElement("div");
    box.style.cssText = "display:flex;flex-direction:column;flex:1 1 auto;min-width:0;align-self:stretch";
    var head = document.createElement("div");
    head.style.cssText = "display:flex;align-items:center;gap:6px;cursor:pointer;padding:2px 2px;" +
      "font-size:11px;color:var(--text-muted,#9aa0a6);user-select:none";
    // Twisty points the way the pane OPENS: ▸→▾ for a top bar (opens downward),
    // ▸→▴ for a BOTTOM bar (the inner appears ABOVE the header, opening upward).
    var _twisty = function () { return collapsed ? "▸" : (bottom ? "▴" : "▾"); };
    head.innerHTML = '<span class="cfb-twisty" style="display:inline-block;width:10px">' + _twisty() + '</span>' +
      '<span>🔍 Filter / Find</span>';
    var inner = document.createElement("div");
    inner.style.cssText = "min-width:0";   // block layout; the widget sizes itself
    inner.style.display = collapsed ? "none" : "block";
    var _built = false;
    function _ensureInner() {
      if (_built) return;
      _built = true;
      try { var el = buildInner(); if (el) inner.appendChild(el); } catch (e) {}
    }
    if (!collapsed) _ensureInner();
    head.onclick = function () {
      collapsed = !collapsed;
      try { localStorage.setItem(storeKey, collapsed ? "1" : "0"); } catch (e) {}
      var tw = head.querySelector(".cfb-twisty"); if (tw) tw.textContent = _twisty();
      if (!collapsed) { _ensureInner(); inner.style.display = "block"; try { var i = inner.querySelector(".tf-input,input"); if (i) i.focus(); } catch (e) {} }
      else { inner.style.display = "none"; }
    };
    // Bottom placement → inner ABOVE header (expands upward); else header first.
    if (bottom) { box.appendChild(inner); box.appendChild(head); }
    else { box.appendChild(head); box.appendChild(inner); }
    return box;
  }
  try { if (typeof window !== "undefined") window._collapsibleFilterBar = _collapsibleFilterBar; } catch (e) {}
  try { state.mounts = JSON.parse(_ls.get("mounts") || "[]") || []; } catch (e) { state.mounts = []; }
  // Cross-instance endpoints (#9): other remote-ws instances (pods) added as
  // read-only browsable roots via the vfs_http transport. Each is an endpoint
  // string, e.g. "https://pod-b.internal/ns/remote-ws" or "http://host:8767".
  try { state.instances = JSON.parse(_ls.get("instances") || "[]") || []; } catch (e) { state.instances = []; }

