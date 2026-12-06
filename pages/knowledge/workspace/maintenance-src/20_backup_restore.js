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
