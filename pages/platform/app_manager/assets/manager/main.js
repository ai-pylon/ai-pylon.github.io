import { renderSkeleton } from "./dashboard.js";
import { pollApps, pollEps, refreshAll } from "./data.js";
import { openPalette, toggleView } from "./search.js";
import { $, TREE, esc, exportUrl, page, S, setMode, triggerDownload } from "./state.js";
import { renderTree } from "./tree.js";

window.AppUIReady.then(function(){
  // If URL has ?vis= or ?tree=, start in VIS Explorer mode so deep links land cleanly.
  var qs = new URLSearchParams(location.search);
  if (qs.has('vis') || qs.has('tree')) S.mode = 'explorer';

  page.app = AppUI.createApp({
    id: 'app-manager',
    title: 'App Manager',
    menubar: { theme: true },
    menu: {
      View: [
        { id: 'refresh', label: 'Refresh' },
        { id: 'table', label: 'Table view' },
        { id: 'explorer', label: 'VIS Explorer view' },
        { id: 'palette', label: 'Jump to… (Ctrl+K)' },
        { id: 'view', label: 'Toggle VIS grid / list' },
      ],
      Export: [
        { id: 'export_all', label: 'Export all loaded apps (.zip)' },
      ],
    },
    onAction: function(_menu, id){
      if (id === 'refresh') refreshAll(true);
      else if (id === 'table') setMode('table');
      else if (id === 'explorer') setMode('explorer');
      else if (id === 'palette') openPalette();
      else if (id === 'view') toggleView();
      else if (id === 'export_all') triggerDownload(exportUrl('all'), 'Exporting all ' + S.apps.length + ' loaded apps…');
    },
    leftSidebar: { tabs: [{ id: 'apps', label: 'Apps', render: function(el){ TREE.host = el; renderTree(); } }] },
    content: { render: function(el){ renderSkeleton(el); } },
    statusbar: {},
  });

  var owner = page.viewScope;
  if (window.AppUIShortcuts) {
    var keys = AppUIShortcuts.create();
    owner.add(keys);
    keys.bind('/', function(){ var q = $('#am-q'); if (q) { q.focus(); q.select(); } });
    keys.bind('ctrl+k', function(){ openPalette(); });
  }
  owner.listen(document, 'keydown', function(e){
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && e.target && e.target.id === 'am-q') {
      e.preventDefault(); openPalette();
    }
  });
  refreshAll(true);
  owner.add(window.AppUIPollRefresh.start(pollEps, 5000, {
    refreshOnVisible: true, stopWhen: function(){ return owner.destroyed; },
  }));
  owner.add(window.AppUIPollRefresh.start(pollApps, 30000, {
    stopWhen: function(){ return owner.destroyed; },
  }));
}).catch(function(e){
  document.getElementById('app-content-body').innerHTML =
    '<div style="padding:18px">AppUI failed to load: ' + esc(e) + '</div>';
});
