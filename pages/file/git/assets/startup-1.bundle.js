// After a push result, produce {html, cls} to show. Handles the GitLab transient
// storage case (category=server_transient / verify): the push op reports a
// failure, but the objects often land on the server anyway — so we call
// verify_push to find out whether the commit ACTUALLY arrived, and report the
// truth ("it landed despite the error" vs "safe to retry") instead of a bare
// "FAILED". Returns a Promise<{html, cls}>.
async function pushResultMessage(pres, branch) {
  if (pres.ok) {
    return { cls: "ok-msg",
             html: "Pushed to " + esc(pres.remote) + " · " + esc(pres.branch) +
                   "<br><pre class=\"raw\">" + esc(pres.output || "") + "</pre>" };
  }
  if (pres.category === "server_transient" || pres.verify) {
    var vbody = Object.assign(base(), {});
    if (branch) vbody.branch = branch;
    var v = null;
    try { v = await api("verify_push", vbody); } catch (e) { v = null; }
    if (v && v.ok && v.landed) {
      return { cls: "ok-msg",
               html: "The remote reported a transient storage error, but your commit " +
                     "<b>DID land</b> (verified: remote " + esc(v.branch) + " @ " +
                     esc(v.remote_tip) + " matches local). No retry needed." +
                     "<br><pre class=\"raw\">" + esc(pres._error || "") + "</pre>" };
    }
    if (v && v.ok && !v.landed) {
      return { cls: "empty",
               html: "Transient server error and the commit did <b>NOT</b> land " +
                     (typeof v.ahead === "number" ? "(local is " + v.ahead + " commit(s) ahead) " : "") +
                     "— safe to retry the push." +
                     "<br><pre class=\"raw\">" + esc(pres._error || "") + "</pre>" };
    }
    return { cls: "empty",
             html: "Transient server storage error. Could not auto-verify whether it " +
                   "landed — check the log before retrying." +
                   "<br><pre class=\"raw\">" + esc(pres._error || pres.detail || "") + "</pre>" };
  }
  if (pres.category === "non_fast_forward") {
    return { cls: "empty",
             html: "Push rejected (non-fast-forward): the remote has commits you don't. " +
                   "Pull/rebase, then push again." +
                   "<br><pre class=\"raw\">" + esc(pres._error || "") + "</pre>" };
  }
  return { cls: "empty", html: "Push failed: " + esc(pres._error || "error") };
}

// Non-blocking confirm via the framework AppUIDialog (falls back to the native
// window.confirm if the dialog primitive isn't loaded). Returns a Promise<bool>.
// Using the async dialog instead of window.confirm avoids the long synchronous
// block the browser flags as a 'click handler took Nms' Violation (the whole
// time the modal is open counts against the handler).
async function confirmDialog(title, bodyHtml) {
  var D = window.AppUIDialog;
  if (!(D && D.confirmAsync)) return Promise.resolve(window.confirm(title.replace(/<[^>]+>/g, "")));
  var body = document.createElement("div"); body.innerHTML = bodyHtml;
  return D.confirmAsync(body, { title: title, width: "480px", cancelFirst: true,
    confirmText: "Push", primary: true, danger: true });
}


