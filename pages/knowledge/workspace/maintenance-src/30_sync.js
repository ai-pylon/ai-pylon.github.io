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
