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

