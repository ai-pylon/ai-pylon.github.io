  function amBackupDialog() {
    if (!(window.AppUIDialog && AppUIDialog.show)) { status("dialog unavailable"); return; }
    var box = document.createElement("div");
    box.innerHTML = '<div class="ws-hint" style="padding:6px">Loading…</div>';
    AppUIDialog.show({ title: "Apps-manager backup", width: "520px", body: box, buttons: [{ text: "Close" }] });
    function render(c) {
      c = c || {};
      var mins = Math.round((c.interval || 300) / 60 * 10) / 10;
      box.innerHTML =
        '<p class="ai-dialog-hint" style="margin:0 0 8px">Mirror the pod\'s Common/Guest scratch + logs to the stable <b>apps-manager</b> store, so a reset pod auto-restores on startup (no SSH needed — covers guests).</p>' +
        '<table style="font-size:12px;line-height:1.7">' +
          '<tr><td style="color:var(--text-muted,#949ba4);padding-right:10px">Store URL</td><td><code>' + (c.url ? esc(c.url) : '<span style="color:var(--color-warning,#e0a500)">not configured (set APPS_MANAGER_URL)</span>') + '</code></td></tr>' +
          '<tr><td style="color:var(--text-muted,#949ba4)">Owner</td><td><code>' + esc(c.owner || "remote-ws") + '</code></td></tr>' +
          '<tr><td style="color:var(--text-muted,#949ba4)">Running</td><td>' + (c.running ? "yes" : "no") + '</td></tr>' +
          '<tr><td style="color:var(--text-muted,#949ba4)">Files on store</td><td>' + (c.remote_files == null ? "—" : c.remote_files) + '</td></tr>' +
        '</table>' +
        '<div style="display:flex;align-items:center;gap:14px;margin-top:12px;flex-wrap:wrap">' +
          '<label style="display:flex;align-items:center;gap:6px;font-size:13px"><input type="checkbox" id="am-en"' + (c.enabled ? " checked" : "") + '> Enabled</label>' +
          '<label style="display:flex;align-items:center;gap:6px;font-size:13px">Interval <input id="am-int" type="number" min="1" step="1" value="' + mins + '" style="width:70px"> min</label>' +
          '<button id="am-save" class="ai-btn ai-btn-primary" style="font-size:12px">Save</button>' +
          '<button id="am-run" class="ai-btn" style="font-size:12px"' + (c.configured ? "" : " disabled") + '>Back up now</button>' +
        '</div>' +
        '<div id="am-msg" class="ws-hint" style="font-size:11px;margin-top:8px;min-height:14px"></div>';
      var msg = box.querySelector("#am-msg");
      box.querySelector("#am-save").onclick = function () {
        var en = box.querySelector("#am-en").checked;
        var mn = parseFloat(box.querySelector("#am-int").value || "5");
        var secs = Math.max(30, Math.round(mn * 60));
        msg.textContent = "saving…";
        jpost("/v1/ws/am-backup", { enabled: en, interval: secs }).then(function (r) {
          if (r.ok || (r.j && r.j.ok)) { msg.textContent = "saved"; render(r.j); }
          else { msg.textContent = "save failed: " + ((r.j && r.j.error) || r.status); }
        }).catch(function (e) { msg.textContent = "error: " + e.message; });
      };
      box.querySelector("#am-run").onclick = function () {
        msg.textContent = "backing up…";
        jpost("/v1/ws/am-backup/run", {}).then(function (r) {
          var j = r.j || {};
          if (r.ok || j.ok) { msg.textContent = "pushed " + (j.pushed || 0) + ", skipped " + (j.skipped || 0); load(); }
          else { msg.textContent = "backup failed: " + (j.error || r.status); }
        }).catch(function (e) { msg.textContent = "error: " + e.message; });
      };
    }
    function load() {
      jget("/v1/ws/am-backup").then(function (r) { render(r.j || {}); })
        .catch(function (e) { box.innerHTML = '<p class="ai-dialog-hint">unavailable: ' + esc(e.message) + '</p>'; });
    }
    load();
  }