;
// --- Commit & Push: the primary one-step workflow ---------------------------
function renderCommit(out, d) {
  // d = status result. Show the file list + a message box + commit&push action.
  var clean = d && d.ok && d.clean;
  var files = (d && d.ok && d.files) ? d.files : [];
  var listHtml = !d.ok
    ? '<div class="empty">' + esc(d._error || d.error || "status error") + '</div>'
    : (clean
        ? '<div class="empty">Working tree clean — nothing to commit. You can still push existing commits below.</div>'
        : files.map(function (f) {
            return '<div class="frow"><span class="code">' + esc(f.status) +
                   '</span><span class="p">' + esc(f.path) + '</span></div>';
          }).join(''));

  out.innerHTML =
    '<div class="push-sec"><div class="push-h">Changes (' + (clean ? 0 : files.length) + ')</div>' +
      '<div class="cp-files">' + listHtml + '</div></div>' +
    '<div class="push-sec"><div class="push-h">Commit message</div>' +
      '<textarea id="cpmsg" class="cp-msg" rows="3" placeholder="Describe your changes…"></textarea>' +
      '<label class="push-ck"><input type="checkbox" id="cpall" checked> stage all changes (incl. untracked)</label>' +
    '</div>' +
    '<div class="push-sec"><div class="push-h">Push target</div>' +
      '<div class="push-form">' +
        '<select id="cpcred"><option value="">— credential —</option></select>' +
        '<input id="cpproject" placeholder="project (e.g. group/project.git)" value="">' +
      '</div>' +
      '<div class="push-form">' +
        '<label class="push-ck"><input type="checkbox" id="cpupstream" checked> set upstream (-u)</label>' +
        '<button id="cpcommit">Commit only</button>' +
        '<button id="cpgo" class="danger">Commit &amp; Push…</button>' +
      '</div>' +
      '<div class="push-note">Stages + commits your changes, then pushes via the stored credential (token resolved in-process; fast-forward only, no force).</div>' +
      '<div id="cpout"></div>' +
    '</div>';
}

async function wireCommit(app, root) {
  function msg(html, cls) {
    var m = root.querySelector("#cpout");
    if (m) m.innerHTML = '<div class="' + (cls || "empty") + '">' + html + '</div>';
  }

  // populate credential dropdown (gitlab / private-token), default a *rnd* one
  try {
    var cr = await (await fetch("/v1/apps/platform/credential/list", {
      method:"POST", headers:{"Content-Type":"application/json"}, body:"{}" })).json();
    var sel = root.querySelector("#cpcred");
    if (sel && cr && cr.ok) {
      (cr.credentials || []).forEach(function (c) {
        if (c.product === "gitlab" || c.type === "private-token") {
          var o = document.createElement("option");
          o.value = c.name; o.textContent = c.name + "  (" + (c.url || "") + ")";
          sel.appendChild(o);
        }
      });
      var pref = (cr.credentials || []).filter(function (c) { return /rnd/i.test(c.name) && c.product === "gitlab"; })[0];
      if (pref) sel.value = pref.name;
    }
  } catch (e) { /* credential app may be absent */ }

  async function doCommit() {
    var message = root.querySelector("#cpmsg").value.trim();
    if (!message) { msg("Enter a commit message first.", "empty"); return false; }
    var stageAll = root.querySelector("#cpall").checked;
    // commit op stages `files` first if given; we want ALL, so stage via add -A
    // then commit. Use the commit op with no files but add -A first.
    if (stageAll) {
      var addRes = await api("add", base()); // add -A (no files = all)
      if (!addRes.ok) { msg("Stage failed: " + esc(addRes._error || "error"), "empty"); return false; }
    }
    var cres = await api("commit", Object.assign(base(), { message: message }));
    if (!cres.ok) {
      if ((cres._error || "").toLowerCase().indexOf("nothing to commit") >= 0) {
        msg("Nothing to commit (already committed or no changes). Proceeding to push.", "empty");
        return true; // allow push of existing commits
      }
      msg("Commit failed: " + esc(cres._error || "error"), "empty"); return false;
    }
    msg("Committed.<br><pre class=\"raw\">" + esc(cres.output || "") + "</pre>", "ok-msg");
    return true;
  }

  var cOnly = root.querySelector("#cpcommit");
  if (cOnly) cOnly.addEventListener("click", async function () {
    cOnly.disabled = true;
    try { await doCommit(); } finally { cOnly.disabled = false; refreshSilent(app, root); }
  });

  var cpgo = root.querySelector("#cpgo");
  if (cpgo) cpgo.addEventListener("click", async function () {
    var credential = root.querySelector("#cpcred").value;
    var project = root.querySelector("#cpproject").value.trim();
    var setUp = root.querySelector("#cpupstream").checked;
    var message = root.querySelector("#cpmsg").value.trim();
    if (!credential) { msg("Pick a credential.", "empty"); return; }
    if (!project) { msg("Project path required (e.g. group/project.git).", "empty"); return; }
    if (!message) { msg("Enter a commit message first.", "empty"); return; }
    var ok = await confirmDialog("Commit &amp; Push",
      "<div>Commit all changes and push to <b>" + esc(credential) + "</b> : <code>" + esc(project) + "</code>?</div>" +
      "<div style=\"margin-top:6px;color:var(--text-muted);font-size:12px\">Message: " + esc(message) +
      "<br>Fast-forward only (no force).</div>");
    if (!ok) return;
    cpgo.disabled = true; cpgo.textContent = "Working…";
    try {
      var okCommit = await doCommit();
      if (!okCommit) return;
      var body = Object.assign(base(), { credential: credential, project: project, set_upstream: setUp ? "true" : "" });
      var pres = await api("push", body);
      var m = await pushResultMessage(pres, "");
      if (pres.ok) {
        msg("Committed &amp; " + m.html, m.cls);
      } else {
        msg(m.html, m.cls);
      }
    } catch (e) { msg("Failed: " + esc(e), "empty"); }
    finally { cpgo.disabled = false; cpgo.textContent = "Commit & Push…"; }
  });
}

