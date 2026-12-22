(function(){
  'use strict';

  var _baseMatch = /^(.*)\/apps\/platform\/home(?:\/|$)/.exec(location.pathname || '');
  var BASE = (_baseMatch && _baseMatch[1]) ? _baseMatch[1] : '';
  var _params = new URLSearchParams(location.search || '');
  var ANDROID_HOST = (_params.get('android_host') || '').trim();
  var ANDROID_VIA = (_params.get('android_via') || '').trim();
  var ANDROID_MODE = Boolean(ANDROID_HOST);
  var HOST_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/i;
  function androidLabel(){ return ANDROID_HOST + (ANDROID_VIA ? ' via ' + ANDROID_VIA : ''); }
  function androidAppUrl(appPath){
    var q = new URLSearchParams({ android_host: ANDROID_HOST });
    if (ANDROID_VIA) q.set('android_via', ANDROID_VIA);
    return withBase(appPath + '?' + q.toString());
  }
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
    android:   { icon: '📱', hue: '#10b981', label: 'Android' },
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
    androidStatus: null,
    androidSummary: null,
    androidError: null,
    showDevicePanel: false,
  };
  var shell = null;

  function byId(id){ return S.byId[id] || null; }
  function missingCaps(a){
    var caps = (a.needs_capabilities || []).map(capName).filter(function(n){ return n && !S.caps.has(n); });
    var prereqs = Array.isArray(a.missing_prerequisites) ? a.missing_prerequisites : [];
    return caps.concat(prereqs);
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
    if (ANDROID_MODE) {
      if (a.app_id === 'android/device') {
        window.open(androidAppUrl('/apps/android/device/'), '_blank', 'noopener');
      } else if (a.app_id === 'android/files') {
        window.open(androidAppUrl('/apps/android/files/'), '_blank', 'noopener');
      } else if (a.app_id === 'android/packages') {
        var devKey = JSON.stringify([ANDROID_VIA, ANDROID_HOST]);
        window.open(withBase('/apps/platform/app_manager/?android=1&device=' + encodeURIComponent(devKey)), '_blank', 'noopener');
      } else if (a.app_id === 'platform/home') {
        window.open(androidAppUrl('/apps/platform/home/'), '_blank', 'noopener');
      } else if (a.url) {
        window.open(withBase(a.url), '_blank', 'noopener');
      } else if (shell && shell.setStatus) {
        shell.setStatus('Selected ' + a.app_id + ' on ' + androidLabel());
      }
      renderShelf();
      return;
    }
    window.open(a.url || managerUrlFor(a), '_blank', 'noopener');
    renderShelf();
  }

  async function androidHomeCall(op){
    if (!HOST_RE.test(ANDROID_HOST) || (ANDROID_VIA && !HOST_RE.test(ANDROID_VIA))) {
      var bad = new Error('Invalid Android host target');
      bad.reason = 'invalid_target';
      throw bad;
    }
    var url = withBase('/v1/apps/providers/pylon/' + (ANDROID_VIA ? 'call' : 'android_home'));
    var payload = ANDROID_VIA
      ? { host: ANDROID_VIA, app: 'providers/pylon', op: 'android_home',
          args: { host: ANDROID_HOST, op: op, confirm: true }, confirm: true }
      : { host: ANDROID_HOST, op: op, confirm: true };
    var res;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        signal: AbortSignal.timeout(20000),
        body: JSON.stringify(payload),
      });
    } catch (e) {
      var netErr = new Error(e && e.name === 'TimeoutError'
        ? 'Timed out waiting for phone (phone may be asleep or registrar unreachable).'
        : 'Registrar unreachable: ' + (e && e.message || e));
      netErr.reason = 'unreachable';
      throw netErr;
    }
    if (res.status === 401 || res.status === 403) {
      var authErr = new Error('Access denied (HTTP ' + res.status + '). Owner sign-in is required.');
      authErr.reason = 'denied';
      throw authErr;
    }
    if (!res.ok) {
      var httpErr = new Error('Registrar returned HTTP ' + res.status);
      httpErr.reason = 'http_error';
      throw httpErr;
    }
    var r = await res.json();
    if (r.offline || r.stale) {
      var offErr = new Error(r.stale ? 'Phone session is stale — reconnect Pylon Bridge on the phone.'
        : 'Phone is offline or disconnected.');
      offErr.reason = r.stale ? 'stale' : 'offline';
      throw offErr;
    }
    if (!r.ok) {
      var opErr = new Error(r.error || 'Android Home operation failed');
      opErr.reason = r.reason || r.category || 'error';
      throw opErr;
    }
    return r.data;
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

  function renderDevicePanel(){
    var panel = $('#hp-android-device');
    if (!panel) return;
    if (!ANDROID_MODE) { panel.style.display = 'none'; return; }
    if (S.androidError) {
      panel.style.display = '';
      panel.innerHTML =
        '<div style="margin:14px 0;padding:14px 16px;border-radius:12px;border:1px solid var(--color-warning,#e6a700);background:color-mix(in srgb,var(--color-warning,#e6a700) 10%,var(--bg-elevated))">' +
          '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">' +
            '<strong>Android Home unavailable on ' + esc(androidLabel()) + '</strong>' +
            '<button class="hp-btn" type="button" id="hp-android-retry">Retry</button>' +
          '</div>' +
          '<p style="margin:8px 0 0;font-size:13px;color:var(--text-secondary)">' + esc(S.androidError) + '</p>' +
          '<p style="margin:6px 0 0;font-size:12px;color:var(--text-muted)">Desktop data is never substituted for an Android Home session.</p>' +
        '</div>';
      var retry = $('#hp-android-retry', panel);
      if (retry) retry.onclick = function(){ refresh(); };
      return;
    }
    if (!S.androidStatus) { panel.style.display = 'none'; return; }
    var d = S.androidStatus;
    var freeGib = d.free_bytes != null ? (d.free_bytes / 1073741824).toFixed(1) + ' GiB' : '-';
    var totalGib = d.total_bytes != null ? (d.total_bytes / 1073741824).toFixed(1) + ' GiB' : '-';
    var warns = Array.isArray(d.warnings) && d.warnings.length ? d.warnings.join(', ') : 'none';
    var buildText = d.build ? ('Build ' + d.build + (d.version ? ' (' + d.version + ')' : '')) : '';
    panel.style.display = '';
    panel.innerHTML =
      '<div style="margin:14px 0;padding:12px 16px;border-radius:12px;border:1px solid var(--border);background:var(--bg-elevated);font-size:12.5px;display:flex;flex-wrap:wrap;gap:14px;align-items:center">' +
        '<span><b>Host:</b> ' + esc(d.model || ANDROID_HOST) + (d.android ? ' (Android ' + esc(d.android) + ')' : '') + '</span>' +
        (buildText ? '<span><b>' + esc(buildText) + '</b></span>' : '') +
        (d.battery_pct != null ? '<span><b>Battery:</b> ' + esc(d.battery_pct) + '%' + (d.charging ? ' charging' : '') + '</span>' : '') +
        '<span><b>Storage:</b> ' + esc(freeGib) + ' free / ' + esc(totalGib) + '</span>' +
        '<span><b>Warnings:</b> ' + esc(warns) + '</span>' +
      '</div>';
  }

  function renderStrip(){
    var box = $('#hp-strip'); if (!box) return;
    var pages = S.apps.filter(function(a){ return a.url; }).length;
    var live = S.eps.filter(function(e){ return !e.stale; }).length;
    var blocked = S.apps.filter(function(a){ return missingCaps(a).length; }).length;
    if (ANDROID_MODE) {
      var sumOps = S.androidSummary && S.androidSummary.ops != null ? S.androidSummary.ops : null;
      box.innerHTML =
        '<span class="hp-stat"><span>📱</span><b>' + S.apps.length + '</b> Android apps' + (sumOps != null ? ' (' + sumOps + ' ops)' : '') + '</span>' +
        '<span class="hp-stat ' + (live ? 'good' : 'warn') + '"><span class="live' + (live ? '' : ' off') + '"></span><b>' + live + '/' + S.eps.length + '</b> endpoints · ' + S.caps.size + ' capabilities</span>' +
        (S.androidStatus && S.androidStatus.battery_pct != null ? '<span class="hp-stat"><span>🔋</span><b>' + esc(S.androidStatus.battery_pct) + '%</b>' + (S.androidStatus.charging ? ' charging' : '') + '</span>' : '');
      var asub = $('#hp-sub');
      if (asub) {
        asub.textContent = S.androidError
          ? ('Disconnected from ' + androidLabel() + '. Check the phone or registrar and retry.')
          : ('Running on Android host ' + androidLabel() + ' via authenticated owner relay (' + S.apps.length + ' apps).');
      }
      renderDevicePanel();
      return;
    }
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
    if (ANDROID_MODE && S.androidError) {
      grid.innerHTML = '<div class="hp-empty"><div class="big">⚠️</div>Could not load Android Home from ' + esc(androidLabel()) + ': ' + esc(S.androidError) + '</div>';
      return;
    }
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
    var heroTitle = ANDROID_MODE ? ('Android · ' + esc(ANDROID_HOST)) : 'pylon-server';
    var heroButtons = ANDROID_MODE
      ? ('<button class="hp-btn primary" type="button" id="hp-android-refresh">↻ Refresh phone</button>' +
         '<a class="hp-btn" href="' + esc(withBase('/apps/platform/backend_manager/')) + '">Backend Manager</a>')
      : ('<a class="hp-btn primary" href="' + esc(withBase('/apps/platform/app_manager/')) + '" title="Manage, explore, and export loaded apps">📦 App Manager</a>' +
         '<a class="hp-btn" href="' + esc(withBase('/apps/platform/backend_manager/')) + '">Backend Manager</a>' +
         '<a class="hp-btn" id="hp-android-home" href="' + esc(window.location.pathname + '?android_host=android' + (_params.get('server') ? '&server=' + encodeURIComponent(_params.get('server')) : '')) + '" title="Open apps running on your Android Pylon server">📱 Android Home</a>' +
         '<a class="hp-btn" href="' + esc(withBase('/apps/ai/llm_server/')) + '" target="_blank" rel="noopener" title="Open the AI chat (new tab)">💬 Ask AI</a>' +
         '<a class="hp-btn" id="hp-devices" style="display:none" href="' + esc(withBase('/apps/platform/home/devices.htm')) + '" title="Your PCs on this shared frontend: add, rename, rotate, revoke">🖥️ Devices</a>' +
         '<a class="hp-btn" href="' + esc(withBase('/apps/platform/home/projects.htm')) + '" title="pylon-server projects: TODO, services, checkpoints, operations">📋 Projects</a>' +
         '<a class="hp-btn" href="' + esc(withBase('/apps/platform/appui_guide/')) + '" target="_blank" rel="noopener" title="Gallery, scaffolder and docs for building apps">🛠️ Build an app</a>');
    el.innerHTML =
      '<div class="hp">' +
        '<section class="hp-hero">' +
          '<p class="hp-hello">' + esc(ANDROID_MODE ? ('Android Home · ' + androidLabel()) : (greeting() + ' 👋')) + '</p>' +
          '<h1 class="hp-title"><b>' + heroTitle + '</b></h1>' +
          '<p class="hp-sub" id="hp-sub">' + (ANDROID_MODE ? ('Connecting to ' + esc(androidLabel()) + '…') : 'Loading apps…') + '</p>' +
          '<div class="hp-searchrow">' +
            '<label class="hp-search"><span class="ico">🔍</span>' +
              '<input id="hp-q" type="search" autocomplete="off" spellcheck="false" placeholder="Search apps — press Enter to open top match…" aria-label="Search apps">' +
              '<span class="kbd">/</span></label>' +
            heroButtons +
          '</div>' +
        '</section>' +
        '<div id="hp-android-device" style="display:none"></div>' +
        '<div class="hp-strip" id="hp-strip"></div>' +
        '<div id="hp-shelfwrap"></div>' +
        '<div class="hp-h"><h2>Apps</h2><span class="line"></span><span class="meta" id="hp-count"></span>' +
          (ANDROID_MODE ? '' : '<a class="meta" href="' + esc(withBase('/apps/platform/app_manager/')) + '">Manage &amp; export →</a>') + '</div>' +
        '<div class="hp-bar" id="hp-bar"></div>' +
        '<div class="hp-grid" id="hp-grid"></div>' +
      '</div>';

    var ar = $('#hp-android-refresh');
    if (ar) ar.onclick = function(){ refresh(); };
    var q = $('#hp-q');
    q.addEventListener('input', function(){ S.q = q.value.trim(); renderGrid(); });
    q.addEventListener('keydown', function(e){
      if (e.key === 'Enter') { var first = filteredApps()[0]; if (first) openApp(first); }
      else if (e.key === 'Escape') { q.value = ''; S.q = ''; renderGrid(); q.blur(); }
    });
  }

  async function refresh(){
    if (ANDROID_MODE) {
      S.androidError = null;
      try {
        var results = await Promise.all([
          androidHomeCall('catalog'),
          androidHomeCall('endpoints'),
          androidHomeCall('summary'),
          androidHomeCall('status'),
        ]);
        var cat = results[0] || {}, ep = results[1] || {}, sum = results[2] || {}, st = results[3] || {};
        S.apps = (cat.apps || []).slice().sort(function(x, y){ return (x.title || '').localeCompare(y.title || ''); });
        S.byId = {}; S.apps.forEach(function(a){ S.byId[a.app_id] = a; });
        S.eps = ep.endpoints || [];
        S.caps = new Set();
        S.eps.forEach(function(e){ if (!e.stale) (e.capabilities || []).forEach(function(c){ S.caps.add(c.name || c); }); });
        S.androidSummary = sum;
        S.androidStatus = st;
        S.loaded = true;
      } catch (e) {
        S.apps = []; S.byId = {}; S.eps = []; S.caps = new Set();
        S.androidSummary = null; S.androidStatus = null;
        S.androidError = (e && e.message) || String(e);
        S.loaded = true;
      }
      renderStrip(); renderShelf(); renderBar(); renderGrid();
      if (shell && shell.setStatus) {
        shell.setStatus(S.androidError
          ? ('Android Home error (' + androidLabel() + '): ' + S.androidError)
          : (androidLabel() + ' · ' + S.apps.length + ' apps · updated ' + new Date().toLocaleTimeString()));
      }
      return;
    }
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
    // a SHARED frontend (its gateway answers /_pylon/devices for the signed-in user): show the Devices launcher
    // (APPFORGE_MULTIUSER_NEXT2 #21); a local host has no such endpoint and keeps the button hidden
    try {
      var dv = await fetch(withBase('/_pylon/devices'), { headers: { Accept: 'application/json' }, credentials: 'same-origin' });
      var dj = dv.ok ? await dv.json() : null;
      var db = $('#hp-devices');
      if (db) db.style.display = (dj && dj.ok && Array.isArray(dj.devices)) ? '' : 'none';   // .hp-btn's display beats [hidden]
    } catch (_e) {}
    renderStrip(); renderShelf(); renderBar(); renderGrid();
    if (shell && shell.setStatus) shell.setStatus(S.apps.length + ' apps · updated ' + new Date().toLocaleTimeString());
  }

  window.AppUIReady.then(function(){
    shell = AppUI.createApp({
      id: 'home',
      title: ANDROID_MODE ? ('Android Home — ' + ANDROID_HOST) : 'pylon-server',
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
