  function credsDialog(presetName) { credentialsDialog("site", presetName); }

  // Per-site credentials section renderer (body-scoped; the former credsDialog).
  function _renderSiteSection(body, presetName) {
    // Populate the Add/update form from an existing credential so a click on a
    // listed site EDITS it (the secret is never returned, so the user re-enters
    // it — or leaves it to update only name/type/user/url semantics the backend
    // requires a secret for). Scrolls the form into view + focuses the secret.
    function _fillForm(name, cred) {
      cred = cred || {};
      var nameSel = body.querySelector("#cr-name");
      var customWrap = body.querySelector("#cr-custom-wrap");
      var customEl = body.querySelector("#cr-custom");
      var typeSel = body.querySelector("#cr-type");
      var userEl = body.querySelector("#cr-user");
      var urlEl = body.querySelector("#cr-url");
      var passEl = body.querySelector("#cr-pass");
      var statEl = body.querySelector("#cr-stat");
      if (!nameSel) return;
      // Name: a known option, else the "Other" custom path.
      var known = Array.prototype.some.call(nameSel.options, function (o) { return o.value === name; });
      if (known && name !== "__custom") { nameSel.value = name; if (customWrap) customWrap.style.display = "none"; }
      else { nameSel.value = "__custom"; if (customWrap) customWrap.style.display = ""; if (customEl) customEl.value = name; }
      if (typeSel) typeSel.value = cred.type || "basic";
      // Re-apply the type-driven field visibility (user/token/bot) for the loaded type.
      try { if (typeSel && typeSel.onchange) typeSel.onchange(); } catch (e) {}
      if (userEl) userEl.value = cred.user || "";
      if (urlEl) urlEl.value = cred.url || "";
      if (passEl) passEl.value = "";   // never prefilled — the secret isn't returned
      if (statEl) { statEl.style.color = "var(--text-muted,#9aa0a6)"; statEl.textContent = "editing “" + name + "” — re-enter the secret to update (it's never shown back)."; }
      try { if (passEl && passEl.scrollIntoView) passEl.scrollIntoView({ block: "nearest" }); passEl.focus(); } catch (e) {}
    }
    function renderList(body) {
      var listEl = body.querySelector("#cr-list");
      if (listEl) listEl.innerHTML = '<div class="ws-hint" style="padding:6px">Loading…</div>';
      jget("/v1/ws/creds").then(function (r) {
        var creds = (r.j && r.j.creds) || {};
        var st = (r.j && r.j.storage) || {};
        // Surface the protection level: DPAPI-encrypted (via auth_api on Windows)
        // vs the pod-local chmod-600 JSON fallback.
        var stEl = body.querySelector("#cr-storage");
        if (stEl) {
          if (st.encrypted) stEl.innerHTML = "🔒 Stored encrypted (" + esc(st.backend || "dpapi") + ") via auth_api.";
          else stEl.innerHTML = "⚠ Stored locally (" + esc(st.backend || "json") + ", file-permission only — no OS keystore in this environment).";
        }
        var names = Object.keys(creds);
        if (!listEl) return;
        if (!names.length) { listEl.innerHTML = '<div class="ws-hint" style="padding:6px;font-size:11px">No managed credentials yet.</div>'; return; }
        listEl.innerHTML = names.map(function (n) {
          var c = creds[n];
          return '<div class="cr-row" data-n="' + esc(n) + '" title="Click to edit this credential" style="display:flex;gap:8px;align-items:center;padding:6px 4px;border-bottom:1px solid var(--border,#3f4147);cursor:pointer">' +
            '<div style="flex:1;min-width:0"><div style="font-size:12px;word-break:break-all">' + esc(n) +
            ' <span class="ws-hint" style="font-size:10px">(' + esc(c.type || "basic") + ')</span></div>' +
            '<div style="font-size:11px;color:var(--text-muted,#aaa)">user: ' + esc(c.user || "(none)") +
            ' · ' + (c.has_token ? "secret set" : "no secret") + (c.url ? (" · " + esc(c.url)) : "") + '</div></div>' +
            '<button class="ai-btn cr-test" data-n="' + esc(n) + '" style="font-size:11px">Test</button>' +
            '<button class="ai-btn cr-edit" data-n="' + esc(n) + '" style="font-size:11px">Edit</button>' +
            '<button class="ai-btn cr-del" data-n="' + esc(n) + '" style="font-size:11px">Remove</button></div>';
        }).join("");
        // Click a row (or its Edit button) → load it into the Add/update form.
        function _editName(n) {
          try { _fillForm(n, creds[n] || {}); } catch (e) {}
        }
        listEl.querySelectorAll(".cr-row").forEach(function (row) {
          row.onclick = function (ev) {
            // Let the Remove button handle its own click (don't also edit).
            if (ev.target && ev.target.classList && ev.target.classList.contains("cr-del")) return;
            _editName(row.getAttribute("data-n"));
          };
        });
        listEl.querySelectorAll(".cr-edit").forEach(function (btn) {
          btn.onclick = function (ev) { ev.stopPropagation(); _editName(btn.getAttribute("data-n")); };
        });
        // TEST a per-site credential: authenticated probe (follows auth_api's
        // cred.url + plugin test_url + headers → GET), via /v1/ws/accounts/test
        // kind=site. Reports ok / HTTP status in the row + a toast.
        listEl.querySelectorAll(".cr-test").forEach(function (btn) {
          btn.onclick = function (ev) {
            ev.stopPropagation();
            var old = btn.textContent; btn.textContent = "…"; btn.disabled = true;
            jpost("/v1/ws/accounts/test", { kind: "site", name: btn.getAttribute("data-n") }).then(function (rr) {
              var j = rr.j || {};
              var ok = !!j.ok;
              var msg = (ok ? "✓ " : "✗ ") + (j.detail || j.error || (ok ? "ok" : "failed"));
              if (window.AppUI && AppUI.toast) AppUI.toast(msg, ok ? "info" : "error");
              status(msg);
            }).catch(function () { status("test failed"); }).then(function () { btn.textContent = old; btn.disabled = false; });
          };
        });
        listEl.querySelectorAll(".cr-del").forEach(function (btn) {
          btn.onclick = function (ev) {
            ev.stopPropagation();
            jpost("/v1/ws/creds/remove", { name: btn.getAttribute("data-n") }).then(function (rr) {
              if (rr.ok || (rr.j && rr.j.ok)) { status("removed"); renderList(body); }
              else if (window.AppUI && AppUI.toast) AppUI.toast("Remove failed", "error");
            });
          };
        });
      }).catch(function () { if (listEl) listEl.innerHTML = '<div class="ws-hint" style="padding:6px">Could not load.</div>'; });
    }
    (function (body) {
        body.innerHTML =
          '<p class="ai-dialog-hint" style="font-size:11px;margin-bottom:4px">Per-site credentials managed by the embedded auth (travels with this app — works signed-in or as a guest). Used by docstore/wiki fetches. Secrets are never shown back.</p>' +
          '<div id="cr-storage" class="ai-dialog-hint" style="font-size:11px;margin-bottom:8px"></div>' +
          '<div id="cr-list" style="max-height:28vh;overflow:auto;margin-bottom:10px"></div>' +
          '<div style="border-top:1px solid var(--border,#3f4147);padding-top:10px">' +
            '<div style="font-size:12px;font-weight:600;margin-bottom:6px">Add / update</div>' +
            '<div id="cr-form">' +
            '<label class="ai-dialog-field"><span class="ai-dialog-label">Site</span>' +
              '<select id="cr-name" class="ai-input">' + ((state.siteSettings || {}).cred_sites || []).map(function (s) {
                return '<option value="' + esc(s.name) + '">' + esc(s.label || s.name) + '</option>'; }).join("") +
              '<option value="__custom">Other (enter name)</option></select></label>' +
            '<label class="ai-dialog-field" id="cr-custom-wrap" style="display:none"><span class="ai-dialog-label">Credential name</span><input id="cr-custom" class="ai-input" placeholder="e.g. wiki"></label>' +
            '<label class="ai-dialog-field"><span class="ai-dialog-label">Type</span>' +
              '<select id="cr-type" class="ai-input">' +
                '<option value="basic" selected>Basic (user + password)</option>' +
                '<option value="bearer">Bearer token</option>' +
                '<option value="private-token">Private-Token (GitLab)</option>' +
                '<option value="botpassword">Bot password (MediaWiki)</option>' +
              '</select></label>' +
            '<label class="ai-dialog-field" id="cr-user-wrap"><span class="ai-dialog-label">User</span><input id="cr-user" class="ai-input" placeholder="signum" autocomplete="username"></label>' +
            '<label class="ai-dialog-field"><span class="ai-dialog-label" id="cr-pass-label">Password</span><input id="cr-pass" type="password" class="ai-input" autocomplete="new-password"></label>' +
            '<div id="cr-bot-hint" class="ai-dialog-hint" style="display:none;font-size:11px;margin:-4px 0 6px">Create at the wiki\'s <b>Special:BotPasswords</b> — enter the bot user as <code>User@botname</code> and the generated bot password. Stored as a MediaWiki session credential (product: wiki).</div>' +
            '<label class="ai-dialog-field"><span class="ai-dialog-label">Site URL (optional)</span><input id="cr-url" class="ai-input" placeholder="https://host (helps match by URL)"></label>' +
            '<div style="display:flex;gap:8px;align-items:center;margin-top:8px">' +
              '<button type="submit" id="cr-save" class="ai-btn ai-btn-primary" style="font-size:12px">Save credential</button>' +
              '<span id="cr-stat" class="ws-hint" style="font-size:11px"></span>' +
            '</div></div></div>';
        renderList(body);
        var nameSel = body.querySelector("#cr-name");
        if (presetName) { try { nameSel.value = presetName; } catch (e) {} }
        var typeSel = body.querySelector("#cr-type");
        nameSel.onchange = function () {
          body.querySelector("#cr-custom-wrap").style.display = (nameSel.value === "__custom") ? "" : "none";
          // A wiki site → default the type to bot password (MediaWiki session).
          if (nameSel.value === "lte-5g-wiki") { try { typeSel.value = "botpassword"; _applyType(); } catch (e) {} }
        };
        // Type selector: Basic + botpassword need user+secret; Bearer/Private-Token
        // need only a token. botpassword is a MediaWiki SESSION credential
        // (User@botname + bot password) — stored with product=wiki so fetches
        // resolve it; the header build is session-based (no static header).
        function _applyType() {
          var t = typeSel.value;
          var tokenOnly = (t === "bearer" || t === "private-token");
          var isBot = (t === "botpassword");
          body.querySelector("#cr-user-wrap").style.display = tokenOnly ? "none" : "";
          var userInput = body.querySelector("#cr-user");
          if (userInput) userInput.placeholder = isBot ? "User@botname" : "signum";
          var lbl = body.querySelector("#cr-pass-label");
          if (lbl) lbl.textContent = tokenOnly ? "Token" : (isBot ? "Bot password" : "Password");
          var hintEl = body.querySelector("#cr-bot-hint");
          if (hintEl) hintEl.style.display = isBot ? "" : "none";
        }
        typeSel.onchange = _applyType; _applyType();
        body.querySelector("#cr-save").onclick = function () {
          var nm = nameSel.value === "__custom" ? (body.querySelector("#cr-custom").value || "").trim() : nameSel.value;
          var type = typeSel.value;
          var tokenOnly = (type === "bearer" || type === "private-token");
          var isBot = (type === "botpassword");
          var user = (body.querySelector("#cr-user").value || "").trim();
          var secret = body.querySelector("#cr-pass").value || "";
          var url = (body.querySelector("#cr-url").value || "").trim();
          var st = body.querySelector("#cr-stat");
          var secretLabel = tokenOnly ? "token" : (isBot ? "bot password" : "password");
          if (!nm || !secret) { if (st) { st.style.color = "var(--color-danger,#ed4245)"; st.textContent = "name + " + secretLabel + " required"; } return; }
          if (isBot && !user) { if (st) { st.style.color = "var(--color-danger,#ed4245)"; st.textContent = "bot user (User@botname) required"; } return; }
          if (st) { st.style.color = ""; st.textContent = "saving…"; }
          // Payload by type:
          //   basic         → {user, password}
          //   bearer/p-token → {type, token}
          //   botpassword   → {type:'botpassword', user:'User@botname', token, product:'wiki'}
          var payload;
          if (isBot) {
            // Default a known site's URL (site settings: cred_site_urls) so URL matching works out of the box.
            if (!url && ((state.siteSettings || {}).cred_site_urls || {})[nm]) url = state.siteSettings.cred_site_urls[nm];
            payload = { name: nm, type: "botpassword", user: user, token: secret, product: "wiki", url: url };
          } else if (tokenOnly) {
            payload = { name: nm, type: type, token: secret, url: url };
          } else {
            payload = { name: nm, type: "basic", user: user, password: secret, url: url };
          }
          jpost("/v1/ws/creds", payload).then(function (r) {
            if (r.ok || (r.j && r.j.ok)) { if (st) { st.style.color = "var(--color-success,#43b581)"; st.textContent = "saved"; } body.querySelector("#cr-pass").value = ""; renderList(body); }
            else if (st) { st.style.color = "var(--color-danger,#ed4245)"; st.textContent = "save failed: " + ((r.j && r.j.error) || r.status); }
          }).catch(function (e) { if (st) { st.style.color = "var(--color-danger,#ed4245)"; st.textContent = "save failed: " + (e && e.message); } });
        };
    })(body);
  }

