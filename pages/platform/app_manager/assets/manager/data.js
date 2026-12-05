import { renderBar } from "./bar.js";
import { renderPulse } from "./dashboard.js";
import { renderEndpoints } from "./endpoints.js";
import { mountExplorer } from "./explorer.js";
import { renderList } from "./list.js";
import { renderQuickMatches } from "./search.js";
import { $, S, esc, j, page, post, withBase } from "./state.js";
import { renderTreeBody } from "./tree.js";

async function loadApps(){
  var r = await j('/v1/apps');
  var apps = (r.apps || []).map(function(a){
    return a && a.url ? Object.assign({}, a, { url: withBase(a.url) }) : a;
  }).sort(function(x, y){ return (x.title || '').localeCompare(y.title || ''); });
  S.apps = apps; S.byId = {}; apps.forEach(function(a){ S.byId[a.app_id] = a; }); S.loaded = true;
  try {
    var g = await post('/v1/apps/platform/appui_guide/apps', {});
    var as = {};
    (g.apps || []).forEach(function(x){ if (x.has_chat_profile) as[x.app_id] = x.profile_id || 'assistant'; });
    S.assist = as;
  } catch (_e) {}
  return apps.map(function(a){ return a.app_id + '@' + a.version; }).join('|');
}

async function loadEps(){
  var r = await j('/v1/endpoints');
  var eps = r.endpoints || [], caps = new Set();
  eps.forEach(function(e){ if (!e.stale) (e.capabilities || []).forEach(function(c){ caps.add(c.name || c); }); });
  S.eps = eps; S.caps = caps; S.epsError = null;
  return eps.map(function(e){
    return e.endpoint + (e.stale ? '!' : '') + (e.flapping ? '~' : '') + ':' +
      (e.capabilities || []).map(function(c){ return c.name; }).sort().join(',');
  }).join('|');
}

function status(){
  if (page.app && page.app.setStatus) {
    page.app.setStatus(
      S.apps.length + ' loaded apps · ' +
      S.eps.filter(function(e){ return !e.stale; }).length + ' endpoint(s) online · ' +
      S.caps.size + ' capabilities · updated ' + new Date().toLocaleTimeString()
    );
  }
}

async function refreshAll(force){
  var appsChanged = false, epsChanged = false;
  try { var sa = await loadApps(); appsChanged = force || sa !== S.appsSig; S.appsSig = sa; }
  catch (e) {
    if (!S.loaded) {
      var b = $('#am-list');
      if (b) b.innerHTML = '<div class="am-empty"><div class="big">⚠️</div>Could not load apps: ' + esc(e.message) + '</div>';
    }
  }
  try { var se = await loadEps(); epsChanged = force || se !== S.epsSig; S.epsSig = se; }
  catch (e) { S.epsError = String(e); epsChanged = true; }
  if (appsChanged || epsChanged) {
    renderPulse(); renderBar(); renderList(); renderQuickMatches(); renderTreeBody();
  }
  if (epsChanged) renderEndpoints();
  if (!page.explorer) mountExplorer();
  else if (appsChanged) (force ? page.explorer.refresh() : page.explorer.rerender());
  status();
}

async function pollEps(){
  if (document.hidden) return;
  try {
    var se = await loadEps();
    if (se !== S.epsSig) {
      S.epsSig = se;
      renderPulse(); renderList(); renderEndpoints(); renderTreeBody();
      if (page.explorer) page.explorer.rerender();
    }
  } catch (e) { if (!S.epsError) { S.epsError = String(e); renderEndpoints(); } }
  status();
}

async function pollApps(){
  if (document.hidden) return;
  try {
    var sa = await loadApps();
    if (sa !== S.appsSig) {
      S.appsSig = sa;
      renderPulse(); renderBar(); renderList(); renderTreeBody();
      if (page.explorer) page.explorer.refresh();
    }
  } catch (_e) {}
}

export { loadApps, loadEps, status, refreshAll, pollEps, pollApps };
