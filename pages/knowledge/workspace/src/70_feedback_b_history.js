  // The AI sidebar's SERVER HISTORY provider: conversations live in the WORKSPACE's own store
  // (/v1/ws/chat/{save,list,load,delete} -> .pylon-ws/chats/<id>.json) rather than llm_server's, so they travel
  // with the workspace and can be linked into a folder (🔗). The surface passes its conversation id once saved.
  var _wsSavedN = Object.create(null);   // session id -> messages already stored (append-mode autosave)
  var _wsChatHistoryProvider = {
    save: function (b) {
      var sid = (b && b.id) || _wsNewChatId();
      // keep EVERY field of a message the surface hands over (tool calls, reasoning, timestamp, usage, timing,
      // ids) - a restored conversation then renders exactly like the live one; `text` is the store's name for
      // `content`
      var hist = ((b && b.messages) || []).map(function (m) {
        var o = { role: m.role, text: m.content };
        Object.keys(m || {}).forEach(function (k) { if (k !== "role" && k !== "content" && m[k] != null) o[k] = m[k]; });
        // IMPROVEMENTS_NEXT #36: a tool-heavy turn can carry MBs of tool output; the store keeps at most
        // 50k chars per row (600 in the transcript + the rest in its side store), so never upload more
        if (Array.isArray(o.tool_calls)) {
          o.tool_calls = o.tool_calls.map(function (tc) {
            if (!tc || typeof tc !== "object") return tc;
            var out = tc.output;
            if (out != null && typeof out !== "string") { try { out = JSON.stringify(out); } catch (e) { out = String(out); } }
            if (typeof out === "string" && out.length > 50000) {
              var c = Object.assign({}, tc); c.output = out.slice(0, 50000); c.output_chars = out.length; return c;
            }
            return tc;
          });
        }
        return o;
      });
      var meta = (b && b.meta) || undefined;
      var full = function () {
        var title = "";
        try { var u0 = (b.messages || []).filter(function (m) { return m.role === "user"; })[0]; title = u0 ? String(u0.content).slice(0, 80) : ""; } catch (e) {}
        return jpost("/v1/ws/chat/save", { session: sid, title: title, history: hist, backend: (b && b.backend) || "",
                                            meta: meta })   // the surface's wiring + context chips
          .then(function (r) { var j = (r && r.j) || {}; if (j.ok) _wsSavedN[sid] = hist.length; return { ok: !!j.ok, id: sid }; });
      };
      // a growing conversation sends only its NEW messages (the store merges them; 409 -> a full resend)
      var n = _wsSavedN[sid];
      var p = (n && hist.length > n)
        ? jpost("/v1/ws/chat/save", { session: sid, append: hist.slice(n), base_n: n,
                                      backend: (b && b.backend) || "", meta: meta })
            .then(function (r) {
              var j = (r && r.j) || {};
              if (j.ok) { _wsSavedN[sid] = hist.length; return { ok: true, id: sid }; }
              return full();
            }, function () { return full(); })
        : full();
      return p.catch(function () { return { ok: false }; });
    },
    list: function () {
      return jget("/v1/ws/chat/list")
        .then(function (r) {
          var j = (r && r.j) || {};
          var sessions = (j.sessions || j.chats || []).map(function (s) {
            // IMPROVEMENTS_NEXT #5: a conversation saved before the full-detail history (role + text only - no
            // tool rows, timestamps or stats) is marked in the list instead of looking complete when restored
            var older = s.rich === false || (s.rich == null && String(s.updated_at || "") < "2026-11-19");
            return { id: s.id || s.session, title: s.title || "(untitled)",
                     updated_at: s.updated_at || s.mtime || null,
                     message_count: s.message_count || s.n || null, backend: s.backend || "",
                     older_format: older };
          });
          return { ok: true, sessions: sessions };
        }).catch(function () { return { ok: false, sessions: [] }; });
    },
    load: function (id) {
      return jget("/v1/ws/chat/load?session=" + encodeURIComponent(id))
        .then(function (r) {
          var j = (r && r.j) || {};
          var h = (j.history || []).map(function (m) {
            var o = {};
            Object.keys(m || {}).forEach(function (k) { if (k !== "text") o[k] = m[k]; });
            o.role = (m.role === "user" ? "user" : "assistant");
            o.content = m.text != null ? m.text : (m.content || "");
            return o;
          });
          return { ok: !!j.ok, session: { id: id, messages: h, title: j.title || "", meta: j.meta || null } };
        }).catch(function () { return { ok: false }; });
    },
    delete: function (id) {
      return jpost("/v1/ws/chat/delete", { session: id })
        .then(function (r) { return { ok: !!((r && r.j && r.j.ok)) }; })
        .catch(function () { return { ok: false }; });
    }
  };

  // The workspace assistant's STATIC half (grounding system prompt + tool scope) lives in the manifest
  // chat_profile "knowledge/workspace.assistant", served by ai/llm_server.profile. Fetched once per page; on any
  // failure the chat mounts without it (and retries on the next mount).
  var WS_CHAT_PROFILE = "knowledge/workspace.assistant";
  var _wsProfileP = null;
  // the profile is static per deploy: cached in sessionStorage keyed by this page build (app.js?v=N), so a
  // reload mounts the chat without the llm_server round trip / 3 s race (WORKSPACE_CHAT #31)
  function _wsProfileKey() {
    var v = "";
    try { var s = document.querySelector('script[src*="app.js?v="]'); v = s ? (String(s.src).split("v=")[1] || "") : ""; } catch (e) {}
    return "ws.chat.profile:" + WS_CHAT_PROFILE + ":" + v;
  }
  function _wsChatProfile() {
    if (!_wsProfileP) {
      try {
        var cached = sessionStorage.getItem(_wsProfileKey());
        if (cached) { var pc = JSON.parse(cached); if (pc && pc.id) { _wsProfileP = Promise.resolve(pc); return _wsProfileP; } }
      } catch (e) {}
      _wsProfileP = Promise.race([
        fetch("/v1/apps/ai/llm_server/profile", { method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: WS_CHAT_PROFILE, resolve: false }) })
          .then(function (r) { return r.json(); })
          .then(function (j) { return (j && j.ok && j.profile) || null; }),
        new Promise(function (res) { setTimeout(function () { res(null); }, 3000); })
      ]).catch(function () { return null; }).then(function (p) {
        if (!p) _wsProfileP = null;
        else { try { sessionStorage.setItem(_wsProfileKey(), JSON.stringify(p)); } catch (e) {} }
        return p;
      });
    }
    return _wsProfileP;
  }
  // PRELOAD (WORKSPACE_CHAT #30/#31): once the page is idle, fetch the chat bundle + the profile in the
  // background so the first chat open mounts at once (the bundle used to load only when the tab opened)
  try {
    setTimeout(function () {
      var go = function () {
        try { if (window.AppUIAssets && AppUIAssets.load && !window.AppUIAISidebar) AppUIAssets.load("aiSidebar").catch(function () {}); } catch (e) {}
        try { _wsChatProfile(); } catch (e) {}
      };
      if (window.requestIdleCallback) window.requestIdleCallback(go, { timeout: 8000 }); else go();
    }, 2500);
  } catch (e) {}
