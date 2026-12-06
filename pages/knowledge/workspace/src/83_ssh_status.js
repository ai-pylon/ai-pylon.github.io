  // Bottom-right SSH connection status indicator: a small CLICKABLE group
  // (colored dot + status text). ONLY this group opens the status dialog —
  // clicking elsewhere on the statusbar does nothing (the group is the only
  // element with the handler, sized to its content via display:inline-flex +
  // width:auto, pushed right with margin-left:auto).
  function sshDot(color, label) {
    state.sshState = { color: color, label: label };
    var sb = document.getElementById("app-statusbar");
    if (!sb) return;
    var el = document.getElementById("ws-sshdot");
    if (!el) {
      sb.style.display = "flex"; sb.style.alignItems = "center";
      el = document.createElement("span");
      el.id = "ws-sshdot";
      // width:auto + inline-flex → the group hugs its content; margin-left:auto
      // right-aligns it. cursor:pointer only on this group.
      el.style.cssText = "margin-left:auto;margin-right:12px;cursor:pointer;" +
        "display:inline-flex;align-items:center;gap:6px;width:auto;padding:2px 6px;border-radius:4px";
      el.onmouseenter = function () { el.style.background = "var(--bg-elevated,#313338)"; };
      el.onmouseleave = function () { el.style.background = ""; };
      el.onclick = sshStatusDialog;   // the ONLY statusbar click target
      sb.appendChild(el);
    }
    var map = { green: "#3ba55d", yellow: "#e0a500", red: "#ed4245" };
    el.innerHTML =
      '<span style="display:inline-block;width:9px;height:9px;border-radius:50%;flex:0 0 auto;' +
      'background:' + (map[color] || "#888") + '"></span>' +
      '<span class="ws-hint" style="font-size:11px">' + esc(label || color) + '</span>';
    el.title = "SSH " + (state.host || "remote") + ": " + (label || color) + " — click for details";
  }
  function sshStatusDialog() {
    // The dot label can go STALE (e.g. a transient chat need_cred flipped
    // state.vfs=false but the server cred was actually fine, or a hidden tab
    // skipped the poll). Re-verify against the cheap /v1/vfs/status (reports
    // whether the server holds a cred — NO SSH) and CORRECT state.vfs + the dot
    // so the dialog shows the truth, not a stale flag.
    jget("/v1/vfs/status").then(function (r) {
      var d = (r && r.j) || {};
      if (typeof d.local_workspace === "boolean") state.localWorkspace = d.local_workspace;
      if (d.self_fs) state.selfFs = d.self_fs;
      if (d.self_endpoint) {
        state.selfEndpoint = String(d.self_endpoint);
        // display host label = endpoint host (strip scheme + base)
        state.selfHost = String(d.self_endpoint).replace(/^[a-z]+:\/\//i, "").split("/")[0].toLowerCase();
      }
      if (d.agent_host) state.agentHost = String(d.agent_host).toLowerCase();
      if (typeof d.local_kiro === "boolean") state.localKiro = d.local_kiro;
      if (d.self_fs) state.selfFs = d.self_fs;   // {enabled, writable, host} — real (local) FS root
      if (typeof d.has_cred === "boolean") {
        var was = state.vfs;
        var _recentLogout = state._explicitLogout && (Date.now() - state._explicitLogout < 10000);
        state.vfs = d.has_cred && !_recentLogout;
        if (d.has_cred && !was && !_recentLogout) {
          // Server has a cred the client had marked gone → re-sync identity.
          applyIdentity({ user: d.user || state.user, host: d.host || state.host,
                          displayName: d.user || state.displayName, connected: true });
        } else {
          try { pollSsh(); } catch (e) {}
        }
      }
    }).catch(function () {}).then(_renderStatusDialog);
  }
  function _renderStatusDialog() {
    var s = state.sshState || {};
    var connected = !!(state.vfs && state.user && state.user !== "guest");
    var lines =
      "SSH: " + (s.label || s.color) + "\n" +
      "Remote host: " + (state.host || "—") + "\n" +
      "User: " + (state.user || "—") + "\n" +
      "Credential: " + (state.vfs ? "loaded (session)" : "none") + "\n" +
      "Workspace: " + (state.workspacePath || "(default)") + "\n" +
      "Mounts: " + (state.mounts.length ? state.mounts.map(function (m) { return m.path; }).join(", ") : "none") +
      (_lastStatus ? "\n\nLast: " + _lastStatus : "");
    if (window.AppUIDialog && AppUIDialog.show) {
      // Primary action mirrors connection state: Disconnect when connected,
      // Connect (opens the connect dialog) when not. We do NOT call the heavy
      // /v1/ws/status here (it spins up the on-devhost agent bridge and can block).
      var primary = connected
        ? { text: "Disconnect", action: function () { doDisconnect(); } }
        : { text: "Connect", action: function () { signInDialog(); } };
      AppUIDialog.show({ title: "Connection status",
        body: '<pre style="white-space:pre-wrap;font-size:12px;margin:0">' + esc(lines) + '</pre>',
        buttons: [primary, { text: "Close" }] });
    }
  }
  function pollSsh() {
    var signedIn = !!(state.user && state.user !== "guest");
    if (!signedIn) { sshDot("red", "not connected"); return; }
    if (!state.vfs) {
      // state.vfs may be STALE (a transient need_cred flipped it). Re-check the
      // cheap server cred probe; if the server actually holds the cred, SELF-HEAL
      // back to connected instead of showing "no remote cred" forever.
      sshDot("yellow", "no remote cred");
      jget("/v1/vfs/status").then(function (r) {
        var _recentLogout = state._explicitLogout && (Date.now() - state._explicitLogout < 10000);
        if (r && r.j && r.j.has_cred && !_recentLogout) {
          state.vfs = true;
          sshDot("green", "connected");
          try { syncAccount(); } catch (e) {}
        }
      }).catch(function () {});
      return;
    }
    jgetT("/v1/ws/status", 2500).then(function (r) {
      var conn = r.j && r.j.conn;
      if (r.timedOut) {
        // The backend status call is slow (degraded remote SSH). Don't hang or
        // flap — keep showing the last-good state, just annotate "remote slow",
        // and use the cheap cred probe to confirm we're still authenticated.
        sshDot(state._lastSshColor === "green" ? "green" : "yellow", "remote slow");
        return;
      }
      if (r.ok && r.j && (r.j.ev === "status" || (conn && conn.connected))) {
        sshDot("green", "connected"); state._lastSshColor = "green";
        state._credLostPrompted = false;   // healthy → reset the one-shot guard
      } else if (r.j && r.j.starting) {
        // Agent not cold-started yet (cred present) — NOT a lost session.
        sshDot("green", "connected"); state._lastSshColor = "green";
        state._credLostPrompted = false;
      } else if (r.status === 409 || (r.j && (r.j.need_cred || r.j.session_expired))) {
        // We BELIEVE we're connected but the pod reports not-connected — confirm
        // via the cheap cred probe; only if the cred is REALLY gone do we reset +
        // prompt reconnect ONCE (a transient timeout keeps the dot yellow).
        // GRACE WINDOW: right after a connect the cred/bridge are still settling
        // (the status poll can race the session-cookie/cred write), so a
        // need_cred in the first few seconds is NOT a real expiry — hold the dot
        // yellow and skip the prompt until the grace passes.
        if (state._connectedAt && (Date.now() - state._connectedAt) < 6000) {
          sshDot("yellow", "connecting…"); state._lastSshColor = "yellow";
          return;
        }
        jgetT("/v1/vfs/status", 2500).then(function (vr) {
          var hasCred = vr && vr.j && vr.j.has_cred;
          if (!hasCred && !vr.timedOut) {
            sshDot("yellow", "session expired"); state._lastSshColor = "yellow";
            if (!state._credLostPrompted) {
              state._credLostPrompted = true;
              try { applyIdentity({ user: null, host: state.host, connected: false }); } catch (e) {}
              if (window.AppUI && AppUI.toast) AppUI.toast("Your remote session expired — reconnect to continue.", "warn");
              if (typeof signInDialog === "function") { try { signInDialog(); } catch (e) {} }
            }
          } else {
            sshDot("yellow", "remote slow");   // cred OK (or probe slow), remote just slow
          }
        });
      }
      else if (conn && conn.connected === false) { sshDot("yellow", "idle"); }
      else { sshDot("yellow", "ready"); }
    });
  }

