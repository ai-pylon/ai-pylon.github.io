  // Phone / narrow-window mode (max-width 850px). The desktop layout puts both sidebars beside the content at their
  // saved widths, which on a phone leaves the content with no width at all; there the sidebars become drawers over
  // the content. The behaviour and the ◧ ◨ toggles at the status bar's right are the shared AppUI component
  // AppUISidebarDrawers (appui/src/shell/sidebar-drawers.js, appended to this shim by build_app_js.py); this partial
  // only lays the Workspace's own regions out as drawers.
  var _compactCtl = null;

  function _compactStyles() {
    if (document.getElementById('ws-compact-style')) return;
    var st = document.createElement('style');
    st.id = 'ws-compact-style';
    st.textContent = [
      'body.ws-compact { height: 100vh; height: 100dvh; overflow: hidden; }',
      'body.ws-compact .ai-app-menu { flex-wrap: wrap; }',
      'body.ws-compact #app-main { position: relative; }',
      'body.ws-compact #app-left, body.ws-compact #app-right { position: absolute !important; top: 0; bottom: 0; z-index: 30;',
      '  width: min(340px, calc(100vw - 48px)) !important; max-width: none !important; display: none !important;',
      '  box-shadow: 0 4px 16px rgba(0, 0, 0, .35); overscroll-behavior: contain; }',
      'body.ws-compact #app-left { left: 0; }',
      'body.ws-compact #app-right { right: 0; }',
      'body.ws-compact.ws-left-open #app-left, body.ws-compact.ws-right-open #app-right { display: flex !important; }',
      'body.ws-compact .ai-resize-handle { display: none; }',
      'body.ws-compact #app-content { flex: 1 1 auto; min-width: 0; width: 100% !important; }',
      'body.ws-compact.ws-has-rail #app-content { padding-bottom: 48px; }',
    ].join('\n');
    document.head.appendChild(st);
  }

  // sideToggles: the shell's own toggles (a drawer in narrow mode, collapse otherwise).
  function _mountCompact(main, left, right, sideToggles) {
    if (_compactCtl || !main || !window.AppUISidebarDrawers) return _compactCtl;
    _compactStyles();
    var statusbar = document.getElementById('app-statusbar');
    var drawers = window.AppUISidebarDrawers.create({
      main: main, left: left, right: right,
      statusHost: statusbar && getComputedStyle(statusbar).display !== 'none' ? statusbar : null,
      query: '(max-width: 850px)',
      classes: {compact: 'ws-compact', leftOpen: 'ws-left-open', rightOpen: 'ws-right-open', hasRail: 'ws-has-rail'},
      toggles: sideToggles,
      backdropZ: 29,
      railZ: 31,
    });
    if (!drawers) return null;
    _compactCtl = {
      active: drawers.active,
      toggle: drawers.toggleDrawer,
      open: drawers.open,
      close: drawers.close,
      refresh: drawers.refresh,
    };
    return _compactCtl;
  }

