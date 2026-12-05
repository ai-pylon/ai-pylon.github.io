import { showDetails } from "./details.js";
import { reloadApp, runHealth } from "./tree-menu.js";
import {
  $, byId, CATALOG, esc, exportSelectedUrl, exportUrl,
  gmeta, groupOf, hiddenByFilter, isFav, missingCaps,
  openApp, page, pathOf, S, setMode, toggleFav, toolCount, triggerDownload,
} from "./state.js";

function filteredApps(){
  var toks = (S.q || '').toLowerCase().split(/\s+/).filter(Boolean);
  return S.apps.filter(function(a){
    if (S.group && groupOf(pathOf(a)) !== S.group) return false;
    if (hiddenByFilter(a)) return false;
    if (toks.length) {
      var hay = ((a.title || '') + ' ' + a.app_id + ' ' + (a.description || '') + ' ' + (a.category || '')).toLowerCase();
      for (var i = 0; i < toks.length; i++) {
        if (hay.indexOf(toks[i]) < 0) return false;
      }
    }
    return true;
  });
}

function renderTableActions(rows){
  var bar = $('#am-tbl-actions'); if (!bar) return;
  var selIds = Array.from(S.selected).filter(function(id){ return !!byId(id); });
  var shownIds = rows.map(function(a){ return a.app_id; });
  var allShownSelected = shownIds.length > 0 && shownIds.every(function(id){ return S.selected.has(id); });

  bar.innerHTML =
    '<span>Showing <b>' + rows.length + '</b> of ' + S.apps.length + ' loaded apps' +
      (selIds.length ? ' · <b>' + selIds.length + '</b> selected' : '') + '</span>' +
    '<span class="grow"></span>' +
    (selIds.length
      ? '<button class="am-mini-btn" id="am-clear-sel">Clear selection</button>' +
        '<button class="am-btn primary" id="am-export-sel" style="padding:5px 11px;font-size:12px">⬇ Export selected (' + selIds.length + ')</button>'
      : '') +
    '<button class="am-mini-btn" id="am-select-shown">' + (allShownSelected ? 'Unselect shown' : 'Select shown (' + rows.length + ')') + '</button>';

  var btnClear = $('#am-clear-sel', bar);
  if (btnClear) btnClear.onclick = function(){ S.selected.clear(); renderList(); };
  var btnExpSel = $('#am-export-sel', bar);
  if (btnExpSel) btnExpSel.onclick = function(){
    triggerDownload(exportSelectedUrl(selIds), 'Exporting ' + selIds.length + ' selected app(s)…');
  };
  var btnSelAll = $('#am-select-shown', bar);
  if (btnSelAll) btnSelAll.onclick = function(){
    if (allShownSelected) shownIds.forEach(function(id){ S.selected.delete(id); });
    else shownIds.forEach(function(id){ S.selected.add(id); });
    renderList();
  };
}

