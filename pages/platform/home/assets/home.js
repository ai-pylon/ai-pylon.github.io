(function(){
  'use strict';

  var _baseMatch = /^(.*)\/apps\/platform\/home(?:\/|$)/.exec(location.pathname || '');
  var BASE = (_baseMatch && _baseMatch[1]) ? _baseMatch[1] : '';
  function withBase(u){
    if (!BASE || !u || u.charAt(0) !== '/' || u.indexOf('//') === 0) return u;
    if (u === BASE || u.indexOf(BASE + '/') === 0) return u;
    return BASE + u;
  }

  function esc(s){
    return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){
      return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];
    });
  }
  function $(sel, root){ return (root || document).querySelector(sel); }
  function store(key, val){
    try {
      if (val === undefined) { var v = localStorage.getItem('home.' + key); return v ? JSON.parse(v) : null; }
      localStorage.setItem('home.' + key, JSON.stringify(val));
    } catch (_e) { return null; }
  }
  function ago(ts){
    var s = Math.max(0, (Date.now() - ts) / 1000);
    if (s < 60) return 'just now';
    if (s < 3600) return Math.floor(s / 60) + 'm ago';
    if (s < 86400) return Math.floor(s / 3600) + 'h ago';
    return Math.floor(s / 86400) + 'd ago';
  }
  function greeting(){
    var h = new Date().getHours();
    return h < 5 ? 'Working late' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  }

  var GROUPS = {
    ai:        { icon: '🤖', hue: '#8b5cf6', label: 'AI' },
    analytics: { icon: '📊', hue: '#14b8a6', label: 'Analytics' },
    documents: { icon: '📄', hue: '#3b82f6', label: 'Documents' },
      file:      { icon: '🗂️', hue: '#f59e0b', label: 'Files' },
    knowledge: { icon: '📚', hue: '#10b981', label: 'Knowledge' },
    media:     { icon: '🎬', hue: '#ec4899', label: 'Media' },
    office:    { icon: '💼', hue: '#ef4444', label: 'Office' },
    personal:  { icon: '🌟', hue: '#a855f7', label: 'Personal' },
    platform:  { icon: '🧩', hue: '#6366f1', label: 'Platform' },
    system:    { icon: '⚙️', hue: '#64748b', label: 'System' },
  };
  function groupOf(id){ return String(id || '').split('/')[0]; }
  function pathOf(a){ return (a && (a.path || a.app_id)) || ''; }
  function gmeta(g){ return GROUPS[g] || { icon: '◆', hue: '#94a3b8', label: g }; }
  function capName(n){ return n == null ? null : (n.name || n); }

  var S = {
    apps: [], byId: {}, eps: [], caps: new Set(), loaded: false,
    q: '', group: '',
    fav: store('fav') || [],
    recent: store('recent') || [],
  };
  var shell = null;

  function byId(id){ return S.byId[id] || null; }
  function missingCaps(a){
    return (a.needs_capabilities || []).map(capName).filter(function(n){ return n && !S.caps.has(n); });
  }
  function isFav(id){ return S.fav.indexOf(id) >= 0; }
  function toggleFav(id){
    var i = S.fav.indexOf(id);
    if (i >= 0) S.fav.splice(i, 1); else S.fav.unshift(id);
    store('fav', S.fav);
    renderShelf();
    renderGrid();
  }
  function noteOpen(a){
    S.recent = [{ id: a.app_id, t: Date.now() }].concat(S.recent.filter(function(r){ return r.id !== a.app_id; })).slice(0, 12);
    store('recent', S.recent);
  }
  function managerUrlFor(a){
    return withBase('/apps/platform/app_manager/?vis=' + encodeURIComponent('vis://tool_catalog/' + a.app_id));
  }
  function openApp(a){
    noteOpen(a);
    window.open(a.url || managerUrlFor(a), '_blank', 'noopener');
    renderShelf();
  }

  async function getJson(u){
    var r = await window.AppUIApi.requestResponse(u, undefined, {
      method: 'GET', timeout: null,
      decode: function(res){ if (!res.ok) throw new Error(u + ' → ' + res.status); return res.json(); },
    });
    return r.data;
  }

  function filteredApps(){
    var toks = S.q.toLowerCase().split(/\s+/).filter(Boolean);
    var list = S.apps.filter(function(a){
      if (S.group && groupOf(pathOf(a)) !== S.group) return false;
      return true;
    });
    if (!toks.length) return list;
    return list.map(function(a){
      var t = (a.title || '').toLowerCase(), id = a.app_id.toLowerCase(), d = (a.description || '').toLowerCase(), s = 0;
      for (var i = 0; i < toks.length; i++) {
        var k = toks[i], v = t.indexOf(k) === 0 ? 100 : t.indexOf(k) > 0 ? 70 : id.indexOf(k) >= 0 ? 55 : d.indexOf(k) >= 0 ? 15 : 0;
        if (!v) return null;
        s += v;
      }
      return { a: a, s: s };
    }).filter(Boolean).sort(function(x, y){ return y.s - x.s; }).map(function(x){ return x.a; });
  }

  function renderStrip(){
    var box = $('#hp-strip'); if (!box) return;
    var pages = S.apps.filter(function(a){ return a.url; }).length;
    var live = S.eps.filter(function(e){ return !e.stale; }).length;
    var blocked = S.apps.filter(function(a){ return missingCaps(a).length; }).length;
    var mgr = esc(withBase('/apps/platform/app_manager/'));
    box.innerHTML =
      '<a class="hp-stat" href="' + mgr + '"><span>📦</span><b>' + S.apps.length + '</b> apps (' + pages + ' with pages)</a>' +
      '<a class="hp-stat ' + (live ? 'good' : 'warn') + '" href="' + mgr + '"><span class="live' + (live ? '' : ' off') + '"></span><b>' + live + '/' + S.eps.length + '</b> endpoints · ' + S.caps.size + ' capabilities</a>' +
      (blocked ? '<a class="hp-stat warn" href="' + mgr + '"><span>⚠</span><b>' + blocked + '</b> need a capability</a>' : '') +
      '<a class="hp-stat" href="' + esc(withBase('/apps/platform/app_manager/export/all')) + '" download><span>⬇</span>Export all apps (.zip)</a>';
    var sub = $('#hp-sub');
    if (sub) sub.textContent = S.apps.length + ' apps ready. Search to jump straight to an app, or open App Manager for full inspection, VIS tools, endpoints, and zip exports.';
  }

  function miniEl(a, meta){
    var g = gmeta(groupOf(pathOf(a)));
    var b = document.createElement('div'); b.className = 'hp-mini'; b.tabIndex = 0;
    b.title = a.app_id + (a.url ? '' : ' (opens in App Manager)');
    b.innerHTML = '<span class="ic" style="--hue:' + g.hue + '">' + g.icon + '</span>' +
      '<span style="min-width:0"><div class="nm">' + esc(a.title || a.app_id) + '</div>' +
      (meta ? '<div class="when">' + esc(meta) + '</div>' : '') + '</span>';
    b.onclick = function(){ openApp(a); };
    b.onkeydown = function(e){ if (e.key === 'Enter') openApp(a); };
    return b;
  }

  function renderShelf(){
    var wrap = $('#hp-shelfwrap'); if (!wrap) return;
    var favs = S.fav.map(byId).filter(Boolean);
    var rec = S.recent.filter(function(r){ return !isFav(r.id) && byId(r.id); }).slice(0, 8);
    var h = '<div class="hp-h"><h2>★ Pinned</h2><span class="line"></span></div>';
    h += favs.length ? '<div class="hp-shelf" id="hp-fav"></div>' : '<div class="hp-hint">Star ☆ an app below to pin it here.</div>';
    if (rec.length) {
      h += '<div class="hp-h"><h2>Recently opened</h2><span class="line"></span>' +
        '<a href="#" class="meta" id="hp-clear-recent">clear</a></div><div class="hp-shelf" id="hp-rec"></div>';
    }
    wrap.innerHTML = h;
    var fb = $('#hp-fav'); if (fb) favs.forEach(function(a){ fb.appendChild(miniEl(a, groupOf(pathOf(a)))); });
    var when = {}; S.recent.forEach(function(r){ when[r.id] = r.t; });
    var rb = $('#hp-rec'); if (rb) rec.forEach(function(r){ var a = byId(r.id); rb.appendChild(miniEl(a, ago(when[a.app_id]))); });
    var clr = $('#hp-clear-recent');
    if (clr) clr.onclick = function(e){ e.preventDefault(); S.recent = []; store('recent', []); renderShelf(); };
  }

  function renderBar(){
    var bar = $('#hp-bar'); if (!bar) return;
    var c = {}; S.apps.forEach(function(a){ var g = groupOf(pathOf(a)); c[g] = (c[g] || 0) + 1; });
    var h = '<span class="chip' + (S.group ? '' : ' on') + '" data-g="">All <span class="n">' + S.apps.length + '</span></span>';
    Object.keys(c).sort().forEach(function(g){
      var m = gmeta(g);
      h += '<span class="chip' + (S.group === g ? ' on' : '') + '" data-g="' + esc(g) + '">' +
        '<span class="sw" style="background:' + m.hue + '"></span>' + esc(m.label) + ' <span class="n">' + c[g] + '</span></span>';
    });
    bar.innerHTML = h;
    bar.querySelectorAll('[data-g]').forEach(function(ch){
      ch.onclick = function(){ S.group = ch.getAttribute('data-g'); renderBar(); renderGrid(); };
    });
  }

  function renderGrid(){
    var grid = $('#hp-grid'); if (!grid) return;
    var list = filteredApps();
    var meta = $('#hp-count');
    if (meta) meta.textContent = list.length + ' of ' + S.apps.length + ' apps';
    if (!S.loaded) { grid.innerHTML = '<div class="hp-empty"><div class="big">⏳</div>Loading apps…</div>'; return; }
    if (!list.length) { grid.innerHTML = '<div class="hp-empty"><div class="big">🔍</div>No apps match.</div>'; return; }
    grid.innerHTML = '';
    list.forEach(function(a, idx){
      var g = gmeta(groupOf(pathOf(a)));
      var miss = missingCaps(a), fav = isFav(a.app_id);
      var card = document.createElement('div');
      card.className = 'hp-card' + (S.q && idx === 0 ? ' top1' : '');
      card.tabIndex = 0;
      card.innerHTML =
        '<div class="hp-card-h">' +
          '<span class="ic" style="--hue:' + g.hue + '">' + g.icon + '</span>' +
          '<div class="info"><div class="t">' + esc(a.title || a.app_id) + '</div><div class="id">' + esc(a.app_id) + '</div></div>' +
          '<button class="star-btn' + (fav ? ' on' : '') + '" title="' + (fav ? 'Unpin' : 'Pin to home') + '">' + (fav ? '★' : '☆') + '</button>' +
        '</div>' +
        (a.description ? '<div class="desc">' + esc(a.description) + '</div>' : '') +
        '<div class="foot">' +
          (miss.length ? '<span class="tag bad">⚠ needs ' + esc(miss[0]) + '</span>' : '<span class="tag ok">● ready</span>') +
          '<span class="grow"></span>' +
          '<span>' + (a.url ? 'Open ↗' : 'Inspect →') + '</span>' +
        '</div>';
      card.querySelector('.star-btn').onclick = function(e){ e.stopPropagation(); toggleFav(a.app_id); };
      card.onclick = function(){ openApp(a); };
      card.onkeydown = function(e){ if (e.key === 'Enter') openApp(a); };
      grid.appendChild(card);
    });
  }

  function renderSkeleton(el){
    el.innerHTML =
      '<div class="hp">' +
        '<section class="hp-hero">' +
          '<p class="hp-hello">' + esc(greeting()) + ' 👋</p>' +
          '<h1 class="hp-title"><b>pylon-server</b></h1>' +
          '<p class="hp-sub" id="hp-sub">Loading apps…</p>' +
          '<div class="hp-searchrow">' +
            '<label class="hp-search"><span class="ico">🔍</span>' +
              '<input id="hp-q" type="search" autocomplete="off" spellcheck="false" placeholder="Search apps — press Enter to open top match…" aria-label="Search apps">' +
              '<span class="kbd">/</span></label>' +
            '<a class="hp-btn primary" href="' + esc(withBase('/apps/platform/app_manager/')) + '" title="Manage, explore, and export loaded apps">📦 App Manager</a>' +
            '<a class="hp-btn" href="' + esc(withBase('/apps/ai/llm_server/')) + '" target="_blank" rel="noopener" title="Open the AI chat (new tab)">💬 Ask AI</a>' +
            '<a class="hp-btn" href="' + esc(withBase('/apps/platform/home/projects.htm')) + '" title="pylon-server projects: TODO, services, checkpoints, operations">📋 Projects</a>' +
            '<a class="hp-btn" href="' + esc(withBase('/apps/platform/appui_guide/')) + '" target="_blank" rel="noopener" title="Gallery, scaffolder and docs for building apps">🛠️ Build an app</a>' +
          '</div>' +
        '</section>' +
        '<div class="hp-strip" id="hp-strip"></div>' +
        '<div id="hp-shelfwrap"></div>' +
        '<div class="hp-h"><h2>Apps</h2><span class="line"></span><span class="meta" id="hp-count"></span>' +
          '<a class="meta" href="' + esc(withBase('/apps/platform/app_manager/')) + '">Manage &amp; export →</a></div>' +
        '<div class="hp-bar" id="hp-bar"></div>' +
        '<div class="hp-grid" id="hp-grid"></div>' +
      '</div>';

    var q = $('#hp-q');
    q.addEventListener('input', function(){ S.q = q.value.trim(); renderGrid(); });
    q.addEventListener('keydown', function(e){
      if (e.key === 'Enter') { var first = filteredApps()[0]; if (first) openApp(first); }
      else if (e.key === 'Escape') { q.value = ''; S.q = ''; renderGrid(); q.blur(); }
    });
  }

  async function refresh(){
    try {
      var r = await getJson('/v1/apps');
      S.apps = (r.apps || []).map(function(a){
        return a && a.url ? Object.assign({}, a, { url: withBase(a.url) }) : a;
      }).sort(function(x, y){ return (x.title || '').localeCompare(y.title || ''); });
      S.byId = {}; S.apps.forEach(function(a){ S.byId[a.app_id] = a; }); S.loaded = true;
    } catch (e) {
      var g = $('#hp-grid');
      if (g) g.innerHTML = '<div class="hp-empty"><div class="big">⚠️</div>Could not load apps: ' + esc(e.message) + '</div>';
    }
    try {
      var er = await getJson('/v1/endpoints');
      S.eps = er.endpoints || [];
      S.caps = new Set();
      S.eps.forEach(function(e){ if (!e.stale) (e.capabilities || []).forEach(function(c){ S.caps.add(c.name || c); }); });
    } catch (_e) {}
    renderStrip(); renderShelf(); renderBar(); renderGrid();
    if (shell && shell.setStatus) shell.setStatus(S.apps.length + ' apps · updated ' + new Date().toLocaleTimeString());
  }

  window.AppUIReady.then(function(){
    shell = AppUI.createApp({
      id: 'home',
      title: 'pylon-server',
      menubar: { theme: true },
      menu: { View: [{ id: 'refresh', label: 'Refresh' }, { id: 'manager', label: 'Open App Manager' }] },
      onAction: function(_m, id){
        if (id === 'refresh') refresh();
        else if (id === 'manager') location.href = withBase('/apps/platform/app_manager/');
      },
      content: { render: function(el){ renderSkeleton(el); } },
      statusbar: {},
    });
    if (window.AppUIShortcuts) {
      var keys = AppUIShortcuts.create();
      keys.bind('/', function(){ var q = $('#hp-q'); if (q) { q.focus(); q.select(); } });
    }
    refresh();
  }).catch(function(e){
    var b = document.getElementById('app-content-body');
    if (b) b.innerHTML = '<div style="padding:18px">AppUI failed to load: ' + esc(e) + '</div>';
  });
})();
