/**
 * AppUIRequestDialog -- form a STRUCTURED request with a retrieval provider's dialog (ai/vrs.dialog).
 *
 * AppUIRequestDialog.open({uri?, request?, title?, onDone(text, {uri, request, complete}), targets?, call?})
 * (targets: [{uri, label}] + call(op, args, signal) -> reply: a stub provider instead of ai/vrs - the gallery demo, tests)
 * A VRS provider with a dialog (FPT backlog, code flow, ...) asks for what is still missing (the program, the
 * function) and offers the real filter values with counts; the result is {"vrs": uri, "request": {...}}, which the
 * provider answers AS IS (ai/vrs.ask, or a chat message the chat server sends there) - no LLM turn. `uri` preselects a
 * collection (other dialog-capable collections stay selectable); `request` prefills it (edit a sent request: one change,
 * not a new walk); onDone gets the JSON text to send or put in a composer. A long choice list gets a filter box; a
 * quick second click drops the older step's reply (only the newest step paints).
 * AppUIRequestDialog.attach(chatViewContainer, {uri, onStatus?}) adds that button to an AppUIChatView composer; it opens
 * prefilled with the request in the composer, else the last one formed there. ★ Save keeps the formed request in the shared
 * chat prompt favourites (AppUIChatPromptStore, group "Requests"); the dialog lists a collection's saved ones to refill it.
 * A page prefills the dialog with what it has set for a collection: window.AppUIRequestContext[uri] = () => request (the FPT
 * page: its Global Filters panel). A provider answering `live: true` is asked again (quietly) as filters change - its
 * `showing_text` ("Showing 38 Items") follows the filters like its own page; `display: 'dropdown'` and a choice's `title`
 * shape a field like that page (an "All" select; the long name behind a short code). A step may also carry `alternatives`
 * [{field, label, hint, kind?: 'multi'}]: inputs that set ANOTHER request field and go on (FPT: find by requirement id /
 * words in all programs instead of choosing a program first).
 * Saving bytes and time on a live dialog (both optional for a provider; the dialog sends `request._dialog` only to a provider that
 * used them, and never keeps `_dialog` in the request):
 *  - a field with `version` ("<hash>"): the dialog keeps its choices and echoes `request._dialog.versions = {field: version}`;
 *    the provider may then answer that field WITHOUT `choices` (same version = unchanged) - the dialog reuses the kept ones;
 *  - a reply with `recount: true`: a quiet recount after a filter click asks `request._dialog.count_only = true`; the provider
 *    answers just {ok, count_only: true, showing, showing_text} and only the count line repaints (the lists stay open, focus
 *    stays). A field with `reask: true` (the FPT Programs: other filter values) asks the whole dialog again instead.
 * Keys: arrows move in an open list, Space / Enter pick, Esc closes an open list before the dialog, Ctrl+Enter applies.
 * AppUIRequestDialog.parse(text) -> {vrs, request, label?} | null for a chat message / composer text; the formed JSON
 * carries a readable `label` (AppUIChatView shows it as the message, the JSON folded; providers ignore it).
 */