function renderList(){
  var host = $('#am-list'); if (!host) return;
  var rows = filteredApps();
  var meta = $('#am-count');
  if (meta && S.mode === 'table') meta.textContent = rows.length + ' / ' + S.apps.length + ' loaded apps';
  renderTableActions(rows);

  if (!S.loaded) {
    host.innerHTML = '<div class="am-empty"><div class="big">⏳</div>Loading loaded apps…</div>';
    return;
  }
  if (!rows.length) {
    host.innerHTML = '<div class="am-empty"><div class="big">📦</div>No loaded apps match the current filter.</div>';
    return;
  }

  var allChecked = rows.every(function(a){ return S.selected.has(a.app_id); });
  var html =
    '<div class="am-tbl-wrap"><table class="am-tbl">' +
      '<thead><tr>' +
        '<th style="width:32px"><input type="checkbox" id="am-chk-all"' + (allChecked ? ' checked' : '') + ' aria-label="Select all shown apps"></th>' +
        '<th>App</th>' +
        '<th>Category</th>' +
        '<th>Status</th>' +
        '<th>Ops / Tools</th>' +
        '<th>Actions</th>' +
      '</tr></thead><tbody>' +
      rows.map(function(a){
        var g = gmeta(groupOf(pathOf(a)));
        var miss = missingCaps(a);
        var ops = (a.ops || []).length, tools = toolCount(a);
        var checked = S.selected.has(a.app_id) ? ' checked' : '';
        var fav = isFav(a.app_id);
        var status = miss.length
          ? '<span class="tag bad" title="missing: ' + esc(miss.join(', ')) + '">⚠ needs ' + esc(miss[0]) + (miss.length > 1 ? ' +' + (miss.length - 1) : '') + '</span>'
          : '<span class="tag ok">● ready</span>';
        var extra = (S.assist[a.app_id] ? ' <span class="tag ai" title="' + esc(S.assist[a.app_id]) + '">💬 AI</span>' : '') +
          ((a.sidebars || []).length ? ' <span class="tag">🧰 sidebar</span>' : '');
        return '<tr data-app="' + esc(a.app_id) + '">' +
          '<td><input type="checkbox" data-chk="' + esc(a.app_id) + '"' + checked + ' aria-label="Select ' + esc(a.app_id) + '"></td>' +
          '<td><div class="app-cell">' +
            '<span class="ic" style="--hue:' + g.hue + '">' + g.icon + '</span>' +
            '<div style="min-width:0">' +
              '<div class="app-nm">' + esc(a.title || a.app_id) + ' <span class="app-id">' + esc(a.app_id) + '</span></div>' +
              (a.description ? '<div class="app-desc" title="' + esc(a.description) + '">' + esc(a.description) + '</div>' : '') +
            '</div>' +
          '</div></td>' +
          '<td><span class="tag">' + esc(a.category || groupOf(pathOf(a))) + '</span></td>' +
          '<td>' + status + extra + '</td>' +
          '<td><span class="tag">' + ops + ' ops</span> <span class="tag">' + tools + ' tools</span></td>' +
          '<td><div class="acts">' +
            '<button class="am-mini-btn star' + (fav ? ' on' : '') + '" data-act="fav" title="' + (fav ? 'Unpin' : 'Pin to home') + '">' + (fav ? '★' : '☆') + '</button>' +
            (a.url ? '<a class="am-mini-btn" href="' + esc(a.url) + '" target="_blank" rel="noopener" data-act="open" title="Open app page (new tab)">↗ Open</a>' : '') +
            '<a class="am-mini-btn" href="' + esc(exportUrl(a.app_id)) + '" download data-act="export" title="Export ' + esc(a.app_id) + ' as zip">⬇ Export</a>' +
            '<button class="am-mini-btn" data-act="explore" title="Explore in VIS">🧭</button>' +
            '<button class="am-mini-btn" data-act="details" title="Capabilities &amp; prompts">ⓘ</button>' +
            '<button class="am-mini-btn" data-act="reload" title="Hot-reload app">↻</button>' +
            '<button class="am-mini-btn" data-act="health" title="Run scenarios">🧪</button>' +
          '</div></td>' +
        '</tr>';
      }).join('') +
      '</tbody></table></div>';
  host.innerHTML = html;

  var chkAll = $('#am-chk-all', host);
  if (chkAll) {
    chkAll.onchange = function(){
      if (chkAll.checked) rows.forEach(function(a){ S.selected.add(a.app_id); });
      else rows.forEach(function(a){ S.selected.delete(a.app_id); });
      renderList();
    };
  }
  host.querySelectorAll('[data-chk]').forEach(function(cb){
    cb.onchange = function(){
      var id = cb.getAttribute('data-chk');
      if (cb.checked) S.selected.add(id); else S.selected.delete(id);
      renderTableActions(rows);
      var all = $('#am-chk-all', host);
      if (all) all.checked = rows.every(function(a){ return S.selected.has(a.app_id); });
    };
  });
  host.querySelectorAll('tbody tr').forEach(function(tr){
    var id = tr.getAttribute('data-app'), a = byId(id);
    if (!a) return;
    tr.addEventListener('click', function(e){
      var btn = e.target.closest('[data-act]');
      if (!btn) return;
      var act = btn.getAttribute('data-act');
      if (act === 'fav') { toggleFav(id); }
      else if (act === 'open') { openApp(a); e.preventDefault(); }
      else if (act === 'export') {
        try { window.AppUIToast && AppUIToast.info('Exporting ' + id + '…'); } catch (_e) {}
      }
      else if (act === 'explore') {
        setMode('explorer');
        if (page.explorer) page.explorer.open(CATALOG + '/' + id);
      }
      else if (act === 'details') { showDetails(a); }
      else if (act === 'reload') { reloadApp(a); }
      else if (act === 'health') { runHealth(a); }
    });
  });
}

export { filteredApps, renderList };
