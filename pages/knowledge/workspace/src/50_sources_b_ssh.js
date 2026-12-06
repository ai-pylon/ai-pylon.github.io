  function _sshHostPicker(current, cb) {
    var hosts = [];
    try { (loadProfiles() || []).forEach(function (p) { if (p && p.host && hosts.indexOf(p.host) < 0) hosts.push(p.host); }); } catch (e) {}
    try { if (state.host && hosts.indexOf(state.host) < 0) hosts.unshift(state.host); } catch (e) {}
    // #3: ALSO offer saved SSH ACCOUNTS' endpoints (Accounts tab) so mounting
    // from a known server is one selection — not just the connect profiles. An
    // account's host comes from its endpoint (ssh://host) or its host field.
    var _acctHosts = {};
    try {
      (_accounts.list("ssh") || []).forEach(function (a) {
        var h = (a.host || (a.endpoint || "").replace(/^ssh:\/\//i, "")).trim();
        if (h) { if (hosts.indexOf(h) < 0) hosts.push(h); _acctHosts[h] = a.name || ""; }
      });
    } catch (e) {}
    // ALSO merge the shared saved-host registry from the CONNECTION app (same
    // source the terminal app uses). Each {alias, host} becomes a selectable
    // host; we tag it "(connection: <alias>)" and remember the alias→host map so
    // the remote folder browser can reach ANY saved host over SFTP, even one the
    // workspace isn't currently connected to. Fetched async, then the dialog is
    // built — a brief fetch keeps the picker a single, consistent list.
    var _connHosts = {};   // host(fqdn) -> alias
    function _buildPicker() {
      if (!(window.AppUIDialog && (AppUIDialog.show || AppUIDialog.open))) {
        var v = window.prompt("SSH host", current || (hosts[0] || "")); if (v) cb(String(v).trim()); return;
      }
      var body = document.createElement("div");
      body.innerHTML =
        '<label class="ai-dialog-field"><span class="ai-dialog-label">Saved SSH hosts / accounts</span>' +
          '<select id="shp-sel" class="ai-input" style="width:100%">' +
            (hosts.length ? "" : '<option value="">(no saved hosts — add one below)</option>') +
            hosts.map(function (h) {
              var _tag = (h === state.host) ? "  (connected)"
                       : (_connHosts[h] ? ("  (connection: " + _connHosts[h] + ")")
                       : (_acctHosts[h] ? ("  (account: " + _acctHosts[h] + ")") : ""));
              return '<option value="' + esc(h) + '"' + (h === current ? " selected" : "") + '>' + esc(h) + esc(_tag) + "</option>";
            }).join("") +
          '</select></label>' +
        '<label class="ai-dialog-field" style="margin-top:6px"><span class="ai-dialog-label">…or type a host</span>' +
          '<input id="shp-type" class="ai-input" type="text" placeholder="host.example.com" style="width:100%" value="' + esc(current && hosts.indexOf(current) < 0 ? current : "") + '"></label>' +
        '<div class="ws-hint" style="margin-top:6px">Pick a saved host (connection-app aliases included), or type one. A brand-new host needs credentials — use <b>Add / configure…</b> to connect it (it\'s then saved here).</div>';
      var _fn = window.AppUIDialog.show || AppUIDialog.open;
      _fn.call(AppUIDialog, {
        title: "Select SSH host", width: "460px", body: body,
        buttons: [
          { text: "Use this host", action: function () {
              var typed = (body.querySelector("#shp-type").value || "").trim();
              var sel = body.querySelector("#shp-sel");
              var h = typed || (sel && sel.value) || "";
              if (h) cb(h);
            } },
          { text: "Add / configure…", action: function () {
              // Full connect dialog for a NEW host (real credential config).
              try { if (typeof signInDialog === "function") signInDialog({ host: (body.querySelector("#shp-type").value || "").trim() || undefined }); } catch (e) {}
            } },
          { text: "Cancel" }
        ]
      });
    }
    // Pull connection-app saved hosts first (best-effort, short), then build.
    var _done = false;
    function _go() { if (_done) return; _done = true; _buildPicker(); }
    try {
      fetch("/v1/apps/platform/auth_ssh/host_list", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })
        .then(function (r) { return r.json(); })
        .then(function (d) {
          ((d && d.hosts) || []).forEach(function (hh) {
            var h = (hh.host || "").trim();
            if (!h) return;
            if (hosts.indexOf(h) < 0) hosts.push(h);
            _connHosts[h] = hh.alias || h;
          });
          _go();
        }).catch(_go);
      setTimeout(_go, 1500);   // don't hang the picker if the fetch stalls
    } catch (e) { _go(); }
  }

  // SUB-DIALOG: browse a connected SSH host's folders (the _remotePathPicker tree
  // in its own dialog) and return the chosen absolute path via ``cb(path)``.
