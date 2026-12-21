// Kiro conversation history - AppUI page. Served at /apps/ai/kiro/usage/.
// Left sidebar: history tree (date groups -> conversations). Content: the selected conversation.
// Backend ops of ai/kiro/usage: history, messages, archive_list, archive_save (confirm). Deep link: ?session=<id>.
var APP = "ai/kiro/usage";
var PAGE = 50;       // messages per page
var HISTORY = 200;   // conversations per load

function esc(s){ return String(s==null?"":s).replace(/[&<>"]/g, function(c){
  return {"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;"}[c]; }); }

window.addEventListener("error", function (e) {
  try { fetch("/v1/log", { method:"POST", headers:{"Content-Type":"application/json"},
    body: JSON.stringify({ level:"error", source:"kiro_usage.page", message:String(e.message||e) }) }); } catch(_){}
});

async function api(op, body) {
  var r = await fetch("/v1/apps/" + APP + "/" + op, {
    method:"POST", headers:{"Content-Type":"application/json"}, body: JSON.stringify(body||{}) });
  return await r.json();
}

function fmt(ts) {
  if (!ts) return "";
  var d = new Date(ts);
  return isNaN(d) ? String(ts) : d.toLocaleString();
}

var S = { app: null, root: null, tree: null, sel: null, sessions: [], loaded: 0, more: false, query: "",
          saved: {}, byCwd: false, textSearch: false, hits: null, startAt: 0, next: 0, tools: false, session: null, host: "", hideAuto: true, savedOnly: false, hidden: 0 };

function setStatus(t) { if (S.app) S.app.setStatus(t); }
function $(sel) { return S.root.querySelector(sel); }

// ---- history tree ----------------------------------------------------------------------------------------------------------
function dayStart(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); }

function bucketOf(ts) {
  var d = new Date(ts);
  if (isNaN(d)) return { key: "0", name: "Unknown date" };
  var now = new Date(), day = 86400000, age = (dayStart(now) - dayStart(d)) / day;
  if (age <= 0) return { key: "1", name: "Today" };
  if (age <= 1) return { key: "2", name: "Yesterday" };
  if (age <= 7) return { key: "3", name: "Previous 7 days" };
  var m = d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2);
  return { key: "4" + m, name: m };
}

// group by working folder (alternative to the date buckets); keys sort after "3" so only the first group is open
function cwdBucket(s) {
  var c = String(s.cwd || "").replace(/[\\/]+$/, "");
  return { key: "5" + c.toLowerCase(), name: c ? c.split(/[\\/]/).slice(-2).join("/") : "(no folder)" };
}