// Re-fetch status into the commit view's file list without rebuilding inputs.
async function refreshSilent(app, root) {
  if (STATE.view !== "commit") return;
  try {
    var d = await api("status", base());
    var box = root.querySelector(".cp-files");
    if (!box) return;
    if (d.ok && d.clean) { box.innerHTML = '<div class="empty">Working tree clean.</div>'; return; }
    if (d.ok) {
      box.innerHTML = (d.files || []).map(function (f) {
        return '<div class="frow"><span class="code">' + esc(f.status) +
               '</span><span class="p">' + esc(f.path) + '</span></div>'; }).join('');
    }
  } catch (e) { /* ignore */ }
}


;
function renderStatus(out, d) {
  if (!d.ok) return err(out, d);
  if (d.clean) { out.innerHTML = '<div class="empty">Working tree clean.</div>'; return; }
  out.innerHTML = "";
  (d.files || []).forEach(function (f) {
    var el = document.createElement("div"); el.className = "frow";
    el.innerHTML = '<span class="code">' + esc(f.status) + '</span><span class="p">' + esc(f.path) + '</span>';
    out.appendChild(el);
  });
}

function renderLog(out, d) {
  if (!d.ok) return err(out, d);
  if (!(d.commits || []).length) { out.innerHTML = '<div class="empty">No commits.</div>'; return; }
  out.innerHTML = "";
  d.commits.forEach(function (c) {
    var el = document.createElement("div"); el.className = "commit";
    el.innerHTML = '<span class="h">' + esc((c.hash || "").slice(0,8)) + '</span>' +
      '<span class="s">' + esc(c.subject || "") + '</span>' +
      '<span class="a">' + esc(c.author || "") + '</span>' +
      '<span class="m">' + esc((c.date || "").slice(0,10)) + '</span>';
    out.appendChild(el);
  });
}

function renderBranch(out, d) {
  if (!d.ok) return err(out, d);
  out.innerHTML = "";
  (d.branches || []).forEach(function (b) {
    var el = document.createElement("div"); el.className = "brow" + (b.current ? " cur" : "");
    el.innerHTML = '<span class="n">' + (b.current ? "● " : "") + esc(b.name) + '</span>' +
      (b.upstream ? '<span class="up">→ ' + esc(b.upstream) + '</span>' : "") +
      (b.commit ? '<span class="c">' + esc(b.commit) + '</span>' : "");
    out.appendChild(el);
  });
}

function renderRecent(out, d) {
  if (!d.ok) return err(out, d);
  if (!(d.by_date || []).length) { out.innerHTML = '<div class="empty">No recent commits.</div>'; return; }
  out.innerHTML = "";
  d.by_date.forEach(function (g) {
    var day = document.createElement("div"); day.className = "day";
    var h = '<div class="d">' + esc(g.date) + ' · ' + (g.commits || []).length + '</div>';
    (g.commits || []).forEach(function (c) {
      h += '<div class="commit"><span class="h">' + esc(c.hash) + '</span>' +
           '<span class="s">' + esc(c.message) + '</span>' +
           '<span class="m">' + esc(c.time) + '</span></div>';
    });
    day.innerHTML = h; out.appendChild(day);
  });
}

