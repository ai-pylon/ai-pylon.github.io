// analytics/report - the START PAGE (/apps/analytics/report/): the generated reports in a left sidebar, the opened report in the content area.
//   ?spec=<vfs url of a *.report.htm>   opens that report directly (also ?src=, the workspace previewer's parameter)
//   a *.report.md (the retired markdown format) only shows how to convert it; &embed=1 + an html report is served by view/ (no chrome) - see index.htm.
// Sidebar = AppUITree: location (workspace / folder) > report, with title, last modified, block count; a search box filters all of them.
// Backend: the `list` op (a registry + a background scan: it answers from the cache at once and reports `scanning` while it walks the
// workspaces, so this page polls until the scan is done). The opened report runs in an iframe of view/ (its own TOC, id badges, refresh);
// the toolbar above it offers Check (per-id status) and Coverage (files / columns the report reads, which it does not).
(function () {
  "use strict";
  if (window.__REDIRECT__) return;
  var API = "/v1/apps/analytics/report/";
  var VIEW = "/apps/analytics/report/view/";
  var qs = new URLSearchParams(location.search);
  var S = {reports: [], tree: null, current: null, scanning: false, poll: null, sig: "", status: null, outline: {}, bstat: {}, polls: 0, statTimer: null, frame: null, bar: null, panel: null, info: null, app: null};

  function api(op, args) {
    return fetch(API + op, {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(args || {})}).then(function (r) { return r.json(); });
  }
  function el(tag, attrs, kids) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (v == null || v === false) return;
      if (k === "text") e.textContent = v;
      else if (k.slice(0, 2) === "on" && typeof v === "function") e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? "" : v);
    });
    [].concat(kids || []).forEach(function (c) { if (c != null) e.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return e;
  }
  function ago(t) {
    if (!t) return "";
    var s = Math.max(0, Date.now() / 1000 - t);
    if (s < 90) return "just now";
    if (s < 5400) return Math.round(s / 60) + " min ago";
    if (s < 129600) return Math.round(s / 3600) + " h ago";
    return new Date(t * 1000).toISOString().slice(0, 10);
  }
  function setStatus(t) { S.status = t; var n = document.getElementById("rpt-start-status"); if (n) n.textContent = t || ""; }

  // ---- the sidebar tree -------------------------------------------------------------------------------------------------
  function nodes(reports) {
    var groups = [], byGroup = {};
    reports.forEach(function (r) {
      var g = byGroup[r.group];
      if (!g) { g = byGroup[r.group] = {name: r.group, path: "g:" + r.group, icon: "\uD83D\uDCC1", hasChildren: true, data: {kind: "group"}, children: [], folders: {}}; groups.push(g); }
      var parent = g;
      if (r.folder) {
        var f = g.folders[r.folder];
        if (!f) { f = g.folders[r.folder] = {name: r.folder, path: "f:" + r.group + "/" + r.folder, icon: "\uD83D\uDCC2", hasChildren: true, data: {kind: "folder"}, children: []}; g.children.push(f); }
        parent = f;
      }
      parent.children.push({name: r.title || r.name, path: "r:" + r.id, icon: r.legacy ? "\uD83D\uDD58" : "\uD83D\uDCCA", hasChildren: !r.legacy, data: {kind: "report", r: r}});
    });
    groups.forEach(function (g) { delete g.folders; g.name += "  (" + countIn(g) + ")"; });
    return groups;
  }
  function countIn(n) { return (n.children || []).reduce(function (a, c) { return a + (c.data.kind === "report" ? 1 : countIn(c)); }, 0); }
  function decorate(node, row) {
    var d = node.data || {};
    if (d.kind === "block") { decorateBlock(node, row); return; }
    if (d.kind !== "report") return;
    var r = d.r;
    var old = row.querySelector(".rpt-s-meta"); if (old) old.remove();
    var bits = [];
    bits.push(r.blocks + " block" + (r.blocks === 1 ? "" : "s"));
    if (r.mtime) bits.push(ago(r.mtime));
    var meta = el("span", {class: "rpt-s-meta", style: "margin-left:8px;font-size:11px;color:var(--text-muted,#888);white-space:nowrap", text: bits.join(" \u00B7 ")});
    if (r.legacy) meta.appendChild(el("span", {class: "rpt-s-legacy", title: "the retired markdown format - convert it to html (pylon-server/api/analytics/report/tests/port_md_to_html.py)", style: "margin-left:6px;border:1px solid currentColor;border-radius:9px;padding:0 6px;color:var(--color-warning,#e65100)", text: "legacy - convert"}));
    row.setAttribute("data-report", r.id);
    row.setAttribute("title", r.path);
    row.appendChild(meta);
  }
  function renderSidebar(host) {
    host.style.cssText = "display:flex;flex-direction:column;height:100%;min-height:0";
    var top = el("div", {style: "display:flex;gap:6px;align-items:center;padding:6px 8px"}, [
      el("strong", {text: "Generated reports"}),
      el("span", {style: "flex:1"}),
      el("button", {type: "button", class: "btn sm", id: "rpt-s-expand", text: "\u229E", title: "Expand all", "aria-label": "Expand all", onclick: function () { if (S.tree) S.tree.expandAll(); }}),
      el("button", {type: "button", class: "btn sm", id: "rpt-s-collapse", text: "\u229F", title: "Collapse all", "aria-label": "Collapse all", onclick: function () { if (S.tree) S.tree.collapseAll(); }}),
      el("button", {type: "button", class: "btn sm", id: "rpt-s-refresh", text: "Rescan", title: "rescan the workspaces for reports", onclick: function () { load(true); }})]);
    var box = el("div", {style: "flex:1;min-height:0;overflow:auto"});
    var st = el("div", {id: "rpt-start-status", "aria-live": "polite", style: "padding:4px 8px;font-size:11px;color:var(--text-muted,#888)"});
    host.append(top, box, st);
    S.tree = AppUITree.create({
      container: box, searchable: true, searchPlaceholder: "Search reports\u2026", storageKey: "report.start.tree", id: "report-start", route: false,
      matchFn: function (n, q) { var r = (n.data || {}).r; return (n.name || "").toLowerCase().indexOf(q) >= 0 || !!(r && (r.path.toLowerCase().indexOf(q) >= 0 || (r.title || "").toLowerCase().indexOf(q) >= 0)); },
      decorateRow: decorate,
      onExpand: function (n, cb) {
        var d = n.data || {};
        if (n.children) return cb(n.children);
        if (d.kind === "report") return loadOutline(d.r).then(cb, function () { cb([]); });
        cb([]);
      },
      onSelect: function (n) {
        var d = n.data || {};
        if (d.kind === "report") open(d.r);
        else if (d.kind === "block" || d.kind === "section") focusId(d.id, d.rid);
      }
    });
    load(false);
  }
  function load(refresh) {
    return api("list", refresh ? {refresh: true} : {}).then(function (j) {
      if (!j || j.ok === false) { setStatus("could not list reports: " + ((j && j._error) || "")); return; }
      S.reports = j.reports || [];
      var sig = S.reports.map(function (r) { return r.id + ":" + r.mtime + ":" + r.blocks; }).join("|");
      if (sig !== S.sig && S.tree) { S.sig = sig; S.tree.setRoots(nodes(S.reports)); if (S.current) { S.tree.setActive("r:" + S.current.id); seedOutline(S.current); } }
      var legacy = S.reports.filter(function (r) { return r.legacy; }).length;
      setStatus(S.reports.length + " report" + (S.reports.length === 1 ? "" : "s") + (legacy ? " (" + legacy + " legacy)" : "") + (j.scanning ? " \u00B7 scanning the workspaces\u2026" : ""));
      S.scanning = !!j.scanning;
      clearTimeout(S.poll);
      if (j.scanning) S.poll = setTimeout(function () { load(false); }, 1500);
      if (!S.current && !S.opened) { S.opened = true; var want = qs.get("spec") || qs.get("src"); if (want) openUrl(want); }
    }).catch(function (e) { setStatus("could not list reports: " + e.message); });
  }

  // ---- the outline: a report node expands to its sections (S1 ...) and blocks (V1, M1, C3 ... kind icon + title + status dot) -------------
  var KIND_ICON = {chart: "\uD83D\uDCC8", table: "\uD83D\uDCCB", metric: "\uD83D\uDD22", verdict: "\u2696\uFE0F", note: "\uD83D\uDCDD", timeline: "\uD83D\uDD52", tree: "\uD83C\uDF33", json: "{}"};
  var DOT = {ok: "#2e7d32", error: "#c62828", pending: "#f9a825", empty: "#9e9e9e"};
  function outlineNodes(r, j) {
    var secs = {}, top = [];
    (j.sections || []).forEach(function (s) {
      secs[s.id] = {name: s.id + "  " + (s.title || ""), path: "s:" + r.id + "/" + s.id, icon: "\uD83D\uDCD1", hasChildren: false, children: [], data: {kind: "section", id: s.id, rid: r.id}};
    });
    (j.sections || []).forEach(function (s) {
      var parent = s.path && s.path.length > 1 ? secs[s.path[s.path.length - 2]] : null;
      (parent ? parent.children : top).push(secs[s.id]);
    });
    (j.blocks || []).forEach(function (b) {
      var n = {name: b.id + "  " + (b.title || ""), path: "b:" + r.id + "/" + b.id, icon: KIND_ICON[b.kind] || "\uD83E\uDDE9", hasChildren: false,
               data: {kind: "block", id: b.id, rid: r.id, bkind: b.kind}};
      var parent = b.section ? secs[b.section] : null;
      (parent ? parent.children : top).push(n);
    });
    Object.keys(secs).forEach(function (k) { secs[k].hasChildren = secs[k].children.length > 0; });
    return top;
  }
  function loadOutline(r) {
    if (S.outline[r.id]) return Promise.resolve(S.outline[r.id]);
    return api("blocks", {spec: r.url, warm: true}).then(function (j) {
      if (!j || j.ok === false) throw new Error((j && j._error) || "blocks failed");
      return (S.outline[r.id] = outlineNodes(r, j));
    });
  }
  function seedOutline(r) {                                   // the open report: its outline is expanded (and fetched now) without a click
    if (!r || r.legacy || r.id === "x" || !S.tree) return;
    loadOutline(r).then(function (kids) { if (S.current && S.current.id === r.id) S.tree.setChildren("r:" + r.id, kids); }).catch(function () { /* the tree row still lazy-loads */ });
  }
  function decorateBlock(node, row) {
    var d = node.data, st = S.bstat[d.id] || "";
    var old = row.querySelector(".rpt-dot"); if (old) old.remove();
    row.appendChild(el("span", {class: "rpt-dot", "data-status": st, title: st || "not drawn yet",
      style: "display:inline-block;width:8px;height:8px;border-radius:50%;margin-left:8px;flex:none;background:" + (DOT[st] || "transparent") + ";border:1px solid " + (DOT[st] || "var(--border,#bbb)")}));
  }
  function focusId(id, rid) {
    if (!S.current || (rid && S.current.id !== rid)) return;
    var k = kit();
    if (k && k.focus && k.focus(id)) return;
    try {                                                     // a section heading is not a kit block: scroll + flash it by hand
      var d = S.frame.contentDocument, n = d.querySelector('[data-id="' + id + '"],#' + id);
      if (n) { n.scrollIntoView({block: "start"}); n.classList.remove("rk-flash"); void n.offsetWidth; n.classList.add("rk-flash"); }
    } catch (e) { /* cross-origin / not loaded */ }
  }
  function pollStatus() {                                     // the status dots follow the frame's kit while blocks are still drawing
    clearTimeout(S.statTimer);
    var k = kit(), st = k && k.status ? k.status() : null, changed = false, busy = !st;
    if (st) Object.keys(st).forEach(function (id) {
      var v = st[id].status;
      if (S.bstat[id] !== v) { S.bstat[id] = v; changed = true; }
      if (v === "pending") busy = true;
    });
    if (changed && S.tree) S.tree.refreshDecorations();
    if (busy && S.polls++ < 400) S.statTimer = setTimeout(pollStatus, 1200);
  }
  // ---- the content area ---------------------------------------------------------------------------------------------------
  function toVfs(p) { p = String(p || ""); return p.indexOf("vfs://") === 0 ? p : "vfs://" + p.replace(/\\/g, "/"); }
  function openUrl(url) {
    var v = toVfs(url), found = null;
    S.reports.forEach(function (r) { if (r.url === v || r.path.toLowerCase() === v.slice(6).toLowerCase()) found = r; });
    if (found) return open(found);
    var legacy = /\.md$/i.test(v);
    open({id: "x", url: v, path: v.slice(6), name: v.split("/").pop(), title: v.split("/").pop(), legacy: legacy, blocks: 0});
    api("register", {spec: v}).then(function () { load(false); });
  }
  // the view's own url options (report-kit reads them from ITS location): readonly, live (skip the saved snapshot), watch, nocov, uretry, check
  var VIEW_OPTS = ["readonly", "live", "watch", "nocov", "uretry", "check"];
  function viewOpts() {
    return VIEW_OPTS.filter(function (k) { return qs.has(k); }).map(function (k) { return "&" + k + "=" + encodeURIComponent(qs.get(k)); }).join("");
  }
  function frameUrl(r) {
    if (r.legacy) return "data:text/html;charset=utf-8," + encodeURIComponent("<p style=\"font:14px system-ui;padding:16px\">" + String(r.url).replace(/[<&]/g, "") +
      " is a markdown report (.report.md). The markdown report engine is retired: convert it once with <code>py -3 pylon-server/api/analytics/report/tests/port_md_to_html.py &lt;x.report.md&gt; &lt;x.report.htm&gt;</code> and open the .report.htm.</p>");
    return VIEW + "?spec=" + encodeURIComponent(r.url) + viewOpts() + location.hash;
  }
  function open(r) {
    S.current = r;
    if (S.tree && r.id !== "x") S.tree.setActive("r:" + r.id);
    try { history.replaceState(null, "", "?spec=" + encodeURIComponent(r.url)); } catch (e) { /* embedded */ }
    if (!S.frame) return;
    S.info.textContent = (r.title || r.name) + (r.legacy ? "  \u00B7  legacy markdown report" : "");
    S.info.title = r.path;
    S.panel.textContent = ""; S.panel.style.display = "none";
    S.bstat = {}; S.polls = 0;
    S.frame.src = frameUrl(r);
    seedOutline(r);
    clearTimeout(S.statTimer); S.statTimer = setTimeout(pollStatus, 1500);
    refreshCoverage();
    ["rpt-b-check", "rpt-b-cov", "rpt-b-hist", "rpt-b-export", "rpt-b-compare"].forEach(function (id) { var b = document.getElementById(id); if (b) b.disabled = !!r.legacy; });
  }
  function showPanel(title, node) {
    S.panel.textContent = ""; S.panel.style.display = "block";
    S.panel.appendChild(el("div", {style: "display:flex;gap:8px;align-items:center;margin-bottom:6px"}, [el("strong", {text: title}), el("span", {style: "flex:1"}),
      el("button", {type: "button", class: "btn sm", text: "Close", onclick: function () { S.panel.style.display = "none"; }})]));
    S.panel.appendChild(node);
  }
  function table(cols, rows) {
    var t = el("table", {style: "border-collapse:collapse;font-size:12px;width:100%"});
    t.appendChild(el("thead", {}, [el("tr", {}, cols.map(function (c) { return el("th", {style: "text-align:left;border-bottom:1px solid var(--border,#ddd);padding:2px 8px", text: c}); }))]));
    t.appendChild(el("tbody", {}, rows.map(function (r) { return el("tr", {}, r.map(function (c) { return el("td", {style: "padding:2px 8px;border-bottom:1px solid var(--border-light,#eee)", text: c == null ? "" : String(c)}); })); })));
    return t;
  }
  function check() {
    if (!S.current) return;
    showPanel("Check", el("div", {text: "running every declarative block\u2026"}));
    api("check", {spec: S.current.url}).then(function (j) {
      if (j.ok === false) return showPanel("Check", el("div", {class: "rpt-errmsg", style: "color:var(--color-error,#c62828)", text: j._error || "check failed"}));
      var st = j.stats || {};
      var box = el("div", {id: "rpt-check"}, [el("div", {style: "margin-bottom:4px", text: st.blocks + " blocks: " + st.ok + " ok, " + st.error + " error, " + st.empty + " empty, " + st.custom + " custom (run in browser)"}),
        table(["id", "kind", "status", "rows", "ms", "detail"], (j.blocks || []).map(function (b) { return [b.id, b.kind, b.status, b.rows, b.ms, b.error || b.note || ""]; }))]);
      (j.findings || []).forEach(function (f) { box.appendChild(el("div", {style: "font-size:12px;color:var(--color-error,#c62828)", text: "\u2716 " + (f.id ? f.id + ": " : "") + f.message})); });
      showPanel("Check", box);
    });
  }
  function coverage() {
    if (!S.current) return;
    showPanel("Coverage", el("div", {text: "reading the sources\u2026"}));
    api("coverage", {spec: S.current.url}).then(function (j) {
      if (j.ok === false) return showPanel("Coverage", el("div", {style: "color:var(--color-error,#c62828)", text: j._error || "coverage failed"}));
      var s = j.summary || {};
      var box = el("div", {id: "rpt-coverage"}, [el("div", {style: "margin-bottom:4px", text: (s.files_covered != null ? s.files_covered + " / " + s.files + " files, " : "") + (s.covered_columns != null ? s.covered_columns + " / " + s.columns + " columns covered" : "") + (j.runtime_calls ? " \u00B7 " + j.runtime_calls + " runtime calls merged" : "")}),
        table(["file", "source", "covered", "columns", "blocks"], (j.files || []).map(function (f) { return [f.file, f.source, f.covered ? "yes" : "NO", (f.ncovered || 0) + " / " + (f.ncolumns || 0), (f.blocks || []).join(", ")]; }))]);
      if (!(j.files || []).length) box.appendChild(el("div", {style: "color:var(--text-muted,#888)", text: "this report declares no sources (report-meta) - only tool path arguments are listed in `manual`."}));
      showPanel("Coverage", box);
    });
  }
  // ---- editing: History / Export / Compare (the frame's AppUIReportKit owns the dialogs; these are the start page's doors to them) --------
  function kit() { try { return (S.frame && S.frame.contentWindow && S.frame.contentWindow.__reportKit) || null; } catch (e) { return null; } }
  function showHistory() {
    if (!S.current) return;
    var k = kit();
    if (k && k.openHistory) return k.openHistory(null);
    api("history", {spec: S.current.url}).then(function (j) {                       // read-only view: the list, no rollback
      if (j.ok === false) return showPanel("History", el("div", {style: "color:var(--color-error,#c62828)", text: j._error || "history failed"}));
      showPanel("History", el("div", {id: "rpt-history"}, [el("div", {text: (j.count || 0) + " revisions"}),
        table(["rev", "when", "op", "ids", "why"], (j.revisions || []).slice().reverse().map(function (r) { return [r.rev, (r.at || "").replace("T", " "), r.op, (r.ids || []).join(", "), r.why]; }))]));
    });
  }
  function exportReport() {
    if (!S.current) return;
    var k = kit();
    if (k && k.exportReport) return k.exportReport();
    showPanel("Export", el("div", {text: "building the offline copy\u2026"}));
    api("export", {spec: S.current.url}).then(function (j) {
      if (j.ok === false) return showPanel("Export", el("div", {style: "color:var(--color-error,#c62828)", text: j._error || "export failed"}));
      var s = j.snapshot || {};
      showPanel("Export", el("div", {id: "rpt-export"}, [el("div", {text: (j.bytes / 1e6).toFixed(2) + " MB, " + s.replies + " tool replies recorded" + ((s.uncaptured || []).length ? ", NOT captured: " + s.uncaptured.join(", ") : "")}),
        el("button", {type: "button", class: "btn sm", id: "rpt-export-write", text: "Write " + String(j.export).split("/").pop(), onclick: function () {
          api("export", {spec: S.current.url, confirm: true}).then(function (w) { setStatus(w.ok === false ? (w._error || "export failed") : "exported " + w.export); });
        }})]));
    });
  }
  function compareWith() {
    if (!S.current) return;
    var others = S.reports.filter(function (r) { return !r.legacy && r.url !== S.current.url; });
    var sel = el("select", {id: "rpt-cmp-with", style: "max-width:60%"}, others.map(function (r) { return el("option", {value: r.url, text: (r.title || r.name) + "  \u00B7  " + r.path}); }));
    var run = el("input", {type: "checkbox", id: "rpt-cmp-render"});
    var out = el("div", {id: "rpt-cmp-out", style: "margin-top:6px"});
    var go = el("button", {type: "button", class: "btn sm", id: "rpt-cmp-go", text: "Compare", onclick: function () {
      if (!sel.value) { out.textContent = "no other html report is known - open one first"; return; }
      out.textContent = "comparing\u2026";
      api("compare", {a: S.current.url, b: sel.value, render: !!run.checked}).then(function (j) {
        out.textContent = "";
        if (j.ok === false) { out.appendChild(el("div", {style: "color:var(--color-error,#c62828)", text: j._error || "compare failed"})); return; }
        var c = j.counts || {};
        out.appendChild(el("div", {text: c.pairs + " pairs (" + c.by_id + " by id, " + c.by_sql + " by sql, " + c.by_title + " by title): " + c.differing + " differ, " + c.identical + " identical; only in A: " + c.only_a + ", only in B: " + c.only_b}));
        out.appendChild(table(["A", "B", "basis", "differs", "spec fields", "result"], (j.pairs || []).map(function (p) {
          var r = p.result || {};
          return [p.a_id, p.b_id, p.basis, p.differs ? "yes" : "", (p.fields || []).map(function (f) { return f.field; }).join(", "), r.error_a || r.error_b ? "error" : (r.changed ? "changed" : (j.rendered ? "same" : ""))];
        })));
      });
    }});
    showPanel("Compare " + (S.current.title || S.current.name) + " with\u2026", el("div", {id: "rpt-compare"}, [sel, el("label", {style: "margin:0 8px"}, [run, " also run both and compare the results"]), go, out]));
  }
  // the report assistant (analytics/report.assistant): the frame's kit knows the page; these are the hooks the chat sidebar reads
  function registerHooks() {
    if (!(window.AppUIHostHooks && AppUIHostHooks.register)) return;
    AppUIHostHooks.register("report.assistant", {
      context: function () {
        var k = kit();
        if (k && k.context) return k.context();
        return S.current ? "Analysis report page. spec: " + S.current.url + "   (pass exactly this as `spec` to every report.* tool)\ntitle: " + (S.current.title || S.current.name) + (S.current.legacy ? "\n[legacy markdown report]" : "")
          : "Analysis reports start page: no report open yet - ask the user to open one.";
      },
      onAction: function (type, payload) { var k = kit(); if (k && k.onAction) k.onAction(type, payload); }
    });
  }
  // ---- the right sidebar (AppUI shell tabs, so it has the standard drag-resize handle): Assistant + Coverage -------------------
  function renderAssistant(host) {
    if (!window.AppUIAssets || !AppUIAssets.load) return;
    AppUIAssets.load("feedback", "aiSidebar").then(function () {
      if (window.AppUIPanelApp && AppUIPanelApp.mountDeclaredSidebars) return AppUIPanelApp.mountDeclaredSidebars({appId: "analytics/report", defaultHost: host});
    }).catch(function () { host.appendChild(el("div", {style: "padding:8px;color:var(--text-muted,#888)", text: "the assistant is not available"})); });
  }
  // coverage: source > file / table > column; a column lists the blocks that read it, an unused one is marked. Click a column -> its first block.
  // allCols: every column of a file (the read ones AND the unused ones) - loaded per file when it is expanded (covLoadFile), since the
  // full list of a big report is tens of thousands of names
  function covColumnNodes(f, names, onlyUnused) {
    var read = f.columns || {};
    return names.filter(function (c) { return !onlyUnused || !(read[c] || []).length; }).map(function (c) {
      var b = read[c] || [];
      return {name: c, path: "c:" + f.id + "/" + c, icon: b.length ? "\u2705" : "\u2796", hasChildren: false,
              data: {kind: "column", used: b.length > 0, blocks: b, text: b.length ? "\u2192 " + b.join(", ") : "unused"}};
    });
  }
  // VIS sources: the source node IS the capture (title, kind, UTC window, records, store) above its files / columns, then the data output it
  // resolved to and its copy state, and - last - the OTHER captures of the same vis folder the report does not use (analytics/report.coverage vis_sources)
  function decorateVis(nodes, vis) {
    (vis || []).forEach(function (v) {
      var n = nodes.filter(function (x) { return x.path === "s:" + v.name; })[0];
      if (!n) { n = {name: v.name, path: "s:" + v.name, icon: "\uD83D\uDDC4", hasChildren: true, data: {kind: "source", text: ""}, children: []}; nodes.unshift(n); }
      var cap = v.capture || {}, out = v.output || {}, p = v.progress || {};
      var state = v.state === "pending" ? "fetching " + (Math.round((p.done || 0) / 1e5) / 10) + " / " + (Math.round((p.total || 0) / 1e5) / 10) + " MB" : (v.state === "error" ? (v.error || "error") : (v.remote ? "local copy" : "local"));
      var kids = [];
      if (v.capture) kids.push({name: cap.title || v.uri, path: "vc:" + v.name, icon: "\uD83C\uDF9E", hasChildren: false, data: {kind: "capture", uri: v.uri, text: v.capture_line + (cap.origin ? " \u00B7 origin " + cap.origin : "")}});
      if (out.name) kids.push({name: out.name, path: "vo:" + v.name, icon: "\uD83D\uDCE6", hasChildren: false, data: {kind: "output", text: (out.kind || "") + " \u00B7 " + state}});
      var rest = n.children || [];
      var tail = [];
      if (v.unused && v.unused.length) {
        tail.push({name: "Captures not used (" + v.unused.length + ")", path: "vu:" + v.name, icon: "\u2796", hasChildren: true, data: {kind: "unused", text: (v.folder && v.folder.title ? "in " + v.folder.title : "same folder")},
          children: v.unused.map(function (u, i) { return {name: u.title, path: "vu:" + v.name + ":" + i, icon: "\uD83C\uDF9E", hasChildren: false, data: {kind: "capture", uri: u.uri, unused: true, text: u.description || u.badge}}; })});
      }
      n.name = v.name + (cap.title ? " \u2014 " + cap.title : "");
      n.hasChildren = true;
      n.children = kids.concat(rest, tail);
      n.data = Object.assign({}, n.data, {vis: true, state: v.state, text: ((n.data && n.data.text) ? n.data.text + " \u00B7 " : "") + state});
    });
    return nodes;
  }
  function covNodes(j, onlyUnused, allCols) {    var bySrc = {}, order = [];
    (j.files || []).forEach(function (f) {
      var s = bySrc[f.source];
      if (!s) { s = bySrc[f.source] = {name: f.source, path: "s:" + f.source, icon: "\uD83D\uDDC4", hasChildren: true, data: {kind: "source"}, children: [], nf: 0, nu: 0}; order.push(s); }
      var kids = allCols ? [] : covColumnNodes(f, Object.keys(f.columns || {}), onlyUnused);
      var unusedCols = (f.ncolumns || 0) - (f.ncovered || 0);
      if (onlyUnused && f.covered && (allCols ? unusedCols <= 0 : !kids.length)) return;
      s.nf += 1; if (!f.covered) s.nu += 1;
      var lazy = allCols && (f.ncolumns || 0) > 0;
      s.children.push({name: f.file, path: "f:" + f.id, icon: f.kind === "table" ? "\uD83D\uDCCB" : "\uD83D\uDCC4", hasChildren: lazy || kids.length > 0, children: lazy ? undefined : kids,
        data: {kind: "file", id: f.id, lazy: lazy, f: f, covered: !!f.covered, text: (f.ncovered || 0) + " / " + (f.ncolumns || 0) + " columns" + ((f.blocks || []).length ? " \u00B7 " + f.blocks.join(", ") : " \u00B7 not read"), path: f.path}});
    });
    return order.map(function (s) { s.data.text = s.nf + " file" + (s.nf === 1 ? "" : "s") + (s.nu ? ", " + s.nu + " unused" : ""); return s; });
  }
  // one file's every column (read + unused), asked for when its node opens in the 'unused columns' mode
  function covLoadFile(node, done) {
    var d = node.data || {}, C = S.cov;
    if (!d.lazy || !S.current) { done(node.children || []); return; }
    var want = S.current.url;
    api("coverage", {spec: want, file: d.id, columns: true, all_columns: true, wait_s: 10}).then(function (j) {
      var f = ((j && j.files) || [])[0];
      if (!f || !S.current || S.current.url !== want) { done([]); return; }
      done(covColumnNodes(f, f.column_names || Object.keys(f.columns || {}), C && C.unused.checked));
    }).catch(function () { done([]); });
  }
  // Documents: the DOCUMENT side of source coverage. document > chapter > section > the cites that hit it (statement + block id); an uncited
  // chapter is marked like an unused column. Click a cite -> focus its block and highlight the cite; click a chapter -> open it.
  function wsHref(url) { return "/apps/knowledge/workspace/?vfs=" + encodeURIComponent(url); }
  function short(t, n) { t = String(t || "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1) + "\u2026" : t; }
  function covCiteNode(id, cites, doc) {
    var c = (cites || {})[id] || {id: id, statement: id};
    var miss = c.status === "missing";
    return {name: short(c.statement || c.label || c.id, 90), path: "x:" + doc + "/" + id, icon: miss ? "\u26A0\uFE0F" : "\uD83D\uDCAC", hasChildren: false,
      data: {kind: "cite", id: c.id, block: c.block || c.section || null, missing: miss, text: (c.block || c.section || "page") + " \u00B7 " + c.id + (c.loc ? " \u00B7 " + c.loc : "") + (miss ? " \u00B7 target not found" : (c.status === "unavailable" ? " \u00B7 target unavailable" : (c.status === "unchecked" ? " \u00B7 not checked" : ""))),
             path: c.quote ? "\u201C" + c.quote + "\u201D" : c.path}};
  }
  function covChapterNodes(doc, chapters, cites, onlyUnused) {
    var out = [];
    (chapters || []).forEach(function (ch) {
      var kids = covChapterNodes(doc, ch.children, cites, onlyUnused);
      if (onlyUnused && ch.cited && !kids.length) return;
      if (onlyUnused && ch.cited) { /* a cited chapter is listed only for its unused sections */ }
      var cn = onlyUnused ? [] : (ch.cites || []).map(function (id) { return covCiteNode(id, cites, doc.name); });
      var all = cn.concat(kids);
      var ids = (ch.cites || []).concat(ch.via || []);
      var blocks = ch.blocks || [];
      out.push({name: ch.title || ch.name, path: "ch:" + doc.name + "/" + ch.path, icon: ch.cited ? "\u2705" : "\u2796", hasChildren: all.length > 0, children: all,
        data: {kind: "chapter", used: !!ch.cited, url: doc.open_url ? doc.open_url + ch.path : null, text: ch.cited ? ids.length + " cite" + (ids.length === 1 ? "" : "s") + (blocks.length ? " \u2192 " + blocks.join(", ") : "") : "uncited", path: ch.path}});
    });
    return out;
  }
  var DOC_GROUPS = [
    {scheme: "vfs", name: "VFS documents", icon: "\uD83D\uDCC4"}, {scheme: "vis", name: "VIS nodes", icon: "\uD83D\uDDC3"}, {scheme: "vrs", name: "VRS collections", icon: "\uD83D\uDD0E"},
    {scheme: "ws", name: "Workspace items", icon: "\uD83D\uDCC2"}, {scheme: "http", name: "External links", icon: "\uD83C\uDF10"}];
  var STATUS_TEXT = {ok: "ok", missing: "not found", not_found: "not found", unavailable: "unavailable", unchecked: "unchecked"};
  function docStatus(doc, cites) {                       // ok | missing | unavailable | unchecked - the worst status of the cites that point at this document
    var sts = (doc.cites || []).map(function (id) { return ((cites || {})[id] || {}).status; });
    if (sts.indexOf("missing") >= 0) return "missing";
    if (sts.indexOf("unavailable") >= 0 || doc.ok === false) return "unavailable";
    if (sts.length && sts.every(function (s) { return s === "ok"; })) return "ok";
    if (!sts.length && doc.target && doc.target.status === "ok") return "ok";
    return "unchecked";
  }
  function docNodes(d, onlyUnused) {
    if (!d || !(d.documents || []).length) return [];
    var byScheme = {};
    (d.documents || []).forEach(function (doc) {
      var ch = covChapterNodes(doc, doc.chapters, d.cites, onlyUnused);
      var other = onlyUnused ? [] : (doc.cites_other || []).map(function (id) { return covCiteNode(id, d.cites, doc.name); });
      if (onlyUnused && doc.ok && doc.chapters.length && !ch.length) return;
      if (onlyUnused && !doc.chapters.length && doc.cited) return;
      var all = ch.concat(other);
      var cited = doc.chapters_cited || 0, tot = doc.chapters_total || 0;
      var st = docStatus(doc, d.cites), first = ((doc.cites || [])[0] && (d.cites || {})[doc.cites[0]]) || {};
      var title = (doc.target && doc.target.title) || "";
      var node = {name: doc.name, path: "d:" + doc.name + ":" + doc.url, icon: st === "missing" ? "\u26A0\uFE0F" : (st === "unavailable" ? "\u2753" : "\uD83D\uDCC4"), hasChildren: all.length > 0, children: all,
        data: {kind: "document", used: !!doc.cited, status: st, href: first.open_url || null, url: doc.open_url || doc.url,
               text: STATUS_TEXT[st] + " \u00B7 " + (tot ? cited + " / " + tot + " chapters cited" : (doc.cites || []).length + " cite(s)") + ((doc.cites || []).length ? "" : " \u00B7 not cited") + (doc.ok === false && doc.error ? " \u00B7 " + short(doc.error, 60) : ""),
               path: (title && title !== doc.name ? title + " \u00B7 " : "") + (doc.target && doc.target.resolved && doc.target.resolved !== doc.url ? doc.url + " \u2192 " + doc.target.resolved : doc.url)}};
      (byScheme[doc.scheme || "vfs"] = byScheme[doc.scheme || "vfs"] || []).push(node);
    });
    var kids = [];
    DOC_GROUPS.forEach(function (g) {
      var items = byScheme[g.scheme];
      if (!items || !items.length) return;
      var bad = items.filter(function (n) { return n.data.status === "missing" || n.data.status === "unavailable"; }).length;
      kids.push({name: g.name, path: "dg:" + g.scheme, icon: g.icon, hasChildren: true, children: items,
        data: {kind: "docgroup", text: items.length + (bad ? " \u00B7 " + bad + " not ok" : "")}});
      delete byScheme[g.scheme];
    });
    Object.keys(byScheme).forEach(function (k) { kids.push({name: k || "other", path: "dg:" + k, icon: "\uD83D\uDCC4", hasChildren: true, children: byScheme[k], data: {kind: "docgroup", text: String(byScheme[k].length)}}); });
    var s = d.summary || {};
    return [{name: "Documents", path: "docs:", icon: "\uD83D\uDCDA", hasChildren: kids.length > 0, children: kids,
      data: {kind: "documents", text: (s.documents || 0) + " document" + (s.documents === 1 ? "" : "s") + ", " + (s.chapters_cited || 0) + " / " + (s.chapters || 0) + " chapters cited" + (s.missing ? ", " + s.missing + " target(s) not found" : "")}}];
  }
  function covOpen(n) {
    var d = n.data || {};
    if (d.kind === "cite") {
      var k = kit();
      if (k && d.block && k.focus) k.focus(d.block);
      if (k && k.citeFocus) setTimeout(function () { k.citeFocus(d.id); }, 80);
    } else if (d.kind === "document" && (d.href || d.url)) {
      window.open(d.href || wsHref(d.url), "_blank");
    } else if (d.kind === "chapter" && d.url) {
      window.open(wsHref(d.url), "_blank");
    } else if (d.kind === "column" && d.blocks && d.blocks.length) {
      var k2 = kit(); if (k2 && k2.focus) k2.focus(d.blocks[0]);
    }
  }
  function covDecorate(node, row) {
    var d = node.data || {};
    var old = row.querySelector(".rpt-cov-meta"); if (old) old.remove();
    // the note (block ids, counts) may be long: IT shrinks and ellipsizes first, never the file / column name (title = the full note)
    if (d.text) row.appendChild(el("span", {class: "rpt-cov-meta", title: d.text, style: "margin-left:8px;font-size:11px;white-space:nowrap;flex:0 100 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;color:" + ((d.kind === "file" && !d.covered) || (d.kind === "column" && !d.used) || (d.kind === "chapter" && !d.used) || (d.kind === "cite" && d.missing) || (d.kind === "document" && (d.status === "missing" || d.status === "unavailable")) ? "var(--color-warning,#e65100)" : "var(--text-muted,#888)"), text: d.text}));
    var nm = row.querySelector(".tree-name"); if (nm) { nm.style.flex = "0 0 auto"; nm.style.maxWidth = "70%"; }
    if (d.path) row.setAttribute("title", d.path);
  }
  function refreshCoverage(again) {
    var C = S.cov;
    if (!C) return;
    if (again !== true) { C.polls = 0; clearTimeout(C.timer); }
    if (!S.current || S.current.legacy) { C.tree.setRoots([]); C.status.textContent = S.current ? "coverage is for html reports" : "open a report"; return; }
    var want = S.current.url;
    C.status.textContent = "reading the sources\u2026";
    api("coverage", {spec: want, columns: true, wait_s: 3}).then(function (j) {
      if (!S.current || S.current.url !== want) return;
      if (j.ok === false) { C.tree.setRoots([]); C.status.textContent = j._error || "coverage failed"; return; }
      if (j.pending) {                                       // the host builds the file / column inventory once per session: show the sources known so far, ask again
        C.status.textContent = "reading the sources\u2026 (" + (j.known_sources || []).length + " opened, building the file / column inventory)";
        C.last = j;
        C.tree.setRoots(decorateVis((j.known_sources || []).map(function (s) { return {name: s.name, path: "s:" + s.name, icon: "\uD83D\uDDC4", hasChildren: false, data: {kind: "source", text: s.ok ? (s.tables || []).length + " tables" : (s.error || "failed")}}; }), j.vis_sources).concat(docNodes(j.documents, C.unused.checked)));
        clearTimeout(C.timer); C.timer = setTimeout(function () { if (S.current && S.current.url === want && (C.polls = (C.polls || 0) + 1) < 120) refreshCoverage(true); }, 2000);
        return;
      }
      C.polls = 0;
      C.last = j;
      var s = j.summary || {};
      C.status.textContent = (s.covered_files != null ? s.covered_files + " / " + s.files + " files, " + s.covered_columns + " / " + s.columns + " columns read" : "") + (j.runtime_calls ? " \u00B7 " + j.runtime_calls + " runtime calls merged" : "") + ((j.files || []).length ? "" : (j.documents ? "" : " \u00B7 no source declared (report-meta)")) + (j.documents && j.documents.summary ? " \u00B7 " + j.documents.summary.cites + " cites in " + j.documents.summary.documents + " document(s), " + j.documents.summary.chapters_cited + " / " + j.documents.summary.chapters + " chapters cited" : "");
      C.tree.setRoots(decorateVis(covNodes(j, C.unused.checked, C.allCols.checked), j.vis_sources).concat(docNodes(j.documents, C.unused.checked)));
      try { C.tree.expandAll && C.tree.expandAll(1); } catch (e) { /* optional */ }
    }).catch(function (e) { C.status.textContent = "coverage failed: " + e.message; });
  }
  function renderCoverage(host) {
    host.style.cssText += ";min-height:0";
    var unused = el("input", {type: "checkbox", id: "rpt-cov-unused"});
    var status = el("div", {id: "rpt-cov-status", "aria-live": "polite", style: "font-size:11px;color:var(--text-muted,#888);padding:2px 8px"});
    var allCols = el("input", {type: "checkbox", id: "rpt-cov-allcols"});
    try { allCols.checked = localStorage.getItem("report.coverage.allcols") === "1"; } catch (e) { /* default off */ }
    var top = el("div", {style: "display:flex;gap:6px 8px;align-items:center;flex-wrap:wrap;padding:6px 8px"}, [el("strong", {text: "Source coverage"}), el("span", {style: "flex:1"}),
      el("label", {style: "font-size:11px;white-space:nowrap", title: "list only the files / columns no block reads and the document chapters no statement cites"}, [unused, " unused only"]),
      el("label", {style: "font-size:11px;white-space:nowrap", title: "list every column of a file - the read ones and the unused ones (loaded when the file is opened)"}, [allCols, " unused columns"]),
      el("button", {type: "button", class: "btn sm", id: "rpt-cov-expand", text: "\u229E", title: "Expand all", "aria-label": "Expand all", onclick: function () { S.cov.tree.expandAll(); }}),
      el("button", {type: "button", class: "btn sm", id: "rpt-cov-collapse", text: "\u229F", title: "Collapse all", "aria-label": "Collapse all", onclick: function () { S.cov.tree.collapseAll(); }}),
      el("button", {type: "button", class: "btn sm", id: "rpt-cov-refresh", text: "Refresh", onclick: refreshCoverage})]);
    var box = el("div", {id: "rpt-cov-tree", style: "flex:1;min-height:0;overflow:auto"});
    host.append(top, status, box);
    var tree = AppUITree.create({container: box, searchable: true, searchPlaceholder: "Search files / columns / chapters\u2026", storageKey: "report.coverage.tree", id: "report-coverage", route: false,
      decorateRow: covDecorate, onExpand: covLoadFile, virtualLevels: true,
      onSelect: covOpen});
    S.cov = {tree: tree, status: status, unused: unused, allCols: allCols, last: null};
    function rebuild() { if (S.cov.last && !S.cov.last.pending) tree.setRoots(decorateVis(covNodes(S.cov.last, unused.checked, allCols.checked), S.cov.last.vis_sources).concat(docNodes(S.cov.last.documents, unused.checked))); }
    unused.addEventListener("change", rebuild);
    allCols.addEventListener("change", function () { try { localStorage.setItem("report.coverage.allcols", allCols.checked ? "1" : "0"); } catch (e) { /* private mode */ } rebuild(); });
    refreshCoverage();
  }
  function showCoverage() {
    var right = document.getElementById("app-right");
    if (right && right.classList.contains("ai-app-hidden") && window.AppUI && AppUI.toggleRightSidebar) AppUI.toggleRightSidebar();
    var tab = right && right.querySelector('[role=tab][data-tab-id="coverage"]');
    if (tab) { tab.click(); refreshCoverage(); return; }
    if (right && right._activateTab && right._activateTab("coverage")) { refreshCoverage(); return; }
    coverage();                                                          // no sidebar tabs: the bottom panel
  }
  function renderContent(host) {
    host.style.cssText = "display:flex;flex-direction:column;height:100%;min-height:0";
    S.info = el("span", {id: "rpt-b-title", style: "flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600", text: "Pick a report in the sidebar"});
    S.bar = el("div", {style: "display:flex;gap:6px;align-items:center;padding:4px 10px;border-bottom:1px solid var(--border-light,#eee)"}, [S.info,
      el("button", {type: "button", class: "btn sm", id: "rpt-b-check", text: "Check", title: "validate the report and run every declarative block", onclick: check}),
      el("button", {type: "button", class: "btn sm", id: "rpt-b-cov", text: "Coverage", title: "which files / columns the report reads (right sidebar: a file tree down to the columns)", onclick: showCoverage}),
      el("button", {type: "button", class: "btn sm", id: "rpt-b-hist", text: "History", title: "the revisions of this report, per-block diff and rollback", onclick: showHistory}),
      el("button", {type: "button", class: "btn sm", id: "rpt-b-export", text: "Export", title: "one self-contained offline htm (runtime + recorded tool replies)", onclick: exportReport}),
      el("button", {type: "button", class: "btn sm", id: "rpt-b-compare", text: "Compare with\u2026", title: "pair this report\u2019s blocks with another report\u2019s", onclick: compareWith}),
      el("button", {type: "button", class: "btn sm", id: "rpt-b-tab", text: "Open in tab", onclick: function () { if (S.current) window.open(S.current.legacy ? frameUrl(S.current) : VIEW + "?spec=" + encodeURIComponent(S.current.url), "_blank"); }}),
      el("button", {type: "button", class: "btn sm", id: "rpt-b-link", text: "Copy link", onclick: function () { if (S.current) { var u = location.origin + "/apps/analytics/report/?spec=" + encodeURIComponent(S.current.url); try { navigator.clipboard.writeText(u).catch(function () { /* blocked */ }); } catch (e) { /* blocked */ } window.__reportLastCopy = u; } }})]);
    S.frame = el("iframe", {id: "rpt-frame", title: "report", style: "flex:1;min-height:0;border:0;width:100%;background:var(--bg-primary,#fff)"});
    S.panel = el("div", {id: "rpt-panel", style: "display:none;max-height:38%;overflow:auto;border-top:1px solid var(--border,#ddd);padding:8px 10px"});
    host.append(S.bar, S.frame, S.panel);
    // the toolbar never makes the content area scroll sideways: the title shrinks first (ellipsis), then the buttons that do
    // not fit move into a '⋯' menu (AppUIOverflowBar)
    S.info.setAttribute("data-keep", "1");
    S.bar.style.minWidth = "0";
    if (window.AppUIOverflowBar) S.barOverflow = window.AppUIOverflowBar.attach(S.bar, {moreClass: "btn sm", label: "More report actions"});
    if (S.current) open(S.current);
  }

  window.__reportStart = {state: S, load: load, open: open, openUrl: openUrl};
  registerHooks();
  window.AppUIReady.then(function () {
    S.app = AppUI.createApp({
      id: "analytics-report", title: "Analysis reports", menubar: {theme: true},
      leftSidebar: {width: 360, tabs: [{id: "reports", label: "Reports", active: true, render: renderSidebar}]},
      content: {render: renderContent},
      // ONE chat tab: the page mounts the manifest's chat profile here itself. Its id equals the manifest sidebars_shown entry id ("chat"),
      // so the shell's declared-sidebar mount sees the tab exists and does not add the same chat again as a second tab.
      rightSidebar: {width: 380, tabs: [{id: "chat", label: "Chat", active: true, render: renderAssistant}, {id: "coverage", label: "Coverage", render: renderCoverage}]},
      statusbar: {}
    });
    // the shell left no explicit width on the left region: the tree's long rows then widened it and squeezed the content - give it the declared one (a drag still resizes it)
    var left = document.getElementById("app-left");
    if (left && !left.style.width) { left.style.width = "360px"; left.style.minWidth = "0"; left.style.overflow = "hidden"; }
  });
})();
