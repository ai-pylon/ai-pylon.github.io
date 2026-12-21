// Devices + admin - AppUI page of the shared frontend (APPFORGE_MULTIUSER_NEXT #20; UI-001), served at
// /apps/platform/home/devices.htm. A member sees HIS devices (online now, update available / last update), his usage
// this month and latest calls, adds a PC (one-time code + the Windows / Linux one-liners) and revokes one. An admin
// additionally sees every user (role, devices, calls, p95), the device health and the member app list, and adds /
// disables users. Data: the gateway's JSON endpoints (/_pylon/devices, /_pylon/audit, /_pylon/admin/data,
// /_pylon/users) and the member home (/v1/apps); writes are same-origin JSON POSTs.
(function () {
  "use strict";
  // root-relative literals are rewritten by the gateway (served under its prefix); only the shown command needs it
  var BASE = window.__PYLON_BASE__ || "";
  function get(path) {
    return fetch(path, {headers: {Accept: "application/json"}, credentials: "same-origin"})
      .then(function (r) { return r.json().then(function (j) { j._status = r.status; return j; }); })
      .catch(function (e) { return {ok: false, error: String(e)}; });
  }
  function post(path, body) {
    return fetch(path, {method: "POST", credentials: "same-origin",
                               headers: {"Content-Type": "application/json", Accept: "application/json"},
                               body: JSON.stringify(body || {})})
      .then(function (r) { return r.json(); }).catch(function (e) { return {ok: false, error: String(e)}; });
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return {"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]; });
  }
  function when(ts) {
    if (!ts) return "";
    var d = new Date(Number(ts) * 1000);
    return isNaN(d) ? "" : d.toLocaleString([], {month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit"});
  }
  var S = {app: null, root: null};
  function q(sel) { return S.root && S.root.querySelector(sel); }
  function status(t) { try { S.app.setStatus(t); } catch (e) { /* shell not ready */ } }
  function table(head, rows, empty) {
    return '<table class="dv-t"><thead><tr>' + head.map(function (h) { return "<th scope=col>" + esc(h) + "</th>"; }).join("") +
      "</tr></thead><tbody>" + (rows.length ? rows.join("") : '<tr><td colspan="' + head.length + '" class="hint">' + esc(empty) + "</td></tr>") +
      "</tbody></table>";
  }

  // live presence (APPFORGE_MULTIUSER_NEXT2 #35): ONE /v1/me/presence stream per browser for all tabs (AppUIPresence);
  // a presence event refreshes the table (debounced)
  var presenceOn = false, presenceTimer = null;
  function watchPresence() {
    if (presenceOn || !window.AppUIPresence) return;
    presenceOn = true;
    window.AppUIPresence.subscribe(function (ev) {
      if (ev.type !== 'presence') return;
      clearTimeout(presenceTimer);
      presenceTimer = setTimeout(loadDevices, 300);
    }, {url: '/v1/me/presence'});
  }

  function loadDevices() {
    watchPresence();
    return Promise.all([get("/_pylon/devices"), get("/v1/apps"), get("/_pylon/audit?limit=20")]).then(function (r) {
      var mine = r[0], home = r[1] || {}, audit = r[2] || {};
      if (!mine.ok) { q("#dv-devices").innerHTML = '<p class="hint">' + esc(mine.error || "sign in to see your devices") + "</p>"; return; }
      var live = {};
      (home.devices || []).forEach(function (d) { live[d.endpoint] = d; });
      q("#dv-devices").innerHTML = table(["Device", "Enrollment", "Now", "Version", ""], (mine.devices || []).map(function (d) {
        var l = live[d.endpoint] || {}, up = l.last_update;
        var ver = l.update_available ? "update available" : (l.release ? "latest" : "");
        if (up) ver += (ver ? " - " : "") + (up.result === "rolled_back" ? "update to " + up.build + " rolled back" : "updated " + when(up.at));
        // why this PC is (not yet) on the latest release (APPFORGE_MULTIUSER_NEXT3 #14)
        var o = d.offer, why = "";
        if (o && o.build && o.latest) {
          if (o.paused) why = "release " + o.latest + " is paused (it rolled back on other PCs) - offered: " + o.build;
          else if (o.build !== o.latest) why = "staged rollout: " + o.latest + " reaches this PC " + (o.all_at ? "on " + when(o.all_at) : "later") + " - offered now: " + o.build;
          else why = "offered: " + o.build + (o.canary ? " (an early-update PC)" : "");
        }
        var hist = (d.updates || []).slice(-5).reverse().map(function (u) {
          return (u.result === "rolled_back" ? "rolled back " : "updated ") + (u.build || "") + (u.at ? " (" + when(u.at) + ")" : "");
        }).join("; ");
        return "<tr><td>" + (d.label ? "<strong>" + esc(d.label) + "</strong><br>" : "") + '<span class="hint">' + esc(d.endpoint) + "</span></td><td>" +
          (d.active ? "active" : "revoked") + "</td><td>" +
          (l.online ? '<span class="dv-on">online</span>' : '<span class="dv-off">offline</span>') + "</td><td>" + esc(ver) +
          (why ? '<br><span class="hint dv-offer">' + esc(why) + "</span>" : "") +
          (hist ? '<br><span class="hint">' + esc(hist) + "</span>" : "") + "</td><td>" +
          (d.active ? '<button class="dv-rename" data-ep="' + esc(d.endpoint) + '" data-label="' + esc(d.label || "") + '">Rename</button> ' +
            '<button class="dv-rotate" data-ep="' + esc(d.endpoint) + '">Rotate key</button> ' +
            '<button class="dv-revoke" data-ep="' + esc(d.endpoint) + '">Revoke</button>' : "") + "</td></tr>";
      }), "No devices yet - add this PC below.");
      Array.prototype.forEach.call(S.root.querySelectorAll(".dv-rename"), function (b) {
        b.onclick = function () {
          var v = window.prompt("Name for " + b.dataset.ep + " (empty: no name)", b.dataset.label || "");
          if (v === null) return;
          post("/_pylon/devices", {action: "rename", endpoint: b.dataset.ep, label: v}).then(function (x) {
            status(x.ok ? "renamed " + b.dataset.ep : (x.error || "failed")); loadDevices();
          });
        };
      });
      Array.prototype.forEach.call(S.root.querySelectorAll(".dv-rotate"), function (b) {
        b.onclick = function () {
          if (!window.confirm("Rotate the device key of " + b.dataset.ep + "? It reconnects with a new key in a few seconds.")) return;
          post("/_pylon/devices", {action: "rotate", endpoint: b.dataset.ep}).then(function (x) {
            status(x.ok ? "rotating the key of " + b.dataset.ep : (x.error || "failed"));
            setTimeout(loadDevices, 5000);
          });
        };
      });
      var codes = mine.codes || [];
      q("#dv-codes").innerHTML = codes.length ? table(["Open code", "Expires in", ""], codes.map(function (c) {
        return "<tr><td>" + esc(c.id) + "</td><td>" + Math.max(0, Math.round(c.expires_in / 60)) + " min</td><td>" +
          '<button class="dv-cancel" data-id="' + esc(c.id) + '">Cancel</button></td></tr>';
      }), "") : "";
      Array.prototype.forEach.call(S.root.querySelectorAll(".dv-cancel"), function (b) {
        b.onclick = function () {
          post("/_pylon/devices", {action: "cancel_code", id: b.dataset.id}).then(function (x) {
            status(x.ok ? "code cancelled" : (x.error || "failed")); loadDevices();
          });
        };
      });
      Array.prototype.forEach.call(S.root.querySelectorAll(".dv-revoke"), function (b) {
        b.onclick = function () {
          if (!window.confirm("Revoke " + b.dataset.ep + "? It stops reaching this frontend at once.")) return;
          post("/_pylon/devices", {action: "revoke", endpoint: b.dataset.ep}).then(function (x) {
            status(x.ok ? "revoked " + b.dataset.ep : (x.error || "failed")); loadDevices();
          });
        };
      });
      var rows = (audit.rows || []).map(function (a) {
        return "<tr><td>" + esc(when(a.at)) + "</td><td>" + esc(a.device) + "</td><td>" + esc((a.app || "") + " " + (a.op || "")) +
          "</td><td>" + (a.ok ? "ok" : "error") + "</td><td>" + esc(a.ms) + "</td></tr>";
      });
      q("#dv-calls").innerHTML = table(["When", "Device", "App / op", "Result", "ms"], rows, "No calls yet.");
      status((mine.devices || []).length + " device(s)");
    });
  }

  function addPc() {
    post("/_pylon/devices", {action: "code"}).then(function (j) {
      var out = q("#dv-cmd");
      if (!j.ok) { out.textContent = j.error || "failed"; return; }
      var f = location.origin + BASE;
      out.textContent = "Windows (PowerShell):\npowershell -NoProfile -ExecutionPolicy Bypass -Command \"& ([scriptblock]::Create((irm '" +
        f + "/_pylon/init.ps1'))) -Code " + j.code + "\"\n\nLinux / macOS:\ncurl -fsS '" + f + "/_pylon/init.sh' | bash -s -- --code " + j.code +
        "\n\n(the code is valid for " + Math.round((j.expires_in || 1800) / 60) + " minutes, once)";
      loadDevices();
    });
  }

  function loadAdmin() {
    return get("/_pylon/admin/data").then(function (d) {
      var box = q("#dv-admin");
      if (!d.ok) { box.style.display = "none"; return; }
      box.style.display = "";
      q("#dv-users").innerHTML = table(["User", "Role", "Active", "Devices", "Calls", "Errors", "p95 ms", ""], (d.users || []).map(function (u) {
        return "<tr><td>" + esc(u.user) + "</td><td>" + esc(u.role) + "</td><td>" + (u.active ? "yes" : "no") + "</td><td>" + esc(u.devices) +
          "</td><td>" + esc(u.calls) + "</td><td>" + esc(u.errors) + "</td><td>" + esc(u.p95_ms == null ? "-" : u.p95_ms) + "</td><td>" +
          (u.source === "store" ? '<button class="dv-toggle" data-u="' + esc(u.user) + '" data-a="' + (u.active ? "0" : "1") + '">' +
            (u.active ? "Disable" : "Enable") + "</button>" : '<span class="hint">env admin</span>') + "</td></tr>";
      }), "No users.");
      q("#dv-health").innerHTML = table(["Device", "Owner", "Online", "Connects", "Last update"], (d.devices || []).map(function (x) {
        var u = x.update || null;
        return "<tr><td>" + esc(x.endpoint) + "</td><td>" + esc(x.owner || "owner") + "</td><td>" + (x.online ? "yes" : "no") +
          "</td><td>" + esc(x.connects == null ? "" : x.connects) + "</td><td>" +
          (u ? esc((u.result === "rolled_back" ? "rolled back " : "updated ") + (u.build || "")) : "-") + "</td></tr>";
      }), "No devices.");
      var r = d.release;
      q("#dv-apps").textContent = (d.member_apps || []).join(", ") + "   (quota " + (d.quota || {}).rpm + "/min)";
      // the current release and the admin's Pause / Resume / Automatic (APPFORGE_MULTIUSER_NEXT3 #11)
      var rel = q("#dv-release");
      if (rel) {
        rel.innerHTML = !r ? '<span class="hint">no release published here</span>' :
          esc("release " + (r.build || "?") + (r.paused ? " PAUSED" + (r.override === "pause" ? " by the admin" : ": rolled back on " + r.rollbacks + " devices") +
                                                " (devices keep the previous one)"
                                              : (r.override === "resume" ? " offered (resumed by the admin)" : " offered") +
                                                (r.rollbacks ? " (" + r.rollbacks + " rollback)" : ""))) + " " +
          (r.paused ? '<button class="dv-rel" data-s="resume">Resume</button> ' : '<button class="dv-rel" data-s="pause">Pause</button> ') +
          (r.override ? '<button class="dv-rel" data-s="auto">Automatic</button>' : "");
        Array.prototype.forEach.call(rel.querySelectorAll(".dv-rel"), function (b) {
          b.onclick = function () {
            post("/_pylon/users", {action: "release", state: b.dataset.s}).then(function (x) {
              status(x.ok ? "release: " + b.dataset.s : (x.error || "failed")); loadAdmin();
            });
          };
        });
      }
      Array.prototype.forEach.call(S.root.querySelectorAll(".dv-toggle"), function (b) {
        b.onclick = function () {
          post("/_pylon/users", {action: "set", user: b.dataset.u, active: b.dataset.a === "1"}).then(function (x) {
            status(x.ok ? "saved " + b.dataset.u : (x.error || "failed")); loadAdmin();
          });
        };
      });
    });
  }

  function render(el) {
    S.root = el;
    el.innerHTML = '<style>.dv{padding:16px 20px;max-width:1100px}.dv h2{font-size:14px;margin:18px 0 8px}' +
      '.dv-t{border-collapse:collapse;width:100%;font-size:13px}.dv-t th,.dv-t td{border-bottom:1px solid var(--border);padding:5px 8px;text-align:left}' +
      '.dv-on{color:var(--color-success,#2e9d4f)}.dv-off{color:var(--text-muted)}.dv pre{white-space:pre-wrap;background:var(--bg-secondary);padding:8px;border-radius:6px}' +
      '.dv .row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.dv .hint{color:var(--text-muted)}</style>' +
      '<div class="dv"><h2>Your devices</h2><div id="dv-devices">...</div>' +
      '<h2>Add a PC or host</h2><p class="hint">Get a one-time code, then run the command on the PC: it installs or updates ai-pylon, ' +
      'starts it and enrolls it to your account (only a fingerprint of its new device key is sent).</p>' +
      '<div class="row"><button id="dv-code">Get a code</button></div><pre id="dv-cmd" aria-live="polite"></pre><div id="dv-codes"></div>' +
      '<h2>Your latest calls</h2><div id="dv-calls">...</div>' +
      '<section id="dv-admin" style="display:none"><h2>Users (admin)</h2><div id="dv-users"></div>' +
      '<div class="row"><input id="dv-new" placeholder="new member signum" aria-label="new member signum"><button id="dv-add">Add member</button></div>' +
      '<h2>Device health</h2><div id="dv-health"></div><h2>Release</h2><p id="dv-release" class="row"></p>' +
      '<h2>Apps open to members</h2><p id="dv-apps" class="hint"></p></section></div>';
  }

  window.AppUIReady.then(function () {
    S.app = AppUI.createApp({id: "platform-home-devices", title: "Devices", content: {render: render}, statusbar: {}});
    (function wire() {
      if (!S.root || !q("#dv-code")) { setTimeout(wire, 30); return; }
      q("#dv-code").onclick = addPc;
      q("#dv-add").onclick = function () {
        var u = q("#dv-new").value.trim().toLowerCase();
        if (!u) return;
        post("/_pylon/users", {action: "add", user: u}).then(function (x) {
          status(x.ok ? "added " + u : (x.error || "failed")); q("#dv-new").value = ""; loadAdmin();
        });
      };
      loadDevices();
      loadAdmin();
    })();
  });
})();
