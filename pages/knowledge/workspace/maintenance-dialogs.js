export function createMaintenanceDialogs(host) {
  const { esc, status, jget, jpost, state, signInDialog } = host;
  // Shared byte-size formatter for this partial's preview/sync dialogs (#16: was
  // defined identically inside two dialog builders below).
  function fmtSize(n) { n = n || 0; return n < 1024 ? n + " B" : (n < 1048576 ? (n / 1024).toFixed(1) + " KB" : (n / 1048576).toFixed(1) + " MB"); }

  function _maintenanceReady(dlg, ready) {
    var root = dlg && (dlg.el || dlg);
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll("button").forEach(function (button) {
      if (/^(back up now|restore now|sync now)$/i.test(button.textContent.trim())) {
        button.disabled = !ready;
      }
    });
  }

  function backupRestoreDialog(kind) {
    var ready = false;
    var isBackup = kind === "backup";
    var ep = isBackup ? "/v1/ws/backup" : "/v1/ws/restore";
    var dirLabel = isBackup ? "pod → the remote host (push)" : "The remote host → pod (pull)";
    var box = document.createElement("div");
    box.innerHTML = '<div class="ws-hint">Checking what will be affected…</div>';
    var dlg = AppUIDialog.show({
      title: (isBackup ? "Back up" : "Restore") + " pod state",
      width: "520px", body: box,
      buttons: [{ text: (isBackup ? "Back up now" : "Restore now"), action: run, disabled: true },
                { text: "Cancel" }]
    });
    jpost(ep + "?preview=1", {}).then(function (r) {
      var j = (r && r.j) || {};
      if (!j.ok) { box.innerHTML = '<div class="ws-hint">' + esc(j.error || "preview failed") + '</div>'; return; }
      var items = j.items || [];
      var rows = items.map(function (it) {
        return '<tr><td style="padding:2px 8px">' + (it.kind === "token" ? "🔑" : "📄") + ' ' + esc(it.name) +
          '</td><td style="padding:2px 8px;text-align:right;color:var(--text-muted,#949ba4)">' + fmtSize(it.size) + '</td></tr>';
      }).join("");
      box.innerHTML =
        '<div style="font-size:12px;line-height:1.6">' +
        '<div style="margin-bottom:6px"><b>Direction</b>: ' + dirLabel + '</div>' +
        '<div style="margin-bottom:6px"><b>Repo</b>: <code>' + esc(j.repo || "") + '</code></div>' +
        (items.length
          ? ('<div style="margin-bottom:4px"><b>' + items.length + '</b> file' + (items.length === 1 ? '' : 's') + ' affected:</div>' +
             '<table style="width:100%;border-collapse:collapse;font-size:12px;max-height:220px;display:block;overflow:auto">' + rows + '</table>')
          : '<div class="ws-hint">Nothing to ' + (isBackup ? "back up" : "restore") + '.</div>') +
        (j.scratch_enabled ? '' : '<div class="ws-hint" style="font-size:11px;margin-top:6px">Scratch tree sync is OFF (set REMOTE_WS_BACKUP_SCRATCH=1 to include it).</div>') +
        '</div>';
      // Enable the primary button now that the preview is shown.
      ready = items.length > 0;
      _maintenanceReady(dlg, ready);
    }).catch(function (e) { box.innerHTML = '<div class="ws-hint">preview error: ' + esc(e.message) + '</div>'; });
    function run() {
      if (!ready) return false;
      status((isBackup ? "backing up" : "restoring") + " pod state…");
      if (dlg && AppUIDialog.close) AppUIDialog.close(dlg);
      jpost(ep, {}).then(function (x) {
        var j = (x && x.j) || {};
        if (j.ok) status((isBackup ? "backed up to " : "restored from ") + (j.repo || "devhost") +
          " (token:" + (Object.keys(j).some(function (k) { return /_token$/.test(k) && j[k]; }) ? "✓" : "–") + ", files:" + (j.scratch_files || 0) + ")");
        else status((isBackup ? "backup" : "restore") + " failed" + (j.error ? ": " + j.error : ""));
      }).catch(function (e) { status((isBackup ? "backup" : "restore") + " error: " + e.message); });
    }
  }

  // One-click BIDIRECTIONAL sync: pull (restore the remote host→here) then push (backup
  // here→the remote host) via /v1/ws/sync. the remote host repo is the shared exchange point
  // between this instance (native dev or pod) and the other side, so running
  // Sync on each converges both. Previews BOTH legs first, then runs on confirm.
  function syncDialog() {
    var ready = false;
    if (!(window.AppUIDialog && AppUIDialog.show)) { status("dialog unavailable"); return; }
    if (!(state.vfs && state.user && state.user !== "guest")) {
      status("Connect to your remote first — sync needs the SSH session.");
      signInDialog(); return;
    }
    var box = document.createElement("div");
    box.innerHTML = '<div class="ws-hint">Checking both directions…</div>';
    var dlg = AppUIDialog.show({
      title: "Sync local ↔ the remote host", width: "560px", body: box,
      buttons: [{ text: "Sync now", action: run, disabled: true }, { text: "Cancel" }]
    });
    function leg(title, items, dir) {
      items = items || [];
      var changed = items.filter(function (it) { return it.status !== "unchanged"; });
      var rows = (dir === "push" ? changed : items).map(function (it) {
        var tag = it.status ? (' <span class="ws-hint" style="font-size:10px">[' + esc(it.status) + ']</span>') : "";
        return '<tr><td style="padding:2px 8px">' + (it.kind === "token" ? "🔑" : (it.kind === "mcp" ? "🔧" : "📄")) +
          ' ' + esc(it.name) + tag + '</td><td style="padding:2px 8px;text-align:right;color:var(--text-muted,#949ba4)">' +
          fmtSize(it.size) + '</td></tr>';
      }).join("");
      var n = (dir === "push" ? changed.length : items.length);
      return '<div style="margin:8px 0 4px"><b>' + esc(title) + '</b> — <b>' + n + '</b> file' + (n === 1 ? '' : 's') + '</div>' +
        (n ? '<table style="width:100%;border-collapse:collapse;font-size:12px;max-height:140px;display:block;overflow:auto">' + rows + '</table>'
           : '<div class="ws-hint">nothing</div>');
    }
    jpost("/v1/ws/sync?preview=1", {}).then(function (r) {
      var j = (r && r.j) || {};
      if (!j.ok) { box.innerHTML = '<div class="ws-hint">' + esc(j.error || "preview failed") + '</div>'; return; }
      var pull = j.pull || {}, push = j.push || {};
      var pullN = (pull.items || []).length;
      var pushN = (push.items || []).filter(function (it) { return it.status !== "unchanged"; }).length;
      box.innerHTML =
        '<div style="font-size:12px;line-height:1.5">' +
        '<div style="margin-bottom:4px"><b>Repo</b>: <code>' + esc(j.repo || "") + '</code></div>' +
        '<div class="ws-hint" style="font-size:11px;margin-bottom:6px">Pulls newer files from the remote host first, then pushes your local changes up (identical files are skipped).</div>' +
        leg("⬇ Pull (the remote host → here)", pull.items, "pull") +
        leg("☁ Push (here → the remote host)", push.items, "push") +
        '</div>';
      ready = pullN > 0 || pushN > 0;
      _maintenanceReady(dlg, ready);
    }).catch(function (e) { box.innerHTML = '<div class="ws-hint">preview error: ' + esc(e.message) + '</div>'; });
    function run() {
      if (!ready) return false;
      status("syncing local ↔ the remote host…");
      if (dlg && AppUIDialog.close) AppUIDialog.close(dlg);
      jpost("/v1/ws/sync", {}).then(function (x) {
        var j = (x && x.j) || {};
        if (j.ok) {
          var pulled = j.pulled || {}, pushed = j.pushed || {};
          var pf = (pulled.common_files || 0) + (pulled.guest_files || 0) + (pulled.mcp_files || 0);
          status("synced with " + (j.repo || "devhost") + " — pulled " + pf + ", pushed " +
            ((pushed.scratch_files || 0) + (pushed.mcp_files || 0)) + " file(s)");
        } else { status("sync failed" + (j.error ? ": " + j.error : "")); }
      }).catch(function (e) { status("sync error: " + e.message); });
    }
  }

  // Admin: configure the apps-manager backup (the stable fleet store that mirrors
  // the pod Common/Guest scratch + logs, so an ephemeral-pod reset auto-recovers).
  // Enable/disable + interval (seconds) + "Back up now". Persisted server-side;
  // takes effect live.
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
  return { backupRestoreDialog, syncDialog, amBackupDialog };
}