function renderDiff(out, d) {
  if (!d.ok) return err(out, d);
  var pre = document.createElement("pre"); pre.className = "raw";
  pre.textContent = d.diff || "(no changes)";
  out.replaceChildren(pre);
}

function renderShow(out, d) {
  if (!d.ok) return err(out, d);
  var pre = document.createElement("pre"); pre.className = "raw";
  pre.textContent = d.content || "(no such commit)";
  out.replaceChildren(pre);
}

function err(out, d) {
  out.innerHTML = '<div class="empty">' + esc(d._error || d.error || "error") + '</div>';
}


;
// --- Push panel: manage remotes + push a branch (fast-forward only) ---------
function renderPush(out, d) {
  // d is the result of a `remote list` call used to seed the panel.
  var remotes = (d && d.ok && d.remotes) ? d.remotes : [];
  var rowsHtml = remotes.length
    ? remotes.map(function (r) {
        return '<div class="frow"><span class="code">' + esc(r.name) +
               '</span><span class="p">' + esc(r.url) + '</span></div>';
      }).join('')
    : '<div class="empty">No remotes configured. Use a stored credential (below) or add a remote.</div>';

  out.innerHTML =
    '<div class="push-sec"><div class="push-h">Push via stored credential (recommended)</div>' +
      '<div class="push-form">' +
        '<select id="pcred"><option value="">— credential —</option></select>' +
        '<input id="pproject" placeholder="project path (e.g. group/pylon-server.git)">' +
      '</div>' +
      '<div class="push-form">' +
        '<input id="pcbranch" placeholder="branch (blank = current)">' +
        '<label class="push-ck"><input type="checkbox" id="pcupstream" checked> set upstream (-u)</label>' +
        '<button id="pcgo" class="danger">Push via credential…</button>' +
      '</div>' +
      '<div class="push-note">Resolves the token in-process via platform/credential — the git app never holds the secret. Fast-forward only.</div>' +
      '<div id="pcmsg"></div>' +
    '</div>' +
    '<div class="push-sec"><div class="push-h">Remotes</div>' +
      '<div id="remotes">' + rowsHtml + '</div></div>' +
    '<div class="push-sec"><div class="push-h">Add / update remote (plain push)</div>' +
      '<div class="push-form">' +
        '<input id="rname" placeholder="name (e.g. gitlab)" value="gitlab">' +
        '<input id="rurl" placeholder="remote URL">' +
        '<button id="radd">Add remote</button>' +
      '</div></div>' +
    '<div class="push-sec"><div class="push-h">Push to remote</div>' +
      '<div class="push-form">' +
        '<input id="premote" placeholder="remote" value="' + (remotes[0] ? esc(remotes[0].name) : "gitlab") + '">' +
        '<input id="pbranch" placeholder="branch (blank = current)">' +
        '<label class="push-ck"><input type="checkbox" id="pupstream" checked> set upstream (-u, first push)</label>' +
        '<button id="pgo" class="danger">Push…</button>' +
      '</div>' +
      '<div class="push-note">Fast-forward push only — no force / mirror / delete.</div>' +
      '<div id="pmsg"></div>' +
    '</div>';
}

