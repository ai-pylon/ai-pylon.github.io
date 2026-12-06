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
