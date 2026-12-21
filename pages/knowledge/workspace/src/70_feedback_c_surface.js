  function renderChatUnified(host) {
    state._rightTab = "chat";
    var mount = function () {
      if (!(window.AppUIAISidebar && window.AppUIAISidebar.create)) { return _chatUnavailable(host); }
      var _go = function () { _wsChatProfile().then(function (prof) { mountWith(prof); }); };
      // IMPROVEMENTS #30: the surface's backend is resolved ONCE at mount via
      // activeBackend(), which needs state.localKiro. Mounting before the
      // /v1/vfs/status probe landed made a fresh (guest, local-kiro) session's
      // first turn go to vendor LLM ("sign-in required") even though local kiro was
      // available. Resolve it first; any probe failure still mounts.
      if (state.localKiro === undefined && typeof _vfsStatusCached === "function") {
        _vfsStatusCached().then(function (r) {
          var d = (r && r.j) || {};
          if (typeof d.local_kiro === "boolean") state.localKiro = d.local_kiro;
        }).catch(function () {}).then(_go);
        return;
      }
      _go();
    };
    var mountWith = function (prof) {
      // NEXT #42: pre-warm the workspace kiro session as the sidebar mounts, so
      // the FIRST turn doesn't pay the cold ACP start (12-17 s for 'say hello').
      // workspace.kiro_status {warm:true} (one op): fire-and-forget, idempotent; skipped for the vendor LLM backend.
      try {
        var _be = (typeof activeBackend === "function") ? activeBackend() : "";
        if (_be !== (_altBackend() || {}).id && typeof jpost === "function" && Date.now() - (state._kiroWarmAt || 0) >= 10000) {
          state._kiroWarmAt = Date.now();
          fetch("/v1/apps/knowledge/workspace/workspace.kiro_status", { method: "POST", credentials: "same-origin",
            headers: { "Content-Type": "application/json" }, body: JSON.stringify({ warm: true }) }).catch(function () {});
        }
      } catch (e) {}
      // Cache the list of AVAILABLE workspaces so the chat context can mention
      // them (e.g. "cpi" when the current one is RRP). Refreshed on mount; kept
      // fresh by the workspace-changed signal the surface already listens to.
      var _refreshWsList = function () {
        try {
          jget("/v1/ws/workspace/list").then(function (r) {
            var j = (r && r.j) || {};
            var opts = j.options || [];
            state._wsListCache = {
              current: j.current || null,
              names: opts.map(function (o) {
                var nm = o.name || (o.path ? String(o.path).split(/[\\/]/).pop() : "");
                return nm + (o.current ? " (current)" : "");
              }).filter(Boolean)
            };
          }).catch(function () {});
        } catch (e) {}
      };
      _refreshWsList();
      try { window.addEventListener("workspace-changed", _refreshWsList); } catch (e) {}
      try {
        host.replaceChildren();
        var panel = document.createElement("div");
        panel.style.cssText = "height:100%;display:flex;flex-direction:column;min-height:0";
        host.appendChild(panel);
        // NEXT5 #12: the shared retrieval footer (AppUIChatUI.buildRetrievalFooter)
        // renders per-citation links that dispatch a bubbling 'appui:chat-cite'
        // {rel,path,line,uri}. Open them with the page's own open-at-line
        // (_ragOpen: preview handler → tree reveal → vfs deep link). A ws:// uri
        // with no rel is reduced to its rel (+ #L<n> line) first.
        panel.addEventListener("appui:chat-cite", function (ev) {
          try {
            var d = (ev && ev.detail) || {};
            var rel = d.rel || "", line = d.line || "";
            if (!rel && d.uri && /^ws:\/\//i.test(d.uri)) {
              var _m = String(d.uri).replace(/^ws:\/\/[^/]*\/?/i, "").split("#");
              rel = decodeURIComponent(_m[0] || "");
              if (!line && _m[1] && /^L\d+$/.test(_m[1])) line = _m[1].slice(1);
            }
            if (typeof _ragOpen === "function") _ragOpen(rel, d.path || "", line);
          } catch (e) {}
        });
        // IMPROVEMENTS_NEXT #6: a restored tool row asks for the FULL output its save truncated - the workspace
        // store kept it in its side store (/v1/ws/chat/tool_output), keyed by the row's output_ref
        panel.addEventListener("appui:chat-tool-full", function (ev) {
          var d = (ev && ev.detail) || {};
          var surf = state._wsChatSurface && state._wsChatSurface.surface;
          var sid = surf && surf.sessionId;
          if (!d.ref || !sid || typeof d.done !== "function") return;
          d.handled = true;
          jget("/v1/ws/chat/tool_output?session=" + encodeURIComponent(sid) + "&ref=" + encodeURIComponent(d.ref))
            .then(function (r) {
              var j = (r && r.j) || {};
              if (j.ok && j.output) d.done(j.output);
              else d.done(null, "Full output not kept - truncated when saved");
            }).catch(function () { d.done(null, "Could not load the full output"); });
        });
        // The Workspace chat IS the shared ai/llm_server stream (TOOL_PLATFORM #1): the same transport, tool scope
        // (the manifest chat_profile: workspace.rag.*, file/vfs, VIS, llm.describe_image, llm.fanout), 🔌 tool
        // wiring, agents, steering and attachments as every other AI sidebar. kiro turns go to THIS user's
        // Workspace kiro session through the 'ws-kiro' backend (workspace.kiro_turn). Per turn the page adds its
        // live view (currentLocation) and the shown viewer's read-only ops (turnScope).
        var _caps = { serverHistoryProvider: _wsChatHistoryProvider };   // conversations stay in the workspace store
        // the workspace's LINKS (code repos, docs, VIS) for the per-turn context - workspace.context is local
        // (registry + the root's .index.pylon.json, no SSH); loaded per root at mount and on a root change
        function _wsLinksWarm(rootAbs) {
          try {
            if (!rootAbs || state._wsLinksRoot === rootAbs) return;
            state._wsLinksRoot = rootAbs;
            fetch("/v1/apps/knowledge/workspace/workspace.context", {
              method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ workspace: rootAbs }) })
              .then(function (r) { return r.ok ? r.json() : {}; })
              .then(function (j) { if (state._wsLinksRoot === rootAbs) state._wsLinksCtx = (j && j.ok && Array.isArray(j.links)) ? j.links : []; })
              .catch(function () {});
          } catch (e) {}
        }
        try { _wsLinksWarm(typeof workspaceRoot === "function" ? workspaceRoot() : ""); } catch (e) {}
        var _b0 = (typeof activeBackend === "function" ? activeBackend() : "kiro");
        var sb = window.AppUIAISidebar.create({
          container: panel,
          surface: true,                       // unified AppUIChatSurface
          backend: _b0 === "kiro" ? "ws-kiro" : _b0,
          // manifest chat_profile (#10): grounding prompt + a stable per-chat
          // pool key so the workspace chat gets its own kiro driver.
          system: (prof && prof.system) || "",
          // the profile's tool scope (workspace.rag.*, file/vfs, VIS, roles, llm.describe_image/fanout) - on the
          // shared stream the server resolves it per turn (a big scope runs in VIS dynamic-loading mode)
          scope: (prof && Array.isArray(prof.scope)) ? prof.scope : undefined,
          profileId: WS_CHAT_PROFILE,
          placeholder: (prof && prof.placeholder) || undefined,
          capabilities: _caps,                 // host history provider
          // the read-only ops of the app showing the open file are this turn's extra tools
          turnScope: function () { return _wsViewerToolIds(); },
          turnBind: function () { return _wsViewerBind(); },
          // ⭐ workspace host capabilities:
          currentLocation: function () {
            var loc = { file: null, folder: null, root: null, files: null, workspaces: null };
            try {
              var c = _currentViewContext();
              if (c) { loc.file = c.current_file; loc.folder = c.current_folder; loc.root = c.root;
                       loc.files = c.current_folder_files; }
            } catch (e) {}
            // Always fill the ROOT even when nothing is open, so the chat still
            // knows which workspace it's in.
            if (!loc.root) { try { loc.root = (typeof workspaceRoot === "function" ? workspaceRoot() : "") || state.workspacePath || null; } catch (e) {} }
            // The APP showing the open file (an app previewer) + its live view —
            // the chat can analyse it with that app's bound viewer_* tools.
            try {
              var _av = (typeof window._wsActiveViewer === "function") ? window._wsActiveViewer() : null;
              if (_av) {
                var _vs = _av.state || {};
                loc.viewer = { app: _av.app_id, label: _av.label, file: _av.src, about: _av.about,
                               // catalog tools of that app - call them with src=<file> (and view=<view>)
                               tools: (_av.tools || []).map(function (t) { return _av.app_id + "." + t; }),
                               table: _vs.table || null, sql: _vs.sql || null, where: _vs.where || null,
                               rows: (_vs.rows != null ? _vs.rows : null), columns: _vs.columns || null, view: _vs.view || null,
                               accepts: _vs.accepts || null };
              }
              // the content TABS (what else is open) + the OTHER previewers that
              // can show the current file (the chat can open one in a new tab
              // with a ```ws-open``` reply block, e.g. charts with a SQL it wrote)
              try {
                var _tl = (state._contentTabs && state._contentTabs.list) ? state._contentTabs.list() : [];
                if (_tl && _tl.length) loc.tabs = _tl.map(function (t) {
                  return { name: t.name, active: !!t.active, app_page: String(t.path || "").indexOf("app-page:") === 0 };
                });
              } catch (e) {}
              var _cf = (_av && _av.src) || loc.file || "";
              if (_cf && typeof _wsPreviewersFor === "function") {
                var _alts = _wsPreviewersFor(String(_cf).split(/[\\/]/).pop()).filter(function (s) { return !_av || s.app_id !== _av.app_id; });
                if (_alts.length) loc.open_with = _alts.map(function (s) { return { app: s.app_id, label: s.label || s.app_id }; });
              }
            } catch (e) {}
            // Include the list of AVAILABLE workspaces (cached from
            // /v1/ws/workspace/list) so prompts like "what's in the cpi workspace"
            // are answerable — the model sees cpi exists even if RRP is current.
            try { loc.workspaces = (state._wsListCache && state._wsListCache.names) || null; } catch (e) {}
            // #16: tell the model WHERE it is in ws-uri terms, so a tool call can
            // be scoped without guessing host paths. Add the workspace NAME, the
            // open item's ws-uri (ws://<name>/<rel>), the selected tree nodes'
            // ws-uris, the linked code repos + their index state, and any nodes
            // the user explicitly added via 'Use as chat context' (#17).
            try {
              var _rootAbs = loc.root || "";
              var _name = String(_rootAbs).replace(/[\\/]+$/, "").replace(/\\/g, "/").split("/").pop() || "";
              loc.workspace = _name || null;
              var _norm = function (s) { return String(s || "").replace(/^vfs:\/\//i, "").replace(/\\/g, "/"); };
              var _relOf = function (absUrl) {
                var a = _norm(absUrl), r = _norm(_rootAbs).replace(/\/+$/, "");
                if (r && a.toLowerCase().indexOf(r.toLowerCase() + "/") === 0) return a.slice(r.length + 1);
                return null;
              };
              var _toUri = function (absUrl) {
                var rel = _relOf(absUrl);
                if (rel == null || !_name) return null;
                return (window.AppUIWorkspaceNav && AppUIWorkspaceNav.wsUri)
                  ? AppUIWorkspaceNav.wsUri(_name, rel) : ("ws://" + _name + "/" + rel);
              };
              if (loc.file) loc.open_uri = _toUri(loc.file);
              // linked code repos + index state: the workspace's own link entries (workspace.context - local,
              // no SSH; loaded per workspace ROOT the first time the chat asks, and kept) - else the RAG tab's
              // cache (#18)
              try { _wsLinksWarm(_rootAbs); } catch (e) {}
              try {
                var _wl = Array.isArray(state._wsLinksCtx) ? state._wsLinksCtx : [];
                var _code = _wl.filter(function (l) { return l && l.role === "code"; });
                if (_code.length) {
                  loc.linked_repos = _code.map(function (l) {
                    return { repo: l.name, ns: "code:" + l.name, target: l.target, indexed: !!l.indexed,
                             search: "workspace.code.find {repo:'" + l.name + "'} / workspace.rag.search {workspaces:['" +
                                     (_name || "") + "','code:" + l.name + "']}" };
                  });
                } else if (Array.isArray(state._ragLinked) && state._ragLinked.length) {
                  loc.linked_repos = state._ragLinked.map(function (ns) {
                    return { ns: ns, repo: String(ns).replace(/^code:/, "") };
                  });
                }
                var _oth = _wl.filter(function (l) { return l && l.role !== "code"; });
                if (_oth.length) loc.links = _oth.slice(0, 20).map(function (l) {
                  return { name: l.name, target: l.target, role: l.role || "" };
                });
              } catch (e) {}
              // (pinned 'Use as chat context' entries are 📌 chips in the surface's context row now)

              // #42: VIS nodes LINKED into this workspace (kind='vis' reference
              // nodes, cached by the Endpoint tree's link scan). Surface them as
              // the default navigation scope: {uri, title, description} so the
              // model can open/search them and cite vis:// in its answer.
              try {
                if (Array.isArray(state._wfVisLinks) && state._wfVisLinks.length) {
                  loc.linked_vis = state._wfVisLinks.slice(0, 20).map(function (v) {
                    return { uri: v.uri, title: v.title || "", description: (v.description || "").slice(0, 200) };
                  });
                }
              } catch (e) {}
            } catch (e) {}
            return (loc.root || loc.folder || loc.file || loc.workspaces
                    || loc.context_uris || loc.linked_vis) ? loc : null;
          },
          // #42 part 4: when the model emits a {type:"vis.open", uri} action
          // (its citation), open that node in the Endpoint tree so the cited
          // vis:// uri is navigable. Never auto-runs a write (VIS is read-only).
          onAction: function (type, payload) {
            try {
              if (type !== "vis.open" && type !== "vis.view") return;
              var uri = (payload && (payload.uri || payload.path)) || "";
              if (!uri || String(uri).indexOf("vis://") !== 0) return;
              if (typeof _visRevealInTree === "function") _visRevealInTree(uri);
            } catch (e) {}
          },
          saveLink: function () { try { return linkChatToFolder(); } catch (e) {} },
          // host UI tool calls THIS page performs (ui_open_tab / ui_set_view), if a backend emits them
          onToolCall: function (name, args) { try { _wsChatToolCall(name, args); } catch (e) {} },
          // the UI action protocol of every backend: a ```ws-open {…}``` / ```ws-view {…}``` block in the reply
          onResponse: function (reply) { try { _wsChatResponse(reply); } catch (e) {} },
          openInContent: function (md) {
            // open the transcript in the content area (reuse the bespoke opener
            // path when present; else no-op). Best-effort.
            try { if (typeof previewInline === "function") previewInline("chat.md", md); } catch (e) {}
          },
          // ⭐ WORKSPACE-UNIQUE dialogs preserved as extra bar actions — the
          // "good parts" of the bespoke chat kept while using the recent surface.
          hostActions: [
            { icon: "🧩", label: "MCP/Skills", title: "MCP servers & skills (enable tools)",
              run: function () { try { mcpSkillsDialog(); } catch (e) {} } },
            { icon: "🔧", label: "Agent", title: "Agent: the Workspace kiro session / restart / log, vendor LLM sign-in",
              run: function () { try { infoDialog(); } catch (e) {} } }
          ],
          setStatus: function (t) { try { status(t); } catch (e) {} }
        });
        state._wsChatSurface = sb;
        // pins made before the chat mounted -> 📌 chips
        try {
          (state._chatContextUris || []).forEach(function (p) { if (sb.surface && sb.surface.addContextChip) sb.surface.addContextChip(p).catch(function () {}); });
          state._chatContextUris = null;
        } catch (e) {}
      } catch (e) { _chatUnavailable(host, e); }
    };
    if (window.AppUIAISidebar && window.AppUIAISidebar.create) mount();
    else if (window.AppUIAssets && window.AppUIAssets.load) {
      host.innerHTML = '<div style="padding:12px;color:var(--text-muted,#888);font-size:12px">Loading chat\u2026</div>';
      window.AppUIAssets.load("aiSidebar").then(mount).catch(function (e) { _chatUnavailable(host, e); });
    } else { _chatUnavailable(host); }
  }
  function _chatUnavailable(host, err) {
    host.innerHTML = '<div style="padding:12px;color:var(--text-muted,#888);font-size:12px">The AI chat could not load' +
      (err && err.message ? ": " + esc(err.message) : "") + ' — reload the page.</div>';
  }

  // Feedback → the shared feedback surface (the SAME AppUIFeedback component,
  // via AppUIPanelApp sidebar type). Falls back to the bespoke renderFeedback.
  function renderFeedbackUnified(host) {
    state._rightTab = "feedback";
    var mount = function () {
      if (!(window.AppUIPanelApp && window.AppUIFeedback)) { return renderFeedback(host); }
      try {
        host.replaceChildren();
        var panel = document.createElement("div");
        panel.style.cssText = "height:100%;display:flex;flex-direction:column;min-height:0";
        host.appendChild(panel);
        host.__fbPicking = function (on) { state._fbPicking = !!on; };
        window.AppUIPanelApp.embedSidebar(
          { type: "feedback", label: "Feedback", bundle: "feedback",
            assets: ["/apps/documents/feedback/render-shared.js",
                     "/apps/documents/feedback/render-page.js",
                     "/apps/documents/feedback/render-sidebar.js",
                     "/apps/documents/feedback/app.js"] },
          panel, { hostApp: "knowledge/workspace" }
        );
      } catch (e) { renderFeedback(host); }
    };
    if (window.AppUIPanelApp && window.AppUIFeedback) mount();
    else if (window.AppUIAssets && window.AppUIAssets.load) {
      host.innerHTML = '<div style="padding:12px;color:var(--text-muted,#888);font-size:12px">Loading feedback\u2026</div>';
      window.AppUIAssets.load("feedback").then(mount).catch(function () { renderFeedback(host); });
    } else { renderFeedback(host); }
  }
