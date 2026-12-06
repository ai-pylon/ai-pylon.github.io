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

