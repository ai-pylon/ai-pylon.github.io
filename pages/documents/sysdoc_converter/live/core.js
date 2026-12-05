// appui-global-guard: ready-loaded -- bootstrap.js loads Live modules after AppUIReady.
/* SysDoc Live Editor — Core: state, API helpers, session management */
window.SDE = window.SDE || {};

SDE.STATE = {
  sessionId: null,
  format: null,
  filename: '',
  currentPath: '',
  slideCount: 0,
  currentSlide: 1,
  dirty: false,
  // Office formats use native run editors so source packages can be patched
  // without rebuilding their layouts, media, or relationship parts.
  editorMode: 'native',
  draftPath: '',
  draftSaved: false,
};
SDE._shell = null;
SDE._cm = null;
SDE._debounce = null;
SDE._openGeneration = 0;
SDE._loading = false; // suppress dirty during programmatic loads
SDE.DEBOUNCE_MS = 150;

// Configurable root path for file tree
SDE.FILE_ROOT = (() => {
  // Check URL param first, then localStorage, then default
  const params = new URLSearchParams(window.location.search);
  return params.get('root')
    || AppUIStorage.get('sde-file-root')
    || window.SysDocRuntime?.fileRoot || 'project:/data/apps/documents/sysdoc_converter_dev/inputs';
})();