function shortTime(ts) {
  var d = new Date(ts);
  return isNaN(d) ? "" : d.toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

function sessionNode(s, subs, label) {
  var a = S.saved[s.id], kids = (subs || []).map(function (c) { return sessionNode(c, null, "\u21B3 " + (c.title || "sub-agent")); });
  return { name: label || s.title || ("(untitled " + s.id.slice(0, 8) + ")"), path: "s:" + s.id,
           icon: kids.length ? "\uD83D\uDDC2" : (s.parent ? "\uD83E\uDD16" : "\uD83D\uDCAC"),
           hasChildren: kids.length > 0, badge: a ? (a.stale ? "saved*" : "saved") : (kids.length ? String(kids.length) : (s.credits > 0 ? s.credits + " cr" : null)),
           title: (label || s.title || s.id) + (s.credits > 0 ? "\n" + s.credits + " credits" + (s.duration_min ? ", " + s.duration_min + " min" : "") : ""),
           data: { kind: "session", s: s, kids: kids } };
}

// Tree: date bucket -> conversations. A sub-agent run (v3 parent) sits under the conversation that started it; sessions
// sharing one title in a bucket (repeated automated calls such as "You write ROUTING metadata ...") fold into one group.
// Every session appears exactly once. Children are served lazily (data.kids) so groups start collapsed.
function treeNodes() {
  var byId = {}, subsOf = {};
  S.sessions.forEach(function (s) { byId[s.id] = s; });
  S.sessions.forEach(function (s) {
    if (s.parent && byId[s.parent]) (subsOf[s.parent] = subsOf[s.parent] || []).push(s);
  });
  var buckets = {}, order = [];
  S.sessions.forEach(function (s) {
    if (s.parent && byId[s.parent]) return;               // shown under its parent
    var b = S.byCwd ? cwdBucket(s) : bucketOf(s.updated || s.created);
    if (!buckets[b.key]) { buckets[b.key] = { name: b.name, key: b.key, items: [] }; order.push(b.key); }
    buckets[b.key].items.push(s);
  });
  order.sort();
  if (S.byCwd) order.sort(function (a, b) { return (buckets[b].items[0].updated || "") < (buckets[a].items[0].updated || "") ? -1 : 1; });   // newest folder first
  var nodes = order.map(function (k) {
    var bk = buckets[k], byTitle = {}, rows = [];
    bk.items.forEach(function (s) {
      var t = s.title || "";
      if (t && byTitle[t]) { byTitle[t].push(s); return; }
      if (t) byTitle[t] = [s];
      rows.push(t ? { title: t } : { one: s });
    });
    var kids = rows.map(function (r) {
      if (r.one) return sessionNode(r.one, subsOf[r.one.id]);
      var list = byTitle[r.title];
      if (list.length === 1) return sessionNode(list[0], subsOf[list[0].id]);
      var runs = list.map(function (s) { return sessionNode(s, subsOf[s.id], shortTime(s.updated || s.created) + "  " + s.id.slice(0, 8)); });
      return { name: r.title + "  (" + list.length + ")", path: "t:" + k + ":" + r.title, icon: "\uD83D\uDD01", hasChildren: true,
               badge: String(list.length), data: { kind: "group", kids: runs } };
    });
    var count = bk.items.length, open = S.byCwd ? order.indexOf(k) < 1 : k <= "3";
    return { name: bk.name + " (" + count + ")", path: "g:" + k, icon: "\uD83D\uDCC5", hasChildren: true,
             children: open ? kids : undefined, data: { kind: "bucket", kids: open ? undefined : kids } };
  });
  if (S.more) nodes.push({ name: "Load older conversations...", path: "more", icon: "\u2B07", hasChildren: false, data: { kind: "more" } });
  return nodes;
}

function hitNodes() {
  var nodes = (S.hits || []).map(function (h, i) {
    return { name: h.snippet || "(match)", path: "h:" + i, icon: h.role === "user" ? "\uD83D\uDC64" : "\uD83E\uDD16", hasChildren: false,
             badge: h.source === "archive" ? h.role + " \u00B7 saved" : h.role, title: (h.title || h.id) + "\n" + fmt(h.ts), data: { kind: "hit", h: h } };
  });
  if (!nodes.length) nodes.push({ name: "No message contains this text (most recent local conversations only)", path: "h:none", icon: "\u2139", hasChildren: false, data: { kind: "none" } });
  return nodes;
}

async function runTextSearch() {
  setStatus("Searching messages...");
  try {
    var d = await api("search", { query: S.query, limit: 30, per_session: 2, hide_automated: S.hideAuto, host: S.host });
    if (!d.ok) { setStatus(d._error || "search failed"); return; }
    S.hits = d.hits || [];
    renderTree();
    setStatus(S.hits.length + " match(es) in " + d.sessions_searched + " of the " + d.scanned_limit + " most recent conversations" + (d.archives_searched ? " + " + d.archives_searched + " saved archive(s)" : "") + (S.host ? " (already copied from " + S.host + ")" : ""));
  } catch (e) { setStatus(String(e)); }
}

function submitQuery(q) {
  S.query = q;
  if (S.textSearch && q.length >= 2) { runTextSearch(); return; }
  S.hits = null;
  loadHistory(false);
}

function renderTree() {
  if (!S.tree) return;
  if (S.hits) { S.tree.setRoots(hitNodes()); return; }
  S.tree.setRoots(treeNodes());
  if (S.sel) S.tree.setActive("s:" + S.sel);
}

async function loadSaved() {
  try {
    var d = await api("archive_list", {});
    S.saved = {};
    (d.archives || []).forEach(function (a) { S.saved[a.id] = a; });
  } catch (_) { S.saved = {}; }
}

async function loadHistory(more, refresh) {
  if (!more && S.textSearch && S.query.length >= 2) { runTextSearch(); return; }
  if (!more) S.hits = null;
  setStatus(S.host ? "Listing " + S.host + " (copying changed metadata)..." : "Loading history...");
  try {
    if (!more) { S.sessions = []; S.loaded = 0; await loadSaved(); }
    if (S.savedOnly) {                       // the saved archives themselves - also those whose kiro session is gone (read from the archive)
      var q = S.query.toLowerCase();
      S.sessions = Object.keys(S.saved).map(function (id) { return S.saved[id]; })
        .filter(function (a) { return !q || (a.title + "\n" + a.cwd + "\n" + a.id).toLowerCase().indexOf(q) >= 0; })
        .sort(function (a, b) { return String(b.archived_at).localeCompare(String(a.archived_at)); })
        .map(function (a) { return { id: a.id, title: a.title, cwd: a.cwd, updated: a.archived_at, created: a.archived_at, parent: "", gone: !!a.source_missing }; });
      S.more = false; S.hidden = 0;
      renderTree();
      setStatus(S.sessions.length + " saved conversation(s)");
      return;
    }
    var args = { limit: HISTORY, offset: S.loaded, query: S.query };
    if (S.hideAuto) args.hide_automated = true;
    if (S.host) { args.host = S.host; if (refresh) args.refresh = true; }
    var d = await api("history", args);
    if (!d.ok) { setStatus(d._error || "history failed"); renderTree(); return; }
    S.sessions = S.sessions.concat(d.sessions);
    S.loaded += d.sessions.length || 0;
    S.hidden = (more ? S.hidden : 0) + (d.hidden_automated || 0);
    S.more = !!d.has_more;
    renderTree();
    setStatus(S.sessions.length + " of " + d.total_sessions + " conversations" + (S.hidden ? " (" + S.hidden + " automated run(s) hidden)" : "") + (S.host ? " on " + S.host + " (" + (d.store || "") + ")" : "") +
              (S.query ? " matching '" + S.query + "'" : "") + ((d.warnings || []).length ? " \u00B7 " + d.warnings.length + " warning(s): " + d.warnings[0] : ""));
  } catch (e) { setStatus(String(e)); }
}

async function loadHosts() {
  var box = document.getElementById("ku-host");
  if (!box) return;
  try {
    var d = await api("remote_hosts", {});
    (d.hosts || []).forEach(function (h) {
      var o = document.createElement("option");
      o.value = h.host; o.textContent = (h.label || h.host) + " (pylon://" + h.host + ")";
      box.appendChild(o);
    });
    if (S.host) box.value = S.host;
  } catch (_) { /* no pylon hosts: Local only */ }
}

function mountSidebar(host) {
  host.classList.add("ku-side");
  host.innerHTML =
    '<div class="ku-search"><select id="ku-host" aria-label="Where the sessions are" title="Local sessions, or another pylon host\'s (read there, copied here when opened or saved)">' +
    '<option value="">Local (this machine)</option></select></div>' +
    '<div class="ku-search"><input id="ku-q" type="search" placeholder="Search all history (title, folder)" aria-label="Search history">' +
    '<button class="ku-btn" id="ku-go" title="Search">Go</button>' +
    '<button class="ku-btn" id="ku-refresh" title="Reload the list (a remote host is listed again)">\u21BB</button></div>' +
    '<div class="ku-search ku-opts"><label title="Runs the platform started (routing metadata, image conversions, TODO handlers): one prompt, no conversation"><input type="checkbox" id="ku-auto" checked> hide automated runs</label>' +
    '<label title="Search the message text of the most recent local conversations instead of titles (Go / Enter)"><input type="checkbox" id="ku-text"> in messages</label>' +
    '<label title="Group the conversations by working folder instead of by date"><input type="checkbox" id="ku-cwd"> by folder</label>' +
    '<label title="Only the conversations saved to the archive - including those whose kiro session is gone"><input type="checkbox" id="ku-saved"> saved only</label></div>' +
    '<div class="ku-treebox" id="ku-treebox"></div>';
  S.tree = AppUITree.create({
    container: host.querySelector("#ku-treebox"), searchable: false, storageKey: "kiro_usage.tree", id: "kiro-usage", route: false,
    onExpand: function (n, cb) { cb(n.children || ((n.data || {}).kids) || []); },
    onSelect: function (n) {
      var d = n.data || {};
      if (d.kind === "session") openSession(d.s.id);
      else if (d.kind === "hit") openSession(d.h.id, Math.max(0, d.h.offset - 1));
      else if (d.kind === "more") loadHistory(true);
    }
  });
  window.__kuTree = S.tree;
  host.querySelector("#ku-text").addEventListener("change", function (e) {
    S.textSearch = e.target.checked;
    host.querySelector("#ku-q").placeholder = S.textSearch ? "Search message text (recent local conversations)" : "Search all history (title, folder)";
    submitQuery(host.querySelector("#ku-q").value.trim());
  });
  host.querySelector("#ku-cwd").addEventListener("change", function (e) { S.byCwd = e.target.checked; renderTree(); });
  host.querySelector("#ku-auto").addEventListener("change", function (e) { S.hideAuto = e.target.checked; loadHistory(false); });
  host.querySelector("#ku-saved").addEventListener("change", function (e) { S.savedOnly = e.target.checked; loadHistory(false); });
  host.querySelector("#ku-go").addEventListener("click", function () { submitQuery(host.querySelector("#ku-q").value.trim()); });
  host.querySelector("#ku-refresh").addEventListener("click", function () { loadHistory(false, true); });
  host.querySelector("#ku-host").addEventListener("change", function (e) {
    S.host = e.target.value; S.sel = null;
    try { history.replaceState(null, "", S.host ? "?host=" + encodeURIComponent(S.host) : location.pathname); } catch (_) {}
    loadHistory(false);
  });
  host.querySelector("#ku-q").addEventListener("keydown", function (e) {
    if (e.key === "Enter") submitQuery(e.target.value.trim());
  });
}

// ---- the conversation ------------------------------------------------------------------------------------------------------
var ROLE_LABEL = { user: "USER", assistant: "ASSISTANT", thinking: "THINKING", summary: "SUMMARY" };

function toolHtml(m) {
  var mark = m.result == null ? '<span class="ku-st run" title="no result recorded (still running or cut off)">\u2026</span>'
    : (m.success === false ? '<span class="ku-st bad" title="failed">\u2716</span>' : '<span class="ku-st ok" title="succeeded">\u2714</span>');
  var meta = [m.name && m.name !== m.text ? m.name : "", m.duration_ms != null ? m.duration_ms + " ms" : "",
              m.status && m.status !== "completed" && m.status !== "success" ? m.status : ""].filter(Boolean).join(" \u00B7 ");
  var body = (m.args ? '<div class="ku-tl">arguments</div><pre class="ku-pre">' + esc(m.args) + '</pre>' +
              (m.args_truncated ? '<div class="ku-trunc">(arguments cut in this view)</div>' : '') : '') +
    (m.result != null ? '<div class="ku-tl">result</div><pre class="ku-pre">' + esc(m.result || "(empty)") + '</pre>' +
                        (m.result_truncated ? '<div class="ku-trunc">(result cut in this view - the saved archive keeps it whole)</div>' : '')
                      : '<div class="ku-tl">no result recorded</div>');
  return '<details class="ku-msg tool"><summary>' + mark + ' \uD83D\uDD27 ' + esc(m.text) +
    (meta ? ' <span class="ku-tmeta">' + esc(meta) + '</span>' : '') + '</summary>' + body + '</details>';
}

function msgHtml(m) {
  if (m.role === "tool") return toolHtml(m);
  if (m.role === "tools") return '<div class="ku-msg tool" title="tick \'show tool calls\' to see each call\'s arguments and result">\uD83D\uDD27 ' + esc(m.text) + '</div>';
  return '<div class="ku-msg ' + esc(m.role) + (m.earlier ? ' earlier' : '') + '"><div class="ku-role">' + esc(ROLE_LABEL[m.role] || m.role.toUpperCase()) +
    (m.earlier ? ' <em title="from kiro\'s transcript, before the conversation was compacted (text only)">before compaction</em>' : '') +
    (m.transcript_only ? ' <em title="kept only in kiro\'s transcript (e.g. a turn that was interrupted)">transcript only</em>' : '') +
    '<span>' + esc(fmt(m.ts)) + '</span></div><div class="ku-text">' + esc(m.text) + '</div>' +
    (m.truncated ? '<div class="ku-trunc">(long message cut in this view - save the conversation to keep it whole)</div>' : '') + '</div>';
}

function refreshSaveBar() {
  var b = $("#ku-save"), a = S.saved[S.sel];
  b.disabled = !S.sel;
  b.textContent = !a ? "Save to archive" : (a.stale ? "Update archive" : "Saved - re-save");
  var del = $("#ku-delarch"); if (del) { del.disabled = !a; del.style.display = a ? "" : "none"; }
  var rep = $("#ku-report"); if (rep) { rep.disabled = !a; rep.style.display = a ? "" : "none"; }
  $("#ku-savemsg").textContent = a ? "archived " + fmt(a.archived_at) + " \u00B7 " + ((a.counts || {}).messages || 0) + " messages, " +
    ((a.counts || {}).tool_calls || 0) + " tool calls" + (a.stale ? " \u00B7 the conversation grew since" : "") +
    (a.source_missing ? " \u00B7 original no longer on disk" : "") : "";
}

async function loadMessages(reset) {
  var box = $("#ku-msgs");
  if (!S.sel) return;
  var id = S.sel;
  if (reset) { S.next = S.startAt || 0; S.startAt = 0; box.innerHTML = '<div class="empty">Loading...</div>'; }
  var more = box.querySelector(".ku-more");
  if (more) more.remove();
  setStatus("Reading conversation...");
  try {
    var d = await api("messages", { id: id, offset: S.next, limit: PAGE, include_tools: S.tools });
    if (id !== S.sel) return;                       // another conversation was picked meanwhile
    if (reset) box.innerHTML = "";
    if (!d.ok) { box.innerHTML = '<div class="empty">' + esc(d._error || "error") + '</div>'; return; }
    if (reset && d.session) {
      S.session = d.session;
      $("#ku-vtitle").textContent = d.session.title || "(untitled)";
      $("#ku-vsub").textContent = [d.session.cwd, fmt(d.session.created), d.session.model].filter(Boolean).join("  \u00B7  ");
    }
    if (reset && !d.messages.length) box.innerHTML = '<div class="empty">' + esc(d.note || "No messages.") + '</div>';
    else if (reset && d.note) box.insertAdjacentHTML("beforeend", '<div class="ku-note">' + esc(d.note) + '</div>');
    box.insertAdjacentHTML("beforeend", d.messages.map(msgHtml).join(""));
    S.next = d.next_offset;
    if (d.has_more) {
      box.insertAdjacentHTML("beforeend", '<div class="ku-more"><button class="ku-btn" id="ku-more">Load more</button></div>');
      $("#ku-more").addEventListener("click", function () { loadMessages(false); });
    }
    setStatus("Ready");
  } catch (e) { box.innerHTML = '<div class="empty">' + esc(String(e)) + '</div>'; }
}

function openSession(id, at) {
  S.sel = id;
  S.startAt = at || 0;
  if (S.tree) S.tree.setActive("s:" + id);
  var s = null;
  S.sessions.forEach(function (x) { if (x.id === id) s = x; });
  $("#ku-vtitle").textContent = s ? (s.title || "(untitled)") : id;
  $("#ku-vsub").textContent = "";
  try { history.replaceState(null, "", "?session=" + encodeURIComponent(id)); } catch (_) {}
  refreshSaveBar();
  loadMessages(true);
}

async function confirmDialog(title, bodyHtml, okText) {
  var D = window.AppUIDialog;
  if (!(D && D.confirmAsync)) return Promise.resolve(window.confirm(title));
  var body = document.createElement("div"); body.innerHTML = bodyHtml;
  return D.confirmAsync(body, { title: title, width: "460px", confirmText: okText || "Save", primary: true });
}

async function saveArchive() {
  if (!S.sel) return;
  var id = S.sel, msg = $("#ku-savemsg");
  var pre = await api("archive_save", { id: id });
  var dr = (pre && pre.dry_run) || {};
  if (!pre.needs_confirm) { msg.textContent = (pre && pre._error) || "cannot save"; return; }
  var mb = ((dr.source_bytes || 0) / 1048576).toFixed(1);
  var ok = await confirmDialog("Save conversation",
    "<div>Save <b>" + esc(dr.title || id) + "</b> as an archive?</div>" +
    "<div style=\"margin-top:6px;color:var(--text-muted);font-size:12px\">Writes messages, tool calls and all other events as parquet " +
    "(no truncation) from a " + mb + " MB log" + (dr.already_archived ? "; replaces the existing archive" : "") +
    ". kiro's own session is not changed.</div>");
  if (!ok) return;
  msg.textContent = "Saving...";
  setStatus("Saving archive...");
  var r = await api("archive_save", { id: id, confirm: true });
  await loadSaved();
  refreshSaveBar();
  if (r.ok) msg.textContent = "Saved " + ((r.counts || {}).messages || 0) + " messages, " + ((r.counts || {}).tool_calls || 0) +
    " tool calls in " + r.seconds + " s \u00B7 report source: vis://kiro_history://archive/" + id;
  else msg.textContent = "Save failed: " + (r._error || "error");
  renderTree();
  setStatus("Ready");
}

async function makeReport() {
  if (!S.sel || !S.saved[S.sel]) return;
  var id = S.sel, msg = $("#ku-savemsg");
  var pre = await api("report_from_archive", { id: id });
  var dr = (pre && pre.dry_run) || {};
  if (!pre.needs_confirm) { msg.textContent = (pre && pre._error) || "cannot create the report"; return; }
  var ok = await confirmDialog("Create report",
    "<div>Write the conversation report of <b>" + esc(dr.title || id) + "</b>?</div>" +
    "<div style=\"margin-top:6px;color:var(--text-muted);font-size:12px\">" + (dr.turns || 0) + " turns, every entry as a live transcript block over the saved archive. " +
    (dr.exists ? "A report already exists: its " + (dr.annotations_kept || 0) + " written annotation(s) are kept and " + (dr.placeholders || 0) + " turn(s) get a placeholder." :
                 "Each turn gets an annotation placeholder to write.") + "<br><code style=\"word-break:break-all\">" + esc(dr.path || "") + "</code></div>", "Create");
  if (!ok) return;
  msg.textContent = "Writing the report...";
  var r = await api("report_from_archive", { id: id, confirm: true });
  if (!r.ok) { msg.textContent = "Report failed: " + (r._error || "error"); return; }
  msg.innerHTML = "Report written (" + (r.turns || 0) + " turns) \u00B7 <a href=\"" + esc(r.view) + "\" target=\"_blank\" rel=\"noopener\">open the report</a>";
}

async function deleteArchive() {
  if (!S.sel || !S.saved[S.sel]) return;
  var id = S.sel, a = S.saved[id], msg = $("#ku-savemsg");
  var ok = await confirmDialog("Delete archive",
    "<div>Delete the saved archive of <b>" + esc(a.title || id) + "</b>?</div>" +
    "<div style=\"margin-top:6px;color:var(--text-muted);font-size:12px\">Removes the parquet files (" + (((a.bytes || 0) / 1048576).toFixed(1)) + " MB)" +
    (a.source_missing ? ". <b>kiro's own session is gone, so this conversation will be lost.</b>" : ". The kiro session itself is not changed.") + "</div>", "Delete");
  if (!ok) return;
  var pre = await api("archive_delete", { id: id });
  var r = await api("archive_delete", { id: id, confirm: true });
  await loadSaved();
  refreshSaveBar();
  msg.textContent = r.ok ? "Archive deleted." : "Delete failed: " + (r._error || (pre && pre._error) || "error");
  if (S.savedOnly) loadHistory(false); else renderTree();
}

function mountContent(el) {
  el.classList.add("ku-content");
  el.innerHTML =
    '<div class="ku-head"><div style="flex:1;min-width:0"><div class="ku-title" id="ku-vtitle">Select a conversation</div>' +
      '<div class="ku-sub" id="ku-vsub"></div></div>' +
      '<label><input type="checkbox" id="ku-tools"> show tool calls</label>' +
      '<button class="ku-btn" id="ku-save" disabled>Save to archive</button>' +
      '<button class="ku-btn" id="ku-report" disabled style="display:none" title="Write the analytics report of this saved conversation: overview, every turn with all its entries, annotations to write">Create report</button>' +
      '<button class="ku-btn" id="ku-delarch" disabled title="Delete the saved archive (the kiro session itself is not touched)">Delete archive</button></div>' +
    '<div class="ku-sub ku-savemsg" id="ku-savemsg"></div>' +
    '<div class="ku-msgs" id="ku-msgs"><div class="empty">Pick a conversation from the history on the left.</div></div>';
  S.root = el;
  return el;
}

window.AppUIReady.then(function () {
  S.app = AppUI.createApp({
    id: "ai-kiro-usage",
    title: "Kiro Conversations",
    menubar: { theme: true },
    leftSidebar: { width: 340, tabs: [{ id: "history", label: "History", active: true, render: mountSidebar }] },
    content: { render: mountContent },
    statusbar: {},
  });
  function wire() {
    if (!S.root || !S.tree) { setTimeout(wire, 20); return; }
    $("#ku-save").addEventListener("click", saveArchive);
  $("#ku-delarch").addEventListener("click", deleteArchive);
  $("#ku-report").addEventListener("click", makeReport);
    $("#ku-tools").addEventListener("change", function (e) { S.tools = e.target.checked; if (S.sel) loadMessages(true); });
    var qs = new URLSearchParams(location.search), want = qs.get("session") || "";
    // a remote session (<host>@<id>) or ?host= opens that host's history
    S.host = (want.indexOf("@") > 0 ? want.split("@")[0] : "") || qs.get("host") || "";
    loadHosts();
    loadHistory(false).then(function () {
      if (want) openSession(want);
    });
  }
  wire();
}).catch(function (e) {
  document.getElementById("app-content-body").innerHTML =
    '<div style="padding:18px">AppUI failed to load: ' + esc(e) + '</div>';
});