async function wirePush(app, root) {
  var out = root.querySelector("#out");
  function msg(id, html, cls) {
    var m = root.querySelector(id);
    if (m) m.innerHTML = '<div class="' + (cls || "empty") + '">' + html + '</div>';
  }

  // Populate the credential dropdown with gitlab/private-token creds.
  try {
    var cr = await (await fetch("/v1/apps/platform/credential/list", {
      method:"POST", headers:{"Content-Type":"application/json"}, body:"{}" })).json();
    var sel = root.querySelector("#pcred");
    if (sel && cr && cr.ok) {
      (cr.credentials || []).forEach(function (c) {
        // offer gitlab/private-token credentials (push targets)
        if (c.product === "gitlab" || c.type === "private-token") {
          var o = document.createElement("option");
          o.value = c.name; o.textContent = c.name + "  (" + (c.url || "") + ")";
          sel.appendChild(o);
        }
      });
      // default-select a gitlab-rnd-ish entry if present
      var pref = (cr.credentials || []).filter(function (c) { return /rnd/i.test(c.name) && c.product === "gitlab"; })[0];
      if (pref) sel.value = pref.name;
    }
  } catch (e) { /* credential app may be absent; plain push still works */ }

  // Credential-backed push
  var pcgo = root.querySelector("#pcgo");
  if (pcgo) pcgo.addEventListener("click", async function () {
    var credential = root.querySelector("#pcred").value;
    var project = root.querySelector("#pproject").value.trim();
    var branch = root.querySelector("#pcbranch").value.trim();
    var setUp = root.querySelector("#pcupstream").checked;
    if (!credential) { msg("#pcmsg", "pick a credential", "empty"); return; }
    if (!project) { msg("#pcmsg", "project path required (e.g. group/pylon-server.git)", "empty"); return; }
    var okc = await confirmDialog("Push via credential",
      "<div>Push to <b>" + esc(credential) + "</b> : <code>" + esc(project) + "</code>" +
      (branch ? " [" + esc(branch) + "]" : " (current branch)") + "?</div>" +
      "<div style=\"margin-top:6px;color:var(--text-muted);font-size:12px\">Publishes your local commits using the stored credential. Fast-forward only (no force).</div>");
    if (!okc) return;
    pcgo.disabled = true; msg("#pcmsg", "Pushing…", "empty");
    try {
      var body = Object.assign(base(), { credential: credential, project: project, set_upstream: setUp ? "true" : "" });
      if (branch) body.branch = branch;
      var r = await api("push", body);
      var m = await pushResultMessage(r, branch);
      msg("#pcmsg", m.html, m.cls);
    } catch (e) { msg("#pcmsg", "Push failed: " + esc(e), "empty"); }
    finally { pcgo.disabled = false; }
  });

  var addBtn = root.querySelector("#radd");
  if (addBtn) addBtn.addEventListener("click", async function () {
    var name = root.querySelector("#rname").value.trim();
    var url = root.querySelector("#rurl").value.trim();
    if (!name || !url) { msg("#pmsg", "name and url required", "empty"); return; }
    addBtn.disabled = true;
    try {
      var r = await api("remote", Object.assign(base(), { action: "add", name: name, url: url }));
      if (!r.ok) {
        var r2 = await api("remote", Object.assign(base(), { action: "set-url", name: name, url: url }));
        if (!r2.ok) { msg("#pmsg", esc(r2._error || r._error || "add failed"), "empty"); return; }
      }
      refresh(app, root);
    } finally { addBtn.disabled = false; }
  });

  var pgo = root.querySelector("#pgo");
  if (pgo) pgo.addEventListener("click", async function () {
    var remote = root.querySelector("#premote").value.trim() || "origin";
    var branch = root.querySelector("#pbranch").value.trim();
    var setUp = root.querySelector("#pupstream").checked;
    var tgt = remote + (branch ? "/" + branch : " (current branch)");
    var okp = await confirmDialog("Push to remote",
      "<div>Push to <b>" + esc(tgt) + "</b>?</div>" +
      "<div style=\"margin-top:6px;color:var(--text-muted);font-size:12px\">Publishes your local commits to the remote. Fast-forward only (no force).</div>");
    if (!okp) return;
    pgo.disabled = true; msg("#pmsg", "Pushing…", "empty");
    try {
      var body = Object.assign(base(), { remote: remote, set_upstream: setUp ? "true" : "" });
      if (branch) body.branch = branch;
      var r = await api("push", body);
      var m = await pushResultMessage(r, branch);
      msg("#pmsg", m.html, m.cls);
    } catch (e) { msg("#pmsg", "Push failed: " + esc(e), "empty"); }
    finally { pgo.disabled = false; }
  });
}


