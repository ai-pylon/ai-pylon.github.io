import { mountAndroid } from "./android.js?v=18";
import { renderBar } from "./bar.js";
import { renderList } from "./list.js";
import { appMatches, openPalette, renderQuickMatches } from "./search.js";
import { $, CATALOG, esc, exportUrl, gmeta, groupOf, missingCaps, openApp, page, pathOf, S, saveUi, setFilter, setMode, toolCount, triggerDownload, withBase } from "./state.js";

function renderSkeleton(el){
  el.innerHTML =
    '<div class="am">' +
      '<section class="am-hero">' +
        '<div class="am-head">' +
          '<h1 class="am-title"><b>App Manager</b></h1>' +
          '<button class="am-btn" aria-expanded="false" aria-controls="am-android-panel" id="am-android">Android packages</button>' +
        '</div>' +
        '<p class="am-sub" id="am-sub">Loading loaded apps…</p>' +
        '<div class="am-searchrow">' +
          '<label class="am-search"><span class="ico">🔍</span>' +
            '<input id="am-q" type="search" autocomplete="off" spellcheck="false" placeholder="Filter loaded apps &amp; tools — e.g. “workspace”, “git”, “vis”…" aria-label="Search apps and tools">' +
            '<span class="kbd">/</span></label>' +
          '<button class="am-btn primary" id="am-export-all" title="Download a zip archive of all loaded apps">⬇ Export all (.zip)</button>' +
          '<button class="am-btn" id="am-palette" title="Command palette">⌘ Jump to… <span class="kbd">Ctrl K</span></button>' +
          '<a class="am-btn" href="' + esc(withBase('/apps/platform/home/')) + '" title="Back to Home launchpad">🏠 Home</a>' +
          '<a class="am-btn" href="' + esc(withBase('/apps/platform/home/projects.htm')) + '" title="pylon-server projects: TODO, services, checkpoints, operations">📋 Projects</a>' +
          '<a class="am-btn" href="' + esc(withBase('/apps/platform/appui_guide/')) + '" target="_blank" rel="noopener" title="Gallery, scaffolder and docs for building apps">🛠️ Build an app</a>' +
          '<a class="am-btn" href="packs.htm" title="External pylon-apps-* packs, per-server app list, and new apps from a template">📦 App packs</a>' +
          '<a class="am-btn" href="prereqs.htm" title="Manifest pip packages per app: declared, missing, install now">🧩 Prerequisites</a>' +
        '</div>' +
      '</section>' +
      '<section id="am-android-panel" class="am-hero" hidden aria-label="Android packages">' +
        '<div class="am-head"><h2>Android packages</h2><button class="am-btn" id="ap-wake" title="Send a visible Firebase connection request">Wake phone</button><button class="am-btn" id="ap-refresh">Refresh packages</button></div>' +
        '<p role="status" id="ap-wake-status"></p>' +
        '<p class="am-sub" role="status" id="ap-status"></p>' +
        '<details><summary>Send a signed update</summary>' +
          '<p>Choose a .pylon-request file signed on your laptop. Review and approve it on the phone within 10 minutes.</p>' +
          '<input type="file" aria-label="Signed package" id="ap-file" accept=".pylon-request">' +
          '<button class="am-btn" id="ap-send">Send for review</button>' +
        '</details>' +
        '<p role="status" id="ap-pending"></p>' +
        '<div class="ap-fields">' +
          '<label>Package<select id="ap-packages"></select></label>' +
          '<label>Operation<select id="ap-ops"></select></label>' +
        '</div>' +
        '<small id="ap-details"></small>' +
        '<label>Arguments (JSON object)<textarea id="ap-params" rows="3" spellcheck="false">{}</textarea></label>' +
        '<button class="am-btn primary" id="ap-run" disabled>Run on Android</button>' +
        '<pre id="ap-result" role="status" hidden></pre>' +
      '</section>' +
      '<div class="am-pulse" id="am-pulse"></div>' +
      '<div class="am-h">' +
        '<h2>Loaded Apps</h2>' +
        '<span class="seg" id="am-mode" role="group" aria-label="Manager view"></span>' +
        '<span class="line"></span>' +
        '<span class="meta" id="am-count"></span>' +
        '<span class="seg" id="am-view" role="group" aria-label="Explorer layout"></span>' +
      '</div>' +
      '<div class="am-bar" id="am-bar"></div>' +
      '<div id="am-table-sec">' +
        '<div class="am-tbl-actions" id="am-tbl-actions"></div>' +
        '<div id="am-list"></div>' +
      '</div>' +
      '<div id="am-vis-sec" style="display:none">' +
        '<div class="am-qm" id="am-qm" style="display:none"></div>' +
        '<div id="am-vis"><div class="am-empty"><div class="big">⏳</div>Loading…</div></div>' +
      '</div>' +
      '<div class="am-h"><h2>Endpoints &amp; capabilities</h2><span class="line"></span><span class="meta" id="am-epmeta"></span></div>' +
      '<div class="am-eps" id="am-eps"></div>' +
    '</div>';

  if (page.viewScope) page.viewScope.destroy();
  var owner = page.viewScope = window.AppUILifecycle.createViewScope({ host: $('.am') });
  mountAndroid(owner);
  var q = $('#am-q');
  var searchLater = window.AppUILifecycle.debounce(function(){
    if (S.mode === 'explorer' && page.explorer) page.explorer.search(S.q);
  }, 220);
  owner.add(searchLater.destroy);
  owner.listen(q, 'input', function(){
    S.q = q.value.trim();
    renderList();
    renderQuickMatches();
    searchLater();
  });
  owner.listen(q, 'keydown', function(e){
    if (e.key === 'Enter') {
      var first = appMatches()[0];
      if (first) openApp(first);
    } else if (e.key === 'Escape') {
      q.value = ''; S.q = '';
      renderList();
      renderQuickMatches();
      if (page.explorer) page.explorer.search('');
      q.blur();
    }
  });
  $('#am-palette').onclick = function(){ openPalette(); };
  $('#am-export-all').onclick = function(){
    triggerDownload(exportUrl('all'), 'Exporting all ' + S.apps.length + ' loaded apps…');
  };
  setMode(S.mode);
}

