/* ai/vrs — the "vrs" SIDEBAR (gallery type): ask ANY retrieval service from any page.
 *
 * Attach it from the sidebar gallery or with "sidebars_shown": [{"type": "vrs"}].
 * Same model as the VRS page: TICK one or several collections of any VRS provider (Gemini notebooks, FPT, code flow ...)
 * and chat in ONE chat - one ticked collection answers alone (cited, with follow-ups); several ticked are asked at once,
 * each with a live progress row (phase, seconds, Stop) and the answers merged into one summary. The chat is the shared
 * AppUIRetrievalChat (the page uses the same component). Registered via AppUIPanelApp.registerSidebarType; as a
 * foreign-page asset it only registers (never rebuilds the host shell).
 */
(function () {
  "use strict";
  var APP = "ai/vrs", KEY = "vrs.sidebar.collection", KEYS = "vrs.sidebar.picked", LANG = "vrs.summaryLanguage", MODE = "vrs.sidebar.mode";

  function T(key, en) { return window.VrsAsk && window.VrsAsk.t ? window.VrsAsk.t(key, en) : en; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function op(name, body) {
    return fetch("/v1/apps/" + APP + "/" + name, { method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) })
      .then(function (r) { return r.json().catch(function () { return { ok: false, _error: "HTTP " + r.status }; }); })
      .catch(function (e) { return { ok: false, _error: String(e && e.message || e) }; });
  }
  function errOf(r) { return (r && (r._error || r.error)) || "failed"; }
  function loadBundles() {            // chat view + the shared retrieval chat (a host page may not have loaded them)
    var B = window.APPUI_BUNDLES = window.APPUI_BUNDLES || {};
    if (!B.chatView) B.chatView = "/appui/bundle/chatView.js";
    if (!B.retrievalChat) B.retrievalChat = "/appui/bundle/retrievalChat.js";
    if (window.AppUIRetrievalChat) return Promise.resolve();
    return window.AppUIAssets ? AppUIAssets.load("chatView", "retrievalChat") : Promise.reject(new Error("AppUIAssets missing"));
  }
  function store(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { /* optional */ } return null; }
  // The orchestrated fan-out (vrs_run.js: ask_many + run_status polling + Stop / Retry) is not in the manifest's sidebar asset list, so the
  // sidebar loads it itself (same-origin, once). A host without the run ops - or a failed load - keeps the per-collection ask path.
  var runP = null;
  function loadRun() {
    if (window.VrsRun) return Promise.resolve(window.VrsRun);
    return runP || (runP = new Promise(function (resolve) {
      var s = document.createElement("script");
      s.src = "/apps/ai/vrs/assets/vrs_run.js?v=1"; s.async = true;
      s.onload = function () { resolve(window.VrsRun || null); };
      s.onerror = function () { runP = null; resolve(null); };
      document.head.appendChild(s);
    }));
  }
  function keyOf(t) { return t.map(function (c) { return c.uri; }).sort().join("|"); }

  function mountSidebar(outer, ctx) {
    var alive = true, rc = null, cols = [], picked = {}, msgs = {}, convos = {}, filter = "", curKey = "";
    var language = store(LANG) || ""; if (["", "en", "ko"].indexOf(language) < 0) language = "";
    // three ways to use a collection: SEARCH = the provider's own search (ranked hits, no LLM) · ASK = the provider's own answer (Gemini / Glean
    // write one; FPT, VIS and files only QUOTE passages) · ANSWER = an LLM writes a grounded, cited answer from the retrieved passages, following your instructions
    var mode = ["search", "ask", "answer"].indexOf(store(MODE)) >= 0 ? store(MODE) : "ask";
    var host = document.createElement("div");
    host.className = "vrs-sb";
    outer.replaceChildren(host);
    host.innerHTML = '<style>' +
      '.vrs-sb{display:flex;flex-direction:column;height:100%;min-height:0;font-size:12px;color:var(--text-primary)}' +
      '.vrs-sb > *{flex:0 0 auto}' +
      '.vrs-sb .v-h{display:flex;align-items:center;gap:6px;padding:8px 10px;border-bottom:1px solid var(--border);font-weight:600}' +
      '.vrs-sb .v-h span{flex:1}.vrs-sb .v-h a{font-weight:400;font-size:11px;color:var(--accent);text-decoration:none}' +
      '.vrs-sb .v-pick{display:flex;gap:4px;padding:6px 10px 2px}' +
      '.vrs-sb input[type=search],.vrs-sb select{min-width:0;font-size:12px;padding:4px 6px;background:var(--bg-primary);color:var(--text-primary);border:1px solid var(--border);border-radius:var(--radius-sm,4px)}' +
      '.vrs-sb input[type=search]{flex:1}' +
      '.vrs-sb input.v-flt{display:block;box-sizing:border-box;width:calc(100% - 20px);margin:4px 10px 0;font-size:12px;padding:4px 6px;background:var(--bg-primary);color:var(--text-primary);border:1px solid var(--border);border-radius:var(--radius-sm,4px)}.vrs-sb input.v-flt[hidden]{display:none}' +
      '.vrs-sb .v-ib{min-width:26px;padding:0 6px;height:26px;background:transparent;border:1px solid var(--border);border-radius:var(--radius-sm,4px);color:var(--text-secondary);cursor:pointer;font-size:11px}' +
      '.vrs-sb .v-ib:hover{border-color:var(--accent);color:var(--text-primary)}' +
      '.vrs-sb details.v-cols{margin:2px 10px;border:1px solid var(--border);border-radius:var(--radius-sm,4px)}' +
      '.vrs-sb details.v-cols > summary{cursor:pointer;padding:4px 8px;color:var(--text-secondary)}' +
      '.vrs-sb .v-list{overflow:auto;max-height:28vh;padding:2px 8px 6px;display:flex;flex-direction:column;gap:2px}' +
      '.vrs-sb .v-list label{display:flex;gap:6px;align-items:center;padding:2px 0;cursor:pointer}' +
      '.vrs-sb .v-list .v-name{cursor:pointer;border-radius:3px;padding:0 2px}.vrs-sb .v-list .v-name:hover{background:var(--bg-hover,rgba(127,127,127,.12));color:var(--accent)}' +
      '.vrs-sb .v-hint{font-size:10px;color:var(--text-muted);padding:0 0 4px}' +
      '.vrs-sb .v-chips{display:flex;flex-wrap:wrap;gap:4px;padding:4px 10px 0}.vrs-sb .v-chips:empty{display:none}' +
      '.vrs-sb .v-chip{display:inline-flex;align-items:center;gap:4px;max-width:100%;padding:1px 4px 1px 8px;border:1px solid var(--accent);border-radius:10px;font-size:11px;color:var(--text-primary);background:var(--bg-active,transparent)}' +
      '.vrs-sb .v-chip span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
      '.vrs-sb .v-chip button{border:0;background:transparent;color:var(--text-muted);cursor:pointer;font-size:12px;line-height:1;padding:0 2px}' +
      '.vrs-sb .v-chip button:hover{color:var(--text-primary)}' +
      '.vrs-sb .v-grp{font-size:10px;text-transform:uppercase;letter-spacing:.04em;color:var(--text-muted);margin-top:6px}' +
      '.vrs-sb .v-meta{padding:2px 10px 6px;color:var(--text-muted);font-size:11px;white-space:normal}' +
      '.vrs-sb .v-main{flex:1 1 auto;min-height:0;border-top:1px solid var(--border);display:flex;flex-direction:column}' +
      '.vrs-sb .v-main > *{flex:1;min-height:0}' +
      '.vrs-sb .v-mode{display:flex;gap:0;padding:6px 10px 0}' +
      '.vrs-sb .v-mode button{flex:1;padding:4px 8px;background:transparent;color:var(--text-secondary);border:1px solid var(--border);cursor:pointer;font-size:12px}' +
      '.vrs-sb .v-mode button:first-child{border-radius:var(--radius-sm,4px) 0 0 var(--radius-sm,4px)}.vrs-sb .v-mode button:last-child{border-radius:0 var(--radius-sm,4px) var(--radius-sm,4px) 0;border-left:0}' +
      '.vrs-sb .v-mode button[aria-pressed=true]{background:var(--accent);border-color:var(--accent);color:#fff}' +
      '.vrs-sb details.v-ins{margin:4px 10px 0;border:1px solid var(--border);border-radius:var(--radius-sm,4px)}.vrs-sb details.v-ins > summary{cursor:pointer;padding:3px 8px;color:var(--text-secondary)}' +
      '.vrs-sb details.v-ins textarea{display:block;box-sizing:border-box;width:calc(100% - 16px);margin:0 8px 4px;min-height:64px;resize:vertical;font:inherit;font-size:12px;padding:4px 6px;background:var(--bg-primary);color:var(--text-primary);border:1px solid var(--border);border-radius:var(--radius-sm,4px)}' +
      '.vrs-sb details.v-ins .v-dim{padding:0 8px 6px}.vrs-sb input.v-model{display:block;box-sizing:border-box;width:calc(100% - 16px);margin:0 8px 4px;font-size:12px;padding:4px 6px;background:var(--bg-primary);color:var(--text-primary);border:1px solid var(--border);border-radius:var(--radius-sm,4px)}' +
      '.vrs-sb .v-msg{padding:16px 12px;color:var(--text-muted);line-height:1.5}' +
      '.vrs-sb .v-dim{color:var(--text-muted);font-size:11px}' +
      '</style>' +
      '<div class="v-h">🔎 <span>Retrieval</span><a href="/apps/ai/vrs/" target="_blank" rel="noopener">open ↗</a></div>' +
      '<div class="v-pick"><input type="search" placeholder="Filter collections…" aria-label="Filter collections">' +
      '<select aria-label="Summary language"><option value="">Summary: auto</option><option value="en">English</option><option value="ko">한국어</option></select>' +
      '<button class="v-ib" data-a="new" title="New conversation">＋</button><button class="v-ib" data-a="reload" title="Reload">⟳</button></div>' +
      '<div class="v-mode" role="group" aria-label="Mode"><button type="button" data-mode="search" title="' + T("mode_search_tip", "The provider\'s own search: ranked hits with links, no LLM") + '">\ud83d\udd0e ' + T("mode_search", "Search") + '</button>' +
      '<button type="button" data-mode="ask" title="' + T("mode_ask_tip", "The provider\'s own answer with citations (Gemini / Glean write one; FPT, VIS and file providers only quote the best passages)") + '">\u2728 ' + T("mode_ask", "Ask") + '</button>' +
      '<button type="button" data-mode="answer" title="' + T("mode_answer_tip", "An LLM writes a grounded, cited answer from the retrieved passages, following your instructions") + '">\ud83e\udd16 ' + T("mode_answer", "Answer") + '</button><button type="button" class="v-save" title="' + T("save_tip", "Save the last result into the workspace (Exports, with its question and collections)") + '" aria-label="Save to workspace">\ud83d\udcbe</button></div>' +
      '<input class="v-flt" type="text" hidden aria-label="Search filters" placeholder="' + T("filters_ph", "Filters, e.g. type:Solution Package; status:New; include:*.py; exclude:*.min.js") + '" title="key:value pairs separated by ;  (a provider uses the keys it knows)">' +
      '<details class="v-ins" hidden><summary>\ud83d\udcdd ' + T("instructions", "Instructions") + '</summary><textarea maxlength="4000" aria-label="Instructions for the answer" placeholder="Optional: how the answer should be written - tone, format, focus, language. It never overrides the grounding rules (answer only from the passages, cite them)."></textarea>' +
      '<input class="v-model" type="text" aria-label="Answer model" placeholder="' + T("model", "Model") + ' (default: its own model)" title="Optional model id for Answer; empty = the default"><div class="v-dim">Sent with every Answer. Saved in this browser. Providers can add their own guidance.</div></details>' +
      '<div class="v-chips" aria-label="Ticked collections"></div>' +
      '<details class="v-cols" open><summary>Collections</summary><div class="v-list"><div class="v-dim">Loading…</div></div></details>' +
      '<div class="v-meta"></div><div class="v-main"></div>';
    var chips = host.querySelector(".v-chips"), firstLoad = true;
    var meta = host.querySelector(".v-meta"), main = host.querySelector(".v-main"), list = host.querySelector(".v-list"),
      cs = host.querySelector(".v-cols"), langSel = host.querySelector("select"), filt = host.querySelector("input[type=search]");
    langSel.value = language;
    if (window.VrsAsk && window.VrsAsk.stopButton) meta.after(window.VrsAsk.stopButton());   // Stop a running job-backed ask
    function byUri(u) { return cols.filter(function (c) { return window.AppUIProviderUri.same(c.uri, u); })[0] || null; }
    function ticked() { return cols.filter(function (c) { return picked[c.uri]; }); }
    function message(html) { if (rc) { rc.destroy(); rc = null; } main.innerHTML = '<div class="v-msg">' + html + "</div>"; }
    function setStatus(m) { try { if (ctx && ctx.setStatus) ctx.setStatus(m); } catch (e) { /* host */ } }
    function savePicked() { store(KEYS, JSON.stringify(Object.keys(picked))); }

    var routeRestored=false;
    var nodeBehavior=window.AppUINodeBehavior?.create({id:window.AppUINodePolicy.namespace('vrs-sidebar:'+((ctx&&ctx.config&&ctx.config.id)||'collections')),
      route:ctx&&ctx.config&&ctx.config.route===false?false:Object.assign({param:'node'},ctx&&ctx.config&&ctx.config.route||{}),pathFor:n=>n.uri,
      open:function(c){picked={};picked[c.uri]=true;changed();},
      restore:function(uri){if(!uri)return false;var c=byUri(uri);if(!c)return false;picked={};picked[c.uri]=true;changed();routeRestored=true;return true;},
      refresh:load,actions:function(c){return [{id:'vrs-toggle',label:picked[c.uri]?'Remove from selection':'Add to selection',action:function(){if(picked[c.uri])delete picked[c.uri];else picked[c.uri]=true;changed();}}];},onError:function(e){setStatus(e.message);}});
    var listDirty = false;
    function renderList() {
      var groups = {}, f = filter.toLowerCase();
      // a FOLDED list is not built (418 rows of html per tick / untick for nothing): it is marked stale and built when it is unfolded
      if (!cs.open && !f) { listDirty = true; return paintChips(); }
      listDirty = false;
      cols.forEach(function (c) { if (!f || (c.title + " " + c.uri).toLowerCase().indexOf(f) >= 0 || picked[c.uri]) (groups[c.provider] = groups[c.provider] || []).push(c); });
      nodeBehavior?.releaseBindings();
      list.innerHTML = Object.keys(groups).map(function (p) {
        return '<div class="v-grp">' + esc(p) + "</div>" + groups[p].map(function (c) {
          // the box ADDS a collection to the ticked set; the NAME asks only this one (the others are unticked)
          return '<label><input type="checkbox" value="' + esc(c.uri) + '"' + (picked[c.uri] ? " checked" : "") + '> <span class="v-name" data-only="' +
            esc(c.uri) + '" title="Ask only this collection">' + esc(c.title) + "</span>" +
            (c.size != null ? ' <span class="v-dim">(' + esc(c.size) + ")</span>" : "") + "</label>"; }).join("");
      }).join("") || '<div class="v-dim">No collection matches.</div>';
      list.innerHTML += Object.keys(fails).map(function (p) { return '<div class="v-grp">? ' + esc(p) + '</div><div class="v-dim" title="' + esc(fails[p]) + '">unavailable: ' + esc(String(fails[p]).slice(0, 80)) + "</div>"; }).join("");
      if (cols.length) list.insertAdjacentHTML("afterbegin", '<div class="v-hint">Click a name to ask only it · tick boxes to ask several at once</div>');
      if(nodeBehavior)Array.prototype.forEach.call(list.querySelectorAll('label'),function(row){var input=row.querySelector('input[type=checkbox]'),c=input&&byUri(input.value);if(c){row.tabIndex=0;nodeBehavior.bind(row,Object.assign({name:c.title},c),{selectOnEnter:true});}});
      paintChips();
    }
    function paintChips() {
      // what is ticked stays in view as chips (x unticks), even when the list is folded or scrolled - a collection ticked in an
      // earlier visit (restored) no longer hides below the fold; the count is of the collections that really exist
      var t = ticked(), n = t.length;
      chips.innerHTML = t.map(function (c) {
        return '<span class="v-chip" title="' + esc(c.provider + ": " + c.title) + '"><span>' + esc(c.title) + '</span><button type="button" data-untick="' +
          esc(c.uri) + '" aria-label="Untick ' + esc(c.title) + '">×</button></span>'; }).join("");
      cs.querySelector("summary").textContent = "Collections (" + cols.length + ")" + (n ? " · " + n + " ticked" : "") + (cs.open ? "" : " - change…");
    }
    function updateNotice() {
      var t = ticked(), dest = Array.from(new Set(t.map(function (c) { return c.question_destination || c.provider; })));
      if (mode === "answer") {
        meta.textContent = t.length ? "Answer \u2192 " + dest.join(", ") + ": the passages they retrieve are given to an LLM (the synthesis order) that writes ONE cited answer from them" + (window.VrsAsk && window.VrsAsk.instructions() ? ", following your instructions." : ".") :
          "Tick a collection (or several): an LLM writes one grounded, cited answer from the passages they retrieve.";
        meta.title = meta.textContent;
        return;
      }
      if (mode === "search") {
        meta.textContent = t.length ? "Search \u2192 " + dest.join(", ") + ": the provider's own search - ranked hits with links, no LLM, no summary." :
          "Tick a collection (or several) to search it with the provider's own search - no LLM.";
        meta.title = meta.textContent;
        return;
      }
      meta.textContent = t.length ? (t.length === 1 && window.AppUIRetrievalChat ? AppUIRetrievalChat.providerInfo(t[0]) + " · " : "") +
        "Question → " + dest.join(", ") + (t.length > 1 || language ? "; collection answers → summary model (synthesis order)." : ".")
        : "Tick a collection to ask it, or several to ask them all at once (answers are merged into one summary).";
      meta.title = meta.textContent;
    }
    // Search / Answer chats are not saved conversations (they have no provider conversation): their last messages are kept in this browser
    // per ticked-collections + mode key and restored on reload
    var MKEY = "vrs.sidebar.msgs.v1";
    function loadSaved() { try { return JSON.parse(localStorage.getItem(MKEY) || "{}") || {}; } catch (e) { return {}; } }
    function saveMsgs() {
      try {
        var all = loadSaved();
        Object.keys(msgs).forEach(function (k) {
          if (k.indexOf("|") < 0) return;                          // only the Search / Answer chats (key suffix |search / |answer)
          var keep = (msgs[k] || []).filter(function (m) { return m && typeof m.content === "string" && m.role && !m.pending; }).slice(-12)
            .map(function (m) { return { role: m.role, content: m.content.slice(0, 6000), label: m.label, title: m.title }; });
          if (keep.length) all[k] = { t: Date.now(), msgs: keep }; else delete all[k];
        });
        var keys = Object.keys(all).sort(function (a, b) { return all[b].t - all[a].t; });
        keys.slice(8).forEach(function (k) { delete all[k]; });   // the 8 newest chats only
        localStorage.setItem(MKEY, JSON.stringify(all));
      } catch (e) { /* optional */ }
    }
    var saver = setInterval(function () { if (!alive) return clearInterval(saver); saveMsgs(); }, 4000);
    window.addEventListener("pagehide", saveMsgs);
    function showChat() {
      saveMsgs();
      var t = ticked();
      if (!t.length) { curKey = ""; return message("Tick a collection above, then ask - answers come only from its documents. Tick several and the question goes to all of them."); }
      return loadBundles().then(function () { return loadRun(); }).then(function (run) {
        if (!alive) return;
        t = ticked();
        if (!t.length) return;
        var m = mode, pseudo = m !== "ask";
        var k = keyOf(t) + (pseudo ? "|" + m : "");              // the search / answer / ask chats of the same collections keep separate histories
        if (pseudo && !msgs[k]) { var was = loadSaved()[k]; if (was && was.msgs) msgs[k] = was.msgs; }   // a reload brings the last Search / Answer chat back
        // SEARCH / ANSWER: ONE pseudo-target standing for the ticked collections; its "ask" is VrsAsk.search (provider search, no LLM) or
        // VrsAsk.answer (an LLM answer from the retrieved passages); no follow-ups
        var tt = !pseudo ? t : [{ uri: "vrs-" + m + ":" + keyOf(t), title: t.length === 1 ? t[0].title : (m === "search" ? "Search " : "Answer from ") + t.length + " collections",
          provider: m, capabilities: { follow_ups: false, streaming: false }, _targets: t }];
        if (rc) rc.destroy();
        main.replaceChildren();
        var box = document.createElement("div"); main.appendChild(box);
        curKey = k;
        // answer quality (vrs_quality.js): linked sources + clause refs, verification, follow-ups, feedback, untick advice
        var QH = window.VrsQuality ? (!pseudo ? window.VrsQuality.hooks({ untick: function (uri) { delete picked[uri]; changed(); } }) :
          m === "answer" && window.VrsQuality.answerHooks ? window.VrsQuality.answerHooks({}) : {}) : {};
        rc = AppUIRetrievalChat.create(Object.assign({ container: box, hrefPrefix: "vrs", rows: 2, targets: tt,
          replyFooter: QH.replyFooter, onReplyAction: QH.onReplyAction,
          messages: function () { return (msgs[k] = msgs[k] || []); },
          convo: function () { return (convos[k] = convos[k] || {}); },
          language: function () { return m === "ask" ? language : ""; },
          onStatus: setStatus,
          shownChat: function (l) { return alive && rc && curKey === k && msgs[k] === l ? rc.chat : null; } },
          pseudo ? { ask: function (c, text, id, onP, onH) { return m === "search" ? window.VrsAsk.search(c._targets, text) : window.VrsAsk.answer(c._targets, text, { language: language || undefined }, onP, onH); } }
            : run ? run.options() : {}));
        // 🧭 structured request (no LLM): the shared AppUIRequestDialog (dialog bundle - a host page may not have loaded it)
        if (pseudo) return;                                      // a request is for asking, not for searching / answering
        Promise.resolve(window.AppUIRequestDialog || (window.AppUIAssets && window.AppUIAssets.load('dialog'))).then(function () {
          if (!window.AppUIRequestDialog || !alive) return;
          return window.AppUIRequestDialog.targets().then(function (dl) {
            var first = t.filter(function (x) { return dl.some(function (l) { return l.uri === x.uri; }); })[0];
            if (first && alive && curKey === k) window.AppUIRequestDialog.attach(box, { uri: first.uri });
          });
        }).then(null, function () {});
      });
    }
    function changed() { savePicked(); renderList(); updateNotice(); showChat(); }

    // a collection the host page names that the provider does not list (a folder the file provider is asked about, any typed-in root):
    // offered like a listed one, with its provider's capabilities
    function offer(want) {
      want.forEach(function (u) {
        if (byUri(u)) return;
        var pr = window.AppUIProviderUri.providerOf(u), sib = cols.filter(function (c) { return c.provider === pr; })[0];
        if (!sib) return;
        var tail = String(u).replace(/^vrs:\/\/[^/:]+(?::\/\/|\/)/, "");
        cols.push({ uri: u, id: tail, title: tail.length > 48 ? "\u2026" + tail.slice(-47) : tail, provider: pr, question_destination: sib.question_destination,
          noun: sib.noun, capabilities: sib.capabilities, description: u });
      });
    }
    // the host page follows its own selection (VIS: the provider being browsed): window event "vrs:select" {detail: {uris}} ticks exactly those
    function onSelect(ev) {
      var want = ((ev && ev.detail && ev.detail.uris) || []).filter(Boolean);
      if (!want.length || !cols.length) return;
      offer(want);
      var next = {};
      want.forEach(function (u) { var c = byUri(u); if (c) next[c.uri] = true; });
      if (!Object.keys(next).length) return;                      // nothing it names exists: the user's own ticks stay
      picked = next; changed();
    }
    window.addEventListener("vrs:select", onSelect);

    // The list is loaded PER PROVIDER, each one painted as it answers (a cold provider - wiki's 177 collections, a Gemini with expired
    // auth - used to hold the whole list back ~20-40 s); the last list is kept in sessionStorage and shown at once while the fresh one
    // arrives. A provider that fails shows as a "?" row instead of delaying or hiding the rest.
    var CACHE_KEY = "vrs.sidebar.cols.v1", fails = {}, chatShown = false;
    function readCache() { try { return JSON.parse(sessionStorage.getItem(CACHE_KEY) || "[]"); } catch (e) { return []; } }
    function writeCache(list) {
      try { sessionStorage.setItem(CACHE_KEY, JSON.stringify(list.map(function (c) { return { uri: c.uri, id: c.id, title: c.title, provider: c.provider, size: c.size,
        question_destination: c.question_destination, noun: c.noun, capabilities: c.capabilities }; }))); } catch (e) { /* optional */ }
    }
    var painter = null;
    function paintSoon() { if (painter) return; painter = setTimeout(function () { painter = null; if (alive) { renderList(); updateNotice(); } }, 120); }
    function applyCols(final, errors) {
      if (!cols.length) {
        if (!final) return;
        list.innerHTML = "<div class=\"v-dim\">\u2014</div>";
        return message(!errors.length ? "No retrieval collections yet (Gemini Notebook: create a notebook)." :
          "Retrieval services unavailable: " + esc(errors[0].error) + (errors.some(function (e) { return /auth/i.test(e.category || e.error || ""); })
            ? ' \u2014 sign in on the provider\'s page (e.g. <a href="/apps/google/gemini_notebook/" target="_blank" rel="noopener">Gemini Notebook</a>).' : ""));
      }
      if (!Object.keys(picked).length) {            // restore: ctx.config.uri / uris, the ticked set, or the old single pick
        var want = [];
        try { want = JSON.parse(store(KEYS) || "[]"); } catch (e) { want = []; }
        if (ctx && ctx.config && (ctx.config.uri || ctx.config.uris)) {
          want = [].concat(ctx.config.uris || [], ctx.config.uri || []);
          // a collection the host page names that the provider does not list (a folder the file provider is asked about, any typed-in root):
          // offered like a listed one, with its provider's capabilities
          offer(want);
        }
        if (!want.length && store(KEY)) want = [store(KEY)];
        want.forEach(function (u) { var c = byUri(u); if (c) picked[c.uri] = true; });     // key by the row's own spelling
      } else if (final) Object.keys(picked).forEach(function (u) { if (!byUri(u)) delete picked[u]; });   // only when every provider has answered
      // the list is FOLDED once something is ticked (the ticked ones show as chips): one scroll region - the chat - instead
      // of the list's own scroll box above the chat's; unfold it to change the selection
      if (firstLoad) { cs.open = !ticked().length; firstLoad = false; }
      renderList(); updateNotice();
      if(!routeRestored&&nodeBehavior?.current()&&byUri(nodeBehavior.current()))void nodeBehavior.restore();
      if (final && errors.length) meta.textContent = "\u26a0 " + errors.map(function (e) { return e.provider + ": " + e.error; }).join("; ");
      if (final || (ticked().length && !chatShown)) { chatShown = true; return showChat(); }
    }
    function load() {
      var cached = readCache();
      if (cached.length && !cols.length) { cols = cached; applyCols(false, []); }      // the last list at once; the fresh one replaces it below
      return op("providers", {}).then(function (pr) {
        var names = ((pr && pr.providers) || []).filter(function (p) { return p.collections_op !== null && p.collections_op !== ""; }).map(function (p) { return p.name; });
        if (!names.length) return op("collections", {}).then(function (r) {              // an older host: the one-shot list
          if (!alive) return; cols = r.collections || []; applyCols(true, r.errors || []); writeCache(cols); });
        var fresh = {}, errors = [], left = names.length;
        return Promise.all(names.map(function (name) {
          return op("collections", { provider: name }).then(function (r) {
            if (!alive) return;
            if (r && r.ok !== false) { fresh[name] = r.collections || []; delete fails[name]; }
            else { fails[name] = errOf(r); errors.push({ provider: name, error: errOf(r), category: r && r.category }); }
            left--;
            // fresh rows replace that provider's cached rows; providers still loading keep their cached rows
            cols = cached.filter(function (c) { return !(c.provider in fresh) && !(c.provider in fails) && left > 0; })
              .concat(Array.prototype.concat.apply([], names.filter(function (n) { return n in fresh; }).map(function (n) { return fresh[n]; })));
            if (left > 0) { if (cols.length) { applyCols(false, errors); paintSoon(); } }
          });
        })).then(function () {
          if (!alive) return;
          cols = Array.prototype.concat.apply([], names.filter(function (n) { return n in fresh; }).map(function (n) { return fresh[n]; }));
          writeCache(cols);
          return applyCols(true, errors);
        });
      });
    }
    var fltBox = host.querySelector(".v-flt");
    fltBox.value = window.VrsAsk ? window.VrsAsk.filters() : "";
    fltBox.addEventListener("input", function () { if (window.VrsAsk) window.VrsAsk.filters(fltBox.value); });
    var modeBox = host.querySelector(".v-mode"), insBox = host.querySelector("details.v-ins"), insText = insBox.querySelector("textarea");
    insText.value = window.VrsAsk ? window.VrsAsk.instructions() : "";
    insText.addEventListener("input", function () { if (window.VrsAsk) window.VrsAsk.instructions(insText.value); });
    insText.addEventListener("change", function () { updateNotice(); });
    var mdlBox = host.querySelector("input.v-model");
    mdlBox.value = window.VrsAsk ? window.VrsAsk.model() : "";
    mdlBox.addEventListener("change", function () { if (window.VrsAsk) window.VrsAsk.model(mdlBox.value); });
    function paintMode() {
      Array.prototype.forEach.call(modeBox.querySelectorAll("button[data-mode]"), function (b) { b.setAttribute("aria-pressed", b.getAttribute("data-mode") === mode ? "true" : "false"); });
      langSel.disabled = mode === "search";                  // the summary / answer language is for the LLM steps
      langSel.title = mode === "search" ? "Search does not use an LLM" : "";
      insBox.hidden = mode !== "answer";
      fltBox.hidden = mode !== "search";
    }
    // 💾: the newest reply of this chat (Search list / Answer / Ask) becomes a markdown file in the active workspace's Exports, with its provenance
    modeBox.addEventListener("click", function (ev) {
      var sv = ev.target.closest && ev.target.closest("button.v-save"); if (!sv) return;
      var list = msgs[curKey] || [], i = list.length - 1;
      while (i >= 0 && !(list[i] && list[i].role === "assistant" && String(list[i].content || "").trim())) i--;
      if (i < 0) { meta.textContent = T("nothing_to_save", "Nothing to save yet - ask first."); return; }
      var q = ""; for (var j = i - 1; j >= 0; j--) if (list[j] && list[j].role === "user") { q = String(list[j].content || ""); break; }
      var extra = list.slice(i + 1).filter(function (m) { return m && m.role === "system" && /^Sources:/.test(m.content || ""); }).map(function (m) { return m.content; });
      sv.disabled = true;
      op("save_note", { markdown: String(list[i].content) + (extra.length ? "\n\n" + extra.join("\n") : ""), question: q, uris: ticked().map(function (c) { return c.uri; }),
        kind: mode, title: q.slice(0, 60), confirm: true }).then(function (r) {
        sv.disabled = false;
        meta.textContent = r && r.ok ? "\ud83d\udcbe " + T("saved_to", "Saved to the workspace") + ": " + (r.name || r.url) : "\u26a0 " + errOf(r);
        setStatus(meta.textContent);
      });
    });
    modeBox.addEventListener("click", function (ev) {
      var b = ev.target.closest && ev.target.closest("button[data-mode]"); if (!b || b.getAttribute("data-mode") === mode) return;
      mode = b.getAttribute("data-mode"); store(MODE, mode); paintMode(); updateNotice(); showChat();
    });
    paintMode();
    list.addEventListener("click", function (ev) {
      var n = ev.target.closest && ev.target.closest(".v-name[data-only]"); if (!n) return;
      ev.preventDefault();                                   // (inside the label: do not also toggle its box)
      picked = {}; picked[n.getAttribute("data-only")] = true;nodeBehavior?.persist({uri:n.getAttribute("data-only")});
      changed();
    });
    list.addEventListener("change", function (ev) {
      var cb = ev.target; if (!cb || cb.type !== "checkbox") return;
      if (cb.checked){picked[cb.value] = true;nodeBehavior?.persist({uri:cb.value});}else delete picked[cb.value];
      changed();
    });
    var filterTimer = null;                                    // typing filters after a short pause, not on every keystroke
    filt.addEventListener("input", function () {
      filter = filt.value; if (filter && !cs.open) cs.open = true;
      clearTimeout(filterTimer); filterTimer = setTimeout(renderList, 150);
    });
    cs.addEventListener("toggle", function () { renderList(); });
    chips.addEventListener("click", function (ev) {
      var b = ev.target.closest("button[data-untick]"); if (!b) return;
      delete picked[b.getAttribute("data-untick")]; changed();
    });
    langSel.addEventListener("change", function () { language = langSel.value; store(LANG, language); updateNotice(); });
    host.addEventListener("click", function (ev) {
      var b = ev.target.closest("button[data-a]"); if (!b) return;
      var a = b.getAttribute("data-a");
      if (a === "reload") load();
      else if (a === "new" && curKey) { delete convos[curKey]; msgs[curKey] = []; if (rc) rc.setMessages([]); }
    });
    window.addEventListener("credentials:changed", load);
    load();
    if (ctx && ctx.setStatus) ctx.setStatus("Retrieval services");
    return function () { alive = false;clearInterval(saver);clearTimeout(filterTimer);clearTimeout(painter);window.removeEventListener('pagehide',saveMsgs);nodeBehavior?.destroy(); if (rc) rc.destroy(); window.removeEventListener("credentials:changed", load); window.removeEventListener("vrs:select", onSelect); };
  }

  var DEF = { id: APP, title: "Retrieval (VRS)", sidebarType: "vrs", mount: mountSidebar, mountSidebar: mountSidebar };
  if (window.AppUIPanelApp) { try { window.AppUIPanelApp.registerSidebarType(DEF); } catch (_e) { /* shell not ready */ } }
  window.VrsSidebar = DEF;
})();
