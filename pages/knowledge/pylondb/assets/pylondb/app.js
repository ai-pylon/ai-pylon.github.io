/* app.js — Bootstrap, deep links (?path=&node=, ?alias=&vis=), pushState/popstate, resizer, AI sidebar hooks (#51/#54/#57). */
(function (global) {
  'use strict';

  var P = global.PylonDBViewer;

  P.updateUrl = function (path, nodeId, alias) {
    try {
      var u = new URL(location.href);
      if (path) u.searchParams.set('path', path); else u.searchParams.delete('path');
      if (nodeId != null) u.searchParams.set('node', String(nodeId)); else u.searchParams.delete('node');
      if (alias) u.searchParams.set('alias', alias); else u.searchParams.delete('alias');
      history.pushState({ path: path, nodeId: nodeId, alias: alias }, '', u.toString());
    } catch (_e) { /* ignore in sandboxed iframes */ }
  };

  function bindResizer() {
    var resizer = document.getElementById('pdb-resizer');
    var left = document.getElementById('pdb-left-pane');
    if (!resizer || !left) return;
    var dragging = false;
    resizer.addEventListener('mousedown', function (e) {
      dragging = true;
      e.preventDefault();
    });
    window.addEventListener('mousemove', function (e) {
      if (!dragging) return;
      var parentRect = left.parentElement.getBoundingClientRect();
      var w = Math.max(220, Math.min(parentRect.width - 260, e.clientX - parentRect.left));
      left.style.width = w + 'px';
    });
    window.addEventListener('mouseup', function () { dragging = false; });
  }

  function registerHostHooks() {
    // Wire AI sidebar context & actions for chat_profile knowledge/pylondb.assistant (#37)
    var hooks = {
      context: function () {
        var ctx = { path: P.state.path || null, alias: P.state.alias || null };
        if (P.state.selectedNode) {
          ctx.selected_node = {
            id: P.state.selectedNode.id,
            key: P.state.selectedNode.key,
            type: P.state.selectedNode.type,
            child_count: P.state.selectedNode.child_count
          };
        }
        return ctx;
      },
      onAction: function (act) {
        if (!act || !act.type) return;
        if (act.type === 'pylondb.open' && act.path) P.openDatabase(act.path, { nodeId: act.node_id });
        else if (act.type === 'pylondb.node' && act.node_id != null) P.selectNode(act.node_id, { reveal: true });
        else if (act.type === 'pylondb.search' && act.query) {
          document.getElementById('pdb-search-q').value = act.query;
          P.doSearch(0);
        }
      }
    };
    if (global.AppUIHostHooks && typeof global.AppUIHostHooks.register === 'function') {
      global.AppUIHostHooks.register('pylondb.assistant', hooks);
    }
    global.__PYLONDB_HOST_HOOKS = hooks;
  }

  async function restoreFromUrl() {
    var sp = new URLSearchParams(location.search);
    var path = sp.get('path') || sp.get('file') || '';
    var alias = sp.get('alias') || '';
    var nodeRaw = sp.get('node');
    var nodeId = nodeRaw && /^\d+$/.test(nodeRaw) ? parseInt(nodeRaw, 10) : null;

    if (!path && alias) {
      var r = await P.api('vis_registry', { probe: false });
      if (r.ok && r.registry && r.registry[alias]) {
        path = r.registry[alias].path || '';
      }
    }
    if (path) {
      await P.openDatabase(path, { alias: alias, nodeId: nodeId, skipPush: true });
    } else {
      await P.showSourcePicker();
    }
  }

  function bindEvents() {
    document.getElementById('pdb-open-btn').onclick = function () {
      P.openDatabase(document.getElementById('pdb-path').value.trim());
    };
    document.getElementById('pdb-browse-btn').onclick = P.openFileDialog;
    document.getElementById('pdb-picker-btn').onclick = P.showSourcePicker;
    document.getElementById('pdb-stats-btn').onclick = P.toggleStatsDrawer;
    document.getElementById('pdb-admin-btn').onclick = P.toggleAdminDrawer;
    document.getElementById('pdb-search-btn').onclick = function () { P.doSearch(0); };
    document.getElementById('pdb-clear-search').onclick = function () {
      P.state.searchMode = false;
      P.openDatabase(P.state.path, { alias: P.state.alias, nodeId: P.state.selectedId, skipPush: true });
    };
    document.getElementById('pdb-path').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') P.openDatabase(e.target.value.trim());
    });
    document.getElementById('pdb-search-q').addEventListener('input', P.scheduleSearch);
    document.getElementById('pdb-search-q').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') P.doSearch(0);
    });
    document.getElementById('pdb-level-filter').addEventListener('input', P.applyLevelFilter);
    document.getElementById('pdb-copy-id').onclick = function () {
      if (P.state.selectedId != null && navigator.clipboard) {
        navigator.clipboard.writeText(String(P.state.selectedId));
        P.toast('Copied node #' + P.state.selectedId);
      }
    };
    document.getElementById('pdb-copy-vis').onclick = function () {
      var uri = P.buildVisUri(P.state.selectedNode);
      if (uri && navigator.clipboard) {
        navigator.clipboard.writeText(uri);
        P.toast('Copied ' + uri);
      }
    };
    document.getElementById('pdb-reveal-btn').onclick = function () {
      if (P.state.selectedNode) {
        P.revealInTree(P.state.selectedNode.ancestors || [], P.state.selectedNode.id);
      }
    };
    window.addEventListener('popstate', function () { restoreFromUrl(); });
  }

  async function init() {
    // AppUI.init resets the shell regions (#app-content-body included), so the page's own markup is taken out
    // first and handed back as the content render; if the shell is missing or fails it goes back where it was.
    var root = document.getElementById('pdb-root');
    var home = root && root.parentNode;
    try {
      if (global.AppUIReady) await global.AppUIReady;
      if (global.AppUI && typeof global.AppUI.init === 'function') {
        if (root) root.remove();
        try {
          await global.AppUI.init({ title: 'PylonDB Viewer',
            content: { render: function (host) { if (root) host.appendChild(root); } } });
        } catch (_e) { /* optional shell */ }
      }
    } catch (err) {
      P.log('warn', 'AppUIReady partial init', err);
    }
    if (root && !root.isConnected) (document.getElementById('app-content-body') || home || document.body).appendChild(root);
    bindResizer();
    bindEvents();
    P.bindTreeKeyboard();
    registerHostHooks();
    await restoreFromUrl();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window);