function tile(k, v, s, cls, onClick){
  var d = document.createElement('div');
  d.className = 'am-tile' + (cls ? ' ' + cls : '') + (onClick ? ' click' : '');
  d.innerHTML = '<span class="k">' + k + '</span><span class="v">' + v + '</span><span class="s">' + s + '</span>';
  if (onClick) { d.onclick = onClick; d.tabIndex = 0; d.onkeydown = function(e){ if (e.key === 'Enter') onClick(); }; }
  return d;
}

function renderPulse(){
  var box = $('#am-pulse'); if (!box) return;
  var apps = S.apps, pages = apps.filter(function(a){ return a.url; }).length;
  var tools = apps.reduce(function(n, a){ return n + toolCount(a); }, 0);
  var live = S.eps.filter(function(e){ return !e.stale; }).length;
  var attention = apps.filter(function(a){ return missingCaps(a).length; }).length;
  var assistants = Object.keys(S.assist).length;
  var groups = {}; apps.forEach(function(a){ groups[groupOf(pathOf(a))] = 1; });
  box.innerHTML = '';
  box.appendChild(tile('Loaded apps', apps.length, pages + ' with a page · ' + Object.keys(groups).length + ' groups', '',
    function(){ S.filter = ''; S.group = ''; saveUi(); renderBar(); renderList(); if (page.explorer) page.explorer.open(CATALOG); }));
  box.appendChild(tile('LLM tools', tools, 'explore or try read-only tools', '',
    function(){ setMode('explorer'); var q = $('#am-q'); if (q) q.focus(); }));
  box.appendChild(tile('Endpoints', '<span class="live' + (live ? '' : ' off') + '"></span>' + live + '/' + S.eps.length,
    S.caps.size + ' capabilities online', live ? 'good' : 'warn',
    function(){ var e = $('#am-eps'); if (e) e.scrollIntoView({ behavior: 'smooth', block: 'start' }); }));
  box.appendChild(tile('AI assistants', assistants, 'apps with a chat profile', '',
    assistants ? function(){ setFilter('assistant'); } : null));
  box.appendChild(tile('Needs attention', attention, attention ? 'missing a capability — click to show' : 'everything can run',
    attention ? 'warn' : 'good', attention ? function(){ setFilter('attention'); } : null));
  var sub = $('#am-sub');
  if (sub) sub.textContent = apps.length + ' loaded apps, ' + tools + ' LLM tools, and ' + S.caps.size +
    ' live capabilities. Export individual apps or the full fleet as zip archives, inspect capabilities, or explore tools via VIS.';
}

function miniHtml(a, meta){
  var g = gmeta(groupOf(pathOf(a)));
  return '<span class="ic" style="--hue:' + g.hue + '">' + g.icon + '</span>' +
    '<span style="min-width:0"><div class="nm">' + esc(a.title || a.app_id) + '</div>' +
    (meta ? '<div class="when">' + esc(meta) + '</div>' : '') + '</span>';
}
function miniEl(a, meta, cls){
  var b = document.createElement('div'); b.className = 'am-mini' + (cls ? ' ' + cls : ''); b.tabIndex = 0;
  b.title = a.app_id + (a.url ? '' : ' (no page — shows its tools)');
  b.innerHTML = miniHtml(a, meta);
  b.onclick = function(){ openApp(a); };
  b.onkeydown = function(e){ if (e.key === 'Enter') openApp(a); };
  return b;
}

export { renderSkeleton, tile, renderPulse, miniHtml, miniEl };
