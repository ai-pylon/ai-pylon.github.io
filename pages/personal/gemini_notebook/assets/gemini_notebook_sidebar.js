/* personal/gemini_notebook — the "gemini-notebook" SIDEBAR (gallery type).
 *
 * Attach it to ANY AppUI page (sidebar gallery, or manifest
 * "sidebars_shown": [{"type": "gemini-notebook"}]): pick one of your Gemini notebooks
 * and ask questions answered ONLY from its sources (with the cited sources listed),
 * follow-ups keep the conversation. Uses personal/gemini_notebook ops (notebooks /
 * notebook / ask) and the shared AppUIChatView. Not signed in -> a link to the app
 * page (sign-in lives there and in the Credentials sidebar).
 * Registered via AppUIPanelApp.registerSidebarType; as a foreign-page asset it only
 * registers (never rebuilds the host shell).
 */
(function () {
  "use strict";
  var APP = "personal/gemini_notebook", PAGE = "/apps/personal/gemini_notebook/";
  var KEY = "gemini_notebook.sidebar.notebook";

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function op(name, body) {
    return fetch("/v1/apps/" + APP + "/" + name, { method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) })
      .then(function (r) { return r.json().catch(function () { return { ok: false, _error: "HTTP " + r.status }; }); })
      .catch(function (e) { return { ok: false, _error: String(e && e.message || e) }; });
  }
  function errOf(r) { return (r && (r._error || r.error)) || "failed"; }
  function loadChatView() {
    if (window.AppUIChatView) return Promise.resolve();
    var B = window.APPUI_BUNDLES = window.APPUI_BUNDLES || {};
    if (!B.chatView) B.chatView = "/appui/bundle/chatView.js";
    return window.AppUIAssets ? AppUIAssets.load("chatView") : Promise.reject(new Error("AppUIAssets missing"));
  }

  function mountSidebar(outer, ctx) {
    var alive = true, chat = null, nbs = [], cur = null, sources = [], convo = {}, msgs = {};
    var host = document.createElement("div");
    host.className = "gns-sb";
    outer.replaceChildren(host);
    host.innerHTML = '<style>' +
      '.gns-sb{display:flex;flex-direction:column;height:100%;min-height:0;font-size:12px;color:var(--text-primary)}' +
      '.gns-sb > *{flex:0 0 auto}' +
      '.gns-sb .g-h{display:flex;align-items:center;gap:6px;padding:8px 10px;border-bottom:1px solid var(--border);font-weight:600}' +
      '.gns-sb .g-h span{flex:1}.gns-sb .g-h a{font-weight:400;font-size:11px;color:var(--accent);text-decoration:none}' +
      '.gns-sb .g-pick{display:flex;gap:4px;padding:8px 10px 4px}' +
      '.gns-sb select{flex:1;min-width:0;font-size:12px;padding:4px 6px;background:var(--bg-primary);color:var(--text-primary);border:1px solid var(--border);border-radius:var(--radius-sm,4px)}' +
      '.gns-sb .g-ib{width:26px;padding:0;background:transparent;border:1px solid var(--border);border-radius:var(--radius-sm,4px);color:var(--text-secondary);cursor:pointer}' +
      '.gns-sb .g-ib:hover{border-color:var(--accent);color:var(--text-primary)}' +
      '.gns-sb .g-meta{padding:0 10px 6px;color:var(--text-muted);font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
      '.gns-sb .g-chat{flex:1 1 auto;min-height:0;border-top:1px solid var(--border)}' +
      '.gns-sb .g-msg{padding:16px 12px;color:var(--text-muted);font-size:12px;line-height:1.5}' +
      '.gns-sb .g-msg a{color:var(--accent)}' +
      '</style>' +
      '<div class="g-h">📓 <span>Gemini Notebook</span><a href="' + PAGE + '" target="_blank" rel="noopener" title="Open the app">open ↗</a></div>' +
      '<div class="g-pick"><select aria-label="Notebook"><option>Loading…</option></select>' +
      '<button class="g-ib" data-a="new" title="New conversation">＋</button><button class="g-ib" data-a="reload" title="Reload notebooks">⟳</button></div>' +
      '<div class="g-meta"></div><div class="g-chat"></div>';
    var sel = host.querySelector("select"), meta = host.querySelector(".g-meta"), chatEl = host.querySelector(".g-chat");

    function message(html) { chat = null; chatEl.innerHTML = '<div class="g-msg">' + html + "</div>"; }
    function titleOf(id) { var s = sources.filter(function (x) { return x.id === id; })[0]; return s ? s.title : id; }
    function cites(r) {
      var out = [], c = r.citations;
      if (c && typeof c === "object" && !Array.isArray(c)) Object.keys(c).forEach(function (k) {
        var v = c[k]; out.push("[" + k + "] " + titleOf(typeof v === "string" ? v : (v && (v.source_id || v.id)))); });
      else (r.sources_used || []).forEach(function (s) { out.push("• " + titleOf(typeof s === "string" ? s : (s.id || s.source_id))); });
      return out.length ? "Sources: " + out.slice(0, 15).join("  ") : "";
    }
    function ask(text) {
      if (!cur) return;
      var id = cur.id, list = (msgs[id] = msgs[id] || []);
      list.push({ role: "user", content: text });
      chat.setMessages(list); chat.setBusy(true);
      return op("ask", { notebook_id: id, question: text, conversation_id: convo[id] || null }).then(function (r) {
        if (r.ok) {
          if (r.conversation_id) convo[id] = r.conversation_id;
          list.push({ role: "assistant", content: r.answer || "(no answer)" });
          var c = cites(r); if (c) list.push({ role: "system", content: c });
        } else list.push({ role: "system", content: "⚠ " + errOf(r) });
        if (alive && cur && cur.id === id && chat) chat.setMessages(list);
      }).finally(function () { if (chat) chat.setBusy(false); });
    }
    function mountChat() {
      return loadChatView().then(function () {
        if (!alive) return;
        chat = AppUIChatView.create({
          container: chatEl, markdown: true, assistantLabel: "Gemini", rows: 2,
          placeholder: "Ask this notebook…", emptyText: "Answers come only from this notebook's sources.",
          onSend: function (text) { return ask(text); }
        });
        chat.setMessages((cur && msgs[cur.id]) || []);
      });
    }
    function select(id) {
      cur = nbs.filter(function (n) { return n.id === id; })[0] || null;
      try { localStorage.setItem(KEY, id || ""); } catch (e) { /* ignore */ }
      sources = []; meta.textContent = cur ? (cur.source_count || 0) + " sources" : "";
      if (!cur) return message("Pick a notebook.");
      if (!chat) mountChat(); else chat.setMessages(msgs[cur.id] || []);
      op("notebook", { notebook_id: cur.id }).then(function (r) {
        if (!alive || !cur || cur.id !== id || !r.ok) return;
        sources = r.sources || [];
        meta.textContent = sources.length + " sources: " + sources.slice(0, 6).map(function (s) { return s.title; }).join(", ") + (sources.length > 6 ? " …" : "");
        meta.title = sources.map(function (s) { return s.title; }).join("\n");
      });
    }
    function load() {
      return op("notebooks", { max_results: 200 }).then(function (r) {
        if (!alive) return;
        if (!r.ok) {
          sel.innerHTML = "<option>—</option>";
          return message(/auth|sign|login|cookie/i.test(errOf(r))
            ? 'Not signed in to Gemini Notebook. <a href="' + PAGE + '" target="_blank" rel="noopener">Sign in on the app page</a> (or the Credentials sidebar), then ⟳.'
            : "Gemini Notebook unavailable: " + esc(errOf(r)));
        }
        nbs = (r.notebooks || []).slice().sort(function (a, b) { return String(b.modified_at || "").localeCompare(String(a.modified_at || "")); });
        var want = (ctx && ctx.config && ctx.config.notebook_id) || (function () { try { return localStorage.getItem(KEY); } catch (e) { return ""; } })();
        sel.innerHTML = '<option value="">— pick a notebook (' + nbs.length + ') —</option>' + nbs.map(function (n) {
          return '<option value="' + esc(n.id) + '">' + esc((n.emoji ? n.emoji + " " : "") + (n.title || "(untitled)")) + " (" + (n.source_count || 0) + ")</option>";
        }).join("");
        if (want && nbs.some(function (n) { return n.id === want; })) { sel.value = want; select(want); }
        else message("Pick a notebook above, then ask a question about its sources.");
      });
    }
    sel.addEventListener("change", function () { select(sel.value); });
    host.addEventListener("click", function (ev) {
      var b = ev.target.closest("button[data-a]"); if (!b) return;
      if (b.getAttribute("data-a") === "reload") load();
      else if (cur) { delete convo[cur.id]; msgs[cur.id] = []; if (chat) chat.setMessages([]); }
    });
    window.addEventListener("credentials:changed", load);
    load();
    if (ctx && ctx.setStatus) ctx.setStatus("Gemini Notebook");
    return function () { alive = false; window.removeEventListener("credentials:changed", load); };
  }

  var DEF = { id: APP, title: "Gemini Notebook", sidebarType: "gemini-notebook",
              mount: mountSidebar, mountSidebar: mountSidebar };
  if (window.AppUIPanelApp) { try { window.AppUIPanelApp.registerSidebarType(DEF); } catch (_e) { /* shell not ready */ } }
  window.GeminiNotebookSidebar = DEF;
})();