const AppUIRequestDialog = (() => {
  async function vrsCall(op, args, signal) {
    const r = await fetch('/v1/apps/ai/vrs/' + op, {method: 'POST', headers: {'Content-Type': 'application/json'},
      credentials: 'same-origin', body: JSON.stringify(args || {}), signal});
    return r.json();
  }
  const parse = text => AppUITextUtils.structuredRequest(text);
  // a readable one-line summary of a request ("FPT backlog: 5G RAN SW - Service Differentiation · types Main Requirement"):
  // `names` maps field -> value -> the label the dialog showed for it (the program NAME for its id)
  function summarize(title, request, names) {
    const one = (k, v) => String(((names || {})[k] || {})[String(v)] || v).replace(/ \(\d+\)$/, '');
    const parts = Object.keys(request || {}).map(k => {
      const v = request[k];
      if (v === '' || v == null || (Array.isArray(v) && !v.length)) return '';
      if (k === 'question') return '"' + String(v).slice(0, 60) + '"';
      const shown = Array.isArray(v) ? v.map(x => one(k, x)).join(' / ') : (typeof v === 'boolean' ? (v ? 'yes' : 'no') : one(k, v));
      if (k === 'spec') return 'TS ' + shown;
      return (k === 'program' || k === 'function' || k === 'signal' || k === 'table' || k === 'query') ? shown : k.replace(/_/g, ' ') + ' ' + shown;
    }).filter(Boolean);
    return (title ? title + ': ' : '') + (parts.join(' \u00b7 ') || 'no fields yet');
  }
  function klass(n, c) { n.className = c; return n; }
  function el(tag, css, text) { const n = document.createElement(tag); if (css) n.style.cssText = css; if (text != null) n.textContent = text; return n; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c])); }
  // addresses compare by their canonical spelling (AppUIProviderUri): a page keyed by vrs://fpt/backlog finds vrs://fpt://backlog
  const PU = () => window.AppUIProviderUri;
  function sameUri(a, b) { return PU() ? PU().same(a, b) : a === b; }
  function providerOfUri(u) { return PU() ? PU().providerOf(u) : String(u || '').split('/')[2] || ''; }
  function pageCtx(uri) {
    const all = window.AppUIRequestContext || {};
    if (all[uri]) return all[uri];
    const k = Object.keys(all).find(x => sameUri(x, uri));
    return k ? all[k] : null;
  }
  // the collections whose provider can be asked a structured request through a dialog: the providers' collections are read
  // in PARALLEL, once per minute and tab (sessionStorage, so the next page of the tab does not ask again); one shared promise
  let _cache = null, _pending = null;
  const KEY = 'appui.requestDialog.targets';
  async function load() {
    let provs = [];
    try { provs = ((await vrsCall('providers', {})).providers || []).filter(p => p.dialog_op && p.capabilities && p.capabilities.structured); } catch (_e) { provs = []; }
    const lists = await Promise.all(provs.map(p => vrsCall('collections', {provider: p.name}).then(r => (r.collections || []).map(c =>
      ({uri: c.uri, provider: p.name, label: (p.label || p.name) + ' - ' + (c.title || c.id)})), () => [])));
    return [].concat.apply([], lists);
  }
  async function targets() {
    if (_cache && Date.now() - _cache.at < 60000) return _cache.list;
    try { const s = JSON.parse(sessionStorage.getItem(KEY) || 'null'); if (s && Date.now() - s.at < 60000 && Array.isArray(s.list)) { _cache = s; return s.list; } } catch (_e) { /* no storage */ }
    if (!_pending) _pending = load().then(list => {
      _cache = {at: Date.now(), list};
      if (list.length) { try { sessionStorage.setItem(KEY, JSON.stringify(_cache)); } catch (_e) { /* full */ } }
      return list;
    }).finally(() => { _pending = null; });
    return _pending;
  }
  // the shared chat prompt favourites (chatSurface bundle); loaded on its own where that bundle is not on the page
  let _store = null;
  function store() {
    if (window.AppUIChatPromptStore) return Promise.resolve(window.AppUIChatPromptStore);
    if (!_store) _store = (window.AppUIAssets && window.AppUIAssets.loadScript ? window.AppUIAssets.loadScript('/appui/src/content/chat-prompt-store.js')
        : new Promise((ok, no) => { const t = document.createElement('script'); t.src = '/appui/src/content/chat-prompt-store.js'; t.onload = ok; t.onerror = no; document.head.appendChild(t); }))
      .then(() => window.AppUIChatPromptStore || null, () => { _store = null; return null; });
    return _store;
  }
  function supports(uri) { return targets().then(list => list.some(t => sameUri(t.uri, uri))); }
  // ---- the dialog's look: one stylesheet for every page (theme variables, no per-page CSS) ----
  let _styled = false;
  function style() {
    if (_styled) return; _styled = true;
    const css = [
      '.rq{display:flex;flex-direction:column;gap:12px;font-size:12px;color:var(--text-primary);min-width:min(680px,86vw);max-width:100%;overflow-x:hidden}',
      '.rq *{box-sizing:border-box}',
      '.rq-head{display:flex;gap:8px;align-items:center}',
      '.rq-head > span{color:var(--text-muted);font-weight:600;text-transform:uppercase;font-size:10px;letter-spacing:.05em}',
      '.rq select,.rq-input{box-sizing:border-box;padding:6px 9px;border:1px solid var(--border);border-radius:6px;background:var(--bg-primary,var(--bg));color:var(--text-primary);font-size:12px;outline:none}',
      '.rq select:focus,.rq-input:focus{border-color:var(--accent)}',
      '.rq-head select{flex:1;min-width:0}',
      '.rq-pills{min-width:0}.rq button.tt-ctl.rq-pill{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.rq-list button.tt-ctl > span:first-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}',
      '.rq-saved{display:flex;flex-wrap:wrap;gap:4px;align-items:center}.rq-saved:empty{display:none}',
      '.rq-saved > span{color:var(--text-muted);font-size:11px;margin-right:2px}',
      '.rq-card{border:1px solid var(--border);border-radius:8px;padding:12px 14px;background:var(--bg-secondary,rgba(127,127,127,.04))}',
      '.rq-q{font-weight:600;font-size:13px;margin-bottom:8px}',
      '.rq-sub{color:var(--text-muted);font-size:11px}',
      '.rq-input{width:100%}',
      '.rq-list{display:flex;flex-direction:column;max-height:280px;overflow:auto;margin-top:8px;border:1px solid var(--border);border-radius:6px}',
      '.rq-list button.tt-ctl{display:flex;justify-content:space-between;gap:8px;text-align:left;padding:7px 10px;border:0;border-bottom:1px solid var(--border-subtle,rgba(127,127,127,.15));border-radius:0;background:transparent;color:var(--text-primary);cursor:pointer;font-size:12px}',
      '.rq-list button.tt-ctl:hover{background:var(--bg-hover,rgba(127,127,127,.1))}',
      '.rq-list button.tt-ctl[aria-pressed=true]{background:var(--accent);color:#fff}',
      '.rq-top{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
      '.rq-count{font-size:13px;font-weight:600}.rq-count small{font-weight:400;color:var(--text-muted);margin-left:6px}',
      '.rq-count.counting small::after{content:"counting\\2026";margin-left:6px}',
      '.rq-active{display:flex;flex-wrap:wrap;gap:4px;margin-top:8px}.rq-active:empty{display:none}',
      '.rq-tag{display:inline-flex;align-items:center;gap:4px;padding:2px 4px 2px 8px;border-radius:999px;background:var(--accent);color:#fff;font-size:11px;max-width:100%}',
      '.rq-tag b{font-weight:600;opacity:.85;flex:none}.rq-tag span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}',
      '.rq-tag button{border:0;background:transparent;color:inherit;cursor:pointer;font-size:12px;line-height:1;padding:0 3px;opacity:.8}',
      '.rq-tag{flex-wrap:wrap}.rq-ord{display:inline-flex;align-items:center;gap:1px;padding:0 2px;border-radius:999px;background:rgba(255,255,255,.18)}',
      '.rq-ord button{padding:0 2px}.rq-ord button:disabled{opacity:.3;cursor:default}',
      '.rq-clear{border:0;background:transparent;color:var(--accent);cursor:pointer;font-size:11px;padding:2px 4px}',
      '.rq-grid{display:grid;grid-template-columns:minmax(110px,150px) minmax(0,1fr);gap:10px 14px;align-items:start;margin-top:12px}',
      '.rq-grid > *{min-width:0}',
      '.rq-lab{padding-top:5px;color:var(--text-secondary,var(--text-muted));font-weight:500}',
      '.rq-group{grid-column:1/-1;margin-top:6px;padding-bottom:4px;border-bottom:1px solid var(--border);font-size:10px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--text-muted)}',
      '.rq-group:first-child{margin-top:0}',
      '.rq-pills{display:flex;flex-wrap:wrap;gap:5px}',
      '.rq button.tt-ctl.rq-pill{padding:3px 10px;border-radius:999px;border:1px solid var(--border);background:transparent;color:var(--text-primary);font-size:11px;cursor:pointer;line-height:1.6}',
      '.rq button.tt-ctl.rq-pill:hover{border-color:var(--accent)}',
      '.rq button.tt-ctl.rq-pill[aria-pressed=true]{background:var(--accent);border-color:var(--accent);color:#fff}',
      '.rq .rq-n{opacity:.6;margin-left:5px;font-size:10px}',
      '.rq-dd{display:flex;justify-content:space-between;align-items:center;width:100%;box-sizing:border-box;padding:5px 9px;border:1px solid var(--border);border-radius:6px;background:var(--bg-primary,var(--bg));color:var(--text-primary);cursor:pointer;font-size:12px;text-align:left}',
      '.rq-dd span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}.rq-dd span + span{flex:none;margin-left:6px}.rq-dd.on{border-color:var(--accent)}',
      '.rq-panel{border:1px solid var(--border);border-radius:6px;margin-top:4px;padding:6px;background:var(--bg-primary,var(--bg))}',
      '.rq-panel .ui-request-filter{margin-bottom:4px}',
      '.rq-opts{max-height:190px;overflow:auto;display:flex;flex-direction:column}.rq-opts > *{flex:none}',   // rows keep their height (overflow:hidden let the column squash them)
      '.rq button.tt-ctl.rq-opt{display:flex;gap:8px;align-items:center;text-align:left;padding:4px 6px;border:0;border-radius:4px;background:transparent;color:var(--text-primary);cursor:pointer;font-size:12px;min-width:0;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.rq button.tt-ctl.rq-opt:hover{background:var(--bg-hover,rgba(127,127,127,.1))}',
      '.rq button.tt-ctl.rq-opt:focus-visible,.rq button.tt-ctl.rq-pill:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}',
      '.rq button.tt-ctl.rq-opt::before{content:"\\2610";font-size:13px;color:var(--text-muted)}',
      '.rq button.tt-ctl.rq-opt[aria-pressed=true]::before{content:"\\2611";color:var(--accent)}',
      '.rq button.tt-ctl.rq-opt.rq-one::before{content:"\\25CB"}.rq button.tt-ctl.rq-opt.rq-one[aria-pressed=true]::before{content:"\\25C9"}',
      '.rq button.tt-ctl.rq-opt[aria-pressed=mixed]::before{content:"\\25A3";color:var(--accent)}',
      '.rq-tree{display:flex;flex-direction:column}',
      '.rq-tree .rq-node{display:flex;align-items:center;gap:2px}',
      '.rq-tree .rq-caret{width:18px;flex:none;border:0;background:transparent;color:var(--text-muted);cursor:pointer;font-size:12px;padding:0}',
      '.rq-tree .rq-caret:hover{color:var(--accent)}',
      '.rq-tree button.tt-ctl.rq-opt{flex:1;min-width:0}',
      '.rq-tree .rq-path{color:var(--text-muted);font-size:10px;margin-right:4px}',
      '.rq button.tt-ctl.rq-opt.rq-bare::before{content:none}',
      '.rq-tick{flex:none;width:20px;border:0;background:transparent;cursor:pointer;padding:0;color:var(--text-muted);font-size:13px}',
      '.rq-tick::before{content:"\\2610"}.rq-tick[aria-pressed=true]::before{content:"\\2611";color:var(--accent)}.rq-tick:hover{color:var(--accent)}',
      '.rq-more{color:var(--text-muted);font-size:11px;padding:2px 6px}',
      '.rq-foot{display:flex;flex-direction:column;gap:4px;border-top:1px solid var(--border);padding-top:8px}',
      '.rq-line{color:var(--text-primary);font-size:12px;overflow-wrap:anywhere}.rq-line::before{content:"\\1F9ED  "}',
      '.rq-json summary{cursor:pointer;color:var(--text-muted);font-size:11px}',
      '.rq-json pre{margin:4px 0 0;padding:8px;border:1px solid var(--border);border-radius:6px;background:var(--bg);white-space:pre-wrap;font:11px ui-monospace,Consolas,monospace;max-height:160px;overflow:auto}',
      '.rq-err{color:var(--danger,#e5534b)}',
    ];
    const t = document.createElement('style'); t.id = 'appui-request-dialog-style'; t.textContent = css.join('\n'); document.head.appendChild(t);
  }
  const PILLS = 10;                        // up to this many choices: pills; more: a dropdown with a filter box + checkboxes
  const SHOW = 60;                         // rows drawn at once in a long list (type to narrow)
  function open(opts) {
    opts = opts || {};
    const Dialog = window.AppUIDialog;
    if (!Dialog || !Dialog.show) throw new Error('AppUIRequestDialog: AppUIDialog unavailable (load the dialog bundle)');
    style();
    const body = el('div'); body.className = 'rq';
    const head = el('div'); head.className = 'rq-head';
    const target = el('select'); target.setAttribute('aria-label', 'Collection');
    head.append(el('span', '', 'Ask'), target);
    // ★ saved requests of this collection (the shared chat prompt favourites, AppUIChatPromptStore): one click refills the dialog
    const savedEl = el('div'); savedEl.className = 'rq-saved ui-request-saved';
    const stepEl = el('div'); stepEl.className = 'rq-card';
    const foot = el('div'); foot.className = 'rq-foot';
    const line = el('div'); line.className = 'rq-line';
    const fold = el('details'); fold.className = 'rq-json';
    const preview = el('pre'); preview.setAttribute('aria-label', 'Request');
    fold.append(el('summary', '', 'request JSON'), preview);
    foot.append(line, fold);
    body.append(head, savedEl, stepEl, foot);
    let req = {}, uri = '', done = false, seq = 0, inflight = null, last = null;
    const kept = {};                       // field -> {version, choices}: a provider omits unchanged (same version) choices
    let used = {versions: false, recount: false};      // what the current provider used (only then is request._dialog sent)
    let cntEl = null;                      // the count line ("Showing 38 Items"), repainted alone by a count-only recount
    const names = {};                      // field -> value -> the label the dialog showed (for the readable summary)
    const ui = {open: {}, filter: {}, expand: {}, lim: {}};     // per field: dropdown open, filter text, tree rows built (kept across repaints)
    const learn = (field, choices) => (choices || []).forEach(c => { (names[field] = names[field] || {})[String(c.value)] = String(c.title || (c.label != null ? c.label : c.value)); });
    const title = () => { const o = target.options[target.selectedIndex]; return o ? o.textContent.replace(/ - .*$/, '') : ''; };
    // the chat shows `label` instead of the JSON (folded); providers ignore it
    const json = () => JSON.stringify({vrs: uri, request: req, label: summarize(title(), req, names)}, null, 1);
    function paintPreview() { preview.textContent = uri ? json() : ''; line.textContent = uri ? summarize(title(), req, names) : ''; }
    const shownOf = (f, v) => String((names[f] || {})[String(v)] || v);
    const values = f => (Array.isArray(req[f]) ? req[f] : (req[f] == null || req[f] === '' ? [] : [req[f]]));
    function setMulti(f, v, on) {
      const cur = values(f).slice(), i = cur.findIndex(x => String(x) === String(v));
      if (on && i < 0) cur.push(v); else if (!on && i >= 0) cur.splice(i, 1);
      if (cur.length) req[f] = cur; else delete req[f];
    }
    function pill(f, c, multi) {
      const b = el('button', ''); b.type = 'button'; b.className = 'tt-ctl rq-pill'; b.setAttribute('data-k', 'pill:' + f + ':' + c.value);
      if (c.title) b.title = c.title;                    // the long name behind a short code (MR = Main Requirement)
      b.append(document.createTextNode(String(c.label != null ? c.label : c.value)));
      if (c.count != null) b.append(klass(el('span', '', String(c.count)), 'rq-n'));
      const on = values(f).some(v => String(v) === String(c.value));
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      b.addEventListener('click', () => {
        if (multi) { setMulti(f, c.value, !on); changed(f); }
        else { if (on) delete req[f]; else req[f] = c.value; step(); }      // a single choice may change what comes next
      });
      return b;
    }
    // a TREE of choices ({value, label, parent?}: the FPT site's Programs tree) - the shared AppUITreeSelect; pick(value) on a
    // name, tick(value) on a row's own box (then every row has one)
    function treeView(f, all, single, pick, filterText, tick) {
      const st = {expand: ui.expand[f] = ui.expand[f] || {}, lim: ui.lim[f] || 0, filter: ui.filter[f] != null ? ui.filter[f] : null};
      // a group row ({group: true}) chooses / clears all its values at once
      const onGroup = single ? null : (vals, on) => { vals.forEach(v => setMulti(f, v, on)); ui.open[f] = true; changed(f); };
      const t = window.AppUITreeSelect.create({choices: all, selected: () => values(f), single, onPick: pick, onTick: tick || null, onGroup,
        key: f, filter: filterText || '', state: new Proxy(st, {set(o, k, v) { o[k] = v; if (k === 'filter') ui.filter[f] = v; if (k === 'lim') ui.lim[f] = v; return true; }})});
      return t.el;
    }
    // a long multi-choice field: a dropdown button ("All" / the chosen values) over a filter box + checkbox rows
    // (single: one value - a pick closes the list and asks the provider again, like a pill of a 'one' field)
    function dropdown(f, all, single, tree) {
      const wrap = el('div');
      const chosen = values(f);
      const btn = el('button'); btn.type = 'button'; btn.className = 'rq-dd' + (chosen.length ? ' on' : ''); btn.setAttribute('data-k', 'dd:' + f);
      btn.setAttribute('aria-expanded', ui.open[f] ? 'true' : 'false');
      if (chosen.length) btn.title = chosen.map(v => shownOf(f, v)).join('\n');           // every chosen one (the button cuts a long list)
      btn.append(el('span', '', chosen.length ? (chosen.length > 2 ? chosen.length + ' chosen: ' : '') + chosen.map(v => shownOf(f, v)).join(', ') : (single ? 'choose one of ' : 'All (') + all.length + (single ? '' : ')')), el('span', '', ui.open[f] ? '\u25b4' : '\u25be'));
      const panel = el('div'); panel.className = 'rq-panel'; panel.hidden = !ui.open[f];
      if (tree) {
        panel.append(treeView(f, all, single, v => {
          if (single) { req[f] = v; ui.open[f] = false; ui.filter[f] = ''; step(); }
          else { setMulti(f, v, !values(f).some(x => String(x) === String(v))); ui.open[f] = true; changed(f); }
        }));
        btn.addEventListener('click', () => { ui.open[f] = !ui.open[f]; render(); });
        wrap.append(btn, panel);
        return wrap;
      }
      const q = el('input'); q.className = 'rq-input ui-request-filter'; q.placeholder = 'filter ' + all.length + ' choices\u2026';
      q.setAttribute('aria-label', 'Filter the choices'); q.value = ui.filter[f] || '';
      const list = el('div'); list.className = 'rq-opts'; list.setAttribute('data-list', f);
      const more = el('div'); more.className = 'rq-more';
      const paint = () => {
        const w = q.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
        const hit = all.filter(c => { const t = (String(c.label != null ? c.label : c.value) + ' ' + c.value).toLowerCase(); return w.every(x => t.indexOf(x) >= 0); });
        list.replaceChildren(...hit.slice(0, SHOW).map(c => {
          const b = el('button'); b.type = 'button'; b.className = 'tt-ctl rq-opt' + (single ? ' rq-one' : ''); b.setAttribute('data-k', 'opt:' + f + ':' + c.value);
          if (c.title) b.title = c.title;
          b.append(document.createTextNode(String(c.label != null ? c.label : c.value)));
          if (c.count != null) b.append(klass(el('span', '', String(c.count)), 'rq-n'));
          const on = values(f).some(v => String(v) === String(c.value));
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
          b.addEventListener('click', () => {
            if (single) { if (on) delete req[f]; else req[f] = c.value; ui.open[f] = false; step(); return; }
            setMulti(f, c.value, !on); ui.open[f] = true; changed(f);
          });
          return b;
        }));
        more.textContent = hit.length > SHOW ? (hit.length - SHOW) + ' more - type to narrow' : (hit.length ? '' : 'no choice matches');
      };
      q.addEventListener('input', () => { ui.filter[f] = q.value; paint(); });
      q.addEventListener('keydown', e => { if (e.key === 'ArrowDown') { const b = list.querySelector('.rq-opt'); if (b) { e.preventDefault(); b.focus(); } } });
      btn.addEventListener('click', () => { ui.open[f] = !ui.open[f]; render(); });
      panel.append(q, list, more); paint();
      wrap.append(btn, panel);
      return wrap;
    }
    function control(f) {
      const ch = f.choices || [];
      if (ch.length) {
        if (ch.length > PILLS || f.display === 'dropdown' || f.display === 'tree') return dropdown(f.field, ch, f.kind !== 'multi', f.display === 'tree');
        const box = el('div'); box.className = 'rq-pills';
        ch.forEach(c => box.append(pill(f.field, c, f.kind === 'multi')));
        return box;
      }
      const i = el('input'); i.className = 'rq-input'; i.setAttribute('data-k', 'in:' + f.field);
      i.type = f.kind === 'date' ? 'date' : f.kind === 'number' ? 'number' : 'text';
      i.placeholder = f.hint || f.label || f.field; i.setAttribute('aria-label', f.label || f.field);
      i.value = Array.isArray(req[f.field]) ? req[f.field].join(', ') : (req[f.field] != null ? shownOf(f.field, req[f.field]) : '');
      const shownVal = i.value;
      i.addEventListener('change', () => {
        if (i.value === shownVal) return;                  // unchanged (it shows the name of the stored id)
        const v = i.value.trim();
        if (!v) delete req[f.field];
        else req[f.field] = f.kind === 'multi' ? v.split(/[,;]+/).map(x => x.trim()).filter(Boolean) : f.kind === 'number' ? Number(v) : v;
        if (f.required) step(); else changed(f.field);              // the primary field (the function, the query) changed: ask again
      });
      return i;
    }
    // the active (optional) fields as removable tags - what narrows the request, visible at a glance
    function activeTags(fields) {
      const box = el('div'); box.className = 'rq-active';
      const keys = fields.filter(f => !f.required).map(f => f.field).filter(k => values(k).length);   // the primary field has its own box
      keys.forEach(k => {
        const f = fields.filter(x => x.field === k)[0];
        const t = el('span'); t.className = 'rq-tag';
        if (f.orderable && values(k).length > 1) {          // the order is the answer's column order: move one with ‹ ›
          t.append(el('b', '', (f.label || k) + ':'));
          values(k).forEach((v, i, all) => {
            const o = el('span'); o.className = 'rq-ord';
            const mv = (d, sym, lab) => {
              const b = el('button', '', sym); b.type = 'button'; b.setAttribute('aria-label', lab + ' ' + shownOf(k, v)); b.setAttribute('data-k', 'ord:' + k + ':' + v + ':' + d);
              b.disabled = (d < 0 && i === 0) || (d > 0 && i === all.length - 1);
              b.addEventListener('click', () => { const cur = values(k).slice(); cur.splice(i, 1); cur.splice(i + d, 0, v); req[k] = cur; render(); });
              return b;
            };
            o.append(mv(-1, '\u2039', 'Move left'), el('span', '', shownOf(k, v)), mv(1, '\u203a', 'Move right'));
            t.append(o);
          });
        } else t.append(el('b', '', (f.label || k) + ':'), el('span', '', values(k).map(v => shownOf(k, v)).join(', ')));
        const x = el('button', '', '\u00d7'); x.type = 'button'; x.setAttribute('aria-label', 'Remove ' + (f.label || k));
        x.addEventListener('click', () => { delete req[k]; if (f.required) step(); else changed(k); });
        t.append(x); box.append(t);
      });
      const optional = keys;
      if (optional.length > 1) {
        const c = el('button', '', 'clear all'); c.type = 'button'; c.className = 'rq-clear';
        c.addEventListener('click', () => { optional.forEach(k => delete req[k]); changed(optional); });
        box.append(c);
      }
      return box;
    }
    function render() {
      const r = last;
      // what the repaint must keep: the focused control (by its data-k) and each open list's scroll position
      const act = document.activeElement && body.contains(document.activeElement) ? document.activeElement.getAttribute('data-k') : null;
      const tops = {};
      stepEl.querySelectorAll('[data-list]').forEach(n => { if (n.scrollTop) tops[n.getAttribute('data-list')] = n.scrollTop; });
      render0(r);
      Object.keys(tops).forEach(k => { const n = stepEl.querySelector('[data-list="' + cssq(k) + '"]'); if (n) { n._scrolled = true; n.scrollTop = tops[k]; } });
      if (act) { const n = body.querySelector('[data-k="' + cssq(act) + '"]'); if (n) try { n.focus({preventScroll: true}); } catch (_e) { n.focus(); } }
    }
    const cssq = s => (window.CSS && CSS.escape ? CSS.escape(s) : String(s).replace(/["\\]/g, '\\$&'));
    function render0(r) {
      stepEl.replaceChildren();
      cntEl = null;
      if (!r) return;
      if (!r.ok) { stepEl.append(klass(el('div', '', (r._error || r.error) || 'failed'), 'rq-err')); paintPreview(); return; }
      // a step may offer ALTERNATIVES to the choice it asks for ({field, label, hint, kind?: 'multi'}): an input that sets another request
      // field and goes on (FPT: "find by requirement id / keyword in all programs" instead of choosing a program first)
      const alternatives = () => {
        const box = el('div', 'margin-top:10px;display:flex;flex-direction:column;gap:6px');
        (r.alternatives || []).forEach(a => {
          box.append(klass(el('div', '', a.label || a.field), 'rq-sub'));
          const i = el('input'); i.className = 'rq-input'; i.placeholder = a.hint || ''; i.setAttribute('aria-label', a.label || a.field);
          i.addEventListener('keydown', e => {
            if (e.key !== 'Enter') return;
            const v = i.value.trim(); if (!v) return;
            req[a.field] = a.kind === 'multi' ? v.split(/[,;]+/).map(x => x.trim()).filter(Boolean) : v;
            step();
          });
          box.append(i);
        });
        return box;
      };
      if (r.need) {
        stepEl.append(klass(el('div', '', r.question || ('Choose ' + r.need)), 'rq-q'));
        if (r.display === 'tree' && (r.choices || []).length) {      // pick from the whole tree (the FPT site's Programs field)
          const fld = r.field || r.need, multi = r.kind === 'multi';
          const panel = el('div'); panel.className = 'rq-panel';
          // one click on a name picks it; a 'multi' step also has a box per row to tick several, then the button below goes on
          panel.append(treeView(fld, r.choices, !multi, v => { req[fld] = v; ui.filter[fld] = ''; step(); }, r.filter,
            multi ? v => { setMulti(fld, v, !values(fld).some(x => String(x) === String(v))); render(); } : null));
          stepEl.append(panel);
          if (multi && values(fld).length) {
            const n = values(fld).length;
            const go = el('button', 'margin-top:8px', 'Continue with the ' + n + ' ticked');
            go.type = 'button'; go.className = 'tt-ctl rq-pill'; go.setAttribute('data-k', 'go:' + fld);
            go.addEventListener('click', () => { ui.filter[fld] = ''; step(); });
            stepEl.append(go);
          }
          if ((r.alternatives || []).length) stepEl.append(alternatives());
          paintPreview();
          return;
        }
        const free = el('input'); free.className = 'rq-input';
        free.placeholder = r.need === 'function' ? 'name it, or words to find candidates' : 'type a name or words, Enter to search';
        free.setAttribute('aria-label', r.question || r.need);
        free.addEventListener('keydown', e => {
          if (e.key !== 'Enter') return;
          const v = free.value.trim(); if (!v) return;
          if (r.need === 'function' && /^[A-Za-z_][A-Za-z0-9_]{3,}$/.test(v)) req.function = v; else if (r.need === 'function') req.query = v; else req[r.field || r.need] = v;
          step();
        });
        stepEl.append(free);
        if ((r.alternatives || []).length) stepEl.append(alternatives());
        const ch = r.choices || [];
        if (ch.length) {
          const list = el('div'); list.className = 'rq-list';
          ch.slice(0, SHOW).forEach(c => {
            const b = el('button'); b.type = 'button'; b.className = 'tt-ctl';
            b.append(el('span', '', String(c.label != null ? c.label : c.value)));
            if (c.count != null) b.append(klass(el('span', '', String(c.count)), 'rq-n'));
            b.addEventListener('click', () => { req[r.field || r.need] = c.value; step(); });
            list.append(b);
          });
          stepEl.append(list);
          if (r.total_matches > ch.length) stepEl.append(klass(el('div', 'margin-top:6px', ch.length + ' of ' + r.total_matches + ' shown - type words above to narrow'), 'rq-sub'));
        }
      } else {
        const top = el('div'); top.className = 'rq-top';
        const cnt = el('div'); cnt.className = 'rq-count'; cntEl = cnt;
        paintCount();
        top.append(cnt);
        stepEl.append(top);
        if (r.showing != null && r.detail) stepEl.append(klass(el('div', 'margin-top:2px', r.detail), 'rq-sub'));
        const fields = r.optional_fields || [];
        stepEl.append(activeTags(fields));
        const grid = el('div'); grid.className = 'rq-grid';
        // a provider may group its fields ("Filters" / "Columns" ...): a heading row per group, in the order given
        let group = null;
        fields.forEach(f => {
          if (f.group && f.group !== group) { group = f.group; grid.append(klass(el('div', '', group), 'rq-group')); }
          grid.append(klass(el('div', '', f.label || f.field), 'rq-lab'));
          const c = control(f);
          if (f.note || (f.suggested || []).length) {         // a note under the control; quick picks of a long choice list
            const box = el('div', 'display:flex;flex-direction:column;gap:6px;min-width:0'); box.append(c);
            const quick = (f.suggested || []).map(v => (f.choices || []).filter(x => String(x.value) === String(v))[0]).filter(Boolean);
            if (quick.length) {
              const row = el('div'); row.className = 'rq-pills';
              row.append(klass(el('span', 'align-self:center', 'often:'), 'rq-sub'));
              quick.forEach(x => row.append(pill(f.field, x, f.kind === 'multi')));
              box.append(row);
            }
            if (f.note) box.append(klass(el('div', '', f.note), 'rq-sub'));
            grid.append(box);
          } else grid.append(c);
        });
        if (fields.length) stepEl.append(grid);
      }
      paintPreview();
    }
    // the count line alone ("Showing 38 Items"; "counting..." while a recount is asked, the old number kept until the new one)
    let counting = false;
    function paintCount() {
      const r = last;
      if (!cntEl || !r) return;
      cntEl.replaceChildren(document.createTextNode(r.showing_text || (r.showing != null ? r.showing + ' items' : 'Ready to send')),
        el('small', '', r.showing_text ? '' : r.showing != null ? 'before the optional filters' : (r.detail || '')));
      cntEl.classList.toggle('counting', counting);
      cntEl.setAttribute('aria-busy', counting ? 'true' : 'false');
    }
    let recount = null;
    // a field changed (`what`: its name, or a list of them): repaint here, then - for a live provider - ask it again quietly:
    // count only when it can (`recount`), the whole dialog when a changed field is `reask` (its change alters other fields)
    function changed(what) {
      render();
      if (!(last && last.live)) return;
      const keys = Array.isArray(what) ? what : what != null ? [what] : [];
      const reask = !last.recount || !keys.length || (last.optional_fields || []).some(x => x.reask && keys.indexOf(x.field) >= 0);
      counting = true; paintCount();
      clearTimeout(recount);
      recount = setTimeout(() => step(true, !reask), 350);       // debounced
    }
    // what is sent: the request plus `_dialog` (kept choice versions, count only) for a provider that uses them
    function sendReq(countOnly) {
      const versions = {};
      Object.keys(kept).forEach(k => { versions[k] = kept[k].version; });
      const d = {};
      if (used.versions && Object.keys(versions).length) d.versions = versions;
      if (countOnly) d.count_only = true;
      return Object.keys(d).length ? Object.assign({}, req, {_dialog: d}) : req;
    }
    function keepChoices(f) {               // remember a versioned field's choices; refill one the provider left out (unchanged)
      if (!f || !f.field || f.version == null) return;
      used.versions = true;
      if (Array.isArray(f.choices)) kept[f.field] = {version: f.version, choices: f.choices};
      else if (kept[f.field] && kept[f.field].version === f.version) f.choices = kept[f.field].choices;
    }
    async function step(quiet, countOnly) {
      const my = ++seq;                     // only the newest step paints: a quick second click aborts the older one
      if (inflight) inflight.abort();
      const ctl = window.AbortController ? new AbortController() : null;
      inflight = ctl;
      if (!quiet) stepEl.replaceChildren(klass(el('div', '', 'asking the provider\u2026'), 'rq-sub'));
      let r;
      try { r = await (opts.call || vrsCall)('dialog', {uri, request: sendReq(countOnly)}, ctl && ctl.signal); } catch (e) { r = {ok: false, _error: String(e)}; }
      if (my !== seq) return;
      inflight = null;
      counting = false;
      if (r && r.ok && r.count_only && last && last.ok && !last.need) {     // a recount: the new number, nothing else repaints
        last.showing = r.showing; if (r.showing_text != null) last.showing_text = r.showing_text;
        paintCount(); paintPreview();
        return;
      }
      if (r && r.ok) {
        if (r.request && r.request._dialog) { r.request = Object.assign({}, r.request); delete r.request._dialog; }
        if (r.recount) used.recount = true;
        req = r.request || req; done = !!r.complete || (r.need == null && r.dialog === false);
        keepChoices(Object.assign(r, {field: r.field || r.need}));
        (r.optional_fields || []).forEach(keepChoices);
        learn(r.field || r.need, r.choices);
        (r.optional_fields || []).forEach(f => learn(f.field, f.choices));
        if (r.program && r.program.id != null && r.program.name) learn('program', [{value: r.program.id, label: r.program.name}]);
      }
      last = r || {ok: false, _error: 'no reply'};
      render();
    }
    // keys inside an open list: arrows move between its rows (Space / Enter pick - they are buttons), Home / End
    body.addEventListener('keydown', e => {
      const t = e.target;
      if (!t || !t.classList || !t.classList.contains('rq-opt')) return;
      if (['ArrowDown', 'ArrowUp', 'Home', 'End'].indexOf(e.key) < 0) return;
      const list = t.closest('.rq-opts'); if (!list) return;
      const all = Array.from(list.querySelectorAll('.rq-opt'));
      const i = all.indexOf(t);
      const j = e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : i + (e.key === 'ArrowDown' ? 1 : -1);
      e.preventDefault();
      if (j < 0) { const q = list.parentNode && list.parentNode.querySelector('.ui-request-filter'); if (q) q.focus(); return; }
      if (all[j]) all[j].focus();
    });
    // Esc: an open list closes first (focus back on its button); the dialog closes on the next Esc
    function onEscape() {
      const openOnes = Object.keys(ui.open).filter(k => ui.open[k]);
      if (!openOnes.length) return false;
      openOnes.forEach(k => { ui.open[k] = false; });
      render();
      const b = body.querySelector('[data-k="dd:' + cssq(openOnes[0]) + '"]'); if (b) b.focus();
      return true;
    }
    function paintSaved() {
      savedEl.replaceChildren();
      store().then(S => {
        const mine = S ? S.list().map(p => ({p, r: parse(p.prompt)})).filter(x => x.r && x.r.vrs === uri) : [];
        if (!mine.length) return;
        savedEl.append(el('span', '', '\u2605 Saved'));
        mine.slice(0, 12).forEach(x => {
          const b = el('button', '', x.p.name || x.r.label || 'request'); b.type = 'button'; b.className = 'tt-ctl rq-pill';
          b.title = x.r.label || JSON.stringify(x.r.request);
          b.addEventListener('click', () => { req = JSON.parse(JSON.stringify(x.r.request)); done = false; step(); });
          savedEl.append(b);
        });
      });
    }
    function saveCurrent() {
      if (!uri || !Object.keys(req).length) return;
      store().then(S => {
        if (!S) { savedEl.prepend(el('span', '', 'favourites unavailable ')); return; }
        S.add(summarize(title(), req, names), json(), {group: 'Requests', tags: ['request', providerOfUri(uri)].filter(Boolean)});
        paintSaved();
      });
    }
    (async () => {
      const colls = Array.isArray(opts.targets) ? opts.targets : await targets();     // opts.targets + opts.call: a stub provider (demo, tests)
      if (!colls.length) { stepEl.replaceChildren(el('div', '', 'No retrieval provider offers a dialog.')); return; }
      target.innerHTML = colls.map(c => '<option value="' + esc(c.uri) + '">' + esc(c.label) + '</option>').join('');
      if (opts.uri && colls.some(c => sameUri(c.uri, opts.uri))) target.value = colls.find(c => sameUri(c.uri, opts.uri)).uri;
      else { const mine = colls.filter(c => pageCtx(c.uri))[0]; if (mine) target.value = mine.uri; }   // the page's own collection (the FPT page: FPT)
      let first = opts.request && typeof opts.request === 'object' ? JSON.parse(JSON.stringify(opts.request)) : null;
      const pageReq = uri => {                            // what THIS page has set for that collection (its filter panel)
        const fn = pageCtx(uri);
        try { const v = typeof fn === 'function' ? fn() : null; return v && typeof v === 'object' && Object.keys(v).length ? JSON.parse(JSON.stringify(v)) : null; } catch (_e) { return null; }
      };
      const pick = () => { uri = target.value; req = (first && sameUri(uri, opts.uri)) ? first : (pageReq(uri) || {}); first = null; done = false; ui.open = {}; ui.filter = {}; ui.lim = {};
        Object.keys(kept).forEach(k => delete kept[k]); used = {versions: false, recount: false}; step(); paintSaved(); };
      target.addEventListener('change', pick);
      pick();
    })();
    const overlay = Dialog.show({title: opts.title || '\u{1F9ED} Form a request', body, width: 'min(780px, 94vw)', onEscape, buttons: [{text: 'Cancel'}, {text: '\u2605 Save', action: () => { saveCurrent(); return false; }}, {text: opts.doneLabel || 'Put in the chat', primary: true, action: finish}]});
    function finish() {
      if (!uri) return;
      if (typeof opts.onDone === 'function') opts.onDone(json(), {uri, request: req, complete: done});
    }
    // Ctrl+Enter: apply (the primary button)
    body.addEventListener('keydown', e => {
      if (e.key !== 'Enter' || e.isComposing || !(e.ctrlKey || e.metaKey)) return;
      e.preventDefault(); e.stopPropagation();
      finish();
      if (overlay) Dialog.close(overlay);
    });
  }
  // the newest {vrs, request} the user sent in this chat (a restored conversation too), or null
  function lastSent(container) {
    const msgs = container ? container.querySelectorAll('.ui-chat-message-user') : [];
    for (let i = msgs.length - 1; i >= 0; i--) {
      const shown = msgs[i].querySelector('.ui-chat-request[data-request]');     // AppUIChatView shows a request as its label
      const v = parse(shown ? shown.getAttribute('data-request') : (msgs[i].children[1] || msgs[i]).textContent);
      if (v) return v;
    }
    return null;
  }
  // Add a "Form a request" button to a chat composer (an AppUIChatView in `container`) when `uri`'s provider has a dialog;
  // the formed JSON goes into the composer's input (the user sends it). -> Promise<button|null>
  function attach(container, opts) {
    opts = opts || {};
    const composer = container && container.querySelector('.ui-chat-composer'), input = container && container.querySelector('.ui-chat-input');
    if (!composer || !input || !opts.uri) return Promise.resolve(null);
    return supports(opts.uri).then(ok => {
      if (!ok || !composer.isConnected || composer.querySelector('.ui-request-btn')) return null;
      const b = el('button', 'margin:4px 6px 0 0;padding:6px 10px;background:transparent;color:var(--text-primary);border:1px solid var(--border);border-radius:var(--radius-sm);cursor:pointer',
        '\u{1F9ED} Form a request');
      b.type = 'button'; b.className = 'ui-request-btn'; b.setAttribute('aria-label', 'Form a request');
      b.title = 'Choose the request with the provider dialog (e.g. the program and filters) - answered as is, no LLM';
      // prefilled with the request in the composer (edit it before sending), else the last one formed here
      let last = null;
      b.addEventListener('click', () => {
        const inBox = parse(input.value), sent = lastSent(container);
        const prev = [inBox, last, sent].filter(x => x && sameUri(x.vrs, opts.uri)).map(x => x.request)[0] || null;
        open({uri: opts.uri, request: prev, onDone: (text, r) => {
        last = {vrs: r.uri, request: r.request};
        input.value = text; input.focus();
        try { input.dispatchEvent(new Event('input', {bubbles: true})); } catch (_e) {}
        if (typeof opts.onStatus === 'function') opts.onStatus(r.complete ? 'Structured request ready - Send it: the provider answers it as is (no LLM)'
          : 'Request not complete yet - the provider will say what is missing');
      }});
      });
      composer.insertBefore(b, composer.querySelector('.ui-chat-send'));
      return b;
    }, () => null);
  }
  return {open, targets, supports, attach, parse, summarize};
})();
window.AppUIRequestDialog = AppUIRequestDialog;
