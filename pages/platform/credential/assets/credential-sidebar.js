/* platform/credential — the "credentials" SIDEBAR (gallery type "credentials").
 *
 * Attach it to ANY AppUI page: from the sidebar gallery, or declaratively with a
 * manifest  "sidebars_shown": [{"type": "credentials", "config": {"app_id": "<group>/<name>"}}].
 * It lists the credentials the HOSTING app declares in its manifest
 *   "credentials": [{"name", "type": "cookie|bearer|basic|private-token", "url",
 *                    "label"?, "help"?, "on_change"?: "<op of that app>",
 *                    "signin"?: {"op": "<op of that app>", "args"?: {..}, "url", "profile"?,
 *                                "done": ["<url substring>"], "headful"?: true,
 *                                "autofill"?: "google"}}]
 * `autofill: "google"` is OPT-IN: when the first capture answers need_signin the user is asked
 * (every time) to auto-fill the Google sign-in with the saved 'accounts.google.com' credential
 * (platform/page_automation.signin_autofill, inside the declared profile); a 2SV / CAPTCHA / code step
 * opens the viewer ATTACHED to that same tab, then the signin op captures the session.
 * A credential with a 'signin' block gets a Sign in button: the sidebar first calls
 * the app's op with args (reuse an existing browser session); when it answers
 * need_signin, it mirrors a managed-browser sign-in in-app (system/cdp /viewer +
 * AppUIRemoteBrowserViewer - never a separate browser) and calls the op again once
 * the tab reaches a 'done' url. A 'credentials:changed' DOM event tells the page.
 * An app-managed OAuth sign-in (no secret in the vault, e.g. an MCP server) declares
 *   {"type": "oauth", "status_op": "<op -> {ok, signed_in, detail?}>",
 *    "signin": {"start_op": "<op -> {authorize_url, done[], not_done?, headful?, profile?}>",
 *               "start_args"?: {..; "$origin" = this page's origin}, "op": "<finish op>"},
 *    "signout_op"?: "<op>"}
 * - the card shows the app's live state; Sign in mirrors the authorize url in-app.
 * with their health (auth_http.status, cached - no browser probe), and lets the user
 * set / update / test / refresh / delete them. Secrets are WRITE-ONLY here: the
 * vault only ever returns a redacted hint. After a change the sidebar drops
 * auth_http's caches and calls the declaring app's on_change op (e.g. Gemini
 * Notebook re-imports its login). Other stored credentials are listed below.
 * Registered via AppUIPanelApp.registerSidebarType; as a foreign-page asset it
 * only registers (it never rebuilds the host shell).
 */
