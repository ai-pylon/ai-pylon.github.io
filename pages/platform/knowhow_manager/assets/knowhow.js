// platform/knowhow_manager - the know-how store: topics on the left (search + drafts filter), the chosen topic's entries
// or one entry (text, sources, refs, charts) on the right, with review and the stale-reference list.
// Served at /apps/platform/knowhow_manager/. ?id=<topic or entry id> opens it; ?q=<words> searches.
(function () {
  "use strict";
  var API = "/v1/apps/platform/knowhow_manager/";
  var S = {topics: [], total: 0, id: "", q: "", draftsOnly: false, reviewer: ""};
  var listBox = null, content = null, status = null;

  function api(op, args) {
    return fetch(API + op, {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(args || {})})
      .then(function (r) { return r.json(); });
  }
  function node(tag, text, attrs) {
    var e = document.createElement(tag);
    if (text != null) e.textContent = text;
    Object.keys(attrs || {}).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    return e;
  }
  function tell(msg, bad) {
    if (!status) return;
    status.textContent = msg || "";
    status.className = "kh-status" + (bad ? " bad" : "");
  }
  function css() {
    var st = node("style");
    st.textContent = [
      ".kh-side{display:flex;flex-direction:column;gap:8px;padding:10px;height:100%;box-sizing:border-box}",
      ".kh-side input[type=search]{width:100%;box-sizing:border-box;padding:6px 8px}",
      ".kh-topics{overflow:auto;flex:1;display:flex;flex-direction:column;gap:2px}",
      ".kh-topic{display:flex;justify-content:space-between;gap:8px;padding:5px 8px;border-radius:6px;cursor:pointer;font-size:13px}",
      ".kh-topic:hover{background:var(--appui-hover,rgba(127,127,127,.12))}",
      ".kh-topic.on{background:var(--appui-selected,rgba(80,120,255,.18));font-weight:600}",
      ".kh-topic .n{opacity:.75;font-variant-numeric:tabular-nums}",
      ".kh-main{padding:16px 20px;max-width:1000px}",
      ".kh-main h2{margin:0 0 2px}.kh-sub{opacity:.65;font-size:12px;margin:0 0 12px;word-break:break-all}",
      ".kh-row{display:grid;grid-template-columns:1fr auto;gap:2px 10px;padding:8px 10px;border:1px solid var(--appui-border,rgba(127,127,127,.25));",
      "border-radius:8px;margin:6px 0;cursor:pointer}.kh-row:hover{background:var(--appui-hover,rgba(127,127,127,.08))}",
      ".kh-row .s{grid-column:1/3;font-size:12.5px;opacity:.75}",
      ".kh-badge{display:inline-block;font-size:11px;padding:0 6px;border-radius:9px;border:1px solid currentColor;opacity:.9}",
      ".kh-badge.draft{color:#b7791f}.kh-badge.reviewed{color:#2e7d32}",
      ".kh-body{white-space:pre-wrap;font-size:13.5px;line-height:1.5;border:1px solid var(--appui-border,rgba(127,127,127,.25));border-radius:8px;padding:10px 12px}",
      ".kh-h{margin:16px 0 4px;font-size:12px;text-transform:uppercase;letter-spacing:.04em;opacity:.7}",
      ".kh-src{margin:2px 0;font-size:12.5px;word-break:break-all}",
      ".kh-acts{display:flex;gap:6px;flex-wrap:wrap;margin:10px 0}",
      ".kh-status{min-height:1.2em;font-size:12.5px;opacity:.8}.kh-status.bad{color:#d0453a;opacity:1}",
      ".kh-bad{color:#d0453a}.kh-empty{opacity:.7;padding:20px 0}",
      ".kh-crumb{cursor:pointer;text-decoration:underline;opacity:.8}",
    ].join("\n");
    document.head.appendChild(st);
  }
  function badge(s) { return node("span", s || "draft", {"class": "kh-badge " + (s || "draft")}); }

  // ---- left: topics --------------------------------------------------------------------------
  function loadTopics() {
    return api("know_get", {}).then(function (r) {
      if (!r.ok) { tell(r.error || r._error, true); return; }
      S.topics = r.topics || []; S.total = r.total_entries || 0;
      renderTopics();
    });
  }
  function renderTopics() {
    if (!listBox) return;
    listBox.replaceChildren();
    var all = node("div", null, {"class": "kh-topic" + (S.id === "" && !S.q ? " on" : ""), tabindex: "0"});
    all.appendChild(node("span", "All topics")); all.appendChild(node("span", String(S.total), {"class": "n"}));
    all.onclick = function () { S.q = ""; openId(""); };
    listBox.appendChild(all);
    S.topics.forEach(function (t) {
      var on = S.id === t.id || S.id.indexOf(t.id + "/") === 0;
      var row = node("div", null, {"class": "kh-topic" + (on ? " on" : ""), tabindex: "0"});
      row.appendChild(node("span", t.id)); row.appendChild(node("span", String(t.entries), {"class": "n"}));
      row.onclick = function () { S.q = ""; openId(t.id); };
      row.onkeydown = function (e) { if (e.key === "Enter") openId(t.id); };
      listBox.appendChild(row);
    });
  }
  function mountSide(host) {
    var box = node("div", null, {"class": "kh-side"});
    var q = node("input", null, {type: "search", placeholder: "Search know-how..."});
    q.onkeydown = function (e) { if (e.key === "Enter") { S.q = q.value.trim(); showSearch(); } };
    var lab = node("label"); var cb = node("input", null, {type: "checkbox"});
    cb.onchange = function () { S.draftsOnly = cb.checked; refresh(); };
    lab.appendChild(cb); lab.appendChild(document.createTextNode(" drafts only"));
    var chk = node("button", "Stale references", {type: "button", "class": "btn"});
    chk.onclick = showCheck;
    var nd = node("button", "Needs to check", {type: "button", "class": "btn"});
    nd.onclick = showNeeds;
    listBox = node("div", null, {"class": "kh-topics"});
    [q, lab, chk, nd, listBox].forEach(function (x) { box.appendChild(x); });
    host.appendChild(box);
    renderTopics();
  }

  // ---- right ---------------------------------------------------------------------------------
  function openId(id) {
    S.id = id;
    var u = new URL(location.href); if (id) u.searchParams.set("id", id); else u.searchParams.delete("id"); u.searchParams.delete("q");
    history.replaceState(null, "", u);
    renderTopics();
    return refresh();
  }
  function refresh() {
    tell("");
    return api("know_get", {id: S.id}).then(function (r) {
      content.replaceChildren();
      if (!r.ok) { content.appendChild(node("p", r.error || r._error, {"class": "kh-empty"})); return; }
      if (r.kind === "entry") return showEntry(r.entry);
      showTopic(r);
    }).catch(function (e) { tell(e.message, true); });
  }
  function crumbs(id) {
    var p = node("p", null, {"class": "kh-sub"});
    var parts = String(id || "").split("/").filter(Boolean), acc = "";
    var home = node("span", "Know-how", {"class": "kh-crumb"}); home.onclick = function () { openId(""); }; p.appendChild(home);
    parts.forEach(function (s, i) {
      acc += (acc ? "/" : "") + s; var here = acc;
      p.appendChild(document.createTextNode(" / "));
      var c = node("span", s, {"class": i < parts.length - 1 ? "kh-crumb" : ""});
      if (i < parts.length - 1) c.onclick = function () { openId(here); };
      p.appendChild(c);
    });
    return p;
  }
  function entryRow(e) {
    var row = node("div", null, {"class": "kh-row", tabindex: "0"});
    var t = node("div"); t.appendChild(node("strong", e.title || e.id)); row.appendChild(t);
    row.appendChild(badge(e.status));
    row.appendChild(node("div", e.summary || "", {"class": "s"}));
    row.onclick = function () { openId(e.id); };
    row.onkeydown = function (ev) { if (ev.key === "Enter") openId(e.id); };
    return row;
  }
  function showTopic(r) {
    content.appendChild(node("h2", r.id || "All topics"));
    content.appendChild(crumbs(r.id));
    var es = (r.entries || []).filter(function (e) { return !S.draftsOnly || (e.status || "draft") === "draft"; });
    if (!r.id) {
      content.appendChild(node("p", S.total + " entries in " + (r.topics || []).length + " topics. Pick a topic, or search.", {"class": "kh-sub"}));
    } else {
      var drafts = (r.entries || []).filter(function (e) { return (e.status || "draft") === "draft"; }).length;
      var bar = node("div", null, {"class": "kh-acts"});
      var rv = node("button", "Review " + drafts + " draft" + (drafts === 1 ? "" : "s") + " in this topic...", {type: "button", "class": "btn"});
      rv.disabled = !drafts; rv.onclick = function () { review({under: r.id}); };
      bar.appendChild(rv); content.appendChild(bar);
    }
    (r.topics || []).forEach(function (t) {
      var row = node("div", null, {"class": "kh-row", tabindex: "0"});
      row.appendChild(node("strong", t.id + "/")); row.appendChild(node("span", t.entries + " entries", {"class": "kh-sub"}));
      row.onclick = function () { openId(r.id ? r.id + "/" + t.id : t.id); };
      content.appendChild(row);
    });
    es.forEach(function (e) { content.appendChild(entryRow(e)); });
    if (!es.length && !(r.topics || []).length) content.appendChild(node("p", "No entries.", {"class": "kh-empty"}));
  }
  function list(title, items) {
    if (!items || !items.length) return null;
    var d = node("div"); d.appendChild(node("div", title, {"class": "kh-h"}));
    items.forEach(function (x) { d.appendChild(node("div", String(x), {"class": "kh-src"})); });
    return d;
  }
  function showEntry(e) {
    content.appendChild(node("h2", e.title || e.id));
    content.appendChild(crumbs(e.id));
    var meta = node("p", null, {"class": "kh-sub"});
    meta.appendChild(badge(e.status));
    meta.appendChild(document.createTextNode("  rev " + e.rev + (e.reviewed_by ? "  reviewed by " + e.reviewed_by : "") + (e.by ? "  last edit by " + e.by : "")));
    content.appendChild(meta);
    content.appendChild(node("p", e.summary || ""));
    var bar = node("div", null, {"class": "kh-acts"});
    if ((e.status || "draft") !== "reviewed") {
      var rv = node("button", "Mark reviewed...", {type: "button", "class": "btn primary"});
      rv.onclick = function () { review({ids: [e.id]}); };
      bar.appendChild(rv);
    }
    var ed = node("button", "Edit...", {type: "button", "class": "btn"});
    ed.onclick = function () { editEntry(e); };
    bar.appendChild(ed);
    var hist = node("button", "History", {type: "button", "class": "btn"});
    hist.onclick = function () { showHistory(e.id); };
    bar.appendChild(hist); content.appendChild(bar);
    if (e.body) content.appendChild(node("div", e.body, {"class": "kh-body"}));
    (e.recipes || []).forEach(function (r) {
      var d = node("div"); d.appendChild(node("div", "Recipe: " + r.title, {"class": "kh-h"}));
      if (r.note) d.appendChild(node("div", r.note, {"class": "kh-src"}));
      if (r.sql) d.appendChild(node("pre", r.sql, {"class": "kh-body"}));
      if (r.chart) d.appendChild(node("div", "chart " + r.chart + (r.chart_info ? " - " + r.chart_info.status : ""), {"class": "kh-src"}));
      content.appendChild(d);
    });
    [list("Sources (check these before you trust it)", e.sources), list("Refs", e.refs), list("Tools", e.tools), list("See also", e.see_also),
     list("Tags", e.tags)].forEach(function (x) { if (x) content.appendChild(x); });
  }
  function showHistory(id) {
    api("know_history", {id: id}).then(function (r) {
      var d = node("div"); d.appendChild(node("div", "History", {"class": "kh-h"}));
      (r.revisions || []).forEach(function (h) {
        d.appendChild(node("div", "rev " + h.rev + "  " + new Date((h.at || 0) * 1000).toLocaleString() + "  " + h.op + "  by " + h.by + (h.why ? "  - " + h.why : ""), {"class": "kh-src"}));
      });
      content.appendChild(d);
    });
  }
  function review(sel) {
    var who = pickReviewer();
    if (!who) return;
    S.reviewer = who;
    var args = Object.assign({reviewed_by: S.reviewer}, sel);
    api("know_review", args).then(function (p) {                                    // dry run first: it names what would be skipped
      if (!p.ok) { tell(p.error || p._error, true); return; }
      var dead = (p.skipped_with_dead_refs || []).length;
      if (!p.to_review) { tell("nothing to review" + (dead ? " (" + dead + " have dead references)" : ""), true); return; }
      var msg = "Mark " + p.to_review + " entr" + (p.to_review === 1 ? "y" : "ies") + " reviewed by " + S.reviewer + "?" + (dead ? "\n" + dead + " skipped: their references no longer resolve." : "");
      if (!window.confirm(msg)) return;
      api("know_review", Object.assign({confirm: true}, args)).then(function (r) {
        tell(r.ok ? "reviewed " + r.reviewed : (r.error || r._error), !r.ok);
        refresh(); loadTopics();
      });
    });
  }
  // ---- reviewers: a registered list (remembered in this browser) instead of a free prompt each time ----------------------------
  function reviewers() {
    try { return JSON.parse(localStorage.getItem("knowhow.reviewers") || "[]").filter(Boolean); } catch (e) { return []; }
  }
  function pickReviewer() {
    var known = reviewers();
    if (S.reviewer && known.indexOf(S.reviewer) < 0) known.unshift(S.reviewer);
    var msg = "Reviewed by (reviewing is a person's decision).";
    if (known.length) msg += "\nRegistered: " + known.map(function (n, i) { return (i + 1) + ") " + n; }).join("   ") + "\nType a number to pick one, or a new name to register it.";
    var a = window.prompt(msg, S.reviewer || (known[0] || ""));
    if (!a || !a.trim()) return "";
    a = a.trim();
    var who = /^\d+$/.test(a) && known[+a - 1] ? known[+a - 1] : a;
    if (known.indexOf(who) < 0) known.unshift(who);
    try { localStorage.setItem("knowhow.reviewers", JSON.stringify(known.slice(0, 20))); } catch (e) { /* private mode */ }
    return who;
  }

  // ---- edit one entry: a form, the diff know_propose returns, then know_save with the rev you read --------------------------------
  function lines(v) { return String(v || "").split("\n").map(function (x) { return x.trim(); }).filter(Boolean); }
  function editEntry(e) {
    content.replaceChildren();
    content.appendChild(node("h2", "Edit " + (e.title || e.id)));
    content.appendChild(crumbs(e.id));
    var f = {};
    function field(label, key, val, rows) {
      content.appendChild(node("div", label, {"class": "kh-h"}));
      var el = node(rows ? "textarea" : "input", null, rows ? {rows: String(rows)} : {type: "text"});
      el.style.width = "100%"; el.style.boxSizing = "border-box"; el.value = val || "";
      content.appendChild(el); f[key] = el;
    }
    field("Title", "title", e.title);
    field("Summary", "summary", e.summary, 3);
    field("Body", "body", e.body, 14);
    field("Sources (one per line)", "sources", (e.sources || []).join("\n"), 4);
    field("Tags (one per line)", "tags", (e.tags || []).join("\n"), 2);
    field("Why (goes into the history)", "why", "");
    var out = node("pre", "", {"class": "kh-body"}); out.style.display = "none";
    function fields() {
      return {id: e.id, title: f.title.value, summary: f.summary.value, body: f.body.value, sources: lines(f.sources.value), tags: lines(f.tags.value),
              why: f.why.value, expected_rev: e.rev};
    }
    var bar = node("div", null, {"class": "kh-acts"});
    var prev = node("button", "Preview diff", {type: "button", "class": "btn"});
    var save = node("button", "Save", {type: "button", "class": "btn primary"});
    var cancel = node("button", "Cancel", {type: "button", "class": "btn"});
    save.disabled = true;
    prev.onclick = function () {
      api("know_propose", fields()).then(function (r) {
        out.style.display = "";
        if (!r.ok) { out.textContent = r.error || r._error || "refused"; save.disabled = true; tell(out.textContent, true); return; }
        out.textContent = (r.diff || "(no change)") + (r.similar && r.similar.length ? "\n\nsimilar: " + r.similar.map(function (x) { return x.id; }).join(", ") : "");
        save.disabled = !r.diff; tell(r.diff ? "review the diff, then Save" : "nothing changed");
      });
    };
    save.onclick = function () {
      api("know_save", Object.assign({confirm: true}, fields())).then(function (r) {
        if (!r.ok) { tell(r.error || r._error || "not saved", true); return; }
        tell("saved rev " + r.rev); openId(e.id); loadTopics();
      });
    };
    cancel.onclick = function () { refresh(); };
    [prev, save, cancel].forEach(function (b) { bar.appendChild(b); });
    content.appendChild(bar); content.appendChild(out);
  }

  // ---- the "needs inferred" queue: findings whose needs were guessed; a person checks and accepts -----------------------------------
  function showNeeds() {
    tell("loading...");
    api("finding_list", {needs_inferred: true, limit: 200}).then(function (r) {
      content.replaceChildren(); tell("");
      content.appendChild(node("h2", "Needs to check"));
      content.appendChild(node("p", (r.total || 0) + " finding" + (r.total === 1 ? "" : "s") + " with inferred needs. Tick the ones you checked, then accept: only the needs-inferred tag is dropped.", {"class": "kh-sub"}));
      var picks = [];
      (r.rows || []).forEach(function (x) {
        var row = node("div", null, {"class": "kh-row"});
        var cb = node("input", null, {type: "checkbox"});
        cb.onchange = function () { var i = picks.indexOf(x.id); if (cb.checked && i < 0) picks.push(x.id); if (!cb.checked && i >= 0) picks.splice(i, 1); };
        var t = node("div"); t.appendChild(cb); t.appendChild(document.createTextNode(" ")); var a = node("strong", x.title || x.id, {"class": "kh-crumb"});
        a.onclick = function () { openId(x.id); }; t.appendChild(a); row.appendChild(t);
        row.appendChild(node("span", (x.needs || []).join(", "), {"class": "kh-sub"}));
        row.appendChild(node("div", x.summary || "", {"class": "s"}));
        content.appendChild(row);
      });
      var bar = node("div", null, {"class": "kh-acts"});
      var ok = node("button", "Accept ticked...", {type: "button", "class": "btn primary"});
      ok.onclick = function () {
        if (!picks.length) { tell("tick at least one", true); return; }
        api("finding_accept_needs", {ids: picks}).then(function (p) {
          if (!p.ok) { tell(p.error || p._error, true); return; }
          if (!window.confirm("Accept the inferred needs of " + p.to_accept + " finding(s)?")) return;
          api("finding_accept_needs", {ids: picks, confirm: true}).then(function (d) { tell(d.ok ? "accepted " + (d.accepted != null ? d.accepted : p.to_accept) : (d.error || d._error), !d.ok); showNeeds(); });
        });
      };
      bar.appendChild(ok); content.appendChild(bar);
      if (!(r.rows || []).length) content.appendChild(node("p", "No finding has inferred needs.", {"class": "kh-empty"}));
    });
  }
  function showSearch() {
    if (!S.q) return;
    tell("searching...");
    api("vis_search", {query: S.q, limit: 30}).then(function (r) {
      content.replaceChildren();
      tell("");
      content.appendChild(node("h2", "Search: " + S.q));
      content.appendChild(node("p", (r.count || 0) + " hit" + (r.count === 1 ? "" : "s"), {"class": "kh-sub"}));
      (r.hits || []).forEach(function (h) {
        var row = node("div", null, {"class": "kh-row", tabindex: "0"});
        row.appendChild(node("strong", h.title || h.path)); row.appendChild(badge(h.badge));
        row.appendChild(node("div", (h.snippet || h.description || ""), {"class": "s"}));
        row.onclick = function () { openId(h.path); };
        content.appendChild(row);
      });
    });
  }
  function showCheck() {
    tell("checking references...");
    api("know_check", {}).then(function (r) {
      content.replaceChildren(); tell("");
      content.appendChild(node("h2", "Stale references"));
      content.appendChild(node("p", (r.checked || 0) + " entries checked, " + (r.with_problems || 0) + " with problems", {"class": "kh-sub"}));
      (r.problems || []).forEach(function (p) {
        var row = node("div", null, {"class": "kh-row", tabindex: "0"});
        row.appendChild(node("strong", p.id)); row.appendChild(badge(p.status));
        row.appendChild(node("div", (p.issues || p.problems || []).map(function (i) { return (i.ref || i.kind) + ": " + (i.problem || ""); }).join("; "), {"class": "s kh-bad"}));
        row.onclick = function () { openId(p.id); };
        content.appendChild(row);
      });
      if (!(r.problems || []).length) content.appendChild(node("p", "Everything the entries point at still resolves.", {"class": "kh-empty"}));
    });
  }

  css();
  window.AppUIReady.then(function () {
    AppUI.createApp({
      id: "knowledge-knowhow", title: "Know-how",
      leftSidebar: {width: 300, tabs: [{id: "topics", label: "Topics", active: true, render: mountSide}]},
      content: {render: function (host) {
        var main = node("div", null, {"class": "kh-main"});
        status = node("p", "", {role: "status", "class": "kh-status"});
        content = node("section");
        main.appendChild(status); main.appendChild(content); host.appendChild(main);
        var qs = new URLSearchParams(location.search);
        S.id = qs.get("id") || ""; S.q = qs.get("q") || "";
        loadTopics().then(function () { return S.q ? showSearch() : refresh(); });
      }},
    });
  });
})();
