// credentials-dialogs — lazy feature (WORKSPACE_APP_TODO #12 code-split).
// The unified Accounts & Credentials dialog (accounts / shared-master / per-site
// / remote ~/.netrc) + the wiki-credential saver. Previously eager in
// src/67_credentials*.js (611 lines) — now loaded ON FIRST OPEN via
// AppUILazyFeature so it never parses at page load. The thin entry stubs stay in
// src/67_credentials.js. Built from credentials-src/*.js (page_assets, minified).
//
// All closure helpers the bodies need are INJECTED here (the single-IIFE scope
// doesn't cross the module boundary): status/jget/jpost/state/esc/_ls/_dlgOpen/
// _workspaceReady, the cross-group _renderSiteSection (src/53_), the accounts
// refresh _refreshAccountConsumers (src/09_), and the netrc-pref getters/setters
// (src/39_). AppUIDialog/AppUITabbedDialog/AppUITabs/AppUI/fetch/document are
// true runtime globals (not injected).
export function createCredentialsDialogs(deps) {
  var status = deps.status, jget = deps.jget, jpost = deps.jpost, state = deps.state,
      esc = deps.esc, _ls = deps._ls, _dlgOpen = deps._dlgOpen,
      _workspaceReady = deps._workspaceReady, _renderSiteSection = deps._renderSiteSection,
      _refreshAccountConsumers = deps._refreshAccountConsumers,
      _credAlwaysConfirm = deps._credAlwaysConfirm,
      _setCredAlwaysConfirm = deps._setCredAlwaysConfirm,
      _netrcIdentityPref = deps._netrcIdentityPref,
      _setNetrcIdentityPref = deps._setNetrcIdentityPref;
  // ===== UNIFIED Credentials dialog ========================================
  // One dialog, three sections (replaces the former separate netrc / per-site /
  // wiki credential dialogs — those are now thin wrappers that open this on the
  // right section):
  //   • shared  — the SHARED MASTER account (one id/pw reused by SSH + kinit)
  //   • site    — per-site credentials (pod-local auth; docstore/wiki/GitLab)
  //   • netrc   — the remote ~/.netrc (chmod 600 on the remote)
  // ``section`` picks the initial tab ("shared"|"site"|"netrc"); ``presetName``
  // prefills the per-site Site selector (e.g. "docstore"/"lte-5g-wiki").
  function credentialsDialog(section, presetName) {
    if (!(window.AppUIDialog && (AppUIDialog.show || AppUIDialog.open))) { status("dialog unavailable"); return; }
    section = section || "shared";
    // Use the shared AppUITabbedDialog primitive (dialog + framework tabs, with
    // keyboard + ARIA + lazy per-tab render). Falls back to a hand-bound dialog
    // only if the pod vendors an older AppUI without the primitive.
    if (window.AppUITabbedDialog && AppUITabbedDialog.open) {
      AppUITabbedDialog.open({
        title: "Accounts & Credentials", width: "600px", active: section,
        tabs: [
          { id: "accounts", labelHtml: "👤 Accounts", render: function (pane) { _renderAccountsSection(pane); } },
          { id: "shared", labelHtml: "🔑 Shared account", render: function (pane) { _renderSharedSection(pane); } },
          { id: "site", labelHtml: "🌐 Per-site", render: function (pane) { _renderSiteSection(pane, presetName); } },
          { id: "netrc", labelHtml: "📄 Remote ~/.netrc", render: function (pane) { _renderNetrcSection(pane); } }
        ]
      });
      return;
    }
    _credentialsDialogFallback(section, presetName);
  }

  // Fallback for an older vendored AppUI with no AppUITabbedDialog: the previous
  // hand-bound tab dialog (ai-tab-strip + AppUITabs.bind). Kept minimal.
  function _credentialsDialogFallback(section, presetName) {
    var TABS = [
      { id: "accounts", label: "👤 Accounts" },
      { id: "shared", label: "🔑 Shared account" },
      { id: "site", label: "🌐 Per-site" },
      { id: "netrc", label: "📄 Remote ~/.netrc" }
    ];
    _dlgOpen({ title: "Credentials", width: 560,
      render: function (body) {
        body.innerHTML =
          '<div class="ai-tab-strip ws-cred-tabs" style="padding-left:0;padding-right:0;margin-bottom:10px">' +
            TABS.map(function (t) { return '<button class="ai-tab ws-ctab" data-tab="' + t.id + '">' + t.label + '</button>'; }).join("") +
          '</div>' +
          TABS.map(function (t) { return '<div class="ws-cpane" data-tab="' + t.id + '"' + (t.id === section ? "" : ' style="display:none"') + '></div>'; }).join("");
        var _rendered = {};
        function _fill(id) {
          var pane = body.querySelector('.ws-cpane[data-tab="' + id + '"]');
          if (!pane || _rendered[id]) return;
          _rendered[id] = true;
          if (id === "accounts") _renderAccountsSection(pane);
          else if (id === "shared") _renderSharedSection(pane);
          else if (id === "site") _renderSiteSection(pane, presetName);
          else _renderNetrcSection(pane);
        }
        var _tabStrip = body.querySelector(".ws-cred-tabs");
        var _panes = [].slice.call(body.querySelectorAll(".ws-cpane"));
        var _tabsApi = null;
        function _paintTabs(id) {
          body.querySelectorAll(".ws-ctab").forEach(function (b) {
            b.classList.toggle("is-active", b.getAttribute("data-tab") === id);
          });
          _panes.forEach(function (p) { p.style.display = (p.getAttribute("data-tab") === id) ? "" : "none"; });
        }
        function _activate(id) {
          _fill(id);
          if (_tabsApi && _tabsApi.switch) { _tabsApi.switch(id); }
          _paintTabs(id);
        }
        if (window.AppUITabs && AppUITabs.bind) {
          try {
            _tabsApi = AppUITabs.bind({ container: _tabStrip, panels: _panes,
              onSwitch: function (t) { var id = t && t.id; _fill(id); _paintTabs(id); } });
          } catch (e) { _tabsApi = null; }
        }
        body.querySelectorAll(".ws-ctab").forEach(function (b) {
          b.onclick = function () { _activate(b.getAttribute("data-tab")); };
        });
        _activate(section);
      },
      actions: [{ label: "Close" }]
    });
  }

  // --- section: ACCOUNTS (#7) ----------------------------------------------
  // ONE management surface over the three TYPED credential records (ssh / site /
  // gitlab) backed by /v1/ws/accounts. Separate typed records under one list:
  // each kind keeps its own secure store (ssh secret → DPAPI; site/gitlab →
  // _authcore); secrets are never shown back. List + add/edit + remove + test.
  function _renderAccountsSection(body) {
    var KINDS = [
      { id: "ssh", label: "🖥 SSH host" },
      { id: "site", label: "🌐 Per-site" },
      { id: "gitlab", label: "🦊 GitLab server" }
    ];
    body.innerHTML =
      '<p class="ai-dialog-hint" style="font-size:11px;margin-bottom:8px">Your saved <b>accounts</b> — reusable, typed credentials you manage once. An <b>SSH host</b> account also pre-stages its secret (encrypted, DPAPI) so it can <b>mount a 🔗 folder from that host</b> without reconnecting. Secrets are never shown back.</p>' +
      '<div id="acc-list" style="max-height:34vh;overflow:auto;margin-bottom:10px"></div>' +
      '<div style="border-top:1px solid var(--border,#3f4147);padding-top:10px">' +
        '<div style="font-size:12px;font-weight:600;margin-bottom:6px">Add / update account</div>' +
        // #7: ENDPOINT-FIRST entry. Type an endpoint (ssh://host, https://host)
        // and the kind + host/url fields are DERIVED from the scheme — one unified
        // entry instead of choosing Type first. The Type select stays as an
        // override + for the kind-specific extra fields.
        '<label class="ai-dialog-field"><span class="ai-dialog-label">Endpoint <span class="ws-hint" style="font-size:10px">(ssh://host · https://host — sets the type)</span></span>' +
          '<input id="acc-endpoint" class="ai-input" placeholder="ssh://devhost.example.com  or  https://gitlab.example.com"></label>' +
        '<label class="ai-dialog-field"><span class="ai-dialog-label">Type <span class="ws-hint" style="font-size:10px">(auto from endpoint; override if needed)</span></span>' +
          '<select id="acc-kind" class="ai-input">' +
            KINDS.map(function (k) { return '<option value="' + k.id + '">' + k.label + '</option>'; }).join("") +
          '</select></label>' +
        '<div id="acc-fields"></div>' +
        '<div style="display:flex;gap:8px;align-items:center;margin-top:8px">' +
          '<button type="button" id="acc-save" class="ai-btn ai-btn-primary" style="font-size:12px">Save</button>' +
          '<button type="button" id="acc-test" class="ai-btn" style="font-size:12px">Test connection</button>' +
          '<span id="acc-msg" class="ws-hint" style="font-size:11px"></span>' +
        '</div>' +
      '</div>';
    var listEl = body.querySelector("#acc-list");
    var kindEl = body.querySelector("#acc-kind");
    var fieldsEl = body.querySelector("#acc-fields");
    var msgEl = body.querySelector("#acc-msg");

    function _IST() {
      return "width:100%;box-sizing:border-box;background:var(--bg-elevated,#2b2d31);color:var(--text-primary,#e3e5e8);border:1px solid var(--border,#3f4147);border-radius:4px;padding:6px 8px;font-size:12px";
    }
    function _fld(label, html) {
      return '<label class="ai-dialog-field" style="margin-top:6px"><span class="ai-dialog-label">' + label + '</span>' + html + '</label>';
    }
    // Kind-specific ADD fields.
    function _renderFields() {
      var k = kindEl.value;
      if (k === "ssh") {
        fieldsEl.innerHTML =
          _fld("Name", '<input id="acc-name" class="ai-input" placeholder="devhost">') +
          _fld("Host", '<input id="acc-host" class="ai-input" placeholder="host.example.com">') +
          _fld("User", '<input id="acc-user" class="ai-input" placeholder="signum">') +
          _fld("Auth", '<select id="acc-auth" class="ai-input"><option value="password">Password / AD</option><option value="key">SSH private key</option><option value="agent">SSH agent / default key</option></select>') +
          '<div id="acc-pwwrap">' + _fld("Password", '<input id="acc-password" type="password" class="ai-input" autocomplete="new-password">') + '</div>' +
          '<div id="acc-keywrap" style="display:none">' +
            _fld("Private key (PEM)", '<textarea id="acc-key" rows="3" class="ai-input" style="font-family:monospace;font-size:10px" placeholder="-----BEGIN OPENSSH PRIVATE KEY-----"></textarea>') +
            _fld("Key passphrase (optional)", '<input id="acc-passphrase" type="password" class="ai-input" autocomplete="off">') +
          '</div>' +
          _fld("Workspace path (optional)", '<input id="acc-workspace" class="ai-input" placeholder="/repo/you/remote-ws">');
        var authEl = fieldsEl.querySelector("#acc-auth");
        var sync = function () {
          var key = authEl.value === "key";
          fieldsEl.querySelector("#acc-keywrap").style.display = key ? "" : "none";
          fieldsEl.querySelector("#acc-pwwrap").style.display = (authEl.value === "password") ? "" : "none";
        };
        authEl.onchange = sync; sync();
      } else if (k === "gitlab") {
        fieldsEl.innerHTML =
          _fld("Name", '<input id="acc-name" class="ai-input" placeholder="corp">') +
          _fld("Server URL", '<input id="acc-host" class="ai-input" placeholder="https://gitlab.example.com">') +
          _fld("Private token (optional)", '<input id="acc-token" type="password" class="ai-input" autocomplete="new-password" placeholder="glpat-… (else the auth proxy is used)">');
      } else {   // site
        fieldsEl.innerHTML =
          _fld("Name", '<input id="acc-name" class="ai-input" placeholder="docstore">') +
          _fld("Type", '<select id="acc-type" class="ai-input"><option value="basic">Basic (user + password)</option><option value="bearer">Bearer token</option><option value="private-token">Private-token</option></select>') +
          _fld("User", '<input id="acc-user" class="ai-input" autocomplete="username">') +
          '<div id="acc-pwwrap">' + _fld("Password", '<input id="acc-password" type="password" class="ai-input" autocomplete="new-password">') + '</div>' +
          '<div id="acc-tokwrap" style="display:none">' + _fld("Token", '<input id="acc-token" type="password" class="ai-input" autocomplete="new-password">') + '</div>' +
          _fld("Site URL (optional)", '<input id="acc-url" class="ai-input" placeholder="https://intranet.example.com">');
        var typeEl = fieldsEl.querySelector("#acc-type");
        var sync2 = function () {
          var basic = typeEl.value === "basic";
          fieldsEl.querySelector("#acc-pwwrap").style.display = basic ? "" : "none";
          fieldsEl.querySelector("#acc-tokwrap").style.display = basic ? "none" : "";
        };
        typeEl.onchange = sync2; sync2();
      }
    }
    kindEl.onchange = _renderFields; _renderFields();

    // #7: ENDPOINT-FIRST — derive the kind from the endpoint's SCHEME + fill the
    // kind's host/url field, so the user types ONE endpoint instead of picking a
    // Type first. ssh:// → SSH; https:// to a gitlab-ish host → GitLab; any other
    // https?:// → Per-site. Re-renders the kind fields then prefills them. The
    // Type select remains an explicit override.
    try {
      var endpointEl = body.querySelector("#acc-endpoint");
      if (endpointEl) {
        var _applyEndpoint = function () {
          var ep = (endpointEl.value || "").trim();
          if (!ep) return;
          var m = /^([a-z][a-z0-9+.-]*):\/\/([^/]+)/i.exec(ep);
          if (!m) return;
          var scheme = m[1].toLowerCase(), host = m[2];
          var kind;
          if (scheme === "ssh") kind = "ssh";
          else if (/^https?$/.test(scheme)) kind = /gitlab/i.test(host) ? "gitlab" : "site";
          else return;
          if (kindEl.value !== kind) { kindEl.value = kind; _renderFields(); }
          // Prefill the kind's host/url field from the endpoint.
          var set = function (id, v) { var e = fieldsEl.querySelector("#" + id); if (e && !e.value) e.value = v || ""; };
          if (kind === "ssh") set("acc-host", host);
          else if (kind === "gitlab") set("acc-host", scheme + "://" + host);
          else set("acc-url", scheme + "://" + host);
        };
        endpointEl.addEventListener("change", _applyEndpoint);
        endpointEl.addEventListener("blur", _applyEndpoint);
        // Enter/paste → derive immediately.
        endpointEl.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); _applyEndpoint(); } });
        endpointEl.addEventListener("paste", function () { setTimeout(_applyEndpoint, 0); });
      }
    } catch (e) {}

    // EDIT: load an existing account into the Add/update form (click a row). The
    // kind is set + fields re-rendered, then prefilled from the (masked) record;
    // the SECRET stays blank (never returned) — re-enter to change it, or leave
    // blank to keep the non-secret fields' meaning. Save upserts under the name.
    function _accFillForm(a) {
      if (!a || !kindEl) return;
      kindEl.value = a.kind || "site";
      _renderFields();   // rebuild the kind-specific fields BEFORE prefilling
      var set = function (id, v) { var e = fieldsEl.querySelector("#" + id); if (e) e.value = v || ""; };
      // #7: show the scheme-qualified endpoint too (the account's canonical id).
      try { var _ep = body.querySelector("#acc-endpoint"); if (_ep) _ep.value = a.endpoint || ""; } catch (e) {}
      set("acc-name", a.name);
      if (a.kind === "ssh") {
        set("acc-host", a.host || (a.endpoint || "").replace(/^ssh:\/\//, ""));
        set("acc-user", a.user);
        var au = fieldsEl.querySelector("#acc-auth"); if (au) { au.value = a.auth || "password"; if (au.onchange) au.onchange(); }
        set("acc-workspace", a.workspace);
      } else if (a.kind === "gitlab") {
        set("acc-host", a.host || a.endpoint);
      } else {
        var ty = fieldsEl.querySelector("#acc-type"); if (ty) { ty.value = a.type || "basic"; if (ty.onchange) ty.onchange(); }
        set("acc-user", a.user);
        set("acc-url", a.url || a.endpoint);
      }
      if (msgEl) { msgEl.style.color = "var(--text-muted,#9aa0a6)"; msgEl.textContent = "editing “" + a.name + "” — re-enter the secret to change it (never shown back)."; }
      try { var nm = fieldsEl.querySelector("#acc-name"); if (nm && nm.scrollIntoView) nm.scrollIntoView({ block: "nearest" }); } catch (e) {}
    }

    // Collect the ADD form into a record for /v1/ws/accounts/set.
    function _collect() {
      var k = kindEl.value, g = function (id) { var e = fieldsEl.querySelector("#" + id); return e ? (e.value || "").trim() : ""; };
      var rec = { kind: k, name: g("acc-name") };
      // #7: carry the scheme-qualified endpoint when present (the backend's
      // set_account accepts endpoint-only + derives kind/fields from it).
      try { var _ep = body.querySelector("#acc-endpoint"); if (_ep && _ep.value.trim()) rec.endpoint = _ep.value.trim(); } catch (e) {}
      if (k === "ssh") {
        rec.host = g("acc-host"); rec.user = g("acc-user");
        rec.auth = (fieldsEl.querySelector("#acc-auth") || {}).value || "password";
        rec.workspace = g("acc-workspace");
        if (rec.auth === "password") rec.password = (fieldsEl.querySelector("#acc-password") || {}).value || "";
        else if (rec.auth === "key") { rec.key = (fieldsEl.querySelector("#acc-key") || {}).value || ""; rec.passphrase = g("acc-passphrase"); }
      } else if (k === "gitlab") {
        rec.host = g("acc-host"); rec.token = (fieldsEl.querySelector("#acc-token") || {}).value || "";
      } else {
        rec.type = (fieldsEl.querySelector("#acc-type") || {}).value || "basic"; rec.user = g("acc-user"); rec.url = g("acc-url");
        if (rec.type === "basic") rec.password = (fieldsEl.querySelector("#acc-password") || {}).value || "";
        else rec.token = (fieldsEl.querySelector("#acc-token") || {}).value || "";
      }
      return rec;
    }

    function _load() {
      if (listEl) listEl.innerHTML = '<div class="ws-hint" style="padding:6px">Loading…</div>';
      jget("/v1/ws/accounts").then(function (r) {
        var accs = (r.j && r.j.accounts) || [];
        if (!listEl) return;
        if (!accs.length) { listEl.innerHTML = '<div class="ws-hint" style="padding:6px;font-size:11px">No saved accounts yet.</div>'; return; }
        var ICON = { ssh: "🖥", site: "🌐", gitlab: "🦊" };
        var _accs = accs;   // closure ref for the edit click (index → record)
        listEl.innerHTML = accs.map(function (a, _i) {
          // The canonical ENDPOINT (scheme://host) is shown for every account —
          // the unified model; the per-kind detail (user/auth/token) follows.
          var ep = a.endpoint ? ('<code style="font-size:10px">' + esc(a.endpoint) + "</code> · ") : "";
          var sub = a.kind === "ssh" ? (ep + esc(a.user || "") + " · " + esc(a.auth || "") + (a.has_secret ? " · 🔒 secret" : " · no secret"))
                  : a.kind === "gitlab" ? (ep + (a.has_token ? "🔒 token" : "proxy auth"))
                  : (ep + esc(a.type || "basic") + " · " + esc(a.user || "") + (a.has_token ? " · 🔒 secret" : ""));
          return '<div class="acc-row" data-acc-idx="' + _i + '" title="Click to edit this account" style="display:flex;gap:8px;align-items:center;padding:6px 4px;border-bottom:1px solid var(--border,#3f4147);cursor:pointer">' +
            '<div style="flex:1;min-width:0"><div style="font-size:12px;word-break:break-all">' + (ICON[a.kind] || "") + ' ' + esc(a.name) +
            ' <span class="ws-hint" style="font-size:10px">(' + esc(a.scheme || a.kind) + ')</span></div>' +
            '<div style="font-size:11px;color:var(--text-muted,#aaa);word-break:break-all">' + sub + '</div></div>' +
            '<button class="ai-btn acc-test1" data-k="' + esc(a.kind) + '" data-n="' + esc(a.name) + '" style="font-size:11px">Test</button>' +
            '<button class="ai-btn acc-edit" data-acc-idx="' + _i + '" style="font-size:11px">Edit</button>' +
            '<button class="ai-btn acc-del" data-k="' + esc(a.kind) + '" data-n="' + esc(a.name) + '" style="font-size:11px">Remove</button></div>';
        }).join("");
        // Click a row (or its Edit button) → load the account into the form.
        function _editIdx(ix) { try { _accFillForm(_accs[+ix]); } catch (e) {} }
        [].forEach.call(listEl.querySelectorAll(".acc-row"), function (rw) {
          rw.onclick = function (ev) {
            if (ev.target && ev.target.classList &&
                (ev.target.classList.contains("acc-del") || ev.target.classList.contains("acc-test1") || ev.target.classList.contains("acc-edit"))) return;
            _editIdx(rw.getAttribute("data-acc-idx"));
          };
        });
        [].forEach.call(listEl.querySelectorAll(".acc-edit"), function (btn) {
          btn.onclick = function (ev) { ev.stopPropagation(); _editIdx(btn.getAttribute("data-acc-idx")); };
        });
        [].forEach.call(listEl.querySelectorAll(".acc-del"), function (btn) {
          btn.onclick = function (ev) {
            ev.stopPropagation();
            jpost("/v1/ws/accounts/remove", { kind: btn.getAttribute("data-k"), name: btn.getAttribute("data-n") }).then(function (rr) {
              if (rr.ok || (rr.j && rr.j.ok)) { status("account removed"); _load(); if (typeof _refreshAccountConsumers === "function") _refreshAccountConsumers(); }
              else if (window.AppUI && AppUI.toast) AppUI.toast("Remove failed", "error");
            });
          };
        });
        [].forEach.call(listEl.querySelectorAll(".acc-test1"), function (btn) {
          btn.onclick = function (ev) {
            ev.stopPropagation();
            var old = btn.textContent; btn.textContent = "…"; btn.disabled = true;
            jpost("/v1/ws/accounts/test", { kind: btn.getAttribute("data-k"), name: btn.getAttribute("data-n") }).then(function (rr) {
              var j = rr.j || {};
              var ok = !!j.ok;
              if (window.AppUI && AppUI.toast) AppUI.toast((ok ? "✓ " : "✗ ") + (j.detail || j.error || (ok ? "ok" : "failed")), ok ? "info" : "error");
              status((ok ? "✓ " : "✗ ") + (j.detail || j.error || ""));
            }).catch(function () {}).then(function () { btn.textContent = old; btn.disabled = false; });
          };
        });
      }).catch(function () { if (listEl) listEl.innerHTML = '<div class="ws-hint" style="padding:6px">Could not load accounts.</div>'; });
    }
    _load();

    body.querySelector("#acc-save").onclick = function () {
      var rec = _collect();
      if (!rec.name) { msgEl.style.color = "var(--color-danger,#ed4245)"; msgEl.textContent = "a name is required"; return; }
      msgEl.style.color = ""; msgEl.textContent = "saving…";
      jpost("/v1/ws/accounts/set", rec).then(function (r) {
        var j = r.j || {};
        if (r.ok && j.ok) {
          msgEl.style.color = "var(--color-success,#43b581)";
          msgEl.textContent = "saved" + (j.durable ? " (encrypted)" : (j.secret_mode === null && rec.kind === "ssh" ? " (no secret yet)" : ""));
          _load();
          if (typeof _refreshAccountConsumers === "function") _refreshAccountConsumers();
        } else {
          msgEl.style.color = "var(--color-danger,#ed4245)"; msgEl.textContent = j.error || "save failed";
        }
      }).catch(function () { msgEl.style.color = "var(--color-danger,#ed4245)"; msgEl.textContent = "save failed"; });
    };
    body.querySelector("#acc-test").onclick = function () {
      var rec = _collect();
      if (!rec.name) { msgEl.style.color = "var(--color-danger,#ed4245)"; msgEl.textContent = "a name is required"; return; }
      msgEl.style.color = ""; msgEl.textContent = "testing…";
      jpost("/v1/ws/accounts/test", rec).then(function (r) {
        var j = r.j || {};
        msgEl.style.color = j.ok ? "var(--color-success,#43b581)" : "var(--color-danger,#ed4245)";
        msgEl.textContent = (j.ok ? "✓ " : "✗ ") + (j.detail || j.error || (j.ok ? "ok" : "failed"));
        _load();   // a test saves the record (so it may now appear)
        if (typeof _refreshAccountConsumers === "function") _refreshAccountConsumers();
      }).catch(function () { msgEl.style.color = "var(--color-danger,#ed4245)"; msgEl.textContent = "test failed"; });
    };
  }

  // --- section: SHARED MASTER account --------------------------------------
  // The single id/password reused across services (SSH connect + vastool kinit).
  // Stored DPAPI-sealed on this host (Windows-user-bound); never shown back.
  function _renderSharedSection(body) {
    body.innerHTML =
      '<p class="ai-dialog-hint" style="font-size:11px;margin-bottom:8px">One <b>shared account</b> (your signum + AD password) reused across services on this machine — the SSH <b>Connect</b>, the Kerberos <code>vastool kinit</code>, AND per-site AD-basic fetches (e.g. document store) all use it, so you set it once here. Stored encrypted (Windows DPAPI, bound to your Windows login); the password is <b>never shown back</b>.</p>' +
      '<div id="cd-shared-stat" class="ai-dialog-hint" style="font-size:11px;margin-bottom:8px">Loading…</div>' +
      '<div id="cd-shared-form">' +
        '<label class="ai-dialog-field"><span class="ai-dialog-label">Signum (user)</span><input id="cd-m-user" class="ai-input" placeholder="user1" autocomplete="username"></label>' +
        '<label class="ai-dialog-field"><span class="ai-dialog-label">AD password</span><input id="cd-m-pass" type="password" class="ai-input" autocomplete="new-password"></label>' +
        '<div style="display:flex;gap:8px;align-items:center;margin-top:8px">' +
          '<button type="submit" id="cd-m-save" class="ai-btn ai-btn-primary" style="font-size:12px">Save</button>' +
          '<button type="button" id="cd-m-clear" class="ai-btn" style="font-size:12px">Forget</button>' +
          '<span id="cd-m-stat" class="ws-hint" style="font-size:11px"></span>' +
        '</div>' +
      '</div>' +
      // Current connection: save/forget the LIVE SSH credential to the DPAPI
      // durable store (distinct from the shared account above — this is whatever
      // you actually connected with, incl. a key/agent). Folded in here so the
      // Config tab has ONE Credentials entry point.
      '<div style="border-top:1px solid var(--border,#3f4147);margin-top:12px;padding-top:10px">' +
        '<div style="font-size:12px;font-weight:600;margin-bottom:4px">Current connection</div>' +
        '<div id="cd-cur-stat" class="ai-dialog-hint" style="font-size:11px;margin-bottom:6px">Loading…</div>' +
        '<div style="display:flex;gap:8px;align-items:center">' +
          '<button type="button" id="cd-cur-save" class="ai-btn" style="font-size:12px">🔒 Save connection (DPAPI)</button>' +
          '<button type="button" id="cd-cur-forget" class="ai-btn" style="font-size:12px">Forget</button>' +
          '<span id="cd-cur-msg" class="ws-hint" style="font-size:11px"></span>' +
        '</div>' +
      '</div>';
    var statEl = body.querySelector("#cd-shared-stat");
    var userEl = body.querySelector("#cd-m-user");
    var passEl = body.querySelector("#cd-m-pass");
    var msgEl = body.querySelector("#cd-m-stat");
    function _load() {
      jget("/v1/ws/master/status").then(function (r) {
        var j = r.j || {};
        if (!statEl) return;
        if (j.has_master) {
          statEl.innerHTML = "✓ Shared account set for <b>" + esc(j.user || "") + "</b>" +
            (j.durable ? " · 🔒 stored encrypted (DPAPI)" : " · RAM only (no OS keystore here)") +
            ((typeof j.age_days === "number") ? (" · set " + (j.age_days < 1 ? "today" : (Math.round(j.age_days) + "d ago"))) : "") +
            ".";
          if (j.stale) {
            statEl.innerHTML += '<br><span style="color:var(--color-warning,#e0a500)">⚠ This password is over ' +
              esc(String(j.ttl_days)) + ' days old — re-enter it below to confirm it hasn\'t expired/locked.</span>';
          }
          if (userEl && !userEl.value) userEl.value = j.user || "";
        } else {
          statEl.innerHTML = "No shared account set." +
            (j.durable_available ? "" : ' <span style="color:var(--color-warning,#e0a500)">(DPAPI unavailable here — it will be RAM-only)</span>');
          // Prefill the signum from the connect profile, if any.
          try { var p = JSON.parse(_ls.get("profile") || "{}"); if (userEl && !userEl.value && p.user) userEl.value = p.user; } catch (e) {}
        }
      }).catch(function () { if (statEl) statEl.textContent = "Could not load status."; });
    }
    _load();
    body.querySelector("#cd-m-save").onclick = function () {
      var u = (userEl.value || "").trim(); var p = passEl.value || "";
      if (!u || !p) { msgEl.style.color = "var(--color-danger,#ed4245)"; msgEl.textContent = "signum + password required"; return; }
      msgEl.style.color = ""; msgEl.textContent = "saving…";
      jpost("/v1/ws/master/save", { user: u, password: p }).then(function (r) {
        if (r.ok && r.j && r.j.ok) {
          msgEl.style.color = "var(--color-success,#43b581)"; msgEl.textContent = "saved" + (r.j.durable ? " (encrypted)" : "");
          passEl.value = ""; _load();
          if (window.AppUI && AppUI.toast) AppUI.toast("Shared account saved — the SSH connect and kinit will reuse it.", "info");
        } else { msgEl.style.color = "var(--color-danger,#ed4245)"; msgEl.textContent = (r.j && r.j.error) || ("save failed (" + r.status + ")"); }
      }).catch(function (e) { msgEl.style.color = "var(--color-danger,#ed4245)"; msgEl.textContent = e.message || "save failed"; });
    };
    body.querySelector("#cd-m-clear").onclick = function () {
      jpost("/v1/ws/master/clear", {}).then(function (r) {
        if (r.ok || (r.j && r.j.ok)) { msgEl.style.color = ""; msgEl.textContent = "forgotten"; if (passEl) passEl.value = ""; _load(); }
      });
    };

    // --- Current connection (live SSH cred → DPAPI durable store) ----------
    var curStat = body.querySelector("#cd-cur-stat");
    var curMsg = body.querySelector("#cd-cur-msg");
    // Pass ?user= so the backend resolves THIS connected signum (the session
    // cookie may not be carried on these separate fetches, and in local self-FS
    // mode _identity otherwise falls through to the Windows user / guest — under
    // which get_cred finds no live SSH cred → the spurious "no live credential
    // to save"). Mirrors the connect-confirm + vfs/status calls.
    function _curUser() { return (state.user && state.user !== "guest") ? state.user : ""; }
    function _curQ() { var u = _curUser(); return u ? ("?user=" + encodeURIComponent(u)) : ""; }
    function _loadCur() {
      jget("/v1/ws/cred/status" + _curQ()).then(function (r) {
        var c = (r && r.j) || {};
        if (!curStat) return;
        if (!c.has_cred) {
          curStat.innerHTML = "Not connected" + (c.durable ? " · 🔒 a saved connection exists (reconnect to load)" : (c.durable_available ? "" : " · DPAPI unavailable here"));
        } else {
          curStat.innerHTML = "Connected as <b>" + esc(c.user || "?") + "</b> (" + esc(c.mode || "?") + ")" +
            (c.durable ? " · 🔒 saved (survives restart)" : (c.durable_available ? " · not saved" : " · DPAPI unavailable here"));
        }
      }).catch(function () { if (curStat) curStat.textContent = "Could not load connection status."; });
    }
    _loadCur();
    body.querySelector("#cd-cur-save").onclick = function () {
      if (!_curUser()) { curMsg.style.color = "var(--color-warning,#e0a500)"; curMsg.textContent = "connect to a remote first — nothing to save"; return; }
      curMsg.style.color = ""; curMsg.textContent = "saving…";
      jpost("/v1/ws/cred/save" + _curQ(), {}).then(function (r) {
        var j = r.j || {};
        if (j.ok) { curMsg.style.color = "var(--color-success,#43b581)"; curMsg.textContent = "🔒 saved (DPAPI)"; _loadCur(); }
        else { curMsg.style.color = "var(--color-danger,#ed4245)"; curMsg.textContent = j.error || "save failed (connect first)"; }
      }).catch(function (e) { curMsg.style.color = "var(--color-danger,#ed4245)"; curMsg.textContent = "save failed: " + (e && e.message); });
    };
    body.querySelector("#cd-cur-forget").onclick = function () {
      curMsg.style.color = ""; curMsg.textContent = "forgetting…";
      jpost("/v1/ws/cred/forget" + _curQ(), {}).then(function (r) {
        var j = r.j || {};
        if (j.ok) { curMsg.style.color = "var(--color-success,#43b581)"; curMsg.textContent = "forgotten"; _loadCur(); }
        else { curMsg.style.color = "var(--color-danger,#ed4245)"; curMsg.textContent = j.error || "forget failed"; }
      }).catch(function (e) { curMsg.style.color = "var(--color-danger,#ed4245)"; curMsg.textContent = "forget failed: " + (e && e.message); });
    };
  }

  // Credentials settings manager: view / add-update / remove entries in the
  // user's REMOTE ~/.netrc (stored chmod 600 on the remote, NEVER on the pod,
  // the password is never read back). Used by curl/git/docstore/wiki fetches.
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

  return { credentialsDialog: credentialsDialog, netrcDialog: netrcDialog, saveWikiCredDialog: saveWikiCredDialog };
}
