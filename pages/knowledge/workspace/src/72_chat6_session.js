  function renderSession(host) {
    host.innerHTML = '<div style="padding:10px" id="ws-sess" class="ws-hint">Loading…</div>';
    // Skip the ws/status poll until a remote credential exists. Pre-connect the
    // backend answers 409 ("not connected") which the browser logs as a console
    // error — harmless but noisy. Show a quiet prompt instead.
    var signedIn = !!(state.user && state.user !== "guest");
    if (!signedIn || !state.vfs) {
      // NOT connected to a remote → there is no kiro session on your remote host (that's a
      // remote-only concept). With an alternate chat backend (an app pack's) the AI chat still works and the
      // transcript is saved locally (localStorage), so explain that rather than
      // implying the session is broken/pending.
      var el0 = host.querySelector("#ws-sess");
      var _alt0 = _altBackend(), _altNm = _alt0 ? esc(_alt0.label || _alt0.id) : "";
      if (el0) {
        el0.innerHTML =
          (_alt0 ? ('<div><b>' + _altNm + ' mode</b> (no remote connection)</div>' +
          '<div class="ws-hint" style="margin-top:6px">You can chat with ' + _altNm + ' right now — ' +
          'no sign-in required. Your conversation is saved on this device ' +
          '(localStorage) and restored on reload.</div>') : '<div><b>No remote connection</b></div>') +
          '<div class="ws-hint" style="margin-top:6px">Connect to a remote host to use ' +
          '<b>kiro</b> with your files + a persistent server-side session.</div>' +
          '<div style="margin-top:10px"><button id="ws-sess-connect" class="ai-btn" ' +
          'style="font-size:11px">Connect…</button></div>';
        var cb = host.querySelector("#ws-sess-connect");
        if (cb) cb.onclick = function () { signInDialog(); };
      }
      return;
    }
    jget("/v1/ws/status").then(function (r) {
      var el = host.querySelector("#ws-sess"); if (!el) return;
      if (r.ok && r.j && r.j.ev === "status") {
        el.innerHTML = "Remote host: <b>" + esc(state.host) + "</b><br>kiro session: <code>" +
          esc(r.j.session || "?") + "</code>" + (r.j.resumed ? " (resumed)" : "") +
          "<br>workspace: where kiro saves I/O<br>mount: read-only reference folder" +
          '<div style="margin-top:10px;display:flex;gap:6px">' +
            '<button id="ws-restart" class="ai-btn" style="font-size:11px">↻ Restart agent</button>' +
            '<button id="ws-agentlog" class="ai-btn" style="font-size:11px">📜 Agent log</button>' +
            '<button id="ws-perf" class="ai-btn" style="font-size:11px">⏱ Perf</button>' +
          '</div>';
        var rb = host.querySelector("#ws-restart");
        if (rb) rb.onclick = function () {
          if (!window.confirm("Restart your detached remote agent? The next request cold-starts it.")) return;
          rb.disabled = true; status("restarting agent …");
          jpost("/v1/ws/restart", {}).then(function (x) {
            status(x.ok && x.j && x.j.ok ? "agent restarted" : ("restart failed: " + ((x.j && x.j.error) || x.status)));
            rb.disabled = false; renderSession(host);
          }).catch(function (e) { status("restart failed: " + e.message); rb.disabled = false; });
        };
        var lb = host.querySelector("#ws-agentlog");
        if (lb) lb.onclick = function () { showAgentLog(); };
        var pb = host.querySelector("#ws-perf");
        if (pb) pb.onclick = function () { showMetrics(); };
      } else { el.textContent = (r.j && r.j.error) || "connect to begin"; }
    });
  }
  // Observability: tail the detached on-devhost agent.log in a dialog (read-only).
  function showAgentLog() {
    if (!(window.AppUIDialog && (AppUIDialog.show || AppUIDialog.open))) { status("dialog unavailable"); return; }
    var dlg = _dlgOpen({ title: "Remote agent log", width: 720,
    render: function (body) {
      body.innerHTML = '<pre id="ws-alog" style="white-space:pre-wrap;max-height:60vh;overflow:auto;'
        + 'font-size:11px;line-height:1.4;margin:0;padding:8px;background:var(--bg-elevated,#2b2d31)">Loading…</pre>';
    },
    actions: [{ label: "Close" }, { label: "↻ Refresh", primary: true, keepOpen: true, onClick: function () { load(); } }], });
    function load() {
      jget("/v1/ws/agent-log?lines=300").then(function (r) {
        var pre = dlg.el.querySelector("#ws-alog"); if (!pre) return;
        if (r.ok && r.j && r.j.ok) { pre.textContent = r.j.log || "(empty)"; pre.scrollTop = pre.scrollHeight; }
        else if (r.j && r.j.need_cred) { pre.textContent = "Connect to view the agent log."; }
        else { pre.textContent = "Error: " + ((r.j && r.j.error) || r.status); }
      }).catch(function (e) { var pre = dlg.el.querySelector("#ws-alog"); if (pre) pre.textContent = "Error: " + e.message; });
    }
    load();
  }
  // Observability: live per-operation timing (counts + p50/p95/max) so the user
  // can see whether the remote VFS is fast. Reads the in-memory gauge at
  // /v1/ws/metrics (resets on pod restart). Read-only + non-sensitive.
  function showMetrics() {
    if (!(window.AppUIDialog && (AppUIDialog.show || AppUIDialog.open))) { status("dialog unavailable"); return; }
    var dlg = _dlgOpen({ title: "Remote performance", width: 760,
    render: function (body) {
      body.innerHTML = '<div id="ws-perfbox" style="font-size:12px">Loading…</div>';
    },
    actions: [{ label: "Close" }, { label: "↻ Refresh", primary: true, keepOpen: true, onClick: function () { load(); } }], });
    function _row(op, s) {
      var warn = (s.p95_ms > 2000) ? ';color:var(--danger,#e5534b)' : (s.p95_ms > 500 ? ';color:var(--warn,#d8a657)' : '');
      return '<tr style="border-top:1px solid var(--border,#3f4147)' + warn + '">' +
        '<td style="padding:3px 8px;font-family:monospace">' + esc(op) + '</td>' +
        '<td style="padding:3px 8px;text-align:right">' + s.count + (s.errors ? ' <span style="color:var(--danger,#e5534b)">(' + s.errors + ' err)</span>' : '') + '</td>' +
        '<td style="padding:3px 8px;text-align:right">' + s.p50_ms + '</td>' +
        '<td style="padding:3px 8px;text-align:right">' + s.p95_ms + '</td>' +
        '<td style="padding:3px 8px;text-align:right">' + s.max_ms + '</td>' +
        '<td style="padding:3px 8px;text-align:right">' + s.last_ms + '</td></tr>';
    }
    function load() {
      jget("/v1/ws/metrics").then(function (r) {
        var box = dlg.el.querySelector("#ws-perfbox"); if (!box) return;
        var ops = (r.j && r.j.ops) || {};
        var names = Object.keys(ops).sort();
        if (!names.length) { box.innerHTML = '<div class="ws-hint">No operations recorded yet — browse the tree / open a file, then refresh.</div>'; return; }
        var rows = names.map(function (op) { return _row(op, ops[op]); }).join("");
        box.innerHTML =
          '<div class="ws-hint" style="margin-bottom:6px">uptime ' + ((r.j && r.j.uptime_s) || 0) + 's · latencies in ms (p95 &gt;2000 = red, &gt;500 = amber)</div>' +
          '<table style="width:100%;border-collapse:collapse">' +
            '<tr style="text-align:left;color:var(--text-dim,#9aa0a6)">' +
              '<th style="padding:3px 8px">op</th><th style="padding:3px 8px;text-align:right">count</th>' +
              '<th style="padding:3px 8px;text-align:right">p50</th><th style="padding:3px 8px;text-align:right">p95</th>' +
              '<th style="padding:3px 8px;text-align:right">max</th><th style="padding:3px 8px;text-align:right">last</th></tr>' +
            rows +
          '</table>';
      }).catch(function (e) { var box = dlg.el.querySelector("#ws-perfbox"); if (box) box.textContent = "Error: " + e.message; });
    }
    load();
  }
  // the SHARED library (AppUICore.renderMarkdown, which wraps marked with a
  // fallback) instead of a hand-rolled renderer. User messages stay plain
  // (escaped) text. Falls back to escaped text where AppUICore isn't loaded
  // (e.g. the AppForge shim-only branch).
  // --- tool-call row rendering (module-level so BOTH the live stream and a
  // restored/repainted transcript render identically) ---------------------- //
