  function netrcDialog() { credentialsDialog("netrc"); }

  // Remote ~/.netrc section renderer (body-scoped; the former netrcDialog body).
  function _renderNetrcSection(body) {
    var connected = _workspaceReady();
    if (!connected) {
      body.innerHTML = '<p class="ai-dialog-hint" style="font-size:12px">Connect (sign in) first — these credentials live on your remote <code>~/.netrc</code>, never the pod.</p>';
      return;
    }
    function renderList(body) {
      var listEl = body.querySelector("#nr-list");
      if (listEl) listEl.innerHTML = '<div class="ws-hint" style="padding:6px">Loading…</div>';
      jget("/v1/ws/netrc").then(function (r) {
        var entries = (r.j && r.j.entries) || [];
        if (!listEl) return;
        if (!entries.length) {
          listEl.innerHTML = '<div class="ws-hint" style="padding:6px;font-size:11px">No saved credentials.' +
            ((r.j && r.j.degraded) ? ' (remote slow/unreachable)' : '') + '</div>';
          return;
        }
        listEl.innerHTML = entries.map(function (e) {
          return '<div style="display:flex;gap:8px;align-items:center;padding:6px 4px;border-bottom:1px solid var(--border,#3f4147)">' +
            '<div style="flex:1;min-width:0"><div style="font-size:12px;word-break:break-all">' + esc(e.machine) + '</div>' +
            '<div style="font-size:11px;color:var(--text-muted,#aaa)">login: ' + esc(e.login || "(none)") + ' · password hidden</div></div>' +
            '<button class="ai-btn nr-del" data-m="' + esc(e.machine) + '" style="font-size:11px">Remove</button></div>';
        }).join("");
        listEl.querySelectorAll(".nr-del").forEach(function (btn) {
          btn.onclick = function () {
            var m = btn.getAttribute("data-m");
            jpost("/v1/ws/netrc/remove", { machine: m }).then(function (rr) {
              if (rr.ok && rr.j && rr.j.ok) { status("removed " + m); renderList(body); }
              else if (window.AppUI && AppUI.toast) AppUI.toast("Remove failed: " + ((rr.j && rr.j.error) || rr.status), "error");
            });
          };
        });
      }).catch(function () { if (listEl) listEl.innerHTML = '<div class="ws-hint" style="padding:6px">Could not load.</div>'; });
    }
    body.innerHTML =
      '<p class="ai-dialog-hint" style="font-size:11px;margin-bottom:8px">Stored in <code>~/.netrc</code> on your remote (chmod 600). Used by docstore/wiki/curl. Prefer SCOPED tokens / bot passwords over your primary password. The password is never shown back.</p>' +
      '<label style="display:flex;gap:8px;align-items:center;font-size:12px;margin-bottom:10px;padding:6px 8px;border:1px solid var(--border,#3f4147);border-radius:6px">' +
        '<input type="checkbox" id="nr-cred-confirm"' + (_credAlwaysConfirm() ? " checked" : "") + '>' +
        '<span>Always confirm document store credential before fetching <span class="ws-hint" style="font-size:11px">(off = silently reuse your signed-in id/pw)</span></span>' +
      '</label>' +
      '<label style="display:flex;gap:8px;align-items:center;font-size:12px;margin-bottom:10px;padding:6px 8px;border:1px solid var(--border,#3f4147);border-radius:6px">' +
        '<span style="flex:1">On sign-in, save my id/pw to <code>~/.netrc</code> for docstore/wiki <span class="ws-hint" style="font-size:11px">(durable across pod restarts)</span></span>' +
        '<select id="nr-identity-pref" class="ai-input" style="width:auto;font-size:11px;padding:2px 4px">' +
          '<option value="ask">Ask</option><option value="1">Always</option><option value="0">Never</option>' +
        '</select>' +
      '</label>' +
      '<div style="display:flex;gap:8px;align-items:center;margin-bottom:10px">' +
        '<button id="nr-sync-local" class="ai-btn" style="font-size:12px">⚡ Sync from local Edge</button>' +
        '<span id="nr-sync-stat" class="ws-hint" style="font-size:11px">Copy your local machine\'s ~/.netrc to the remote (via the cookie daemon).</span>' +
      '</div>' +
      '<div id="nr-list" style="max-height:28vh;overflow:auto;margin-bottom:10px"></div>' +
      '<div class="ai-dialog-label" style="margin-bottom:4px">Add / update</div>' +
      '<label class="ai-dialog-field"><span class="ai-dialog-label">Machine (host)</span><input type="text" id="nr-m" class="ai-input" placeholder="wiki.example.com"></label>' +
      '<label class="ai-dialog-field"><span class="ai-dialog-label">Login</span><input type="text" id="nr-l" class="ai-input" placeholder="User@botname" autocomplete="off"></label>' +
      '<label class="ai-dialog-field"><span class="ai-dialog-label">Password / token</span><input type="password" id="nr-p" class="ai-input" autocomplete="off"></label>' +
      '<div style="display:flex;gap:8px;align-items:center;margin-top:8px">' +
        '<button type="button" id="nr-save" class="ai-btn ai-btn-primary" style="font-size:12px">Save entry</button>' +
        '<span id="nr-save-stat" class="ws-hint" style="font-size:11px"></span>' +
      '</div>';
    renderList(body);
    var _cb = body.querySelector("#nr-cred-confirm");
    if (_cb) _cb.onchange = function () {
      _setCredAlwaysConfirm(_cb.checked);
      if (window.AppUI && AppUI.toast) AppUI.toast(_cb.checked
        ? "Document store will ask you to confirm the credential each time."
        : "Document store will silently reuse your signed-in id/pw.", "info");
    };
    var _ip = body.querySelector("#nr-identity-pref");
    if (_ip) { _ip.value = _netrcIdentityPref(); _ip.onchange = function () { _setNetrcIdentityPref(_ip.value); }; }
    var _sync = body.querySelector("#nr-sync-local");
    var _sstat = body.querySelector("#nr-sync-stat");
    if (_sync) _sync.onclick = function () {
      var EDGE_DAEMON = (window.EDGE_COOKIE_DAEMON || "http://127.0.0.1:8771");
      _sync.disabled = true; _sstat.style.color = "var(--accent,#7aa2f7)"; _sstat.textContent = "reading local ~/.netrc…";
      fetch(EDGE_DAEMON + "/netrc", { method: "GET" }).then(function (r) { return r.json(); })
        .then(function (n) {
          if (!(n && n.ok && n.entries && Object.keys(n.entries).length)) {
            throw new Error((n && n.error) || "no local ~/.netrc found (or daemon not running)");
          }
          _sstat.textContent = "syncing " + Object.keys(n.entries).length + " entr(ies) to remote…";
          return jpost("/v1/ws/netrc-sync", { entries: n.entries });
        })
        .then(function (r) {
          _sync.disabled = false;
          var j = r.j || {};
          if (j.ok || (j.synced && j.synced.length)) {
            _sstat.style.color = "var(--color-success,#43b581)";
            _sstat.textContent = "✓ synced " + ((j.synced || []).length) + (j.failed && j.failed.length ? (", " + j.failed.length + " failed") : "");
            renderList(body);
          } else {
            _sstat.style.color = "var(--color-danger,#ed4245)";
            _sstat.textContent = (j.error || "sync failed").slice(0, 80);
          }
        })
        .catch(function (e) { _sync.disabled = false; _sstat.style.color = "var(--color-danger,#ed4245)"; _sstat.textContent = (e.message || "sync failed").slice(0, 80); });
    };
    var _nrSave = body.querySelector("#nr-save");
    var _nrSaveStat = body.querySelector("#nr-save-stat");
    if (_nrSave) _nrSave.onclick = function () {
      var m = (body.querySelector("#nr-m") || {}).value || "";
      var l = (body.querySelector("#nr-l") || {}).value || "";
      var p = (body.querySelector("#nr-p") || {}).value || "";
      if (!m.trim() || !l.trim() || !p) { _nrSaveStat.style.color = "var(--color-danger,#ed4245)"; _nrSaveStat.textContent = "fill machine, login and password"; return; }
      _nrSaveStat.style.color = ""; _nrSaveStat.textContent = "saving…";
      jpost("/v1/ws/netrc", { machine: m.trim(), login: l.trim(), password: p }).then(function (r) {
        if (r.ok && r.j && r.j.ok) {
          _nrSaveStat.style.color = "var(--color-success,#43b581)"; _nrSaveStat.textContent = "saved " + m.trim();
          if (window.AppUI && AppUI.toast) AppUI.toast("Saved credential for " + m.trim(), "info");
          ["nr-m", "nr-l", "nr-p"].forEach(function (id) { var el = body.querySelector("#" + id); if (el) el.value = ""; });
          renderList(body);
        } else { _nrSaveStat.style.color = "var(--color-danger,#ed4245)"; _nrSaveStat.textContent = (r.j && r.j.error) || ("save failed (" + r.status + ")"); }
      }).catch(function (e) { _nrSaveStat.style.color = "var(--color-danger,#ed4245)"; _nrSaveStat.textContent = e.message || "save failed"; });
    };
  }
  // Save a MediaWiki BOT PASSWORD to the user's REMOTE ~/.netrc (chmod 600, on
  // the remote only — never the pod). ``wikiHost`` prefills the host; ``onSaved``
  // (optional) runs after a successful save (e.g. retry the import).
  function saveWikiCredDialog(wikiHost, onSaved) {
    if (!(window.AppUIDialog && (AppUIDialog.show || AppUIDialog.open))) { status("dialog unavailable"); return; }
    var connected = _workspaceReady();
    if (!connected) { if (window.AppUI && AppUI.toast) AppUI.toast("Connect (sign in) first — the wiki credential is stored on your remote, never the pod.", "warn"); return; }
    _dlgOpen({ title: "Save wiki credential", width: 460,
      render: function (body, dlg) {
        body.innerHTML =
          '<p class="ai-dialog-hint" style="font-size:11px;margin-bottom:8px">Stored securely in <code>~/.netrc</code> on your remote (chmod 600, never on the pod). Use a MediaWiki <b>bot password</b> (Special:BotPasswords), not your AD password.</p>' +
          '<label class="ai-dialog-field"><span class="ai-dialog-label">Wiki host</span><input type="text" id="wk-host" class="ai-input" placeholder="wiki.example.com" value="' + esc(wikiHost || "") + '"></label>' +
          '<label class="ai-dialog-field"><span class="ai-dialog-label">Bot user</span><input type="text" id="wk-user" class="ai-input" placeholder="User@botname" autocomplete="off"></label>' +
          '<label class="ai-dialog-field"><span class="ai-dialog-label">Bot password / token</span><input type="password" id="wk-tok" class="ai-input" autocomplete="off"></label>';
      },
      actions: [
        { label: "Cancel" },
        { label: "Save", primary: true, keepOpen: true, onClick: function (dlg) {
            var host = (document.getElementById("wk-host") || {}).value || "";
            var user = (document.getElementById("wk-user") || {}).value || "";
            var tok = (document.getElementById("wk-tok") || {}).value || "";
            if (!host.trim() || !user.trim() || !tok) { dlg.error("Fill host, bot user and token."); return false; }
            jpost("/v1/ws/save-wiki-cred", { wiki_host: host.trim(), bot_user: user.trim(), bot_token: tok })
              .then(function (r) {
                if (r.ok && r.j && r.j.ok) {
                  dlg.close();
                  if (window.AppUI && AppUI.toast) AppUI.toast("Wiki credential saved to your remote ~/.netrc.", "info");
                  status("wiki credential saved");
                  if (typeof onSaved === "function") { try { onSaved(); } catch (e) {} }
                } else {
                  dlg.error((r.j && r.j.error) || ("save failed (" + r.status + ")"));
                }
              }).catch(function (e) { dlg.error(e.message || "save failed"); });
            return false;
          } },
      ],
    });
  }
