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
