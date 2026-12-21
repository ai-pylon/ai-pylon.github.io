/* Responsive shell behavior: narrow-screen sidebar drawers and the sidebar toggles (AppUISidebarDrawers). */
const AppUIResponsiveShell = (function() {
  function create({main, left, right, statusRight, layout, onToggleLeft, onToggleRight}) {
    const statusbar = statusRight && statusRight.closest('.ai-app-status');
    const statusVisible = !!(statusbar && !statusbar.hidden && getComputedStyle(statusbar).display !== 'none');
    const drawers = window.AppUISidebarDrawers && window.AppUISidebarDrawers.create({
      main, left, right,
      statusHost: statusVisible ? statusRight : null,
      query: '(max-width: 850px)',
      classes: {compact: 'ai-app-compact', leftOpen: 'ai-app-compact-left-open',
                rightOpen: 'ai-app-compact-right-open', hasRail: 'ai-app-has-rail'},
      toggles: {left: onToggleLeft, right: onToggleRight},
      // a sidebar collapsed on desktop still opens as a drawer
      onOpen: element => element?.classList.remove('ai-app-hidden'),
      // back to wide: restore the saved collapse state
      onCompactChange: matches => {
        if (matches) return;
        left?.classList.toggle('ai-app-hidden', !!layout.leftCollapsed);
        right?.classList.toggle('ai-app-hidden', !!layout.rightCollapsed);
      },
      backdropZ: 9,
      railZ: 11,
    });
    return {
      rail: drawers ? drawers.rail : null,
      refresh: () => drawers?.refresh(),
      destroy() { drawers?.destroy(); },
    };
  }
  return {create};
})();
window.AppUIResponsiveShell = AppUIResponsiveShell;