;
// Git — AppUI page. Served at /apps/file/git/. Read-only views over the
// file/git page. Primary view: Commit & Push — see working-tree status, type a
// message, stage+commit, and push via the stored gitlab-rnd credential in one
// step. Also: read-only views (log / branch / recent / diff) and a remote-based
// push panel. Mutating ops are safety=confirm; the page confirms before pushing.
var APP = "file/git";
var STATE = { path: "", host: "", view: "commit", rev: "" };

// Deep link: ?repo=<path or vfs://ssh://host/path>&host=<ssh host>&rev=<commit>&view=<view> opens that repo (a rev
// shows that commit's details) - e.g. code_flow's "Built from" link for the symbol index commit.
function fromUrl() {
  var q = new URLSearchParams(location.search), repo = (q.get("repo") || "").trim(), host = (q.get("host") || "").trim();
  var m = /^vfs:\/\/ssh:\/\/([^\/]+)(\/.*)$/.exec(repo);
  if (m) { host = host || m[1]; repo = m[2]; }
  var rev = (q.get("rev") || "").trim();
  if (rev && !/^[A-Za-z0-9._\/~^-]{1,200}$/.test(rev)) rev = "";      // a ref, nothing else
  return { repo: repo, host: host, rev: rev, view: (q.get("view") || (rev ? "show" : "")).trim() };
}

function esc(s){ return String(s==null?"":s).replace(/[&<>"]/g, function(c){
  return {"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;"}[c]; }); }

window.addEventListener("error", function (e) {
  try { fetch("/v1/log", { method:"POST", headers:{"Content-Type":"application/json"},
    body: JSON.stringify({ level:"error", source:"git.page", message:String(e.message||e) }) }); } catch(_){}
});

async function api(op, body) {
  var response = await window.AppUIApi.requestResponse("/v1/apps/" + APP + "/" + op, body || {}, {
    method: "POST", timeout: null, decode: function (result) { return result.json(); }
  });
  return response.data;
}

function base() { var b = { path: STATE.path || "." }; if (STATE.host) b.host = STATE.host; return b; }

async function refresh(app, root) {
  STATE.path = root.querySelector("#repo").value.trim();
  STATE.host = root.querySelector("#host").value.trim();
  var out = root.querySelector("#out");
  out.innerHTML = '<div class="empty">Loading…</div>';
  app.setStatus(STATE.view + " · " + (STATE.path || "."));
  try {
    if (STATE.view === "commit") {
      renderCommit(out, await api("status", base()));
      wireCommit(app, root);
      return;
    }
    if (STATE.view === "status")  return renderStatus(out, await api("status", base()));
    if (STATE.view === "log")     return renderLog(out, await api("log", Object.assign(base(), {n:40})));
    if (STATE.view === "branch")  return renderBranch(out, await api("branch", Object.assign(base(), {all:"true"})));
    if (STATE.view === "recent")  return renderRecent(out, await api("recent", Object.assign(base(), {days:14})));
    if (STATE.view === "diff")    return renderDiff(out, await api("diff", base()));
    if (STATE.view === "show")    return renderShow(out, await api("show", Object.assign(base(), {ref: STATE.rev || "HEAD", stat: "true"})));
    if (STATE.view === "push") {
      renderPush(out, await api("remote", Object.assign(base(), {action:"list"})));
      wirePush(app, root);
      return;
    }
  } catch (e) { err(out, { _error: String(e) }); }
  finally { app.setStatus("Ready"); }
}

function mountContent(el) {
  el.classList.add("git-content");
  el.innerHTML =
    '<div class="git-bar">' +
      '<input id="repo" placeholder="repository path (e.g. C:\\path\\to\\repo)" value="C:\\ai-pylon\\pylon-server">' +
      '<input id="host" class="small" placeholder="host (ssh)">' +
      '<button id="go">Open</button>' +
    '</div>' +
    '<div class="git-tabs" id="tabs">' +
      ['commit','status','log','branch','recent','diff','show','push'].map(function (v) {
        var label = v === "commit" ? "commit & push" : v === "show" ? "commit details" : v;
        return '<button data-v="' + v + '"' + (v === STATE.view ? ' class="active"' : '') + '>' + label + '</button>';
      }).join('') +
    '</div>' +
    '<div class="git-out" id="out"><div class="empty">Enter a repository path and choose a view.</div></div>';
  return el;
}

