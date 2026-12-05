// platform/tool_todo — every app's TODO.md: the apps with their open counts on the left,
// the chosen app's items (by section) with state / done / note, and an add form.
// Served at /apps/platform/tool_todo/. ?app=<app id> opens an app.
(function () {
  "use strict";
  var API = "/v1/apps/platform/tool_todo/";
  var S = {apps: [], app: null, onlyOpen: true, filter: "", showDone: false, sessions: [], worker: null, timer: null};
  var aiBox = null;
  var listBox = null, content = null, status = null;

  function api(op, args) {
    return fetch(API + op, {method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify(args || {})}).then(function (r) { return r.json(); });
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
    status.className = "td-status" + (bad ? " bad" : "");
  }
  function css() {
    var st = node("style");
    st.textContent = [
      ".td-side{display:flex;flex-direction:column;gap:8px;padding:10px;height:100%;box-sizing:border-box}",
      ".td-side input[type=search]{width:100%;box-sizing:border-box;padding:6px 8px}",
      ".td-apps{overflow:auto;flex:1;display:flex;flex-direction:column;gap:2px}",
      ".td-app{display:flex;justify-content:space-between;gap:8px;padding:5px 8px;border-radius:6px;cursor:pointer;font-size:13px}",
      ".td-app:hover{background:var(--appui-hover,rgba(127,127,127,.12))}",
      ".td-app.on{background:var(--appui-selected,rgba(80,120,255,.18));font-weight:600}",
      ".td-app .n{opacity:.75;font-variant-numeric:tabular-nums}",
      ".td-app.zero{opacity:.55}",
      ".td-main{padding:16px 20px;max-width:1000px}",
      ".td-main h2{margin:0 0 2px}.td-path{opacity:.65;font-size:12px;margin:0 0 12px;word-break:break-all}",
      ".td-add{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0 14px}",
      ".td-add input,.td-add select{padding:6px 8px}.td-add input[name=text]{flex:1 1 320px}",
      ".td-sec{margin:16px 0 6px;font-size:13px;text-transform:uppercase;letter-spacing:.04em;opacity:.7}",
      ".td-item{display:grid;grid-template-columns:auto 1fr auto;gap:4px 10px;align-items:start;padding:8px 10px;",
      "border:1px solid var(--appui-border,rgba(127,127,127,.25));border-radius:8px;margin:6px 0}",
      ".td-item.done{opacity:.55}.td-item.done .t{text-decoration:line-through}",
      ".td-id{font-family:monospace;opacity:.7;padding-top:2px}",
      ".td-badge{display:inline-block;font-size:11px;padding:0 6px;border-radius:9px;margin-right:6px;",
      "border:1px solid currentColor;opacity:.85}",
      ".td-badge.wip{color:#2a7de1}.td-badge.blocked{color:#d0453a}.td-badge.prio{color:#b7791f}",
      ".td-notes{grid-column:2/4;margin:2px 0 0;padding-left:18px;font-size:12.5px;opacity:.8}",
      ".td-acts{display:flex;gap:6px;align-items:center}",
      ".td-noteform{grid-column:2/4;display:flex;gap:6px}.td-noteform input{flex:1;padding:5px 8px}",
      ".td-status{min-height:1.2em;font-size:12.5px;opacity:.8}.td-status.bad{color:#d0453a;opacity:1}",
      ".td-empty{opacity:.7;padding:20px 0}",
      ".td-badge.ai{color:#7b3fe4}",
      ".td-report{grid-column:1/4;margin:6px 0 0;padding:10px 12px;max-height:420px;overflow:auto;white-space:pre-wrap;",
      "font-size:12.5px;line-height:1.45;border-radius:6px;background:var(--appui-hover,rgba(127,127,127,.08))}",
      ".td-ai{display:flex;flex-direction:column;gap:8px;padding:10px;font-size:13px}",
      ".td-ai .row{display:flex;gap:6px;align-items:center;flex-wrap:wrap}",
      ".td-ai .sess{display:flex;justify-content:space-between;gap:6px;padding:4px 6px;border-radius:6px;cursor:pointer}",
      ".td-ai .sess:hover{background:var(--appui-hover,rgba(127,127,127,.12))}",
      ".td-ai .muted{opacity:.7;font-size:12px}",
    ].join("\n");
    document.head.appendChild(st);
  }

  // ---- left: apps ----------------------------------------------------------------
  function loadApps() {
    return api("list", {}).then(function (r) {
      if (!r.ok) { tell(r.error || r._error, true); return; }
      S.apps = r.apps || [];
      renderApps();
    });
  }
  function renderApps() {
    if (!listBox) return;
    var f = S.filter.toLowerCase();
    var apps = S.apps.filter(function (a) {
      return (!S.onlyOpen || a.open || a.app === S.app) && (!f || a.app.toLowerCase().indexOf(f) >= 0);
    }).sort(function (x, y) { return (y.open - x.open) || x.app.localeCompare(y.app); });
    listBox.replaceChildren();
    apps.forEach(function (a) {
      var row = node("div", null, {"class": "td-app" + (a.app === S.app ? " on" : "") + (a.open ? "" : " zero"),
                                   tabindex: "0", title: a.path});
      row.appendChild(node("span", a.app));
      row.appendChild(node("span", String(a.open), {"class": "n"}));
      row.onclick = function () { openApp(a.app); };
      row.onkeydown = function (e) { if (e.key === "Enter") openApp(a.app); };
      listBox.appendChild(row);
    });
    if (!apps.length) listBox.appendChild(node("div", S.onlyOpen ? "No app has open TODOs." : "No app matches.", {"class": "td-empty"}));
  }
  function mountSide(host) {
    var box = node("div", null, {"class": "td-side"});
    var q = node("input", null, {type: "search", placeholder: "Filter apps…"});
    q.oninput = function () { S.filter = q.value; renderApps(); };
    var lab = node("label");
    var cb = node("input", null, {type: "checkbox"}); cb.checked = S.onlyOpen;
    cb.onchange = function () { S.onlyOpen = cb.checked; renderApps(); };
    lab.appendChild(cb); lab.appendChild(document.createTextNode(" only apps with open items"));
    listBox = node("div", null, {"class": "td-apps"});
    box.appendChild(q); box.appendChild(lab); box.appendChild(listBox);
    host.appendChild(box);
    renderApps();
  }

  // ---- right: one app's items --------------------------------------------------------
  function openApp(app) {
    S.app = app;
    var u = new URL(location.href); u.searchParams.set("app", app); history.replaceState(null, "", u);
    renderApps();
    return showApp();
  }
  function write(op, args, okMsg) {
    args.app = S.app; args.confirm = true;
    tell("saving…");
    return api(op, args).then(function (r) {
      if (!r.ok) { tell(r.error || r._error || "failed", true); return; }
      tell(okMsg || (r.message || []).join(" "));
      return Promise.all([showApp(true), loadApps()]);
    }).catch(function (e) { tell(e.message, true); });
  }
  function showApp(keepStatus) {
    if (!S.app) { content.replaceChildren(node("p", "Pick an app on the left.", {"class": "td-empty"})); return Promise.resolve(); }
    if (!keepStatus) tell("");
    return api("list", {app: S.app, all: S.showDone}).then(function (r) {
      content.replaceChildren();
      if (!r.ok) { content.appendChild(node("p", r.error || r._error, {"class": "td-empty"})); return; }
      var items = r.items || [];
      var open = items.filter(function (i) { return !i.done; }).length;
      content.appendChild(node("h2", r.app));
      content.appendChild(node("p", r.path + "  ·  " + open + " open · " + (r.archived_done||0) + " archived", {"class": "td-path"}));
      var scope=r.app;
      api("checkpoint",{app:scope}).then(function(c){
        if(S.app!==scope||!c.ok)return;
        var summary=node("p",c.actionable+" actionable · "+c.wip+" WIP · "+c.blocked+" blocked"+(c.next?" · Next #"+c.next.id+": "+c.next.title:""),{"class":"td-path"});
        content.insertBefore(summary,content.children[2]||null);
        if(c.linked_jobs&&c.linked_jobs.length){var linked=node("p",c.linked_jobs.slice(-5).map(function(j){return "#"+j.task_id+" "+j.phase+" "+j.status+" ("+j.id+")";}).join(" · "),{"class":"td-path"});content.insertBefore(linked,summary.nextSibling);}
      });
      content.appendChild(addForm(items));
      var sd = node("label"); var cb = node("input", null, {type: "checkbox"}); cb.checked = S.showDone;
      cb.onchange = function () { S.showDone = cb.checked; showApp(); };
      sd.appendChild(cb); sd.appendChild(document.createTextNode(" show done items still in the file"));
      content.appendChild(sd);
      if (!items.length) { content.appendChild(node("p", "Nothing to do here.", {"class": "td-empty"})); return; }
      if (r.needs_ids) {
        var hint = node("p", "Some items have no #id yet (plain checkboxes), so they cannot be completed or noted here. ",
                        {"class": "td-path"});
        var nb = node("button", "Number items", {type: "button", "class": "btn"});
        nb.onclick = function () { write("number", {}, "items numbered"); };
        hint.appendChild(nb); content.appendChild(hint);
      }
      var sec = null;
      items.forEach(function (it) {
        var s = it.section || "";
        if (s !== sec) { sec = s; if (s) content.appendChild(node("div", s, {"class": "td-sec"})); }
        content.appendChild(itemEl(it));
      });
    }).catch(function (e) { tell(e.message, true); });
  }
  function addForm(items) {
    var f = node("form", null, {"class": "td-add"});
    var text = node("input", null, {name: "text", placeholder: "New TODO (one line)", required: "", maxlength: "500"});
    var secs = {}; items.forEach(function (i) { if (i.section) secs[i.section] = 1; });
    var section = node("input", null, {name: "section", placeholder: "section (optional)", list: "td-secs"});
    var dl = node("datalist", null, {id: "td-secs"});
    Object.keys(secs).forEach(function (s) { dl.appendChild(node("option", null, {value: s})); });
    var tag = node("select", null, {name: "tag"});
    ["", "P1", "P2", "P3"].forEach(function (t) { tag.appendChild(node("option", t || "priority", {value: t})); });
    var btn = node("button", "＋ Add", {type: "submit", "class": "btn primary"});
    f.onsubmit = function (e) {
      e.preventDefault();
      var a = {text: text.value.trim()};
      if (!a.text) return;
      if (section.value.trim()) a.section = section.value.trim();
      if (tag.value) a.tag = tag.value;
      write("add", a);
    };
    [text, section, dl, tag, btn].forEach(function (x) { f.appendChild(x); });
    return f;
  }
  function itemEl(it) {
    var row = node("div", null, {"class": "td-item" + (it.done ? " done" : "")});
    row.appendChild(node("span", it.id != null ? "#" + it.id : "–", {"class": "td-id"}));
    var t = node("div");
    if (it.state === "wip" || it.state === "blocked") t.appendChild(node("span", it.state, {"class": "td-badge " + it.state}));
    if (it.priority) t.appendChild(node("span", it.priority, {"class": "td-badge prio"}));
    var mine = sessionsOf(it), live = mine.filter(running)[0];
    if (live) t.appendChild(node("span", "🤖 " + live.mode + " running…", {"class": "td-badge ai"}));
    t.appendChild(node("span", it.title || it.text, {"class": "t"}));
    row.appendChild(t);
    var acts = node("div", null, {"class": "td-acts"});
    if (!it.done && it.id != null) {
      var sel = node("select", null, {title: "state"});
      ["todo", "wip", "blocked"].forEach(function (s) {
        var o = node("option", s, {value: s}); if (s === it.state) o.selected = true; sel.appendChild(o);
      });
      sel.onchange = function () {
        if(it.managed&&sel.value==="done"){completionForm(row,it);sel.value=it.state;return;}
        if(sel.value==="wip"){write("begin",{id:it.id});return;}
        if(it.managed&&sel.value==="blocked"){blockForm(row,it);sel.value=it.state;return;}
        write("state", {id: it.id, state: sel.value});
      };
      var note = node("button", "✎ Note", {type: "button", "class": "btn"});
      note.onclick = function () { noteForm(row, it); };
      var done = node("button", "✓ Done", {type: "button", "class": "btn primary", title: "move it to the done trail"});
      done.onclick = function () { if(it.managed)completionForm(row,it);else write("done", {ids: [it.id]}, "#" + it.id + " done"); };
      var plan = node("button", "🤖 Plan", {type: "button", "class": "btn",
        title: "an AI agent analyses this item (read-only) and notes a plan on it"});
      plan.onclick = function () { startAI(it, "plan"); };
      var fix = node("button", "🛠 Fix", {type: "button", "class": "btn",
        title: "an AI agent implements this item in your working tree (no commit) and reports"});
      fix.onclick = function () { startAI(it, "fix"); };
      if (live) { plan.disabled = true; fix.disabled = true; }
      [sel, note, plan, fix, done].forEach(function (x) { acts.appendChild(x); });
    }
    var last = mine.filter(function (x) { return !running(x); })[0];
    if (last) {
      var rb = node("button", "📄 AI report", {type: "button", "class": "btn", title: last.mode + " · " + (last.started || "")});
      rb.onclick = function () { toggleReport(row, last); };
      acts.appendChild(rb);
    }
    row.appendChild(acts);
    if ((it.notes || []).length) {
      var ul = node("ul", null, {"class": "td-notes"});
      it.notes.forEach(function (n) { ul.appendChild(node("li", n)); });
      row.appendChild(ul);
    }
    return row;
  }
  function completionForm(row,it){
    if(row.querySelector(".td-completion"))return;
    var f=node("form",null,{"class":"td-noteform td-completion"});f.style.flexWrap="wrap";
    var source=node("select",null,{"aria-label":"Verification source"});
    [["job","Linked successful test job"],["manual","Manual verification attestation"]].forEach(function(x){source.appendChild(node("option",x[1],{value:x[0]}));});
    var ref=node("input",null,{placeholder:"Test job ID",required:"required","aria-label":"Evidence reference"});
    source.onchange=function(){ref.placeholder=source.value==="job"?"Test job ID":"Concrete evidence reference";};
    var acceptance=node("input",null,{placeholder:"Acceptance criterion",required:"required"});
    var observed=node("input",null,{placeholder:"Actual observed result",required:"required"});
    var b=node("button","Complete with evidence",{type:"submit","class":"btn primary"});
    f.onsubmit=function(e){e.preventDefault();var a={id:it.id,source:source.value,acceptance:acceptance.value.trim(),observed:observed.value.trim()};a[source.value==="job"?"test_job":"evidence_ref"]=ref.value.trim();write("complete",a);};
    [source,ref,acceptance,observed,b].forEach(function(x){f.appendChild(x);});row.appendChild(f);
  }
  function blockForm(row,it){
    if(row.querySelector(".td-block"))return;
    var f=node("form",null,{"class":"td-noteform td-block"});
    var reason=node("input",null,{placeholder:"Concrete blocker",required:"required"});
    var b=node("button","Record blocker",{type:"submit","class":"btn"});
    f.onsubmit=function(e){e.preventDefault();var app=S.app,text=reason.value.trim();if(!text)return;api("note",{app:app,id:it.id,text:"Blocker: "+text,confirm:true}).then(function(r){if(!r.ok){tell(r.error||r._error,true);return;}if(S.app===app)write("state",{id:it.id,state:"blocked"});});};
    f.appendChild(reason);f.appendChild(b);row.appendChild(f);
  }
  // ---- AI agent: per-item sessions, reports, the background worker -----------------------------------
  function running(x) { return ["done", "error", "failed", "gone"].indexOf(x.state) < 0; }
  function sessionsOf(it) {
    return S.sessions.filter(function (x) { return x.app === S.app && x.id === it.id; })
      .sort(function (a, b) { return String(b.started).localeCompare(String(a.started)); });
  }
  function loadSessions() {
    return api("handle_status", {}).then(function (r) {
      S.sessions = (r && r.sessions) || [];
      renderAI();
      var anyLive = S.sessions.some(running);
      if (anyLive && !S.timer) S.timer = setInterval(refreshLive, 15000);
      if (!anyLive && S.timer) { clearInterval(S.timer); S.timer = null; }
    });
  }
  function refreshLive() {
    var before = S.sessions.filter(running).length;
    loadSessions().then(function () {
      if (S.sessions.filter(running).length !== before && S.app) showApp(true);
    });
  }
  function startAI(it, mode) {
    var extra = window.prompt((mode === "fix"
      ? "FIX #" + it.id + ": an AI agent (kiro) will CHANGE FILES in your working tree to implement this item, verify it " +
        "(compile / lint / tests / live check) and report. It never commits, restarts the host or marks the item done.\n\n"
      : "PLAN #" + it.id + ": an AI agent analyses the item read-only and notes findings, a plan, risks and effort on it.\n\n") +
      "Extra instructions for the agent (optional):", "");
    if (extra === null) return;
    tell("starting the AI agent…");
    var a = {app: S.app, id: it.id, mode: mode, confirm: true};
    if (extra.trim()) a.extra = extra.trim();
    api("handle", a).then(function (r) {
      if (!r.ok) { tell(r.error || r._error || "could not start", true); return; }
      tell("🤖 " + mode + " started for #" + it.id + " (job " + r.job_id + ") - the report is noted on the item when it finishes");
      return loadSessions().then(function () { showApp(true); });
    });
  }
  function toggleReport(row, sess) {
    var box = row.querySelector(".td-report");
    if (box) { box.remove(); return; }
    box = node("div", "loading the report…", {"class": "td-report"});
    row.appendChild(box);
    api("handle_status", {job_id: sess.job_id}).then(function (r) {
      var x = ((r && r.sessions) || [])[0] || {};
      var full = x.content || "(no report text)";
      var m = full.search(/^(?:#+\s*)?(?:\*\*)?(FINDINGS|PLAN|CHANGED|VERIFIED|REMAINING)\b/m);
      var tail = "\n\n— " + x.mode + ", " + x.state + (x.report ? ", " + x.report : "");
      box.textContent = (m > 0 ? full.slice(m) : full) + tail;
      if (m > 0) {
        var more = node("button", "show the agent's full transcript", {type: "button", "class": "btn"});
        more.onclick = function () { box.textContent = full + tail; };
        box.appendChild(document.createElement("br")); box.appendChild(more);
      }
    });
  }
  function loadWorker() {
    return api("worker_status", {}).then(function (r) { S.worker = r; renderAI(); });
  }
  function workerCall(op) {
    api(op, {confirm: true}).then(function (r) {
      tell(r.ok ? ("worker " + (r.enabled ? "started (plan-only)" : "stopped")) : (r.error || r._error), !r.ok);
      loadWorker();
    });
  }
  function previewWorker(out) {
    out.textContent = "checking which components are free…";
    api("worker_status", {preview: true}).then(function (r) {
      var n = r.next;
      out.textContent = (n ? "next: " + n.app + " #" + n.id + " " + (n.priority || "") + " - " + n.title : "nothing eligible now") +
        ((r.skipped || []).length ? "\nskipped: " + r.skipped.slice(0, 8).map(function (x) { return x.app + " #" + x.id + " (" + x.reason + ")"; }).join("; ") : "");
    });
  }
  function renderAI() {
    if (!aiBox) return;
    aiBox.replaceChildren();
    var w = S.worker || {};
    aiBox.appendChild(node("b", "Background worker (plan-only)"));
    aiBox.appendChild(node("div", (w.enabled ? "● running" : "○ stopped") + " · today " + (w.today || 0) + "/" +
      ((w.config || {}).max_per_day || 20) + (w.current ? " · on " + w.current.app + " #" + w.current.id : ""), {"class": "muted"}));
    var r1 = node("div", null, {"class": "row"});
    var st = node("button", w.enabled ? "Stop" : "Start", {type: "button", "class": "btn" + (w.enabled ? "" : " primary")});
    st.onclick = function () { workerCall(w.enabled ? "worker_stop" : "worker_start"); };
    var pv = node("button", "Preview next", {type: "button", "class": "btn"});
    var out = node("div", "", {"class": "muted", style: "white-space:pre-wrap"});
    pv.onclick = function () { previewWorker(out); };
    r1.appendChild(st); r1.appendChild(pv);
    aiBox.appendChild(r1); aiBox.appendChild(out);
    aiBox.appendChild(node("div", "It plans open items of components nobody is modifying (no uncommitted change, nothing " +
      "changed in 30 min; framework excluded). Set an item to wip to keep it off.", {"class": "muted"}));
    aiBox.appendChild(node("b", "AI sessions"));
    if (!S.sessions.length) aiBox.appendChild(node("div", "none yet - use 🤖 Plan / 🛠 Fix on an item", {"class": "muted"}));
    S.sessions.slice().sort(function (a, b) { return String(b.started).localeCompare(String(a.started)); }).slice(0, 30)
      .forEach(function (x) {
        var r = node("div", null, {"class": "sess", title: x.title || ""});
        r.appendChild(node("span", x.app + " #" + x.id + " · " + x.mode));
        r.appendChild(node("span", running(x) ? "🤖 " + x.state : x.state, {"class": "muted"}));
        r.onclick = function () { openApp(x.app); };
        aiBox.appendChild(r);
      });
  }
  function mountAI(host) {
    aiBox = node("div", null, {"class": "td-ai"});
    host.appendChild(aiBox);
    renderAI();
  }

  function noteForm(row, it) {
    if (row.querySelector(".td-noteform")) return;
    var f = node("form", null, {"class": "td-noteform"});
    var inp = node("input", null, {placeholder: "Note for #" + it.id + " (dated automatically)", required: ""});
    var b = node("button", "Add note", {type: "submit", "class": "btn"});
    f.onsubmit = function (e) { e.preventDefault(); if (inp.value.trim()) write("note", {id: it.id, text: inp.value.trim()}); };
    f.appendChild(inp); f.appendChild(b);
    row.appendChild(f); inp.focus();
  }

  css();
  window.AppUIReady.then(function () {
    AppUI.createApp({
      id: "platform-tool_todo", title: "TODO",
      leftSidebar: {width: 300, tabs: [{id: "apps", label: "Apps", active: true, render: mountSide},
                                       {id: "ai", label: "AI agent", render: mountAI}]},
      content: {render: function (host) {
        var main = node("div", null, {"class": "td-main"});
        status = node("p", "", {role: "status", "class": "td-status"});
        content = node("section");
        main.appendChild(status); main.appendChild(content);
        host.appendChild(main);
        var want = new URLSearchParams(location.search).get("app");
        Promise.all([loadSessions(), loadWorker()]).catch(function () {}).then(loadApps).then(function () {
          if (want) return openApp(want);
          var first = S.apps.filter(function (a) { return a.open; }).sort(function (x, y) { return y.open - x.open; })[0];
          return first ? openApp(first.app) : showApp();
        });
      }},
    });
  });
})();
