/* VRS upkeep hooks (VRS_TODO #52-#54, #60-#63, #66-#70, #38, #39) - a self-contained, minimal page hook.
 *
 * - A small "Upkeep" button (bottom-left) opens a menu of the extension ops; read-only ops run at once, confirm-gated
 *   ops first show their dry-run preview and write only after the user agrees.
 * - window.VrsExt for the reply renderer / other pages:
 *     VrsExt.glossary(el)                       wrap 3GPP abbreviations in <abbr title="expansion"> (collections of TS 21.905 + named specs)
 *     VrsExt.diagram(host, answer, citations)   sequence diagram of a message flow (mermaid from /dependencies, never a CDN)
 *     VrsExt.saveCard({question, answer, citations, uris})   keep the answer as a Q&A card in the active workspace (asks first)
 * No framework or page internals are touched; everything goes through the ai/vrs ops.
 */
(function () {
  'use strict';
  if (window.VrsExt) return;
  var APP = 'ai/vrs';
  function op(name, body) {
    return fetch('/v1/apps/' + APP + '/' + name, { method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) })
      .then(function (r) { return r.json().catch(function () { return { ok: false, _error: 'HTTP ' + r.status }; }); });
  }
  function el(tag, css, text) { var e = document.createElement(tag); if (css) e.style.cssText = css; if (text != null) e.textContent = text; return e; }

  // ---- results dialog ------------------------------------------------------
  function show(title, data, onConfirm) {
    var dlg = el('dialog', 'width:min(900px,92vw);max-height:80vh;padding:12px;border:1px solid #888;border-radius:6px');
    dlg.appendChild(el('h3', 'margin:0 0 8px', title));
    var body = data && typeof data.markdown === 'string' ? data.markdown : JSON.stringify(data, null, 2);
    dlg.appendChild(el('pre', 'white-space:pre-wrap;overflow:auto;max-height:55vh;font-size:12px', body));
    var bar = el('div', 'display:flex;gap:8px;justify-content:flex-end;margin-top:8px');
    if (onConfirm) { var ok = el('button', '', 'Apply'); ok.onclick = function () { dlg.close(); onConfirm(); }; bar.appendChild(ok); }
    var close = el('button', '', 'Close'); close.onclick = function () { dlg.close(); };
    bar.appendChild(close); dlg.appendChild(bar);
    dlg.addEventListener('close', function () { dlg.remove(); });
    document.body.appendChild(dlg); dlg.showModal();
  }
  // run an op; a dry-run preview is shown first and the same call repeated with confirm=true only when the user applies it
  function run(name, args, title) {
    return op(name, args).then(function (r) {
      if (r && r.dry_run) show(title + ' - preview', r, function () { op(name, Object.assign({}, args, { confirm: true })).then(function (x) { show(title + ' - result', x); }); });
      else show(title, r);
      return r;
    });
  }

  var ITEMS = [
    ['Collection health (3GPP)', function () { return run('collections_health', {}, 'Collection health'); }],
    ['Re-link missing sources…', function () { return run('collections_relink', {}, 'Re-link'); }],
    ['Reconcile local / Drive / notebooks', function () { return run('collections_reconcile', {}, 'Reconcile'); }],
    ['Shard plan (by topic)', function () { return run('collections_shard_plan', { by: 'topic' }, 'Shard plan'); }],
    ['Keep notebooks current…', function () { return run('collections_refresh', {}, 'Keep notebooks current'); }],
    ['FAQ cards of this workspace', function () { return run('cards_list', {}, 'FAQ'); }],
    ['Watched questions', function () { return run('watch_list', {}, 'Watched questions'); }],
    ['Study paths', function () { return run('study_get', {}, 'Study paths'); }]
  ];
  function mountMenu() {
    var btn = el('button', 'position:fixed;left:8px;bottom:32px;z-index:50;opacity:.85', '\u{1F6E0} Upkeep');
    btn.title = 'Collection health, FAQ, watched questions ...';
    var menu = el('div', 'position:fixed;left:8px;bottom:60px;z-index:51;display:none;background:#fff;color:#000;border:1px solid #888;border-radius:6px;padding:4px;min-width:250px');
    ITEMS.forEach(function (it) {
      var b = el('button', 'display:block;width:100%;text-align:left;border:0;background:none;padding:4px 8px;cursor:pointer', it[0]);
      b.onclick = function () { menu.style.display = 'none'; it[1](); };
      menu.appendChild(b);
    });
    btn.onclick = function () { menu.style.display = menu.style.display === 'none' ? 'block' : 'none'; };
    document.body.appendChild(btn); document.body.appendChild(menu);
  }

  // ---- glossary hover tips -------------------------------------------------
  function glossary(root, specs) {
    var text = root.textContent || '';
    return op('glossary_lookup', { text: text, specs: specs || [] }).then(function (r) {
      var tips = (r && r.tips) || {}, names = Object.keys(tips);
      if (!names.length) return r;
      var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null), nodes = [], n;
      while ((n = walker.nextNode())) { if (!n.parentNode.closest('abbr,code,pre,a')) nodes.push(n); }
      var re = new RegExp('(^|[^A-Za-z0-9])(' + names.map(function (t) { return t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('|') + ')(?![A-Za-z0-9])', 'g');
      nodes.forEach(function (node) {
        var s = node.nodeValue; if (!re.test(s)) return; re.lastIndex = 0;
        var frag = document.createDocumentFragment(), last = 0, m;
        while ((m = re.exec(s))) {
          var start = m.index + m[1].length;
          frag.appendChild(document.createTextNode(s.slice(last, start)));
          var a = document.createElement('abbr'); a.textContent = m[2];
          a.title = tips[m[2]].expansion + ' (' + tips[m[2]].source + ')'; a.style.textDecoration = 'underline dotted'; frag.appendChild(a);
          last = start + m[2].length;
        }
        frag.appendChild(document.createTextNode(s.slice(last))); node.parentNode.replaceChild(frag, node);
      });
      return r;
    });
  }

  // ---- sequence diagram ------------------------------------------------------
  var _mermaid = null;
  function loadMermaid(src) {
    if (window.mermaid) return Promise.resolve(window.mermaid);
    return _mermaid || (_mermaid = new Promise(function (ok, bad) {
      var s = document.createElement('script'); s.src = src;
      s.onload = function () { window.mermaid.initialize({ startOnLoad: false, securityLevel: 'strict' }); ok(window.mermaid); };
      s.onerror = function () { bad(new Error('mermaid failed to load from ' + src)); }; document.head.appendChild(s);
    }));
  }
  function diagram(host, answer, citations) {
    return op('diagram_build', { answer: answer, citations: citations || [] }).then(function (r) {
      if (!r || !r.mermaid) { host.textContent = (r && r.note) || 'No message flow recognised in this answer.'; return r; }
      return loadMermaid(r.library).then(function (m) {
        return m.render('vrs-seq-' + Date.now(), r.mermaid).then(function (out) { host.innerHTML = out.svg; return r; });
      }).then(null, function (e) {                      // never a blank box: say why and keep the diagram source readable
        host.textContent = 'Diagram could not be drawn: ' + (e && e.message || e);
        host.appendChild(el('pre', 'white-space:pre-wrap;font-size:11px;overflow:auto', r.mermaid)); return r;
      });
    });
  }
  // the diagram in a dialog (the reply footer's "Diagram" link; works wherever the reply row is drawn)
  function diagramDialog(answer, citations) {
    var dlg = el('dialog', 'width:min(960px,94vw);max-height:86vh;padding:12px;border:1px solid #888;border-radius:6px;background:#fff;color:#000');
    dlg.setAttribute('data-role', 'vrs-diagram');
    dlg.appendChild(el('h3', 'margin:0 0 8px', 'Message flow'));
    var host = el('div', 'overflow:auto;max-height:70vh', 'Building the diagram\u2026'); host.setAttribute('data-role', 'vrs-diagram-host');
    dlg.appendChild(host);
    var close = el('button', 'margin-top:8px', 'Close'); close.onclick = function () { dlg.close(); };
    dlg.appendChild(close); dlg.addEventListener('close', function () { dlg.remove(); });
    document.body.appendChild(dlg); dlg.showModal();
    return diagram(host, answer, citations);
  }

  // ---- glossary hover tips on every finished reply (off: localStorage vrs.glossary = 0) -----------------------------------
  var glossCache = {};
  function glossOn() { try { return localStorage.getItem('vrs.glossary') !== '0'; } catch (e) { return true; } }
  function specsIn(text) {
    var seen = [], re = /\b(\d{2}\.\d{3})\b/g, m;
    while ((m = re.exec(text)) && seen.length < 4) if (seen.indexOf(m[1]) < 0) seen.push(m[1]);
    return seen;
  }
  function glossRow(row) {
    if (row.getAttribute('data-vrs-gloss')) return;
    var body = row.children[1];                          // [label, text, footer?, details...]
    if (!body) return;
    var text = body.textContent || '';
    if (text.length < 40 || /^\s*(\d+\/\d+ answered|Asking )/.test(text)) return;         // a progress row, not a reply
    row.setAttribute('data-vrs-gloss', '1');
    var key = text.length + ':' + text.slice(0, 80), cached = glossCache[key];
    glossary(body, specsIn(text)).then(function (r) { glossCache[key] = true; return r; }, function () {});
    void cached;
  }
  function watchReplies(scope) {
    var timer = null;
    new MutationObserver(function () {
      if (!glossOn()) return;
      clearTimeout(timer);
      timer = setTimeout(function () {                   // debounce: a reply is final once its row stops changing
        Array.prototype.forEach.call(document.querySelectorAll(scope + '.ui-chat-message-assistant:not([data-vrs-gloss])'), glossRow);
      }, 1200);
    }).observe(document.body, { childList: true, subtree: true });
  }

  // ---- Q&A card --------------------------------------------------------------
  function saveCard(card) {
    return op('cards_save', card).then(function (r) {
      if (r && r.dry_run) {
        if (window.confirm('Save this answer as a Q&A card in the active workspace?\n' + r.url)) return op('cards_save', Object.assign({}, card, { confirm: true }));
      }
      return r;
    });
  }

  window.VrsExt = { op: op, run: run, glossary: glossary, diagram: diagram, diagramDialog: diagramDialog, saveCard: saveCard };
  // On the VRS page: the Upkeep menu + tips on every reply. Loaded as a SIDEBAR asset on another page: only the
  // Retrieval sidebar's own replies get tips (never the host page's chat), and no Upkeep menu on someone else's page.
  function boot() {
    var onPage = /^\/apps\/ai\/vrs(\/|$)/.test(location.pathname);
    if (onPage) mountMenu();
    watchReplies(onPage ? '' : '.vrs-sb ');
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
