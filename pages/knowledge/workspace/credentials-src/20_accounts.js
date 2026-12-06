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

