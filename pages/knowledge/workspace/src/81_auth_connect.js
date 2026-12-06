
  // ---------- auth (menu-driven dialog) ---------- //
  function loadProfiles() {
    // A LIST of non-secret (host,user,auth,workspace) profiles for the
    // multi-remote picker. Never holds a key/password.
    try { return JSON.parse(_ls.get("profiles") || "[]") || []; } catch (e) { return []; }
  }
  function profileKey(p) { return (p.user || "") + "@" + (p.host || ""); }
  function saveProfile(p) {
    if (!p.host || !p.user) return;
    var list = loadProfiles().filter(function (x) { return profileKey(x) !== profileKey(p); });
    list.unshift({ host: p.host, user: p.user, auth: p.auth || "password", workspace: p.workspace || "" });
    try { _ls.set("profiles", JSON.stringify(list.slice(0, 10))); } catch (e) {}
  }
  function removeProfile(key) {
    var list = loadProfiles().filter(function (x) { return profileKey(x) !== key; });
    try { _ls.set("profiles", JSON.stringify(list)); } catch (e) {}
  }
  function signInDialog(_preset) {
    // NON-SECRET profile (host/user/workspace) persisted; key/password are
    // session-only (server in-memory), never in localStorage. An optional
    // ``_preset`` ({host, workspace, user}) pre-fills the form — used by the
    // unified "Mount an SSH host / folder" dialog to connect to a chosen host
    // with a chosen workspace path (connect auto-detects/adopts a workspace).
    var prof = {}; try { prof = JSON.parse(_ls.get("profile") || "{}") || {}; } catch (e) {}
    if (_preset && typeof _preset === "object") {
      prof = Object.assign({}, prof);
      if (_preset.host) prof.host = _preset.host;
      if (_preset.workspace) prof.workspace = _preset.workspace;
      if (_preset.user) prof.user = _preset.user;
    }
    var profiles = loadProfiles();
    if (!(window.AppUIDialog && AppUIDialog.show)) { status("dialog unavailable"); return; }
    // Build a REAL <form> so the password field has a form ancestor (resolves
    // Chrome's "Password field is not contained in a form" warning). Give it a
    // hidden username field for accessibility/password managers.
    var form = document.createElement("form");
    form.autocomplete = "on";
    form.onsubmit = function (e) { e.preventDefault(); doConnect(false); };
    form.style.cssText = "display:flex;flex-direction:column;gap:8px";
    function field(label, html) {
      return '<label style="font-size:11px;color:var(--text-muted)">' + label +
        '<div style="margin-top:2px">' + html + '</div></label>';
    }
    // Inline input style — wins over stylesheets AND the autofill white bg.
    var IST = "width:100%;box-sizing:border-box;background:var(--bg-elevated,#2b2d31);" +
      "color:var(--text-primary,#e3e5e8);border:1px solid var(--border,#3f4147);" +
      "border-radius:4px;padding:6px 8px;font-size:12px";
    // Multi-remote picker: a dropdown of saved profiles that pre-fills the form.
    var pickerHtml = "";
    if (profiles.length) {
      pickerHtml = field("Saved remotes",
        '<div style="display:flex;gap:6px">' +
          '<select id="c-profiles" style="' + IST + '">' +
            '<option value="">— new / manual —</option>' +
            profiles.map(function (p) { return '<option value="' + esc(profileKey(p)) + '">' + esc(profileKey(p)) + '</option>'; }).join("") +
          '</select>' +
          '<button type="button" id="c-profdel" title="Forget selected" style="' + IST + ';width:auto;cursor:pointer">✕</button>' +
        '</div>');
    }
    form.innerHTML =
      pickerHtml +
      field("Remote server", '<input id="c-host" style="' + IST + '" value="' + esc(prof.host || state.host || "") + '" placeholder="host.example.com" autocomplete="url">') +
      field("User", '<input id="c-user" name="username" style="' + IST + '" value="' + esc(prof.user || "") + '" autocomplete="username">') +
      field("Auth", '<select id="c-auth" style="' + IST + '"><option value="password">Password / AD</option><option value="key">SSH private key</option></select>') +
      '<div id="c-pwwrap">' + field("Password", '<input id="c-password" type="password" style="' + IST + '" autocomplete="current-password">') + '</div>' +
      '<div id="c-keywrap" style="display:none">' +
        field("Private key file (path, e.g. ~/.ssh/id_rsa)", '<input id="c-keypath" style="' + IST + '" placeholder="~/.ssh/id_rsa" autocomplete="off">') +
        field("…or paste the private key (PEM)", '<textarea id="c-key" rows="4" style="' + IST + ';font-family:monospace;font-size:10px" placeholder="-----BEGIN OPENSSH PRIVATE KEY-----"></textarea>') +
        field("Key passphrase (optional)", '<input id="c-passphrase" type="password" style="' + IST + '" autocomplete="off">') +
        '<div class="ws-hint" style="font-size:10px;margin:-2px 0 4px">Leave both blank to use your DEFAULT key (~/.ssh/id_ed25519 · id_ecdsa · id_rsa · id_dsa) or the SSH agent. The key file is read on the server (~ expands there). Paste takes precedence if both are given.</div>' +
      '</div>' +
      field("Workspace path (optional)", '<input id="c-workspace" style="' + IST + '" value="' + esc(prof.workspace || "") + '" placeholder="/repo/you/remote-ws">') +
      '<div id="c-msg" class="ws-hint" style="min-height:1.2em"></div>' +
      '<button type="submit" style="display:none"></button>';
    var g = function (id) { return form.querySelector("#" + id); };
    g("c-auth").value = prof.auth || "password";
    function syncAuth() {
      var k = g("c-auth").value === "key";
      g("c-keywrap").style.display = k ? "" : "none";
      g("c-pwwrap").style.display = k ? "none" : "";
    }
    g("c-auth").addEventListener("change", syncAuth); syncAuth();
    // Wire the profile picker: selecting one pre-fills host/user/auth/workspace.
    if (profiles.length) {
      g("c-profiles").addEventListener("change", function () {
        var key = g("c-profiles").value;
        var p = profiles.filter(function (x) { return profileKey(x) === key; })[0];
        if (!p) return;
        g("c-host").value = p.host || ""; g("c-user").value = p.user || "";
        g("c-auth").value = p.auth || "password"; g("c-workspace").value = p.workspace || "";
        syncAuth();
      });
      g("c-profdel").addEventListener("click", function () {
        var sel = g("c-profiles"); var key = sel.value;
        if (!key) { g("c-msg").textContent = "select a saved remote to forget"; return; }
        removeProfile(key);
        for (var i = sel.options.length - 1; i >= 0; i--) {
          if (sel.options[i].value === key) sel.remove(i);
        }
        sel.value = "";
        g("c-msg").textContent = "forgot " + key;
      });
    }

    // SAVED SSH ACCOUNTS (#7): offer the user's saved ssh accounts in the same
    // picker (prefixed "acct:") so a connect can reuse a managed account's
    // host/user/auth without re-typing. Selecting one prefills the form exactly
    // like a localStorage profile; the pre-staged DPAPI secret then satisfies the
    // connect (a blank password/key falls through to it). Best-effort + lazy.
    try {
      _accounts.refresh(function (accs) {
        var sshAccs = (accs || []).filter(function (a) { return a.kind === "ssh"; });
        if (!sshAccs.length) return;
        var sel = g("c-profiles");
        if (!sel) return;   // no picker rendered (no localStorage profiles) — skip for now
        // Build an optgroup of accounts not already represented by a profile.
        var seen = {};
        for (var i = 0; i < sel.options.length; i++) seen[sel.options[i].value] = 1;
        var grp = document.createElement("optgroup"); grp.label = "Saved accounts";
        sshAccs.forEach(function (a) {
          var val = "acct:" + a.name;
          if (seen[val]) return;
          var o = document.createElement("option");
          o.value = val; o.textContent = a.name + " (" + (a.user || "") + "@" + (a.host || "") + ")";
          grp.appendChild(o);
        });
        if (grp.childNodes.length) {
          sel.appendChild(grp);
          sel.addEventListener("change", function () {
            if (sel.value.indexOf("acct:") !== 0) return;
            var a = sshAccs.filter(function (x) { return ("acct:" + x.name) === sel.value; })[0];
            if (!a) return;
            g("c-host").value = a.host || ""; g("c-user").value = a.user || "";
            g("c-auth").value = a.auth || "password"; g("c-workspace").value = a.workspace || "";
            syncAuth();
            var m = g("c-msg"); if (m) m.innerHTML = '👤 Account <b>' + esc(a.name) + '</b>' + (a.has_secret ? ' — leave Password/Key blank to reuse its saved secret.' : ' — no saved secret; enter one.');
          });
        }
      });
    } catch (e) { /* best-effort */ }

    // SHARED ACCOUNT prefill: if the user set a shared account (Config ▸
    // Credentials), use it to pre-fill the User field (when empty) and show a
    // hint that its stored password will be reused — so a password connect needs
    // no retyping (the backend falls back to the master password when the form's
    // password is blank; see /v1/connect). The password is NEVER returned by the
    // status endpoint, so we can't (and don't) prefill the password box.
    try {
      jget("/v1/ws/master/status").then(function (r) {
        var j = (r && r.j) || {};
        if (!(j.ok && j.has_master && j.user)) return;
        if (!(g("c-user").value || "").trim()) g("c-user").value = j.user;
        // Only meaningful for password auth; show the hint under the dialog msg.
        var msgEl = g("c-msg");
        if (msgEl && !msgEl.textContent) {
          msgEl.innerHTML = '🔑 Shared account <b>' + esc(j.user) + '</b> set' +
            (j.durable ? ' (saved)' : '') +
            ' — leave Password blank to reuse it (also serves docstore/AD per-site fetches).';
        }
      }).catch(function () { /* best-effort: dialog still works without it */ });
    } catch (e) { /* ignore */ }

    function doConnect(fetchWs) {
      state._pendingFetchWs = !!fetchWs;
      var host = (g("c-host").value || "").trim(), user = (g("c-user").value || "").trim(),
          auth = g("c-auth").value, pw = g("c-password").value, key = g("c-key").value,
          keyPath = (g("c-keypath") ? g("c-keypath").value : "").trim(),
          pf = g("c-passphrase").value, ws = (g("c-workspace").value || "").trim();
      var msg = g("c-msg");
      if (!host || !user) { msg.textContent = "enter server + user"; return; }
      try { _ls.set("profile", JSON.stringify({ host: host, user: user, auth: auth, workspace: ws })); } catch (e) {}
      state.host = host; if (ws) state.workspacePath = ws;
      msg.textContent = "connecting…";
      var body = { user: user, host: host };
      if (auth === "key") {
        // No explicit key/path → let the SERVER auto-detect the default key
        // (~/.ssh/id_ed25519|id_ecdsa|id_rsa|id_dsa) and, failing that, try the
        // SSH agent. So key-auth with an EMPTY form is valid: send neither key
        // nor key_path and the server resolves the default identity. (Previously
        // this hard-blocked with "paste a key or give a key file path", which
        // prevented the common "just my username + default id_rsa" connect.)
        if ((key || "").trim()) body.key = key;
        if (keyPath) body.key_path = keyPath;
        if (pf) body.passphrase = pf;
      }
      else { if (!pw) { msg.textContent = "enter password"; return; } body.password = pw; }
      // Connecting to the remote IS the auth (no LDAP). Prefer the STREAMED
      // flow so the user sees live phase progress (resolve → connect →
      // handshake → authenticate) instead of one blocking wait; fall back to
      // the single-shot POST when EventSource is unavailable.
      function _onConnected(rj) {
        if (_dlg && AppUIDialog.close) AppUIDialog.close(_dlg);
        state._connectedAt = Date.now();      // grace window for the status poll
        state._credLostPrompted = false;      // fresh connect → re-arm the prompt
        // KERBEROS hint: a VAS host where the key/agent connect couldn't get a
        // TGT unattended (no keytab) → auto-kinit needs the AD password. Nudge the
        // user to reconnect with Password auth so vastool kinit can run. Non-fatal
        // — the SSH session is up; only Kerberized resources (repo/NFS) may fail.
        if (rj && rj.kerberos && window.AppUI && AppUI.toast) {
          if (rj.kerberos === "need_password") {
            AppUI.toast("Connected, but Kerberos needs your password — reconnect with Password auth so a ticket (vastool kinit) can be obtained.", "warn");
          } else if (rj.kerberos === "bad_password") {
            AppUI.toast("Connected, but Kerberos kinit rejected the password — the SSH login worked but the AD password may be wrong for kinit.", "warn");
          }
        }
        // Adopt the backend-RESOLVED workspace (rj.workspace = /repo/$USER/...)
        // when the user didn't type one, THEN persist THAT into the profile — so
        // a later REFRESH restores the real path (not the empty form field →
        // which fell back to the wrong ~/remote-ws default = empty tree).
        if (!state.workspacePath && rj && rj.workspace) state.workspacePath = rj.workspace;
        saveProfile({ host: host, user: user, auth: auth, workspace: (ws || state.workspacePath || "") });
        // GATE the post-connect cascade on the cred ACTUALLY being present. The
        // connect 'done' can arrive before the RAM cred is readable by a separate
        // request (settle race), OR a stale auto-reconnect can reach 'done' with
        // NO real cred — either way, firing applyIdentity→refreshSources→tree→
        // preview immediately floods the console with 401/409. Confirm has_cred
        // first (short retry for the race); only THEN mark connected + build the
        // UI. If the cred is genuinely absent, surface a clean reconnect prompt.
        var _tries = 0;
        var _credUser = (rj && rj.user) || user;
        // IMPORTANT: pass ?user= so the backend's _identity resolves THIS signum
        // (the session cookie may not be set yet on this separate request right
        // after the SSE connect — without ?user it falls through to 'guest' and
        // has_cred is always false, which is why the gate was wrongly failing a
        // real connect). Mirrors initIdentity's vfs/status call.
        var _statusUrl = "/v1/vfs/status" + (_credUser && _credUser !== "guest"
          ? ("?user=" + encodeURIComponent(_credUser)) : "");
        (function _confirmCred() {
          jgetT(_statusUrl, 2500).then(function (vr) {
            var hasCred = vr && vr.j && vr.j.has_cred;
            if (hasCred) {
              applyIdentity({ user: _credUser, host: (rj && rj.host) || host,
                              displayName: _credUser, connected: true });
              refreshAdmin(_credUser);
              // NOTE: do NOT refresh/rebuild the tree on connect. The explorer's
              // refresh() can't scope to a single ROOT (its row key is a
              // synthetic __rootN, not the abs path), so it falls through to a
              // full setRoots rebuild that re-renders the WHOLE tree incl.
              // Guest/Common — exactly the churn the user objected to. The
              // Workspace root is expanded:true and lists on first build;
              // moved/added files show on an explicit Refresh or the next expand,
              // and Guest/Common (static when connected) are never touched.
              if (state.workspacePath) jpost("/v1/ws/set-workspace", { path: state.workspacePath });
              // TRACK THE LAST-USED WORKSPACE: the server persists the active
              // workspace (workspace_prefs.json) across sessions, so the registry's
              // `current` is the REAL last-used one — adopt it over the connect-time
              // DEFAULT (rj.workspace = /repo/$USER/remote-ws/workspace) so a refresh
              // lands back in e.g. RRP, and the chat context + sent workspace match.
              // A ?ws= URL param (shareable link) is the MOST explicit intent and
              // wins over the persisted current. Only when the user didn't type a
              // workspace in the connect form this time.
              if (!ws) {
                var _wsUrl = "";
                try { _wsUrl = new URLSearchParams(window.location.search).get("ws") || ""; } catch (e) { _wsUrl = ""; }
                var _applyWs = function (target) {
                  if (!target || target === state.workspacePath) return;
                  jpost("/v1/ws/workspace/set", { path: target }).then(function (sr) {
                    var cur2 = (sr && sr.j && sr.j.current) || target;
                    state.workspacePath = cur2;
                    try { if (state.selfFs) state.selfFs.workspace_dir = cur2; } catch (e) {}
                    try { saveProfile({ host: host, user: user, auth: auth, workspace: cur2 }); } catch (e) {}
                    try { state._wsRegistry = null; state._wsFeShape = null; state._wsfolderShape = null; } catch (e) {}
                    try { if (typeof _afterWorkspaceSwitch === "function") _afterWorkspaceSwitch(cur2); } catch (e) {}
                  }).catch(function () {});
                };
                if (_wsUrl) {
                  // URL explicitly names a workspace → resolve NAME/id/path to a
                  // path, then set it active. Fetch the registry first if a bare
                  // name can't resolve yet.
                  var _rw = (typeof _resolveWsParam === "function") ? _resolveWsParam(_wsUrl) : _wsUrl;
                  if (_rw) {
                    _applyWs(_rw);
                  } else {
                    jget("/v1/ws/workspace/registry").then(function (rr) {
                      try { state._wsRegistry = (rr && rr.j && rr.j.workspaces) || state._wsRegistry; } catch (e) {}
                      var _rw2 = (typeof _resolveWsParam === "function") ? _resolveWsParam(_wsUrl) : _wsUrl;
                      if (_rw2) _applyWs(_rw2);
                    }).catch(function () {});
                  }
                } else {
                  jget("/v1/ws/workspace/list").then(function (lr) {
                    var lj = (lr && lr.j) || {};
                    var cur = lj.current || "";
                    if (cur && cur !== state.workspacePath) {
                      state.workspacePath = cur;
                      try { if (state.selfFs) state.selfFs.workspace_dir = cur; } catch (e) {}
                      try { saveProfile({ host: host, user: user, auth: auth, workspace: cur }); } catch (e) {}
                      try { state._wsRegistry = null; state._wsFeShape = null; state._wsfolderShape = null; } catch (e) {}
                      try { if (typeof _afterWorkspaceSwitch === "function") _afterWorkspaceSwitch(cur); } catch (e) {}
                    }
                  }).catch(function () {});
                }
              }
              try { if (auth === "password" && pw) _maybeOfferNetrcIdentity(_credUser, pw); } catch (e) {}
              // "Connect & pick workspace": fetch the remote's saved workspaces
              // (from its ~/.pylon-ws metadata) and let the user choose one.
              if (state._pendingFetchWs) { state._pendingFetchWs = false; try { remoteWorkspacePicker(_credUser); } catch (e) {} }
              return;
            }
            if (++_tries <= 6 && !vr.timedOut) { setTimeout(_confirmCred, 400); return; }
            try { msg.textContent = "Sign-in didn't establish a session — please reconnect."; } catch (e) {}
            if (window.AppUI && AppUI.toast) AppUI.toast("Sign-in didn't establish a remote session — reconnect.", "warn");
          }).catch(function () {
            if (++_tries <= 6) { setTimeout(_confirmCred, 400); }
          });
        })();
      }
      function _onFail(cat, err) {
        var hint = cat === "auth" ? "Authentication failed — check your SSH key or password."
                 : cat === "unreachable" ? "Remote unreachable — is the host up and reachable from here?"
                 : cat === "need_cred" ? "No credential — provide a key or password."
                 : (err || "connect failed");
        msg.textContent = hint;
      }
      function _fallbackPost() {
        jpost("/v1/connect", body).then(function (r) {
          if (r.ok) _onConnected(r.j);
          else _onFail(r.j && r.j.category, (r.j && r.j.error) || ("connect failed (" + r.status + ")"));
        }).catch(function (e) { msg.textContent = "error: " + e.message; });
      }
      if (!window.EventSource) { _fallbackPost(); return; }
      // 1) stash the credential (not in the SSE URL), 2) stream the phases.
      jpost("/v1/connect-prepare", body).then(function (pr) {
        if (!pr.ok) { _onFail(pr.j && pr.j.category, (pr.j && pr.j.error) || "could not prepare connect"); return; }
        var es = new EventSource(api("/v1/connect-stream") +
          "?user=" + encodeURIComponent(user) + "&host=" + encodeURIComponent(host));
        es.addEventListener("phase", function (e) {
          try { var d = JSON.parse(e.data); msg.textContent = d.label || ("… " + d.phase); } catch (x) {}
        });
        es.addEventListener("done", function (e) {
          es.close(); var d = {}; try { d = JSON.parse(e.data); } catch (x) {}
          msg.textContent = "Connected."; _onConnected(d);
        });
        es.addEventListener("error", function (e) {
          // A server 'error' event carries JSON; a transport drop has none.
          var handled = false;
          try { var d = JSON.parse(e.data); _onFail(d.category, d.error); handled = true; } catch (x) {}
          es.close();
          if (!handled) { msg.textContent = "stream dropped — retrying…"; _fallbackPost(); }
        });
      }).catch(function () { _fallbackPost(); });
    }
    var _dlg = AppUIDialog.show({
      title: "Connect to remote", width: "460px", body: form,
      buttons: [
        { text: "Connect (default workspace)", action: function () { doConnect(false); return false; } },
        { text: "Connect & pick workspace", action: function () { doConnect(true); return false; } },
        { text: "Cancel" }
      ]
    });
  }
