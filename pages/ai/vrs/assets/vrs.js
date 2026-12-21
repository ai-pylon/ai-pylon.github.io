/* ai/vrs — Retrieval Services test bench (AppUI shell + AppUITree + AppUIChatView).
 * Left: providers -> collections (vrs://<provider>/<collection>), checkable. ONE chat area: it asks
 * the selected collection, or - when several are ticked - all of them at once (ai/vrs.ask_many) with
 * the answers merged into one LLM summary (each collection's answer folded below). Follow-ups continue
 * each collection's own conversation. Contract: apps/ai/vrs/VRS.md.
 */
(function () {
  "use strict";
  var APP = "ai/vrs";
  function call(op, body) {
    return fetch("/v1/apps/" + APP + "/" + op, { method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) })
      .then(function (r) { return r.json().catch(function () { return { ok: false, _error: "HTTP " + r.status }; }); })
      .catch(function (e) { return { ok: false, _error: String(e && e.message || e) }; });
  }
  function esc(s) { return AppUITextUtils.esc(s == null ? "" : String(s)); }
  function errOf(r) { return (r && (r._error || r.error)) || "failed"; }
  function md(s) { try { return AppUICore.renderMarkdown(String(s || "")); } catch (e) { return "<pre>" + esc(s) + "</pre>"; } }
  var _app = null, _tree = null, _chat = null, _rc = null, _body = null, _head = null;
  var S = { providers: [], cur: null, checked: {}, convo: {}, msgs: {} };
  var savedChats = {};
  // Deep link: ?uri=<vrs://provider/collection> (repeat for several) &chat=<saved conversation id>. Kept in step with
  // the selection (tree click / tick), a new conversation and every saved message, and restored on load - so a
  // reload or a shared link comes back to the same collection(s) and the same conversation.
  function syncUrl() {
    try {
      var t = targets(), q = new URLSearchParams(), rec = t.length ? savedChats[key(t)] : null;
      t.forEach(function (c) { q.append("uri", c.uri); });
      if (rec && rec.id) q.set("chat", rec.id);
      var s = q.toString(), next = location.pathname + (s ? "?" + s : "") + location.hash, k = key(t);
      if (next === location.pathname + location.search + location.hash) { syncedKey = k; return; }
      // a NEW selection is a history step (Back returns to the previous one); a chat id added to the same
      // selection, or a step taken by Back / Forward itself, only rewrites the current entry
      if (syncedKey !== null && syncedKey !== k && !fromHistory) history.pushState(null, "", next);
      else history.replaceState(null, "", next);
      syncedKey = k;
    } catch (e) { /* the url is a convenience */ }
  }
  var syncedKey = null, fromHistory = false;
  window.addEventListener("popstate", function () {          // Back / Forward: show what the URL names
    fromHistory = true;
    Promise.resolve(restoreFromUrl(true)).catch(function () {}).then(function () { fromHistory = false; });
  });
  // show the restored collection in the left tree: open its provider and mark the row (children load lazily)
  function revealInTree(c) {
    if (!_tree || !c || !c.provider) return;
    try { _tree.expandTo("p:" + c.provider, { includeSelf: true }); } catch (e) { return; }
    var tries = 0;
    (function tick() {
      if (!_tree) return;
      if (c.group) { try { _tree.expandTo(groupPath(c), { includeSelf: true }); } catch (e) { /* not loaded yet */ } }
      _tree.setActive("c:" + c.uri);
      // THIS row active (expanding its host folder marks the folder active first)
      if (!document.querySelector('.tree-row.active[data-path="' + CSS.escape("c:" + c.uri) + '"]') && ++tries < 20) setTimeout(tick, 150);
    })();
  }
  function adoptChat(chat) {                      // show a saved conversation (history click or deep link)
    var t = chat.targets || [], k = key(t);
    S.checked = {}; t.forEach(function (c) { S.checked[c.uri] = c; });
    S.cur = t[0] || null; S.msgs[k] = chat.messages;
    savedChats[k] = {id: chat.id, revision: chat.revision, title: chat.title, ttl_days: chat.ttl_days || 0,
      convo: chat.conversation_ids || {}, ready: Promise.resolve(), queue: Promise.resolve()};
    retarget(); revealInTree(S.cur);
  }
  var providersP = null;
  function loadProviders() {                      // once, whichever sidebar tab is showing (the tab is remembered)
    return providersP || (providersP = call("providers", {}).then(function (r) { S.providers = (r && r.providers) || []; return S.providers; }));
  }
  function restoreFromUrl(fromPop) {
    var q = new URLSearchParams(location.search), uris = q.getAll("uri"), chat = q.get("chat");
    if (!uris.length && !chat) {
      if (fromPop) { S.checked = {}; S.cur = null; retarget(); }           // Back to the page with nothing selected
      return;
    }
    function fromUris() {
      var provs = {}, U = window.AppUIProviderUri;
      uris = uris.map(U.canonical);           // an old ?uri=vrs://p/c link finds the canonical collection row
      uris.forEach(function (u) { var p = U.providerOf(u); if (p) provs[p] = 1; });
      return Promise.all(Object.keys(provs).map(function (p) { return call("collections", {provider: p}); })).then(function (rs) {
        var found = {}; rs.forEach(function (r) { (r.collections || []).forEach(function (c) { found[U.canonical(c.uri)] = c; }); });
        var t = uris.map(function (u) { return found[u]; }).filter(Boolean);
        if (!t.length) return setStatus("Link: collection not found - " + uris.join(", "));
        S.checked = {};
        if (t.length > 1) t.forEach(function (c) { S.checked[c.uri] = c; });
        S.cur = t[0]; retarget(); revealInTree(S.cur);
      });
    }
    if (!chat) return fromUris();
    return call("conversations.get", {id: chat}).then(function (r) {
      if (r.ok && r.conversation) return adoptChat(r.conversation);
      setStatus("Link: saved conversation not found" + (uris.length ? " - opening its collection" : ""));
      return uris.length ? fromUris() : undefined;
    });
  }
  var refreshHistory = function () {};
  // The History tab follows the selection: by default only the conversations of the selected provider(s) are listed
  // (a switch shows all); retarget() re-filters it, refreshHistory() reloads the list from the server.
  var applyHistory = function () {};
  var rebuildHistoryToolbar = function () {};     // renderHistory sets it: the toolbar labels follow the UI language live
  var historyRows = [], historyScope = 'provider';
  try { historyScope = localStorage.getItem('vrs.historyScope') === 'all' ? 'all' : 'provider'; } catch (e) { /* optional preference */ }
  function providerOf(uri) { return window.AppUIProviderUri.providerOf(uri); }
  function newConversation() {
    var t = targets(), k = key(t);
    if (mode !== 'ask') { S.msgs[k + '|' + mode] = []; mountChat(); return; }
    savedChats[k] = {convo: {}, ready: Promise.resolve(), queue: Promise.resolve()};
    S.msgs[k] = []; mountChat();
  }
  function restoreChat(t) {
    var k = key(t), record = savedChats[k];
    if (record) return record;
    record = savedChats[k] = {convo: {}, queue: Promise.resolve()};
    record.ready = call('conversations.list', {uris: t.map(function (c) { return c.uri; }), limit: 1}).then(function (r) {
      var match = (r.conversations || []).find(function (c) { return key(c.targets || []) === k; });
      if (!match) return null;
      return call('conversations.get', {id: match.id});
    }).then(function (r) {
      if (savedChats[k] !== record || !r || !r.ok) return;
      var chat = r.conversation;
      record.id = chat.id; record.revision = chat.revision;
      record.title = chat.title;
      record.ttl_days = chat.ttl_days || 0;
      record.convo = chat.conversation_ids || {};
      S.msgs[k] = chat.messages || [];
      if (_chat && key(targets()) === k) _chat.setMessages(S.msgs[k]);
    });
    return record;
  }
  function saveChat(t, list, record) {
    var snapshot = JSON.parse(JSON.stringify({targets: t, messages: list, conversation_ids: record.convo, ttl_days: record.ttl_days || 0,
      title: record.title || titleOf((list.find(function (m) { return m.role === 'user'; }) || {}).content) || 'Conversation'}));
    record.queue = record.queue.then(function () {
      if (record.conflict || record.deleted) return;
      return call('conversations.save', {id: record.id, revision: record.revision,
        conversation: snapshot, confirm: true}).then(function (r) {
        if (r.ok) { record.id = r.id; record.revision = r.revision; refreshHistory(true); syncUrl(); }
        else { record.conflict = !!r.conflict; setStatus('Conversation not saved: ' + errOf(r)); }
      });
    });
    return record.queue;
  }
  var summaryLanguage = '';
  try { summaryLanguage = localStorage.getItem('vrs.summaryLanguage') || ''; } catch (e) { /* optional preference */ }
  if (['', 'en', 'ko'].indexOf(summaryLanguage) < 0) summaryLanguage = '';
  // three ways to use the ticked collections: SEARCH = each provider's OWN search (ranked hits, no LLM, nothing saved) · ASK = the provider's own
  // answer (Gemini / Glean write one; FPT, VIS and files only quote passages) · ANSWER = an LLM writes a grounded, cited answer from the retrieved
  // passages, following the user's instructions (nothing saved either)
  var mode = 'ask';
  try { var saved = localStorage.getItem('vrs.page.mode'); if (saved === 'search' || saved === 'answer') mode = saved; } catch (e) { /* optional preference */ }
  var refreshCollections = false, refreshTimer = null;
  function invalidateCollections() {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(function () {
      if (!_tree) return;
      refreshCollections = true;
      _tree.setRoots(S.providers.map(provNode));
      refreshCollections = false;
    }, 100);
  }
  // a saved chat's title: its first question, or - for a structured request - the request's readable label
  function titleOf(text) { var r = window.AppUITextUtils && AppUITextUtils.structuredRequest && AppUITextUtils.structuredRequest(text); return r ? (r.label || r.vrs) : text; }
  function setStatus(m) { try { _app.setStatus(m); } catch (e) { /* not mounted */ } }

  function provNode(p) {
    return { name: p.label + (p.warnings && p.warnings.length ? "  ⚠" : ""), path: "p:" + p.name, icon: p.icon || "🔎",
             hasChildren: true, data: { kind: "provider", p: p } };
  }
  function collNode(c) {
    return { name: c.tree_title || c.title, path: "c:" + c.uri, icon: "📓", hasChildren: false,
             badge: c.size != null ? String(c.size) : "", data: { kind: "collection", c: c } };
  }
  // a provider's collections, nested: a collection with a `group` (providers/pylon: its host) goes into a sub-folder
  // of that name, in first-seen order; the others stay rows of the provider
  function groupPath(c) { return "g:" + c.provider + ":" + c.group; }
  function collNodes(cols) {
    var out = [], groups = {};
    cols.forEach(function (c) {
      if (!c.group) { out.push(collNode(c)); return; }
      var g = groups[c.group];
      if (!g) {
        g = groups[c.group] = { name: c.group_label || c.group, path: groupPath(c), icon: "🛰️", hasChildren: true,
                                data: { kind: "group", children: [] } };   // data.children: the tree filter finds them
        out.push(g);
      }
      g.data.children.push(collNode(c));
    });
    return out;
  }
  function renderTree(host) {
    var box = document.createElement("div"); box.style.cssText = "height:100%;overflow:auto";
    host.appendChild(box);
    _tree = AppUITree.create({
      container: box, searchable: true, searchPlaceholder: T('filter_collections'), storageKey: "vrs.tree",
      decorateRow: function (n, row) { if (window.VrsUx) window.VrsUx.decorateRow(n, row); },
      checkable: function (n) { return (n.data || {}).kind === "collection"; },
      onCheck: function (n, on) { var c = n.data.c; if (on) S.checked[c.uri] = c; else delete S.checked[c.uri]; retarget(); },
      onSelect: function (n) { if ((n.data || {}).kind === "collection") select(n.data.c); },
      onExpand: function (n, cb) {
        if ((n.data || {}).kind === "group") return cb(n.data.children || []);   // a provider's sub-folder: its rows are known
        call("collections", { provider: n.data.p.name, refresh: refreshCollections }).then(function (r) {
          if (!r.ok) { setStatus(n.data.p.label + ": " + errOf(r)); return cb([]); }
          cb(collNodes(r.collections || []));
        });
      }
    });
    loadProviders().then(function () {
      _tree.setRoots(S.providers.map(provNode));
      setStatus(S.providers.length + " retrieval provider(s)");
      if (!S.providers.length) _body.innerHTML = '<div style="padding:16px" class="vrs-dim">No provider declares a <code>vrs_provider</code> block yet.</div>';
    });
  }
  function targets() {
    var t = Object.keys(S.checked).map(function (u) { return S.checked[u]; });
    return t.length ? t : (S.cur ? [S.cur] : []);
  }
  function key(t) { return t.map(function (c) { return c.uri; }).sort().join("|"); }
  function capabilities(c) { return c.capabilities || {}; }
  function providerInfo(c) {
    var cap = capabilities(c), hints = [cap.follow_ups === false ? 'independent questions' : 'follow-ups',
      cap.source_filter ? 'source filtering supported' : 'all sources', cap.streaming ? 'streaming supported' : 'complete answers',
      'parallel ' + (cap.max_parallel || 4)];
    if (cap.typical_latency_s != null) hints.push('usually ~' + cap.typical_latency_s + ' s');
    return hints.join(' · ');
  }
  function renderHead() {
    var t = targets(), many = t.length > 1;
    var destinations = Array.from(new Set(t.map(function (c) { return c.question_destination || c.provider || c.uri.split('/')[2]; })));
    var flow = t.length ? T('flow_q', {dest: destinations.join(', ')}) +
      (many || summaryLanguage ? T('flow_sum') : '.') : '';
    if (mode === 'answer' && t.length) flow = 'Answer \u2192 ' + destinations.join(', ') + ': the retrieved passages are given to an LLM (the synthesis order) that writes one cited answer' + (window.VrsAsk && window.VrsAsk.instructions() ? ', following your instructions.' : '.');
    if (mode === 'search' && t.length) flow = 'Search \u2192 ' + destinations.join(', ') + ': the provider\'s own search - ranked hits with links, no LLM, no summary.';
    AppUIToolbar.create({ container: _head,
      subtitleWrap: true,
      title: !t.length ? T('title') : many ? T('n_collections', {n: t.length}) : t[0].title,
      subtitle: !t.length ? T('subtitle_none')
        : (many ? t.map(function (c) { return c.title; }).join(" · ") + " — " + T('merged') : t[0].uri + ' · ' + providerInfo(t[0])) + ' · ' + flow,
      right: [{type: 'select', ariaLabel: 'Mode', value: mode,
        options: [{value: 'ask', label: '\u2728 Ask (provider answer)'}, {value: 'answer', label: '\ud83e\udd16 Answer (LLM + instructions)'}, {value: 'search', label: '\ud83d\udd0e Search (no LLM)'}],
        onChange: function (value) { mode = value === 'search' || value === 'answer' ? value : 'ask';
          try { localStorage.setItem('vrs.page.mode', mode); } catch (e) { /* optional preference */ }
          retarget();
        }}].concat(mode === 'search' ? [] : [{type: 'select', ariaLabel: T('sum_lang'), value: summaryLanguage,
        options: [{value: '', label: T('sum_auto')}, {value: 'en', label: T('sum_en')},
                  {value: 'ko', label: T('sum_ko')}],
        onChange: function (value) { summaryLanguage = value;
          try { localStorage.setItem('vrs.summaryLanguage', value); } catch (e) { /* optional preference */ }
          renderHead();
        }}]).concat(window.VrsUx ? window.VrsUx.headItems(t) : [], window.VrsUx && window.VrsUx.localeItem() ? [window.VrsUx.localeItem()] : [],
          mode === 'answer' ? [{ id: "instructions", command: "instructions", label: '\ud83d\udcdd Instructions' }] : [],
          t.length ? [{ id: "new", command: "new", label: T('new_conv') }] : []),
      onCommand: function (id) {
        if (id === "instructions") return editInstructions();
        if (id !== "new") return;
        newConversation();
      } });
    // several ticked: each one as a chip (x unticks it) + "clear" - ticks restored from a saved chat / a link / a preset can sit
    // in folded provider folders, and the subtitle alone gave no way to drop them
    if (many && Object.keys(S.checked).length) {
      var bar = document.createElement('div');
      bar.className = 'vrs-ticked';
      bar.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px;align-items:center;padding:4px 10px 6px;font-size:11px';
      bar.innerHTML = '<span class="vrs-dim">Asking:</span>' + t.map(function (c) {
        return '<span class="vrs-chip" style="display:inline-flex;align-items:center;gap:3px;padding:1px 4px 1px 8px;border:1px solid var(--accent);border-radius:10px">' +
          esc(c.title) + '<button type="button" data-untick="' + esc(c.uri) + '" aria-label="Untick ' + esc(c.title) +
          '" style="border:0;background:transparent;color:var(--text-muted);cursor:pointer;font-size:12px;padding:0 2px">\u00d7</button></span>'; }).join('') +
        '<button type="button" data-untick="*" style="border:0;background:transparent;color:var(--accent);cursor:pointer;font-size:11px">ask only the first</button>';
      bar.addEventListener('click', function (ev) {
        var b = ev.target.closest('button[data-untick]'); if (!b) return;
        var u = b.getAttribute('data-untick');
        if (u === '*') { var keep = t[0]; S.checked = {}; S.cur = keep; }
        else { delete S.checked[u]; if (S.cur && S.cur.uri === u) S.cur = S.checked[Object.keys(S.checked)[0]] || null; }
        if (Object.keys(S.checked).length === 1) { S.cur = S.checked[Object.keys(S.checked)[0]]; S.checked = {}; }
        if (_tree && _tree.setCheckedPaths) { try { _tree.setCheckedPaths(Object.keys(S.checked).map(function (k) { return 'c:' + k; })); } catch (e) { /* tree not ready */ } }
        retarget();
      });
      _head.appendChild(bar);
    }
  }
  // 🧭 a provider with a dialog (FPT backlog, code flow): the shared AppUIRequestDialog adds a 'Form a request' button;
  // the JSON it puts in the composer is sent as the question and answered by the provider as is (ai/vrs.ask {request})
  function addRequestButton(t) {
    if (!window.AppUIRequestDialog || !t.length) return;
    // several ticked: the dialog opens on the first one that has a dialog (its request goes as is to that collection;
    // the others get its `question`)
    window.AppUIRequestDialog.targets().then(function (list) {
      var first = t.filter(function (x) { return list.some(function (l) { return l.uri === x.uri; }); })[0];
      if (first) window.AppUIRequestDialog.attach(_body, {uri: first.uri, onStatus: setStatus});
    }, function () {});
  }
  // UX wave (vrs_ux.js / vrs_run.js): UI strings (#79), question templates (#55), the backend-orchestrated fan-out with Stop / Retry (#16)
  function T(k, p) { return window.VrsUx ? window.VrsUx.t(k, p) : k; }
  function uxOptions() {
    var o = window.VrsRun ? window.VrsRun.options(window.VrsUx && window.VrsUx.t) : {};
    if (window.VrsUx) { o.t = window.VrsUx.t; o.templates = window.VrsUx.templates; }
    return o;
  }
  // answer quality (vrs_quality.js, #11 #12 #40 #41 #49 #50 #51 #77): linked sources + clause refs, verification, follow-ups, feedback, untick advice
  function qualityHooks(record) {
    return window.VrsQuality ? window.VrsQuality.hooks({ chatId: function () { return record.id; }, untick: function (uri) {
      delete S.checked[uri];
      if (_tree && _tree.setCheckedPaths) { try { _tree.setCheckedPaths(Object.keys(S.checked).map(function (u) { return "c:" + u; })); } catch (e) { /* tree not ready */ } }
      if (S.cur && S.cur.uri === uri && Object.keys(S.checked).length) S.cur = S.checked[Object.keys(S.checked)[0]];
      setStatus("Unticked " + uri); retarget();
    } }) : {};
  }
  // the user's instructions for an Answer (ai/vrs.answer system): saved in this browser, sent with every answer
  function editInstructions() {
    if (!window.AppUIDialog || !window.VrsAsk) return;
    var box = document.createElement('div'), ta = document.createElement('textarea'), note = document.createElement('div');
    ta.value = window.VrsAsk.instructions(); ta.maxLength = 4000; ta.rows = 8; ta.setAttribute('aria-label', 'Instructions for the answer');
    ta.placeholder = 'Optional: how the answer should be written - tone, format, focus, language. It never overrides the grounding rules (answer only from the passages, cite them).';
    ta.style.cssText = 'width:100%;box-sizing:border-box;font:inherit;padding:6px 8px;background:var(--bg-primary);color:var(--text-primary);border:1px solid var(--border);border-radius:var(--radius-sm,4px)';
    note.className = 'vrs-dim'; note.style.cssText = 'font-size:11px;margin-top:6px';
    note.textContent = 'Sent with every Answer. Saved in this browser. Providers can add their own guidance (e.g. how to quote ids).';
    box.append(ta, note);
    AppUIDialog.show({ title: 'Instructions for the answer', body: box, width: 'min(640px, 92vw)',
      buttons: [{ text: 'Save', action: function () { window.VrsAsk.instructions(ta.value.trim()); renderHead(); } }, { text: 'Cancel' }] });
  }
  // SEARCH mode: the provider's own search (ai/vrs.search -> its search_op), no LLM. ONE pseudo-target stands for the ticked collections;
  // its ask is VrsAsk.search (hits merged best first, a short list + 'Open as a table'). Nothing is saved as a conversation, there is no
  // summary language, no follow-ups and no request dialog; the chat of the same collections in Ask mode is kept apart.
  // Search / Answer chats are not server conversations: the last 12 messages of up to 12 of them are kept in this browser (restored on reload,
  // listed in History with a mode badge)
  var LOCAL_KEY = 'vrs.page.msgs.v1';
  function localChats() { try { return JSON.parse(localStorage.getItem(LOCAL_KEY) || '{}') || {}; } catch (e) { return {}; } }
  var localTimer = null;
  function saveLocalChats(t, m, k) {
    clearTimeout(localTimer);
    localTimer = setTimeout(function () {
      try {
        var all = localChats(), keep = (S.msgs[k] || []).filter(function (x) { return x && typeof x.content === 'string' && x.role && !x.pending; }).slice(-12)
          .map(function (x) { return { role: x.role, content: x.content.slice(0, 6000), label: x.label, title: x.title }; });
        if (keep.length) all[k] = { t: Date.now(), mode: m, msgs: keep, targets: t.map(function (c) { return { uri: c.uri, id: c.id, title: c.title, provider: c.provider, noun: c.noun, capabilities: c.capabilities, question_destination: c.question_destination }; }) };
        else delete all[k];
        Object.keys(all).sort(function (a, b) { return all[b].t - all[a].t; }).slice(12).forEach(function (x) { delete all[x]; });
        localStorage.setItem(LOCAL_KEY, JSON.stringify(all));
        if (typeof applyHistory === 'function') applyHistory();
      } catch (e) { /* optional */ }
    }, 800);
  }
  function mountSearchChat(t) {
    var m = mode, k = key(t) + '|' + m;
    if (!S.msgs[k]) { var was = localChats()[k]; if (was && was.msgs) S.msgs[k] = was.msgs; }
    var tt = [{ uri: 'vrs-' + m + ':' + key(t), title: t.length === 1 ? t[0].title : (m === 'search' ? 'Search ' : 'Answer from ') + t.length + ' collections', provider: m,
      capabilities: { follow_ups: false, streaming: false }, _targets: t }];
    _body.replaceChildren();
    if (!S.msgs[k]) S.msgs[k] = [];
    var searchConvo = {};
    var AH = m === 'answer' && window.VrsQuality && window.VrsQuality.answerHooks ? window.VrsQuality.answerHooks({}) : {};   // helpful / wrong on an Answer
    _rc = AppUIRetrievalChat.create({ container: _body, hrefPrefix: 'vrs', targets: tt, replyFooter: AH.replyFooter, onReplyAction: AH.onReplyAction,
      messages: function () { return (S.msgs[k] = S.msgs[k] || []); },
      convo: function () { return searchConvo; },
      language: function () { return ''; },
      onStatus: setStatus,
      onChange: function () { saveLocalChats(t, m, k); },
      ask: function (c, text, id, onP, onH) { return m === 'search' ? window.VrsAsk.search(c._targets, text) : window.VrsAsk.answer(c._targets, text, { language: summaryLanguage || undefined }, onP, onH); },
      shownChat: function (list) { return _chat && S.msgs[key(targets()) + '|' + m] === list ? _chat : null; } });
    _chat = _rc.chat;
    _chat.setMessages(S.msgs[k] || []);
    setStatus(m === 'search' ? 'Search: the provider\'s own search, no LLM' : 'Answer: an LLM writes one cited answer from the retrieved passages');
  }
  function mountChat() {
    var t = targets();
    if (!t.length) { _chat = null; _body.innerHTML = '<div style="padding:16px" class="vrs-dim">Select a collection on the left to chat with it, or tick several: the question then goes to all of them and the answers are merged into one summary.</div>'; return; }
    if (mode !== 'ask') return mountSearchChat(t);
    var k = key(t), many = t.length > 1;
    var record = restoreChat(t);
    _body.replaceChildren();
    if (!S.msgs[k]) S.msgs[k] = [];
    // ONE chat over the ticked collections (live per-row progress, merged summary): the shared AppUIRetrievalChat
    var QH = qualityHooks(record);
    _rc = AppUIRetrievalChat.create(Object.assign({ container: _body, hrefPrefix: "vrs", targets: t,
      replyFooter: QH.replyFooter, onReplyAction: QH.onReplyAction,
      messages: function () { return (S.msgs[k] = S.msgs[k] || []); },
      convo: function () { return record.convo; },
      language: function () { return summaryLanguage; },
      onStatus: setStatus,
      shownChat: function (list) { return _chat && S.msgs[key(targets())] === list ? _chat : null; },
      beforeSend: function () { return record.ready; },
      onChange: function (list) { return saveChat(t, list, record); } }, uxOptions()));
    _chat = _rc.chat;
    _chat.setMessages(S.msgs[k] || []);
    addRequestButton(t);
    var mountedChat = _chat;
    mountedChat.setBusy(true);
    record.ready.finally(function () { mountedChat.setBusy(false); });
    syncUrl(); record.ready.then(syncUrl, function () {});
  }
  // labels the page does not rebuild on retarget(): tree filter + row buttons, sidebar tab titles, History toolbar / note / filter, targets bar
  function relabelChrome() {
    try {
      var tf = document.querySelector('#app-left .tree-search'); if (tf) tf.placeholder = T('filter_collections');
      var hist = document.querySelector('#app-left .vrs-hist-host');
      var hs = hist && hist.querySelector('.tree-search'); if (hs) hs.placeholder = T('find_conversation');
      if (window.VrsUx && window.VrsUx.relabel) window.VrsUx.relabel(document.getElementById('app-left') || document);
      Array.prototype.forEach.call(document.querySelectorAll('#app-left [role=tab], #app-left .sidebar-tab, #app-left .tab-btn, #app-left .app-tab'), function (b) {
        var id = (b.getAttribute('data-tab') || b.getAttribute('data-tab-id') || b.id || '') + '|' + b.textContent.trim();
        if (/collections/i.test(id) || b.textContent.trim() === '컬렉션') b.textContent = T('tab_collections');
        else if (/history/i.test(id) || b.textContent.trim() === '기록') b.textContent = T('history');
      });
      rebuildHistoryToolbar(); applyHistory();
      if (window.VrsTargetsBar && window.VrsTargetsBar.relabel) window.VrsTargetsBar.relabel();
    } catch (e) { /* cosmetic */ }
  }
  function retarget() {
    // the tree's boxes always show what is asked: a saved chat (?chat=), a link (?uri=) or a preset set S.checked without
    // touching the tree, so "nothing is checked" could still ask 6 collections
    if (_tree && _tree.setCheckedPaths) { try { _tree.setCheckedPaths(Object.keys(S.checked).map(function (u) { return "c:" + u; })); } catch (e) { /* tree not ready */ } }
    renderHead(); mountChat(); applyHistory();
  }
  // clicking a collection's NAME asks only that one: ticked collections it is not one of are unticked (they used to stay the
  // targets, so the chat kept asking the earlier ticked ones too); ticking boxes is how several are asked
  function select(c) {
    if (c && Object.keys(S.checked).length) {             // even when it is one of the ticked ones: a click is "only this"
      S.checked = {};
      if (_tree && _tree.setCheckedPaths) { try { _tree.setCheckedPaths([]); } catch (e) { /* tree not ready */ } }
    }
    S.cur = c; retarget();
  }
  // minimal hook for assets/vrs_targets.js (presets / + family / route suggestions): adopt a set of collections as the ticked ones
  window.VrsPage = { current: function () { return targets(); }, status: function (m) { setStatus(m); },
    adopt: function (cols) { S.checked = {}; cols.forEach(function (c) { S.checked[c.uri] = c; }); S.cur = cols[0] || null; retarget(); revealInTree(S.cur); },
    // VRS_TODO #55-#78 hooks (vrs_ux.js / vrs_run.js)
    messages: function () { return S.msgs[key(targets())] || []; },
    chatId: function () { var r = savedChats[key(targets())]; return r && r.id || null; },
    stopAll: function () { if (_rc && _rc.stopAll) _rc.stopAll(); },
    refreshHead: function () { renderHead(); },
    // tick (or, when all of them already are, untick) every collection of ONE provider - the tree row's ☑ button
    tickProvider: function (name) {
      return call("collections", {provider: name}).then(function (r) {
        var cols = r.collections || [];
        if (!r.ok || !cols.length) return setStatus(name + ": " + errOf(r));
        var all = cols.every(function (c) { return S.checked[c.uri]; });
        cols.forEach(function (c) { if (all) delete S.checked[c.uri]; else S.checked[c.uri] = c; });
        if (_tree && _tree.setCheckedPaths) _tree.setCheckedPaths(Object.keys(S.checked).map(function (u) { return "c:" + u; }));
        if (!all) S.cur = S.cur || cols[0];
        retarget(); setStatus(T('ticked_n', {n: Object.keys(S.checked).length}));
      });
    } };
  function renderHistory(host) {
    var toolbar = document.createElement('div'), rows = document.createElement('div'), selectedChat = null;
    var note = document.createElement('div');
    note.className = 'vrs-dim'; note.style.cssText = 'padding:2px 8px;font-size:11px';
    function historyRecord(chat) {
      var record = savedChats[key(chat.targets)];
      return record && record.id === chat.id ? record : {queue: Promise.resolve()};
    }
    host.style.cssText = 'display:flex;flex-direction:column;height:100%;min-height:0'; host.classList.add('vrs-hist-host');
    rows.style.cssText = 'flex:1;overflow:auto;min-height:0'; host.append(toolbar, note, rows);
    var history = AppUITree.create({container: rows, searchable: true, searchPlaceholder: T('find_conversation'),
      onSelect: function (node) {
        if (String(node.path).indexOf('local:') === 0) {              // a kept Search / Answer chat: its mode and collections come back
          var was = localChats()[String(node.path).slice(6)];
          if (!was) return;
          mode = was.mode === 'search' ? 'search' : 'answer';
          try { localStorage.setItem('vrs.page.mode', mode); } catch (e) { /* optional preference */ }
          S.checked = {}; was.targets.forEach(function (c) { S.checked[c.uri] = c; });
          S.cur = was.targets[0] || null; S.msgs[String(node.path).slice(6)] = was.msgs;
          retarget(); revealInTree(S.cur);
          return;
        }
        call('conversations.get', {id: node.path}).then(function (r) {
          if (!r.ok) return setStatus(errOf(r));
          selectedChat = r.conversation;
          adoptChat(selectedChat);
        });
      }});
    function providerLabel(name) {
      var p = S.providers.find(function (x) { return x.name === name; });
      return p ? p.label : name;
    }
    applyHistory = function () {
      var provs = {}, names;
      targets().forEach(function (c) { provs[providerOf(c.uri)] = 1; });
      names = Object.keys(provs).filter(Boolean);
      var scoped = historyScope === 'provider' && names.length > 0;
      var list = historyRows.filter(function (c) {
        return !scoped || (c.targets || []).some(function (t) { return provs[providerOf(t.uri)]; });
      });
      var kept = localChats(), localRows = Object.keys(kept).filter(function (k) {      // Search / Answer chats kept in this browser, with a mode badge
        return !scoped || (kept[k].targets || []).some(function (t) { return provs[providerOf(t.uri)]; });
      }).sort(function (a, b) { return kept[b].t - kept[a].t; }).map(function (k) {
        var e = kept[k], first = (e.msgs || []).filter(function (x) { return x.role === 'user'; })[0];
        return {path: 'local:' + k, hasChildren: false, name: (e.mode === 'search' ? '\ud83d\udd0e Search' : '\ud83e\udd16 Answer') + ' \u00b7 ' + String((first && first.content) || '').slice(0, 60) +
          ' \u00b7 ' + new Date(e.t).toLocaleString() + ' \u00b7 ' + (e.targets || []).map(function (t) { return t.title || t.uri; }).join(', ')};
      });
      history.setRoots(localRows.concat(list.map(function (c) {
        var old = outdated(c), dv = c.data_version || {};
        return {path: c.id, name: (old ? '\u26a0 ' + T('outdated') + ' \u00b7 ' : '') + c.title + ' · ' + new Date(c.updated * 1000).toLocaleString() +
          (dv.built ? ' · built ' + String(dv.built).slice(0, 16).replace('T', ' ') : '') +
          ' · ' + (c.targets || []).map(function (t) { return t.title || t.uri; }).join(', ') +
          (c.expires_at ? ' · expires ' + new Date(c.expires_at * 1000).toLocaleDateString() : ''), hasChildren: false};
      })));
      note.textContent = scoped
        ? T('hist_some_n', {n: list.length, total: historyRows.length, names: names.map(providerLabel).join(', ')})
        : T('hist_all_n', {n: historyRows.length});
    };
    // A saved chat is OUTDATED when its latest answer was built from another data version than its collection has now
    // (providers that declare a version_op: the index commit, the code version ...): Re-ask asks its question again.
    var currentVersions = {}, versionsKey = '', versionsAt = 0;
    function outdated(c) {
      var t = c.targets || [], dv = c.data_version, cur = t.length === 1 ? currentVersions[t[0].uri] : null;
      if (!dv || !cur) return false;
      return Object.keys(cur).some(function (k) { return dv[k] != null && String(dv[k]) !== String(cur[k]); });
    }
    refreshHistory = function (answered) {
      call('conversations.list', {}).then(function (r) {
        if (!r.ok) return setStatus(errOf(r));
        historyRows = r.conversations || [];
        applyHistory();
        var uris = {};
        historyRows.forEach(function (c) { if (c.data_version && (c.targets || []).length === 1) uris[c.targets[0].uri] = 1; });
        // the collections' current versions change only when their data is rebuilt: a plain Refresh reuses them for 60 s,
        // an answer that just arrived (answered === true) asks again
        var key = Object.keys(uris).sort().join('\n');
        if (!key || (answered !== true && versionsKey === key && Date.now() - versionsAt < 60000)) return;
        call('data_versions', {uris: Object.keys(uris)}).then(function (v) {
          if (v && v.ok) { currentVersions = v.versions || {}; versionsKey = key; versionsAt = Date.now(); applyHistory(); }
        });
      });
    };
    function buildToolbar() { AppUIToolbar.create({container: toolbar, title: T('history'), right: [
      {type: 'select', ariaLabel: T('hist_scope'), value: historyScope,
        options: [{value: 'provider', label: T('this_provider')}, {value: 'all', label: T('all_providers')}],
        onChange: function (value) {
          historyScope = value === 'all' ? 'all' : 'provider';
          try { localStorage.setItem('vrs.historyScope', historyScope); } catch (e) { /* optional preference */ }
          applyHistory();
        }},
      {label: T('new_conv').replace(/^/, '+ '), action: newConversation}, {label: T('refresh'), action: refreshHistory},
      {label: T('reask'), title: 'Ask the selected conversation\'s last question again (an outdated one gets an answer from the current data)',
        action: function () {
          if (!selectedChat) return setStatus('Select a conversation first');
          var last = (selectedChat.messages || []).filter(function (m) { return m.role === 'user'; }).pop();
          if (!last) return setStatus('This conversation has no question to ask again');
          // the selected conversation is already the open chat (selecting it adopted it): ask its question there
          if (_chat && _chat.send) _chat.send(last.content);
        }},
      {label: T('copy_md'), action: function () {
        if (!selectedChat) return setStatus('Select a conversation first');
        var chosen = selectedChat;
        historyRecord(chosen).queue.then(function () { return call('conversations.markdown', {id: chosen.id}); })
          .then(function (r) {
            if (!r.ok) return setStatus(errOf(r));
            return AppUICore.copyText(r.markdown).then(function () { setStatus('Conversation Markdown copied'); },
              function () { setStatus('Clipboard unavailable'); });
          });
      }},
      {label: T('export_ws'), action: function () {
        if (!selectedChat) return setStatus('Select a conversation first');
        var chosen = selectedChat;
        historyRecord(chosen).queue.then(function () {
          return call('conversations.export', {id: chosen.id, confirm: true});
        }).then(function (r) { setStatus(r.ok ? 'Saved in active workspace: ' + r.url : errOf(r)); });
      }},
      {label: T('export_docx'), title: 'Word document; the [C#] attribution becomes footnotes', action: function () {
        if (!selectedChat) return setStatus(T('select_first'));
        var chosen = selectedChat;
        historyRecord(chosen).queue.then(function () { return window.VrsUx && window.VrsUx.exportDocx(chosen.id); });
      }},
      {label: T('rename'), action: function () {
        if (!selectedChat) return setStatus('Select a conversation first');
        AppUIDialog.prompt('Conversation title', selectedChat.title || '', function (title) {
          if (!String(title || '').trim()) return;
          var chosen = selectedChat, record = historyRecord(chosen);
          record.queue.then(function () { return call('conversations.get', {id: chosen.id}); }).then(function (r) {
            if (!r.ok) return setStatus(errOf(r));
            r.conversation.title = String(title).trim();
            return call('conversations.save', {id: chosen.id, revision: r.conversation.revision,
              conversation: r.conversation, confirm: true}).then(function (saved) {
              if (!saved.ok) return setStatus(errOf(saved));
              record.title = r.conversation.title; record.revision = saved.revision;
              selectedChat = r.conversation; refreshHistory();
            });
          });
        });
      }},
      {label: T('retention'), action: function () {
        if (!selectedChat) return setStatus('Select a conversation first');
        var chosen = selectedChat, record = historyRecord(chosen);
        AppUIDialog.prompt('Retention in days from creation (0 = no expiry)', String(chosen.ttl_days || 0), function (value) {
          var days = Number(value);
          if (!/^\d+$/.test(String(value)) || !Number.isInteger(days) || days > 3650) return setStatus('Use 0–3650 days');
          record.queue.then(function () { return call('conversations.get', {id: chosen.id}); }).then(function (r) {
            if (!r.ok) return setStatus(errOf(r));
            r.conversation.ttl_days = days;
            return call('conversations.save', {id: chosen.id, revision: r.conversation.revision,
              conversation: r.conversation, confirm: true}).then(function (saved) {
              if (!saved.ok) return setStatus(errOf(saved));
              record.ttl_days = days; record.revision = saved.revision;
              selectedChat = r.conversation; refreshHistory();
            });
          });
        });
      }},
      {label: T('delete_all'), action: function () {
        AppUIDialog.confirm('Delete all your saved retrieval conversations?', function () {
          var records = Object.keys(savedChats).map(function (k) { return savedChats[k]; });
          records.forEach(function (r) { r.deleted = true; });
          Promise.all(records.map(function (r) { return r.queue; })).then(function () {
            return call('conversations.delete_all', {confirm: true});
          }).then(function (r) {
            if (!r.ok) { records.forEach(function (record) { record.deleted = false; }); return setStatus(errOf(r)); }
            savedChats = {}; S.msgs = {}; selectedChat = null; newConversation(); refreshHistory();
          });
        });
      }},
      {label: T('delete'), action: function () {
        if (!selectedChat) return setStatus('Select a conversation first');
        var chosen = selectedChat, record = historyRecord(chosen);
        AppUIDialog.confirm('Delete this conversation?', function () {
          record.deleted = true;
          record.queue.then(function () { return call('conversations.delete', {id: chosen.id, confirm: true}); })
            .then(function (r) {
              if (!r.ok) { record.deleted = false; return setStatus(errOf(r)); }
              selectedChat = null;
              if (savedChats[key(chosen.targets)] === record && key(targets()) === key(chosen.targets)) newConversation();
              refreshHistory();
            });
        });
      }}]}); }
    buildToolbar(); rebuildHistoryToolbar = buildToolbar;
    refreshHistory();
  }
  window.AppUIReady.then(function () {
    call('warmup', {}).then(function (r) {
      var unavailable = (r.providers || []).filter(function (p) { return !p.ready; });
      if (unavailable.length) setStatus('Retrieval sign-in or connection needs attention: ' +
        unavailable.map(function (p) { return p.provider; }).join(', '));
      else {          // a provider's own upkeep note (e.g. what its automatic prune of saved answers removed)
        var notes = (r.providers || []).filter(function (p) { return p.note; })
          .map(function (p) {
            var spec = (S.providers || []).find(function (x) { return x.name === p.provider; });
            return (spec ? spec.label : p.provider) + ': ' + p.note;
          });
        if (notes.length) setStatus(notes.join(' · '));
      }
    });
    document.addEventListener('credentials:changed', invalidateCollections);
    if (window.VrsUx) window.VrsUx.onLocale(function () {                    // AppUII18n change: every label follows live, no reload
      retarget();                                                           // head, chat, strip
      relabelChrome();
    });
    var bus = window.AppUIEventBus ? new AppUIEventBus(['vrs', 'credentials']) : null;
    if (bus) {
      bus.on('vrs', 'collections_changed', invalidateCollections);
      bus.on('credentials', 'changed', invalidateCollections);
    }
    window.addEventListener('pagehide', function () {
      clearTimeout(refreshTimer);
      document.removeEventListener('credentials:changed', invalidateCollections);
      if (bus) bus.close();
    }, {once: true});
    _app = AppUI.createApp({
      id: "ai-vrs", title: "Retrieval Services", menubar: { theme: true },
      leftSidebar: { width: 320, tabs: [{ id: "collections", label: "Collections", active: true, render: renderTree },
        {id: 'history', label: 'History', render: renderHistory}] },
      content: { render: function (el) {
        el.style.cssText = "display:flex;flex-direction:column;height:100%;min-height:0";
        _head = document.createElement("div"); _body = document.createElement("div");
        _body.style.cssText = "flex:1;min-height:0;overflow:auto";
        el.append(_head, VrsAsk.stopButton(), _body); retarget();
        if (window.VrsTargetsBar) el.prepend(window.VrsTargetsBar.create(window.VrsPage));
      } },
      statusbar: {}
    });
    loadProviders().then(function () { restoreFromUrl(); applyHistory(); });   // a deep link works on any sidebar tab
  });
})();
