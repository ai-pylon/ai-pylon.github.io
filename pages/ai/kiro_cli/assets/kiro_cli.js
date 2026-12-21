// ai/kiro_cli - AppUI page: install / sign-in / update state of the kiro-cli that llm_server's kiro backends drive.
// Served at /apps/ai/kiro_cli/. Windows: download the verified MSI, run it yourself, press Re-check.
(function () {
  "use strict";
  var API = "/v1/apps/ai/kiro_cli/";
  var S = {status: null, latest: null, busy: false, timer: null};
  var root;

  function api(op, args) {
    return fetch(API + op, {method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify(args || {})}).then(function (r) { return r.json(); });
  }
  function toast(kind, msg) { try { window.AppUIToast && AppUIToast[kind](msg); } catch (_e) { /* optional */ } }
  function ask(text) {
    if (!(window.AppUIDialog && AppUIDialog.confirmAsync)) return Promise.resolve(window.confirm(text));
    var body = document.createElement("div");           // text, not HTML
    body.style.whiteSpace = "pre-wrap"; body.textContent = text;
    return AppUIDialog.confirmAsync(body);
  }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function mb(n) { return n ? (n / 1048576).toFixed(0) + " MB" : ""; }
  function safeUrl(u) { return /^https?:\/\//i.test(u || "") ? u : ""; }

  function refresh(force) {
    S.busy = true; draw();
    return api("status", {refresh: !!force}).then(function (r) { S.status = r; })
      .catch(function (e) { toast("error", "status failed: " + e); })
      .then(function () { S.busy = false; draw(); schedule(); });
  }
  function schedule() {            // poll while a login / download is in flight
    clearTimeout(S.timer);
    var s = S.status || {}, l = s.login || {}, d = s.download || {};
    if (l.state === "starting" || l.state === "waiting" || d.state === "downloading") {
      S.timer = setTimeout(function () { refresh(true); }, 2500);
    }
  }
  function act(op, args, confirmText) {
    var go = confirmText ? ask(confirmText) : Promise.resolve(true);
    return go.then(function (yes) {
      if (!yes) return null;
      args = Object.assign({confirm: true}, args || {});
      return api(op, args).then(function (r) {
        if (r && r.ok === false) toast("error", r.error || r._error || (op + " failed"));
        else toast("success", op + " ok");
        return refresh(true);
      });
    });
  }
  function checkLatest() {
    api("latest", {}).then(function (r) { S.latest = r; if (!r.ok) toast("error", r.error || "lookup failed"); draw(); });
  }

  function row(dl, k, v, cls) { dl.appendChild(el("dt", "", k)); dl.appendChild(el("dd", cls || "", v == null || v === "" ? "-" : String(v))); }
  function button(label, fn, disabled) {
    var b = el("button", "", label); b.type = "button"; b.disabled = !!disabled || S.busy;
    b.addEventListener("click", fn); return b;
  }

  function draw() {
    if (!root) return;
    root.textContent = "";
    var s = S.status, wrap = el("div", "kc");
    if (!s) { wrap.appendChild(el("p", "hint", "Loading...")); root.appendChild(wrap); return; }

    var st = el("section"); st.appendChild(el("h2", "", "kiro-cli on this host"));
    var dl = el("dl");
    row(dl, "Installed", s.installed ? "yes (" + s.mode + ")" : "no", s.installed ? "ok" : "bad");
    row(dl, "Version", s.version); row(dl, "Path", s.path);
    row(dl, "Signed in", s.signed_in ? "yes" : "no", s.signed_in ? "ok" : "bad");
    row(dl, "Account", (s.account && (s.account.email || s.account.method)) || "");
    row(dl, "Profile", s.account && s.account.profile);
    row(dl, "Auto-update disabled", s.autoupdate_disabled == null ? "unknown" : s.autoupdate_disabled ? "yes" : "no");
    row(dl, "Installer folder", s.platform_dir);
    st.appendChild(dl);
    if (s.hint) st.appendChild(el("p", "hint", s.hint));
    var bar = el("div", "row");
    bar.appendChild(button("Re-check", function () { refresh(true); }));
    bar.appendChild(button("Login", function () {
      act("login", {}, "Start the kiro-cli device-flow login?\nYou approve it in a browser with the code shown here.");
    }, !s.installed || (s.login && (s.login.state === "waiting" || s.login.state === "starting"))));
    bar.appendChild(button("Logout", function () {
      act("logout", {}, "Sign kiro-cli out? Running kiro sessions lose their authentication.");
    }, !s.signed_in));
    bar.appendChild(button("Disable auto-update", function () {
      act("update_setting", {disable: true}, "Set app.disableAutoupdates=true (this app manages updates)?");
    }, !s.installed || s.autoupdate_disabled === true));
    st.appendChild(bar); wrap.appendChild(st);

    var l = s.login || {};
    if (l.state === "waiting" || l.state === "starting" || (l.state === "failed" && l.error)) {
      var ls = el("section"); ls.appendChild(el("h2", "", "Sign-in"));
      if (l.state === "failed") ls.appendChild(el("p", "bad", "Login failed: " + l.error));
      else {
        ls.appendChild(el("p", "", "Open the link, enter this code and approve:"));
        var u = safeUrl(l.verification_url);
        if (u) { var a = el("a", "", u); a.href = u; a.target = "_blank"; a.rel = "noopener noreferrer"; ls.appendChild(a); }
        ls.appendChild(el("div", "code", l.user_code || "waiting for the code..."));
        var lr = el("div", "row");
        lr.appendChild(button("Copy code", function () {
          if (navigator.clipboard && l.user_code) navigator.clipboard.writeText(l.user_code);
        }, !l.user_code));
        lr.appendChild(button("Cancel", function () { api("login", {cancel: true}).then(function () { refresh(true); }); }));
        ls.appendChild(lr);
      }
      wrap.appendChild(ls);
    }

    var up = el("section"); up.appendChild(el("h2", "", "Installer (Artifactory)"));
    var L = S.latest, d = s.download || {};
    var ul = el("dl");
    if (L && L.ok) {
      row(ul, "Latest", L.version, L.update_available ? "bad" : "ok");
      row(ul, "Installed", L.installed_version);
      row(ul, "Installer", L.installer ? L.installer.name + " (" + mb(L.installer.size) + ")" : "none for " + L.platform_dir);
      row(ul, "SHA-256", L.installer && L.installer.sha256);
    } else row(ul, "Latest", L && L.error ? L.error : "not checked yet", L && L.error ? "bad" : "");
    if (d.state && d.state !== "idle") {
      row(ul, "Download", d.state + (d.version ? " " + d.version : ""), d.state === "failed" ? "bad" : "");
      row(ul, "Saved to", d.saved_to); row(ul, "Next", d.next || d.error);
    }
    up.appendChild(ul);
    var ur = el("div", "row");
    ur.appendChild(button("Check latest", checkLatest));
    ur.appendChild(button("Download installer", function () {
      act("download", {}, "Download the kiro-cli installer from Artifactory (checksum verified)?" +
        (s.platform_dir === "Windows" ? "\nYou then run the MSI yourself and press Re-check." : "\nIt is unpacked automatically."));
    }, d.state === "downloading"));
    up.appendChild(ur); wrap.appendChild(up);
    root.appendChild(wrap);
  }

  window.AppUIReady.then(function () {
    AppUI.createApp({id: "ai-kiro-cli", title: "Kiro CLI",
      content: {render: function (host) { root = host; draw(); refresh(false).then(checkLatest); }}});
  });
})();