(function () {
  "use strict";
  var TYPES = ["cookie", "bearer", "basic", "private-token"];

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function op(app, name, body, write) {
    var b = Object.assign({}, body || {}), h = { "Content-Type": "application/json" };
    if (write) { b.confirm = true; h["X-Confirm"] = "true"; }
    return fetch("/v1/apps/" + app + "/" + name, { method: "POST", credentials: "same-origin", headers: h,
      body: JSON.stringify(b) }).then(function (r) { return r.json().catch(function () { return { ok: false, error: "HTTP " + r.status }; }); })
      .catch(function (e) { return { ok: false, error: String(e && e.message || e) }; });
  }
  function errOf(r) { return (r && (r.error || r._error)) || "failed"; }
  function note(kind, msg) {
    try { if (window.AppUIToast) return AppUIToast[kind](esc(msg)); } catch (e) { /* fall through */ }
    try { if (window.AppUI && AppUI.setStatus) AppUI.setStatus(msg); } catch (e) { /* ignore */ }
  }
  function hostAppId(ctx) {
    var c = (ctx && ctx.config) || {};
    if (c.app_id) return String(c.app_id);
    var m = /\/apps\/([^/]+\/[^/]+)\//.exec(location.pathname || "");
    return m ? decodeURIComponent(m[1]) : "";
  }
  function dialogs() {
    if (window.AppUIDialog) return Promise.resolve(window.AppUIDialog);
    return (window.AppUIAssets ? AppUIAssets.load("dialog") : Promise.reject(new Error("no AppUIAssets")))
      .then(function () { return window.AppUIDialog; });
  }

  function mountSidebar(outer, ctx) {
    var appId = hostAppId(ctx), alive = true, state = { rows: [], health: {}, live: {} };
    // render into an OWN root: the hosting page's region CSS (flex/stretch rules on the
    // host's children) must not reach the sidebar's blocks
    var host = document.createElement("div");
    host.className = "cred-sb";
    outer.replaceChildren(host);
    host.innerHTML = '<style>' +
      '.cred-sb{display:flex;flex-direction:column;height:100%;min-height:0;box-sizing:border-box;font-size:12px;color:var(--text-primary)}' +
      '.cred-sb > *{flex:0 0 auto}' +
      '.cred-sb .cs-h{display:flex;align-items:center;gap:6px;padding:8px 10px;border-bottom:1px solid var(--border);font-weight:600}' +
      '.cred-sb .cs-h .cs-title{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
      '.cred-sb .cs-h .cs-app{font-weight:400;color:var(--text-muted);font-size:11px}' +
      '.cred-sb .cs-body{flex:1 1 auto;min-height:0;overflow:auto;padding:8px 10px;display:flex;flex-direction:column;gap:6px}' +
      '.cred-sb .cs-sec{font-size:10px;text-transform:uppercase;letter-spacing:.04em;color:var(--text-muted);margin:4px 0 0}' +
      '.cred-sb .cs-card{border:1px solid var(--border);border-radius:var(--radius-md,6px);padding:6px 8px;background:var(--bg-elevated)}' +
      '.cred-sb .cs-card:hover{border-color:var(--accent)}' +
      '.cred-sb .cs-top{display:flex;align-items:center;gap:6px;min-width:0}' +
      '.cred-sb .cs-name{font-weight:600;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
      '.cred-sb .cs-dot{width:7px;height:7px;border-radius:50%;flex:0 0 7px;background:var(--text-muted)}' +
      '.cred-sb .cs-dot.green{background:var(--color-success,#3ba55c)}.cred-sb .cs-dot.yellow{background:var(--color-warning,#e0a800)}.cred-sb .cs-dot.red{background:var(--color-error,#d33)}' +
      '.cred-sb .cs-badge{font-size:10px;padding:0 5px;border:1px solid var(--border);border-radius:8px;color:var(--text-muted);flex:0 0 auto}' +
      '.cred-sb .cs-acts{display:flex;gap:2px;flex:0 0 auto}' +
      '.cred-sb .cs-ib{width:22px;height:22px;padding:0;display:inline-flex;align-items:center;justify-content:center;background:transparent;' +
        'border:1px solid transparent;border-radius:var(--radius-sm,4px);color:var(--text-secondary);cursor:pointer;font-size:12px}' +
      '.cred-sb .cs-ib:hover{border-color:var(--border);background:var(--bg-primary);color:var(--text-primary)}' +
      '.cred-sb .cs-ib.danger:hover{color:var(--color-error,#d33)}' +
      '.cred-sb .cs-meta{color:var(--text-muted);font-size:11px;margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
      '.cred-sb .cs-help{color:var(--text-muted);font-size:11px;margin-top:3px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;cursor:pointer}' +
      '.cred-sb .cs-help.open{display:block}' +
      '.cred-sb .cs-set{margin-top:5px;padding:3px 10px;font-size:11px;border:1px solid var(--accent);color:var(--accent);background:transparent;border-radius:var(--radius-sm,4px);cursor:pointer}' +
      '.cred-sb .cs-row2{display:flex;gap:6px;flex-wrap:wrap}.cred-sb .cs-row2:empty{display:none}' +
      '.cred-sb .cs-signin{background:var(--accent);color:var(--text-inverse,#fff)}.cred-sb .cs-alt{border-color:var(--border);color:var(--text-primary)}' +
      '.cred-sb .cs-empty{color:var(--text-muted);font-size:11px;padding:4px 2px}' +
      '.cred-sb details > summary{cursor:pointer;list-style:none;font-size:10px;text-transform:uppercase;letter-spacing:.04em;color:var(--text-muted);margin:6px 0 4px}' +
      '.cred-sb details > summary::before{content:"\\25B8  "}.cred-sb details[open] > summary::before{content:"\\25BE  "}' +
      '.cred-sb details .cs-list{display:flex;flex-direction:column;gap:6px}' +
      '.cred-sb .cs-foot{display:flex;align-items:center;gap:8px;padding:7px 10px;border-top:1px solid var(--border)}' +
      '.cred-sb .cs-foot button{padding:3px 10px;font-size:11px;background:var(--bg-elevated);color:var(--text-primary);border:1px solid var(--border);border-radius:var(--radius-sm,4px);cursor:pointer}' +
      '.cred-sb .cs-foot button:hover{border-color:var(--accent)}' +
      '.cred-sb .cs-foot a{margin-left:auto;font-size:11px;color:var(--accent);text-decoration:none}' +
      '</style>' +
      '<div class="cs-h">🔑 <span class="cs-title">Credentials <span class="cs-app"></span></span>' +
      '<button class="cs-ib" data-a="reload" title="Reload">⟳</button></div>' +
      '<div class="cs-body"><div class="cs-sec cs-sec-mine">Needed by this page</div><div class="cs-mine"><div class="cs-empty">Loading…</div></div>' +
      '<details class="cs-others"><summary>Other stored credentials <span class="cs-ocount"></span></summary><div class="cs-list"></div></details></div>' +
      '<div class="cs-foot"><button data-a="add">＋ Add credential</button>' +
      '<a href="/apps/platform/credential/" target="_blank" rel="noopener">Manage all ↗</a></div>';
    var mineEl = host.querySelector(".cs-mine"), othersEl = host.querySelector(".cs-others .cs-list");
    host.querySelector(".cs-app").textContent = appId ? "· " + appId : "";

    function card(row) {
      var h = state.health[row.name] || {}, v = row.vault || {};
      var oauth = row.type === "oauth", live = state.live[row.name];
      var color = oauth ? (live ? (live.signed_in ? "green" : "red") : "yellow")
        : (!row.stored && !h.has_token ? "red" : (h.health || (v.has_token ? "green" : "yellow")));
      var exp = h.cookie_expires_in_days != null ? "expires in " + h.cookie_expires_in_days + " d" :
                (h.days_left != null && h.days_left >= 0 ? h.days_left + " d left" : (v.expires_at || h.expires_at ? "expires " + (v.expires_at || h.expires_at) : ""));
      var meta = oauth ? [live ? (live.signed_in ? "signed in" : "not signed in") : "checking…", live && live.detail, row.url].filter(Boolean).join(" · ") : null;
      if (!meta) meta = [v.token_hint ? v.token_hint : (row.stored ? "no secret" : "not set"), exp,
                  h.recovery && h.recovery.locked ? "auto re-sign-in paused" : "", row.url || v.url].filter(Boolean).join(" · ");
      var acts = oauth ? ((live && live.signed_in && row.signout_op) ? '<button class="cs-ib danger" data-a="signout" title="Sign out">⏏</button>' : "")
        : row.stored
        ? '<button class="cs-ib" data-a="set" title="Update…">✎</button><button class="cs-ib" data-a="test" title="Test">▶</button>' +
          '<button class="cs-ib" data-a="refresh" title="Refresh">⟳</button><button class="cs-ib danger" data-a="del" title="Delete">🗑</button>'
        : "";
      var signedIn = oauth ? !!(live && live.signed_in) : row.stored;
      return '<div class="cs-card" data-name="' + esc(row.name) + '"><div class="cs-top"><span class="cs-dot ' + esc(color) + '" title="' +
        esc(color === "red" ? "not set" : color) + '"></span>' +
        '<span class="cs-name" title="' + esc(row.name) + '">' + esc(row.label || row.name) + "</span>" +
        '<span class="cs-badge">' + esc(row.type || v.type || "?") + '</span><span class="cs-acts">' + acts + "</span></div>" +
        '<div class="cs-meta" title="' + esc(meta) + '">' + esc(meta) + "</div>" +
        (row.help ? '<div class="cs-help" title="Click to expand">' + esc(row.help) + "</div>" : "") +
        '<div class="cs-row2">' + (row.signin ? '<button class="cs-set cs-signin" data-a="signin">🔑 Sign in' + (signedIn ? " again" : "") + "</button>" : "") +
        (oauth || row.stored ? "" : '<button class="cs-set cs-alt" data-a="set">' + (row.signin ? "Paste…" : "Set…") + "</button>") + "</div></div>";
    }
    function render() {
      if (!alive) return;
      var mine = state.rows.filter(function (r) { return r.declared !== false && (!appId || r.app_id === appId); });
      var others = state.rows.filter(function (r) { return mine.indexOf(r) < 0; });
      mineEl.innerHTML = mine.length ? mine.map(card).join("") :
        '<div class="cs-empty">' + (appId ? esc(appId) + " declares no credentials (manifest 'credentials')." : "No page app detected.") + "</div>";
      othersEl.innerHTML = others.length ? others.map(card).join("") : '<div class="cs-empty">None.</div>';
      host.querySelector(".cs-ocount").textContent = "(" + others.length + ")";
      host.querySelector(".cs-sec-mine").style.display = appId ? "" : "none";
      if (!mine.length && appId) host.querySelector(".cs-others").open = true;
    }
    function load() {
      return Promise.all([op("platform/credential", "for_app", { app_id: appId, all: true }),
                          op("platform/auth_http", "status", { probe: false })]).then(function (rs) {
        if (!alive) return;
        if (!rs[0].ok) { mineEl.innerHTML = '<div class="cs-empty">' + esc(errOf(rs[0])) + "</div>"; return; }
        state.rows = rs[0].credentials || [];
        state.health = (rs[1] && rs[1].statuses) || {};
        render();
        state.rows.filter(function (r) { return r.status_op && r.app_id; }).forEach(function (r) {
          op(r.app_id, r.status_op, {}).then(function (x) {
            state.live[r.name] = { signed_in: !!(x && x.ok && x.signed_in), detail: x && (x.detail || (!x.ok && errOf(x))) };
            render();
          });
        });
      });
    }
    function rowOf(name) { return state.rows.filter(function (r) { return r.name === name; })[0] || { name: name }; }
    function changed(row, what) {
      return op("platform/auth_http", "invalidate", {}).then(function () {
        if (!row.on_change || !row.app_id) return null;
        return op(row.app_id, row.on_change, { name: row.name, change: what }, true).then(function (r) {
          note(r.ok ? "success" : "warn", (row.label || row.name) + ": " + (r.ok ? (r.message || "applied") : errOf(r)));
        });
      }).then(load);
    }
    function setDialog(row) {
      row = row || {};
      var isNew = !row.name;
      dialogs().then(function (D) {
        var t0 = row.type || (row.vault && row.vault.type) || "bearer";
        D.form({
          title: (isNew ? "Add credential" : (row.stored ? "Update " : "Set ") + (row.label || row.name)), submitLabel: "Save", width: "520px",
          note: (row.help ? row.help + " " : "") + "The secret is stored sealed in the vault and never shown again.",
          fields: [
            { name: "name", label: "Name", default: row.name || "", required: true, disabled: !isNew },
            { name: "type", label: "Type", type: "select", options: TYPES, default: t0, disabled: !isNew && !!row.type },
            { name: "url", label: "Site URL", default: row.url || (row.vault && row.vault.url) || "", placeholder: "https://…" },
            { name: "cookies", label: "Cookie header (name=value; …)", type: "textarea", rows: 5, showIf: function (v) { return v.type === "cookie"; } },
            { name: "user", label: "User", default: (row.vault && row.vault.user) || "", showIf: function (v) { return v.type === "basic"; } },
            { name: "password", label: "Password", type: "password", placeholder: !isNew && (row.stored || row.vault) ? "(leave blank to keep the stored one)" : "", showIf: function (v) { return v.type === "basic"; } },
            { name: "token", label: "Token", type: "password", placeholder: !isNew && (row.stored || row.vault) ? "(leave blank to keep the stored one)" : "", showIf: function (v) { return v.type !== "cookie" && v.type !== "basic"; } }
          ],
          onSubmit: function (v) {
            // modifying a STORED credential keeps its secret when the secret field is left blank (no re-entry)
            var keep = !isNew && !!(row.stored || row.vault);
            var body = { name: (v.name || row.name || "").trim(), type: v.type || t0, url: v.url.trim() };
            if (!body.name) return false;
            if (body.type === "cookie") {
              if (v.cookies.trim()) body.token = v.cookies.trim(); else if (!keep) return false;
            } else if (body.type === "basic") {
              body.user = v.user.trim();
              if (v.password) body.password = v.password; else if (!keep) return false;
            } else {
              if (v.token) body.token = v.token; else if (!keep) return false;
            }
            if (row.product) body.product = row.product;
            op("platform/credential", "set", body, true).then(function (r) {
              note(r.ok ? "success" : "error", r.ok ? "Saved " + body.name : errOf(r));
              if (r.ok) changed(Object.assign({}, row, { name: body.name }), "set");
            });
          }
        });
      });
    }
    function announce(row) {
      try { window.dispatchEvent(new CustomEvent("credentials:changed", { detail: { name: row.name, app_id: row.app_id } })); } catch (e) { /* old browser */ }
    }
    function emailOf(r) { var a = (r && r.auth) || {}; return a.email ? " as " + a.email : ""; }
    function capture(row, extra) {
      var s = row.signin || {};
      return op(row.app_id, s.op, Object.assign({}, s.args || {}, extra || {}), true);
    }
    function signIn(row) {
      var s = row.signin || {};
      if (!s.op || !row.app_id) return note("error", "no sign-in op declared for " + row.name);
      if (s.start_op) {   // app-managed OAuth: a fresh authorize url per sign-in
        var sa = {};
        Object.keys(s.start_args || {}).forEach(function (k) { var v = s.start_args[k]; sa[k] = v === "$origin" ? location.origin : v; });
        note("info", (row.label || row.name) + ": starting the sign-in…");
        return op(row.app_id, s.start_op, sa, true).then(function (st) {
          if (!st || !st.ok || !(st.authorize_url || st.url)) return note("error", (row.label || row.name) + ": " + errOf(st));
          openViewer(row, { url: st.authorize_url || st.url, done: st.done || [], not_done: st.not_done,
                            headful: st.headful !== false && s.headful !== false, profile: st.profile || s.profile || "" });
        });
      }
      note("info", (row.label || row.name) + ": looking for an existing session…");
      capture(row).then(function (r) {
        if (r && r.ok) { note("success", (row.label || row.name) + ": signed in" + emailOf(r)); announce(row); return load(); }
        if (r && r.need_signin && s.url) return s.autofill === "google" ? offerAutofill(row) : openViewer(row);
        note("error", (row.label || row.name) + ": " + errOf(r));
      });
    }
    // OPT-IN auto-fill (signin.autofill = "google"): never automatic - the user is asked every time. The
    // saved 'accounts.google.com' credential is typed IN-PROCESS by page_automation (the password never
    // reaches this page); any 2-Step Verification / CAPTCHA / code step is NOT automated and opens in
    // the system/cdp viewer attached to the SAME tab the automation filled.
    function offerAutofill(row) {
      var s = row.signin || {}, label = row.label || row.name;
      return dialogs().then(function (D) {
        D.confirm("Auto-fill the Google sign-in for <b>" + esc(label) + "</b> with your saved <code>accounts.google.com</code> credential?" +
          "<br><small>Google may still ask you to verify (2-Step Verification, CAPTCHA, a code) - that step is never automated; you finish it in the viewer. " +
          "Repeated attempts are rate-limited to protect your account.</small>", function () {
          note("info", label + ": auto-filling the Google sign-in…");
          op("platform/page_automation", "signin_autofill", { profile: s.profile || "", url: s.url || "" }, true).then(function (r) {
            if (r && r.ok && r.state === "completed") {
              return capture(row, { stage: false }).then(function (c) {
                note(c && c.ok ? "success" : "error", label + ": " + (c && c.ok ? "signed in" + emailOf(c) : errOf(c)));
                if (c && c.ok) announce(row); load();
              });
            }
            if (r && r.ok && r.state === "needs_human" && r.tab_id) {
              note("info", label + ": " + (r.why || "finish the verification") + " - continue in the viewer");
              return openViewer(row, { attach_tab_id: r.tab_id, url: "" });
            }
            note("error", label + ": " + errOf(r) + (r && r.wait_s ? " (wait ~" + Math.ceil(r.wait_s / 60) + " min)" : ""));
          });
        }, function () { openViewer(row); }, { confirmText: "Auto-fill", cancelText: "Sign in manually" });
      });
    }
    function loadViewer() {
      if (window.AppUIRemoteBrowserViewer) return Promise.resolve();
      if (!window.AppUIAssets) return Promise.reject(new Error("AppUIAssets missing"));
      var B = window.APPUI_BUNDLES = window.APPUI_BUNDLES || {};
      if (!B.remoteBrowserViewer) B.remoteBrowserViewer = "/appui/bundle/remoteBrowserViewer.js";
      return AppUIAssets.load("remoteBrowserViewer");
    }
    function openViewer(row, dyn) {
      var s = Object.assign({}, row.signin, dyn || {}), base = s.viewer || "/apps/system/cdp/viewer";
      loadViewer().then(function () {
        return fetch(base + "/open", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
          body: JSON.stringify(s.attach_tab_id
            ? { attach_tab_id: s.attach_tab_id, profile: s.profile || "", done: s.done || [], headful: true, not_done: s.not_done || undefined }
            : { url: s.url, profile: s.profile || "", done: s.done || [], headful: s.headful !== false,
                not_done: s.not_done || undefined }) })
          .then(function (x) { return x.json(); });
      }).then(function (o) {
        if (!o || !o.ok || !o.session) return note("error", "Could not open the sign-in viewer: " + errOf(o));
        var finished = false;
        window.AppUIRemoteBrowserViewer.create({
          baseUrl: base, session: o.session, title: "Sign in — " + (row.label || row.name),
          why: "Sign in here; the login is captured and saved when you are through.", allowHeadful: true,
          detectStep: function (url) {
            var u = String(url || "").toLowerCase();
            if ((s.done || []).some(function (d) { return u.indexOf(String(d).toLowerCase()) >= 0; }) && !/accounts\.google\.com|login\.microsoftonline\.com/.test(u))
              return "✓ Signed in — saving…";
            if (/rejected/.test(u)) return "The site blocked this sign-in — close, wait and retry (or Paste…)";
            if (/\/challenge\/|recaptcha|mfa|verify/.test(u)) return "Verification step — complete it here";
            return "Sign in here, then continue";
          },
          onDone: function (v) {
            if (finished) return; finished = true;
            try { v.setProgress("Signed in — saving the login…", "verifying"); } catch (e) { /* older viewer */ }
            (dyn && !dyn.attach_tab_id ? op(row.app_id, row.signin.op, row.signin.args || {}, true) : capture(row, { stage: false })).then(function (r) {
              if (r && r.ok) {
                try { v.setProgress("✓ Signed in" + emailOf(r), "", true); } catch (e) { /* ignore */ }
                note("success", (row.label || row.name) + ": signed in" + emailOf(r) + " — saved");
                setTimeout(function () { try { v.stop(); v.destroy(); } catch (e) { /* closed */ } }, 1200);
                announce(row);
              } else note("error", (row.label || row.name) + ": " + errOf(r));
              load();
            });
          }
        });
      }).catch(function (e) { note("error", "Sign-in viewer failed: " + (e && e.message || e)); });
    }
    function act(a, name) {
      var row = rowOf(name);
      if (a === "set") return setDialog(row);
      if (a === "signin") return signIn(row);
      if (a === "signout") return dialogs().then(function (D) {
        D.confirm("Sign out of <b>" + esc(row.label || name) + "</b>?", function () {
          op(row.app_id, row.signout_op, {}, true).then(function (r) {
            note(r.ok ? "success" : "error", r.ok ? "Signed out" : errOf(r)); announce(row); load();
          });
        }, null, { danger: true, confirmText: "Sign out" });
      });
      if (a === "test") return op("platform/auth_http", "test", { name: name }, true).then(function (r) {
        note(r.ok ? "success" : "error", name + ": " + (r.ok ? "works" + (r.status ? " (HTTP " + r.status + ")" : "") : errOf(r))); load(); });
      if (a === "refresh") return op("platform/auth_http", "refresh", { name: name }, true).then(function (r) {
        note(r.ok ? "success" : "error", name + ": " + (r.ok ? "refreshed" + (r.days_left != null ? ", " + r.days_left + " d left" : "") : errOf(r))); load(); });
      if (a === "del") return dialogs().then(function (D) {
        D.confirm("Delete credential <b>" + esc(name) + "</b> from the vault?", function () {
          op("platform/credential", "delete", { name: name }, true).then(function (r) {
            note(r.ok ? "success" : "error", r.ok ? "Deleted " + name : errOf(r));
            if (r.ok) changed(row, "delete");
          });
        }, null, { danger: true, confirmText: "Delete" });
      });
    }
    host.addEventListener("click", function (ev) {
      var hp = ev.target.closest(".cs-help"); if (hp) { hp.classList.toggle("open"); return; }
      var b = ev.target.closest("button[data-a]"); if (!b) return;
      var a = b.getAttribute("data-a"), c = b.closest(".cs-card");
      if (a === "reload") return load();
      if (a === "add") return setDialog(null);
      if (c) act(a, c.getAttribute("data-name"));
    });
    load();
    if (ctx && ctx.setStatus) ctx.setStatus("Credentials");
    return function () { alive = false; };
  }

  var DEF = { id: "platform/credential", title: "Credentials", sidebarType: "credentials",
              mount: mountSidebar, mountSidebar: mountSidebar };
  if (window.AppUIPanelApp) { try { window.AppUIPanelApp.registerSidebarType(DEF); } catch (_e) { /* shell not ready */ } }
  window.CredentialSidebar = DEF;
})();
