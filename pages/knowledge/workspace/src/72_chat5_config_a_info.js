  // 🔧 Agent dialog: the user's WORKSPACE KIRO SESSION (what the chat's 'ws-kiro' backend talks to) - its
  // session, active workspace, skills, restart / log - and the vendor LLM sign-in. The chat's backend + model are
  // picked in the shared chat surface's ⚙️ LLM menu (TOOL_PLATFORM #1: the Workspace chat is the shared
  // ai/llm_server stream; the legacy loop's knobs - tool budgets, fan-out, vision routing - went with it).
  // Chat analytics (replaces the retired chat_log stats dialog): ai/llm_server's cross-backend request
  // telemetry for the last 24 h - per backend/model: calls, errors, p50/p95 latency.
  function _paintChatTelemetry(box) {
    var host = box.querySelector("#ws-tele");
    if (!host) { host = document.createElement("div"); host.id = "ws-tele"; host.style.cssText = "margin:10px 0 4px;font-size:11px"; box.appendChild(host); }
    host.textContent = "LLM usage (24 h): loading…";
    fetch("/v1/apps/ai/llm_server/telemetry_stats", { method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify({ hours: 24 }) })
      .then(function (r) { return r.json(); }).then(function (j) {
        var rows = (j && j.ok && j.stats) || [];
        host.replaceChildren();
        var h = document.createElement("b"); h.textContent = "LLM usage (24 h, " + ((j && j.total) || 0) + " calls)"; host.appendChild(h);
        if (!rows.length) { var e = document.createElement("div"); e.className = "ws-hint"; e.textContent = "no recorded calls"; host.appendChild(e); return; }
        var t = document.createElement("table"); t.style.cssText = "border-collapse:collapse;margin-top:4px;width:100%";
        var hd = ["backend", "model", "calls", "errors", "p50", "p95"];
        var tr = document.createElement("tr");
        hd.forEach(function (x) { var th = document.createElement("th"); th.textContent = x; th.style.cssText = "text-align:left;padding:1px 6px;border-bottom:1px solid var(--border)"; tr.appendChild(th); });
        t.appendChild(tr);
        rows.slice(0, 12).forEach(function (s) {
          var r2 = document.createElement("tr");
          [s.backend, s.model, s.count, s.errors, Math.round((s.p50_ms || 0) / 100) / 10 + " s", Math.round((s.p95_ms || 0) / 100) / 10 + " s"]
            .forEach(function (v) { var td = document.createElement("td"); td.textContent = String(v == null ? "" : v); td.style.padding = "1px 6px"; r2.appendChild(td); });
          t.appendChild(r2);
        });
        host.appendChild(t);
      }).catch(function () { host.textContent = "LLM usage: unavailable"; });
  }
  function _fillInfoRender(box) {
    box.innerHTML = '<div class="ws-hint">Loading…</div>';
    var signedIn = !!(state.user && state.user !== "guest" && state.vfs);
    var kiroUsable = signedIn || localKiroReady();
    // The alternate chat backend's sign-in row (an app pack's page module: WorkspaceExt.chatBackend).
    var alt = _altBackend(), altName = alt ? esc(alt.label || alt.id) : "";
    var eaiHtml = alt ? ('<div id="ws-eai" style="margin:8px 0"><b>' + altName + '</b>: <span class="ws-hint">checking…</span></div>') : '';
    var hint = '<div class="ws-hint" style="font-size:11px;margin-top:8px">Backend + model: the chat’s ⚙️ menu — <b>ws-kiro</b> is this kiro session' +
      (alt ? ', <b>' + altName + '</b> ' + esc(alt.hint || "the alternate backend") : '') + '.</div>';
    var paintAlt = function () {
      _paintChatTelemetry(box);
      if (!alt) return;
      Promise.resolve(alt.status()).then(function (authed) {
        var el = box.querySelector("#ws-eai"); if (!el) return;
        el.innerHTML = '<b>' + altName + '</b>: ' + (authed ? '<span style="color:#3ba55d">signed in ✓</span> ' : '<span style="color:#faa61a">not signed in</span> ') +
          (authed ? '<button id="ws-eai-logout" class="ai-btn" style="font-size:11px">🚪 Sign out</button>'
                  : '<button id="ws-eai-login" class="ai-btn" style="font-size:11px">🔑 Sign in…</button>');
        var lb = box.querySelector("#ws-eai-login");
        if (lb) lb.onclick = function () { alt.login(function () { paintAlt(); }); };
        var ob = box.querySelector("#ws-eai-logout");
        if (ob) ob.onclick = function () { Promise.resolve(alt.logout()).then(function () { status(altName + " signed out"); paintAlt(); }); };
      }).catch(function (e) { var el = box.querySelector("#ws-eai"); if (el) el.innerHTML = '<b>' + altName + '</b>: <span class="ws-hint">status unavailable: ' + esc(e.message) + '</span>'; });
    };
    if (!kiroUsable) {
      box.innerHTML =
        '<div style="font-size:12px;line-height:1.6">' +
        '<div style="margin:6px 0"><b>Kiro session</b>: <span style="color:#faa61a">needs a remote connection</span> — kiro runs on your remote host.</div>' +
        '<div style="margin:6px 0"><button id="ws-kiro-connect" class="ai-btn" style="font-size:11px">🔌 Connect to a remote…</button></div>' +
        eaiHtml + hint + '</div>';
      var cb = box.querySelector("#ws-kiro-connect");
      if (cb) cb.onclick = function () { signInDialog(); };
      paintAlt();
      return;
    }
    Promise.all([
      jpost("/v1/ws/info", { mounts: (state.mounts || []).map(function (m) { return m.path; }) }),
      jget("/v1/ws/status").catch(function () { return { j: {} }; })
    ]).then(function (res) {
      var r = res[0], st = (res[1] && res[1].j) || {};
      if (!r.ok || !r.j.ok) { box.innerHTML = '<div class="ws-hint">' + esc((r.j && r.j.error) || "connect first") + '</div>' + eaiHtml + hint; paintAlt(); return; }
      var d = r.j;
      var skills = (d.skills || []).map(function (s) {
        return '<div style="margin:3px 0">• <b>' + esc(s.name) + '</b>' + (s.desc ? ' — <span class="ws-hint">' + esc(s.desc) + '</span>' : '') + '</div>';
      }).join("") || "<i>none</i>";
      var agents = (d.agents || []).map(function (a) { return esc(a.name || a); }).join(", ") || "—";
      // ACTIVE workspace (authoritative) vs the kiro AGENT cwd (set at agent launch, lags a switch)
      var _activeWs = "";
      try { _activeWs = (typeof workspaceRoot === "function" ? workspaceRoot() : "") || state.workspacePath || ""; } catch (e) { _activeWs = state.workspacePath || ""; }
      var _agentCwd = d.workspace || "";
      var _norm = function (p) { return String(p || "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase(); };
      var _cwdDiffers = _agentCwd && _norm(_agentCwd) !== _norm(_activeWs);
      box.innerHTML =
        '<div style="font-size:12px;line-height:1.6">' +
        '<div style="margin:6px 0"><b>Kiro session</b> <span class="ws-hint">(' + ((localKiroReady() && !signedIn) ? 'local, in-process kiro-cli' : 'detached agent on your remote') + ')</span>: <code>' + esc(st.session || d.session || "—") + '</code>' +
          (st.resumed ? ' <span class="ws-hint">(resumed)</span>' : '') + '</div>' +
        '<div style="margin:6px 0"><b>Workspace</b> (active):<br><code>' + esc(_activeWs || "—") + '</code>' +
          ' <a href="#" id="ws-chg-ws" style="font-size:11px">change…</a></div>' +
        (_cwdDiffers ? ('<div style="margin:6px 0"><b>Agent save dir</b> <span class="ws-hint" style="font-size:10px">(kiro cwd — updates on agent restart)</span>:<br><code>' + esc(_agentCwd) + '</code></div>') : '') +
        '<div style="margin:6px 0"><b>Skills</b>:<br>' + skills + '</div>' +
        '<div style="margin:6px 0"><b>Agents</b>: ' + agents + '</div>' +
        '<div style="margin:10px 0 2px;display:flex;gap:6px;flex-wrap:wrap">' +
          '<button id="ws-cfg-restart" class="ai-btn" style="font-size:11px">↻ Restart agent</button>' +
          '<button id="ws-cfg-log" class="ai-btn" style="font-size:11px">📜 Agent log</button>' +
          '<button id="ws-cfg-sources" class="ai-btn" style="font-size:11px">🗂 Sources</button>' +
        '</div>' + eaiHtml + hint + '</div>';
      var chg = box.querySelector("#ws-chg-ws");
      if (chg) chg.onclick = function (e) { e.preventDefault(); changeWorkspaceDialog(); };
      var rb = box.querySelector("#ws-cfg-restart");
      if (rb) rb.onclick = function () { jpost("/v1/ws/restart", {}).then(function () { status("agent restarted"); fillInfo(box); }); };
      var lb = box.querySelector("#ws-cfg-log"); if (lb) lb.onclick = function () { showAgentLog(); };
      var sb = box.querySelector("#ws-cfg-sources"); if (sb) sb.onclick = function () { manageSourcesDialog(); };
      paintAlt();
    }).catch(function (e) { box.innerHTML = '<div class="ws-hint">' + esc(e.message) + '</div>' + eaiHtml + hint; paintAlt(); });
  }
