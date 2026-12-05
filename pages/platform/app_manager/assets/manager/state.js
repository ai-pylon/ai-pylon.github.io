import { renderBar } from "./bar.js";
import { renderList } from "./list.js";

var page = {
  app: null,
  explorer: null,
  viewScope: null,
  vis: { providerOf: function(u){ var m = /^vis:\/\/([^/]+)/.exec(u || ''); return m ? m[1] : ''; } },
};

var _baseMatch = /^(.*)\/apps\/platform\/app_manager(?:\/|$)/.exec(location.pathname || '');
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

async function j(u){
  var result = await window.AppUIApi.requestResponse(u, undefined, {
    method: 'GET', timeout: null, decode: function(response){
      if (!response.ok) throw new Error(u + ' \u2192 ' + response.status);
      return response.json();
    },
  });
  return result.data;
}
function post(u, body){
  return window.AppUIApi.requestResponse(u, body || {}, {
    method: 'POST', timeout: null, decode: function(response){ return response.json(); },
  }).then(function(result){ return result.data; });
}

function store(key, val, ns){
  var pfx = ns || 'app_manager.';
  try {
    if (val === undefined) { var v = localStorage.getItem(pfx + key); return v ? JSON.parse(v) : null; }
    localStorage.setItem(pfx + key, JSON.stringify(val));
  } catch (_e) { return null; }
}
function ago(ts){
  var s = Math.max(0, (Date.now() - ts) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return Math.floor(s / 60) + 'm ago';
  if (s < 86400) return Math.floor(s / 3600) + 'h ago';
  return Math.floor(s / 86400) + 'd ago';
}
function secs(s){
  s = Number(s) || 0;
  return s < 60 ? Math.round(s) + 's' : s < 3600 ? Math.round(s / 60) + 'm' : (s / 3600).toFixed(1) + 'h';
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
var CATALOG = 'vis://tool_catalog';
function groupOf(id){ return String(id || '').split('/')[0]; }
function pathOf(a){ return (a && (a.path || a.app_id)) || ''; }
function gmeta(g){ return GROUPS[g] || { icon: '◆', hue: '#94a3b8', label: g }; }
function capName(n){ return n == null ? null : (n.name || n); }

// Share fav & recent with platform/home so pins stay in sync across both pages.
var S = {
  apps: [], byId: {}, eps: [], caps: new Set(), assist: {},
  appsSig: '', epsSig: '', loaded: false, epsError: null,
  q: '', filter: '', group: '', view: 'grid', mode: 'table',
  selected: new Set(),
  fav: store('fav', undefined, 'home.') || [],
  recent: store('recent', undefined, 'home.') || [],
};
var ui = store('ui') || {};
if (ui.view) S.view = ui.view;
if (ui.filter) S.filter = ui.filter;
if (ui.mode === 'table' || ui.mode === 'explorer') S.mode = ui.mode;
function saveUi(){ store('ui', { view: S.view, filter: S.filter, mode: S.mode }); }

function missingCaps(a){
  return (a.needs_capabilities || []).map(capName).filter(function(n){ return n && !S.caps.has(n); });
}
function toolCount(a){ return (a.ops || []).filter(function(o){ return o.tool; }).length; }
function isFav(id){ return S.fav.indexOf(id) >= 0; }
function toggleFav(id){
  var i = S.fav.indexOf(id);
  if (i >= 0) S.fav.splice(i, 1); else S.fav.unshift(id);
  store('fav', S.fav, 'home.');
  renderList();
  if (page.explorer) page.explorer.rerender();
}
function noteOpen(a){
  S.recent = [{ id: a.app_id, t: Date.now() }].concat(S.recent.filter(function(r){ return r.id !== a.app_id; })).slice(0, 12);
  store('recent', S.recent, 'home.');
}
function openApp(a, sameTab){
  if (!a.url) {
    setMode('explorer');
    if (page.explorer) page.explorer.open(CATALOG + '/' + a.app_id);
    return;
  }
  noteOpen(a);
  if (sameTab) location.href = a.url; else window.open(a.url, '_blank', 'noopener');
}
function byId(id){ return S.byId[id] || null; }

function exportUrl(appId){
  if (!appId || appId === 'all' || appId === '*') return withBase('/apps/platform/app_manager/export/all');
  return withBase('/apps/platform/app_manager/export/app/' + appId);
}
function exportSelectedUrl(ids){
  if (!ids || !ids.length) return exportUrl('all');
  return withBase('/apps/platform/app_manager/export/all?apps=' + encodeURIComponent(ids.join(',')));
}
function triggerDownload(url, label){
  var a = document.createElement('a');
  a.href = url;
  a.download = '';
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  try { window.AppUIToast && AppUIToast.info(label || 'Downloading zip…'); } catch (_e) {}
}

function setMode(m){
  if (m !== 'table' && m !== 'explorer') return;
  S.mode = m;
  saveUi();
  var tblSec = $('#am-table-sec'), visSec = $('#am-vis-sec');
  if (tblSec) tblSec.style.display = m === 'table' ? '' : 'none';
  if (visSec) visSec.style.display = m === 'explorer' ? '' : 'none';
  renderBar();
  if (m === 'table') renderList();
}
function setFilter(f){
  S.filter = (S.filter === f ? '' : f);
  saveUi();
  renderBar();
  renderList();
  if (page.explorer) page.explorer.rerender();
}
function hiddenByFilter(a){
  return (S.filter === 'page' && !a.url) ||
         (S.filter === 'attention' && !missingCaps(a).length) ||
         (S.filter === 'assistant' && !S.assist[a.app_id]) ||
         (S.filter === 'fav' && !isFav(a.app_id));
}

var TREE = { host: null, q: '', root: '', open: store('treeOpen') || {}, sel: '' };

export {
  BASE, withBase, esc, $, j, post, store, ago, secs,
  groupOf, pathOf, gmeta, capName, saveUi,
  missingCaps, toolCount, isFav, toggleFav, noteOpen, openApp, byId,
  exportUrl, exportSelectedUrl, triggerDownload,
  setMode, setFilter, hiddenByFilter,
  S, TREE, page, GROUPS, CATALOG,
};