window.AppUIReady.then(function () {
  var root = null;
  var app = AppUI.createApp({
    id: "system-git",
    title: "Git",
    content: { render: function (el) { root = mountContent(el); } },
    statusbar: {},
  });
  function wire() {
    if (!root) { setTimeout(wire, 20); return; }
    var link = fromUrl();
    if (link.repo) root.querySelector("#repo").value = link.repo;
    if (link.host) root.querySelector("#host").value = link.host;
    STATE.rev = link.rev;
    if (["commit","status","log","branch","recent","diff","show","push"].indexOf(link.view) !== -1) {
      STATE.view = link.view;
      root.querySelectorAll("#tabs button").forEach(function (x) { x.classList.toggle("active", x.getAttribute("data-v") === STATE.view); });
    }
    root.querySelector("#go").addEventListener("click", function () { refresh(app, root); });
    root.querySelector("#repo").addEventListener("keydown", function (e) { if (e.key === "Enter") refresh(app, root); });
    root.querySelector("#tabs").addEventListener("click", function (e) {
      var b = e.target.closest("button[data-v]"); if (!b) return;
      STATE.view = b.getAttribute("data-v");
      root.querySelectorAll("#tabs button").forEach(function (x) { x.classList.toggle("active", x === b); });
      if (STATE.path) refresh(app, root);
    });
    app.setStatus("Structured git over file/git (local or remote via SSH host).");
    // Auto-load the default view against the prefilled repo path so the user
    // lands directly on Commit & Push without an extra "Open" click.
    if (root.querySelector("#repo").value.trim()) { refresh(app, root); }
    mountAssistant(app, root);
  }
  wire();
}).catch(function (e) {
  document.getElementById("app-content-body").innerHTML =
    '<div style="padding:18px">AppUI failed to load: ' + esc(e) + '</div>';
});

// The AI assistant is declared in the MANIFEST (chat_profile "file/git.assistant"
// + sidebars_shown) — the static half (git-grounding system prompt + read-only
// tool scope + backend) lives there. Here we register only the LIVE hooks (the
// current repo path/host/view as context; a git.view action that switches the
// page view) and mount what the manifest declares.
function mountAssistant(app, root) {
  if (window.AppUIHostHooks && window.AppUIHostHooks.register) {
    window.AppUIHostHooks.register("git.assistant", {
      context: function () {
        var parts = ["Current repo path: " + (STATE.path || "(none set)")];
        if (STATE.host) parts.push("Remote host: " + STATE.host);
        parts.push("Active view: " + STATE.view);
        return parts.join("\n");
      },
      onAction: function (type, payload) {
        if (type === "git.view" && root) {
          var v = payload && payload.view;
          var valid = ["commit", "status", "log", "branch", "recent", "diff", "show", "push"];
          if (v && valid.indexOf(v) !== -1) {
            STATE.view = v;
            root.querySelectorAll("#tabs button").forEach(function (x) {
              x.classList.toggle("active", x.getAttribute("data-v") === v);
            });
            if (STATE.path) refresh(app, root);
          }
        }
      },
    });
  }
  if (window.AppUIAssets && window.AppUIAssets.load) {
    // panel-app.js (mountDeclaredSidebars) ships in 'feedback'; aiSidebar is the
    // chat surface. Load both, then mount what the manifest declares.
    window.AppUIAssets.load("feedback", "aiSidebar")
      .then(function () {
        if (window.AppUIPanelApp && window.AppUIPanelApp.mountDeclaredSidebars) {
          return window.AppUIPanelApp.mountDeclaredSidebars({ appId: APP });
        }
      })
      .catch(function () {});
  }
}
